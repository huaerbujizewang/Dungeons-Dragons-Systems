"use strict";

// Monster Manual 2025. Distances in feet; dice are [count, faces, modifier].
const BESTIARY = (() => {
  const ranged = (range, longRange, weapon, dice, damageType, onHit) =>
    ({ ranged: true, range, longRange, weapon, dice, damageType, onHit });
  const cards = {
    kuo: { name:"寇涛", role:"中型异怪", cr:"1/4", xp:50, ac:13, hp:18, hpDice:"4d8", initiative:0,
      abilities:[13,10,11,11,10,8], speed:30, swim:30, passive:14, toHit:3, dice:[1,8,1], weapon:"spear",
      attack:"矛", damageType:"穿刺", net:10, stickyShield:11, shield:true, ammo:1,
      altAttack:ranged(20,60,"spear",[1,8,1],"穿刺"),
      unlock:48, cost:28, description:"两栖。矛可投掷，每次探险可投一次粘性捕网；近战攻击者失手时，粘性盾牌可能粘住武器。" },
    kuoWhip: { name:"寇涛驱策者",role:"中型异怪",cr:"1",xp:200,ac:11,hp:45,hpDice:"7d8+14",initiative:0,
      abilities:[14,10,14,12,14,11],speed:30,swim:30,passive:16,toHit:4,dice:[2,6,2],range:10,weapon:"spear",
      attack:"钳杖／粘液之球",damageType:"穿刺",onHit:"pincer",faith:2,
      altAttack:ranged(60,60,"bolt",[3,4,2],"强酸"),
      unlock:130,cost:65,description:"钳杖可擒抱，远处投射强酸粘液。可施展两次虔诚护盾。" },
    kuoMonitor: { name:"寇涛监察者",role:"中型异怪",cr:"3",xp:700,ac:13,hp:65,hpDice:"10d8+20",initiative:0,
      abilities:[16,10,14,12,14,11],speed:30,swim:30,passive:16,toHit:5,dice:[1,6,3],range:10,weapon:"sword",
      attacks:2,attack:"骨鞭",damageType:"挥砍",extraDice:[2,6,0],extraType:"闪电",
      unlock:335,cost:185,description:"以长触及骨鞭连续攻击两次，每次附带闪电伤害。" },
    kuoPriest: { name:"寇涛大祭司",role:"中型异怪",cr:"6",xp:2300,proficiency:3,ac:13,hp:105,hpDice:"14d8+42",initiative:2,
      abilities:[16,14,16,13,16,14],speed:30,swim:30,passive:19,toHit:6,dice:[5,6,3],weapon:"hexStick",
      attacks:3,attack:"怪异圣杖",damageType:"闪电",faith:2,
      altAttack:ranged(120,120,"bolt",[5,6,3],"闪电"),
      powers:[{ name:"湮灭波",spellId:"destructive-wave", dice:[5,6,0], extraDice:[5,6,0],dc:14,save:"con",reach:30,shape:"pulse",prone:true,once:true },
        {name:"定身怪物",spellId:"hold-monster",dc:14,save:"wis",reach:90,shape:"pair",paralyze:true,once:true}],
      unlock:585,cost:300,description:"每次行动三发圣杖攻击，可使用湮灭波、定身怪物和虔诚护盾。" },
    giantLizard: { name:"巨蜥蜴",role:"大型野兽",size:"large",cr:"1/4",xp:50,ac:12,hp:19,hpDice:"3d10+3",initiative:1,
      abilities:[15,12,13,2,10,5],saveBonuses:{dex:2},speed:40,climb:40,passive:10,
      toHit:4,dice:[1,8,2],weapon:"claw",attack:"啃咬",damageType:"穿刺",unlock:50,cost:30,
      description:"具备蛛行和 40 尺攀爬速度，以啃咬发动攻击。" },
    lizardScout: { name:"蜥蜴人斥候",role:"中型类人",cr:"1/2",xp:100,ac:13,hp:16,hpDice:"3d8+3",initiative:2,
      abilities:[11,14,12,11,13,11],speed:30,passive:15,toHit:4,dice:[1,6,2],weapon:"sword",attacks:2,
      attack:"短剑／长弓",damageType:"穿刺",altAttack:ranged(150,600,"bow",[1,8,2],"穿刺"),
      unlock:80,cost:43,description:"采用 2025 版斥候面板。短剑和长弓每次行动共攻击两次。" },
    lizardGeomancer: { name:"蜥蜴人地脉术师",role:"中型元素",cr:"2",xp:450,ac:13,hp:33,hpDice:"6d8+6",initiative:0,
      abilities:[15,10,13,10,15,8],speed:30,swim:30,burrow:20,passive:14,toHit:4,dice:[2,6,2],weapon:"hexStick",attacks:2,
      attack:"地脉迸发",damageType:"钝击",altAttack:ranged(60,60,"bolt",[2,6,2],"钝击"),
      powers:[{name:"土石洪流",dice:[6,4,0],dc:12,save:"con",reach:60,shape:"circle",radius:20,prone:true,recharge:5},
        {name:"荆棘丛生",spellId:"spike-growth",reach:150,shape:"thorns",radius:20,once:true}],
      unlock:220,cost:105,description:"以地脉迸发攻击。土石洪流充能 5–6，可让区域内的敌人倒地。也会施展荆棘丛生。" },
    lizardSovereign: { name:"蜥蜴人大王",role:"中型元素",cr:"4",xp:1100,ac:15,hp:78,hpDice:"12d8+24",initiative:1,
      abilities:[17,12,15,11,11,15],saveBonuses:{con:2,wis:2},speed:30,swim:30,burrow:20,passive:14,toHit:5,
      dice:[1,10,3],weapon:"claw",attacks:2,attack:"啃咬／大地重锤",damageType:"穿刺",onHit:"vitality",
      secondStrike:{dice:[2,6,3],damageType:"钝击",onHit:"prone"},charge:true,
      unlock:370,cost:205,description:"啃咬产生临时生命值，大地重锤击倒敌人。可冲向可见目标。" },
    redWyrmling: { name:"红龙雏龙",role:"中型色彩龙",cr:"4",xp:1100,ac:17,hp:75,hpDice:"10d8+30",initiative:2,
      abilities:[19,10,17,12,11,15],saveBonuses:{dex:2,wis:2},speed:30,fly:60,climb:30,passive:14,toHit:6,
      dice:[1,10,4],weapon:"claw",attacks:2,attack:"撕裂",damageType:"挥砍",extraDice:[1,6,0],extraType:"火焰",fireImmune:true,
      powers:[{name:"火焰吐息",dice:[7,6,0],dc:13,save:"dex",reach:15,shape:"cone",damageType:"火焰",recharge:5}],
      unlock:490,cost:260,description:"火焰免疫。每次行动撕裂两次；15 尺锥状火焰吐息充能 5–6。" },
    youngRed: { name:"青年红龙",role:"大型色彩龙",size:"large",cr:"10",xp:5900,proficiency:4,ac:18,hp:178,hpDice:"17d10+85",initiative:4,
      abilities:[23,10,21,14,11,19],saveBonuses:{dex:4,wis:4},speed:40,fly:80,climb:40,passive:18,toHit:10,
      dice:[2,6,6],weapon:"claw",range:10,attacks:3,attack:"撕裂",damageType:"挥砍",extraDice:[1,6,0],extraType:"火焰",fireImmune:true,
      powers:[{name:"火焰吐息",dice:[16,6,0],dc:17,save:"dex",reach:30,shape:"cone",damageType:"火焰",recharge:5}],
      unlock:1200,cost:600,description:"火焰免疫。每次行动撕裂三次；30 尺锥状火焰吐息充能 5–6。" },
    ogre: { name:"食人魔",role:"大型巨人",size:"large",cr:"2",xp:450,ac:11,hp:68,hpDice:"8d10+24",initiative:-1,
      abilities:[19,8,16,5,7,7],speed:40,passive:8,toHit:6,dice:[2,8,4],weapon:"mace",attack:"巨棒／标枪",
      damageType:"钝击",altAttack:ranged(30,120,"spear",[2,6,4],"穿刺"),ammo:3,
      unlock:205,cost:95,description:"以巨棒近战，备有三根标枪。" },
    hillGiant: { name:"山丘巨人",role:"巨型巨人",size:"huge",cr:"5",xp:1800,proficiency:3,ac:13,hp:105,hpDice:"10d12+40",initiative:2,
      abilities:[21,8,19,5,9,6],speed:40,passive:12,toHit:8,dice:[3,8,5],weapon:"mace",range:10,attacks:2,
      attack:"树棍／投掷垃圾",damageType:"钝击",onHit:"prone",altAttack:ranged(60,240,"rock",[2,10,5],"钝击","poison"),
      unlock:480,cost:250,description:"树棍可击倒敌人，投掷垃圾可让目标中毒到其下一轮结束。" },
    stoneGiant: { name:"石巨人",role:"巨型巨人",size:"huge",cr:"7",xp:2900,proficiency:3,ac:17,hp:126,hpDice:"11d12+55",initiative:5,
      abilities:[23,15,20,10,12,9],saveBonuses:{dex:3,con:3,wis:3},speed:40,passive:14,toHit:9,
      dice:[3,10,6],weapon:"mace",range:15,attacks:2,attack:"石棒／投石",damageType:"钝击",
      altAttack:ranged(60,240,"rock",[2,8,6],"钝击","prone"),deflect:true,
      unlock:690,cost:350,description:"石棒触及 15 尺，投石可击倒目标。偏转飞弹可减伤，削至 0 时可以反击。" }
  };
  const details = {
    kuo:["察觉 +4","黑暗视觉 120 尺；真实视觉 30 尺；被动察觉 14","地底通用语"],
    kuoWhip:["察觉 +6、宗教 +3","黑暗视觉 120 尺；真实视觉 30 尺；被动察觉 16","地底通用语"],
    kuoMonitor:["察觉 +6、宗教 +3","黑暗视觉 120 尺；真实视觉 30 尺；被动察觉 16","地底通用语"],
    kuoPriest:["察觉 +9、宗教 +4","黑暗视觉 120 尺；真实视觉 30 尺；被动察觉 19","地底通用语"],
    giantLizard:["","黑暗视觉 60 尺；被动察觉 10","无"],
    lizardScout:["自然 +4、察觉 +5、隐匿 +6、求生 +5","被动察觉 15","通用语及另外两种语言"],
    lizardGeomancer:["自然 +2、察觉 +4、隐匿 +4","被动察觉 14","龙语、原初语（土族语）"],
    lizardSovereign:["察觉 +4、隐匿 +5","黑暗视觉 60 尺；被动察觉 14","龙语、原初语（土族语）"],
    redWyrmling:["察觉 +4、隐匿 +2","盲视 10 尺；黑暗视觉 60 尺；被动察觉 14","龙语"],
    youngRed:["察觉 +8、隐匿 +4","盲视 30 尺；黑暗视觉 120 尺；被动察觉 18","通用语、龙语"],
    ogre:["","黑暗视觉 60 尺；被动察觉 8","通用语、巨人语"],
    hillGiant:["察觉 +2","被动察觉 12","巨人语"],
    stoneGiant:["运动 +12、察觉 +4、隐匿 +5","黑暗视觉 60 尺；被动察觉 14","巨人语"]
  };
  const colors = {kuo:"#89bdc3",lizard:"#a2c485",giant:"#cfac91",dragon:"#e58c76"};
  const monsters = Object.fromEntries(Object.entries(cards).map(([key, card]) => [key, {
    proficiency:2, size:"medium", range:5, ranged:false, sight:12,
    color:colors[WORLD.packFor(WORLD.monsterPacks,key)], ...card,
    monsterSkills:details[key][0], monsterSenses:details[key][1], monsterLanguage:details[key][2]
  }]));

  const traps = {
    net:{name:"落网机关",icon:"▥",color:"#a9c5ca",cost:25,dice:[0,1,0],radius:.65,cooldown:12,save:"dex",dc:10,escapeDC:10,
      description:"敏捷豁免失败陷入束缚，可用动作进行运动检定脱离。"},
    needle:{name:"毒针机关",icon:"†",color:"#aece92",cost:30,dice:[1,10,0],radius:.6,cooldown:12,save:"con",dc:11,
      description:"装在门锁上。仅游荡者或盗墓混混撬锁失败时触发，DC11 体质豁免，成功半伤，失败还会中毒。"},
    pit:{name:"尖刺陷坑",icon:"∇",color:"#bb9b83",cost:50,dice:[1,6,0],extraDice:[2,8,0],radius:.55,cooldown:Infinity,
      description:"跌落受 1d6 钝击和 2d8 穿刺，需要爬出。每轮探险重新设置。"},
    frostRune:{name:"寒冰符文",icon:"✳",color:"#9dcfe5",cost:45,dice:[2,6,0],radius:.75,cooldown:12,save:"con",dc:13,
      description:"2d6 寒冷。体质豁免失败时，下一轮速度降低 10 尺。"},
    stormRune:{name:"雷电符文",icon:"ϟ",color:"#dbc8ee",cost:60,dice:[3,6,0],radius:.85,cooldown:12,save:"dex",dc:14,
      description:"3d6 闪电，敏捷豁免成功减半。"},
    ballista:{name:"弩炮台",icon:"➤",color:"#edae83",cost:90,turret:true,toHit:5,dice:[2,10,0],range:50,cooldown:12,ac:15,hp:28,
      description:"单体穿刺，每两轮一次。探险者可攻击炮台。"},
    arcaneTurret:{name:"魔法炮台",icon:"✦",color:"#baabed",cost:140,turret:true,toHit:6,dice:[3,6,0],range:50,cooldown:12,ac:15,hp:34,
      description:"单体力场，每两轮一次。探险者可攻击炮台。"},
    heavyTurret:{name:"重炮台",icon:"◉",color:"#dea285",cost:220,turret:true,save:"dex",dc:15,dice:[4,10,0],range:60,radius:1.5,cooldown:24,ac:17,hp:48,
      description:"范围钝击，敏捷豁免成功减半。每四轮一次。"}
  };
  return { monsters, traps };
})();
