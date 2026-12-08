(function () {
    'use strict';
    function valid(data) {
        return data && typeof data === 'object' && !Array.isArray(data) &&
            Object.keys(data).length <= 1000 && Object.entries(data).every(([key, value]) =>
                /^dungeon-workshop\.v[1-6]\./.test(key) && typeof value === 'string');
    }
    class MiniGameSaveSession {
        constructor({ client, account, employee, storage = localStorage, status = () => {}, conflict = () => {} }) {
            Object.assign(this, { client, account, employee, storage, status, conflict });
            this.key = `minigames:dungeon-keeper:${account}:${employee}`;
            this.data = {}; this.revision = 0; this.operation = null;
            this.dirty = false; this.blocked = false; this.closed = false;
            this.adapter = { getItem: key => this.data[key] ?? null,
                setItem: (key, value) => this.change(key, String(value)),
                removeItem: key => this.change(key, null) };
        }
        persist(data = this.data) {
            this.storage.setItem(this.key, JSON.stringify({ data, revision: this.revision,
                operation: this.operation, pending: this.dirty }));
        }
        async open(discardLocal = false) {
            const { data: remote, error } = await this.client.rpc('load_minigame_save', { p_employee_id: this.employee });
            if (error) throw error;
            if (!remote || !valid(remote.payload) || !Number.isSafeInteger(remote.revision)) throw Error('云端存档格式无效');
            const cached = discardLocal ? null : JSON.parse(this.storage.getItem(this.key) || 'null');
            this.data = remote.payload; this.revision = remote.revision;
            if (cached?.pending) {
                if (!valid(cached.data)) throw Error('本机备份格式无效，请先下载备份');
                const acknowledged = Boolean(cached.operation?.id && cached.operation.id === remote.last_request_id);
                if (!acknowledged && cached.revision !== remote.revision) {
                    this.blocked = true; this.conflict(); throw Error('SAVE_CONFLICT: 本机待保存进度与云端版本不同');
                }
                this.data = cached.data;
                this.dirty = !acknowledged || JSON.stringify(cached.data) !== JSON.stringify(remote.payload);
                this.operation = acknowledged ? null : cached.operation;
            }
            this.persist();
            this.status(this.dirty ? '本机进度等待同步' : '云端存档已读取');
            if (this.dirty) this.schedule();
        }
        change(key, value) {
            if (this.closed || this.blocked) throw Error('存档会话已停止');
            if (!/^dungeon-workshop\.v[1-6]\./.test(key)) throw Error('无效的存档键');
            const next = { ...this.data };
            if (value === null) delete next[key]; else next[key] = value;
            const oldDirty = this.dirty; this.dirty = true;
            try { this.persist(next); } catch (error) { this.dirty = oldDirty; this.status('本机空间不足，保存失败'); throw error; }
            this.data = next;
            this.status('已存本机，等待云端同步'); this.schedule();
        }
        schedule() {
            if (!this.timer && !this.closed && !this.blocked) this.timer = setTimeout(() => {
                this.timer = null; this.flush().catch(() => {});
            }, 1200);
        }
        flush() {
            if (this.flight) return this.flight;
            this.flight = this.run().finally(() => { this.flight = null; });
            return this.flight;
        }
        async run() {
            if (this.blocked) throw Error('SAVE_CONFLICT: 请先处理存档冲突');
            while (this.dirty && !this.closed) {
                if (!this.operation) {
                    this.operation = { id: crypto.randomUUID(), revision: this.revision, payload: { ...this.data } };
                }
                this.persist();
                const operation = this.operation;
                this.status('正在保存到云端……');
                try {
                    const { data, error } = await this.client.rpc('save_minigame_save', {
                        p_employee_id: this.employee, p_payload: operation.payload,
                        p_revision: operation.revision, p_request_id: operation.id
                    });
                    if (error) throw error;
                    if (!Number.isSafeInteger(data?.revision)) throw Error('保存响应无效');
                    this.revision = data.revision; this.operation = null;
                    this.dirty = JSON.stringify(this.data) !== JSON.stringify(operation.payload);
                    this.persist();
                    this.status(this.dirty ? '正在同步最新进度……' : '已保存到云端');
                } catch (error) {
                    if (String(error.message).includes('SAVE_CONFLICT')) {
                        this.blocked = true; this.conflict(); this.status('存档冲突：已停止覆盖云端');
                    } else this.status('云端保存失败，本机进度已保留；请重试');
                    throw error;
                }
            }
        }
        close() { this.closed = true; clearTimeout(this.timer); this.timer = null; }
    }
    window.MiniGameSaveSession = MiniGameSaveSession;
})();
