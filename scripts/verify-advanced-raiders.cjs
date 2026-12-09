const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '../minigames/dungeon-keeper');
const context = vm.createContext({ structuredClone, console });
for (const [, file] of fs.readFileSync(path.join(root, 'index.html'), 'utf8')
  .matchAll(/<script defer src="([^"?]+)(?:\?[^"]*)?"><\/script>/g)) {
  if (!['game.js', 'audio.js'].includes(file)) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
}
const { Dungeon, DATA, MAINLINE, SPELL_RUNTIME } = vm.runInContext('({Dungeon,DATA,MAINLINE,SPELL_RUNTIME})', context);

assert.equal(Math.max(...DATA.tiers.map(tier => tier.level)), 5);
assert(MAINLINE.chapters.every(chapter => chapter.level < 7));
const waves = new Dungeon(() => {}, true);
waves.attraction = () => ({level:waves.followupLevel ?? 3,party:['fighter','ranger','rogue'],levelLabel:'Test'});
waves.scheduleWaves = () => [2];
waves.startRaid();
assert.equal(waves.advancedRaid(), true);
const previous = waves.raid;
assert.equal(waves.units.find(unit=>unit.faction==='raiders').type,'ranger');
waves.advancedState().attempts[99] = {result:'failed'};
waves.raid = null;
waves.followupLevel = 2;
waves.startRaid(previous);
assert.equal(waves.raid.wave, 2);
assert.equal(waves.advancedRaid(), false);
assert.equal(waves.raid.advanced, undefined);

function scene(type, sideRoute = false) {
  const d = new Dungeon(() => {}, true);
  const spot = x => d.cell(x,8);
  const cell = spot(10), goal = spot(13);
  d.startRaid();
  d.pending = [];
  d.units = [];
  d.tiles.fill(0);
  for (let x=3;x<=13;x++) d.tiles[spot(x)] = 1;
  if (sideRoute) for (let x=8;x<=12;x++) d.tiles[d.cell(x,9)] = 1;
  d.tiles[cell] = type === 'needle' ? 2 : 1;
  Object.assign(d.raid,{level:7,size:3,search:{tiles:d.tiles.slice(),checked:[],vaults:[],drops:[],goal,planAt:Infinity,observeAt:Infinity}});
  d.clock = 10;
  d.entryProtected = () => false;
  const scout = d.spawn('ranger','raiders',spot(9));
  const rogue = d.spawn('rogue','raiders',spot(8));
  const shield = d.spawn('fighter','raiders',spot(7));
  const trap = {type,cell,ready:0};
  d.trapStates = [trap];
  d.roll = () => 20;
  return {d,scout,rogue,shield,cell,goal,trap,spot};
}
{
  const {d,scout,rogue,shield,cell} = scene('arrows');
  assert.equal(d.advancedFormation([rogue,shield,scout]),scout);
  scout.blindUntil = d.clock+2;
  assert.notEqual(d.advancedFormation([rogue,shield,scout]),scout);
  delete scout.blindUntil;
  assert.equal(d.advancedFormation([rogue,shield,scout]),scout);
  d.advancedNotice(scout,d.advancedProfile(scout));
  assert(scout.knownTraps.includes(cell) && rogue.knownTraps.includes(cell));
}

for (const [level,roll,result] of [[3,3,'broken'],[3,4,'cross'],[7,10,'cross'],[2,1,undefined]]) {
  const {d,scout,rogue,cell,goal,trap,spot} = scene('flame',true);
  d.raid.level=level;
  d.units=[scout];
  d.advancedReveal(scout,trap);
  let checks=0;
  d.roll=sides=>{
    if (sides===10) checks++;
    return roll;
  };
  if (d.advancedRaid()) {
    assert(d.advancedCrossing(scout,d.point(cell),goal));
    d.units.push(rogue);
    rogue.knownTraps=[cell];
    Object.assign(rogue,d.point(spot(9)));
    assert(d.advancedCrossing(rogue,d.point(cell),goal));
    const saved = new Dungeon(()=>{},true,structuredClone(d.snapshot()));
    assert.equal(saved.advancedState().attempts[cell].result,result,'route decision survives save and load');
  } else {
    assert.equal(d.advancedBreakTrap(scout,trap),false);
    assert.equal(d.raid.advanced,undefined);
  }
  assert.equal(checks,level>=3 ? 1 : 0,'one roll per trap per wave, advanced only');
  assert.equal(Boolean(trap.disabled),result==='broken');
  assert(!d.raid.retreat,'passing a trap never orders a retreat');
  if (result==='cross') {
    Object.assign(scout,d.point(cell));
    const hp=scout.hp;
    d.triggerTraps();
    assert(d.raid.engaged && (trap.ready>d.clock || scout.hp<hp),'pass through a live trigger');
  }
}

