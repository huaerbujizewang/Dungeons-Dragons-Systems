"use strict";

const BOSS_COMBAT = (() => {
  const has = (d,unit,id) => SPELL_RUNTIME.has(d,unit,id);
  const cast = (d,unit,id,request={}) => {
    const card = SPELLS.get(id);
    if (!card) return false;
    const slot = request.slot ?? (card.level ? d.lowestSpellSlot(unit,card.level) : 0);
    if (card.level && !slot) return false;
    return d.castSpell(id,{caster:unit,slot,...request}).ok;
  };
  const inReach = (d,from,to,feet) => d.distance(from,to) <= feet / DATA.feetPerTile + 1e-6 && d.sight(from,to);
  const available = (d,unit) => !(unit.ready > d.clock || unit.combo);
  const injured = (current,ally) => !current || ally.hp / ally.maxHp < current.hp / current.maxHp ? ally : current;

  function form(d,unit,stats) {
    if (!(unit.wolfUntil > d.clock)) return stats;
    const bonus = stats.difficultyBonus ?? 0;
    return {...stats,ac:12+bonus,speed:40,sight:12,passive:15,range:5,toHit:4+bonus,dice:[1,6,2],
      weapon:"claw",damageType:"穿刺",ranged:false,spell:false,spellId:null,shield:false,heal:null};
  }

  function setup(d,unit,stats) {
    unit.spellSlots = [...(stats.slots ?? [])];
    unit.healSlots = [];
    unit.inspiration = true;
    unit.secondWind = stats.secondWind ?? 0;
    unit.surge = stats.surge ?? false;
    unit.superiority = stats.battleMaster ? 4 : 0;
    unit.channelDivinity = stats.glory || stats.life ? (unit.type === "dominic" ? 3 : 2) : 0;
    if (stats.land) unit.wildShape = 2;
    if (unit.type === "dominic") unit.diamonds = 1;
    if (unit.type === "green") unit.sorceryPoints = 4;
    if (stats.abjurer) {
      d.castSpell("mage-armor",{caster:unit,target:unit,slot:1,preCast:true});
    }
    if (stats.champion) unit.initiative = Math.max(unit.initiative,d.roll(20)+stats.initiative);
  }

  function heal(d,unit,stats) {
    if (!stats.life && !stats.land) return false;
    const allies = d.units.filter(ally=>ally.faction === "raiders" && (ally.hp>0 || d.downed(ally)));
    const nearby = allies.filter(ally=>inReach(d,unit,ally,60) && ally.hp<ally.maxHp);
    const down = nearby.filter(ally=>d.downed(ally));
    if (unit.type === "dominic") {
      if (down.length >= 2 && cast(d,unit,"mass-healing-word",{targets:down,point:down[0]})) {
        d.bossCue(unit.type,"special");
        return true;
      }
    }
    const dying = down[0];
    if (dying && cast(d,unit,"healing-word",{target:dying})) {
      d.bossCue(unit.type,"healing");
      return true;
    }
    const critical = nearby.filter(ally=>ally.hp*2 < ally.maxHp && inReach(d,unit,ally,30))
      .sort((a,b)=>(a.hp/a.maxHp)-(b.hp/b.maxHp));
    if (stats.life && unit.channelDivinity>0 && available(d,unit) &&
        (critical.length>1 || critical[0] && critical[0].hp === 0)) {
      let budget = 5*unit.level;
      for (const ally of critical) {
        const recovered = d.restoreHealth(ally,Math.min(budget,Math.ceil(ally.maxHp/2)-ally.hp));
        budget -= recovered;
      }
      unit.channelDivinity--;
      unit.ready = d.clock+DATA.round;
      d.combatText(unit,"维持生命");
      d.bossCue(unit.type,"healing");
      return true;
    }
    const ally = nearby.reduce(injured,null);
    if (ally && ally.hp*3 <= ally.maxHp*2 && cast(d,unit,"healing-word",{target:ally})) {
      d.bossCue(unit.type,"healing");
      return true;
    }
    return false;
  }

  function bestAim(d,unit,profile,threats) {
    const enemies = threats.map(({enemy}) => enemy);
    const area = profile.area ?? (profile.zone && profile.radius && !profile.follows ?
      {shape:profile.shape ?? "radius",size:profile.shape === "cube" ? profile.radius*2 : profile.radius} :
      profile.effect === "thorns" ? {shape:"radius",size:20} : null);
    if (!area) return {point:threats[0].enemy,target:threats[0].enemy,count:1};
    const tiles = d.raid?.search?.tiles ?? d.tiles;
    const candidates = threats.flatMap(({enemy}) => [enemy, ...d.adjacent(d.cellAt(enemy.x,enemy.y))
      .filter(cell => WORLD.walkable(tiles[cell])).map(cell => d.point(cell))]);
    let best = null;
    for (const point of candidates) {
      const affected = SPELL_RUNTIME.areaTargets(d,unit,point,profile);
      if (affected.some(ally => ally.faction === unit.faction)) continue;
      const count = affected.filter(enemy => enemy.faction !== unit.faction).length;
      if (!count) continue;
      if (!best || count > best.count) best = {point,target:enemies[0],count};
    }
    return best;
  }

  function act(d,unit,stats,threats) {
    if (!d.canFight(unit)) return false;
    if (unit.secondWind > 0 && unit.hp*2 <= unit.maxHp && !(unit.bonusUntil > d.clock)) {
      d.restoreHealth(unit,d.roll(10)+unit.level);
      unit.secondWind--;
      unit.bonusUntil = d.clock+DATA.round;
      d.combatText(unit,"回气");
    }
    if (unit.wolfUntil > d.clock) {
      const needsHealing = d.livingRaiders().some(ally=>ally.hp*2<ally.maxHp) ||
        d.units.some(ally=>d.downed(ally) && inReach(d,unit,ally,60));
      if (needsHealing && !(unit.bonusUntil > d.clock)) {
        delete unit.wolfUntil;
        unit.bonusUntil = d.clock+DATA.round;
      }
      if (unit.wolfUntil > d.clock) return false;
    }
    if (heal(d,unit,stats)) return true;
    if (!threats.length) return false;
    const prepared = stats.prepared ?? [];
    if (prepared.includes("armor-of-agathys") && !(unit.tempHp > 0) &&
        !(unit.bonusUntil > d.clock) && !(unit.slotUntil > d.clock) &&
        threats.some(({distance}) => distance <= 6) && cast(d,unit,"armor-of-agathys")) return true;
    if (prepared.includes("misty-step") && (stats.offense?.length || stats.spell) &&
        !(unit.bonusUntil > d.clock) && !(unit.slotUntil > d.clock) &&
        threats.some(({distance}) => distance <= 1.25)) {
      const escape = d.combatPosition(unit,stats,threats[0].enemy,threats,"back");
      if (Number.isInteger(escape) && cast(d,unit,"misty-step",{point:d.point(escape)})) return true;
    }
    if (prepared.includes("shield-of-faith") && !unit.concentration && !stats.glory && !stats.life &&
        !(unit.bonusUntil > d.clock) && !(unit.slotUntil > d.clock) &&
        cast(d,unit,"shield-of-faith",{target:unit})) return true;
    if (!available(d,unit)) return false;
    const target = threats[0].enemy;
    const allies = d.livingRaiders().filter(ally=>inReach(d,unit,ally,30));
    if (stats.battleMaster && unit.superiority>0) {
      const protectedAlly = allies.find(ally=>ally!==unit && ally.hp*2<=ally.maxHp &&
        !(ally.protectedUntil>d.clock) && d.combatDistance(unit,ally)<=1.00001 && d.canFight(ally) &&
        !d.prone(ally) && !SPELL_RUNTIME.restraint(d,ally) && !(ally.restrainedUntil>d.clock));
      if (protectedAlly) {
        unit.superiority--;
        const {x,y} = unit;
        Object.assign(unit,{x:protectedAlly.x,y:protectedAlly.y,step:null});
        Object.assign(protectedAlly,{x,y,step:null,protectedArmor:d.roll(8),protectedUntil:d.clock+DATA.round});
        d.combatText(protectedAlly,"诱敌换位");
      }
    }
    if (stats.pact && !unit.spellSlots[1] && !unit.rodUsed) {
      unit.rodUsed = true;
      unit.spellSlots[1]++;
      unit.ready = d.clock+DATA.round;
      d.combatText(unit,"契约守护权杖");
      return true;
    }
    if (stats.glory && !unit.concentration && allies.length >= 2 &&
        cast(d,unit,"bless",{targets:allies.slice(0,3),point:unit})) return true;
    if (stats.glory && !unit.concentration && threats.length >= 2 && cast(d,unit,"heroism",{target:unit})) return true;
    if (stats.land && unit.wildShape === 1 && threats[0].distance <= 1.06 &&
        allies.every(ally=>ally.hp*2>ally.maxHp) && !(unit.bonusUntil > d.clock)) {
      unit.wildShape--;
      unit.wolfUntil = d.clock+7200;
      unit.bonusUntil = d.clock+DATA.round;
      unit.tempHp = Math.max(unit.tempHp ?? 0,unit.level);
      d.combatText(unit,"荒野形态 · 狼");
      return true;
    }
    if (stats.land && unit.wildShape && threats.filter(threat=>inReach(d,target,threat.enemy,10)).length >= 2 &&
        inReach(d,unit,target,60)) {
      for (const {enemy} of threats.filter(threat=>inReach(d,target,threat.enemy,10))) {
        const amount = d.dice([2,6,0]);
        d.hurt(enemy,d.savingThrow(enemy,"con",stats.spellSaveDC) ? Math.floor(amount/2) : amount,{source:unit,damageType:"暗蚀"});
      }
      const recipient = allies.filter(ally=>inReach(d,target,ally,10)).reduce(injured,null);
      if (recipient) d.restoreHealth(recipient,d.dice([2,6,0]));
      unit.wildShape--;
      unit.ready = d.clock+DATA.round;
      d.combatText(unit,"大地之援");
      return true;
    }
    for (const id of stats.offense ?? (stats.life ? ["guiding-bolt"] : [])) {
      if ((id === "web" || id === "spike-growth" || id === "spirit-guardians" ||
          SPELLS.get(id)?.concentration) && unit.concentration) continue;
      if (id === "spirit-guardians" && threats[0].distance > 3) continue;
      if (id === "animal-friendship" && !DATA.monsters[target.type]?.role?.includes("野兽")) continue;
      const profile = SPELL_EFFECTS[id];
      if (!profile) continue;
      if (id === "spirit-guardians") {
        const affected = SPELL_RUNTIME.areaTargets(d,unit,unit,profile);
        if (affected.some(ally=>ally.faction === unit.faction)) continue;
        if (cast(d,unit,id,{point:unit,target})) {
          d.bossCue(unit.type,"special");
          return true;
        }
        continue;
      }
      const aim = bestAim(d,unit,profile,threats);
      if (!aim || (id === "fireball" && aim.count < 2 && threats.length >= 2)) continue;
      if (cast(d,unit,id,{point:aim.point,target:aim.target})) return true;
    }
    return false;
  }

  function shield(d,unit,source,total,defense,critical) {
    if (!d.unitStats(unit.faction,unit.type,unit.level).prepared?.includes("shield") ||
        critical || total < defense || total >= defense+5) return defense;
    return cast(d,unit,"shield",{event:{kind:"wouldHit",at:d.clock,caster:unit}}) ? defense+5 : defense;
  }

  function counter(d,source,id) {
    if (source.faction !== "monsters" || SPELLS.get(id)?.level < 1) return false;
    const wizard = d.livingRaiders().find(unit=>unit.type === "audrey" && d.lowestSpellSlot(unit,3) > 0 &&
      !(unit.reactionAt > d.clock) && inReach(d,unit,source,60));
    if (!wizard) return false;
    const spell = {caster:source,spell:id};
    return cast(d,wizard,"counterspell",{target:source,event:{kind:"casting",at:d.clock,caster:wizard,cast:spell}}) &&
      spell.cancelled;
  }

  return {setup,act,shield,counter,cast,form};
})();
