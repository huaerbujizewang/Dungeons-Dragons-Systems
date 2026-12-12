(function (root) {
    'use strict';

    const epoch = 528;
    const lastDay = 3599;
    const pollMs = 2200;
    const siteCategories = ['材料产地','交易地点','遗迹','危险地点','特殊地点'];
    function toDay(date) {
        const { year, month, day } = date || {};
        if (![year, month, day].every(Number.isInteger) || month < 1 || month > 12 || day < 1 || day > 30) return null;
        return (year - epoch) * 360 + (month - 1) * 30 + day - 1;
    }
    function toDate(day) {
        return { year: epoch + Math.floor(day / 360), month: 1 + Math.floor(day % 360 / 30), day: 1 + day % 30 };
    }
    const hourDay = hour => Math.floor(hour / 24);
    const validDay = day => Number.isInteger(day) && day >= 0 && day <= lastDay;
    const validHour = hour => Number.isInteger(hour) && hour >= 0 && validDay(hourDay(hour));
    const dateError = () => new Error('航海团日期异常，已停止同步。请先恢复正确的跑团日期。');
    const missingMigration = error => error.code === 'PGRST202';

    function create({ client, getDates, prepare, settleStocks, financeClient, onDateChanged }) {
        let active;
        let serial = Promise.resolve();
        const enqueue = fn => {
            const result = serial.then(fn);
            serial = result.catch(() => {});
            return result;
        };
        async function rpc(name, args, db = client) {
            const { data, error } = await db.rpc(name, args);
            if (error) throw error;
            return data;
        }
        const read = (account, revision = -1, campaign = null) => rpc('kafari_read', {
            p_account: account, p_revision: revision, p_campaign: campaign
        });
        const needsDate = (state, hour) => hourDay(state.hour) !== hourDay(hour);
        function checkState(state) {
            if (!validHour(state.hour) || state.members?.some(m => toDay(m.date) !== hourDay(state.hour))) throw dateError();
        }

        async function commit(state, hour, options = {}) {
            checkState(state);
            if(!validHour(hour))throw dateError();
            const { snapshot = null, views = [], city = true } = options;
            let accounts = [], db = client, lease = null;
            try {
                if (needsDate(state, hour)) {
                    lease = await rpc('kafari_claim',{p_campaign:state.id,p_revision:state.revision});
                    const latest = await read(state.account, state.revision, state.id);
                    checkState(latest);
                    const day = hourDay(hour), date = toDate(day);
                    accounts = await Promise.all(latest.members.map(m => prepare(m.id, m.date, date, city)));
                    if (accounts.some(a => a.finances.length)) db = await financeClient(date);
                    for (const member of latest.members) {
                        if (toDay(member.date) !== day) await settleStocks(member.id, member.date, date);
                    }
                }
                state.revision = await rpc('kafari_commit', {
                    p_campaign: state.id, p_revision: state.revision, p_hour: hour,
                    p_snapshot: snapshot, p_views: views, p_accounts: accounts, p_lease:lease
                }, db);
            } catch (error) {
                if(lease)await rpc('kafari_release',{p_campaign:state.id,p_token:lease}).catch(console.error);
                throw error;
            }
            state.hour = hour;
            if (accounts.length) {
                state.members.forEach(m => { m.date = toDate(hourDay(hour)); });
                // Only refresh the main page date at a committed boundary, never inside the animation loop.
                Promise.resolve(onDateChanged()).catch(console.error);
            }
        }

        function showStatus(ui, message) { ui.status.textContent = message; }

        async function mount(state, first) {
            checkState(state);
            const { runtime, ui } = state;
            if (!state.dm) {
                state.hasOrder = !!state.order;
                runtime.loadCampaignView(state.view, state.hour);
                showStatus(ui, state.view ? (state.hasOrder ? '指令待执行' : '玩家视角 · 暂停') : '等待 DM 同步海图');
                return;
            }
            let saveUpdatedView=false;
            if (state.snapshot) saveUpdatedView=runtime.load(JSON.stringify(state.snapshot));
            else if (!first) runtime.resetCampaign(state.hour);
            const rosterChanged=runtime.campaignRoster(state.members.map(m => m.id), state.account);
            if (runtime.time() < state.hour) {
                showStatus(ui, '正在对齐主站日期…');
                await runtime.catchUp(state.hour);
            }
            if (runtime.applyOrders(state.members) || saveUpdatedView || rosterChanged || state.needs_view || state.snapshot?.t !== state.hour) {
                state.dirty = true;
                await save(state);
            } else showStatus(ui, '团存档已同步');
        }

        async function save(state) {
            if (active !== state || !state.dm || !state.dirty || state.runtime.busy()) return;
            const { runtime } = state;
            const hour = runtime.time();
            state.dirty = false;
            const snapshot = JSON.parse(runtime.snapshot());
            const views = state.members.map(m => ({ id: m.id, ...runtime.campaignView(m.id) }));
            showStatus(state.ui, '正在同步…');
            try {
                await commit(state, hour, { snapshot, views });
                showStatus(state.ui, state.dirty ? '同步中…' : '团存档已同步');
            } catch (error) {
                state.dirty = true;
                runtime.pause();
                throw error;
            }
        }

        async function poll(state) {
            if (active !== state || state.runtime.busy()) return;
            const latest = await read(state.account, state.revision, state.id);
            if (!latest || latest.dm !== state.dm) throw Object.assign(new Error('海图访问权限已变化，请重新打开'),{code:'42501'});
            checkState(latest);
            if (latest.revision !== state.revision) {
                if (state.dm) state.runtime.pause();
                const dateChanged=hourDay(latest.hour)!==hourDay(state.hour);
                state.dirty = false;
                state.error = null;
                Object.assign(state, latest);
                await mount(state, false);
                if(dateChanged&&!state.dm)Promise.resolve(onDateChanged()).catch(console.error);
            } else if (state.dm && !state.error) {
                state.members = latest.members;
                if (state.runtime.applyOrders(latest.members)) state.dirty = true;
                await save(state);
            } else if(!state.dm) {
                state.order = latest.order || null;
                state.hasOrder = !!latest.order;
                if (state.hasOrder) showStatus(state.ui, '指令待执行');
            }
        }

        function report(state, error) {
            if (active !== state) return;
            state.error=error;
            state.runtime?.pause();
            showStatus(state.ui, `同步失败：${error.message||error}`);
            if(error.code==='42501'){
                state.revoked=true;
                state.ui.body.querySelector('iframe')?.remove();
                clearInterval(state.interval);
            }
        }

        function addButton(parent, label, action) {
            const button = document.createElement('button');
            button.type = 'button'; button.textContent = label; button.onclick = action;
            parent.append(button); return button;
        }

        function makeDialog(label = '卡法瑞航海图') {
            const box = document.createElement('dialog'); box.className = 'kafari-dialog';
            const header = document.createElement('header'), title = document.createElement('strong');
            title.textContent = label; header.append(title);
            const actions = document.createElement('div'); actions.className = 'kafari-actions';
            const status = document.createElement('span'); status.setAttribute('role','status');
            header.append(status, actions);
            const body = document.createElement('div'); body.className = 'kafari-body';
            box.append(header, body); document.body.append(box);
            box.showModal();
            return { box, status, body, actions };
        }

        async function pickRoster(ui, account, campaign, campaignHour) {
            let rows = await rpc('kafari_roster', { p_campaign: campaign });
            const dates = await getDates(rows.map(r=>r.id));
            if (!ui.box.open) return null;
            rows = rows.map(row=>({...row,day:toDay(dates.get(row.id))})).filter(row=>validDay(row.day));
            if (!rows.length) throw new Error('没有日期有效的参团账号。请选用蒂尔兰历 528 至 537 年的玩家档案。');
            return new Promise(resolve => {
                const form = document.createElement('form'); form.className='kafari-roster';
                const legend = document.createElement('h2'); legend.textContent = '本次参团账号'; form.append(legend);
                const list = document.createElement('div'); list.className='kafari-roster-list'; form.append(list);
                const inputs = rows.map(row => {
                    const label = document.createElement('label'), input = document.createElement('input');
                    input.type = 'checkbox'; input.value = row.id; input.checked = row.selected || (!campaign && row.id === account);
                    const date=toDate(row.day);
                    input.disabled=campaign!=null&&row.day!==hourDay(campaignHour);
                    label.append(input, document.createTextNode(`${row.label} · ${date.year}年${date.month}月${date.day}日`));
                    list.append(label); return {input,day:row.day};
                });
                const submit = document.createElement('button'); submit.textContent = '保存名单'; form.append(submit);
                const finish = value => { ui.box.removeEventListener('close', cancel); form.remove(); resolve(value); };
                const cancel = () => finish(null);
                if (campaign) addButton(form,'取消',cancel);
                ui.box.addEventListener('close',cancel,{ once:true });
                ui.body.append(form);
                form.onsubmit = async e => {
                    e.preventDefault(); submit.disabled=true;
                    try {
                        const picked=inputs.filter(x=>x.input.checked&&!x.input.disabled);
                        if(picked.length===0||new Set(picked.map(x=>x.day)).size!==1)throw new Error('请选择跑团日期一致的账号；保存名单不会改动玩家日期。');
                        const result = await rpc('kafari_set_roster', { p_campaign: campaign, p_accounts: picked.map(x=>x.input.value) });
                        finish(result);
                    } catch (error) { showStatus(ui,error.message); submit.disabled=false; }
                };
            });
        }

        async function refreshChartSites(state, manual = false) {
            if (state.siteRead) {
                if (!manual) return state.siteRead;
                await state.siteRead;
            }
            if (state.siteUnavailable && !manual) return;
            state.siteRead = (async () => {
                try {
                    const chart = await rpc('kafari_read_chart_sites', { p_campaign:state.id });
                    if (active !== state) return;
                    const preview = state.members?.find(m=>m.id===state.account) || state.members?.[0];
                    const previewGrants = chart.members?.find(m=>m.id===preview?.id)?.grants || [];
                    state.runtime.setChartSites(chart.sites,previewGrants);
                    state.siteUnavailable = false;
                    return chart;
                } catch (error) {
                    if (missingMigration(error)) state.siteUnavailable = true;
                    if (error.code === '42501' && active === state) state.runtime.setChartSites([],[]);
                    if (manual) throw error;
                }
            })();
            try { return await state.siteRead; }
            finally { state.siteRead = null; }
        }

        async function editChartSiteAccess(state) {
            if (document.querySelector('.kafari-roster-dialog[open]')) return;
            const editor = makeDialog('卡法瑞 · 地点权限');
            editor.box.classList.add('kafari-roster-dialog');
            const close = addButton(editor.actions,'关闭',()=>editor.box.close());
            editor.box.addEventListener('close',()=>editor.box.remove(),{once:true});
            showStatus(editor,'正在读取地点权限…');
            try {
                const chart = await refreshChartSites(state,true);
                if (!editor.box.open || !chart) return;
                if (!chart.members?.length) { showStatus(editor,'航海团没有参团账号'); return; }

                const form = document.createElement('form'); form.className = 'kafari-roster';
                const accountLabel = document.createElement('label');
                accountLabel.append(document.createTextNode('玩家账号'));
                const accounts = document.createElement('select');
                for(const m of chart.members)accounts.add(new Option(m.label,m.id));
                accounts.value = chart.members.some(m=>m.id===state.account) ? state.account : chart.members[0].id;
                accountLabel.append(accounts); form.append(accountLabel);
                const fields = document.createElement('div'); fields.className = 'kafari-site-grants'; form.append(fields);
                const save = document.createElement('button'); save.textContent = '保存地点权限'; form.append(save);
                let base = new Set(), inputs = [];
                function selectAccount() {
                    const member = chart.members.find(m=>m.id===accounts.value);
                    base = new Set(member.grants);
                    inputs = [];
                    fields.replaceChildren();
                    for (const category of siteCategories) {
                        const sites = chart.sites.filter(s=>s.category===category);
                        if (!sites.length) continue;
                        const group = document.createElement('fieldset');
                        const title = document.createElement('legend'); title.textContent = category; group.append(title);
                        for (const site of sites) {
                            const label = document.createElement('label'), input = document.createElement('input');
                            input.type = 'checkbox'; input.value = site.id; input.checked = base.has(site.id);
                            label.append(input,document.createTextNode(site.name)); group.append(label); inputs.push(input);
                        }
                        fields.append(group);
                    }
                    showStatus(editor,`已开放 ${base.size} / ${chart.sites.length} 处`);
                }
                accounts.onchange = selectAccount;
                selectAccount(); editor.body.append(form);
                form.onsubmit = async event => {
                    event.preventDefault();
                    const checked = new Set(inputs.filter(i=>i.checked).map(i=>i.value));
                    const grant = [...checked].filter(id=>!base.has(id));
                    const revoke = [...base].filter(id=>!checked.has(id));
                    if (!grant.length && !revoke.length) return;
                    save.disabled = accounts.disabled = close.disabled = true;
                    showStatus(editor,'正在保存…');
                    try {
                        await rpc('kafari_update_chart_site_grants', {
                            p_campaign:state.id, p_account:accounts.value, p_grant:grant, p_revoke:revoke
                        });
                        const updated = await refreshChartSites(state,true);
                        if (!updated) return;
                        chart.members = updated.members;
                        selectAccount();
                        showStatus(editor,`已保存 · 已开放 ${base.size} / ${chart.sites.length} 处`);
                    } catch (error) { showStatus(editor,error.message); }
                    finally { save.disabled = accounts.disabled = close.disabled = false; }
                };
            } catch (error) {
                showStatus(editor,missingMigration(error)?'数据库尚未安装卡法瑞地点与权限迁移。':error.message);
            }
        }

        async function open(account, isAdmin, existingOnly = false) {
            if (active || document.querySelector('.kafari-dialog')) return;
            const ui = makeDialog();
            let state;
            let closing = false;
            const close = async () => {
                if (closing) return;
                closing=true;
                try {
                    if (state?.runtime && state.dm && !state.revoked) {
                        state.runtime.pause();
                        if (state.runtime.busy()) throw new Error('等日期对齐完成后再关闭');
                        await enqueue(()=>save(state));
                    }
                    ui.box.close();
                } catch (error) {
                    report(state,error);
                    if(!state?.runtime?.busy()&&confirm('团存档尚未保存，确定关闭海图吗？'))ui.box.close();
                    else closing=false;
                }
            };
            const closeButton = addButton(ui.actions,'关闭',close);
            ui.box.addEventListener('cancel', e=>{e.preventDefault();close();});
            ui.box.addEventListener('close', ()=>{
                if (active===state) active=null;
                clearInterval(state?.interval);
                ui.box.remove();
            },{once:true});
            showStatus(ui,'正在确认权限…');
            try {
                let data = await read(account);
                if (!ui.box.open) return;
                if (!data && isAdmin && !existingOnly) {
                    showStatus(ui,'选择共享这张海图的账号');
                    const id = await pickRoster(ui,account,null);
                    if (!id || !ui.box.open) return;
                    data = await read(account,-1,id);
                }
                if (!data) { showStatus(ui,'此账号尚未加入卡法瑞航海团'); return; }
                if (existingOnly && !data.dm) throw new Error('此航海团不由当前 DM 管理。');
                checkState(data);
                state = { ...data, account, ui, dirty:false, hasOrder:!!data.order };
                active = state;
                showStatus(ui,'正在载入海图…');
                const iframe = document.createElement('iframe');
                iframe.title = '卡法瑞航海图'; iframe.src = 'kafari_v19.html?campaign=8';
                iframe.addEventListener('load', ()=>{
                    if(active!==state)return;
                    enqueue(async ()=>{
                        const runtime=iframe.contentWindow.kafariMap;
                        if(!runtime)throw new Error('海图加载失败');
                        state.runtime=runtime;
                        runtime.configureCampaign({
                            dm:state.dm, hour:state.hour,
                            cursorKey:()=>`${state.id}:${state.account}`,
                            hasOrder:()=>state.hasOrder,
                            pendingOrder:()=>state.order,
                            beforeRun:()=>enqueue(async()=>{
                                await poll(state);
                                if(state.error)throw state.error;
                            }),
                            changed:immediate=>{
                                state.dirty=true;
                                if(immediate)enqueue(async()=>{
                                    state.error=null;
                                    await poll(state);
                                }).catch(e=>report(state,e));
                            },
                            order:async (dest,stop)=>{
                                await rpc('kafari_order',{p_campaign:state.id,p_destination:dest,p_stop:stop});
                                state.order={dest,stop};
                                state.hasOrder=true;showStatus(ui,'指令待执行');
                            }
                        });
                        await mount(state,true);
                        refreshChartSites(state);
                    }).catch(e=>report(state,e)).finally(()=>{
                        if(active!==state||!state.runtime||state.interval||state.revoked)return;
                        let polling=false, siteTicks=0;
                        state.interval=setInterval(()=>{
                            if(polling||document.hidden||iframe.hidden)return;
                            if(++siteTicks%3===0)refreshChartSites(state);
                            polling=true;enqueue(()=>poll(state)).catch(e=>report(state,e)).finally(()=>{polling=false;});
                        },pollMs);
                    });
                },{once:true});
                ui.body.append(iframe);
                if(state.dm){
                    const roster=addButton(ui.actions,'参团账号',async ()=>{
                        if(!state.runtime||state.runtime.busy())return;
                        roster.disabled=true;iframe.hidden=true;state.runtime.pause();
                        try {
                            await enqueue(()=>save(state));
                            await pickRoster(ui,account,state.id,state.hour);
                            await enqueue(()=>poll(state));
                        }catch(e){report(state,e);}
                        finally{roster.disabled=false;iframe.hidden=false;}
                    });
                    ui.actions.insertBefore(roster,closeButton);
                    const permissions=addButton(ui.actions,'地点权限',()=>{if(state.runtime)editChartSiteAccess(state);});
                    ui.actions.insertBefore(permissions,closeButton);
                }
            } catch(error) {
                showStatus(ui,missingMigration(error)?'数据库尚未安装卡法瑞航海团迁移。':error.message);
            }
        }

        async function readAdminState(account) {
            const state = await read(account);
            if (state && !state.dm) throw new Error('此航海团不由当前 DM 管理。');
            if (state) checkState(state);
            return state;
        }

        async function adminSummary(account) {
            const state = await readAdminState(account);
            return state ? { date:toDate(hourDay(state.hour)), members:state.members.length } : null;
        }

        async function editRoster(account) {
            if (active || document.querySelector('.kafari-dialog')) return false;
            const ui = makeDialog('卡法瑞航海团 · 参团名单');
            ui.box.classList.add('kafari-roster-dialog');
            addButton(ui.actions,'关闭',()=>ui.box.close());
            ui.box.addEventListener('close',()=>ui.box.remove(),{once:true});
            showStatus(ui,'正在读取参团名单…');
            try {
                const state = await readAdminState(account);
                if (!ui.box.open) return false;
                showStatus(ui,'');
                const id = await pickRoster(ui,account,state?.id??null,state?.hour);
                if (ui.box.open) ui.box.close();
                return !!id;
            } catch (error) {
                showStatus(ui,missingMigration(error)?'数据库尚未安装卡法瑞航海团迁移。':error.message);
                return false;
            }
        }

        async function changeDate(account, date, confirmCity) {
            return enqueue(async ()=>{
                let state;
                try { state=await read(account); }
                catch(error){ if(missingMigration(error))return false; throw error; }
                if(!state)return false;
                const day=toDay(date);
                if(!state.dm)throw new Error('只有本团 DM 可以调整日期');
                if(!state.members.some(m=>m.id===account))return false;
                checkState(state);
                if(!validDay(day))throw new Error('航海团只接受蒂尔兰历 528 至 537 年的跑团日期。');
                if(active?.id===state.id&&active.runtime){
                    active.runtime.pause();await save(active);state=await read(account);
                }
                state.account=account;
                const city=typeof confirmCity==='function'&&state.members.some(m=>Math.floor(toDay(m.date)/30)<Math.floor(day/30))
                    ? confirmCity() : true;
                await commit(state,day===hourDay(state.hour)?state.hour:day*24,{city});
                return true;
            });
        }
        return { open, changeDate, adminSummary, editRoster };
    }

    const api={ create,toDay,toDate };
    root.KafariCampaign=api;
    if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(globalThis);
