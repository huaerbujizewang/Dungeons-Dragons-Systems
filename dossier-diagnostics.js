// Loaded only on an administrator's dossier. No network or persistent storage.
export function attach(allowed, gear) {
    const modal = document.getElementById('dossier-modal');
    if (!allowed() || modal.querySelector('[data-diagnostics]')) return;
    const tabs = modal.querySelector('.dossier-tabs');
    const box = modal.querySelector('.dossier-content');
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.diagnostics = '';
    button.style.cssText = 'background:none;color:#eac682;border:0;cursor:pointer;font:13px sans-serif;white-space:nowrap;padding:4px 8px';
    button.textContent = '性能诊断';
    tabs.insertBefore(button, tabs.lastElementChild);
    tabs.style.flexWrap = 'wrap';
    let stop;
    button.onclick = () => {
        if (!allowed()) return stop?.(false);
        if (stop) return stop(true);
        const started = performance.now();
        const controller = new AbortController();
        const listen = (el, type, fn) => el.addEventListener(type, fn, {signal:controller.signal, passive:true});
        const stats = {};
        const restore = [];
        let lastInput = -Infinity, longest = 0, frames = 0, scrolls = 0, wheels = 0, inputLag = 0;
        let previous = started, raf;
        const gaps = [], tasks = [], animationFrames = [], errors = [];
        let longFrameCount = 0, networkCount = 0;
        const ms = value => Math.round(value * 100) / 100;
        function measure(obj, key) {
            const fn = obj[key];
            if (typeof fn !== 'function') return;
            const entry = stats[key] = {calls:0, scrollCalls:0, total:0, max:0};
            obj[key] = function (...args) {
                const t = performance.now();
                entry.calls++;
                if (t - lastInput < 500) entry.scrollCalls++;
                try { return fn.apply(this, args); }
                finally {
                    const elapsed = performance.now() - t;
                    entry.total += elapsed;
                    entry.max = Math.max(entry.max, elapsed);
                }
            };
            restore.push(() => { obj[key] = fn; });
        }
        measure(window, 'renderCombatTab');
        for (const key of ['stat','ability','row','description','combatStats']) measure(gear,key);
        listen(box,'scroll',() => { scrolls++; lastInput = performance.now(); });
        listen(box,'wheel',event => {
            wheels++;
            lastInput = performance.now();
            inputLag = Math.max(inputLag, lastInput - event.timeStamp);
        });
        const record = message => {
            if (errors.length < 8) errors.push('+' + ms(performance.now()-started) + 'ms ' + String(message).replace(/https?:\/\/\S+/g,'[URL]').slice(0,180));
        };
        listen(window,'error',e => record(e.message + ' L' + e.lineno + ':' + e.colno));
        listen(window,'unhandledrejection',e => record(e.reason?.message || 'Promise rejected'));
        const supported = window.PerformanceObserver?.supportedEntryTypes || [];
        const observer = supported.includes('longtask')
            ? new PerformanceObserver(list => collect(list.getEntries())) : null;
        function collect(entries) {
            for (const item of entries) {
                if (item.startTime >= started && item.duration >= 50) tasks.push([ms(item.startTime-started),ms(item.duration)]);
            }
        }
        observer?.observe({type:'longtask'});
        function collectFrames(entries) {
            for (const item of entries) {
                if (item.startTime < started) continue;
                longFrameCount++;
                if (animationFrames.length === 8 && item.duration <= animationFrames[7][1]) continue;
                const end = item.startTime + item.duration;
                const scripts = (item.scripts || []).reduce((top, script) => !top || script.duration > top.duration ? script : top, null);
                const script = scripts ? [ms(scripts.duration), scripts.sourceFunctionName || '', safeSource(scripts.sourceURL)] : null;
                animationFrames.push([ms(item.startTime-started), ms(item.duration), ms(item.blockingDuration),
                    item.renderStart > 0 ? ms(end-item.renderStart) : null,
                    item.styleAndLayoutStart > 0 ? ms(end-item.styleAndLayoutStart) : null, script]);
                animationFrames.sort((a,b) => b[1]-a[1]);
                if (animationFrames.length > 8) animationFrames.pop();
            }
        }
        function safeSource(value) {
            if (!value) return '';
            try {
                const url = new URL(value, location.href);
                return url.origin === location.origin ? url.pathname.split('/').pop() : '[外部脚本]';
            } catch { return ''; }
        }
        const frameObserver = supported.includes('long-animation-frame')
            ? new PerformanceObserver(list => collectFrames(list.getEntries())) : null;
        frameObserver?.observe({type:'long-animation-frame'});
        function collectRequests(entries) {
            for (const item of entries) {
                if (item.startTime < started || !['fetch','xmlhttprequest'].includes(item.initiatorType)) continue;
                networkCount++;
            }
        }
        const requestObserver = supported.includes('resource')
            ? new PerformanceObserver(list => collectRequests(list.getEntries())) : null;
        requestObserver?.observe({type:'resource'});
        function frame() {
            if (!allowed() || modal.style.display === 'none') return stop(false);
            const now = performance.now(), dt = now - previous;
            frames++;
            longest = Math.max(longest, dt);
            if (dt >= 100) gaps.push([ms(previous-started),ms(dt),now-lastInput < dt+500 ? '滚动附近' : '其他']);
            previous = now;
            raf = requestAnimationFrame(frame);
        }
        const slowest = rows => JSON.stringify(rows.sort((a,b)=>b[1]-a[1]).slice(0,8));
        stop = show => {
            if (!stop) return;
            stop = null;
            cancelAnimationFrame(raf);
            controller.abort();
            if (observer) { collect(observer.takeRecords()); observer.disconnect(); }
            if (frameObserver) { collectFrames(frameObserver.takeRecords()); frameObserver.disconnect(); }
            if (requestObserver) { collectRequests(requestObserver.takeRecords()); requestObserver.disconnect(); }
            restore.forEach(fn => fn());
            button.textContent = '性能诊断';
            if (!allowed()) { button.remove(); return; }
            if (!show) return;
            const lines = [
                (location.pathname.endsWith('bestiary.html') ? '怪物图鉴' : '队友档案') + ' | ' + ms(performance.now()-started) + ' ms',
                '滚轮 ' + wheels + ' 次，滚动 ' + scrolls + ' 次，最大滚轮事件延迟 ' + ms(inputLag) + ' ms',
                '采样 ' + frames + ' 帧，最长帧间隔 ' + ms(longest) + ' ms',
                '以下为最慢 8 项 [开始时间, 持续时间]，单位 ms',
                '帧间隔 ≥100 ms：' + gaps.length + ' 次 ' + slowest(gaps),
                observer ? '主线程长任务 ≥50 ms：' + tasks.length + ' 次 ' + slowest(tasks) : '浏览器不支持主线程长任务监测',
                frameObserver
                    ? '浏览器长动画帧 ≥50 ms：' + longFrameCount + ' 次。最慢项 [开始, 总时长, 阻塞, 渲染阶段, 布局阶段起至帧尾, 最慢脚本 [时长, 函数, 文件]]：' + JSON.stringify(animationFrames)
                    : '浏览器不支持长动画帧监测',
                requestObserver ? '采样期间启动并完成的 Fetch/XHR：' + networkCount + ' 次' : '浏览器不支持资源计时',
                '函数：调用次数 / 滚动附近次数 / 总耗时 / 最长耗时 (ms)',
                ...Object.entries(stats).map(([k,v])=>k + ': ' + [v.calls,v.scrollCalls,ms(v.total),ms(v.max)].join(' / ')),
                '脚本错误：' + (errors.join('\n') || '无')
            ];
            report(lines.join('\n'));
        };
        listen(document,'visibilitychange',() => { if (document.hidden) stop(false); });
        listen(window,'pagehide',() => stop(false));
        listen(tabs.lastElementChild,'click',() => stop(false));
        button.textContent = '停止诊断';
        raf = requestAnimationFrame(frame);
    };
}

function report(text) {
    const dialog = document.createElement('dialog');
    dialog.style.cssText = 'width:min(540px,85vw);background:#202124;color:#eee;border:1px solid #666;border-radius:6px;padding:18px';
    dialog.innerHTML = '<strong>性能诊断报告</strong><textarea readonly aria-label="诊断结果" style="display:block;box-sizing:border-box;width:100%;height:min(52vh,390px);background:#151617;color:#eee;font:14px/1.6 monospace;margin:14px 0;padding:10px"></textarea><button type="button">复制报告</button> <button type="button">关闭</button>';
    const area = dialog.querySelector('textarea');
    const [copy,close] = dialog.querySelectorAll('button');
    area.value = text;
    copy.onclick = async () => {
        try { await navigator.clipboard.writeText(text); copy.textContent = '已复制'; }
        catch { area.select(); copy.textContent = '请手动复制'; }
    };
    close.onclick = () => dialog.close();
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
}