{
  const {d,scout,rogue,cell,trap} = scene('needle');
  d.roll=()=>1;
  assert(d.advancedCheck(rogue,'tools')>=15,'Reliable Talent still applies to trained checks');
  d.advancedReveal(scout,trap);
  d.tryNeedle(scout,cell);
  assert(trap.disabled && !trap.ready,'known needles can be smashed before triggering');
}

{
  const {d,scout,rogue,shield,cell,goal,trap} = scene('flame');
  scout.hp=1;
  shield.hp=rogue.hp+10;
  d.advancedReveal(scout,trap);
  d.roll=sides=>sides===10 ? 4 : sides;
  assert(!d.advancedCrossing(scout,d.point(cell),goal));
  assert.equal(d.advancedState().rush.lead,shield.id);
  for (let i=0;i<120 && !d.advancedState().rush?.follow;i++) {
    d.clock+=.05;
    for (const ally of [scout,rogue,shield]) d.advancedRushAction(ally,[],.05);
    d.triggerTraps();
  }
  assert(d.advancedState().rush?.follow && trap.ready>d.clock,'the healthiest fighter goes first and sets it off');
  d.clock+=.05;
  d.advancedRushAction(scout,[],.05);
  assert.equal(scout.hp,1,'leave room for the blast before following');
  assert(scout.trapHurryUntil>d.clock,'the wounded scout follows instead of going back to the hall');
  const exit=d.advancedState().rush.exit;
  for (let i=0;i<60 && d.cellAt(scout.x,scout.y)!==exit;i++) {
    d.clock+=.05;
    for (const ally of [shield,scout,rogue]) d.advancedRushAction(ally,[],.05);
    d.triggerTraps();
  }
  assert.equal(d.cellAt(scout.x,scout.y),exit,'the scout makes it through during the cooldown');
  assert(!d.raid.retreat);
}

{
  const {d,scout,rogue,shield,cell,goal,trap} = scene('flame');
  shield.hp=rogue.hp+10;
  d.advancedReveal(scout,trap);
  assert(!d.advancedCrossing(scout,d.point(cell),goal));
  shield.restrainedUntil=d.clock+60;
  d.roll=sides=>sides===10 ? 4 : sides;
  assert(d.advancedCrossing(scout,d.point(cell),goal),'do not wait on a restrained point raider');
  assert(!d.raid.retreat);
}

{
  const {d,scout,rogue,cell,trap} = scene('needle');
  d.trapStats = type => ({...Dungeon.prototype.trapStats.call(d,type),noticeDC:17});
  const rolls = [1,20];
  d.roll = () => rolls.shift();
  d.advancedFormation([scout,rogue]);
  d.advancedNotice(scout,d.advancedProfile(scout),cell);
  assert(!scout.knownTraps?.includes(cell));
  d.clock += DATA.round;
  d.advancedNotice(scout,d.advancedProfile(scout),cell);
  assert.equal(rolls.length,1,'the same scout cannot reroll the same search');
  scout.restrainedUntil = d.clock+10;
  Object.assign(rogue,{x:scout.x,y:scout.y});
  assert.equal(d.advancedFormation([scout,rogue]),rogue);
  d.advancedNotice(rogue,d.advancedProfile(rogue),cell);
  assert(rogue.knownTraps.includes(trap.cell),'a replacement scout gets their own check');
}

{
  const {d,scout,rogue,shield,spot} = scene('arrows');
  d.trapStates = [];
  const mage = d.spawn('mage','raiders',spot(7));
  const dragon = d.spawn('youngRed','monsters',spot(12));
  d.hurt(dragon,15,{source:mage,damageType:'火焰'});
  assert.equal(d.advancedState().resistance[dragon.id]['火焰'],2);
  const profile = d.advancedProfile(mage);
  const before = mage.spellSlots[2];
  d.advancedSpells(mage,profile,[{enemy:dragon,distance:5}]);
  assert.equal(mage.spellSlots[2],before,'avoid known-immune fireball even against a single strong enemy');
  const web = {id:'webtest',kind:'web',source:mage.id,slot:2,shape:'cube',radius:5,until:d.clock+60,
    concentration:'webtest',...d.point(spot(9))};
  d.raid.spellZones = [web];
  mage.concentration = web.id;
  SPELL_RUNTIME.tick(d);
  assert.equal(mage.concentration,undefined,'drop allied-only web');
  shield.hp = 0;
  shield.deathSaves = {nextAt:d.clock+10,failures:0,successes:0};
  dragon.hp = 0;
  d.localAidSafe = () => true;
  d.advancedProfile = unit => ({...Dungeon.prototype.advancedProfile.call(d,unit),skills:{medicine:unit===scout ? 2 : 0}});
  d.planFirstAid([rogue,scout]);
  assert.equal(d.raid.firstAid.helper,scout.id);
}

