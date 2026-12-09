const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '../minigames/dungeon-keeper');
const context = vm.createContext({structuredClone,console});
for (const [,file] of fs.readFileSync(path.join(root,'index.html'),'utf8').matchAll(/<script defer src="([^"?]+)(?:\?[^"]*)?"><\/script>/g)) {
  if (!['game.js','audio.js'].includes(file)) vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});
}
const { Dungeon, DATA, MECHANISMS, BATTLE_ANALYSIS } = vm.runInContext('({Dungeon,DATA,MECHANISMS,BATTLE_ANALYSIS})',context);
assert.deepEqual([...Object.keys(MECHANISMS.doors)],['door','ironDoor','portcullis','stoneGate']);
assert.equal(Object.keys(MECHANISMS.devices).length,5);

function scene(level=7) {
  const d=new Dungeon(()=>{},true);
  const at=(x,y=8)=>d.cell(x,y);
  d.tiles.fill(0);
  d.placements=[];
  d.rooms=[];
  d.progress.population=6;
  for(let x=1;x<=18;x++) d.tiles[at(x)]=1;
  d.vaults=[{cell:at(18),value:70}];
  d.normalizeRooms();
  d.attraction=()=>({party:['ranger','rogue','fighter','mage'],level,levelLabel:'Test'});
  function gate(x,type='stoneGate',open=false) {
    const cell=at(x);
    d.tiles[cell]=2;
    d.mechanisms.doors[cell]={type,open};
    return cell;
  }
  function device(x,type,setup={}) {
    const cell=at(x);
    d.placements.push({type,cell});
    d.mechanisms.devices[cell]={...setup};
    return cell;
  }
  function wire(from,to,action='open',latch=false,join='or') {
    assert.equal(MECHANISMS.link(d,{from,to,action,latch},join),null);
  }
  function begin() {
    assert.equal(d.startRaid(),undefined);
    d.pending=[];
    d.units=[];
    d.raid.search.tiles=d.tiles.slice();
    d.clock=10;
    d.roll=()=>20;
  }
  return {d,at,gate,device,wire,begin};
}

function swingDoor(d,unit,cell) {
  const target=MECHANISMS.attackTarget(d,cell);
  const stats=d.advancedProfile(unit);
  unit.ready ??= d.clock;
  assert(d.attackTurn(unit,target,stats));
  assert.equal(unit.swing.doorCell,cell);
  assert.equal(MECHANISMS.door(d,cell).hp,target.hp,'damage waits for the actual melee impact');
  d.clock=unit.swing.impactAt;
  d.resolveSwing(unit,stats);
}

{
  const {d,at,gate,device,wire,begin}=scene(5);
  const slab=gate(11);
  const holdingLever=device(8,'holdLever');
  wire(holdingLever,slab);
  const spareGate=gate(15,'ironDoor');
  const spareLever=device(6,'lever');
  wire(spareLever,spareGate);
  begin();
  const holder=d.spawn('fighter','raiders',holdingLever);
  const front=d.spawn('paladin','raiders',at(12));
  const rear=d.spawn('rogue','raiders',at(9));
  assert(MECHANISMS.operate(d,holder,holdingLever));
  MECHANISMS.tick(d);
  assert(d.doorOpen(slab));
  const battle=at(12);
  assert(MECHANISMS.mainPartyAction(d,holder,front,[],.05,battle),'the active holder keeps the passage open');
  assert.equal(d.raid.mechanisms.signals[holdingLever].holder,holder.id);

  const state=d.raid.mechanisms;
  state.tasks[rear.id]={cell:spareLever,gate:spareGate,type:'lever',until:d.clock+30};
  state.doorJob={cell:spareGate,helper:rear.id,spot:at(14),until:d.clock+2};
  assert(!MECHANISMS.mainPartyAction(d,rear,front,[],.05,battle),'rear raider drops unrelated jobs to reinforce');
  assert.equal(state.tasks[rear.id],undefined);
  assert.equal(state.doorJob,undefined);
}

