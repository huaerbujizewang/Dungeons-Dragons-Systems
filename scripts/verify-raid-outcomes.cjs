const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '../minigames/dungeon-keeper');
const context = vm.createContext({structuredClone, console});
const html = fs.readFileSync(path.join(root,'index.html'),'utf8');
for (const [, file] of html.matchAll(/<script defer src="([^"?]+)/g)) {
  if (!['game.js','audio.js'].includes(file)) {
    vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});
  }
}
const {Dungeon,DATA} = vm.runInContext('({Dungeon,DATA})',context);

function scene(waves = []) {
  const d = new Dungeon(()=>{},true);
  d.attraction = () => ({party:['fighter'],level:5});
  d.scheduleWaves = () => waves.slice();
  d.startRaid();
  d.units = [];
  d.pending = [];
  d.trapStates = [];
  d.clock = 10;
  return d;
}

function tickUntil(d, condition, seconds = 5) {
  for (let i=0;i<seconds*20 && !condition();i++) d.step(.05);
  assert(condition());
}

for (const waves of [[],[5]]) {
  for (const reload of [false,true]) {
    let d = scene(waves);
    let fighter = d.spawn('fighter','raiders',DATA.entrance);
    const gold = d.gold;
    fighter.hp = 0;
    fighter.deathSaves = {successes:0,failures:0,nextAt:null};
    d.raid.retreat = true;
    if (reload) {
      // A save made by the old version may already be counting down to the bad finish.
      d.raid.finishedAt = d.clock + .1;
      d = new Dungeon(()=>{},true,structuredClone(d.snapshot()));
      d.attraction = () => ({party:['fighter'],level:5});
      fighter = d.units.find(unit=>unit.id===fighter.id);
    }
    for (let i=0;i<25;i++) d.step(.05);
    assert.equal(d.raid.wave,1);
    assert(d.downed(fighter));
    assert.equal(d.raid.finishedAt,undefined);
    tickUntil(d,()=>Boolean(d.lastRaid));
    assert.equal(d.lastRaid.wave,1);
    assert.equal(d.lastRaid.escaped,1,'stable adventurer recovers and exits');
    assert.equal(d.lastRaid.killed,0);
    assert.equal(d.gold,gold,'no kill bounty for a rescued adventurer');
    assert.equal(d.raid?.wave,waves.length ? 2 : undefined);
  }
}

{
  const d = scene();
  const fighter = d.spawn('fighter','raiders',DATA.entrance);
  fighter.hp = 0;
  fighter.deathSaves = {successes:0,failures:0,nextAt:null};
  d.raid.retreat = true;
  d.planFinishingBlows = ()=>{};
  tickUntil(d,()=>!d.raid,22);
  assert.equal(d.lastRaid.escaped,1,'a stalled finishing blow cannot block settlement indefinitely');
}

{
  const d = scene();
  const fighter = d.spawn('fighter','raiders',DATA.entrance);
  const gold = d.gold;
  fighter.hp = 0;
  fighter.deathSaves = {successes:0,failures:2,nextAt:d.clock+.1};
  d.roll = ()=>1;
  tickUntil(d,()=>!d.raid);
  assert.equal(d.lastRaid.killed,1);
  assert.equal(d.lastRaid.earned,d.gold-gold);
  assert(d.lastRaid.earned>0,'a failed death save still pays exactly one bounty');
}

for (const wake of ['natural20','healing-word','aid','three successes','first aid','spare-the-dying']) {
  let d = scene();
  d.entryProtected = ()=>false;
  let fighter = d.spawn('fighter','raiders',DATA.entrance);
  const healer = d.spawn('cleric','raiders',DATA.entrance);
  fighter.hp = 0;
  fighter.deathSaves = {successes:2,failures:2,nextAt:d.clock};
  d.roll = ()=>wake==='three successes' ? 10 : 20;
  const gold = d.gold;
  if (wake === 'natural20' || wake === 'three successes') {
    d.rollDeathSave(fighter);
  } else if (wake === 'first aid') {
    d.raid.firstAid = {helper:healer.id,target:fighter.id,started:d.clock,resolveAt:d.clock};
    assert(d.firstAidAction(healer,.05));
  } else {
    const slot = {'healing-word':1,aid:2,'spare-the-dying':0}[wake];
    assert(d.castSpell(wake,{caster:healer,target:fighter,slot}).ok,wake);
  }
  if (d.downed(fighter)) {
    assert.equal(fighter.deathSaves.nextAt,null,wake+' stabilizes the target');
    assert.equal(fighter.deathSaves.failures,2,wake+' preserves failures while stable');
    tickUntil(d,()=>fighter.hp>0);
  }
  assert(fighter.hp>0,wake+' restores consciousness');
  assert.equal(fighter.deathSaves.failures,2,wake+' retains failures on waking');
  assert.equal(fighter.deathSaves.successes,0);
  assert.equal(fighter.deathSaves.nextAt,null);
  d.restoreHealth(fighter,3);
  assert.equal(fighter.deathSaves.failures,2,'healing again while awake does not erase failures');
  d = new Dungeon(()=>{},true,structuredClone(d.snapshot()));
  fighter = d.units.find(unit=>unit.id===fighter.id);
  fighter.tempHp = 0;
  d.hurt(fighter,fighter.hp);
  assert(d.downed(fighter));
  assert.equal(fighter.deathSaves.failures,2,'reloading and falling again retains the count');
  d.failDeathSave(fighter,1);
  assert.equal(d.raid.killed,1);
  assert.equal(d.gold,gold+fighter.killBounty);
}

