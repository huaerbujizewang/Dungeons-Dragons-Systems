const SheetGear = (() => {
    const labels = { ac:'护甲等级', hp:'生命值', speed:'速度', str:'力量', dex:'敏捷', con:'体质', int:'智力', wis:'感知', cha:'魅力', traits:'特性', actions:'动作', bonus_actions:'附赠动作', reactions:'反应', legendary_actions:'传奇动作', mythic_actions:'神话动作' };
    const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const items = data => Array.isArray(data.equipment) ? data.equipment.filter(item => item?.name) : [];
    const effects = item => Array.isArray(item.effects) ? item.effects.filter(e => e?.target && e.value != null) : [];

    function description(value) {
        return String(value ?? '').split(/\r\n?|\n/).map(line => {
            const safe = esc(line);
            if (line.includes('**')) return safe.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
            // Only short headings followed by body text, never a whole introductory sentence.
            return safe.replace(/^(\s*)([\p{L}\d·]{1,12}(?:（[^（）]{1,20}）|\([^()]{1,20}\))?。)(?=\s*\S)/u, '$1<b>$2</b>');
        }).join('<br>');
    }

    function tip(text, detail) {
        if (!detail) return esc(text);
        return '<button type="button" class="sheet-gear-link" title="' + esc(detail) + '" aria-haspopup="dialog">' + esc(text) + '</button>';
    }

    function stat(data, key, value) {
        const lines = [];
        for (const item of items(data)) {
            for (const effect of effects(item)) {
                if (effect.target === key || effect.target === labels[key]) lines.push(item.name + '：' + effect.value);
            }
        }
        return tip(value, lines.length ? (labels[key] || key) + '：' + value + '\n' + lines.join('\n') : '');
    }

    function ability(data, section, name) {
        const sources = items(data).filter(item => effects(item).some(e => e.target === section && e.value === name));
        return tip(name, sources.length ? '装备赋予：' + sources.map(item => item.name).join('、') : '');
    }

    function row(data, combat = false) {
        const list = items(data);
        if (!list.length) return '';
        const content = list.map(item => {
            const lines = [item.type, item.rarity, item.attunement ? '需要同调' : ''].filter(Boolean);
            const detail = [item.name, lines.join(' · '), item.desc, ...effects(item).map(e => (labels[e.target] || e.target) + '：' + e.value)];
            return tip(item.name + (item.quantity > 1 ? ' ×' + item.quantity : ''), detail.filter(Boolean).join('\n'));
        }).join('、');
        return combat ? '<div class="props-row"><div class="props-key">装备</div><div class="props-val">' + content + '</div></div>'
            : '<div class="property-line"><strong>装备：</strong>' + content + '</div>';
    }

    function combatStats(data) {
        for (const key of ['ac','hp','speed']) {
            const el = document.getElementById('combat-' + key);
            el.innerHTML = stat(data, key, el.textContent);
        }
    }

    document.addEventListener('click', event => {
        const button = event.target.closest('.sheet-gear-link');
        if (!button) return;
        const dialog = document.createElement('dialog');
        dialog.className = 'sheet-gear-dialog';
        dialog.setAttribute('aria-label', button.textContent);
        dialog.innerHTML = '<form method="dialog"><button aria-label="关闭">×</button></form><div></div>';
        dialog.querySelector('div').textContent = button.title;
        dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
        dialog.addEventListener('close', () => dialog.remove());
        document.body.append(dialog);
        dialog.showModal();
    });
    return { description, stat, ability, row, combatStats };
})();