{
  const {d,scout,rogue,spot} = scene('arrows');
  d.trapStates=[];
  Object.assign(scout,d.point(spot(12)),{hp:0,deathSaves:{nextAt:d.clock+10,failures:0,successes:0}});
  const paladin=d.spawn('paladin','raiders',spot(4));
  d.planFirstAid([rogue,paladin]);
  assert.equal(d.raid.firstAid?.helper,rogue.id,'a distant paladin does not veto nearby first aid');
}

{
  const {d,scout,rogue,goal} = scene('arrows');
  d.raid.search.goal=goal;
  d.recoverRaidSurvivors([scout,rogue]);
  d.clock+=3.01;
  d.recoverRaidSurvivors([scout,rogue]);
  assert.equal(d.raid.search.goal,null,'replan a stalled advance promptly');
  assert.equal(d.raidRecovery.avoidGoal,goal);
  assert(!d.raid.retreat,'retry before ordering a retreat');
}

for (const level of [2,5]) {
  const {d}=scene('arrows');
  const at=(x,y)=>d.cell(x,y);
  d.raid.level=level;
  d.raid.size=4;
  d.trapStates=[];
  d.units=[];
  d.tiles.fill(0);
  for (let x=1;x<=10;x++) d.tiles[at(x,8)]=1;
  for (let y=9;y<=12;y++) d.tiles[at(10,y)]=1;
  for (let y=11;y<=14;y++) for (let x=9;x<=13;x++) d.tiles[at(x,y)]=1;
  d.tiles[at(8,8)]=2;
  d.raid.mechanisms.doors[at(8,8)]={open:true,manual:true,hp:18};
  d.raid.search={tiles:d.tiles.slice(),checked:[],vaults:[],drops:[],goal:at(10,12),planAt:Infinity};
  d.roll=sides=>Math.ceil(sides/2);
  const paladin=d.spawn('paladin','raiders',at(10,11));
  const followers=[d.spawn('cleric','raiders',at(7,8)),d.spawn('fighter','raiders',at(6,8)),
    d.spawn('ranger','raiders',at(5,8))];
  paladin.hp=paladin.maxHp=300;
  const guard=d.spawn('goblin','monsters',at(11,11));
  guard.hp=guard.maxHp=300;
  guard.battleOrder={kind:'hold'};
  const strikes=new Set();
  const attack=d.attack.bind(d),cast=d.castSpell.bind(d);
  d.attack=(unit,enemy,...args)=>{
    if (enemy===guard) strikes.add(unit.id);
    return attack(unit,enemy,...args);
  };
  d.castSpell=(id,args)=>{
    const result=cast(id,args);
    if (result.ok && args.target===guard) strikes.add(args.caster?.id);
    return result;
  };
  assert(followers.every(unit=>!d.sight(unit,guard)),'the rear rank starts behind the corner');
  for (let i=0;i<560 && d.raid && !followers.every(unit=>strikes.has(unit.id));i++) d.step(.05);
  assert(followers.every(unit=>unit.x>9 && strikes.has(unit.id)),
    'everyone rounds the corner and joins the fight, level '+level+'; '+JSON.stringify(d.units.map(u=>[u.type,u.x,u.y,u.target])));
}

console.log('PASS: per-wave AI gate, scouting, trap rush, spell memory, first aid, stalled-route recovery and combat reinforcements.');

if (process.argv[2]) {
  const save=JSON.parse(fs.readFileSync(process.argv[2],'utf8').replace(/^\uFEFF/,''));
  const state=save.state;
  assert(state?.raid,'the optional fixture must contain a running raid');
  const {wave,number}=state.raid;
  const random=Object.create(Math);
  context.Math=random;
  for (const seed of [1729,6047,9887]) {
    let value=seed;
    random.random=()=>((value=(Math.imul(value,1664525)+1013904223)>>>0)/4294967296);
    const replay=new Dungeon(()=>{},save.mode==='sandbox',structuredClone(state));
    for (let i=0;i<6400 && replay.raid?.number===number;i++) replay.step(1/40);
    assert.equal(replay.lastRaid?.number,number,`wave ${wave} did not finish with seed ${seed}`);
    console.log(`PASS: imported wave ${wave} finished in ${(replay.clock-state.clock).toFixed(1)}s (seed ${seed}).`);
  }
}
