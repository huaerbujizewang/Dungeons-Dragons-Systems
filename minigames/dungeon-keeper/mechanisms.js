"use strict";

const MECHANISMS = (() => {
  const doors = {
    door:{name:"木门",icon:"▤",color:"#c89d70",cost:12,ac:15,hp:18,dc:15},
    ironDoor:{name:"铁门",icon:"▣",color:"#aebac2",cost:55,ac:19,hp:72,dc:25,pack:"mechanical"},
    portcullis:{name:"铁闸门",icon:"▥",color:"#aebac2",cost:50,ac:19,hp:72,dc:20,pack:"mechanical"},
    stoneGate:{name:"厚重石门",icon:"▦",color:"#aea99c",cost:0,solid:true}
  };
  const devices = {
    plate:{name:"压力板",icon:"▱",color:"#d5af79",cost:8,pack:"mechanical"},
    lever:{name:"拉杆",icon:"⟋",color:"#dfaf71",cost:10,pack:"mechanical"},
    holdLever:{name:"持续拉杆",icon:"⟍",color:"#edbc80",cost:15,pack:"mechanical"},
    roomSensor:{name:"区域感应器",icon:"◈",color:"#b8a6e6",cost:20,pack:"magic"},
    killSensor:{name:"歼灭感应器",icon:"◇",color:"#c6a4e6",cost:25,pack:"magic"}
  };
  const actions = {door:["open","close"],trap:["enable","disable"],relay:["enable","disable"],guard:["release"]};
  const labels = {open:"打开",close:"关闭",enable:"启用",disable:"停用",release:"解除待命"};
  const caps = [2,4,6,8,10,12,16,20,24,24];
  const empty = () => ({doors:{},devices:{},links:[],joins:{}});
  const capacity = d => caps[d.progress.population] ?? caps.at(-1);
  const stoneLimit = d => d.progress.population>=6 ? 2 : d.progress.population>=3 ? 1 : 0;
  const installed = (d,c) => d.tiles[c]===2 ? d.mechanisms.doors[c] ?? {type:"door"} : null;
  const profile = (d,c) => doors[installed(d,c)?.type];
  const r = d => d.raid?.mechanisms;
  const door = (d,c) => r(d)?.doors[c];
  const isOpen = (d,c) => Boolean(door(d,c)?.open || door(d,c)?.broken);
  const stateKey = (c,action) => c+":"+action;
  const inputs = (d,c,action) => d.mechanisms.links.filter(link=>link.to===c && link.action===action);
  const managed = (d,c) => Boolean(profile(d,c)?.solid || inputs(d,c,"open").length ||
    (r(d) ? r(d).effects[stateKey(c,"door")]==="close" : inputs(d,c,"close").length));
  const isHidden = (d,c) => Boolean(r(d) && installed(d,c)?.hidden && !isOpen(d,c) && !r(d).seenDoors[c]);
  const bars = (d,c) => Boolean(door(d,c) && installed(d,c)?.type==="portcullis" && !isHidden(d,c));
  const available = (d,item) => !item.pack || d.sandbox || d.progress.owned.includes(item.pack);
  const editing = d => !d.raid && !d.campaign?.collection;
  const placement = (d,c) => d.placements.find(entry=>entry.cell===c);
  function target(d,c) {
    const type = placement(d,c)?.type;
    return installed(d,c) ? "door" : DATA.traps[type] ? "trap" :
      type==="relay" ? "relay" : DATA.monsters[type] ? "guard" : null;
  }
  function actionsAt(d,c) {
    const kind=target(d,c);
    return kind==="door" && DATA.traps[placement(d,c)?.type] ? [...actions.door,...actions.trap] : actions[kind] ?? [];
  }
  const effectKind = (action,d,c) => ["open","close"].includes(action) ? "door" :
    action==="release" ? "guard" : placement(d,c)?.type==="relay" ? "relay" : "trap";
  function trigger(d,c) {
    const type = placement(d,c)?.type;
    return devices[type] ? {cell:c,type,faction:"raiders",count:1,...d.mechanisms.devices[c]} : null;
  }
  function label(d,c) {
    const type = placement(d,c)?.type;
    const name = profile(d,c)?.name ?? DATA.monsters[type]?.name ?? DATA.traps[type]?.name ?? DATA.buildings[type]?.name;
    const p = d.point(c);
    return `${name ?? "格子"} · 第 ${WORLD.floorOf(c)+1} 层 (${Math.floor(p.x)+1}, ${Math.floor(p.y)%WORLD.stride+1})`;
  }
  const lock = (d,c) => door(d,c)?.unlocked || door(d,c)?.suppressUntil>d.clock ? "" : installed(d,c)?.lock ?? "";
  const condition = (d,c) => door(d,c)?.broken ? "已破坏" : isOpen(d,c) || !r(d) && installed(d,c)?.open ? "开启" :
    managed(d,c) ? "机关封闭" : lock(d,c) ? "上锁" : "关闭";
  const guarded = (d,setup) => d.placements.filter(entry=>DATA.monsters[entry.type] && !d.entryProtected(entry.cell) &&
    (setup.guard!=null ? entry.cell===setup.guard : setup.room!=null && d.roomAt(entry.cell)?.id===setup.room));
  const validLink = (d,link) => Boolean(trigger(d,link.from) && actionsAt(d,link.to).includes(link.action));

  function configure(d,c,setup) {
    if (!editing(d)) return "当前不可编辑布防。";
    const existing = installed(d,c);
    const device = trigger(d,c);
    const before = d.buildingState();
    if (existing) {
      if (!["","mundane","arcane"].includes(setup.lock ?? "")) return "无效的锁。";
      if (profile(d,c).solid && (setup.lock || setup.hidden)) return "厚重石门只能由联动机关控制。";
      if ((setup.lock==="arcane" || setup.hidden) && !available(d,{pack:"magic"})) return "需要魔法机关组合包。";
      const fee = (setup.lock!==existing.lock ? {mundane:5,arcane:25}[setup.lock] ?? 0 : 0) +
        (setup.hidden && !existing.hidden ? 10 : 0);
      if (!d.sandbox && fee>d.gold) return "金币不足。";
      if (!d.sandbox) d.gold -= fee;
      d.mechanisms.doors[c] = {type:existing.type,lock:setup.lock,hidden:Boolean(setup.hidden),open:Boolean(setup.open)};
    } else if (device) {
      const {faction,count,room,guard,sticky} = setup;
      if (!["raiders","monsters","all"].includes(faction) || !Number.isInteger(count) || count<1 || count>12 ||
          room!=null && !d.rooms.some(entry=>entry.id===room) ||
          guard!=null && !DATA.monsters[placement(d,guard)?.type]) return "无效的触发条件。";
      d.mechanisms.devices[c] = {faction,count,room,guard,sticky:Boolean(sticky)};
    } else return "请选择门或触发器。";
    d.commitBuild(before,"mechanism");
    return null;
  }

  function link(d,item,join,remove = false,previousAction = item.action) {
    if (!editing(d) || !validLink(d,item) || !["or","and"].includes(join)) return "不能连接这个目标。";
    const before = d.buildingState();
    const {from,to,action} = item;
    d.mechanisms.links = d.mechanisms.links.filter(old=>old.from!==from || old.to!==to ||
      (old.action!==action && old.action!==previousAction));
    if (!remove) d.mechanisms.links.push({from,to,action,latch:Boolean(item.latch)});
    d.mechanisms.joins[stateKey(to,action)] = join;
    d.commitBuild(before,"mechanism-link");
    return null;
  }

  function relocate(d,from,to = null,trapOnly = false) {
    const {doors,devices,links,joins} = d.mechanisms;
    if (trapOnly) {
      d.mechanisms.links=links.flatMap(link=>link.to!==from || !actions.trap.includes(link.action) ? [link] :
        to==null ? [] : [{...link,to}]);
      if (to!=null) for (const action of actions.trap) {
        joins[stateKey(to,action)]=joins[stateKey(from,action)] ?? "or";
      }
      return;
    }
    if (to==null) delete doors[from];
    else {
      if (doors[from]) { doors[to]=doors[from]; delete doors[from]; }
      if (devices[from]) devices[to]=devices[from];
    }
    delete devices[from];
    for (const setup of Object.values(devices)) if (setup.guard===from) setup.guard=to;
    d.mechanisms.links = links.flatMap(link=>{
      if (link.from!==from && link.to!==from) return [link];
      if (to==null) return [];
      if (link.to===from) joins[stateKey(to,link.action)]=joins[stateKey(from,link.action)] ?? "or";
      return [{...link,from:link.from===from ? to : link.from,to:link.to===from ? to : link.to}];
    });
  }

  function initialize(d,previous) {
    if (previous) {
      if (previous.mechanisms) {
        d.raid.mechanisms = previous.mechanisms;
        Object.assign(r(d),{seenDoors:{},seenDevices:{},searched:{},known:{},tasks:{},tried:{},blocked:{}});
        delete r(d).doorJob;
        delete r(d).doorActions;
        delete r(d).breachJobs;
        delete r(d).escapeBreaches;
        delete r(d).planAt;
        delete r(d).clueSince;
      }
      return;
    }
    d.raid.mechanisms={doors:{},signals:{},latched:{},effects:{},active:{},
      seenDoors:{},seenDevices:{},searched:{},known:{},tasks:{},tried:{},blocked:{}};
    for (let c=0;c<d.tiles.length;c++) if (d.tiles[c]===2) {
      r(d).doors[c]={hp:profile(d,c).hp,open:Boolean(installed(d,c).open)};
    }
    for (const entry of d.placements) if (devices[entry.type]) {
      r(d).signals[entry.cell]={on:false,homes:guarded(d,trigger(d,entry.cell)).map(unit=>unit.cell)};
    }
  }

  const able = (d,unit) => unit?.hp>0 && !SPELL_RUNTIME.incapacitated(d,unit) && !d.prone(unit) &&
    !SPELL_RUNTIME.restraint(d,unit) && !(unit.restrainedUntil>d.clock) && !(unit.confusedUntil>d.clock);
  const ready = (d,unit) => able(d,unit) && !(unit.ready>d.clock) && !unit.combo && !unit.swing;
  const matches = (unit,faction) => faction==="all" || faction===unit.faction;

  function operate(d,unit,c) {
    const signal = r(d)?.signals[c];
    const setup = trigger(d,c);
    if (!signal || signal.disabled || !setup || !ready(d,unit) ||
        d.distance(unit,d.point(c))>1.09 || !d.sight(unit,d.point(c),true)) return false;
    if (setup.type==="lever") signal.on=!signal.on;
    else if (setup.type==="holdLever") {
      signal.holder=signal.holder===unit.id ? null : unit.id;
      signal.heldAt=d.clock;
    }
    else return false;
    unit.ready=d.clock+DATA.round;
    d.combatText(unit,setup.type==="holdLever" && signal.holder==null ? "松开拉杆" : "操作拉杆");
    if (setup.type==="holdLever" && signal.holder===unit.id) d.doorSay(unit,"hold",c);
    return true;
  }

  function sendFamiliar(d,owner,cell,kind,gate=null) {
    const pet=owner.familiar;
    if (pet?.hp!==1 || pet.job || !ready(d,owner)) return false;
    const tiles=d.raid.search.tiles;
    const route=d.route(d.cellAt(pet.x,pet.y),cell,null,tiles,owner,
      next=>d.tiles[next]===2 && !d.doorOpen(next) ||
        next!==cell && owner.knownTraps?.includes(next) && d.trapStates.some(trap=>trap.cell===next && !trap.disabled));
    if (!route || route.length>12) return false;
    pet.job={cell,kind,gate,route:[...route],until:d.clock+12};
    owner.ready=d.clock+DATA.round;
    d.combatText(owner,kind==="trap" ? "魔宠探机关" : "派魔宠操作");
    return true;
  }

  function familiarTrap(d,trap) {
    if (!r(d) || !d.advancedRaid() || DATA.traps[trap.type].turret || trap.type==="needle") return false;
    const party=d.activeRaiders();
    if (party.some(unit=>unit.familiar?.hp>0 && unit.familiar.job?.kind==="trap" &&
        unit.familiar.job.cell===trap.cell)) return true;
    if (trap.familiarTried) return false;
    const owner=party.find(unit=>d.distance(unit,d.point(trap.cell))<=8 && sendFamiliar(d,unit,trap.cell,"trap"));
    if (!owner) return false;
    trap.familiarTried=true;
    return true;
  }

  function moveFamiliars(d,dt) {
    const state=r(d);
    for (const owner of d.units) {
      const pet=owner.familiar;
      if (!pet?.hp) continue;
      if (owner.hp<=0 || owner.awaitingParty || !d.advancedRaid()) { delete pet.job; continue; }
      const job=pet.job;
      if (!job) { pet.x=owner.x; pet.y=owner.y; continue; }
      if (job.kind==="hold") {
        const rules=inputs(d,job.gate,"open").filter(rule=>rule.from===job.cell);
        const latch=rules.length && rules.every(rule=>state.latched[stateKey(rule.to,rule.action)+":"+rule.from]);
        const clear=d.raid.retreat && d.activeRaiders().every(unit=>
          d.route(d.cellAt(unit.x,unit.y),DATA.entrance,null,d.raid.search.tiles,unit,c=>
            inputs(d,c,"open").some(rule=>rule.from===job.cell) ||
            door(d,c) && !isOpen(d,c) && (managed(d,c) || lock(d,c))));
        if (state.signals[job.cell]?.disabled || door(d,job.gate)?.broken || latch || clear) delete pet.job;
        continue;
      }
      if (job.until<=d.clock) { delete pet.job; continue; }
      const next=job.route[0] ?? job.cell;
      if (d.tiles[next]===2 && !d.doorOpen(next)) { delete pet.job; continue; }
      const point=d.point(next);
      const distance=d.distance(pet,point);
      if (!Number.isFinite(distance)) { Object.assign(pet,point); continue; }
      if (distance>.08) {
        const ratio=Math.min(1,3.4*dt/distance);
        pet.x+=(point.x-pet.x)*ratio;
        pet.y+=(point.y-pet.y)*ratio;
        continue;
      }
      if (job.route.length) { job.route.shift(); continue; }
      if (job.kind==="trap") continue;
      const signal=state.signals[job.cell];
      if (!signal || signal.disabled) { delete pet.job; continue; }
      if (trigger(d,job.cell)?.type==="holdLever") {
        signal.petHolder=owner.id;
        job.kind="hold";
      } else {
        signal.on=true;
        delete pet.job;
      }
    }
  }

  function tick(d,dt=.05) {
    const state = r(d);
    if (!state) return;
    moveFamiliars(d,dt);
    for (const [id,task] of Object.entries(state.tasks)) {
      if (!able(d,d.units.find(unit=>unit.id===Number(id))) ||
          task.until<=d.clock && !isOpen(d,task.gate)) delete state.tasks[id];
    }
    for (const [text,signal] of Object.entries(state.signals)) {
      const c=Number(text);
      const setup=trigger(d,c);
      if (!setup || signal.disabled) { signal.on=false; continue; }
      if (setup.type==="plate") signal.on=Boolean(signal.weight || setup.sticky && signal.on ||
        d.units.some(unit=>unit.hp>0 && matches(unit,setup.faction) && d.cellAt(unit.x,unit.y)===c));
      if (setup.type==="holdLever") {
        const unit=d.units.find(entry=>entry.id===signal.holder);
        if (!able(d,unit) || d.distance(unit,d.point(c))>1.09 || unit.battleOrder?.kind==="move") {
          if (unit?.hp>0 && !able(d,unit)) d.doorSay(unit,"letGo",c,
            unit.lastHurtAt>=(signal.heldAt ?? d.clock) ? {} : {allowed:[2]});
          delete signal.holder;
        }
        const pet=d.units.find(entry=>entry.id===signal.petHolder)?.familiar;
        if (!pet?.hp || pet.job?.kind!=="hold") delete signal.petHolder;
        signal.on=signal.holder!=null || signal.petHolder!=null;
      }
      if (setup.type==="roomSensor") signal.on=setup.room!=null && d.units.filter(unit=>
        unit.hp>0 && matches(unit,setup.faction) && d.roomAt(d.cellAt(unit.x,unit.y))?.id===setup.room).length>=setup.count;
      if (setup.type==="killSensor") signal.on=signal.homes.length>0 && signal.homes.every(home=>
        d.units.some(unit=>unit.faction==="monsters" && unit.home===home && unit.hp<=0));
      if (signal.on && !signal.reported) BATTLE_ANALYSIS.active(d).triggered++;
      signal.reported=signal.on;
    }
    const groups = new Map();
    for (const link of d.mechanisms.links) {
      const k=stateKey(link.to,link.action);
      if (!groups.has(k)) groups.set(k,[]);
      groups.get(k).push(link);
    }
    const effects={};
    for (const [k,links] of groups) {
      const {to,action}=links[0];
      const and=d.mechanisms.joins[k]==="and";
      const flags=links.map(link=>{
        const id=k+":"+link.from;
        if (!and && link.latch && state.signals[link.from]?.on) state.latched[id]=true;
        return Boolean(state.latched[id] || state.signals[link.from]?.on);
      });
      if (and && flags.every(Boolean)) {
        for (const link of links) if (link.latch) state.latched[k+":"+link.from]=true;
      }
      if (!(and ? flags.every(Boolean) : flags.some(Boolean))) { delete state.active[k]; continue; }
      const at=state.active[k] ??= d.clock;
      const output=stateKey(to,effectKind(action,d,to));
      if (!effects[output] || effects[output].at<at || effects[output].at===at && ["close","disable"].includes(action)) {
        effects[output]={action,at};
      }
    }
    state.effects=Object.fromEntries(Object.entries(effects).map(([c,value])=>[c,value.action]));
    const occupants = d.units.filter(unit=>unit.hp>0);
    for (const [text,value] of Object.entries(state.doors)) {
      const c=Number(text);
      if (value.broken) continue;
      const effect=state.effects[stateKey(c,"door")];
      const want=effect ? effect==="open" : Boolean(installed(d,c)?.open || !managed(d,c) && value.manual);
      const p=d.point(c);
      if (!want && value.open && profile(d,c).solid &&
          d.livingRaiders().some(unit=>escapeCut(d,unit,c,true))) continue;
      if (want || !occupants.some(unit=>{
        const span=d.unitSpan(DATA.groups[unit.faction][unit.type]);
        return WORLD.rowFloor(unit.y)===WORLD.rowFloor(p.y) && unit.x+.22+span-1>p.x-.5 &&
          unit.x-.22<p.x+.5 && unit.y+.22+span-1>p.y-.5 && unit.y-.22<p.y+.5;
      })) {
        const cut = !want && value.open && effect==="close" ? d.activeRaiders().filter(unit=>escapeCut(d,unit,c)) : [];
        value.open=want;
        if (cut.length) {
          d.doorSay(cut[0],"sealed",c);
          d.doorSay(cut[0],"findExit","sealed."+c);
        }
        if (effect==="open" || effect==="close") for (const rule of inputs(d,c,effect)) {
          const setup=trigger(d,rule.from);
          if (!setup || !state.signals[rule.from]?.on) continue;
          const witness=d.nearbyRaider(p,6);
          const type=setup.type==="plate" ? "plate" : setup.type.endsWith("Sensor") ? "sensor" : "lever";
          d.doorSay(witness,type,rule.from+":"+c,type==="lever" && effect==="close" ? {allowed:[1]} : {});
        }
      }
    }
    for (const unit of d.units) if (unit.faction==="monsters" &&
        state.effects[stateKey(unit.home,"guard")]==="release") unit.released=true;
  }

  function escapeCut(d,unit,cell,stoneOnly=false) {
    const here=d.cellAt(unit.x,unit.y);
    const barriers=c=>d.tiles[c]===2 && !isOpen(d,c) && (!stoneOnly || profile(d,c).solid);
    return d.route(here,DATA.entrance,null,d.tiles,unit,barriers) &&
      !d.route(here,DATA.entrance,null,d.tiles,unit,c=>c===cell || barriers(c));
  }

  function enabled(d,c) {
    if (!r(d)) return true;
    const effect=r(d).effects[stateKey(c,placement(d,c)?.type==="relay" ? "relay" : "trap")];
    return effect==="enable" || effect!=="disable" && !inputs(d,c,"enable").length;
  }

  function observe(d,party) {
    const state=r(d);
    if (!state) return;
    const layouts = Object.entries(d.mechanisms.doors).filter(([,setup])=>setup.hidden);
    const scouts = party.slice().sort((a,b)=>d.advancedPassive(d.advancedProfile(b))-d.advancedPassive(d.advancedProfile(a)));
    for (const unit of scouts) {
      if (!able(d,unit) || unit.blindUntil>d.clock || SPELL_RUNTIME.has(d,unit,"blind")) continue;
      const stats=d.advancedProfile(unit);
      for (const [text] of layouts) {
        const c=Number(text), key=c+":"+unit.id;
        if (!state.seenDoors[c] && !state.searched[key] &&
            d.distance(unit,d.point(c))<=1.6 && d.sight(unit,d.point(c),true)) {
          state.searched[key]=true;
          d.doorSay(unit,"clue",c);
          if (d.advancedCheck(unit,"perception")>=15) {
            state.seenDoors[c]=true;
            d.doorSay(unit,"secret",c);
          }
        }
      }
      for (const text of Object.keys(state.signals)) {
        const c=Number(text);
        if (d.distance(unit,d.point(c))<=Math.min(6,stats.sight) && d.sight(unit,d.point(c),true)) state.seenDevices[c]=true;
      }
    }
  }

  function waitForClue(d,unit) {
    const state=r(d);
    if (!state) return false;
    const here=d.cellAt(unit.x,unit.y);
    const tiles=d.raid.search.tiles;
    const waiting=Object.entries(state.doors).some(([text])=>{
      const c=Number(text);
      if (isOpen(d,c) || d.distance(unit,d.point(c))>5 ||
          !d.adjacent(c).some(adj=>d.route(here,adj,null,tiles,unit))) return false;
      if (isHidden(d,c)) return d.distance(unit,d.point(c))<=1.65 &&
        d.livingRaiders().some(ally=>!state.searched[c+":"+ally.id] && able(d,ally));
      return inputs(d,c,"open").some(rule=>state.seenDevices[rule.from] && !state.signals[rule.from]?.disabled);
    });
    if (!waiting) { delete state.clueSince; return false; }
    state.clueSince ??= d.clock;
    return d.clock-state.clueSince<2.4;
  }

  function isHolding(d,unit) {
    const state=r(d);
    if (!state || !unit) return false;
    return Boolean(state.tasks[unit.id] ||
      Object.values(state.signals).some(signal=>signal.holder===unit.id));
  }

  function stagingGoal(d,unit) {
    const state=r(d);
    if (!state) return null;
    const here=d.cellAt(unit.x,unit.y), tiles=d.raid.search.tiles;
    const petTasks=d.activeRaiders().map(ally=>ally.familiar?.job).filter(job=>job?.kind==="lever");
    const activeTasks=Object.entries(state.tasks).filter(([id,task])=>{
      const actor=d.units.find(entry=>entry.id===Number(id));
      return actor && able(d,actor) && !state.signals[task.cell]?.disabled;
    }).map(([,task])=>task);
    for (const task of [...activeTasks,...petTasks]) {
      if (task.until<=d.clock || isOpen(d,task.gate)) continue;
      const side=d.adjacent(task.gate).find(c=>d.route(here,c,null,tiles,unit));
      if (side!=null) return side;
    }
    return null;
  }

  function recordDoorAction(d,unit,cell,action,result) {
    const note={cell,action,result,actor:unit.id,at:d.clock,wave:d.raid.number};
    unit.doorAction=note;
    (r(d).doorActions ??= {})[cell]=note;
  }

  function doorActivity(d,c) {
    const state=r(d);
    if (!state || !door(d,c) || isHidden(d,c)) return null;
    const last=state.doorActions?.[c];
    const recent=last && d.clock-last.at<=DATA.round;
    let status;
    if (door(d,c).broken) status="门体已破坏";
    else if (!isOpen(d,c) && (state.blocked[c] || state.escapeBreaches?.[c]?.failed)) status="破门失败";
    else if (!isOpen(d,c) && state.breachJobs?.[c]) {
      status=recent && last.action==="攻击门体" ? "正在破门" : "集合破门";
    } else if (state.doorJob?.cell===c && state.doorJob.until>d.clock) status="队友前往处理";
    else if (recent) status=last.action;
    return status ? {status,last:recent ? last : null} : null;
  }

  function attackTarget(d,c) {
    const value=door(d,c), spec=profile(d,c);
    if (!value || !spec || isOpen(d,c) || spec.solid || isHidden(d,c)) return null;
    return {kind:"door",isObject:true,id:"door:"+c,cell:c,doorCell:c,...d.point(c),hp:value.hp,ac:spec.ac};
  }

  function resolveDoorCell(d,request) {
    const c=request.doorCell ?? request.target?.doorCell ??
      (request.point ? d.cellAt(request.point.x,request.point.y) : null);
    return c!=null && door(d,c) ? c : null;
  }

  function canKnock(d,caster,c) {
    if (c==null || !door(d,c) || isOpen(d,c) || profile(d,c)?.solid || managed(d,c)) return false;
    const p=d.point(c);
    return d.distance(caster,p)*DATA.feetPerTile<=60+1e-8 && d.sight(caster,p,true);
  }

  function applyKnock(d,c) {
    const value=door(d,c);
    const locked=lock(d,c);
    if (locked==="arcane") value.suppressUntil=d.clock+600;
    else value.unlocked=true;
    if (!managed(d,c) && !lock(d,c)) value.manual=value.open=true;
    d.showSpellPulse(d.point(c),{motif:"cleanse",color:"#b8e5ff"},"impact",0,.45);
    return {ok:true,doorCell:c,suppressed:locked==="arcane"};
  }

  function damageDoor(d,unit,c,result) {
    const target=attackTarget(d,c);
    if (!target) return;
    const value=door(d,c);
    const secondary=result.secondary;
    const total=result.hit ? Math.max(0,result.damage)+
      (secondary && !["毒素","心灵"].includes(secondary.type) ? secondary.amount : 0) : 0;
    const damage=Math.min(value.hp,total);
    value.hp-=damage;
    if (unit) recordDoorAction(d,unit,c,"攻击门体",result.hit ?
      (result.critical ? "重击" : "命中")+" · "+damage+" 伤害" : "未命中");
    d.combatText(target,damage>0 ? "门体 −"+damage : result.hit ? "门体未受损" : "破门未命中",
      damage>0 ? "#ffc68b" : "#d1cbc1");
    if (damage>0) d.onEvent("sound","impact");
    if (!value.hp) {
      value.broken=value.open=true;
      if (unit) d.breachDoor(unit,c);
    }
  }

  function requestBreach(d,c) {
    if (!attackTarget(d,c) || r(d).blocked[c]) return;
    if (r(d).doorJob?.cell===c) delete r(d).doorJob;
    return (r(d).breachJobs ??= {})[c] ??= {started:d.clock,hp:door(d,c).hp,weaponAttacks:true};
  }

  function doorWeapon(d,unit,target) {
    const base=BOSS_COMBAT.form(d,unit,d.advancedProfile(unit));
    const alternates=unit.ammo!==0 && base.altAttack ? [{...base,...base.altAttack}] : [];
    const candidates=[base,...alternates,{...d.unarmedStrike(base),attacks:base.attacks,rage:base.rage}];
    const distance=d.distance(unit,target);
    return candidates.find(weapon=>{
      if (!weapon.dice || ["毒素","心灵"].includes(weapon.damageType)) return false;
      const ranged=weapon.ranged ?? weapon.range>5;
      if (weapon.spellId && SPELL_EFFECTS[weapon.spellId]?.roll==="attack") {
        const card=SPELLS.get(weapon.spellId);
        if (!card || !SPELL_RUNTIME.canUseComponents(d,unit,card,true)) return false;
      } else if (weapon.spell || weapon.spellId || ranged && unit.ammo===0) return false;
      return distance<=(ranged ? weapon.longRange ?? weapon.range : weapon.range)/DATA.feetPerTile+.06 &&
        (ranged ? d.projectilePath(unit,target,target.doorCell) :
          d.trace(unit,target,cell=>!bars(d,cell) || isOpen(d,cell),true));
    });
  }

  function teamBreachAction(d,unit,dt,requiredGate) {
    const state=r(d);
    if (!state.breachJobs) return false;
    const here=d.cellAt(unit.x,unit.y);
    const tiles=d.raid.search.tiles;
    const exit=d.raid.retreat ? escapePlan(d,unit)?.gate : null;
    const routeTo=(ally,c)=>d.route(d.cellAt(ally.x,ally.y),c,null,tiles,ally,
      next=>next!==c && door(d,next) && !isOpen(d,next) && (managed(d,next) || lock(d,next)));
    for (const [key,job] of Object.entries(state.breachJobs)) {
      const c=Number(key);
      const target=attackTarget(d,c);
      if (!target) { delete state.breachJobs[c]; continue; }
      if (requiredGate!==undefined && requiredGate!==c) continue;
      if (d.raid.retreat && (exit!==c || updateBreachWindow(d,c)?.failed)) continue;
      const path=routeTo(unit,c);
      if (!path?.length) continue;
      const underFire=d.visibleEnemies(unit,d.advancedProfile(unit)).length>0;
      if (job.hp!==target.hp || underFire) {
        job.hp=target.hp;
        job.started=d.clock;
      }
      if (!d.raid.retreat && d.clock-job.started>=45) {
        state.blocked[c]=true;
        delete state.breachJobs[c];
        d.raid.search.planAt=0;
        continue;
      }
      const weapon=d.sight(unit,target,true) && doorWeapon(d,unit,target);
      const prepared=(d.unitStats(unit.faction,unit.type,unit.level).prepared ?? [])
        .map(id=>({id,spell:SPELLS.get(id),profile:SPELL_EFFECTS[id]}))
        .filter(({id,spell,profile})=>spell && profile && !spell.concentration && !profile.trigger &&
          profile.effect==="damage" && !["毒素","心灵"].includes(profile.type) && profile.roll!=="direct" &&
          spell.level>=1 && spell.level<=3 && (id==="shatter" || target.hp>18 || !weapon))
        .sort((a,b)=>(a.id==="shatter" ? 0 : 1)-(b.id==="shatter" ? 0 : 1) || a.spell.level-b.spell.level);
      if (!unit.combo && (unit.ready ?? 0)<=d.clock && !(unit.slotUntil>d.clock)) {
        for (const {id,spell,profile} of prepared) {
          if (!SPELL_RUNTIME.canUseComponents(d,unit,spell)) continue;
          const slot=d.lowestSpellSlot(unit,spell.level);
          if (!slot) continue;
          const range=spell.range==="触碰" ? 5 : spell.range.startsWith("自身") ?
            (profile.area?.size ?? 15) : Number.parseInt(spell.range,10) || 60;
          if (profile.area) {
            const directional=["cone","line","forwardCube"].includes(profile.area.shape);
            const candidates=directional ? [target] :
              [target,...d.adjacent(c).filter(cell=>WORLD.walkable(tiles[cell])).map(cell=>d.point(cell))];
            const aim=candidates.find(point=>d.distance(unit,point)*DATA.feetPerTile<=range+1e-8 &&
              d.sight(unit,point,true) &&
              SPELL_RUNTIME.areaTargets(d,unit,point,profile).every(ally=>ally.faction!=="raiders") &&
              d.distance(point,target)*DATA.feetPerTile<=(profile.area.size ?? 10)+1e-8);
            if (!aim) continue;
            const res=d.castSpell(id,{caster:unit,point:aim,slot});
            if (res.ok) {
              if (id==="shatter") d.bossCue(unit.type,"special");
              recordDoorAction(d,unit,c,spell.name,isOpen(d,c) ? "门体已破坏" : "造成伤害");
              unit.step=null;
              return true;
            }
          } else if (profile.roll==="attack" && d.distance(unit,target)*DATA.feetPerTile<=range+1e-8 &&
              d.sight(unit,target,true)) {
            const res=d.castSpell(id,{caster:unit,target,slot});
            if (res.ok) {
              recordDoorAction(d,unit,c,spell.name,isOpen(d,c) ? "门体已破坏" : "造成伤害");
              unit.step=null;
              return true;
            }
          }
        }
      }
      if (!weapon) return d.walk(unit,c,dt);
      const party=d.activeRaiders().filter(ally=>ally!==unit && able(d,ally) && !state.tasks[ally.id]);
      const company=party.some(ally=>d.sight(ally,target,true) &&
        (d.distance(ally,target)<=2.15 || doorWeapon(d,ally,target)));
      // Assemble nearby allies without preventing the last attacker from making a real attempt.
      if (party.length && !company && d.clock-job.started<2) return true;
      if (!unit.swing && (unit.combo?.nextAt>d.clock+DATA.round ||
          unit.combo?.waiting && !d.shots.some(shot=>shot.source===unit.id))) delete unit.combo;
      unit.altWeapon=Boolean(d.advancedProfile(unit).altAttack?.weapon===weapon.weapon);
      unit.ready ??= d.clock;
      if (d.attackTurn(unit,target,weapon)) {
        if (!job.announced) {
          job.announced=true;
          d.writeLog(company ? "冒险队在门前集合，一起破门。" : "冒险者开始攻击门体。");
        }
        recordDoorAction(d,unit,c,"攻击门体","出手");
        if (d.raid.retreat) (state.escapeBreaches ??= {})[c] ??= {started:d.clock,hp:target.hp,attackStarted:true};
      }
      unit.step=null;
      return true;
    }
    return false;
  }

  function approach(d,unit,c) {
    const value=door(d,c);
    if (!value || isOpen(d,c)) return true;
    if (!able(d,unit) || d.distance(unit,d.point(c))>1.1) return false;
    const raider=unit.faction==="raiders";
    if (!raider) return true;
    if (isHidden(d,c)) return false;
    if (profile(d,c).solid) {
      if (raider && d.advancedProfile(unit).prepared?.includes("knock")) d.doorSay(unit,"stone",c,{allowed:[3]});
      return false;
    }
    const locked=lock(d,c);
    if (!managed(d,c) && !locked) {
      if (raider) d.tryNeedle(unit,c);
      if (!able(d,unit)) return false;
      value.manual=value.open=true;
      return true;
    }
    if (raider && !d.raid.retreat && d.raid.boss==null && d.raid.killed>0 &&
        !d.pending.length && !d.units.some(ally=>d.downed(ally)) && d.activeRaiders().length===1) {
      d.retreat("同伴全部阵亡，最后的冒险者放弃撬门硬闯，直接撤离。","retreat",unit);
      return false;
    }
    if (r(d).breachJobs?.[c]) return false;
    if (!ready(d,unit)) return false;
    const stats=d.advancedProfile(unit);
    if (locked==="arcane" && (stats.prepared?.length || d.advancedSkill(stats,"arcana").rank)) d.doorSay(unit,"arcane",c);
    const tries=r(d).tried[c] ??= {};
    const needsTools=locked==="mundane" && !tries.lock && !managed(d,c);
    const needsMagic=Boolean(locked && !managed(d,c));
    const canForce=locked!=="arcane" && !tries.force && !managed(d,c);
    const power=ally=>{
      const p=d.advancedProfile(ally);
      const mage=needsMagic && !(ally.slotUntil>d.clock) &&
        (p.prepared?.includes("knock") && SPELL_RUNTIME.canUseComponents(d,ally,SPELLS.get("knock")) &&
          d.lowestSpellSlot(ally,2)>0 ||
         locked==="arcane" && p.prepared?.includes("dispel-magic") &&
          SPELL_RUNTIME.canUseComponents(d,ally,SPELLS.get("dispel-magic")) && d.lowestSpellSlot(ally,3)>0);
      if (mage) return 30;
      const tools=d.advancedSkill(p,"tools");
      if (needsTools && tools.rank) return 20+tools.bonus;
      return canForce && p.str>=1 ? p.str : 0;
    };
    const job=r(d).doorJob;
    const assigned=job?.cell===c && able(d,d.units.find(ally=>ally.id===job.helper)) && job.until>d.clock;
    if (!d.raid.retreat && !assigned && !tries.calledHelper && (needsTools || needsMagic || canForce)) {
      const tiles=d.raid.search.tiles;
      const helpers=d.activeRaiders().filter(ally=>ready(d,ally) && d.distance(unit,ally)<=3 &&
        !d.visibleEnemies(ally,d.advancedProfile(ally)).some(entry=>entry.distance<=1.65))
        .sort((a,b)=>power(b)-power(a));
      const spotOf=ally=>d.adjacent(c).find(spot=>WORLD.walkable(tiles[spot]) &&
        !d.trapStates.some(trap=>trap.cell===spot && !trap.disabled && ally.knownTraps?.includes(spot)) &&
        d.route(d.cellAt(ally.x,ally.y),spot,null,tiles,ally));
      const helper=helpers.find(ally=>power(ally)>power(unit) && spotOf(ally)!=null);
      if (helper) {
        tries.helperCalls=(tries.helperCalls ?? 0)+1;
        if (tries.helperCalls>=2) tries.calledHelper=true;
        r(d).doorJob={cell:c,helper:helper.id,spot:spotOf(helper),until:d.clock+4.5};
        return false;
      }
    } else if (!d.raid.retreat && assigned && job.helper!==unit.id) return false;
    const knockSlot=locked && !managed(d,c) && stats.prepared?.includes("knock") ? d.lowestSpellSlot(unit,2) : 0;
    const dispelSlot=locked==="arcane" && !managed(d,c) && stats.prepared?.includes("dispel-magic") ?
      d.lowestSpellSlot(unit,3) : 0;
    const knockRes=knockSlot ? d.castSpell("knock",{caster:unit,point:d.point(c),doorCell:c,slot:knockSlot}) : null;
    const dispelRes=!knockRes?.ok && dispelSlot ?
      d.castSpell("dispel-magic",{caster:unit,point:d.point(c),doorCell:c,slot:dispelSlot}) : null;
    if (knockRes?.ok) {
      if (locked==="arcane") d.doorSay(unit,"suppressed",c);
      recordDoorAction(d,unit,c,"敲击术",locked==="arcane" ? "秘法锁已压制" : "门锁已开启");
    } else if (dispelRes?.ok) {
      recordDoorAction(d,unit,c,"解除魔法","秘法锁已解除");
      d.doorSay(unit,"suppressed",c);
    } else if (locked==="mundane" && !managed(d,c) && !tries.lock && d.advancedSkill(stats,"tools").rank) {
      tries.lock=true;
      d.tryNeedle(unit,c);
      if (able(d,unit)) value.unlocked=d.advancedCheck(unit,"tools")>=15;
      recordDoorAction(d,unit,c,"开锁",value.unlocked ? "成功" : "失败");
      d.combatText(unit,value.unlocked ? "开锁成功" : "开锁失败");
      if (able(d,unit)) d.doorSay(unit,value.unlocked ? "unlocked" : "lockFailed",c);
    } else if (!managed(d,c) && locked!=="arcane" && !tries.force && stats.str>=1) {
      tries.force=true;
      if (d.roll(20)+stats.str>=profile(d,c).dc) value.unlocked=value.manual=value.open=true;
      else if (requestBreach(d,c)) d.doorSay(unit,"forceFailed",c);
      recordDoorAction(d,unit,c,"强行开门",value.open ? "成功" : "失败");
    } else {
      requestBreach(d,c);
      return isOpen(d,c);
    }
    unit.ready=d.clock+DATA.round;
    if (!managed(d,c) && !lock(d,c)) value.manual=value.open=true;
    return isOpen(d,c);
  }

  function blocks(d,unit,c) {
    if (!door(d,c) || isOpen(d,c)) return false;
    return unit.faction==="monsters" ? false :
      isHidden(d,c) || profile(d,c).solid || Boolean(r(d).blocked[c]);
  }

  function escapePlan(d,unit) {
    if (!r(d) || !d.raid.retreat) return null;
    const state=d.stateFor(unit);
    const here=d.cellAt(unit.x,unit.y);
    const cached=state.escapePlan;
    if (cached?.raid===d.raid && cached.here===here && cached.until>d.clock &&
        (cached.gate==null || !isOpen(d,cached.gate))) return cached;
    const tiles=d.raid.search.tiles;
    const barricade=c=>door(d,c) && !isOpen(d,c) &&
      (managed(d,c) || Boolean(lock(d,c)));
    // Prefer an ordinary exit, even when a route through a barricade is shorter.
    const clear=d.route(here,DATA.entrance,null,tiles,unit,barricade);
    const path=clear ?? d.route(here,DATA.entrance,null,tiles,unit);
    const gate=clear ? undefined : path?.find(c=>barricade(c) && !profile(d,c).solid);
    return state.escapePlan={raid:d.raid,here,until:d.clock+.35,clear,gate};
  }

  function retreatAction(d,unit,dt) {
    if (!able(d,unit)) return false;
    const plan=escapePlan(d,unit);
    if (plan?.clear?.length) return d.walk(unit,plan.clear[0],dt);
    if (plan?.gate==null) return false;
    const point=d.point(plan.gate);
    if (d.distance(unit,point)>1.1 || !d.sight(unit,point,true)) return d.walk(unit,plan.gate,dt);
    // A completed combat combo must not reserve an action at an escape door.
    if (!unit.swing && !unit.combo?.waiting) delete unit.combo;
    approach(d,unit,plan.gate);
    return true;
  }

  function updateBreachWindow(d,c) {
    const attempt=r(d).escapeBreaches?.[c];
    if (!attempt || attempt.failed || d.clock<attempt.started+30) return attempt;
    const gate=door(d,c);
    if (attempt.hp-gate.hp<Math.ceil(profile(d,c).hp/5)) attempt.failed=true;
    else {
      attempt.hp=gate.hp;
      attempt.started=d.clock;
    }
    return attempt;
  }

  function escapeBreachStatus(d,unit,stalledFor=0) {
    const plan=escapePlan(d,unit);
    if (!plan || plan.gate==null) return plan?.clear ? "clear" : "unknown";
    const job=r(d).breachJobs?.[plan.gate] ?? (stalledFor>=8 ? requestBreach(d,plan.gate) : null);
    if (!r(d).escapeBreaches?.[plan.gate]) {
      if (!job) return "approaching";
      if (d.clock>=job.started+30) return "failed";
      return "working";
    }
    return updateBreachWindow(d,plan.gate).failed ? "failed" : "working";
  }

  function cross(d,unit,c) {
    const state=r(d);
    if (!state) return true;
    if (unit.faction!=="monsters" && !d.footprint(c,d.unitSpan(DATA.groups[unit.faction][unit.type]))
      .every(cell=>!door(d,cell) || isOpen(d,cell) || approach(d,unit,cell))) return false;
    const plate=unit.faction==="raiders" && d.advancedRaid() && state.seenDevices[c] && trigger(d,c);
    if (plate?.type==="plate" && matches(unit,plate.faction) && !state.signals[c]?.disabled &&
        !state.signals[c]?.on && d.mechanisms.links.some(rule=>rule.from===c &&
          ["close","enable","release"].includes(rule.action)) &&
        !d.mechanisms.links.some(rule=>rule.from===c && rule.action==="open") &&
        d.advancedTrapRoll(unit,c,"压力板")) state.signals[c].disabled=true;
    return true;
  }

  function mainPartyAction(d,unit,leader,threats,dt,fightFront) {
    const state=r(d);
    if (!state || !able(d,unit)) return false;
    const hold=Object.entries(state.signals).find(([,signal])=>signal.holder===unit.id);
    const threatened=threats.some(entry=>entry.distance<=2);
    const tiles=d.raid.search.tiles, here=d.cellAt(unit.x,unit.y);
    const path=(candidate,to,exclude=null)=>d.route(d.cellAt(candidate.x,candidate.y),to,null,tiles,candidate,exclude);
    const others=d.activeRaiders().filter(other=>other!==unit);
    const free = c => others.every(other=>path(other,DATA.entrance,next=>inputs(d,next,"open").some(link=>link.from===c)));
    const reinforcing=fightFront!=null;
    const holdsPassage=cell=>d.mechanisms.links.some(rule=>{
      if (rule.from!==cell || rule.action!=="open" || !requiresHolder(d,rule) || door(d,rule.to)?.broken) return false;
      const key=stateKey(rule.to,"open");
      return d.mechanisms.joins[key]==="and" || !inputs(d,rule.to,"open").some(other=>
        other.from!==cell && (state.signals[other.from]?.on || state.latched[key+":"+other.from]));
    });
    if (hold) {
      const controlled=d.mechanisms.links.filter(link=>link.from===Number(hold[0]));
      const latched=controlled.length && controlled.every(rule=>state.latched[stateKey(rule.to,rule.action)+":"+rule.from]);
      const hit=unit.lastHurtAt>=(hold[1].heldAt ?? d.clock);
      const anyFreePartner=others.some(other=>!Object.values(state.signals).some(signal=>signal.holder===other.id));
      const allLost=!others.length && !d.pending.length && !d.units.some(ally=>d.downed(ally)) && d.raid.killed>0;
      const staleHold=hold[1].heldAt!=null && d.clock-hold[1].heldAt>=10 &&
        !controlled.some(rule=>rule.action==="open" && isOpen(d,rule.to)) &&
        !Object.keys(state.tasks).length && !others.some(ally=>ally.familiar?.job?.kind==="lever") &&
        !d.units.some(ally=>d.downed(ally));
      if (hit || threatened || latched || !others.length || !anyFreePartner || staleHold ||
          !holdsPassage(Number(hold[0])) || d.raid.retreat && free(Number(hold[0]))) {
        if (allLost && d.raid.boss==null) {
          delete hold[1].holder;
          d.retreat("同伴全部阵亡，门外留守的冒险者放弃进入，转身撤离。","retreat",unit);
          return true;
        }
        if (hit || threatened) d.doorSay(unit,"letGo",hold[0],hit ? {} : {allowed:[2]});
        else if (d.raid.retreat && others.length) d.doorSay(unit,"returned",hold[0]);
        delete hold[1].holder;
      }
      else return true;
    }
    let requiredGate;
    const task=state.tasks[unit.id];
    if (reinforcing) {
      if (threatened) {
        delete state.tasks[unit.id];
        if (state.doorJob?.helper===unit.id) delete state.doorJob;
        return false;
      }
      const plate=task?.type==="plate" && task.cell===here && state.signals[here];
      if (plate?.on && !plate.weight && holdsPassage(here) &&
          !others.some(ally=>matches(ally,trigger(d,here).faction) && d.cellAt(ally.x,ally.y)===here)) return true;
      const motion=d.stateFor(unit);
      let approach=motion.reinforcementRoute;
      if (!approach || approach.from!==here || approach.to!==fightFront || approach.until<=d.clock ||
          approach.gate!=null && isOpen(d,approach.gate)) {
        const closed=c=>door(d,c) && !isOpen(d,c);
        // Check whether a closed gate is the only known route before diverting anyone.
        const route=path(unit,fightFront,closed) ? null : d.route(here,fightFront,null,tiles);
        approach=motion.reinforcementRoute={from:here,to:fightFront,until:d.clock+.3,gate:route?.find(closed) ?? null};
      }
      requiredGate=approach.gate;
      if (task && task.gate!==requiredGate) delete state.tasks[unit.id];
      if (state.doorJob?.helper===unit.id && state.doorJob.cell!==requiredGate) delete state.doorJob;
      if (requiredGate==null) return false;
    }
    const doorJob=d.raid.retreat || reinforcing && state.doorJob?.cell!==requiredGate ? null : state.doorJob;
    if (doorJob && (isOpen(d,doorJob.cell) || doorJob.until<=d.clock ||
        threatened && doorJob.helper===unit.id)) delete state.doorJob;
    else if (doorJob && doorJob.helper===unit.id && !threatened) {
      if (d.distance(unit,d.point(doorJob.cell))<=1.1) approach(d,unit,doorJob.cell);
      else if (!d.walk(unit,doorJob.spot,dt)) delete state.doorJob;
      if (state.doorJob===doorJob) return true;
    } else if (doorJob && !threatened && here===doorJob.spot) {
      const aside=d.adjacent(here).find(c=>c!==doorJob.cell && WORLD.walkable(tiles[c]) &&
        !unit.knownTraps?.includes(c) && !d.livingRaiders().some(ally=>d.cellAt(ally.x,ally.y)===c));
      if (aside!=null && d.walk(unit,aside,dt)) return true;
    } else if (doorJob && doorJob.helper!==unit.id && !threatened &&
        d.distance(unit,d.point(doorJob.spot))<=1.15 && d.sight(unit,d.point(doorJob.cell),true)) {
      unit.step=null;
      return true;
    }
    if (state.tasks[unit.id] && (threatened || isOpen(d,task.gate) || state.signals[task.cell]?.disabled ||
        d.raid.retreat && free(task.cell) || task.until<=d.clock)) {
      delete state.tasks[unit.id];
    } else if (state.tasks[unit.id]) {
      if (!others.length && !d.pending.length && !d.units.some(ally=>d.downed(ally)) &&
          d.raid.killed>0 && d.raid.boss==null) {
        delete state.tasks[unit.id];
        d.retreat("同伴全部阵亡，门外留守的冒险者放弃进入，转身撤离。","retreat",unit);
        return true;
      }
      if (task.type==="plate") {
        const signal=state.signals[task.cell];
        if (d.advancedRaid() && unit.plateWeights>0 && ready(d,unit) &&
            d.distance(unit,d.point(task.cell))<=1.09 && d.sight(unit,d.point(task.cell),true)) {
          signal.weight=true;
          unit.plateWeights--;
          unit.ready=d.clock+DATA.round;
          delete state.tasks[unit.id];
          d.combatText(unit,"用重物压住踏板");
          return true;
        }
        if (here!==task.cell) d.walk(unit,task.cell,dt);
        return true;
      }
      if (state.signals[task.cell]?.disabled || state.signals[task.cell]?.on || operate(d,unit,task.cell)) {
        delete state.tasks[unit.id];
      } else if (d.distance(unit,d.point(task.cell))>1.09) d.walk(unit,task.cell,dt);
      else if (task.until-d.clock<6 && !d.sight(unit,d.point(task.cell),true)) delete state.tasks[unit.id];
      return true;
    }
    if (threatened) return false;
    if (unit===leader && (state.planAt ?? 0)<=d.clock) {
      state.planAt=d.clock+.45;
      const party=[unit,...others].filter(ally=>able(d,ally) && d.distance(unit,ally)<=7);
      for (const text of Object.keys(state.doors)) {
        const gate=Number(text);
        if (reinforcing && gate!==requiredGate) continue;
        if (isOpen(d,gate) || isHidden(d,gate) || !tiles[gate] || d.distance(unit,d.point(gate))>5 ||
            !d.adjacent(gate).some(c=>path(unit,c))) continue;
        if (profile(d,gate).solid) {
          const caster=party.find(ally=>d.advancedProfile(ally).prepared?.includes("knock"));
          d.doorSay(caster,"stone",gate,{allowed:[3]});
        }
        const k=stateKey(gate,"open");
        const rules=inputs(d,gate,"open");
        const and=d.mechanisms.joins[k]==="and";
        const reachable=rules.filter(rule=>state.seenDevices[rule.from] && !state.signals[rule.from]?.disabled && path(unit,rule.from) &&
          (trigger(d,rule.from)?.type!=="plate" || trigger(d,rule.from).faction!=="monsters"));
        if (!reachable.length || and && rules.length!==reachable.length) continue;
        if (!state.known[k]) {
          const thinker=party.slice().sort((a,b)=>d.advancedProfile(b).int-d.advancedProfile(a).int)[0];
          if (!thinker) continue;
          state.known[k]=true;
          d.combatText(thinker,"查明机关联动");
          d.doorSay(thinker,"link",gate);
        }
        const manual=reachable.filter(rule=>["plate","lever","holdLever"].includes(trigger(d,rule.from).type));
        const held=manual.filter(rule=>requiresHolder(d,rule)).length;
        if (held>0) d.doorSay(unit,"cooperate",gate);
        for (const rule of manual) {
          if (state.signals[rule.from]?.on ||
              Object.values(state.tasks).some(task=>task.cell===rule.from) ||
              party.some(ally=>ally.familiar?.job?.cell===rule.from)) {
            if (!and) break;
            continue;
          }
          const type=trigger(d,rule.from).type;
          const holding=requiresHolder(d,rule);
          if (holding && !d.advancedRaid()) continue;
          if (d.advancedRaid() && (type==="holdLever" || type==="lever") &&
              party.some(ally=>sendFamiliar(d,ally,rule.from,"lever",gate))) {
            if (!and) break;
            continue;
          }
          if (holding && (and ? held : 1)>=party.length &&
              !(type==="plate" && party.some(ally=>ally.plateWeights>0))) continue;
          const helper=party.filter(ally=>!state.tasks[ally.id] && path(ally,rule.from)).sort((a,b)=>
            Number(a===leader)-Number(b===leader) || d.distance(a,d.point(rule.from))-d.distance(b,d.point(rule.from)))[0];
          if (helper) {
            state.tasks[helper.id]={cell:rule.from,gate,type,until:d.clock+15};
            if (!and) break;
          }
        }
      }
    }
    if (!state.tasks[unit.id] && teamBreachAction(d,unit,dt,requiredGate)) return true;
    if (ready(d,unit) && d.advancedSkill(d.advancedProfile(unit),"tools").rank>0) {
      const plate=Object.keys(state.seenDevices).map(Number).find(c=>trigger(d,c)?.type==="plate" &&
        d.distance(unit,d.point(c))<=1.06 && !state.signals[c].disarmTried && !state.signals[c].on &&
        d.mechanisms.links.some(rule=>rule.from===c && ["close","enable","release"].includes(rule.action)) &&
        !d.mechanisms.links.some(rule=>rule.from===c && rule.action==="open"));
      if (plate!=null && d.sight(unit,d.point(plate),true)) {
        const signal=state.signals[plate];
        signal.disarmTried=true;
        signal.disabled=d.advancedCheck(unit,"tools")>=15;
        unit.ready=d.clock+DATA.round;
        if (signal.disabled) BATTLE_ANALYSIS.active(d).disarmed++;
        return true;
      }
    }
    return false;
  }

  function requiresHolder(d,rule) {
    const setup=trigger(d,rule.from);
    return !rule.latch && (setup.type==="holdLever" || setup.type==="plate" && !setup.sticky);
  }

  function validate(d,size) {
    for (const entry of d.placements) if (devices[entry.type]) {
      const setup=trigger(d,entry.cell);
      if (setup.type==="roomSensor" && !d.rooms.some(room=>room.id===setup.room)) return label(d,entry.cell)+"：未绑定房间。";
      if (setup.type==="killSensor" && !guarded(d,setup).length) return label(d,entry.cell)+"：未绑定初始守军。";
    }
    if (d.mechanisms.links.some(rule=>!validLink(d,rule))) return "存在失效的机关联动，请重新连接。";
    const stone=Object.keys(d.mechanisms.doors).map(Number).filter(c=>profile(d,c)?.solid);
    if (!stone.length) return null;
    const closed=stone.filter(c=>!installed(d,c).open);
    const resolve=(start,barriers)=>{
      const blocked=new Set(barriers);
      let seen;
      for (;;) {
        seen=new Set([start]);
        for (const cell of seen) for (const next of d.neighbors(cell,d.tiles)) if (!blocked.has(next)) seen.add(next);
        const possible=rule=>{
          const setup=trigger(d,rule.from);
          if (setup.type==="killSensor") return guarded(d,setup).every(guard=>seen.has(guard.cell));
          if (setup.type==="roomSensor") return setup.faction!=="monsters" && setup.count<=size &&
            d.rooms.find(room=>room.id===setup.room)?.cells.some(c=>seen.has(c));
          return seen.has(rule.from) && (setup.type!=="plate" || setup.faction!=="monsters");
        };
        const doors=[...blocked].filter(c=>{
          const list=inputs(d,c,"open");
          if (d.mechanisms.joins[stateKey(c,"open")]==="and") {
            const hands=list.filter(rule=>{
              const setup=trigger(d,rule.from);
              return setup.type==="holdLever" || setup.type==="plate" && !setup.sticky;
            }).length;
            return list.length && hands<=size && list.filter(rule=>requiresHolder(d,rule)).length<size && list.every(possible);
          }
          return list.some(rule=>possible(rule) && (!requiresHolder(d,rule) || size>=2));
        });
        if (!doors.length) return {seen,blocked};
        for (const c of doors) blocked.delete(c);
      }
    };
    const first=resolve(DATA.entrance,closed);
    if (first.blocked.size) return label(d,[...first.blocked][0])+"：从入口不能启动开启条件，或当前小队没有足够人手。";
    if (!d.vaults.some(vault=>vault.value>0 && first.seen.has(vault.cell))) return "没有可抵达且存有宝藏的宝库。";
    // A stone door cannot close across a living party's only exit.
    return null;
  }

  function valid(layout,tiles,live) {
    const record=value=>value && typeof value==="object" && !Array.isArray(value);
    const cell=value=>Number.isInteger(value) && value>=0 && value<tiles.length;
    if (layout!=null && (!record(layout.doors) || !record(layout.devices) || !record(layout.joins) ||
        !Array.isArray(layout.links) || layout.links.length>tiles.length*5 ||
        Object.entries(layout.doors).some(([c,setup])=>!cell(Number(c)) || tiles[c]!==2 || !Object.hasOwn(doors,setup?.type)) ||
        Object.keys(layout.devices).some(c=>!cell(Number(c))) ||
        layout.links.some(rule=>!cell(rule?.from) || !cell(rule?.to) ||
          !Object.values(actions).flat().includes(rule.action) || typeof rule.latch!=="boolean"))) return false;
    return live==null || ["doors","signals","latched","effects","active","seenDoors","seenDevices","searched",
      "known","tasks","tried","blocked"].every(key=>record(live[key])) &&
      Object.entries(live.doors).every(([c,value])=>cell(Number(c)) && tiles[c]===2 && record(value) &&
        (value.hp==null || Number.isFinite(value.hp))) &&
      Object.entries(live.signals).every(([c,value])=>cell(Number(c)) && Array.isArray(value?.homes));
  }

  return {doors,devices,actionsAt,labels,empty,capacity,stoneLimit,installed,profile,trigger,target,label,condition,doorActivity,
    available,configure,link,relocate,initialize,door,isOpen,isHidden,bars,tick,operate,observe,cross,blocks,
    enabled,attackTarget,damageDoor,resolveDoorCell,canKnock,applyKnock,mainPartyAction,waitForClue,stagingGoal,isHolding,validate,valid,stateKey,inputs,requiresHolder,familiarTrap,
    retreatAction,escapeBreachStatus};
})();