{
  const {d,at,gate,device,begin}=scene(3);
  const iron=gate(11,'ironDoor');
  const lever=device(8,'holdLever');
  const game=fs.readFileSync(path.join(root,'game.js'),'utf8');
  const extract=(first,last)=>game.slice(game.indexOf('  function '+first),game.indexOf(last,game.indexOf('  function '+first)));
  function node() {
    return {children:[],style:{setProperty(){}},textContent:'',
      append(...items){this.children.push(...items)},
      replaceChildren(...items){this.children=items}};
  }
  const flatten=part=>typeof part==='string' ? part : [part.textContent,...part.children.map(flatten)].join(' ');
  const panels=new Map();
  const el=id=>panels.get(id) ?? panels.set(id,node()).get(id);
  const ui=vm.runInNewContext([
    extract('refreshUpgrade(', '\n  el("upgrade-open")'),
    extract('fillAttributes(', '\n  function profile('),
    extract('mechanismButton(', '\n  function openLink('),
    extract('mechanismInspector(', '\n  function familiarInspector('),
    extract('familiarInspector(', '\n  function unitMechanismInspector('),
    '({refreshUpgrade,mechanismInspector,familiarInspector})'
  ].join('\n'),{dungeon:d,MECHANISMS,DATA,WORLD:vm.runInContext('WORLD',context),
    sandbox:true,document:{createElement:node},el,setText:(id,text)=>{el(id).textContent=text}});
  ui.refreshUpgrade();
  const summary=flatten(el('upgrade-content'));
  assert.match(summary,/机械机关组合包.*铁门（55 GP）.*铁闸门（50 GP）.*持续拉杆.*购买 · 90 GP/);
  assert.match(summary,/魔法机关组合包.*区域感应器.*秘法锁.*隐藏门/);
  begin();
  const mage=d.spawn('mage','raiders',at(9));
  mage.familiar={hp:1,...d.point(lever),job:{cell:lever,kind:'hold',gate:iron}};
  const pet=node();
  ui.familiarInspector(pet,mage);
  assert.match(flatten(pet),/魔宠.*生命 1\/1.*持续拉住机关.*当前目标 持续拉杆.*联动目标 铁门/);
  mage.familiar.hp=0;
  ui.familiarInspector(pet,mage);
  assert.match(flatten(pet),/生命 0\/1.*已失去/);
  const fighter=d.spawn('fighter','raiders',at(12));
  d.raid.mechanisms.breachJobs={[iron]:{started:d.clock}};
  assert.equal(MECHANISMS.doorActivity(d,iron).status,'集合破门');
  d.dice=()=>10;
  swingDoor(d,fighter,iron);
  const panel=node();
  ui.mechanismInspector(panel,iron,null);
  assert.match(flatten(panel),/交互状态 正在破门.*攻击门体.*10 伤害.*门体 62\/72/);
  d.clock+=DATA.round+.01;
  d.roll=()=>1;
  swingDoor(d,fighter,iron);
  assert.equal(MECHANISMS.doorActivity(d,iron).last.result,'未命中');
  d.raid.mechanisms.blocked[iron]=true;
  assert.equal(MECHANISMS.doorActivity(d,iron).status,'破门失败');
}

