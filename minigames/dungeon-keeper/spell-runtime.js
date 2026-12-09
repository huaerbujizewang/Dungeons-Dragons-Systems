"use strict";

const SPELL_RUNTIME = (() => {
  const statusActive = (d,entry) => entry.until > d.clock && (!entry.concentration || d.units.some(source =>
    source.id === entry.source && source.hp > 0 && source.concentration === entry.concentration));
  const statusEffects = (d,unit) => (unit.spellEffects ?? []).filter(entry => statusActive(d,entry));
  const effect = (d,unit,id) => unit?.spellEffects?.find(entry => entry.status === id && statusActive(d,entry));
  const has = (d,unit,id) => Boolean(effect(d,unit,id));
  const paralyzed = (d,unit) => unit.paralyzedUntil > d.clock || has(d,unit,"paralyzed");
  const unconscious = (d,unit) => d.downed(unit) || effect(d,unit,"sleeping")?.phase === 2;
  const incapacitated = (d,unit) => unit.hp <= 0 || paralyzed(d,unit) ||
    ["stunned","sleeping","incapacitated","banished","lethargic"].some(id => has(d,unit,id));
  const canReact = (d,unit) => !incapacitated(d,unit) && !(unit.reactionAt > d.clock) && !has(d,unit,"noReaction");

  function rollD20(d,advantage,disadvantage) {
    const first = d.roll(20);
    if (Boolean(advantage) === Boolean(disadvantage)) return first;
    const second = d.roll(20);
    return advantage ? Math.max(first,second) : Math.min(first,second);
  }

  function endConcentration(unit) {
    for (const key of ["concentration","faithUntil","markTarget","markUntil"]) delete unit[key];
  }
  const clearInvisibility = (d,unit) => {
    const active = effect(d,unit,"invisible");
    if (active?.breakOnAct) consume(unit,active);
  };
  const concealed = (d,viewer,target) => has(d,target,"invisible") &&
    !has(d,viewer,"seeInvisible") && !has(d,target,"revealed") && !d.glowing(target) &&
    effect(d,target,"tracked")?.source !== viewer.id;
  const zoneActive = (d,zone) => zone.until > d.clock && (!zone.concentration || d.units.some(source =>
    source.id === zone.source && source.hp > 0 && source.concentration === zone.concentration));
  const zoneContains = (d,zone,pos) => d.distance(zone,pos) !== Infinity && (zone.shape === "cube" ?
    Math.max(Math.abs(zone.x-pos.x),Math.abs(zone.y-pos.y)) * DATA.feetPerTile <= zone.radius :
    within(d,zone,pos,zone.radius));
  const zoneAt = (d,pos,...kinds) => d.raid?.spellZones?.some(zone => kinds.includes(zone.kind) &&
    zoneActive(d,zone) && zoneContains(d,zone,pos));
  const cannotSee = (d,pos,viewer=pos) => zoneAt(d,pos,"fog") ||
    (viewer.type !== "vera" || !within(d,viewer,pos,120)) && zoneAt(d,pos,"darkness");
  const silence = (d,pos) => zoneAt(d,pos,"silence");
  const consume = (unit,entry) => {
    if (entry) unit.spellEffects = unit.spellEffects.filter(other => other !== entry);
  };
  const pointFor = (d,point) => {
    if (!point) return false;
    const cell = d.cellAt(point.x,point.y);
    return cell >= 0 && WORLD.walkable(d.tiles[cell]);
  };
  const body = (d,unit) => unit && d.units.includes(unit) && (unit.hp > 0 || d.downed(unit)) && !has(d,unit,"banished");
  const relation = (caster,target,value) => value === "any" || (value === "self" ? caster === target :
    value === "ally" ? caster.faction === target.faction : caster.faction !== target.faction);
  const within = (d,from,to,feet) => d.combatDistance(from,to) * DATA.feetPerTile <= feet + 1e-8;
  const rangeOf = (card,profile) => profile.range ?? (card.range === "触碰" ? 5 :
    card.range.startsWith("自身") ? 0 : card.range.endsWith("尺") ? Number.parseInt(card.range,10) : Infinity);
  const canUseComponents = (d,caster,card,innate=false) => {
    const subtle = caster.type === "vera" && ["惑控","幻术"].includes(card.school) && !innate;
    return subtle || !card.components.includes("V") || !silence(d,caster);
  };
  const damageDice = (d,base,extra,raise,critical,bonus=0,minimum=1) =>
    d.dice([base[0],base[1],(base[2] ?? 0)+bonus],critical,minimum) +
    (extra && raise ? d.dice([extra[0]*raise,extra[1],0],critical,minimum) : 0);

  function inside(d,caster,aim,target,area) {
    if (!area) return true;
    if (area.self && target === caster) return false;
    if (area.shape === "radius") return within(d,aim,target,area.size);
    const dx = target.x - (area.shape === "cube" ? aim.x : caster.x);
    const dy = target.y - (area.shape === "cube" ? aim.y : caster.y);
    if (area.shape === "cube") return Math.max(Math.abs(dx),Math.abs(dy)) <= area.size / DATA.feetPerTile / 2;
    const angle = Math.atan2(aim.y-caster.y,aim.x-caster.x);
    const front = dx*Math.cos(angle)+dy*Math.sin(angle);
    const lateral = Math.abs(dx*Math.sin(angle)-dy*Math.cos(angle));
    const length = area.size/DATA.feetPerTile;
    return front >= 0 && front <= length && (area.shape === "forwardCube" ? lateral <= length/2 :
      area.shape === "line" ? lateral <= .5 : lateral <= front/2);
  }

  const hitsObjects = profile => Boolean(profile?.hitsObjects ||
    (profile?.effect === "damage" && profile.area && !profile.selective && !["毒素","心灵"].includes(profile.type)));

  function selection(d,caster,profile,aim,chosen,feet,raise,preCast=false) {
    if (profile.target === "point") return [];
    const max = (profile.count ?? Infinity) + (profile.extraTargets ?? 0)*raise;
    const candidates = profile.target === "self" ? [caster] :
      chosen?.length ? [...new Set(chosen)] :
      profile.area ? d.units.filter(target => d.distance(caster,target) !== Infinity && inside(d,caster,aim,target,profile.area)) :
      [aim];
    const origin = profile.area && ["radius","cube"].includes(profile.area.shape) ? aim : caster;
    const types = profile.typeGate === "humanoid" ? t => t.faction === "raiders" ||
      DATA.monsters[t.type]?.role?.includes("类人") :
      profile.typeGate === "beast" ? t => DATA.monsters[t.type]?.role?.includes("野兽") : () => true;
    return candidates.filter(target => body(d,target) && relation(caster,target,profile.target) &&
      !(profile.effect === "heal" && DATA.raiders[target.type]?.undead) &&
      (!profile.selective || chosen?.length || profile.effect === "heal" || target.faction !== caster.faction) &&
      types(target) && (d.canFight(target) || preCast && target === caster) && inside(d,caster,aim,target,profile.area) &&
      (profile.area ? d.trace(origin,target,cell=>WORLD.walkable(d.tiles[cell]) &&
        (d.tiles[cell] !== 2 || d.doorOpen(cell) || MECHANISMS.bars(d,cell))) :
        within(d,caster,target,feet) && d.sight(caster,target) && !concealed(d,caster,target)))
      .slice(0,max);
  }

  function areaObjects(d,caster,aim,area) {
    if (!area) return [];
    const origin = ["radius","cube"].includes(area.shape) ? aim : caster;
    const clear = cell => WORLD.walkable(d.tiles[cell]) && (d.tiles[cell] !== 2 || d.doorOpen(cell) || MECHANISMS.bars(d,cell));
    return d.attackableObjects().filter(obj => d.distance(origin,obj) !== Infinity &&
      inside(d,caster,aim,obj,area) && d.trace(origin,obj,clear,true));
  }

  function areaTargets(d,caster,aim,profile) {
    const area = profile.area ?? (profile.zone && profile.radius && !profile.follows ?
      {shape:profile.shape ?? "radius",size:profile.shape === "cube" ? profile.radius*2 : profile.radius} :
      profile.effect === "thorns" ? {shape:"radius",size:20} : null);
    if (!area) return [];
    return selection(d,caster,{area,target:profile.enemiesOnly ? "enemy" : "any",selective:profile.selective},aim,null,Infinity,0);
  }

  function visualizeCast(d,card,profile,{caster,from,aim,targets,type,power,destination}) {
    const visual = COMBAT_VISUALS.spell(card.id,profile,type);
    d.showSpellPulse(from,visual,"cast",0,.36);
    if (profile?.effect === "teleport" || destination) {
      d.showSpellPulse(caster,{motif:"travel",color:"#b7d8ff"});
      if (profile?.effect === "teleport") return;
    }
    if (profile?.projectile) return;
    const area = power?.shape === "pulse" ? {shape:"radius",size:power.radius ?? power.reach} : profile?.area;
    if (area && aim) {
      const flying = ["fireball","vitriolic-sphere","acid-splash"].includes(card.id);
      const delay = flying ? d.showProjectile(from,aim,"orb",{color:visual.color,damageType:profile.type,impact:false}) : 0;
      d.showSpellArea(from,aim,area,visual,delay);
    }
    if (!area || ["heal","status"].includes(profile?.effect)) {
      const points = targets.length ? targets : aim ? [aim] : [];
      for (const point of points) {
        if (point === caster && !area) continue;
        d.showSpellPulse(point,visual);
      }
    }
  }

  function commitCast(d,card,caster,slot,channel,request) {
    clearInvisibility(d,caster);
    if (!request.transfer) spend(caster,card,slot,request);
    const trained = d.unitStats(caster.faction,caster.type,caster.level);
    if (card.level && !request.innate && !request.transfer) {
      if (!request.preCast && card.castingTime !== "反应") caster.slotUntil = d.clock+DATA.round;
      if (trained.abjurer && card.school === "防护") {
        const maxWard = 2*caster.level+trained.int;
        caster.arcaneWard = caster.arcaneWard == null ? maxWard : Math.min(maxWard,caster.arcaneWard+2*slot);
      }
    }
    if (!request.preCast && !request.replaceAttack) caster[channel] = d.clock + DATA.round;
  }

  function resolveDispelDoor(d,request) {
    const cell = request.doorCell ?? request.target?.doorCell ??
      (request.point ? d.cellAt(request.point.x,request.point.y) : null);
    if (cell == null || !MECHANISMS.door(d,cell) || MECHANISMS.isOpen(d,cell)) return null;
    return MECHANISMS.installed(d,cell)?.lock === "arcane" && !MECHANISMS.door(d,cell)?.unlocked ? cell : null;
  }

  function cast(d,card,request,adapter) {
    const {caster, target, point, targets, type, condition, passenger, event, teleportTo, preCast, replaceAttack} = request;
    if (targets != null && !Array.isArray(targets)) return {ok:false,code:"invalid-targets"};
    const profile = SPELL_EFFECTS[card.id];
    if (!profile && !adapter) return {ok:false,code:"needs-scene-adapter",adapter:card.id};
    const slot = request.slot ?? card.level;
    const maxSlot = request.innate ? 9 : 5;
    if (!Number.isInteger(slot) || slot < card.level || slot > maxSlot || (!card.level && slot !== 0)) {
      return {ok:false,code:"invalid-slot"};
    }
    if (!caster || caster.hp <= 0 ||
        (card.level && !request.innate && !request.transfer && (caster.spellSlots?.[slot-1] ?? 0) < 1)) {
      return {ok:false,code:"caster-or-slot-unavailable"};
    }
    if (card.level && !request.innate && !request.transfer && !preCast && card.castingTime !== "反应" &&
        caster.slotUntil > d.clock) {
      return {ok:false,code:"spell-slot-used"};
    }
    if (card.material && !request.innate && !request.transfer &&
        (!(request.material?.gold >= card.material.gold) || request.material.spent)) {
      return {ok:false,code:"missing-material"};
    }
    if (!d.raid || !d.units.includes(caster) || incapacitated(d,caster) ||
        (!preCast && (!body(d,caster) || !d.canFight(caster)))) {
      return {ok:false,code:"caster-unavailable"};
    }
    if (profile?.trigger && (event?.kind !== profile.trigger || event.used || !Number.isFinite(event.at) ||
        event.at < d.clock - DATA.round || (event.caster != null && event.caster !== caster))) {
      return {ok:false,code:"missing-trigger"};
    }
    const channel = card.castingTime === "附赠动作" ? "bonusUntil" : card.castingTime === "反应" ? "reactionAt" : "ready";
    if (!preCast && !replaceAttack && (caster[channel] > d.clock || (channel === "ready" && caster.combo) ||
        (channel === "reactionAt" && (!canReact(d,caster) || has(d,caster,"noOpportunity") && event?.kind === "opportunity")))) {
      return {ok:false,code:"action-unavailable"};
    }
    if (profile && (card.castingTime.endsWith("分钟") || card.castingTime.endsWith("小时"))) {
      return {ok:false,code:"needs-scene-adapter",adapter:card.id};
    }
    if (request.castEvent?.cancelled) {
      if (!preCast && !replaceAttack) caster[channel] = d.clock + DATA.round;
      return {ok:false,code:"countered"};
    }
    if (!canUseComponents(d,caster,card,request.innate)) return {ok:false,code:"component-unavailable"};
    if (!profile) {
      if (!adapter.canCast(d,card,request)) return {ok:false,code:"scene-cast-blocked"};
      if (card.level && !preCast && BOSS_COMBAT.counter(d,caster,card.id)) {
        if (!replaceAttack) caster[channel] = d.clock + DATA.round;
        return {ok:false,code:"countered"};
      }
      const result = adapter.apply(d,card,request);
      if (!result?.ok) return result ?? {ok:false,code:"scene-cast-blocked"};
      commitCast(d,card,caster,slot,channel,request);
      if (!preCast) {
        d.combatText(caster,card.name);
        d.onEvent("sound","magic");
      }
      return result;
    }
    if (type && !profile.types?.includes(type)) return {ok:false,code:"invalid-damage-type"};
    if (profile.effect === "absorb" && (!type || event.type !== type || !(event.damage > 0))) {
      return {ok:false,code:"invalid-trigger"};
    }
    const zone = profile.effect === "dispel" && d.raid.spellZones?.find(entry =>
      entry === event?.zone || entry.id === event?.zoneId);
    const doorCell = profile.effect === "dispel" && !zone ? resolveDispelDoor(d,request) : null;
    const directObject = !profile.area && (profile.roll === "attack" || profile.effect === "dispel") &&
      target?.isObject ? d.objectTarget(target) : null;
    const aim = profile.target === "self" || profile.area?.self || profile.follows ? caster :
      zone || (doorCell != null ? d.point(doorCell) : null) || directObject || point || target || targets?.[0];
    if (!pointFor(d,aim)) return {ok:false,code:"invalid-target"};
    let feet = profile.trigger === "meleeHit" ? 5 + (0.06 + DATA.meleeLunge) * DATA.feetPerTile : rangeOf(card,profile);
    if (profile.scalingRange) feet *= (caster.level >= 17 ? 8 : caster.level >= 11 ? 4 : caster.level >= 5 ? 2 : 1);
    const directional = profile.area && ["line","cone","forwardCube"].includes(profile.area.shape);
    const revealAim = profile.target === "point" || Boolean(profile.area || profile.zone || doorCell != null || directObject);
    if (d.distance(caster,aim) === Infinity || (!directional && !within(d,caster,aim,feet)) ||
        (!profile.ignoreSight && !directional && (!d.sight(caster,aim,revealAim) ||
        aim !== caster && cannotSee(d,aim,caster) && !profile.area))) return {ok:false,code:"out-of-reach"};
    const raise = slot-card.level;
    const selected = selection(d,caster,profile,aim,targets,feet,raise,preCast);
    const objectTargets = hitsObjects(profile) ? areaObjects(d,caster,aim,profile.area) :
      directObject ? [directObject] : [];
    if (profile.target !== "point" && !selected.length && !objectTargets.length && !zone && doorCell == null) {
      return {ok:false,code:"no-valid-target"};
    }
    if (profile.effect === "stabilize" && !selected.some(unit=>d.downed(unit))) return {ok:false,code:"no-downed-target"};
    if (card.id === "minor-illusion" && caster.faction !== "monsters") return {ok:false,code:"needs-scene-adapter",adapter:card.id};
    if (["energyProtection","resistance","fireShield"].includes(profile.status) && !type) return {ok:false,code:"missing-damage-type"};
    if (profile.effect === "cleanse" && !profile.remove.some(key => condition === key || condition == null)) {
      return {ok:false,code:"unknown-condition"};
    }
    if (profile.effect === "teleport" && !destination(d,aim,caster)) return {ok:false,code:"blocked-destination"};
    if (passenger && (!profile.passenger || passenger === caster || !body(d,passenger) ||
        passenger.faction !== caster.faction || !within(d,caster,passenger,5) ||
        d.unitSpan(DATA.groups[passenger.faction][passenger.type]) > d.unitSpan(DATA.groups[caster.faction][caster.type]))) {
      return {ok:false,code:"invalid-passenger"};
    }
    const landing = passenger && d.adjacent(d.cellAt(aim.x,aim.y)).map(cell => d.point(cell))
      .find(p => destination(d,p,passenger));
    if (passenger && !landing) return {ok:false,code:"blocked-destination"};
    if (profile.effect === "counter" && (!event.cast || !event.cast.caster || event.cast.caster !== target ||
        !within(d,caster,target,60) || event.cast.cancelled || !event.cast.spell ||
        !SPELLS.get(event.cast.spell)?.components)) return {ok:false,code:"invalid-trigger"};
    const trained = d.unitStats(caster.faction,caster.type,caster.level);
    const modifier = request.abilityModifier ?? trained.spellModifier ?? Math.max(trained.int,trained.wis,trained.cha);
    const bonus = (trained.magicSpell ?? 0) + (trained.difficultyBonus ?? 0);
    const attack = request.attackBonus ?? modifier+trained.proficiency+bonus;
    const dc = request.saveDC ?? (trained.spellSaveDC ?? 8+modifier+trained.proficiency+bonus)+
      Number(Boolean(trained.innate && caster.innateUntil > d.clock));
    if (![modifier,attack,dc].every(Number.isFinite)) return {ok:false,code:"invalid-spell-stat"};

    if (card.level && !profile.trigger && !preCast && BOSS_COMBAT.counter(d,caster,card.id)) {
      if (!replaceAttack) caster[channel] = d.clock + DATA.round;
      return {ok:false,code:"countered"};
    }
    commitCast(d,card,caster,slot,channel,request);
    if (event && profile.trigger) event.used = true;
    const token = card.concentration ?
      (request.transfer && caster.concentration?.startsWith(`spell:${card.id}:`) ? caster.concentration :
        `spell:${card.id}:${caster.id}:${d.clock}`) : null;
    if (token) {
      delete caster.faithUntil;
      caster.concentration = token;
    }
    const ctx = {d,card,caster,profile,aim,targets:selected,objectTargets,raise,modifier,attack,dc,slot,token,
      type,condition,passenger,landing,event,teleportTo,zone,doorCell};
    const from = {x:caster.x,y:caster.y};
    const visualAim = {x:aim.x,y:aim.y};
    const visualTargets = [...selected,...objectTargets].map(unit => unit === caster ? unit : {x:unit.x,y:unit.y});
    apply(ctx);
    const line = card.id === "shatter" && objectTargets.length ? "shatter" : card.level >= 3 ? "spell" : null;
    if (line && trained.lines?.[line]) d.speak(caster,line,{key:line+":"+caster.id,priority:4});
    if (!preCast && !event?.deferred) {
      const teleported = caster.x !== from.x || caster.y !== from.y;
      visualizeCast(d,card,profile,{caster,from,aim:visualAim,targets:visualTargets,type,destination:teleported});
      if (passenger && teleported) d.showSpellPulse(passenger,{motif:"travel",color:"#b7d8ff"});
      d.combatText(caster,card.name);
      d.onEvent("sound","magic");
    } else if (event?.deferred) {
      d.combatText(caster,card.name,"#ffdc8c");
    }
    return {ok:true,targets:selected.map(unit=>unit.id),objects:objectTargets.map(obj=>obj.id),...(ctx.riderResult ?? {})};
  }

  function spend(caster,card,slot,request) {
    if (card.level && !request.innate) caster.spellSlots[slot-1]--;
    if (card.material?.consumed && !request.innate) request.material.spent = true;
  }

  function destination(d,p,caster) {
    const cell = d.cellAt(p.x,p.y);
    return (d.tiles[cell] === 1 || d.tiles[cell] === 6) && d.canFight(p) &&
      d.units.every(other => other === caster || other.hp <= 0 || d.distance(other,p) >= .63);
  }

  function attach(ctx,unit,status,overrides={}) {
    if (status === "poison" && DATA.raiders[unit.type]?.poisonImmune) return;
    const {d,card,caster,profile,token,dc,slot,type} = ctx;
    const seconds = overrides.seconds ?? profile.seconds ?? (card.seconds || DATA.round);
    const entry = {spell:card.id,status,source:caster.id,concentration:token,slot,dc,until:d.clock+seconds,
      next:d.clock+DATA.round,repeat:profile.repeat,whenHidden:profile.repeatWhenHidden,type,
      bonus:(profile.bonus ?? 0)+(profile.upcastBonus ?? 0)*ctx.raise,breakOnAct:profile.breakOnAct,...overrides};
    const entries = unit.spellEffects ??= [];
    const previous = statusEffects(d,unit).find(other => other.status === status && other.source === caster.id);
    if (previous) consume(unit,previous);
    unit.spellEffects.push(entry);
    if (incapacitated(d,unit)) endConcentration(unit);
    if (status === "prone") unit.proneUntil = Math.max(unit.proneUntil ?? 0, entry.until);
    if (profile.alsoProne) unit.proneUntil = Math.max(unit.proneUntil ?? 0, d.clock + DATA.round);
    if (status === "revealed") delete unit.hidden;
    if (status === "poisonProtection") {
      delete unit.poisonUntil;
      consume(unit,effect(d,unit,"poison"));
    }
    if (status === "aid") {
      const before = Math.max(previous?.bonus ?? 0, ...statusEffects(d,unit).filter(e=>e !== entry && e.status === "aid").map(e=>e.bonus));
      const increase = Math.max(0,entry.bonus-before);
      if (increase > 0) {
        unit.hp = Math.min(unit.maxHp+entry.bonus,unit.hp+increase);
        if (unit.hp > 0) delete unit.deathSaves;
      }
    }
    return entry;
  }

  function protectAllies(ctx) {
    const {d,caster,profile,targets} = ctx;
    if (!(caster.sorceryPoints > 0) || !profile.area || !profile.roll || ["attack","direct"].includes(profile.roll)) {
      return null;
    }
    const allies = targets.filter(target => target.faction === caster.faction && target !== caster && body(d,target));
    if (!allies.length) return null;
    caster.sorceryPoints--;
    d.combatText(caster,"小心施法","#ffd89c");
    return new Set(allies.slice(0,Math.max(1,ctx.modifier ?? 1)));
  }

  function apply(ctx) {
    const {d,card,caster,profile,aim,targets,objectTargets,raise,modifier,attack,dc,slot,token,type,condition,passenger,landing,event,teleportTo,doorCell} = ctx;
    switch (profile.effect) {
      case "absorb": {
        const nextTurn = caster.ready > d.clock ? caster.ready : d.clock+DATA.round;
        attach(ctx,caster,"absorbedElement",{type,seconds:nextTurn-d.clock});
        attach(ctx,caster,"elementalStrike",{type,slot,availableAt:nextTurn,seconds:nextTurn-d.clock+DATA.round});
        return;
      }
      case "damage":
      case "rider":
        inflict(ctx);
        if (profile.zone) {
          (d.raid.spellZones ??= []).push({kind:profile.zone,x:aim.x,y:aim.y,radius:profile.area.size,
            slot,until:d.clock+profile.zoneSeconds});
        }
        if (profile.teleportAfter && teleportTo && targets.some(target=>within(d,target,teleportTo,5)) &&
            pointFor(d,teleportTo) && destination(d,teleportTo,caster)) {
          Object.assign(caster,teleportTo,{step:null});
        }
        return;
      case "heal":
        for (const target of targets) {
          const bonus = profile.modifier ? modifier : 0;
          const healed = has(d,target,"beacon") ? profile.dice[0]*profile.dice[1]+bonus+
            (profile.extra ? raise*profile.extra[0]*profile.extra[1] : 0) :
            damageDice(d,profile.dice,profile.extra,raise,false,bonus);
          const cardInfo = DATA.raiders[caster.type];
          const blessing = (caster.type === "cleric" || caster.type === "noviceCleric") && d.hasNews("blessing") ? 2 : 0;
          const extra = (cardInfo?.life ? 2+slot : 0) + (cardInfo?.land ? d.roll(4) : 0) + blessing;
          const restored = d.restoreHealth(target,healed+extra);
          if (restored > 0) d.combatText(target,`+${restored}`,"#9ce8a5");
        }
        return;
      case "status": {
        const careful = profile.roll ? protectAllies(ctx) : null;
        for (const target of targets) {
          if (careful?.has(target)) continue;
          if (profile.roll) d.warnGuards(target,caster,caster);
          if (!profile.roll || !d.savingThrow(target,profile.roll,dc,caster,{ignoreCover:profile.ignoreCover})) {
            const status = card.id === "blindness-deafness" && condition === "deaf" ? "deaf" : profile.status;
            attach(ctx,target,status,status === "sleeping" ? {phase:1} : {});
          }
        }
        return;
      }
      case "temporary": {
        const value = (profile.fixed ?? d.dice(profile.dice))+(profile.extraFixed ?? 0)*raise;
        if (value >= (caster.tempHp ?? 0)) {
          consume(caster,effect(d,caster,"agathys"));
          caster.tempHp = value;
          if (profile.status) attach(ctx,caster,profile.status,{amount:value});
        }
        return;
      }
      case "stabilize":
        for (const target of targets) if (d.downed(target)) {
          target.deathSaves = {successes:0,failures:0,nextAt:null};
        }
        return;
      case "zone": {
        const zone = {id:`zone:${card.id}:${caster.id}:${d.clock}`,kind:profile.zone,source:caster.id,
          concentration:token,x:aim.x,y:aim.y,radius:profile.radius+(profile.radiusPerSlot ?? 0)*raise,
          until:d.clock+card.seconds,shape:profile.shape,canMove:profile.canMove,roll:profile.roll,dc,
          difficult:profile.difficult,type:profile.type,slot,next:{}, restrain:profile.restrain,
          initialOnly:profile.initialOnly,follows:profile.follows,enemiesOnly:profile.enemiesOnly,
          dice:profile.dice && [profile.dice[0]+(profile.extra?.[0] ?? 0)*raise,profile.dice[1],0]};
        (d.raid.spellZones ??= []).push(zone);
        tickZone(d,zone,true);
        return;
      }
      case "grease":
        (d.raid.hexGrease ??= []).push({id:`spell:${caster.id}:${d.clock}`,x:aim.x,y:aim.y,dc,until:d.clock+60});
        for (const unit of d.spellTargets(aim,1)) d.checkGrease(unit,d.greaseAt(unit));
        return;
      case "thorns":
        (d.raid.thorns ??= []).push({x:aim.x,y:aim.y,source:caster.id,id:token,until:d.clock+card.seconds});
        return;
      case "illusion":
        d.applyMinorIllusion(caster,d.cellAt(aim.x,aim.y),dc);
        return;
      case "teleport":
        Object.assign(caster,{x:aim.x,y:aim.y,step:null});
        if (passenger) Object.assign(passenger,{x:landing.x,y:landing.y,step:null});
        return;
      case "counter":
        if (!d.savingThrow(event.cast.caster,"con",dc)) event.cast.cancelled = true;
        return;
      case "dispel":
        if (ctx.zone) {
          const zone = ctx.zone;
          if (zone.slot <= slot || d.roll(20)+modifier >= 10+zone.slot) {
            d.raid.spellZones = d.raid.spellZones.filter(entry => entry !== zone);
          }
        }
        if (doorCell != null) {
          const door = MECHANISMS.door(d,doorCell);
          if (door && (2 <= slot || d.roll(20)+modifier >= 12)) door.unlocked = true;
        }
        for (const target of targets) {
          target.spellEffects = (target.spellEffects ?? []).filter(entry =>
            entry.slot > slot && d.roll(20)+modifier < 10+entry.slot);
        }
        return;
      case "cleanse":
        for (const target of targets) {
          const available = profile.remove.filter(key => (!condition || key === condition) &&
            (has(d,target,key) || nativeCondition(target,key,d.clock)));
          for (const status of available.slice(0,profile.one ? 1 : undefined)) {
            target.spellEffects = (target.spellEffects ?? []).filter(entry => entry.status !== status);
            if (nativeCondition(target,status,d.clock)) delete target[nativeCondition(target,status,d.clock)];
          }
        }
        return;
    }
  }

  function nativeCondition(target,status,clock) {
    const property = {blind:"blindUntil",paralyzed:"paralyzedUntil",poison:"poisonUntil"}[status];
    return target[property] > clock ? property : null;
  }

  function inflict(ctx) {
    const {d,caster,profile,aim,targets,objectTargets=[],raise,type,dc,attack,event} = ctx;
    const origin = profile.area && ["radius","cube"].includes(profile.area.shape) ? aim : caster;
    const casterLevel = caster.level ?? 1;
    const cantripScale = casterLevel >= 17 ? 4 : casterLevel >= 11 ? 3 : casterLevel >= 5 ? 2 : 1;
    const beams = profile.cantripBeams ? cantripScale : (profile.beams ?? 1) + (profile.upcastBeams ? raise : 0);
    const allTargets = targets.length ? targets : objectTargets;
    const assignments = beams > 1 ? Array.from({length:beams},(_,i)=>allTargets[i % allTargets.length]) : allTargets;
    const trained = d.unitStats(caster.faction,caster.type,caster.level);
    const rollDamage = (base,extra,raise,critical) => damageDice(d,base,extra,raise,critical,0,
      trained.elementalAdept === (type ?? profile.type) ? 2 : 1);
    const areaDamage = profile.area && !profile.woundedSides ? rollDamage(
      [profile.dice[0]*(!ctx.card.level ? cantripScale : 1),profile.dice[1],profile.dice[2]],profile.extra,raise,false) : null;
    const areaSecondary = profile.area && profile.secondary ? damageDice(d,profile.secondary,null,0,false) : null;
    if (profile.projectile === "missile") {
      const packets = new Map();
      const careful = protectAllies(ctx);
    for (const [index,target] of assignments.entries()) {
      if (careful?.has(target)) continue;
        if (!body(d,target)) continue;
        const packet = packets.get(target) ?? {total:0,indices:[]};
        packet.total += damageDice(d,profile.dice,null,0,false);
        packet.indices.push(index);
        packets.set(target,packet);
      }
      for (const [target,{total,indices}] of packets) {
        const shield = d.hurt(target,total,{damageType:"力场",source:caster,magicMissile:true})==="shield";
        for (const index of indices) d.showProjectile(caster,target,"missile",
          {index,count:assignments.length,color:"#b3ceff",blocked:shield,homing:true,impact:false});
        if (shield) d.showSpellPulse(target,{motif:"guard",color:"#bdefff"},"impact",.26,.27);
        else d.warnGuards(target,caster,caster);
      }
      return;
    }
    const damageType = profile.secondaryChoice ? profile.type : type ?? profile.type;
    const secondType = profile.secondaryChoice ? type ?? profile.secondaryType : profile.secondaryType;
    const canHitObjects = hitsObjects(profile);
    if (canHitObjects && objectTargets.length) {
      for (const obj of objectTargets) {
        d.damageObject(caster,obj,{hit:true,damage:areaDamage,damageType,
          secondary:areaSecondary ? {amount:areaSecondary,type:secondType} : undefined});
      }
    }
    const careful = protectAllies(ctx);
    for (const [index,target] of assignments.entries()) {
      if (careful?.has(target)) continue;
      const isObject = Boolean(target?.isObject);
      if (isObject && canHitObjects) continue;
      if (!isObject && !body(d,target)) continue;
      if (isObject && !d.objectTarget(target)) continue;
      let critical = profile.effect === "rider" && Boolean(event?.critical);
      let saved = false;
      const rollType = profile.roll;
      if (rollType === "attack") {
        const result = spellAttack(d,caster,target,attack,ctx.card.id);
        if (profile.projectile) d.showProjectile(caster,target,profile.projectile === true ? "orb" : profile.projectile,
          {hit:result.hit,blocked:result.blocked,index,count:assignments.length,damageType:type ?? profile.type});
        if (!result.hit) continue;
        critical = result.critical;
      } else if (rollType && rollType !== "direct") {
        const construct = profile.constructDisadvantage && /构装/.test(DATA.monsters[target.type]?.role ?? "");
        saved = d.savingThrow(target,rollType,dc,origin,{ignoreCover:profile.ignoreCover,disadvantage:construct});
        if (saved && !profile.half) continue;
      }
      const [count,sides,bonus] = profile.dice;
      const dice = [count * (!ctx.card.level && !profile.cantripBeams ? cantripScale : 1),
        !isObject && profile.woundedSides && target.hp < target.maxHp ? profile.woundedSides : sides,bonus];
      let base;
      if (profile.burst) {
        base = 0;
        let pending = dice[0]*(critical ? 2 : 1);
        let budget = Math.max(0,ctx.modifier);
        while (pending-- > 0) {
          const rolled = d.roll(sides);
          base += rolled;
          if (rolled === sides && budget > 0) { budget--; pending++; }
        }
      } else base = areaDamage ?? rollDamage(dice,profile.extra,raise,critical);
      if (!isObject && profile.fiendUndeadBonus && /邪魔|亡灵|不死/.test(DATA.monsters[target.type]?.role ?? "")) {
        base += d.dice([1,8,0],critical);
      }
      let secondary = profile.secondary ?
        {amount:areaSecondary ?? damageDice(d,profile.secondary,null,0,critical),type:secondType} : undefined;
      if (rollType === "attack" && ["chill-touch","shocking-grasp","thorn-whip","steel-wind-strike"].includes(ctx.card.id)) {
        const rider = meleeRider(d,caster,critical);
        if (rider) secondary = [secondary,rider].filter(Boolean);
      }
      if (event?.deferred) {
        ctx.riderResult = {damage:base,damageType};
        return;
      }
      if (isObject) {
        d.damageObject(caster,target,{hit:true,critical,damage:base,damageType,secondary});
        continue;
      }
      d.warnGuards(target,caster,caster);
      deal(d,target,base,damageType,saved,critical,caster,secondary);
      if (!saved && target.hp > 0) {
        if (profile.status && (!profile.conditionSave || !d.savingThrow(target,profile.conditionSave,dc))) attach(ctx,target,profile.status);
        if (profile.push && (!profile.maxPushSize || DATA.monsters[target.type]?.size !== "huge")) {
          displace(d,caster,target,profile.push);
        }
        if (profile.delay) attach(ctx,target,"delayedDamage",{seconds:12,dice:[...profile.delay,0],type:damageType});
        if (profile.banish && target.hp <= 50) attach(ctx,target,"banished",{seconds:60});
      }
    }
  }

  function deal(d,target,amount,type,saved,critical,caster,secondary) {
    if (caster) clearInvisibility(d,caster);
    d.hurt(target,saved ? Math.floor(amount/2) : amount,{critical,save:saved,damageType:type,
      secondary:secondary && (Array.isArray(secondary) ? secondary : [secondary]).map(part =>
        ({...part,amount:saved ? Math.floor(part.amount/2) : part.amount})),
      physical:["挥砍","穿刺","钝击"].includes(type),source:caster,spellDamage:true});
  }

  function displace(d,caster,target,feet) {
    const distance = d.distance(caster,target);
    if (!distance || !Number.isFinite(distance)) return;
    const sign = Math.sign(feet);
    const dx = (target.x-caster.x)*sign/distance;
    const dy = (target.y-caster.y)*sign/distance;
    const length = Math.min(Math.abs(feet)/DATA.feetPerTile,feet < 0 ? Math.max(0,distance-.7) : Infinity);
    if (!length) return;
    const x = target.x, y = target.y;
    for (let offset=.2; offset <= length+.01; offset += .2) {
      const pos = {x:x+offset*dx,y:y+offset*dy};
      if (!destination(d,pos,target) || !d.sight(target,pos)) break;
      Object.assign(target,pos,{step:null});
    }
  }

  function spellAttack(d,caster,target,bonus,spellId) {
    const ranged = !["chill-touch","shocking-grasp","thorn-whip","steel-wind-strike"].includes(spellId);
    return d.resolveAttackRoll(caster,target,{bonus,isSpell:true,ranged,spellId});
  }

  function restraint(d,unit) {
    const zones = d.raid?.spellZones ?? [];
    const entangled = effect(d,unit,"zoneRestraint");
    return entangled && zones.some(zone => zone.id === entangled.zone && zoneActive(d,zone) &&
      (zone.initialOnly || zoneContains(d,zone,unit))) ? entangled : null;
  }

  function tickZone(d,zone,initial=false) {
    if (!zone.dice && !zone.restrain) return;
    if (zone.initialOnly && !initial) return;
    const caster = d.units.find(unit => unit.id === zone.source);
    if (zone.follows && caster) Object.assign(zone,{x:caster.x,y:caster.y});
    let damage;
    for (const target of d.units) {
      if (!body(d,target) || !d.canFight(target)) continue;
      if (zone.enemiesOnly && caster?.faction === target.faction) continue;
      if (!zoneContains(d,zone,target)) {
        continue;
      }
      if (zone.next[target.id] > d.clock) continue;
      zone.next[target.id] = d.clock+DATA.round;
      if (zone.dice) {
        const saved = Boolean(zone.roll && d.savingThrow(target,zone.roll,zone.dc,zone));
        damage ??= d.dice(zone.dice);
        deal(d,target,damage,zone.type,saved,false,caster);
        const [motif,color] = COMBAT_VISUALS.element(zone.type);
        d.showSpellPulse(target,{motif,color},"impact",0,.36);
      } else if (target.hp > 0 && !(zone.initialOnly && target === caster) &&
          !restraint(d,target) && !d.savingThrow(target,zone.restrain,zone.dc,zone)) {
        consume(target,effect(d,target,"zoneRestraint"));
        (target.spellEffects ??= []).push({spell:zone.kind,slot:zone.slot,status:"zoneRestraint",zone:zone.id,
          source:zone.source,concentration:zone.concentration,next:d.clock,until:zone.until,dc:zone.dc});
      }
    }
  }

  function moveZone(d,caster,id,point) {
    const zone = d.raid?.spellZones?.find(entry => entry.id === id && entry.source === caster.id);
    if (!zone || !zone.canMove || !zoneActive(d,zone) || !body(d,caster) || caster.hp <= 0 ||
        caster.ready > d.clock || !pointFor(d,point) || !within(d,zone,point,zone.canMove)) {
      return {ok:false,code:"zone-move-blocked"};
    }
    Object.assign(zone,{x:point.x,y:point.y});
    caster.ready = d.clock+DATA.round;
    tickZone(d,zone);
    d.showSpellPulse(zone,COMBAT_VISUALS.spell("",{effect:"zone",zone:zone.kind}));
    return {ok:true};
  }

  function wake(d,helper,target) {
    const asleep = effect(d,target,"sleeping");
    if (!asleep || !body(d,helper) || helper.hp <= 0 || helper.ready > d.clock || !within(d,helper,target,5)) {
      return {ok:false,code:"wake-blocked"};
    }
    helper.ready = d.clock+DATA.round;
    endSleep(d,target,asleep);
    return {ok:true};
  }

  function tick(d) {
    for (const unit of d.units) {
      if ((unit.concentration != null || unit.markTarget != null) && incapacitated(d,unit)) endConcentration(unit);
    }
    const livingEnemies = faction => d.units.filter(unit => unit.faction !== faction && body(d,unit) && d.canFight(unit));
    const hasCombat = caster => caster.faction === "raiders" ?
      d.livingRaiders().some(ally => d.visibleEnemies(ally,d.unitStats(ally.faction,ally.type,ally.level)).length > 0) :
      livingEnemies(caster.faction).some(enemy => d.sight(caster,enemy));
    const checkZoneDrop = (caster,occupants,enemiesOnly,harmful,insideFn,blocksDifficulty,label) => {
      if (!caster || !livingEnemies(caster.faction).length) {
        if (caster) {
          endConcentration(caster);
          d.combatText(caster,label);
        }
        return;
      }
      const alliesIn = enemiesOnly ? [] : occupants.filter(unit => unit.faction === caster.faction);
      const enemiesIn = occupants.filter(unit => unit.faction !== caster.faction);
      const blocksTravel = caster.faction === "raiders" && blocksDifficulty && d.advancedRaid?.() &&
        d.livingRaiders().some(unit => [d.raid.retreat ? DATA.entrance : d.raid.search?.goal,unit.step]
          .some(cell => Number.isInteger(cell) && insideFn(d.point(cell))));
      if ((!hasCombat(caster) && !enemiesIn.length) ||
          (harmful && !enemiesOnly && alliesIn.length > enemiesIn.length) ||
          (blocksTravel && !enemiesIn.length)) {
        endConcentration(caster);
        d.combatText(caster,label);
      }
    };
    for (const zone of d.raid?.spellZones ?? []) {
      if (!zone.concentration || !zoneActive(d,zone)) continue;
      const caster = d.units.find(unit => unit.id === zone.source);
      if (!caster) continue;
      const occupants = d.units.filter(unit => body(d,unit) && d.canFight(unit) && zoneContains(d,zone,unit));
      checkZoneDrop(caster,occupants,Boolean(zone.enemiesOnly),Boolean(zone.dice || zone.restrain || zone.difficult),
        point => zoneContains(d,zone,point),Boolean(zone.difficult),zone.kind === "web" ? "解除蛛网术" : "解除专注");
    }
    for (const area of d.raid?.thorns ?? []) {
      if (area.until <= d.clock) continue;
      const caster = d.units.find(unit => unit.id === area.source && unit.hp > 0 && unit.concentration === area.id);
      if (!caster) continue;
      const occupants = d.units.filter(unit => body(d,unit) && d.canFight(unit) && d.distance(area,unit) <= 4);
      checkZoneDrop(caster,occupants,false,true,point => d.distance(area,point) <= 4,true,"解除专注");
    }
    for (const unit of d.units) {
      if ((unit.concentration != null || unit.markTarget != null) && !livingEnemies(unit.faction).length &&
          !d.units.some(other => effect(d,other,"haste")?.source === unit.id)) {
        endConcentration(unit);
      }
    }
    for (const target of d.units) {
      const active = statusEffects(d,target);
      if (target.spellEffects) {
        for (const expired of target.spellEffects.filter(entry => !active.includes(entry))) {
          if (expired.status === "aid") {
            const still = active.filter(entry=>entry.status === "aid").map(entry=>entry.bonus);
            target.hp = Math.min(target.hp,target.maxHp+Math.max(0,...still));
          }
          if (expired.status === "haste") active.push({spell:expired.spell,status:"lethargic",
            source:expired.source,until:d.clock+DATA.round});
          if (expired.status === "sleeping" && expired.phase === 2) endSleep(d,target,expired);
        }
        target.spellEffects = active;
      }
      for (const entry of active) {
        if (entry.status === "agathys" && !(target.tempHp > 0)) {
          consume(target,entry);
          continue;
        }
        if (entry.next > d.clock) continue;
        const source = d.units.find(unit=>unit.id===entry.source);
        if (entry.status === "heroism" && target.hp>0 && source) {
          target.tempHp = Math.max(target.tempHp ?? 0,d.unitStats(source.faction,source.type,source.level).spellModifier);
          entry.next = d.clock+DATA.round;
        } else if (entry.status === "sleeping" && entry.phase === 1) {
          if (d.savingThrow(target,"wis",entry.dc)) consume(target,entry);
          else entry.phase = 2;
        } else if (entry.status === "delayedDamage") {
          if (target.hp > 0 || d.downed(target)) deal(d,target,d.dice(entry.dice),entry.type,false,false,source);
          consume(target,entry);
        } else if (entry.repeat && target.hp > 0 &&
            (!entry.whenHidden || !source || !d.sight(target,source))) {
          entry.next = d.clock + DATA.round;
          if (d.savingThrow(target,entry.repeat,entry.dc)) consume(target,entry);
        }
      }
    }
    if (d.raid?.thorns) {
      d.raid.thorns = d.raid.thorns.filter(area => area.until > d.clock &&
        d.units.some(source => source.id === area.source && source.hp > 0 && source.concentration === area.id));
    }
    if (d.raid?.spellZones) {
      d.raid.spellZones = d.raid.spellZones.filter(zone=>zoneActive(d,zone));
      for (const zone of d.raid.spellZones) tickZone(d,zone);
    }
  }

  function endSleep(d,unit,entry=effect(d,unit,"sleeping")) {
    if (entry?.phase === 2) unit.proneUntil = Math.max(unit.proneUntil ?? 0,d.clock+DATA.round/2);
    consume(unit,entry);
  }

  function armor(d,unit,ac,dex) {
    const bonus = unit.faction === "raiders" ? d.raiderDifficulty(unit.type).bonus : 0;
    if (has(d,unit,"mageArmor")) ac = Math.max(ac,13+dex+bonus);
    if (has(d,unit,"barkskin")) ac = Math.max(ac,17+bonus);
    return ac + 5*Number(has(d,unit,"shield")) + 2*Number(has(d,unit,"haste")) + 2*Number(has(d,unit,"faith")) +
      (unit.protectedUntil > d.clock ? unit.protectedArmor : 0);
  }

  function attackModifier(d,caster,target) {
    const sync = has(d,caster,"synaptic") ? d.roll(6) : 0;
    const ward = has(d,target,"bladeWard") ? d.roll(4) : 0;
    const bless = has(d,caster,"bless") ? d.roll(4) : 0;
    const bane = has(d,caster,"bane") ? d.roll(4) : 0;
    return bless - bane - ward - sync + Number(Boolean(d.militarySupport(caster)));
  }

  function saveModifier(d,unit,ability,isConcentration=false) {
    const mind = effect(d,unit,"mindSliver");
    consume(unit,mind);
    const sync = isConcentration && has(d,unit,"synaptic") ? d.roll(6) : 0;
    return (has(d,unit,"bless") ? d.roll(4) : 0) - (has(d,unit,"bane") ? d.roll(4) : 0) - (mind ? d.roll(4) : 0) - sync;
  }

  function reduceDamage(d,unit,amount,type) {
    if (type === "雷鸣" && silence(d,unit)) return 0;
    const ward = effect(d,unit,"resistance");
    if (ward && ward.type === type && amount > 0 && !(ward.used > d.clock)) {
      ward.used = d.clock+DATA.round;
      return Math.max(0,amount-d.roll(4));
    }
    return amount;
  }

  function resistance(d,unit,type) {
    const stats = DATA.raiders[unit.type];
    const shield = effect(d,unit,"fireShield");
    return (stats?.physicalResist && ["挥砍","穿刺","钝击","暗蚀","黯蚀"].includes(type)) ||
      type === "火焰" && stats?.fireResist || type === "毒素" && stats?.poisonResist ||
      effect(d,unit,"absorbedElement")?.type === type && Boolean(type) ||
      (shield && (shield.type === "火焰" ? type === "寒冷" : type === "火焰")) ||
      (type === "毒素" && has(d,unit,"poisonProtection")) ||
      (["挥砍","穿刺","钝击"].includes(type) && has(d,unit,"stoneskin")) ||
      effect(d,unit,"energyProtection")?.type === type && Boolean(type);
  }

  function meleeRider(d,unit,critical) {
    const charge = effect(d,unit,"elementalStrike");
    if (!charge || d.clock < charge.availableAt) return null;
    consume(unit,charge);
    return {amount:d.dice([charge.slot,6,0],critical),type:charge.type};
  }

  return {cast,has,effect,consume,tick,armor,attackModifier,saveModifier,resistance,reduceDamage,meleeRider,
    unconscious,paralyzed,incapacitated,canReact,canUseComponents,rollD20,endConcentration,endSleep,
    clearInvisibility,concealed,cannotSee,silence,zoneAt,zoneActive,zoneContains,moveZone,wake,restraint,areaTargets};
})();
