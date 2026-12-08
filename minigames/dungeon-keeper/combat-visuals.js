"use strict";

const COMBAT_VISUALS = (() => {
  const elements = {
    火焰:["fire","#ff9254"], 寒冷:["ice","#97e0ff"], 闪电:["lightning","#b3acff"],
    强酸:["acid","#c3ec76"], 毒素:["poison","#83cb96"], 光耀:["radiant","#ffda8b"],
    力场:["force","#aebcfb"], 心灵:["mind","#eaa2e1"], 暗蚀:["necrotic","#ad91d6"],
    雷鸣:["thunder","#8ecce2"], 钝击:["stone","#c7ad91"], 穿刺:["steel","#f0d0a0"], 挥砍:["steel","#f0d0a0"]
  };
  const families = {
    heal:["heal","#a4edb0"], guard:["guard","#a2daf5"], bind:["bind","#dec7eb"],
    travel:["travel","#b7d8ff"], cleanse:["cleanse","#d3f0e9"], trick:["trick","#c4afe7"]
  };
  const zoneStyles = {
    fog:["fog","#bbc9bc"], darkness:["dark","#8770ad"], silence:["silence","#9f98e6"],
    daggers:["blades","#edd0c5"], moonbeam:["light","#b5e5ff"], spiritGuardians:["spirits","#f5d494"],
    swarm:["swarm","#caac63"], ice:["ice","#9ae1f6"], web:["web","#dfd8c3"],
    entangle:["vines","#a1d081"], thorns:["thorns","#b0cb7e"], grease:["grease","#d8b278"]
  };
  const protective = new Set(["bladeWard","resistance","agathys","heroism","mageArmor","faith","shield","aid",
    "barkskin","blur","energyProtection","haste","invisible","longstrider","seeInvisible","poisonProtection","stoneskin","beacon"]);
  const conditions = new Set(["blind","deaf","sleeping","paralyzed","stunned","frightened","zoneRestraint","poison",
    "slow10","noHeal","bane","mindSliver","synaptic","lethargic","mocked"]);
  const spellColors = {
    "faerie-fire":"#ddb0f7", "sleep":"#c3acff", "fear":"#e6a7a9", "web":"#e4d8bd",
    "shield":"#a7ecff", "armor-of-agathys":"#a9e6ff", "bless":"#f2d98c",
    "banishment":"#ad92dd", "hunters-mark":"#ffc98a", "fire-shield":"#ffab70"
  };

  const element = type => elements[type] ?? families.trick;
  const clamp = value => Math.max(0,Math.min(1,value));

  function spell(id,profile,type) {
    let style = element(type ?? profile?.type);
    switch (profile?.effect) {
      case "heal":
      case "stabilize": style = families.heal; break;
      case "temporary": style = families.guard; break;
      case "status": style = protective.has(profile.status) || profile.status === "bless" ? families.guard : families.bind; break;
      case "teleport": style = families.travel; break;
      case "cleanse":
      case "counter":
      case "dispel": style = families.cleanse; break;
      case "zone": style = zoneStyles[profile.zone] ?? style; break;
      case "thorns": style = zoneStyles.thorns; break;
      case "grease": style = zoneStyles.grease; break;
    }
    const color = id === "fire-shield" && type === "寒冷" ? elements.寒冷[1] : spellColors[id] ?? style[1];
    return {motif:style[0],color};
  }

  function projectile(weapon,damageType,magic = false) {
    if (magic || weapon === "bolt" || weapon === "orb") {
      const [motif,color] = element(damageType ?? "力场");
      return {shape:motif,color};
    }
    const shapes = {bow:"arrow",arrow:"arrow",dagger:"dagger",dart:"dagger",quarrel:"quarrel",spear:"spear",
      shell:"shell",whip:"whip",spray:"spray"};
    const colors = {shell:"#ddad7d",whip:"#9fd677",spray:elements.毒素[1]};
    return {shape:shapes[weapon] ?? "thrown",color:colors[weapon] ?? "#f1d2a3"};
  }

  function stroke(ctx,x1,y1,x2,y2) {
    ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
  }

  function ring(ctx,x,y,radius,start=0,end=Math.PI*2) {
    if (radius <= 0) return;
    ctx.beginPath();ctx.arc(x,y,radius,start,end);ctx.stroke();
  }

  function disk(ctx,x,y,radius) {
    if (radius <= 0) return;
    ctx.beginPath();ctx.arc(x,y,radius,0,Math.PI*2);ctx.fill();
  }

  function paintProjectile(ctx,shape,color,age,length=1) {
    if (shape === "whip" || shape === "spray") {
      ctx.lineWidth = .045;
      const reach = Math.min(length,shape === "whip" ? 1.45 : .65);
      if (shape === "whip") {
        ctx.strokeStyle = color;
        ctx.beginPath();ctx.moveTo(-reach,0);
        ctx.bezierCurveTo(-reach*.75,-.27,-reach*.42,.27,.16,0);ctx.stroke();
        stroke(ctx,-.16,-.015,-.24,-.12);
        stroke(ctx,.02,.045,-.035,.13);
      } else {
        ctx.fillStyle = color+"72";
        for(let i=0;i<9;i++) disk(ctx,-reach*(i%5)/5,Math.sin(i*2.4+age*12)*.19,.055+i%3*.028);
        ctx.fillStyle = color;
        disk(ctx,.04,0,.075);
      }
      return;
    }
    const physical = ["arrow","quarrel","dagger","spear","thrown"].includes(shape);
    const tail = Math.min(length,physical ? .48 : shape === "missile" ? .92 : .76);
    if (tail > .02) {
      const gradient = ctx.createLinearGradient(-tail,0,.08,0);
      gradient.addColorStop(0,color+"00");
      gradient.addColorStop(.8,color+"a0");
      gradient.addColorStop(1,color);
      ctx.fillStyle = gradient;
      ctx.fillRect(-tail,-.045,tail+.08,.09);
    }
    ctx.fillStyle = "#fff1d7";
    ctx.strokeStyle = color;
    ctx.lineWidth = .045;
    if (shape === "dagger" || shape === "quarrel") {
      ctx.beginPath();
      if (shape === "dagger") {
        stroke(ctx,-.31,0,-.10,0);
        stroke(ctx,-.095,-.13,-.095,.13);
        ctx.beginPath();ctx.moveTo(-.09,-.072);ctx.lineTo(.10,-.061);ctx.lineTo(.24,0);
        ctx.lineTo(.10,.061);ctx.lineTo(-.09,.072);
      } else {
        stroke(ctx,-.36,0,.09,0);
        ctx.beginPath();ctx.moveTo(-.01,-.13);ctx.lineTo(.21,0);ctx.lineTo(-.01,.13);
      }
      ctx.closePath();ctx.fill();ctx.stroke();
      if (shape === "quarrel") stroke(ctx,-.34,-.09,-.24,.03);
      return;
    }
    if (physical || shape === "missile" || shape === "ice" || shape === "radiant") {
      const shaft = shape === "spear" ? .53 : .28;
      if (physical) stroke(ctx,-shaft,0,.10,0);
      ctx.beginPath();
      ctx.moveTo(.23,0);
      ctx.lineTo(.01,-.105);
      ctx.lineTo(shape === "missile" ? -.28 : -.11,0);
      ctx.lineTo(.01,.105);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      if (shape === "arrow" || shape === "spear") {
        stroke(ctx,-shaft,-.09,-shaft+.11,0);
        stroke(ctx,-shaft,.09,-shaft+.11,0);
      }
      return;
    }
    if (shape === "lightning") {
      ctx.beginPath();
      ctx.moveTo(-.32,.085);
      ctx.lineTo(-.04,-.12);
      ctx.lineTo(.04,.10);
      ctx.lineTo(.27,-.055);
      ctx.stroke();
      disk(ctx,.2,0,.06);
      return;
    }
    if (shape === "thunder") {
      for (const x of [-.25,-.07,.12]) ring(ctx,x,0,.19,-1.15,1.15);
      return;
    }
    ctx.fillStyle = color;
    const radius = shape === "shell" ? .16 : shape === "fire" ? .14 : .115;
    disk(ctx,0,0,radius);
    ctx.fillStyle = "#fff4df";
    disk(ctx,.044,-.034,radius*.48);
    if (shape !== "shell") {
      ctx.strokeStyle = color+"a0";
      const phase = age*12;
      ring(ctx,0,0,radius+.052,phase,phase+2);
      if (shape === "force" || shape === "mind") ring(ctx,0,0,radius+.095,phase+2,phase+4);
      if (["fire","acid","poison","necrotic"].includes(shape)) {
        ctx.fillStyle=color+"a0";
        for (let i=1;i<=4;i++) disk(ctx,-i*.095,Math.sin(phase+i*2.4)*.13,.026+i%2*.014);
      }
    }
  }

  function paintPulse(ctx,effect,age) {
    const {motif,color,phase} = effect;
    const halo = phase === "cast";
    const radius = (effect.radius ?? .52)*(.52+age*.88);
    ctx.translate(effect.x,effect.y);
    ctx.globalAlpha = (1-age)*(halo ? .68 : .95);
    ctx.strokeStyle = color;
    ctx.fillStyle = color+"52";
    ctx.lineWidth = halo ? .037 : .058;
    disk(ctx,0,0,radius*.62);
    if (motif === "heal") {
      for (const x of [-.28,.02,.29]) {
        const y = -.12-age*.43+Math.abs(x)*.45;
        stroke(ctx,x-.065,y,x+.065,y);
        stroke(ctx,x,y-.065,x,y+.065);
      }
      ring(ctx,0,0,radius);
    } else if (motif === "guard" || motif === "cleanse") {
      for(let i=0;i<3;i++) {
        const angle = Math.PI*2*i/3+age*.8;
        ring(ctx,0,0,radius,angle,angle+.85);
      }
      ring(ctx,0,0,radius*.69);
    } else if (motif === "bind" || motif === "mind" || motif === "trick") {
      ctx.rotate(age-.3);
      ctx.strokeRect(-radius*.60,-radius*.60,radius*1.2,radius*1.2);
      ctx.rotate(Math.PI/4);
      ctx.strokeRect(-radius*.55,-radius*.55,radius*1.10,radius*1.10);
    } else if (motif === "travel") {
      for(let i=0;i<3;i++) ring(ctx,0,0,radius-i*.1,age+i,age+i+4.7);
    } else {
      ring(ctx,0,0,radius*.73);
      for(let i=0;i<7;i++) {
        const angle = i*Math.PI*2/7+radius;
        const dx = Math.cos(angle)*radius, dy = Math.sin(angle)*radius;
        stroke(ctx,dx*.57,dy*.57,dx,dy);
      }
    }
  }

  function areaPath(ctx,shape,size) {
    ctx.beginPath();
    if (shape === "radius") ctx.arc(0,0,size,0,Math.PI*2);
    else if (shape === "cube") ctx.rect(-size/2,-size/2,size,size);
    else if (shape === "cone") {
      ctx.moveTo(0,0);ctx.lineTo(size,-size/2);ctx.lineTo(size,size/2);ctx.closePath();
    } else ctx.rect(0,shape === "line" ? -.5 : -size/2,size,shape === "line" ? 1 : size);
  }

  function paintArea(ctx,effect,age) {
    const {shape,size,angle,motif,color}=effect;
    ctx.translate(effect.x,effect.y);
    ctx.rotate(angle);
    areaPath(ctx,shape,size);
    ctx.strokeStyle=color;
    ctx.lineWidth=.058;
    ctx.globalAlpha=(1-age)*.75;
    ctx.stroke();
    ctx.clip();
    const linear = !["radius","cube"].includes(shape);
    const gradient = linear ? ctx.createLinearGradient(0,0,size,0) :
      ctx.createRadialGradient(0,0,0,0,0,size);
    gradient.addColorStop(0,color+"b0");
    gradient.addColorStop(.68,color+"65");
    gradient.addColorStop(1,color+"10");
    ctx.fillStyle=gradient;
    ctx.fillRect(-size,-size,size*2,size*2);
    if (motif === "lightning" && shape === "line") {
      ctx.strokeStyle="#ecedff";
      ctx.lineWidth=.085;
      ctx.beginPath();
      ctx.moveTo(0,0);
      for(let x=.32;x<size;x+=.32) ctx.lineTo(x,Math.sin(x*19+age*14)*.20);
      ctx.lineTo(size,0);
      ctx.stroke();
      return;
    }
    ctx.strokeStyle=color;
    ctx.lineWidth=.045;
    if (linear) {
      for(let i=0;i<10;i++) {
        const x=size*clamp((i*.17+age*.41)%1);
        const y=(shape === "line" ? .46 : x*.46)*Math.sin(i*2.4+age*2);
        stroke(ctx,x-.2,y*.8,x+.12,y);
      }
    } else {
      ring(ctx,0,0,size*(.16+age*.78));
      for(let i=0;i<12;i++) {
        const a=i*Math.PI/6;
        const length=size*(.18+age*.62);
        stroke(ctx,Math.cos(a)*length*.76,Math.sin(a)*length*.76,Math.cos(a)*length,Math.sin(a)*length);
      }
    }
  }

  function paintZone(ctx,zone,radius,time) {
    const style=zoneStyles[zone.kind];
    if (!style || radius <= 0) return;
    const [motif,color]=style;
    ctx.translate(zone.x,zone.y);
    areaPath(ctx,zone.shape === "cube" ? "cube" : "radius",zone.shape === "cube" ? 2*radius : radius);
    ctx.fillStyle=motif === "dark" ? "#17122291" : color+"30";
    ctx.strokeStyle=color+"8e";
    ctx.lineWidth=.053;
    ctx.fill();
    ctx.setLineDash(["fog","dark","grease"].includes(motif) ? [] : [.18,.13]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.clip();
    ctx.strokeStyle=color+"80";
    if (motif === "web") {
      for(let i=0;i<8;i++) {
        const a=i*Math.PI/4;
        stroke(ctx,0,0,Math.cos(a)*radius*1.42,Math.sin(a)*radius*1.42);
      }
      for(const scale of [.28,.54,.78,1.04]) ring(ctx,0,0,scale*radius);
    } else {
      for(let i=0;i<12;i++) {
        const a=i*2.4+time*(["blades","spirits","swarm","fog"].includes(motif) ? .5 : 0);
        const distance=radius*(.18+ i%5*.16);
        const x=Math.cos(a)*distance,y=Math.sin(a)*distance;
        if (motif === "fog" || motif === "dark" || motif === "grease") {
          ctx.fillStyle=color+"22";disk(ctx,x,y,radius*.32);
        } else if (motif === "silence" || motif === "light") {
          ring(ctx,0,0,radius*(.16+i*.072),a,a+1.65);
        } else if (motif === "swarm") {
          ctx.fillStyle=color+"8e";disk(ctx,x,y,.034);disk(ctx,x+.085,y-.038,.025);
        } else if (motif === "spirits") {
          ring(ctx,x,y,.10,a,a+3.35);
          ctx.fillStyle=color+"9a";disk(ctx,x-.04,y-.055,.039);
        } else if (motif === "vines" || motif === "thorns") {
          ctx.beginPath();ctx.moveTo(x-.14,y+.13);
          ctx.quadraticCurveTo(x-.13,y-.13,x+.12,y-.15);ctx.stroke();
          if (motif === "thorns") stroke(ctx,x-.09,y-.035,x+.02,y+.045);
        } else {
          const size=motif === "blades" ? .21 : .12;
          stroke(ctx,x-size,y+size,x+size,y-size);
        }
      }
    }
  }

  function activeMarks(unit,dungeon) {
    let barrier = false, affected = false, invisible = false;
    for (const entry of unit.spellEffects ?? []) {
      if (entry.until <= dungeon.clock || !SPELL_RUNTIME.has(dungeon,unit,entry.status)) continue;
      barrier ||= protective.has(entry.status) || entry.status === "bless";
      affected ||= conditions.has(entry.status) && (entry.status !== "zoneRestraint" || SPELL_RUNTIME.restraint(dungeon,unit));
      invisible ||= entry.status === "invisible";
      if (barrier && affected && invisible) break;
    }
    return {barrier:barrier || unit.faithUntil>dungeon.clock,affected:affected || unit.paralyzedUntil>dungeon.clock ||
      unit.blindUntil>dungeon.clock || unit.poisonUntil>dungeon.clock,invisible};
  }

  return {element,spell,projectile,paintProjectile,paintPulse,paintArea,paintZone,activeMarks};
})();
