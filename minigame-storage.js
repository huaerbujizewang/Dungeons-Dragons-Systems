(function () {
    'use strict';
    const PREFIX = 'minigames:dungeon-keeper:';
    const IDB_NAME = 'minigame-save-cache';
    const IDB_STORE = 'sessions';

    function valid(data) {
        return data && typeof data === 'object' && !Array.isArray(data) &&
            Object.keys(data).length <= 1000 && Object.entries(data).every(([key, value]) =>
                /^dungeon-workshop\.v[1-6]\./.test(key) && typeof value === 'string');
    }

    function parseRecord(raw) {
        if (!raw) return null;
        try {
            const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
            return parsed && typeof parsed === 'object' ? parsed : null;
        } catch {
            return null;
        }
    }

    function openIdb(idbFactory) {
        if (!idbFactory) return Promise.resolve(null);
        return new Promise(resolve => {
            try {
                const req = idbFactory.open(IDB_NAME, 1);
                req.onupgradeneeded = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
                };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => resolve(null);
                req.onblocked = () => resolve(null);
            } catch {
                resolve(null);
            }
        });
    }

    async function idbGet(idbFactory, key) {
        const db = await openIdb(idbFactory);
        if (!db) return null;
        return new Promise(resolve => {
            try {
                const tx = db.transaction(IDB_STORE, 'readonly');
                const req = tx.objectStore(IDB_STORE).get(key);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => resolve(null);
            } catch {
                resolve(null);
            } finally {
                try { db.close(); } catch {}
            }
        });
    }

    async function idbSet(idbFactory, key, value) {
        const db = await openIdb(idbFactory);
        if (!db) return false;
        return new Promise(resolve => {
            try {
                const tx = db.transaction(IDB_STORE, 'readwrite');
                tx.oncomplete = () => resolve(true);
                tx.onerror = () => resolve(false);
                tx.onabort = () => resolve(false);
                tx.objectStore(IDB_STORE).put(value, key);
            } catch {
                resolve(false);
            } finally {
                try { db.close(); } catch {}
            }
        });
    }

    async function idbGetAll(idbFactory) {
        const db = await openIdb(idbFactory);
        if (!db) return [];
        return new Promise(resolve => {
            try {
                const tx = db.transaction(IDB_STORE, 'readonly');
                const store = tx.objectStore(IDB_STORE);
                const keysReq = store.getAllKeys();
                const valsReq = store.getAll();
                let keys = null, vals = null;
                const finish = () => {
                    if (keys && vals) {
                        resolve(keys.map((k, i) => [String(k), vals[i]]));
                    }
                };
                keysReq.onsuccess = () => { keys = keysReq.result || []; finish(); };
                valsReq.onsuccess = () => { vals = valsReq.result || []; finish(); };
                keysReq.onerror = valsReq.onerror = () => resolve([]);
            } catch {
                resolve([]);
            } finally {
                try { db.close(); } catch {}
            }
        });
    }

    async function idbDelete(idbFactory, key) {
        const db = await openIdb(idbFactory);
        if (!db) return false;
        return new Promise(resolve => {
            try {
                const tx = db.transaction(IDB_STORE, 'readwrite');
                tx.oncomplete = () => resolve(true);
                tx.onerror = () => resolve(false);
                tx.onabort = () => resolve(false);
                tx.objectStore(IDB_STORE).delete(key);
            } catch {
                resolve(false);
            } finally {
                try { db.close(); } catch {}
            }
        });
    }

    async function idbClear(idbFactory) {
        const db = await openIdb(idbFactory);
        if (!db) return false;
        return new Promise(resolve => {
            try {
                const tx = db.transaction(IDB_STORE, 'readwrite');
                tx.oncomplete = () => resolve(true);
                tx.onerror = () => resolve(false);
                tx.onabort = () => resolve(false);
                tx.objectStore(IDB_STORE).clear();
            } catch {
                resolve(false);
            } finally {
                try { db.close(); } catch {}
            }
        });
    }

    function tryJson(text) {
        if (typeof text !== 'string' || !text.trim()) return null;
        try { return JSON.parse(text); } catch { return null; }
    }

    function summarizePayload(data) {
        if (!data || typeof data !== 'object') return { keyCount: 0, bytes: 0, slots: [], keys: [] };
        const entries = Object.entries(data);
        const bytes = JSON.stringify(data).length;
        const rawSlots = tryJson(data['dungeon-workshop.v6.slots']);
        const candidates = Array.isArray(rawSlots) ? [...rawSlots] : [];
        if (!candidates.some(s => s?.id === 'sandbox')) candidates.push({ id: 'sandbox', name: '沙盒' });
        const slots = [];
        for (const item of candidates) {
            if (!item?.id) continue;
            const auto = tryJson(data[`dungeon-workshop.v6.slot.${item.id}.auto`]);
            const manual = tryJson(data[`dungeon-workshop.v6.slot.${item.id}.manual`]);
            const save = auto || manual;
            if (!save?.state) continue;
            const st = save.state;
            const isCampaign = save.mode === 'campaign' && Boolean(st.campaign);
            const treasure = Array.isArray(st.vaults) ? st.vaults.reduce((sum, v) => sum + (Number(v.value) || 0), 0) : 0;
            slots.push({
                id: item.id,
                name: item.name || (item.id === 'sandbox' ? '沙盒' : '未命名地牢'),
                mode: isCampaign ? 'campaign' : 'sandbox',
                difficulty: st.difficulty || 'easy',
                day: isCampaign ? (st.campaign.day || 1) : (st.expeditionDay || ((st.total?.raids || 0) + 1)),
                bossesDefeated: isCampaign ? (st.campaign.mainline?.next || 0) : 0,
                gold: st.gold ?? 0,
                treasure,
                killed: st.total?.killed ?? 0,
                hasAuto: Boolean(auto),
                hasManual: Boolean(manual),
                hasDays: Boolean(data[`dungeon-workshop.v6.slot.${item.id}.days`]),
                hasBeforeRewind: Boolean(data[`dungeon-workshop.v6.slot.${item.id}.beforeRewind`]),
                date: save.date || null
            });
        }
        const keys = entries.map(([k, v]) => ({ key: k, bytes: typeof v === 'string' ? v.length : 0 }))
            .sort((a, b) => b.bytes - a.bytes);
        return { keyCount: entries.length, bytes, slots, keys };
    }

    class MiniGameSaveSession {
        constructor({ client, account, employee, storage = localStorage, idb = globalThis.indexedDB, status = () => {}, conflict = () => {} }) {
            Object.assign(this, { client, account, employee, storage, idb, status, conflict });
            this.key = `${PREFIX}${account}:${employee}`;
            this.data = {}; this.revision = 0; this.operation = null;
            this.dirty = false; this.blocked = false; this.closed = false;
            this.savedAt = 0;
            this.adapter = { getItem: key => this.data[key] ?? null,
                setItem: (key, value) => this.change(key, String(value)),
                removeItem: key => this.change(key, null) };
        }
        pruneSyncedStorage() {
            if (!this.storage || typeof this.storage.length !== 'number' || typeof this.storage.key !== 'function') return false;
            const victims = [];
            for (let i = 0; i < this.storage.length; i++) {
                const k = this.storage.key(i);
                if (!k || k === this.key || !k.startsWith(PREFIX)) continue;
                const rec = parseRecord(this.storage.getItem(k));
                if (!rec || !rec.pending) victims.push(k);
            }
            for (const k of victims) this.storage.removeItem(k);
            return victims.length > 0;
        }
        buildRecord(data = this.data) {
            const operation = this.operation ? { id: this.operation.id, revision: this.operation.revision } : null;
            return { data, revision: this.revision, operation, pending: this.dirty, savedAt: this.savedAt };
        }
        exportBackup() {
            return JSON.stringify(this.buildRecord());
        }
        persist(data = this.data, { required = false } = {}) {
            this.savedAt = Date.now();
            const record = this.buildRecord(data);
            const serialized = JSON.stringify(record);
            if (this.idb) {
                idbSet(this.idb, this.key, record).catch(() => {});
            }
            const writeCompactMarker = () => {
                try {
                    const marker = JSON.stringify({
                        idb: true,
                        revision: record.revision,
                        operation: record.operation,
                        pending: record.pending,
                        savedAt: record.savedAt
                    });
                    this.storage.setItem(this.key, marker);
                } catch {}
            };
            try {
                this.storage.setItem(this.key, serialized);
                return;
            } catch (firstError) {
                if (this.pruneSyncedStorage()) {
                    try {
                        this.storage.setItem(this.key, serialized);
                        return;
                    } catch {}
                }
                if (this.idb) {
                    writeCompactMarker();
                    return;
                }
                if (required) throw firstError;
            }
        }
        async open(discardLocal = false) {
            const { data: remote, error } = await this.client.rpc('load_minigame_save', { p_employee_id: this.employee });
            if (error) throw error;
            if (!remote || !valid(remote.payload) || !Number.isSafeInteger(remote.revision)) throw Error('云端存档格式无效');
            let cached = null;
            if (!discardLocal) {
                const lsRecord = parseRecord(this.storage.getItem(this.key));
                const idbRecord = this.idb ? parseRecord(await idbGet(this.idb, this.key)) : null;
                if (idbRecord && lsRecord) {
                    if (idbRecord.idb || lsRecord.idb) cached = idbRecord;
                    else if (idbRecord.pending && !lsRecord.pending) cached = idbRecord;
                    else if (lsRecord.pending && !idbRecord.pending) cached = lsRecord;
                    else cached = (idbRecord.savedAt || 0) >= (lsRecord.savedAt || 0) ? idbRecord : lsRecord;
                } else {
                    cached = idbRecord || (lsRecord?.idb ? null : lsRecord);
                }
            }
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
            this.persist(this.data, { required: false });
            this.status(this.dirty ? '本机进度等待同步' : '云端存档已读取');
            if (this.dirty) this.schedule();
        }
        change(key, value) {
            if (this.closed || this.blocked) throw Error('存档会话已停止');
            if (!/^dungeon-workshop\.v[1-6]\./.test(key)) throw Error('无效的存档键');
            const next = { ...this.data };
            if (value === null) delete next[key]; else next[key] = value;
            const oldDirty = this.dirty; this.dirty = true;
            try { this.persist(next, { required: true }); } catch (error) { this.dirty = oldDirty; this.status('本机空间不足，保存失败'); throw error; }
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
                    this.operation = { id: crypto.randomUUID(), revision: this.revision };
                }
                const payload = { ...this.data };
                const payloadText = JSON.stringify(payload);
                this.persist(this.data, { required: false });
                const operation = this.operation;
                this.status('正在保存到云端……');
                try {
                    const { data, error } = await this.client.rpc('save_minigame_save', {
                        p_employee_id: this.employee, p_payload: payload,
                        p_revision: operation.revision, p_request_id: operation.id
                    });
                    if (error) throw error;
                    if (!Number.isSafeInteger(data?.revision)) throw Error('保存响应无效');
                    this.revision = data.revision; this.operation = null;
                    this.dirty = JSON.stringify(this.data) !== payloadText;
                    this.persist(this.data, { required: false });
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

    MiniGameSaveSession.summarizePayload = summarizePayload;
    MiniGameSaveSession.listLocalCaches = async function ({ storage = localStorage, idb = globalThis.indexedDB } = {}) {
        let storageUsedBytes = 0;
        const lsMap = new Map();
        const rawDungeonKeys = [];
        if (storage && typeof storage.length === 'number' && typeof storage.key === 'function') {
            for (let i = 0; i < storage.length; i++) {
                const k = storage.key(i);
                if (!k) continue;
                const val = storage.getItem(k) || '';
                storageUsedBytes += k.length + val.length;
                if (k.startsWith(PREFIX)) lsMap.set(k, val);
                else if (/^dungeon-workshop\.v[1-6]\./.test(k)) rawDungeonKeys.push({ key: k, bytes: k.length + val.length });
            }
        }
        const idbEntries = idb ? await idbGetAll(idb) : [];
        const idbMap = new Map(idbEntries.filter(([k]) => k.startsWith(PREFIX)));
        const allKeys = new Set([...lsMap.keys(), ...idbMap.keys()]);
        const entries = [];
        for (const key of allKeys) {
            const parts = key.slice(PREFIX.length).split(':');
            const account = parts[0] || '';
            const employee = parts.slice(1).join(':') || '';
            const lsRaw = lsMap.get(key) || null;
            const lsRec = parseRecord(lsRaw);
            const idbRec = parseRecord(idbMap.get(key));
            const chosen = idbRec && lsRec
                ? ((lsRec.idb || idbRec.idb) ? idbRec : ((idbRec.savedAt || 0) >= (lsRec.savedAt || 0) ? idbRec : lsRec))
                : (idbRec || (lsRec?.idb ? null : lsRec));
            const lsBytes = lsRaw ? lsRaw.length : 0;
            const idbBytes = idbRec ? JSON.stringify(idbRec).length : 0;
            entries.push({
                key,
                account,
                employee,
                lsBytes,
                idbBytes,
                bytes: Math.max(lsBytes, idbBytes),
                inLocalStorage: Boolean(lsRaw && !lsRec?.idb),
                inIndexedDB: Boolean(idbRec),
                pending: Boolean(chosen?.pending ?? lsRec?.pending),
                revision: chosen?.revision ?? lsRec?.revision ?? 0,
                savedAt: chosen?.savedAt ?? lsRec?.savedAt ?? 0,
                summary: summarizePayload(chosen?.data || {})
            });
        }
        entries.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0) || b.bytes - a.bytes);
        return { storageUsedBytes, entries, rawDungeonKeys };
    };
    MiniGameSaveSession.clearLocalCache = async function (key, { storage = localStorage, idb = globalThis.indexedDB } = {}) {
        if (storage) storage.removeItem(key);
        if (idb) await idbDelete(idb, key);
    };
    MiniGameSaveSession.clearAllLocalCaches = async function ({ storage = localStorage, idb = globalThis.indexedDB } = {}) {
        if (storage && typeof storage.length === 'number' && typeof storage.key === 'function') {
            const toRemove = [];
            for (let i = 0; i < storage.length; i++) {
                const k = storage.key(i);
                if (k && (k.startsWith(PREFIX) || /^dungeon-workshop\.v[1-6]\./.test(k))) toRemove.push(k);
            }
            for (const k of toRemove) storage.removeItem(k);
        }
        if (idb) await idbClear(idb);
    };
    window.MiniGameSaveSession = MiniGameSaveSession;
})();
