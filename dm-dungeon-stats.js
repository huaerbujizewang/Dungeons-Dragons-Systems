(function (root) {
    'use strict';

    const CHAPTERS = [
        { name: '「断矛」赏金班', level: 3, min: 120 },
        { name: '灰石镇治安清剿队', level: 4, min: 600 },
        { name: '「铁印」讨伐队', level: 5, min: 1200 }
    ];

    const DIFFICULTIES = {
        easy: '简单',
        normal: '普通',
        hard: '困难',
        extreme: '极难'
    };

    const PACK_LABELS = {
        kuo: '寇涛组合包',
        lizard: '蜥蜴组合包',
        giant: '初级巨人组合包',
        whiteDragon: '初级白龙组合包',
        dragon: '红龙组合包',
        basic: '基础陷阱组合',
        mechanical: '机械机关组合包',
        magic: '魔法机关组合包',
        artillery: '炮台组合包'
    };

    const COLLECTION_LABELS = {
        notice: '首周催收通知',
        choice: '等待交息选择',
        paid: '本周利息已结清',
        grace: '已用宽限期（下周未交即查封）',
        seized: '银行查封中',
        ending: '破产抵债结局'
    };

    const ITEM_LABELS = {
        goblin: '地精喽啰',
        goblinWarrior: '地精武者',
        goblinBoss: '地精老大',
        goblinHexer: '地精咒术师',
        kuo: '寇涛',
        kuoWhip: '寇涛驱策者',
        kuoMonitor: '寇涛监察者',
        kuoPriest: '寇涛大祭司',
        giantLizard: '巨蜥蜴',
        lizardScout: '蜥蜴人斥候',
        lizardGeomancer: '蜥蜴人地脉术师',
        lizardSovereign: '蜥蜴人大王',
        whiteWyrmling: '白龙雏龙',
        youngWhite: '青年白龙',
        redWyrmling: '红龙雏龙',
        youngRed: '青年红龙',
        ogre: '食人魔',
        hillGiant: '山丘巨人',
        stoneGiant: '石巨人',
        arrows: '箭雨机关',
        flame: '喷火台',
        rocks: '落石槽',
        mist: '毒雾坛',
        net: '落网机关',
        needle: '毒针机关',
        pit: '尖刺陷坑',
        frostRune: '寒冰符文',
        stormRune: '雷电符文',
        ballista: '弩炮台',
        arcaneTurret: '魔法炮台',
        heavyTurret: '重炮台',
        door: '木门',
        ironDoor: '铁门',
        portcullis: '铁闸门',
        stoneGate: '厚重石门',
        plate: '压力板',
        lever: '拉杆',
        holdLever: '持续拉杆',
        roomSensor: '区域感应器',
        killSensor: '歼灭感应器',
        relay: '发报器'
    };

    const POPULATION_CAPS = [
        [4, 0, 0, 5], [6, 0, 0, 7], [8, 0, 0, 9], [10, 1, 0, 12], [12, 2, 0, 15],
        [15, 3, 0, 18], [18, 4, 1, 22], [22, 5, 2, 26], [26, 6, 3, 31], [30, 8, 4, 36]
    ];

    let client = null;
    let actorId = null;
    let getTargetUserId = () => '';
    let getActorRole = () => 'player';
    let initialized = false;
    let loadingList = false;
    let loadingDetail = false;
    let rows = [];
    let selectedEmployeeId = null;
    let currentDetail = null;
    let selectedSlotKey = null;

    const byId = id => document.getElementById(id);

    function esc(value) {
        return String(value ?? '').replace(/[&<>"']/g, ch => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[ch]));
    }

    function tryJson(text) {
        if (typeof text !== 'string' || !text.trim()) return null;
        try {
            return JSON.parse(text);
        } catch {
            return null;
        }
    }

    function formatTime(value) {
        if (!value) return '—';
        const d = new Date(value);
        return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString();
    }

    function labelItem(key) {
        return ITEM_LABELS[key] || key;
    }

    function labelDifficulty(key) {
        return DIFFICULTIES[key] || key || '简单';
    }

    function bossStatusText(bossCount, hasSave, slots) {
        if (!hasSave || !slots?.length) return '未开局';
        const campaignSlots = slots.filter(s => s.mode === 'campaign');
        if (!campaignSlots.length) return '仅沙盒';
        if (bossCount >= CHAPTERS.length) return `${bossCount}/${CHAPTERS.length} 关（序章全通）`;
        if (bossCount > 0) return `${bossCount}/${CHAPTERS.length} 关（已破：${CHAPTERS[bossCount - 1].name}）`;
        return `0/${CHAPTERS.length} 关`;
    }

    function extractDetailSlots(payload) {
        if (!payload || typeof payload !== 'object') return [];
        const rawSlots = tryJson(payload['dungeon-workshop.v6.slots']);
        const meta = Array.isArray(rawSlots) ? [...rawSlots] : [];
        if (!meta.some(entry => entry && entry.id === 'sandbox')) {
            meta.push({ id: 'sandbox', name: '沙盒' });
        }
        const activeId = tryJson(payload['dungeon-workshop.v6.active']);
        if (typeof activeId === 'string' && activeId && !meta.some(entry => entry && entry.id === activeId)) {
            meta.push({ id: activeId, name: '当前存档' });
        }

        const results = [];
        for (const entry of meta) {
            if (!entry?.id) continue;
            const slotName = entry.name || (entry.id === 'sandbox' ? '沙盒' : '未命名地牢');
            for (const kind of ['auto', 'manual']) {
                const save = tryJson(payload[`dungeon-workshop.v6.slot.${entry.id}.${kind}`]);
                if (!save || typeof save !== 'object' || !save.state) continue;
                results.push({
                    key: `${entry.id}:${kind}`,
                    id: entry.id,
                    kind,
                    label: `${slotName}（${kind === 'auto' ? '自动' : '手动'}）`,
                    save
                });
            }
        }
        return results;
    }

    function countMap(items, keyFn) {
        const counts = new Map();
        for (const item of items || []) {
            const key = keyFn(item);
            if (!key) continue;
            counts.set(key, (counts.get(key) || 0) + 1);
        }
        return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'));
    }

    function setStatus(text, isError = false) {
        const el = byId('dm-dungeon-status');
        if (!el) return;
        el.textContent = text;
        el.style.color = isError ? '#b94a3c' : '#48665d';
    }

    function bindEvents() {
        if (initialized) return;
        initialized = true;
        byId('dm-dungeon-refresh')?.addEventListener('click', () => loadList(true));
        byId('dm-dungeon-account-filter')?.addEventListener('change', () => renderTable());
        byId('dm-dungeon-search')?.addEventListener('input', () => renderTable());
        byId('dm-dungeon-sort')?.addEventListener('change', () => renderTable());
        byId('dm-dungeon-only-saved')?.addEventListener('change', () => renderTable());
        byId('dm-dungeon-follow-target')?.addEventListener('click', () => {
            const target = getTargetUserId?.() || '';
            const filter = byId('dm-dungeon-account-filter');
            if (!filter) return;
            if (!target) {
                filter.value = '';
            } else if ([...filter.options].some(opt => opt.value === target)) {
                filter.value = target;
            }
            renderTable();
        });
    }

    function populateAccountFilter() {
        const select = byId('dm-dungeon-account-filter');
        if (!select) return;
        const previous = select.value;
        const accounts = new Map();
        for (const row of rows) {
            if (row.user_id && !accounts.has(row.user_id)) {
                accounts.set(row.user_id, row.account_email || row.user_id);
            }
        }
        select.replaceChildren(new Option(`全部账号（${accounts.size} 个）`, ''));
        for (const [uid, email] of [...accounts.entries()].sort((a, b) => a[1].localeCompare(b[1], 'zh-CN'))) {
            select.append(new Option(email, uid));
        }
        if (previous && accounts.has(previous)) select.value = previous;
    }

    function filteredRows() {
        const accountFilter = byId('dm-dungeon-account-filter')?.value || '';
        const query = (byId('dm-dungeon-search')?.value || '').trim().toLowerCase();
        const sortBy = byId('dm-dungeon-sort')?.value || 'bosses';
        const onlySaved = Boolean(byId('dm-dungeon-only-saved')?.checked);

        const list = rows.filter(row => {
            if (accountFilter && row.user_id !== accountFilter) return false;
            if (onlySaved && !row.has_save) return false;
            if (query) {
                const hay = `${row.employee_name || ''} ${row.account_email || ''}`.toLowerCase();
                if (!hay.includes(query)) return false;
            }
            return true;
        });

        list.sort((a, b) => {
            const sa = a.summary || {};
            const sb = b.summary || {};
            if (sortBy === 'bosses') {
                return (sb.max_bosses_defeated || 0) - (sa.max_bosses_defeated || 0)
                    || (sb.max_day || 0) - (sa.max_day || 0)
                    || (Number(b.has_save) - Number(a.has_save))
                    || String(a.employee_name).localeCompare(String(b.employee_name), 'zh-CN');
            }
            if (sortBy === 'day') {
                return (sb.max_day || 0) - (sa.max_day || 0)
                    || (sb.max_bosses_defeated || 0) - (sa.max_bosses_defeated || 0)
                    || (Number(b.has_save) - Number(a.has_save));
            }
            if (sortBy === 'updated') {
                const ta = a.updated_at ? Date.parse(a.updated_at) : 0;
                const tb = b.updated_at ? Date.parse(b.updated_at) : 0;
                return tb - ta || String(a.employee_name).localeCompare(String(b.employee_name), 'zh-CN');
            }
            return String(a.employee_name).localeCompare(String(b.employee_name), 'zh-CN');
        });
        return list;
    }

    function renderTable() {
        const host = byId('dm-dungeon-list-body');
        const countEl = byId('dm-dungeon-count');
        if (!host) return;
        const list = filteredRows();
        if (countEl) {
            const roleText = getActorRole?.() === 'root' ? 'Root 全服视角' : 'DM 名下视角';
            countEl.textContent = `${roleText} · 共 ${list.length} 名玩家角色（总计 ${rows.length} 名）`;
        }

        if (!list.length) {
            host.innerHTML = '<tr><td colspan="7" class="dm-dungeon-empty">没有符合条件的玩家角色。</td></tr>';
            return;
        }

        host.innerHTML = list.map(row => {
            const summary = row.summary || {};
            const slots = Array.isArray(summary.slots) ? summary.slots : [];
            const bossBadge = bossStatusText(summary.max_bosses_defeated || 0, row.has_save, slots);
            const activeClass = Number(row.employee_id) === Number(selectedEmployeeId) ? ' is-selected' : '';
            const slotSummaryText = !row.has_save
                ? '尚无云端存档'
                : slots.length
                    ? slots.map(s => `${s.name}(${s.mode === 'sandbox' ? '沙盒' : `${labelDifficulty(s.difficulty)}·第${s.day}天`})`).join(' / ')
                    : '空槽位';
            return `<tr class="dm-dungeon-row${activeClass}" data-emp-id="${esc(row.employee_id)}">
                <td><strong>${esc(row.employee_name)}</strong></td>
                <td>${esc(row.account_email || row.user_id)}</td>
                <td><span class="dm-dungeon-pill ${summary.max_bosses_defeated >= 3 ? 'is-clear' : (summary.max_bosses_defeated > 0 ? 'is-progress' : '')}">${esc(bossBadge)}</span></td>
                <td>${row.has_save && summary.max_day ? `第 ${esc(summary.max_day)} 天` : '—'}</td>
                <td class="dm-dungeon-slots-cell">${esc(slotSummaryText)}</td>
                <td>${esc(formatTime(row.updated_at))}</td>
                <td><button type="button" class="dm-dungeon-inspect-btn" data-emp-id="${esc(row.employee_id)}">查看详情</button></td>
            </tr>`;
        }).join('');

        host.querySelectorAll('.dm-dungeon-inspect-btn').forEach(btn => {
            btn.addEventListener('click', () => loadDetail(Number(btn.dataset.empId)));
        });
    }

    function renderDetail() {
        const panel = byId('dm-dungeon-detail');
        if (!panel) return;
        if (!currentDetail) {
            panel.innerHTML = '<div class="dm-dungeon-empty">在上方表格点击任意玩家角色的「查看详情」，即可查看他的各存档槽通关进度、资产账本、地牢布防与最近战报。</div>';
            return;
        }

        if (!currentDetail.has_save) {
            panel.innerHTML = `<div class="dm-dungeon-detail-head">
                <div>
                    <h4>${esc(currentDetail.employee_name)}</h4>
                    <small>所属账号：${esc(currentDetail.account_email || currentDetail.user_id)}</small>
                </div>
            </div>
            <div class="dm-dungeon-empty">该玩家角色尚未保存过《地牢营造》云端存档。</div>`;
            return;
        }

        const slots = extractDetailSlots(currentDetail.payload);
        if (!slots.length) {
            panel.innerHTML = `<div class="dm-dungeon-detail-head">
                <div>
                    <h4>${esc(currentDetail.employee_name)}</h4>
                    <small>所属账号：${esc(currentDetail.account_email || currentDetail.user_id)} · 云端版本 r${esc(currentDetail.revision)}</small>
                </div>
                <button type="button" id="dm-dungeon-export-btn">导出备份 JSON</button>
            </div>
            <div class="dm-dungeon-empty">该角色已有云端记录，但还没有任何可用存档槽。</div>`;
            bindDetailButtons();
            return;
        }

        if (!slots.some(s => s.key === selectedSlotKey)) {
            selectedSlotKey = slots[0].key;
        }
        const activeSlot = slots.find(s => s.key === selectedSlotKey) || slots[0];
        const save = activeSlot.save;
        const st = save.state || {};
        const campaign = st.campaign || null;
        const mainline = campaign?.mainline || null;
        const isCampaign = save.mode === 'campaign' && Boolean(campaign);
        const day = isCampaign ? (campaign.day || 1) : (st.expeditionDay || ((st.total?.raids || 0) + 1));
        const treasure = (st.vaults || []).reduce((sum, v) => sum + (Number(v.value) || 0), 0);
        const total = st.total || {};
        const progress = st.progress || { floors: [0], population: 0, owned: [] };
        const popLevel = Number(progress.population) || 0;
        const popCaps = POPULATION_CAPS[popLevel] || POPULATION_CAPS[0];

        const monstersCount = countMap(
            (st.placements || []).filter(p => !['arrows', 'flame', 'rocks', 'mist', 'net', 'needle', 'pit', 'frostRune', 'stormRune', 'ballista', 'arcaneTurret', 'heavyTurret', 'plate', 'lever', 'holdLever', 'roomSensor', 'killSensor', 'relay'].includes(p.type)),
            p => labelItem(p.type)
        );
        const trapsCount = countMap(
            (st.placements || []).filter(p => ['arrows', 'flame', 'rocks', 'mist', 'net', 'needle', 'pit', 'frostRune', 'stormRune', 'ballista', 'arcaneTurret', 'heavyTurret'].includes(p.type)),
            p => labelItem(p.type)
        );
        const deviceCount = countMap(
            (st.placements || []).filter(p => ['plate', 'lever', 'holdLever', 'roomSensor', 'killSensor', 'relay'].includes(p.type)),
            p => labelItem(p.type)
        );
        const doorEntries = Object.values(st.mechanisms?.doors || {});
        const doorCount = countMap(doorEntries, d => labelItem(d.type || 'door'));

        const bossesDefeated = mainline ? Math.max(0, Number(mainline.next) || 0) : 0;
        const bossHtml = isCampaign
            ? CHAPTERS.map((ch, idx) => {
                const winCount = Number(mainline?.wins?.[idx] || 0);
                let stateText = `未触发（${winCount}/4 胜）`;
                let cls = '';
                if (idx < bossesDefeated) {
                    stateText = '已击败';
                    cls = 'is-clear';
                } else if (mainline?.scheduled?.index === idx) {
                    stateText = '预告中 · 下一战来袭';
                    cls = 'is-warn';
                } else if (idx === bossesDefeated) {
                    stateText = `推进中（${winCount}/4 胜）`;
                    cls = 'is-progress';
                }
                return `<div class="dm-dungeon-boss-card ${cls}">
                    <strong>第 ${idx + 1} 关 · ${esc(ch.name)}</strong>
                    <small>${ch.level} 级讨伐队（宝藏门槛 ${ch.min}）</small>
                    <span>${esc(stateText)}</span>
                </div>`;
            }).join('')
            : '<div class="dm-dungeon-note">当前存档为「沙盒模式」，无主线关卡与银行债务限制。</div>';

        const lastRaid = st.lastRaid;
        const lastWaves = st.lastAnalysis?.waves || [];
        const latestWave = lastWaves.length ? lastWaves[lastWaves.length - 1] : null;
        const damageSummary = latestWave?.damage
            ? Object.entries(latestWave.damage)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 6)
                .map(([src, amt]) => `${src} ${amt}`)
                .join('、')
            : '';

        const rooms = st.rooms || [];
        const closedRooms = rooms.filter(r => r.enclosed).length;
        const logLines = (st.log || []).slice(0, 12);

        const formatCounts = (arr, emptyText) => arr.length
            ? arr.map(([name, qty]) => `<span class="dm-dungeon-chip">${esc(name)} ×${qty}</span>`).join('')
            : `<span class="dm-dungeon-muted">${emptyText}</span>`;

        panel.innerHTML = `
            <div class="dm-dungeon-detail-head">
                <div>
                    <h4>${esc(currentDetail.employee_name)}</h4>
                    <small>所属账号：${esc(currentDetail.account_email || currentDetail.user_id)} · 云端版本 r${esc(currentDetail.revision)} · 保存于 ${esc(formatTime(currentDetail.updated_at))}</small>
                </div>
                <button type="button" id="dm-dungeon-export-btn">导出备份 JSON</button>
            </div>

            <div class="dm-dungeon-slot-tabs" role="tablist">
                ${slots.map(s => `<button type="button" class="dm-dungeon-slot-tab${s.key === activeSlot.key ? ' is-active' : ''}" data-slot-key="${esc(s.key)}">${esc(s.label)}</button>`).join('')}
            </div>

            <div class="dm-dungeon-kpis">
                <div class="dm-dungeon-kpi"><small>模式与难度</small><strong>${isCampaign ? '战役' : '沙盒'} · ${esc(labelDifficulty(st.difficulty))}</strong></div>
                <div class="dm-dungeon-kpi"><small>当前天数</small><strong>第 ${esc(day)} 天</strong></div>
                <div class="dm-dungeon-kpi"><small>击败主线关数</small><strong>${isCampaign ? `${bossesDefeated} / ${CHAPTERS.length}` : '—'}</strong></div>
                <div class="dm-dungeon-kpi"><small>可用金币 / 宝库</small><strong>${esc(st.gold ?? 0)} / ${esc(treasure)}</strong></div>
                <div class="dm-dungeon-kpi"><small>银行本金 / 欠息</small><strong>${isCampaign ? `${esc(campaign.principal ?? 0)} / ${esc(campaign.arrears ?? 0)}` : '无债务'}</strong></div>
                <div class="dm-dungeon-kpi"><small>累计波次 / 击杀 / 被盗</small><strong>${esc(total.raids ?? 0)} 波 · 杀 ${esc(total.killed ?? 0)} · 盗 ${esc(total.stolen ?? 0)}</strong></div>
            </div>

            ${isCampaign && mainline?.defeated ? '<div class="dm-dungeon-alert is-danger">该存档主线已触发「地牢覆灭」结局（等待玩家回档或重开）。</div>' : ''}
            ${isCampaign && campaign?.collection ? `<div class="dm-dungeon-alert">银行账单状态：${esc(COLLECTION_LABELS[campaign.collection.phase] || campaign.collection.phase)}（第 ${esc(campaign.collection.week)} 周 · 应交 ${esc(campaign.collection.due)} 金币）</div>` : ''}

            <div class="dm-dungeon-section">
                <h5>主线 Boss 关卡通关情况</h5>
                <div class="dm-dungeon-boss-grid">${bossHtml}</div>
            </div>

            <div class="dm-dungeon-section">
                <h5>地牢规模与阵容</h5>
                <div class="dm-dungeon-meta-line">
                    已开楼层：<strong>${esc((progress.floors || [0]).length)} 层</strong>（扩张等级：${esc((progress.floors || [0]).join(' / '))}） ·
                    人口等级：<strong>${popLevel + 1} 级</strong>（上限 普${popCaps[0]}/大${popCaps[1]}/巨${popCaps[2]}/陷${popCaps[3]}） ·
                    房间：<strong>${rooms.length} 间</strong>（闭合 ${closedRooms} 间） ·
                    宝库数：<strong>${(st.vaults || []).length} 座</strong>
                </div>
                <div class="dm-dungeon-meta-line">
                    已购组合包：${(progress.owned || []).length ? progress.owned.map(id => `<span class="dm-dungeon-chip">${esc(PACK_LABELS[id] || id)}</span>`).join('') : '<span class="dm-dungeon-muted">仅基础</span>'}
                </div>
                <div class="dm-dungeon-roster-grid">
                    <div><small>部署守军</small><div>${formatCounts(monstersCount, '无守军')}</div></div>
                    <div><small>部署陷阱 / 炮台</small><div>${formatCounts(trapsCount, '无陷阱')}</div></div>
                    <div><small>门与联动机关</small><div>${formatCounts([...doorCount, ...deviceCount], '仅基础/无机关')}</div></div>
                </div>
            </div>

            <div class="dm-dungeon-section">
                <h5>最近一战与地牢日志</h5>
                ${lastRaid ? `<div class="dm-dungeon-meta-line">
                    最近来袭（第 ${esc(lastRaid.day ?? '?')} 天 · ${esc(lastRaid.wave ?? 1)} 波 · ${esc(lastRaid.level ?? '?')} 级）：
                    击杀 <strong>${esc(lastRaid.killed ?? 0)}</strong> · 逃脱 <strong>${esc(lastRaid.escaped ?? 0)}</strong> ·
                    入账 <strong>${esc(lastRaid.earned ?? 0)}</strong> 金币 · 被盗 <strong>${esc(lastRaid.stolen ?? 0)}</strong>
                    ${latestWave ? ` · 耗时 ${Math.round(latestWave.seconds || 0)}s` : ''}
                    ${damageSummary ? `<br>主要输出：${esc(damageSummary)}` : ''}
                </div>` : '<div class="dm-dungeon-muted">尚无结算战报。</div>'}
                <div class="dm-dungeon-logs">
                    ${logLines.length ? logLines.map(entry => `<div><small>${entry.wave ? `W${esc(entry.wave)} ` : ''}${Math.round(entry.at || 0)}s</small> ${esc(entry.text)}</div>`).join('') : '<div class="dm-dungeon-muted">暂无地牢日志。</div>'}
                </div>
            </div>
        `;

        bindDetailButtons();
    }

    function bindDetailButtons() {
        const panel = byId('dm-dungeon-detail');
        if (!panel) return;
        panel.querySelectorAll('.dm-dungeon-slot-tab').forEach(btn => {
            btn.addEventListener('click', () => {
                selectedSlotKey = btn.dataset.slotKey;
                renderDetail();
            });
        });
        byId('dm-dungeon-export-btn')?.addEventListener('click', () => {
            if (!currentDetail?.payload) return;
            const json = JSON.stringify({
                data: currentDetail.payload,
                revision: currentDetail.revision || 0,
                operation: null,
                pending: false
            });
            const blob = new Blob([json], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `dungeon-keeper-${currentDetail.employee_id}-backup.json`;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 3000);
        });
    }

    async function loadList(force = false) {
        if (!client || loadingList) return;
        if (!force && rows.length) {
            renderTable();
            return;
        }
        loadingList = true;
        const btn = byId('dm-dungeon-refresh');
        if (btn) btn.disabled = true;
        setStatus('正在加载玩家角色地牢战绩……');
        try {
            const { data, error } = await client.rpc('admin_list_dungeon_progress', { p_user_id: null });
            if (error) throw error;
            rows = Array.isArray(data) ? data : [];
            populateAccountFilter();
            renderTable();
            setStatus(`已加载 ${rows.length} 名玩家角色的数据`);
            if (selectedEmployeeId && !rows.some(r => Number(r.employee_id) === Number(selectedEmployeeId))) {
                selectedEmployeeId = null;
                currentDetail = null;
                renderDetail();
            }
        } catch (error) {
            const msg = String(error?.message || error || '');
            if (/function|schema cache|does not exist|PGRST202/i.test(msg)) {
                setStatus('尚未部署 DM 地牢战绩查询函数，请先在 Supabase 运行 minigame_saves_admin.sql', true);
            } else {
                setStatus('加载地牢战绩失败：' + msg, true);
            }
        } finally {
            loadingList = false;
            if (btn) btn.disabled = false;
        }
    }

    async function loadDetail(employeeId) {
        if (!client || loadingDetail || !Number.isFinite(employeeId)) return;
        loadingDetail = true;
        selectedEmployeeId = employeeId;
        selectedSlotKey = null;
        renderTable();
        setStatus('正在读取该玩家角色的详细存档……');
        try {
            const { data, error } = await client.rpc('admin_get_dungeon_character_detail', { p_employee_id: employeeId });
            if (error) throw error;
            currentDetail = data;
            renderDetail();
            setStatus(`已载入「${data.employee_name}」的完整地牢详情`);
        } catch (error) {
            setStatus('读取详细存档失败：' + (error?.message || error), true);
        } finally {
            loadingDetail = false;
        }
    }

    function open(supabase, userId, targetFn, roleFn) {
        client = supabase;
        actorId = userId;
        getTargetUserId = targetFn || (() => '');
        getActorRole = roleFn || (() => 'player');
        bindEvents();
        renderDetail();
        if (document.getElementById('admin-module-minigames') && !document.getElementById('admin-module-minigames').hidden) {
            loadList(true);
        }
    }

    function onTabOpen() {
        bindEvents();
        loadList(true);
    }

    root.DMDungeonStats = {
        open,
        onTabOpen,
        reload: () => loadList(true),
        inspect: loadDetail,
        extractDetailSlots,
        bossStatusText
    };
})(globalThis);