{
  const {d,gate,device,wire}=scene();
  const gateA=gate(10);
  wire(device(12,'lever'),gateA);
  assert.match(MECHANISMS.validate(d,4),/从入口不能启动/);
  const gateB=gate(14);
  wire(device(8,'lever'),gateB);
  assert.match(MECHANISMS.validate(d,4),/从入口不能启动/);
}
{
  const {d,gate,device,wire}=scene();
  const slab=gate(13);
  for(const x of [6,7,8,9,10]) wire(device(x,'plate'),slab,'open',false,'and');
  assert.match(MECHANISMS.validate(d,4),/人手/);
}
{
  const {d,gate,device,wire}=scene();
  const slab=gate(10);
  wire(device(8,'holdLever'),slab);
  assert.match(MECHANISMS.validate(d,1),/人手/);
  assert.equal(MECHANISMS.validate(d,2),null);
}
{
  const {d,gate,device,wire,at,begin}=scene();
  const slab=gate(12);
  const a=device(7,'plate');
  const b=device(9,'plate');
  wire(a,slab,'open',false,'and');
  wire(b,slab,'open',false,'and');
  begin();
  const one=d.spawn('fighter','raiders',a);
  const two=d.spawn('rogue','raiders',at(8));
  MECHANISMS.tick(d);
  assert(!d.doorOpen(slab));
  Object.assign(two,d.point(b));
  MECHANISMS.tick(d);
  assert(d.doorOpen(slab));
  const passing=d.spawn('ranger','raiders',slab);
  Object.assign(one,d.point(at(6)));
  MECHANISMS.tick(d);
  assert(d.doorOpen(slab),'do not crush an occupant');
  Object.assign(passing,d.point(at(13)));
  MECHANISMS.tick(d);
  assert(d.doorOpen(slab),'stone door cannot cut off the only exit');
  Object.assign(passing,d.point(at(11)));
  MECHANISMS.tick(d);
  assert(!d.doorOpen(slab));
  assert.equal(d.raid.analysis.triggered,2);
  const resumed=new Dungeon(()=>{},true,structuredClone(d.snapshot()));
  assert(!resumed.doorOpen(slab));
  assert.equal(resumed.mechanisms.links.length,2);
}
for (const downed of [true,false]) {
  const {d,gate,device,wire,at,begin}=scene(3);
  const wood=gate(11,'door',true);
  const plate=device(9,'plate');
  wire(plate,wood,'close');
  begin();
  const body=d.spawn('fighter','raiders',wood);
  const mover=d.spawn('ranger','raiders',at(10));
  const weight=d.spawn('fighter','raiders',plate);
  MECHANISMS.tick(d);
  assert(d.doorOpen(wood),'a standing unit still holds the doorway open');
  body.hp=0;
  if (downed) body.deathSaves={nextAt:d.clock+1,successes:0,failures:0};
  else body.corpseAt=d.clock;
  MECHANISMS.tick(d);
  assert(!d.doorOpen(wood),'a downed unit or corpse cannot jam a door');
  Object.assign(weight,d.point(at(8)));
  MECHANISMS.tick(d);
  for (let i=0;i<160 && d.cellAt(mover.x,mover.y)!==at(13);i++) {
    d.clock+=.05;
    d.walk(mover,at(13),.05);
  }
  assert.equal(d.cellAt(mover.x,mover.y),at(13),'walk through the occupied-looking doorway');
  assert(d.units.includes(body),'non-blocking body can still remain in the scene');
}
{
  const {d,at,begin}=scene();
  begin();
  const shooter=d.spawn('ranger','raiders',at(8));
  const bystander=d.spawn('fighter','raiders',at(10));
  const target=d.spawn('goblin','monsters',at(12));
  assert.equal(d.coverBonus(shooter,target),2);
  bystander.hp=0;
  bystander.deathSaves={nextAt:d.clock+1,successes:0,failures:0};
  assert.equal(d.coverBonus(shooter,target),0,'downed units do not block attacks');
  delete bystander.deathSaves;
  bystander.corpseAt=d.clock;
  assert.equal(d.coverBonus(shooter,target),0,'corpses do not block attacks');
}
{
  const {d,gate,device,wire,at,begin}=scene();
  const slab=gate(10);
  const lever=device(8,'holdLever');
  wire(lever,slab);
  begin();
  const holder=d.spawn('ranger','raiders',lever);
  const guard=d.spawn('goblin','monsters',at(12));
  assert(MECHANISMS.operate(d,holder,lever));
  MECHANISMS.tick(d);
  assert(d.doorOpen(slab));
  holder.hp=0;
  MECHANISMS.tick(d);
  assert(!d.doorOpen(slab));
  assert.equal(d.route(at(12),at(8),null,d.guardTerrain(),guard),null,'guards cannot phase through stone gates');
  assert.equal(MECHANISMS.attackTarget(d,slab),null);
}
{
  const {d,gate,device,wire,at,begin}=scene();
  const slab=gate(11);
  const lever=device(8,'holdLever');
  wire(lever,slab);
  begin();
  const scout=d.spawn('ranger','raiders',at(10));
  const helper=d.spawn('fighter','raiders',at(7));
  d.raid.search.tiles=d.tiles.slice();
  d.raid.mechanisms.seenDevices[lever]=true;
  MECHANISMS.mainPartyAction(d,scout,scout,[],.1);
  assert.equal(d.raid.mechanisms.tasks[helper.id]?.cell,lever);
  d.clock+=DATA.round;
  assert(MECHANISMS.mainPartyAction(d,helper,scout,[],.1));
  MECHANISMS.tick(d);
  assert(d.doorOpen(slab));
  Object.assign(scout,d.point(at(12)));
  d.raid.retreat=true;
  assert(MECHANISMS.mainPartyAction(d,helper,scout,[],.1),'stay at the lever while a teammate is inside');
  Object.assign(scout,d.point(at(10)));
  assert(!MECHANISMS.mainPartyAction(d,helper,scout,[],.1),'release after the last teammate returns');
}
{
  const {d,gate,device,wire,at,begin}=scene();
  const slab=gate(11);
  const lever=device(8,'holdLever');
  wire(lever,slab);
  begin();
  d.raid.size=2;
  d.raid.capacity=15;
  d.raid.search.tiles.fill(0);
  d.spawn('ranger','raiders',at(9));
  d.spawn('fighter','raiders',at(7));
  const trace=[];
  for(let i=0;i<3000 && d.raid?.wave===1;i++) {
    d.step(.05);
    if (i%20===0 && d.raid?.wave===1) trace.push([d.clock,d.raid.search.goal,d.livingRaiders().map(u=>u.x),
      d.raid.mechanisms.seenDevices[lever],JSON.stringify(d.raid.mechanisms.tasks),d.doorOpen(slab)]);
  }
  assert.equal(d.lastRaid?.escaped,2,'a live 7th-level party must enter, loot and exit the gate with its operator');
  assert.equal(d.lastRaid?.stolen,15,JSON.stringify({trace:trace.slice(-12),log:d.log.slice(0,15)}));
}
{
  const {d,gate,at,begin}=scene(5);
  const bars=gate(10,'portcullis');
  const iron=gate(14,'ironDoor');
  d.mechanisms.doors[iron].lock='arcane';
  begin();
  const shooter=d.spawn('ranger','raiders',at(9));
  const target=d.spawn('goblin','monsters',at(11));
  assert(!d.doorOpen(bars) && d.sight(shooter,target) && d.projectilePath(shooter,target));
  assert.equal(d.coverBonus(shooter,target),5);
  const mage=d.spawn('mage','raiders',at(13));
  mage.spellSlots=[4,3,2];
  assert(MECHANISMS.cross(d,mage,iron),'Knock opens the door on the same movement step');
  assert.equal(MECHANISMS.door(d,iron).suppressUntil,d.clock+600);
  assert.equal(mage.spellSlots[1],2);
}
{
  const {d,gate,at,begin}=scene(3);
  const wood=gate(11,'door');
  begin();
  const raider=d.spawn('ranger','raiders',at(10));
  raider.ready=d.clock+DATA.round;
  d.advancedFormation([raider]);
  assert(d.advancedCrossing(raider,d.point(wood),at(12)),'a doorway check never requests a movement pause');
  assert(MECHANISMS.cross(d,raider,wood),'an unlocked door opens even during attack cooldown');
  assert.equal(raider.ready,d.clock+DATA.round,'opening a plain door does not extend combat cooldown');
}
{
  const {d,gate,at,begin}=scene(3);
  const wood=gate(11,'door',true);
  begin();
  const scout=d.spawn('ranger','raiders',wood);
  const follower=d.spawn('fighter','raiders',at(10));
  d.advancedFormation([scout,follower]);
  assert(d.advancedCrossing(follower,d.point(wood),at(13)),'formation adds no extra doorway queue');
}
{
  const {d,gate,device,wire,begin}=scene(3);
  const iron=gate(12,'ironDoor');
  d.placements.push({type:'needle',cell:iron});
  const plate=device(8,'plate');
  wire(plate,iron,'open');
  wire(plate,iron,'disable');
  begin();
  d.spawn('fighter','raiders',plate);
  MECHANISMS.tick(d);
  assert(d.doorOpen(iron) && !MECHANISMS.enabled(d,iron),'the door and its attached needle are independent targets');
}
{
  const {d,gate,device,wire,at,begin}=scene(3);
  const slab=gate(11,'ironDoor',true);
  const close=device(13,'plate');
  wire(close,slab,'close',true);
  assert.equal(MECHANISMS.validate(d,4),null);
  begin();
  const survivor=d.spawn('fighter','raiders',close);
  MECHANISMS.tick(d);
  assert(!d.doorOpen(slab));
  d.raid.retreat=true;
  Object.assign(survivor,d.point(at(12)),{combo:{remaining:1,waiting:false,nextAt:d.clock+60}});
  d.raid.mechanisms.doorJob={cell:slab,helper:999,spot:at(12),until:d.clock+120};
  d.roll=()=>1;
  d.act(survivor,.05,survivor);
  assert.equal(MECHANISMS.escapeBreachStatus(d,survivor),'working','a lone survivor starts a real attack');
  d.act(survivor,.05,survivor);
  assert.equal(survivor.swing?.doorCell,slab);
  d.clock=survivor.swing.impactAt;
  d.resolveSwing(survivor,d.advancedProfile(survivor));
  assert.equal(MECHANISMS.door(d,slab).hp,72,'a genuine miss does not nick the door');
  d.recoverRaidSurvivors([survivor]);
  assert.equal(d.raid.mechanisms.escapeBreaches[slab].hp,72,'the 30-second window starts on the real attack');
  d.clock+=31;
  assert(d.recoverRaidSurvivors([survivor]));
  assert.equal(survivor.hp,0);
  d.endRaid();
  assert.equal(d.lastRaid.strandedDeaths,1);
  assert.equal(d.lastRaid.killed,0);
  assert.equal(d.lastRaid.earned,0);
}
{
  const {d,gate,at,begin}=scene(3);
  const iron=gate(11,'ironDoor');
  d.mechanisms.doors[iron].lock='mundane';
  begin();
  const first=d.spawn('fighter','raiders',at(12));
  const second=d.spawn('fighter','raiders',at(13));
  d.raid.retreat=true;
  d.raid.mechanisms.tried[iron]={force:true};
  d.roll=()=>20;
  d.dice=()=>8;
  d.act(first,.05,first);
  d.act(first,.05,first);
  assert(first.swing,'the nearby fighter starts a normal swing');
  assert.equal(MECHANISMS.door(d,iron).hp,72);
  d.act(second,.05,first);
  assert(!second.swing,'a melee attacker two tiles away cannot deal free damage');
  for (let i=0;i<45 && MECHANISMS.door(d,iron).hp>56;i++) {
    d.clock+=.05;
    for (const fighter of [first,second]) d.act(fighter,.05,first);
  }
  assert.equal(MECHANISMS.door(d,iron).hp,56,'both fighters deal damage after reaching melee range and swinging');
  assert(first.ready>d.clock && second.ready>d.clock);
}
{
  const {d,gate,device,wire,at,begin}=scene(3);
  const slab=gate(11);
  const broken=device(8,'lever');
  const spare=device(9,'lever');
  wire(broken,slab);
  wire(spare,slab);
  begin();
  const scout=d.spawn('ranger','raiders',at(10));
  const helper=d.spawn('fighter','raiders',at(7));
  d.raid.mechanisms.seenDevices[broken]=d.raid.mechanisms.seenDevices[spare]=true;
  d.raid.mechanisms.signals[broken].disabled=true;
  MECHANISMS.mainPartyAction(d,scout,scout,[],.05);
  assert.equal(d.raid.mechanisms.tasks[helper.id]?.cell,spare,'OR picks the usable alternative');
}
for (const [damage,expected] of [[14,'failed'],[15,'working']]) {
  const {d,gate,at,begin}=scene(3);
  const iron=gate(11,'ironDoor');
  d.mechanisms.doors[iron].lock='mundane';
  begin();
  const fighter=d.spawn('fighter','raiders',at(12));
  d.raid.retreat=true;
  d.raid.mechanisms.tried[iron]={force:true};
  d.roll=()=>20;
  d.dice=()=>damage;
  d.act(fighter,.05,fighter);
  d.act(fighter,.05,fighter);
  assert.equal(fighter.swing?.doorCell,iron);
  const started=d.clock;
  d.clock=fighter.swing.impactAt;
  d.resolveSwing(fighter,d.advancedProfile(fighter));
  assert.equal(MECHANISMS.door(d,iron).hp,72-damage);
  d.clock=started+29.99;
  assert.equal(MECHANISMS.escapeBreachStatus(d,fighter),'working');
  d.clock+=.02;
  assert.equal(MECHANISMS.escapeBreachStatus(d,fighter),expected,damage+' damage after 30 seconds');
  if (damage===15) {
    assert.equal(d.raid.mechanisms.escapeBreaches[iron].hp,57,'a successful window starts a fresh 30 seconds');
    d.clock+=30;
    assert.equal(MECHANISMS.escapeBreachStatus(d,fighter),'failed','the next window needs another 15 HP');
  }
}
{
  const {d,gate,at,begin}=scene(3);
  const iron=gate(11,'ironDoor');
  d.mechanisms.doors[iron].lock='mundane';
  begin();
  const fighter=d.spawn('fighter','raiders',at(12));
  d.raid.retreat=true;
  d.roll=()=>1;
  assert(!MECHANISMS.cross(d,fighter,iron),'a failed Strength check leaves the door closed');
  assert(d.raid.mechanisms.breachJobs[iron],'a failed Strength check immediately queues an attack');
  assert.equal(d.raid.mechanisms.escapeBreaches,undefined,'the failed check is not an attack');
  assert.equal(MECHANISMS.door(d,iron).hp,72);
  d.clock+=DATA.round+.01;
  const stats=d.advancedProfile(fighter);
  d.roll=sides=>sides===20 ? 19-stats.toHit-1 : 2;
  fighter.spellEffects=[{status:'bless',until:d.clock+60}];
  d.dice=()=>9;
  d.act(fighter,.05,fighter);
  assert.equal(fighter.swing?.doorCell,iron);
  d.clock=fighter.swing.impactAt;
  d.resolveSwing(fighter,stats);
  assert.equal(MECHANISMS.door(d,iron).hp,63,'Bless supplies the normal attack bonus against AC 19');
}
{
  const {d,gate,at,begin}=scene(5);
  const iron=gate(11,'ironDoor');
  begin();
  const archer=d.spawn('archer','raiders',at(8));
  archer.ready=d.clock;
  archer.ammo=3;
  const ammo=archer.ammo;
  d.roll=()=>20;
  d.dice=()=>12;
  assert(d.attackTurn(archer,MECHANISMS.attackTarget(d,iron),d.advancedProfile(archer)));
  assert.equal(archer.ammo,ammo-1);
  assert.equal(d.shots[0].doorCell,iron);
  assert.equal(MECHANISMS.door(d,iron).hp,72,'a shot does not damage the door at launch');
  for (let i=0;i<45 && d.shots.length;i++) {
    d.clock+=.025;
    d.resolveShots();
  }
  assert.equal(MECHANISMS.door(d,iron).hp,60,'the projectile reaches the closed door');
}
{
  const {d,gate,at,begin}=scene(5);
  const iron=gate(11,'ironDoor');
  begin();
  const paladin=d.spawn('paladin','raiders',at(12));
  const smites=paladin.smiteUses;
  paladin.ready=d.clock;
  assert(d.attackTurn(paladin,MECHANISMS.attackTarget(d,iron),d.advancedProfile(paladin)));
  const replay=new Dungeon(()=>{},true,structuredClone(d.snapshot()));
  const restored=replay.units.find(unit=>unit.id===paladin.id);
  replay.roll=sides=>sides;
  replay.clock=restored.swing.impactAt;
  replay.resolveSwing(restored,replay.advancedProfile(restored));
  assert(MECHANISMS.door(replay,iron).hp<72,'a saved swing still strikes the door on load');
  assert.match(MECHANISMS.doorActivity(replay,iron).last.result,/重击/);
  assert.equal(restored.smiteUses,smites,'creature-only smites stay unused');
}
{
  const {d,gate,at,begin}=scene(3);
  const iron=gate(11,'ironDoor');
  d.mechanisms.doors[iron].lock='mundane';
  for(const x of [10,11,12]) d.tiles[at(x,9)]=1;
  begin();
  const fighter=d.spawn('fighter','raiders',at(12));
  d.raid.retreat=true;
  assert.equal(MECHANISMS.escapeBreachStatus(d,fighter),'clear','do not gate the outcome on a door that can be bypassed');
  d.act(fighter,.1,fighter);
  assert.equal(d.raid.mechanisms.escapeBreaches,undefined);
}
{
  const {d,at,begin}=scene(3);
  begin();
  const adventurer=d.spawn('fighter','raiders',at(9));
  const goblin=d.spawn('goblin','monsters',at(10));
  BATTLE_ANALYSIS.sample(d);
  d.hurt(adventurer,3,{source:goblin});
  Object.assign(adventurer,d.point(at(8)));
  BATTLE_ANALYSIS.sample(d);
  BATTLE_ANALYSIS.sample(d);
  d.hurt(adventurer,999,{trap:'flame'});
  d.hurt(goblin,999,{source:adventurer});
  d.endRaid();
  const report=d.lastAnalysis.waves[0];
  assert.equal(report.visits[at(9)],1);
  assert.equal(report.visits[at(8)],1);
  assert.equal(report.damage[DATA.monsters.goblin.name],3);
  assert.equal(report.injuries[at(9)],3);
  assert.equal(report.deaths[at(8)],1);
  assert.equal(report.guardDown,1);
  assert(report.damage[DATA.traps.flame.name]<999,'overkill is not damage contribution');
  assert.equal(d.lastAnalysis.layout[0].tiles.length,27*17);
}
{
  const {d,at,begin}=scene(5);
  d.scheduleWaves=()=>[4,3];
  begin();
  const old=d.spawn('fighter','raiders',at(13));
  d.settleStranded([old]);
  assert.equal(d.raid.wave,2);
  assert.equal(d.lastRaid.trapped,1);
  assert(d.units.includes(old) && old.awaitingParty && old.hp>0);
  const entrant=d.activeRaiders()[0];
  Object.assign(entrant,d.point(at(12)));
  d.mergeStrandedRaiders();
  assert(!old.awaitingParty && d.activeRaiders().includes(old));
  assert(entrant.speech?.door && old.speech?.door);
  d.settleStranded(d.activeRaiders());
  assert.equal(d.raid.wave,3);
  assert.deepEqual([...d.futureWaves()],[]);
  d.settleStranded(d.livingRaiders());
  assert(d.units.filter(unit=>unit.faction==='raiders').every(unit=>unit.hp===0));
  assert(d.raid.strandedDeaths>0 && d.raid.earned===0 && d.raid.killed===0);
  d.endRaid();
  assert.equal(d.lastAnalysis.waves.length,3);
  assert(BATTLE_ANALYSIS.valid(d.lastAnalysis));
}
{
  const {d,at,begin}=scene(3);
  begin();
  const mage=d.spawn('mage','raiders',at(8));
  const enemy=d.spawn('goblin','monsters',at(10));
  enemy.spellSlots=[3];
  mage.maxHp=40;
  mage.hp=40;
  mage.tempHp=0;
  d.roll=()=>1;
  assert(d.castSpell('magic-missile',{caster:enemy,target:mage}).ok);
  assert.equal(mage.hp,34,'save the reaction for substantial damage');
  assert(d.effects.filter(effect=>effect.shape==='missile').every(effect=>effect.homingTarget===mage.id));
  const slots=mage.spellSlots[0];
  d.clock+=DATA.round+.1;
  d.roll=sides=>sides;
  assert(d.castSpell('magic-missile',{caster:enemy,target:mage}).ok);
  assert.equal(mage.spellSlots[0],slots-1);
  assert.equal(mage.hp,34,'shield blocks every dart from the cast');
}
{
  const {d,at,begin}=scene(5);
  begin();
  const warrior=d.spawn('fighter','raiders',at(8));
  const priest=d.spawn('cleric','raiders',at(9));
  const before=d.gold;
  d.hurt(warrior,999);
  assert(warrior.corpseAt!=null && d.raid.killed===1);
  assert(d.tryRevive(priest,d.advancedProfile(priest)));
  assert.equal(warrior.hp,1);
  assert.equal(d.raid.killed,0);
  assert.equal(d.gold,before);
  assert.equal(priest.diamonds,0);
  assert.equal(priest.spellSlots[2],1);
}
{
  const {d,at,begin}=scene(5);
  begin();
  const old=d.spawn('fighter','raiders',at(8));
  d.hurt(old,999);
  d.raid.queuedWaves=[5];
  const first=d.raid.number;
  d.endRaid();
  assert.equal(d.raid.wave,2);
  assert.equal(old.deathRaid,first);
  assert(d.units.includes(old));
  const priest=d.spawn('cleric','raiders',at(9));
  priest.diamonds=2;
  assert.equal(d.tryRevive(priest,d.advancedProfile(priest)),false,'third-level slot cannot revive a previous-wave casualty');
  assert.equal(priest.spellSlots[2],2);
  assert.equal(priest.diamonds,2);
  assert.equal(old.hp,0);
  const recent=d.spawn('rogue','raiders',at(10));
  d.hurt(recent,999);
  assert(d.tryRevive(priest,d.advancedProfile(priest)),'skip the ineligible old corpse and revive a current-wave casualty');
  assert.equal(recent.hp,1);
  assert.equal(old.hp,0);
  assert.equal(priest.spellSlots[2],1);
  d.clock+=DATA.round+.01;
  priest.spellSlots[4]=1;
  assert(d.tryRevive(priest,d.advancedProfile(priest)),'spend a fifth-level slot to revive a previous-wave casualty');
  assert.equal(old.hp,1);
  assert.equal(priest.spellSlots[4],0);
  assert.equal(priest.spellSlots[2],1);
  assert.equal(priest.diamonds,0);
  assert.equal(d.lastRaid.killed,0);
}
{
  const {d,gate,device,wire,at,begin}=scene(3);
  const slab=gate(11);
  const lever=device(8,'holdLever');
  wire(lever,slab);
  begin();
  const scout=d.spawn('ranger','raiders',at(10));
  const mage=d.spawn('mage','raiders',at(7));
  d.raid.mechanisms.seenDevices[lever]=true;
  d.raid.mechanisms.known[slab+':open']=true;
  MECHANISMS.mainPartyAction(d,scout,scout,[],.05);
  assert.equal(mage.familiar.job.cell,lever);
  for(let i=0;i<30;i++) { d.clock+=.05; MECHANISMS.tick(d,.05); }
  assert(d.doorOpen(slab) && mage.familiar.job.kind==='hold');
  assert.equal(d.raid.mechanisms.signals[lever].holder,undefined);
  const trap={cell:at(12),type:'arrows',ready:0};
  d.trapStates=[trap];
  delete mage.familiar.job;
  d.clock+=DATA.round;
  Object.assign(mage.familiar,d.point(at(11)));
  assert(MECHANISMS.familiarTrap(d,trap));
  for(let i=0;i<30;i++) { d.clock+=.05; MECHANISMS.tick(d,.05); d.triggerTraps(); }
  assert.equal(mage.familiar.hp,0);
  assert(trap.ready>d.clock);
}
{
  const {d,gate,device,wire,at,begin}=scene(3);
  const slab=gate(11);
  const plate=device(8,'plate');
  wire(plate,slab);
  begin();
  const scout=d.spawn('ranger','raiders',at(10));
  const helper=d.spawn('fighter','raiders',at(7));
  d.raid.mechanisms.seenDevices[plate]=true;
  d.raid.mechanisms.known[slab+':open']=true;
  MECHANISMS.mainPartyAction(d,scout,scout,[],.05);
  MECHANISMS.mainPartyAction(d,helper,scout,[],.05);
  MECHANISMS.tick(d);
  assert.equal(helper.plateWeights,0);
  assert(d.doorOpen(slab) && d.cellAt(helper.x,helper.y)!==plate);
}
console.log('PASS: layouts, heatmaps, stone interlock, variable waves and merge, homing missiles and Shield, Revivify, familiars and weights.');