for (const merge of [false,true]) {
  const d = scene([5]);
  const old = d.spawn('fighter','raiders',DATA.entrance);
  const waitingGold = d.gold;
  d.settleStranded([old]);
  assert.equal(d.raid.wave,2);
  assert.equal(d.lastRaid.trapped,1);
  assert(old.awaitingParty);
  assert.equal(d.gold,waitingGold,'still-living adventurers do not pay a bounty');
  if (merge) d.mergeStrandedRaiders();
  const gold = d.gold;
  d.hurt(old,999);
  d.killRaider(old);
  assert.equal(d.raid.killed,1);
  assert.equal(d.raid.size,2,'transferred casualty is included in the current wave exactly once');
  assert.equal(d.raid.arrivals,1,'transferred adventurer is not counted as a second arrival');
  assert.equal(d.gold-gold,old.killBounty);
  d.endRaid();
  assert.equal(d.lastAnalysis.waves.reduce((n,wave)=>n+wave.arrivals,0),2);
}

{
  const d = scene();
  const fighter = d.spawn('fighter','raiders',DATA.entrance);
  const named = d.spawn('lorenzo','raiders',DATA.entrance);
  const gold = d.gold;
  const bounty = d.unitStats('raiders',fighter.type,fighter.level).bounty + 950;
  d.settleStranded([fighter,named]);
  d.settleStranded([fighter,named]);
  assert.equal(d.raid.killed,0);
  assert.equal(d.raid.strandedDeaths,2);
  assert.equal(d.raid.earned,bounty);
  assert.equal(d.gold,gold+bounty);
  tickUntil(d,()=>!d.raid,8);
  assert.equal(d.lastAnalysis.waves[0].strandedDeaths,2);
  assert.equal(d.total.strandedDeaths,2);
  assert.equal(d.total.earned,bounty);
  assert.equal(d.gold,gold+bounty,'ending the wave does not pay again');
}

{
  const d = scene();
  d.entryProtected = ()=>false;
  const fighter = d.spawn('fighter','raiders',DATA.entrance);
  const priest = d.spawn('cleric','raiders',DATA.entrance);
  const gold = d.gold;
  d.settleStranded([fighter]);
  const bounty = fighter.killBounty;
  assert(d.tryRevive(priest,d.advancedProfile(priest)));
  assert.equal(d.raid.strandedDeaths,0);
  assert.equal(d.raid.killed,0);
  assert.equal(d.raid.earned,0);
  assert.equal(d.raid.revivedBounty,bounty);
  assert.equal(d.gold,gold);
}

{
  const d = scene([5]);
  const fighter = d.spawn('fighter','raiders',DATA.entrance);
  const gold = d.gold;
  d.hurt(fighter,999);
  const bounty = fighter.killBounty;
  assert.equal(d.gold,gold+bounty);
  d.endRaid();
  const priest = d.spawn('cleric','raiders',DATA.entrance);
  d.entryProtected = ()=>false;
  priest.spellSlots[4] = 1;
  assert(d.tryRevive(priest,d.advancedProfile(priest)));
  assert.equal(priest.spellSlots[2],2,'past-wave death needs the fifth-level spell');
  assert.equal(priest.spellSlots[4],0);
  assert.equal(d.gold,gold);
  assert.equal(d.lastRaid.killed,0);
  assert.equal(d.total.earned,0);
  assert.equal(d.lastAnalysis.waves[0].revivedBounty,bounty);
  assert.equal(d.total.revivedBounty,bounty);
  assert.equal(d.raid.revivedBounty,undefined,'refund is attributed to the original wave');
  assert(!Object.keys(d.lastAnalysis.waves[0].deaths).length);
}

{
  const game = fs.readFileSync(path.join(root,'game.js'),'utf8');
  const reportValues = vm.runInNewContext(game.slice(game.indexOf('  function reportValues('),
    game.indexOf('  function refreshStats('))+'\nreportValues');
  const rows = Object.fromEntries(reportValues({killed:2,escaped:1,earned:48,stolen:0,strandedDeaths:1,revivedBounty:24}));
  assert.equal(rows['击杀'],2);
  assert.equal(rows['受困死亡'],1);
  assert.equal(rows['回收金币'],48);
  assert.equal(rows['复活扣回赏金'],24);
}

console.log('PASS: persistent death-save failures, downed recovery, old saves, wave transitions, unique arrivals, kill bounty, stranded deaths, and cross-wave refunds.');
