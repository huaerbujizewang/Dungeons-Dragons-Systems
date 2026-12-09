"use strict";

const BATTLE_ANALYSIS = (() => {
  const increment = (table,key,amount = 1) => { table[key] = (table[key] ?? 0) + amount; };
  const create = (clock, partial = false) => ({clock,partial,damage:{},visits:{},injuries:{},deaths:{},
    guardDown:0,triggered:0,disarmed:0,control:0});
  const active = d => d.raid && (d.raid.analysis ??= create(d.clock,true));

  function damage(d,unit,amount,source,trap) {
    if (unit.faction !== "raiders" || amount <= 0 || !d.raid) return;
    const report = active(d);
    increment(report.injuries,d.cellAt(unit.x,unit.y),amount);
    const label = trap ? DATA.traps[trap]?.name : source?.faction === "monsters" ? DATA.monsters[source.type]?.name : null;
    increment(report.damage,label ?? "其他来源",amount);
  }

  function sample(d) {
    const report = active(d);
    for (const unit of d.units) {
      if (unit.faction !== "raiders" || unit.hp <= 0) continue;
      const cell = d.cellAt(unit.x,unit.y);
      if (cell >= 0 && unit.reportCell !== cell) {
        increment(report.visits,cell);
        unit.reportCell = cell;
      }
      const control = {
        held: unit.restrainedUntil > d.clock || SPELL_RUNTIME.restraint(d,unit),
        blind: unit.blindUntil > d.clock || SPELL_RUNTIME.has(d,unit,"blind"),
        slow: unit.slowUntil > d.clock || SPELL_RUNTIME.has(d,unit,"slow10"),
        prone: d.prone(unit),
        incapacitated: unit.paralyzedUntil > d.clock || SPELL_RUNTIME.incapacitated(d,unit),
        fear: SPELL_RUNTIME.has(d,unit,"frightened"),
        confused: unit.confusedUntil > d.clock
      };
      const now = Object.keys(control).filter(key=>control[key]);
      report.control += now.filter(key=>!unit.reportControl?.includes(key)).length;
      unit.reportControl = now;
    }
  }

  function finish(d,wave,summary) {
    const report = wave.analysis;
    const day = summary.day;
    const previous = summary.wave > 1 && d.lastAnalysis?.day === day ? d.lastAnalysis : null;
    const layout = d.progress.floors.map((_,index)=>{
      const [width,height] = d.dimensions(index);
      return {width,height,tiles:Array.from({length:height},(_,y)=>
        d.tiles.slice(d.cell(0,y+index*WORLD.stride),d.cell(0,y+index*WORLD.stride)+width).join("")).join("")};
    });
    const current = report ? {...report,seconds:Math.max(0,d.clock-report.clock)} :
      {...create(d.clock,true),seconds:0};
    return {day,layout,waves:[...(previous?.waves ?? []),{...summary,...current}]};
  }

  const table = value => value && typeof value==="object" && !Array.isArray(value) &&
    Object.values(value).every(n=>Number.isFinite(n) && n>=0);
  function valid(report) {
    return report==null || Number.isInteger(report.day) && report.day>=1 &&
      Array.isArray(report.layout) && report.layout.length>=1 && report.layout.length<=3 &&
      report.layout.every(floor=>WORLD.dimensions.some(([width,height])=>floor?.width===width &&
        floor.height===height && typeof floor.tiles==="string" && floor.tiles.length===width*height &&
        /^[0126]+$/.test(floor.tiles))) &&
      Array.isArray(report.waves) && report.waves.length>=1 &&
      report.waves.every((wave,index)=>Number.isSafeInteger(wave?.wave) && wave.wave>=1 &&
        (index===0 || report.waves[index-1].wave<wave.wave) && ["damage","visits","injuries","deaths"].every(key=>table(wave[key])));
  }

  return {create,active,damage,sample,finish,increment,valid};
})();
