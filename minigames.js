(function () {
    'use strict';
    const $ = id => document.getElementById(id);
    const url = 'https://vbzfpgucpciqgaakqndz.supabase.co';
    const key = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZiemZwZ3VjcGNpcWdhYWtxbmR6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njc1OTc2MzMsImV4cCI6MjA4MzE3MzYzM30.fBVDirEJ52bvrYJZ5DNv7fVDLNgCwITKwdKqT6YJDYw';
    const DIFFICULTIES = { easy: '简单', normal: '普通', hard: '困难', extreme: '极难' };
    let client, user, session, character, characters = [], busy = false;

    function formatBytes(bytes) {
        if (!bytes) return '0 B';
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
    }

    function formatTime(value) {
        if (!value) return '—';
        const d = new Date(value);
        return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString();
    }

    function report(error) {
        $('message').textContent = /function|schema cache|does not exist|PGRST202/i.test(error.message || '')
            ? '小游戏数据库尚未部署，请先由 DM 执行 minigame_saves.sql。'
            : '读取失败：' + (error.message || '网络异常，请重试');
        $('retry').hidden = false;
    }

    function conflict() {
        $('save-status').textContent = '存档版本冲突，请下载本机备份后重新读取云端。';
        $('backup').hidden = $('cloud').hidden = false;
        $('sync').hidden = $('reload-db').hidden = $('switch').hidden = true;
        $('lobby').hidden = false;
        $('game-host').hidden = true;
        $('message').textContent = '另一个页面已更新这份存档，未覆盖任何云端进度。';
    }

    function snapshot() {
        const frame = $('game-host').querySelector('iframe');
        if (frame) frame.contentWindow.dispatchEvent(new Event('pagehide'));
    }

    async function enter(selected, discard = false) {
        if (busy) return; busy = true;
        document.querySelectorAll('.character').forEach(button => { button.disabled = true; });
        try {
            session?.close(); character = selected;
            $('game-host').replaceChildren();
            $('message').textContent = '正在读取 ' + selected.name + ' 的存档……';
            session = new MiniGameSaveSession({ client, account: user.id, employee: selected.id,
                status: text => { $('save-status').textContent = text; }, conflict });
            await session.open(discard);
            window.MiniGameSession = { storage: session.adapter };
            const frame = document.createElement('iframe');
            frame.title = '地牢营造'; frame.src = 'minigames/dungeon-keeper/index.html?v=0.14.7-storage1';
            frame.setAttribute('allow', 'autoplay; fullscreen');
            $('game-host').replaceChildren(frame); $('game-host').hidden = false;
            $('lobby').hidden = true;
            $('identity').textContent = selected.name;
            $('sync').hidden = $('reload-db').hidden = $('switch').hidden = false;
            $('backup').hidden = $('cloud').hidden = true;
            syncDbCharacterOptions();
        } catch (error) { if (!session?.blocked) report(error); }
        finally { busy = false; document.querySelectorAll('.character').forEach(button => { button.disabled = false; }); }
    }

    async function list() {
        $('retry').hidden = true;
        try {
            const { data, error } = await client.rpc('list_minigame_characters');
            if (error) throw error;
            characters = data || [];
            $('characters').replaceChildren();
            for (const person of characters) {
                const button = document.createElement('button'); button.className = 'character';
                if (person.avatar_url && /^https?:\/\//.test(person.avatar_url)) {
                    const img = document.createElement('img'); img.src = person.avatar_url; img.alt = ''; img.loading = 'lazy';
                    img.onerror = () => img.remove(); button.append(img);
                }
                const name = document.createElement('strong'); name.textContent = person.name;
                button.append(name); button.onclick = () => enter(person); $('characters').append(button);
            }
            syncDbCharacterOptions();
            $('message').textContent = characters.length ? '选择本次游玩的玩家角色' : '这个账号尚无玩家角色，请联系 DM 添加后再进入。';
        } catch (error) { report(error); }
    }

    function syncDbCharacterOptions() {
        const select = $('db-character-select');
        if (!select) return;
        const previous = select.value;
        select.replaceChildren();
        if (!characters.length) {
            select.append(new Option('暂无可选角色', ''));
            return;
        }
        for (const person of characters) {
            select.append(new Option(person.name, person.id));
        }
        if (character && characters.some(p => p.id === character.id)) select.value = character.id;
        else if (previous && characters.some(p => p.id === previous)) select.value = previous;
    }

    function renderSlotsChips(slots) {
        const wrap = document.createElement('div');
        wrap.className = 'slot-chips';
        if (!slots?.length) {
            const chip = document.createElement('span');
            chip.className = 'slot-chip';
            chip.textContent = '暂无地牢存档槽';
            wrap.append(chip);
            return wrap;
        }
        for (const s of slots) {
            const chip = document.createElement('span');
            chip.className = 'slot-chip';
            const modeText = s.mode === 'sandbox' ? '沙盒' : `${DIFFICULTIES[s.difficulty] || s.difficulty} · ${s.bossesDefeated}/3关`;
            chip.textContent = `${s.name}（${modeText} · 第${s.day}天 · 金${s.gold}/宝${s.treasure}）`;
            wrap.append(chip);
        }
        return wrap;
    }

    function renderKeysDetail(keys) {
        const details = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = `查看全部存储键详情（${keys.length} 项）`;
        const pre = document.createElement('pre');
        pre.textContent = keys.map(k => `${k.key}  (${formatBytes(k.bytes)})`).join('\n') || '（空）';
        details.append(summary, pre);
        return details;
    }

    async function renderLocalStoragePanel() {
        const summaryEl = $('local-storage-summary');
        const listEl = $('local-storage-list');
        if (!summaryEl || !listEl) return;
        const info = await MiniGameSaveSession.listLocalCaches();
        const quotaPct = Math.min(100, Math.round((info.storageUsedBytes / (5 * 1024 * 1024)) * 100));
        summaryEl.textContent = `localStorage 当前整站占用：${formatBytes(info.storageUsedBytes)}（按 5 MB 参考约 ${quotaPct}%） · 本机小游戏角色缓存：${info.entries.length} 份` +
            (info.rawDungeonKeys.length ? ` · 旧版/散落键：${info.rawDungeonKeys.length} 项` : '');

        listEl.replaceChildren();
        if (!info.entries.length && !info.rawDungeonKeys.length) {
            const empty = document.createElement('div');
            empty.className = 'storage-card';
            empty.textContent = '当前浏览器本机没有任何小游戏缓存。';
            listEl.append(empty);
            return;
        }
        for (const entry of info.entries) {
            const matched = characters.find(p => String(p.id) === String(entry.employee));
            const card = document.createElement('article');
            card.className = 'storage-card';

            const head = document.createElement('div');
            head.className = 'storage-card-head';
            const title = document.createElement('strong');
            title.textContent = `${matched ? matched.name : '角色 #' + entry.employee}${character && String(character.id) === String(entry.employee) ? '（当前）' : ''}`;
            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.textContent = '删除此条本机缓存';
            delBtn.onclick = async () => {
                const isCurrent = Boolean(character && String(character.id) === String(entry.employee) && user?.id === entry.account);
                const msg = (entry.pending ? '注意：这条本机缓存有尚未同步到云端的修改！\n' : '') +
                    `确定删除「${matched ? matched.name : '角色 #' + entry.employee}」的本机缓存吗？（云端数据库不会被删除）`;
                if (!confirm(msg)) return;
                if (isCurrent) {
                    session?.close();
                    window.MiniGameSession = null;
                }
                await MiniGameSaveSession.clearLocalCache(entry.key);
                $('storage-modal-status').textContent = '已删除选中角色的本机缓存。';
                await renderLocalStoragePanel();
                if (isCurrent) await enter(character, true);
            };
            head.append(title, delBtn);

            const meta = document.createElement('div');
            meta.className = 'storage-card-meta';
            const loc = [entry.inLocalStorage ? `localStorage(${formatBytes(entry.lsBytes)})` : null,
                entry.inIndexedDB ? `IndexedDB(${formatBytes(entry.idbBytes)})` : null].filter(Boolean).join(' + ') || '仅轻量标记';
            meta.textContent = `账号：${entry.account.slice(0, 8)}… · 版本 r${entry.revision} · 状态：${entry.pending ? '有未同步本机进度' : '已与云端同步'} · 存储位置：${loc} · 更新：${formatTime(entry.savedAt)}`;

            card.append(head, meta, renderSlotsChips(entry.summary.slots), renderKeysDetail(entry.summary.keys));
            listEl.append(card);
        }
    }

    async function loadDbInspect() {
        const select = $('db-character-select');
        const empId = select?.value;
        const summaryEl = $('db-storage-summary');
        const detailEl = $('db-storage-detail');
        const applyBtn = $('modal-apply-db');
        if (!empId) {
            summaryEl.textContent = '请先选择一个玩家角色。';
            detailEl.replaceChildren();
            applyBtn.hidden = true;
            return;
        }
        $('modal-load-db').disabled = true;
        summaryEl.textContent = '正在从 Supabase 数据库读取该角色存档……';
        detailEl.replaceChildren();
        try {
            const { data: remote, error } = await client.rpc('load_minigame_save', { p_employee_id: Number(empId) });
            if (error) throw error;
            const summary = MiniGameSaveSession.summarizePayload(remote?.payload || {});
            const person = characters.find(p => String(p.id) === String(empId));
            summaryEl.textContent = `${person?.name || '角色 #' + empId} · 云端版本 r${remote?.revision ?? 0} · 总大小 ${formatBytes(summary.bytes)}（${summary.keyCount} 个键） · 最近同步：${formatTime(remote?.updated_at)}`;

            const card = document.createElement('article');
            card.className = 'storage-card';
            if (!summary.keyCount) {
                card.textContent = '云端数据库里该角色目前还没有存档记录。';
            } else {
                const info = document.createElement('div');
                info.className = 'storage-card-meta';
                info.textContent = `存档槽数：${summary.slots.length} · 含自动/手动/回退键共 ${summary.keyCount} 项`;
                card.append(info, renderSlotsChips(summary.slots), renderKeysDetail(summary.keys));
            }
            detailEl.append(card);

            applyBtn.hidden = false;
            applyBtn.textContent = character && String(character.id) === String(empId)
                ? '用数据库存档覆盖本机并重开'
                : `用数据库存档进入「${person?.name || empId}」`;
            applyBtn.onclick = async () => {
                if (!person) return;
                if (!confirm(`确定放弃该角色本机未同步改动，直接读取数据库内容打开「${person.name}」吗？`)) return;
                $('storage-modal').close();
                await reloadFromDatabase(person);
            };
        } catch (error) {
            summaryEl.textContent = '读取数据库失败：' + (error?.message || error);
        } finally {
            $('modal-load-db').disabled = false;
        }
    }

    async function reloadFromDatabase(targetCharacter = character) {
        if (!targetCharacter || busy) return;
        session?.close();
        session = null;
        window.MiniGameSession = null;
        await enter(targetCharacter, true);
    }

    async function resetAllLocalStorage() {
        const dirtyHint = session?.dirty ? '\n警告：当前角色有尚未同步到云端的本机进度，重置后未上传的进度会丢失！' : '';
        if (!confirm(`确定清空本机浏览器中所有《地牢营造》的本地缓存（localStorage + IndexedDB）吗？\n云端数据库存档不会被删除。${dirtyHint}`)) return;

        if (character) {
            session?.close();
            session = null;
            window.MiniGameSession = null;
        }
        await MiniGameSaveSession.clearAllLocalCaches();
        $('save-status').textContent = '已重置全部本机小游戏存储';
        if ($('storage-modal')?.open) {
            $('storage-modal-status').textContent = '已清空本机小游戏缓存。';
            await renderLocalStoragePanel();
        }
        if (character) {
            await enter(character, true);
        }
    }

    $('sync').onclick = async () => {
        $('sync').disabled = true;
        try { snapshot(); await session.flush(); } catch (error) { if (!session.blocked) $('save-status').textContent = error.message; }
        finally { $('sync').disabled = false; }
    };
    $('reload-db').onclick = async () => {
        if (!character || busy) return;
        const msg = `确定从云端数据库重新读取「${character.name}」的存档并刷新当前页面吗？` +
            (session?.dirty ? '\n注意：当前有尚未同步的本机修改，将会被数据库内容覆盖！' : '');
        if (!confirm(msg)) return;
        await reloadFromDatabase(character);
    };
    $('reset-local').onclick = resetAllLocalStorage;
    $('storage-open').onclick = async () => {
        syncDbCharacterOptions();
        $('storage-modal-status').textContent = '';
        await renderLocalStoragePanel();
        if (!$('storage-modal').open) $('storage-modal').showModal();
        if ($('db-character-select')?.value) await loadDbInspect();
    };
    $('storage-close').onclick = () => $('storage-modal').close();
    $('modal-refresh-local').onclick = renderLocalStoragePanel;
    $('modal-reset-local').onclick = resetAllLocalStorage;
    $('modal-load-db').onclick = loadDbInspect;
    $('switch').onclick = async () => {
        if (busy) return; busy = true;
        try {
            snapshot(); await session.flush(); session.close(); window.MiniGameSession = null;
            $('game-host').replaceChildren(); $('lobby').hidden = false; $('game-host').hidden = true;
            $('sync').hidden = $('reload-db').hidden = $('switch').hidden = true; $('identity').textContent = '';
            $('save-status').textContent = ''; character = null; await list();
        } catch (error) { if (!session.blocked) $('save-status').textContent = '未能保存，暂不切换角色，请重试。'; }
        finally { busy = false; }
    };
    $('retry').onclick = () => character ? enter(character) : list();
    $('cloud').onclick = () => {
        if (character && confirm('放弃这份尚未同步的本机进度，读取云端存档？建议先下载本机备份。')) enter(character, true);
    };
    $('backup').onclick = () => {
        const value = session?.exportBackup ? session.exportBackup() : localStorage.getItem(session.key);
        if (!value) return;
        const link = document.createElement('a'); const blob = URL.createObjectURL(new Blob([value], { type: 'application/json' }));
        link.href = blob; link.download = `dungeon-keeper-${character.id}-backup.json`; link.click(); setTimeout(() => URL.revokeObjectURL(blob), 3000);
    };
    addEventListener('online', () => session?.flush().catch(() => {}));
    addEventListener('pagehide', () => { snapshot(); session?.close(); });
    addEventListener('beforeunload', event => {
        if (session?.dirty) { event.preventDefault(); event.returnValue = ''; }
    });
    async function init() {
        try {
            if (!window.supabase) throw Error('账号服务未加载，请检查网络后刷新');
            client = window.supabase.createClient(url, key);
            const { data, error } = await client.auth.getUser(); if (error) throw error;
            user = data.user;
            if (!user) { $('message').textContent = '请先返回系统登录账号。'; return; }
            client.auth.onAuthStateChange((_event, next) => {
                if (next?.user?.id !== user.id) { session?.close(); window.MiniGameSession = null; location.reload(); }
            });
            await list();
        } catch (error) { report(error); }
    }
    init();
})();
