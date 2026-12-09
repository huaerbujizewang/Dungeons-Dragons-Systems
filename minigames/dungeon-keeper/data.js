"use strict";

const DATA = (() => {
  const difficulties = {
    easy: {name:"简单",price:100,bonus:0,hp:100,damage:100,bossStep:5},
    normal: {name:"普通",price:115,bonus:1,hp:110,damage:110,bossStep:10},
    hard: {name:"困难",price:130,bonus:2,hp:130,damage:130,bossStep:20},
    extreme: {name:"极难",price:150,bonus:3,hp:150,damage:150,bossStep:40}
  };
  const buildings = {
    water: {name:"浅水区域", icon:"≈", color:"#8bbbc5", cost:8, description:"铺设在已挖开的地板上。不会游泳的单位在此减速，会游泳的单位使用其游泳速度。"},
    plan: { name: "规划房间", icon: "□", color: "#a6c8b0", cost: 0, description: "在两个对角格间免费划区。用墙围合并设置通向外部的门，才会成为可传令的房间。" },
    relay: { name: "发报器", icon: "⌁", color: "#a8cfff", cost: 28, description: "守军在三格内看得见发报器才能递送警报。两座启用的发报器可以跨房转发。" },
    relief: { name: "应急箭雨", icon: "→", color: "#d9bd7a", cost: 0, description: "资金不足且没有可用守军或机关时，可免费布置一座箭雨机关。拆除不返还金币。" },
    room: { name: "开挖房间", icon: "▣", color: "#a1a8a5", cost: 8, description: "选两个对角格，挖开其中的岩层。每个新地板格花费 8 金币。" },
    floor: { name: "铺地板", icon: "▧", color: "#a1a8a5", cost: 8, description: "将岩层或墙改成可通行的地板。相连的地板形成房间或走廊。" },
    wall: { name: "砌墙", icon: "▦", color: "#a1a8a5", cost: 5, description: "阻挡通行和远程视线。入口与宝库之间必须保留通路。" },
    ...MECHANISMS.doors,
    ...MECHANISMS.devices,
    vault: { name: "新建宝库", icon: "◆", color: "#ffa969", cost: 15, description: "在可通行的地板上建一座空宝库。每座宝库独立存放宝物，可免费搬迁至已开放的楼层。" },
    hoard: { name: "添置宝物", icon: "✦", color: "#f4be77", cost: 30, value: 30, description: "点选宝库，每次增加 30 点宝藏价值。达到最高来敌档位后，额外宝藏只增加库存。" },
    sell: { name: "出售布置", icon: "×", color: "#c6a295", cost: 0, description: "出售付费布置通常返还一半造价。免费赠礼只收回库存，不返金币。" },
    stair: { name: "楼梯", icon: "⇅", color: "#ffe1a9", cost: 0, description: "连接上下楼层的通道，建造阶段可免费在本层内调整位置。" }
  };

  const monsters = {
    ...BESTIARY.monsters,
    goblin: {
      name: "地精喽啰", role: "小型妖精（类地精）", color: "#a1d47b", hp: 7, hpDice: "2d6",
      ac: 12, abilities: [8, 15, 10, 10, 8, 8], proficiency: 2, cr: "1/8", xp: 25,
      toHit: 4, dice: [1, 4, 2], range: 5, throwRange: 20, throwLong: 60, daggers: 3,
      speed: 30, sight: 12, cost: 20, weapon: "dagger", attack: "匕首", damageType: "穿刺",
      stealth: 6, senses: "黑暗视觉 60 尺；被动察觉 9", languages: "通用语、地精语",
      bonus: "迅捷逃逸 · 撤离或躲藏", description: "优先用匕首近战。有射线且有备用匕首时可以投掷，重伤时会用迅捷逃逸寻找掩护。"
    },
    goblinWarrior: {
      name: "地精武者", role: "小型妖精（类地精）", color: "#a6d76a", hp: 10, hpDice: "3d6",
      ac: 15, abilities: [8, 15, 10, 10, 8, 8], proficiency: 2, cr: "1/4", xp: 50,
      toHit: 4, dice: [1, 6, 2], range: 5, altAttack: { range: 80, longRange: 320, weapon: "bow" },
      speed: 30, sight: 12, cost: 38, unlock: 75, weapon: "sword", attack: "弯刀 / 短弓", shield: true,
      damageType: "挥砍 / 穿刺", advantageDice: [1, 4, 0], stealth: 6,
      gear: "皮甲、弯刀、盾牌、短弓", senses: "黑暗视觉 60 尺；被动察觉 9", languages: "通用语、地精语",
      bonus: "迅捷逃逸 · 撤离或躲藏", description: "近处换弯刀，远处用短弓。攻击具有优势时追加 1d4 同类型伤害。"
    },
    goblinBoss: {
      name: "地精老大", role: "小型妖精（类地精）", color: "#e1b16b", hp: 21, hpDice: "6d6",
      ac: 17, abilities: [10, 15, 10, 10, 8, 10], proficiency: 2, cr: "1", xp: 200,
      toHit: 4, dice: [1, 6, 2], range: 5, altAttack: { range: 80, longRange: 320, weapon: "bow" },
      speed: 30, sight: 12, cost: 85, unlock: 200, weapon: "sword", attack: "弯刀 / 短弓",
      shield: true, attacks: 2, redirect: true, damageType: "挥砍 / 穿刺", advantageDice: [1, 4, 0], stealth: 6,
      gear: "链甲衫、弯刀、盾牌、短弓", senses: "黑暗视觉 60 尺；被动察觉 9", languages: "通用语、地精语",
      bonus: "迅捷逃逸 · 撤离或躲藏", reaction: "挡刀",
      description: "每轮以弯刀或短弓攻击两次。被攻击时可和 5 尺内的盟友换位，由盟友承受这次攻击。"
    },
    goblinHexer: {
      name: "地精咒术师", role: "小型妖精（类地精）", color: "#b893e9", hp: 45, hpDice: "10d6+10",
      ac: 13, abilities: [8, 16, 12, 16, 10, 10], proficiency: 2, cr: "3", xp: 700,
      toHit: 5, dice: [2, 8, 3], range: 5, altAttack: { range: 60, weapon: "bolt" },
      speed: 30, sight: 12, cost: 175, unlock: 365, deployLimit: 2, weapon: "hexStick", attack: "咒术棍",
      damageType: "心灵", attacks: 2, spellDC: 13, reaction: "倒霉", sleight: 5, stealth: 7,
      senses: "黑暗视觉 60 尺；被动察觉 10", languages: "通用语、地精语",
      description: "每轮可攻击两次，或用一次法术替换其中一击。被可见敌人击中时，可用倒霉使对方作感知豁免。"
    }
  };

  const raiders = {
    miner: { name: "失业矿工", role: "杂牌 · 破门", color: "#d4ad7d", npc: true, fixedHp: 6,
      abilities: [12, 10, 10, 9, 10, 9], primary: "str", ac: 10, dice: [1, 8, 0], range: 5, speed: 30,
      sight: 5, bounty: 18, weapon: "pick", door: 0.76, breaksDoor: true, panicOnLoss: true, gear: "铁镐", damageType: "穿刺",
      attack: "铁镐（War Pick）", description: "携铁镐撞开门，本轮后续人员通行不再减速。队伍减员便撤。" },
    burglar: { name: "盗墓混混", role: "杂牌 · 摸金", color: "#cfa783", npc: true, fixedHp: 7,
      abilities: [9, 14, 10, 10, 10, 10], primary: "dex", ac: 12, dice: [1, 4, 0], range: 5, speed: 30,
      sight: 6, bounty: 20, weapon: "dagger", door: 0.48, snatch: true, lootSeconds: 0.85, gear: "匕首、撬锁工具",
      damageType: "穿刺", attack: "匕首（Dagger）", description: "优先沿已知路线找宝库，能绕过守军就绕。撬门较快，摸到第一笔宝物便试图先撤。" },
    hunter: { name: "逃税猎户", role: "杂牌 · 射手", color: "#b4c884", npc: true, fixedHp: 7,
      abilities: [10, 14, 10, 9, 13, 8], primary: "dex", ac: 12, dice: [1, 6, 0], range: 80, longRange: 320,
      speed: 30, sight: 7, bounty: 19, weapon: "bow", detect: 25, gear: "短弓、箭袋", damageType: "穿刺",
      attack: "短弓（Shortbow）", description: "25% 概率发现看得到的地面机关。发现后，会优先走绕开的路线。" },
    thug: { name: "地痞打手", role: "杂牌 · 近战", color: "#ce977c", npc: true, fixedHp: 9,
      abilities: [13, 11, 12, 8, 9, 10], primary: "str", ac: 11, dice: [1, 6, 0], range: 5, speed: 30,
      sight: 5, bounty: 20, weapon: "mace", gear: "硬头锤、皮甲", damageType: "钝击",
      attack: "硬头锤（Mace）", description: "只要队里还拿着宝物，即使重伤也更愿意留下来保住到手的东西。" },
    apprentice: { name: "学徒", role: "杂牌 · 远程", color: "#a7b8ee", npc: true, fixedHp: 6,
      abilities: [8, 12, 10, 13, 10, 10], primary: "int", ac: 11, dice: [1, 10, 0], range: 120, speed: 30,
      sight: 6, bounty: 22, weapon: "bolt", spell: true, spellId:"fire-bolt", gear: "旧法杖", damageType: "火焰",
      attack: "火焰箭（Fire Bolt）", description: "只能稳定施展一类攻击戏法，在队友身后放火焰箭。" },
    caravanGuard: { name: "跑商护卫", role: "护卫 · 前排", color: "#aabfac", fixedHp: 11,
      abilities: [14, 12, 12, 9, 11, 9], primary: "str", ac: 16, dice: [1, 6, 0], range: 5, speed: 30, sight: 5,
      bounty: 23, weapon: "spear", shield: true, gear: "链甲衫、盾牌、矛", damageType: "穿刺",
      attack: "矛（Spear）", description: "带盾推进，为身后的牧师挡住追击。" },
    noviceCleric: { name: "见习牧师", role: "牧师 · 支援", color: "#e1cb95", fixedHp: 8,
      abilities: [12, 10, 10, 10, 14, 10], primary: "str", saves: ["wis", "cha"], ac: 13, dice: [1, 6, 0],
      range: 5, speed: 30, sight: 6, bounty: 24, weapon: "mace", healAbility: "wis", limitedHealing: true,
      gear: "链甲衫、圣徽、硬头锤", damageType: "钝击", attack: "硬头锤（Mace）",
      description: "只有一个一环法术位，留给受伤伙伴的治愈真言（Healing Word）。" },
    ranger: { name: "游侠", role: "控场 · 侦察", color: "#85c691", die: 10,
      abilities: [10, 16, 14, 8, 14, 10], primary: "dex", saves: ["str", "dex"], ac: 15, acDex: true, dice: [1, 8, 0],
      range: 150, longRange: 600, speed: 30, sight: 8, bounty: 28, weapon: "bow", styleHit: 2, detect: 80,
      mark: true, gear: "镶钉皮甲、长弓、箭袋、德鲁伊法器", damageType: "穿刺", attack: "长弓（Longbow）",
      description: "80% 概率发现看得到的陷阱并绕路。猎人印记（Hunter’s Mark）使命中标记目标时额外造成 1d6 力场伤害。" },
    rogue: { name: "游荡者", role: "拆解 · 夺宝", color: "#b5a0cf", die: 8,
      abilities: [8, 16, 14, 13, 12, 10], primary: "dex", saves: ["dex", "int"], ac: 14, acDex: true, dice: [1, 6, 0],
      range: 5, speed: 30, sight: 7, bounty: 29, weapon: "sword", door: 0.82, disarm: 45, lootSeconds: 0.45,
      sneak: true, mastery: "vex", gear: "皮甲、短剑、盗贼工具", damageType: "穿刺", attack: "短剑（Shortsword）",
      description: "撬门最快，取宝用时 0.45 秒。踩到机关时有 45% 概率抢在触发前拆除。满足条件时造成偷袭（Sneak Attack）伤害。" },
    barbarian: { name: "野蛮人", role: "突击 · 破门", color: "#e48c70", die: 12,
      abilities: [16, 12, 16, 8, 11, 9], primary: "str", saves: ["str", "con"], ac: 14, dice: [1, 12, 0],
      range: 5, speed: 30, sight: 5, bounty: 32, weapon: "axe", door: 0.63, breaksDoor: true, rage: true,
      gear: "巨斧、探索套组，无甲防御", damageType: "挥砍", attack: "巨斧（Greataxe）",
      description: "以巨斧破门。狂暴（Rage）期间，力量武器伤害增加并抵抗钝击、穿刺与挥砍伤害。" },
    bard: { name: "吟游诗人", role: "远程 · 鼓舞", color: "#db9dc4", die: 8,
      abilities: [8, 14, 12, 10, 12, 16], primary: "dex", improve: "cha", saves: ["dex", "cha"],
      ac: 14, dice: [1, 8, 0], range: 80, longRange: 320, speed: 30, sight: 7, bounty: 30, weapon: "bow",
      inspire: true, healAbility: "cha", gear: "镶钉皮甲、轻弩、行军鼓", damageType: "穿刺", attack: "轻弩（Light Crossbow）",
      description: "吟游激励（Bardic Inspiration）能为同伴失手的攻击补 1d6。也能施展治愈真言（Healing Word）。" },
    druid: { name: "德鲁伊", role: "远程 · 支援", color: "#8dbb7f", die: 8,
      abilities: [8, 12, 14, 12, 16, 10], primary: "wis", saves: ["int", "wis"], ac: 14, dice: [1, 8, 0],
      range: 60, speed: 30, sight: 7, bounty: 33, weapon: "bolt", shield: true, spell: true, spellId:"produce-flame", healAbility: "wis",
      gear: "皮甲、盾牌、槲寄生法器", damageType: "火焰", attack: "燃火术（Produce Flame）",
      description: "向守军投掷初生的火焰，并用治愈真言（Healing Word）支援受伤的伙伴。" },
    warlock: { name: "魔契师", role: "远程 · 断联", color: "#a99aeb", die: 8,
      abilities: [8, 14, 14, 10, 10, 16], primary: "cha", saves: ["wis", "cha"], ac: 13, dice: [1, 10, 0],
      range: 120, speed: 30, sight: 8, bounty: 35, weapon: "bolt", spell: true, spellId:"eldritch-blast", sabotage: true,
      gear: "皮甲、奥术法器", damageType: "力场", attack: "魔能爆（Eldritch Blast）",
      description: "以魔能爆击打敌人。看见发报器时会尝试将它击停，本轮探险期间装置无法收发信号。" },
    paladin: { name: "圣武士", role: "前卫 · 治疗", color: "#e6d779", die: 10,
      abilities: [16, 10, 14, 8, 10, 14], primary: "str", saves: ["wis", "cha"], ac: 18, dice: [1, 8, 0],
      range: 5, speed: 30, sight: 6, bounty: 42, weapon: "sword", shield: true, mastery: "sap",
      layOnHands: true, smite: true, gear: "链甲、盾牌、长剑、圣徽", damageType: "挥砍", attack: "长剑（Longsword）",
      description: "贴身用圣疗（Lay on Hands）救人，以至圣斩（Divine Smite）强化命中的近战攻击。" },
    sorcerer: { name: "术士", role: "远程 · 爆发", color: "#eb9baa", die: 6,
      abilities: [8, 14, 14, 10, 10, 16], primary: "cha", saves: ["con", "cha"], ac: 12, dice: [1, 8, 0],
      range: 120, speed: 30, sight: 7, bounty: 36, weapon: "bolt", spell: true, spellId:"sorcerous-burst", burst: true, innate: true,
      gear: "水晶法器、匕首", damageType: "火焰", attack: "术法爆发（Sorcerous Burst）",
      description: "术法爆发掷出最大骰时追加伤害骰。先天术法（Innate Sorcery）激活后，法术攻击具有优势。" },
    monk: { name: "武僧", role: "近战 · 快攻", color: "#9fd5c1", die: 8,
      abilities: [10, 16, 14, 8, 14, 10], primary: "dex", saves: ["str", "dex"], ac: 15, acDex: true, dice: [1, 6, 0],
      range: 5, speed: 30, sight: 6, bounty: 33, weapon: "fist", martialArts: true,
      gear: "布衣、探索套组，无甲防御", damageType: "钝击", attack: "徒手打击（Unarmed Strike）",
      description: "以武艺附赠动作连击。二级起无甲移动增加 10 尺速度。" },
    fighter: { name: "战士", role: "战士 · 前卫", color: "#7be5ce", die: 10, abilities: [16, 12, 14, 10, 12, 8], primary: "str", saves: ["str", "con"], ac: 18, dice: [1, 8, 0], range: 5, speed: 30, sight: 5, bounty: 24, weapon: "sword", shield: true, styleDamage: 2, mastery: "sap", gear: "链甲、盾牌、长剑", damageType: "挥砍", attack: "长剑（Longsword）", description: "以链甲和盾牌提高 AC，单手挥舞长剑。决斗（Dueling）提高伤害，削弱（Sap）使目标下一次攻击具有劣势。" },
    archer: { name: "弓手", role: "战士 · 射手", color: "#98df9f", die: 10, abilities: [10, 16, 12, 10, 13, 8], primary: "dex", saves: ["str", "con"], ac: 14, dice: [1, 6, 0], range: 80, longRange: 320, speed: 30, sight: 7, bounty: 23, weapon: "bow", styleHit: 2, mastery: "vex", gear: "皮甲、短弓、箭袋", damageType: "穿刺", attack: "短弓（Shortbow）", description: "以短弓攻击。射术（Archery）提供 +2 命中，通过激扰（Vex）让下一次对同一目标的攻击获得优势。" },
    mage: { name: "法师", role: "法师 · 远程", color: "#8fbbff", die: 6, abilities: [8, 14, 14, 16, 12, 10], primary: "int", saves: ["int", "wis"], ac: 15, dice: [1, 10, 0], range: 120, speed: 30, sight: 7, bounty: 34, weapon: "bolt", spell: true, spellId:"fire-bolt", gear: "奥术法器、法术书、布衣", damageType: "火焰", attack: "火焰箭（Fire Bolt）", description: "进场前施放法师护甲（Mage Armor）。以火焰箭进行远程法术攻击。" },
    cleric: { name: "牧师", role: "牧师 · 支援", color: "#f2e0a0", die: 8, abilities: [14, 12, 14, 10, 16, 10], primary: "str", saves: ["wis", "cha"], ac: 16, dice: [1, 6, 0], range: 5, speed: 30, sight: 6, bounty: 36, weapon: "mace", shield: true, gear: "链甲衫、盾牌、圣徽、硬头锤", damageType: "钝击", attack: "硬头锤（Mace）", description: "穿链甲衫并持盾，以硬头锤攻击。用附赠动作施放治愈真言（Healing Word），消耗法术位。" }
  };

  for (const [id,card] of Object.entries(ADVENTURERS.cards)) {
    raiders[id] = { ...raiders[card.base], ...card, special:true };
  }
  for (const [id,card] of Object.entries(MAINLINE.cards)) {
    const base = raiders[card.base];
    raiders[id] = {...base,...card,special:true,mainline:true,name:MAINLINE.biographies[id][0],
      role:base.name + " · 讨伐队",description:card.features.join("。"),acDex:false,
      initiative:Math.floor((card.abilities[1]-10)/2)+(card.level >= 5 ? 3 : 2)};
  }

  // Secondhand value of a full class kit plus the coins in its equipment package.
  const veteranLoot = {
    ranger: 79, rogue: 54, barbarian: 45, bard: 49, druid: 30, warlock: 65, paladin: 80,
    sorcerer: 42, monk: 23, fighter: 80, archer: 83, mage: 30, cleric: 59
  };

  const abilityNames = { str: "力量", dex: "敏捷", con: "体质", int: "智力", wis: "感知", cha: "魅力" };
  const abilityKeys = Object.keys(abilityNames);
  const combatants = new Map();

  function combatant(group, type, level = 1, opening = false) {
    const key = [group, type, level, opening].join(".");
    if (combatants.has(key)) return combatants.get(key);
    const raider = group === "raiders";
    const stats = raider ? raiders[type] : monsters[type];
    if (stats.special) level = stats.level;
    const novice = raider && opening && (type === "fighter" || type === "archer");
    const scores = novice ? (type === "fighter" ? [12, 10, 10, 9, 10, 10] : [9, 12, 10, 10, 10, 10]) : [...stats.abilities];
    const proficiency = stats.proficiency ?? (level >= 5 ? 3 : 2);
    if (raider && level >= 4 && !stats.fixedHp) {
      scores[abilityKeys.indexOf(stats.improve ?? (type === "cleric" ? "wis" : stats.primary))] += 2;
    }
    const mods = Object.fromEntries(abilityKeys.map((id, i) => [id, Math.floor((scores[i] - 10) / 2)]));
    const saves = novice ? [] : stats.saves ?? [];
    const abilityRows = abilityKeys.map((id, i) =>
      [abilityNames[id], scores[i], mods[id], mods[id] + (saves.includes(id) ? proficiency : 0) + (stats.saveBonuses?.[id] ?? 0)]);
    const savingThrows = Object.fromEntries(abilityKeys.map((id, i) => [id, abilityRows[i][3]]));
    const base = { ...stats, ...mods, abilityRows, savingThrows, proficiency,
      passive: stats.passive ?? 10 + mods.wis };
    if (!raider) {
      combatants.set(key, base);
      return base;
    }
    const stat = mods[stats.primary];
    const healMod = mods[stats.healAbility ?? (type === "cleric" ? "wis" : "")];
    const fixedLevel = stats.npc ? 0 : level;
    const build = stats.special ? stats : ADVENTURERS.build(type,level);
    const magicHit = build.magicHit ?? 0;
    const spellModifier = mods[stats.spellAbility ?? stats.healAbility ?? (type === "cleric" ? "wis" : stats.primary)];
    const magicSpell = build.magicSpell ?? 0;
    const spellStats = stats.spell || build.prepared?.length ? {
      spellModifier, spellAttackBonus: spellModifier + proficiency + magicSpell,
      spellSaveDC: stats.spellSaveDC ?? 8 + spellModifier + proficiency + magicSpell
    } : {};
    const gear = build.magicGear && build.replacesGear ?
      stats.gear.replace(build.replacesGear, build.magicGear) : [stats.gear, build.magicGear].filter(Boolean).join("、");
    const ac = stats.martialArts && !stats.special ? 10 + mods.dex + mods.wis :
      stats.ac + (level >= 4 && (type === "archer" || stats.acDex) ? 1 : 0);
    const result = {
      ...base,
      ...build, ...spellStats, level:fixedLevel,
      bounty: level >= 2 && veteranLoot[stats.mainline ? stats.base : type] != null ?
        veteranLoot[stats.mainline ? stats.base : type] + 5 * (level - 2) : stats.bounty,
      hp: novice ? (type === "fighter" ? 7 : 5) :
        stats.fixedHp ?? (stats.die + mods.con + (level - 1) * (stats.die / 2 + 1 + mods.con)),
      ac: novice ? (type === "fighter" ? 12 : 11) : ac + (build.acBonus ?? 0),
      speed: stats.speed + (stats.martialArts && level >= 2 ? 10 : 0) + (build.speedBonus ?? 0),
      shield: novice ? false : stats.shield,
      mastery: novice ? null : stats.mastery,
      toHit: stat + proficiency + (novice ? 0 : stats.styleHit || 0) + magicHit + (stats.spell ? magicSpell : 0),
      dice: novice ? [1, 6, stat] :
        [stats.spell && stats.spellId !== "eldritch-blast" ? (level >= 17 ? 4 : level >= 11 ? 3 : level >= 5 ? 2 : 1) : 1,
          stats.dice[1], stats.spell ? 0 : stat + (stats.styleDamage || 0) + magicHit],
      attacks: stats.spellId === "eldritch-blast" ? (level >= 17 ? 4 : level >= 11 ? 3 : level >= 5 ? 2 : 1) :
        stats.martialArts || (level >= 5 && (["fighter","archer","ranger","paladin","barbarian"].includes(stats.base ?? type))) ? 2 : 1,
      description: novice ? (type === "fighter" ? "摸到地牢入口的见习前卫，拿着一把旧短剑。" :
        "装备简陋的见习弓手，和战士一起来碰碰运气。") : stats.description,
      attack: novice && type === "fighter" ? "短剑（Shortsword）" :
        stats.special && stats.biography ? ({sword:"细剑",axe:"巨斧",bolt:"火焰箭"})[stats.weapon] ?? stats.attack :
        magicHit ? stats.attack.replace("（", ` +${magicHit}（`) : stats.attack,
      gear: novice ? (type === "fighter" ? "皮甲、旧短剑" : "布衣、短弓、箭袋") :
        build.gearText ?? [gear,build.potions ? "治疗药水 ×" + build.potions : ""].filter(Boolean).join("、"),
      damageType: novice && type === "fighter" ? "穿刺" : stats.damageType,
      heal: healMod != null ? [2, 4, healMod] : null,
      healSlots: stats.limitedHealing ? [1] :
        healMod != null ? [[], [2], [3], [4, 2], [4, 3], [4, 3, 2]][level] : []
    };
    combatants.set(key, result);
    return result;
  }

  const traps = {
    ...BESTIARY.traps,
    arrows: { name: "箭雨机关", icon: "→", color: "#b4a8ed", cost: 19, dice: [1, 8, 0], radius: 0.83, cooldown: 6, save: "dex", dc: 12, description: "有冒险者经过时射出箭雨。敏捷豁免成功时伤害减半。" },
    flame: { name: "喷火台", icon: "♨", color: "#ffaa70", cost: 30, dice: [2, 6, 0], radius: 1.36, cooldown: 12, save: "dex", dc: 13, description: "喷火波及相邻地格。敏捷豁免成功时伤害减半。" },
    rocks: { name: "落石槽", icon: "▼", color: "#c8b499", cost: 36, dice: [2, 8, 0], radius: 1.14, cooldown: 18, save: "dex", dc: 13, description: "重伤害落石，装填时间较长。敏捷豁免成功时伤害减半。" },
    mist: { name: "毒雾坛", icon: "≋", color: "#a9cf8f", cost: 29, dice: [2, 4, 0], radius: 1.5, cooldown: 12, save: "con", dc: 13, description: "在范围内释放毒雾。体质豁免成功时伤害减半。" }
  };

  const tiers = [
    { min: 0, level: 1, levelLabel: "0–1 级", sizes: [2, 3] },
    { min: 120, level: 2, levelLabel: "2 级", sizes: [3] },
    { min: 300, level: 3, levelLabel: "3 级", sizes: [4] },
    { min: 600, level: 4, levelLabel: "4 级", sizes: [4] },
    { min: 1200, level: 5, levelLabel: "5 级", sizes: [4] }
  ];

  const partyDialogue = [
    { party: ["miner", "miner"], tactics: "miners",
      entry: "门锁着怕什么？两镐头就能砸开，进去刨点值钱的换口饭吃。" },
    { party: ["burglar", "hunter"], tactics: "snatch",
      entry: "别跟里面的玩意儿缠斗，避开机关，直奔深处摸一把就撤。" },
    { party: ["thug", "thug", "apprentice"],
      entry: "听说这洞连守门像样点的怪都没有，进去拿了钱晚上去酒馆包场。" },
    { party: ["caravanGuard", "noviceCleric"],
      entry: "雇主跑路没发工钱，只能来这荒洞碰碰运气了，紧跟着我的盾。" },
    { party: ["ranger", "rogue", "fighter"],
      entry: "我先看路，遇着暗门和机关交给游荡者拆，别急着往前踩。", exit: "机关太密了，拆不过来，先退出去！" },
    { party: ["barbarian", "barbarian", "bard"],
      entry: "管它锁了几道门，直接撞碎！把鼓点敲起来，冲进去！", exit: "这破洞没完没了了？" },
    { party: ["druid", "ranger", "archer"],
      entry: "都跟紧我，那些怪物交给我来应付。", exit: "地形太死，施展不开，顺着原路撤出洞窟！" },
    { party: ["warlock", "rogue", "fighter"],
      entry: "我的视线能看穿暗处的发报装置，一露头我就轰掉它，别让它们拉警报。", exit: "掩护断后！这地牢背后有古怪，先撤！" },
    { party: ["fighter", "rogue", "warlock", "cleric"],
      entry: "老流程：魔契师盯机关和发报器，游荡者拆陷阱开门。", exit: "补给消耗超标了，继续硬推得不偿失，有序撤离。" },
    { party: ["paladin", "barbarian", "sorcerer", "bard"],
      entry: "撞开门直接让术士往里轰，把这窝腌臜东西平推了！", exit: "居然把我们逼到这份上……保住阵型，缓缓退场！" },
    { party: ["monk", "monk", "ranger", "rogue"], tactics: "rush",
      entry: "避开大路上的硬骨头，踩着死角穿过去，拿完宝库里的钱就走，不恋战。", exit: "不管剩下的钱了，全员突围！" },
    { party: ["druid", "ranger", "barbarian", "cleric"],
      entry: "慢慢把外围清干净，里面的财宝跑不掉。", exit: "这洞窟比情报里深得多......" },
    { party: ["paladin", "rogue", "warlock", "mage"],
      entry: "拆陷阱、断联动，一步步把这地牢扒光。", exit: "设计者布防太老辣了，立刻撤出！" },
    { party: ["monk", "rogue", "rogue", "bard"], tactics: "rush",
      entry: "别管那些蠢怪，用最快速度掏空宝库，让他们追都追不上。", exit: "陷阱和门卡得太死，撤！" },
    { party: ["paladin", "barbarian", "cleric", "sorcerer"],
      entry: "这趟拿完够每人换件精良护甲了。", exit: "连圣武士都顶不住这轮消耗……" },
    { party: ["druid", "ranger", "warlock", "monk"],
      entry: "看清每间屋子的底细，把幕后那点家底全端了。", exit: "情报有误，先撤出去重整！" }
  ];

  function partyLabel(party) {
    const counts = new Map();
    for (const type of party) counts.set(type, (counts.get(type) ?? 0) + 1);
    return [...counts].map(([type, count]) =>
      raiders[type].name + (count > 1 ? " ×" + count : "")).join("、");
  }

  const openingParty = { min: 0, party: ["fighter", "archer"], level: 1, levelLabel: "1 级" };
  const round = 6;
  const feetPerTile = 5;
  const meleeLunge = 0.23;
  const alarmRange = 3;
  const alarmStep = 0.18;

  function notation([count, die, bonus]) {
    return count + "d" + die + (bonus > 0 ? "+" + bonus : bonus < 0 ? bonus : "");
  }

  const width = WORLD.width;
  const height = WORLD.height;
  const entrance = 8 * width + 1;
  const entranceBuffer = 4;
  const vault = 8 * width + 24;

  function starterMap() {
    const tiles = new Array(width * height).fill(0);
    function carve(left, top, right, bottom) {
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) tiles[y * width + x] = 1;
      }
    }
    carve(1, 7, 7, 9);
    carve(4, 3, 9, 12);
    carve(10, 5, 12, 9);
    carve(13, 2, 20, 7);
    carve(16, 8, 19, 13);
    carve(20, 9, 22, 11);
    carve(23, 6, 25, 11);
    // Partition the two starter halls and vault with visible doorways.
    for (const [x, y] of [[12,5], [12,7], [16,8], [18,8], [19,8], [20,9], [20,11], [22,10], [22,11]]) {
      tiles[y * width + x] = 0;
    }
    for (const [x, y] of [[12,6], [17,8], [20,10], [22,9]]) tiles[y * width + x] = 2;
    return tiles;
  }

  function starterRooms(tiles) {
    const plans = [
      ["前厅", 4, 3, 9, 12], ["北厅", 13, 2, 20, 7],
      ["南厅", 16, 8, 19, 13], ["宝库间", 23, 6, 25, 11]
    ];
    return plans.map(([name, left, top, right, bottom], index) => {
      const cells = [];
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
          const cell = y * width + x;
          if (tiles[cell] === 1) cells.push(cell);
        }
      }
      return { id: index + 1, name, cells };
    });
  }

  const start = {
    gold: 140,
    tiles: starterMap(),
    vaults: [{ cell: vault, value: 70 }],
    placements: [
      { cell: 7 * width + 14, type: "arrows" }
    ],
    total: { raids: 0, killed: 0, escaped: 0, earned: 0, stolen: 0 }
  };

  return {
    width, height, entrance, entranceBuffer, start, tiers, partyDialogue, buildings, monsters, raiders, traps, difficulties,
    round, feetPerTile, meleeLunge, alarmRange, alarmStep, notation, combatant, starterRooms, openingParty, partyLabel,
    groups: { monsters, raiders, traps, buildings },
    groupNames: { monsters: "怪物", raiders: "冒险者", traps: "陷阱", buildings: "建筑" }
  };
})();
