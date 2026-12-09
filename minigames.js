(function () {
    'use strict';
    const $ = id => document.getElementById(id);
    const url = 'https://vbzfpgucpciqgaakqndz.supabase.co';
    const key = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZiemZwZ3VjcGNpcWdhYWtxbmR6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njc1OTc2MzMsImV4cCI6MjA4MzE3MzYzM30.fBVDirEJ52bvrYJZ5DNv7fVDLNgCwITKwdKqT6YJDYw';
    let client, user, session, character, busy = false;
    function report(error) {
        $('message').textContent = /function|schema cache|does not exist|PGRST202/i.test(error.message || '')
            ? '小游戏数据库尚未部署，请先由 DM 执行 minigame_saves.sql。'
            : '读取失败：' + (error.message || '网络异常，请重试');
        $('retry').hidden = false;
    }
    function conflict() {
        $('save-status').textContent = '存档版本冲突，请下载本机备份后重新读取云端。';
        $('backup').hidden = $('cloud').hidden = false;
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
            frame.title = '地牢营造'; frame.src = 'minigames/dungeon-keeper/index.html?v=0.14.6-advanced-raiders';
            frame.setAttribute('allow', 'autoplay; fullscreen');
            $('game-host').replaceChildren(frame); $('game-host').hidden = false;
            $('lobby').hidden = true;
            $('identity').textContent = selected.name;
            $('sync').hidden = $('switch').hidden = false;
            $('backup').hidden = $('cloud').hidden = true;
        } catch (error) { if (!session?.blocked) report(error); }
        finally { busy = false; document.querySelectorAll('.character').forEach(button => { button.disabled = false; }); }
    }
    async function list() {
        $('retry').hidden = true;
        try {
            const { data, error } = await client.rpc('list_minigame_characters');
            if (error) throw error;
            $('characters').replaceChildren();
            for (const person of data || []) {
                const button = document.createElement('button'); button.className = 'character';
                if (person.avatar_url && /^https?:\/\//.test(person.avatar_url)) {
                    const img = document.createElement('img'); img.src = person.avatar_url; img.alt = ''; img.loading = 'lazy';
                    img.onerror = () => img.remove(); button.append(img);
                }
                const name = document.createElement('strong'); name.textContent = person.name;
                button.append(name); button.onclick = () => enter(person); $('characters').append(button);
            }
            $('message').textContent = data?.length ? '选择本次游玩的玩家角色' : '这个账号尚无玩家角色，请联系 DM 添加后再进入。';
        } catch (error) { report(error); }
    }
    $('sync').onclick = async () => {
        $('sync').disabled = true;
        try { snapshot(); await session.flush(); } catch (error) { if (!session.blocked) $('save-status').textContent = error.message; }
        finally { $('sync').disabled = false; }
    };
    $('switch').onclick = async () => {
        if (busy) return; busy = true;
        try {
            snapshot(); await session.flush(); session.close(); window.MiniGameSession = null;
            $('game-host').replaceChildren(); $('lobby').hidden = false; $('game-host').hidden = true;
            $('sync').hidden = $('switch').hidden = true; $('identity').textContent = '';
            $('save-status').textContent = ''; character = null; await list();
        } catch (error) { if (!session.blocked) $('save-status').textContent = '未能保存，暂不切换角色，请重试。'; }
        finally { busy = false; }
    };
    $('retry').onclick = () => character ? enter(character) : list();
    $('cloud').onclick = () => {
        if (character && confirm('放弃这份尚未同步的本机进度，读取云端存档？建议先下载本机备份。')) enter(character, true);
    };
    $('backup').onclick = () => {
        const value = localStorage.getItem(session.key);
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
