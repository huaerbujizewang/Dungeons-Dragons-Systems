"use strict";

const ADVENTURERS = (() => {
  const dialogue = {
    dangerShallow: [
      "门口就卧着这种玩意儿？掉头，快走！", "情报有误！这东西咱们碰都碰不得，撤！",
      "谁说这是新手能钻的洞？跑，门都别管了！", "开什么玩笑，这玩意儿怎么会守在门口？溜！"
    ],
    dangerDeep: [
      "走都走到这儿了，空手回去？拼了！", "退路太远，钱都在包里，跟它死磕！",
      "药水全灌了！啃下这大块头咱们直接退休！", "回头也是白挨打，咬咬牙冲过去！",
      "东西都摸到手了，绝不能在这儿丢下，上！"
    ],
    dangerAlone: [
      "就剩我一个还撞上这祖宗？！跑啊！", "这玩意儿我拿头打？钱不要了，溜！",
      "妈呀，里头怎么藏着这么个怪物！保命要紧！", "打不了一点，别追我！"
    ],
    aidStart: [
      "别闭眼！快把布条递过来，先止血！", "还有气！按住伤口，我试试给你包上！",
      "法术位空了，只能硬捆绷带了，忍着点！", "别睡过去！让我看看伤在哪儿！"
    ],
    aidSuccess: ["呼……血止住了，命算保住半条。", "稳住了，呼吸匀了，先缓口气。",
      "行了，死不了，起来搭把手。", "总算按住血了，差点没拉回来。"],
    aidFail: ["不行，血还在往外冒！布条不够用了！", "手抖得厉害……这伤我处理不了！",
      "糟糕，伤口太深，按不住地方！", "早知道多去教堂学两手包扎了！"]
  };

  const cards = {
    vivian:{base:"fighter",name:"薇薇安",level:1,bounty:300,ac:21,potions:1,magicHit:1,
      gearText:"精良重甲、盾牌、长剑 +1、治疗药水",
      lines:{entry:"本小姐穿的可是王都锻造的护甲，区区荒洞能奈我何？",contact:"别碰脏了我的披风！看剑！",
        pain:"嘶……这什么破机关，竟敢刮花我的护甲？！",
        retreat:"不玩了不玩了！这地方太脏了，护送我出去！",alone:"救命啊！管家！快把这只丑怪物赶走！"}},
    toby:{base:"mage",name:"托比",level:1,bounty:150,scrolls:["guiding-bolt","scorching-ray","magic-missile"],
      gearText:"导师的卷轴袋、奥术法器",
      lines:{entry:"只要摸回两百金，导师肯定不会发现我偷拿了他的卷轴……",
        scroll:"导师说这玩意儿很贵，那你们就拿命赔吧！",pain:"别打脸！护身符怎么不灵了？！",
        retreat:"卷轴烧完了！完了完了，这下回去得刷三年厕所，快跑！"}},
    jack:{base:"ranger",name:"黑鸦·杰克",level:2,bounty:220,detect:96,magicHit:1,poisonArrow:true,grit:true,
      returns:"jackVeteran",gearText:"长弓 +1、毒箭",
      lines:{entry:"债主明天就上门，今天这洞里的钱，老子拿定了。",avoid:"这种小把戏，也就骗骗镇上的雏儿。",
        deep:"欠一屁股债，回去也是死，老子跟你拼了！",retreat:"操……算你狠。等老子换好家伙，下回把你这洞掀了！"}},
    jackVeteran:{base:"ranger",name:"黑鸦·杰克",level:4,previous:"jack",bounty:450,detect:98,potions:1,magicHit:2,
      poisonArrow:true,poisonResist:true,grit:true,gearText:"破甲长弓 +2、毒箭、解毒护符、治疗药水",
      lines:{entry:"这破洞的套路我早摸透了。上次那笔账，今天连本带利一起算。",avoid:"这种小把戏，也就骗骗镇上的雏儿。",
        deep:"欠一屁股债，回去也是死，老子跟你拼了！",retreat:"操……算你狠。"}},
    gray:{base:"monk",name:"格雷",level:2,bounty:180,ac:17,speedBonus:10,trapSkip:75,backline:true,
      gearText:"苦行僧的古旧念珠",
      lines:{entry:"财宝皆为身外之物，贫僧只为除尽此间戾气。",avoid:"落足无声，机括自哑。",
        contact:"施主杀心太重，且吃我一拳。",retreat:"魔障深重，非我一人可渡……退。"}},
    victor:{base:"rogue",name:"维克托",level:3,bounty:360,detect:90,disarm:90,door:1.12,lootSeconds:.22,mapLeader:true,
      gearText:"精工开锁工具、测绘用具、短剑",
      lines:{entry:"这砖缝和走线……有点意思，让我来给你画张底图。",disarm:"老式双簧扣？闭着眼都能给你卸了。",
        loot:"找到了，真藏得够深。装完顺手标上出口。",
        rich:"图画完了，钱也够养老了，各位慢慢玩吧！",empty:"造这洞的家伙脑子有病吧？算了，不赚这黑心钱，撤！"}},
    roland:{base:"paladin",name:"罗兰",level:3,bounty:420,ac:20,morale:true,returns:"rolandKnight",
      gearText:"链甲、纹章盾、圣剑",
      lines:{entry:"以圣光之名，今日必将这处污秽巢穴彻底荡平！",rally:"退什么？！圣光注视着我们，站到我盾牌后面来！",
        deep:"纵使前路是深渊魔物，圣武士亦绝不退半步！",retreat:"唔……是我修行尚浅。暂且退避，来日必再临此地！"}},
    rolandKnight:{base:"paladin",name:"罗兰",level:5,previous:"roland",bounty:800,ac:20,magicHit:2,potions:1,morale:true,aura:2,
      gearText:"半身板甲、纹章盾、圣剑 +2、治疗药水",
      lines:{entry:"我已领受正式圣职归来。邪祟，今日便是你的死期！",rally:"退什么？！圣光注视着我们，站到我盾牌后面来！",
        deep:"纵使前路是深渊魔物，圣武士亦绝不退半步！",retreat:"唔……这次暂且退避！"}}
  };
  Object.assign(cards,{
    simon:{base:"bard",name:"“铁喉”西蒙·瓦伦",level:4,bounty:520,fixedHp:31,ac:15,acDex:false,
      abilities:[8,16,14,10,10,18],primary:"dex",spellAbility:"cha",initiative:5,passive:14,
      dice:[1,8,0],range:5,longRange:null,weapon:"sword",shield:false,magicHit:0,potions:1,inspire:true,
      militaryMusic:true,jackOfAllTrades:true,slots:[4,3],skills:{perception:2},gearText:"链甲衫、细剑、魔法铭文军号、治疗药水",
      prepared:["vicious-mockery","mage-hand","minor-illusion","healing-word","cure-wounds","heroism","faerie-fire","dissonant-whispers","shatter","knock"],
      description:"勇气学院吟游诗人。军号声鼓舞附近队友，提高命中、开锁与拆除机关的把握，稳定队伍士气。能够急救伤员，并以粉碎音波摧毁门扇和密集机关。",
      biography:["“铁喉”西蒙·瓦伦","无所属。维尔兰人。","曾任维尔兰王国第二军团的随军号手。战后退伍进入王都剧团谋生，因编撰讽刺贵族克扣抚恤金的叙事诗《泥泞里的勋章》，遭宫廷审查官查封剧目并吊销市民证。被迫北逃至奥斯特莱因行省后，西蒙重拾旧业，靠吹奏战歌与打理杂务换取酬劳。"],
      lines:{entry:"跟上拍子，诸位，今天这出戏可值几百金！",rally:"别乱！听我号声，把阵型稳住！",shatter:"听听这调子——门栓也该震断了！",
        retreat:"换调子了！全员往外撤，留着命回去喝酒！",alone:"观众都死光了，我还吹个屁啊，溜！"}},
    ingrid:{base:"barbarian",name:"“断斧”英格丽德",level:4,bounty:560,fixedHp:53,ac:16,
      abilities:[18,14,16,8,10,8],primary:"str",magicHit:1,potions:1,reckless:true,frenzy:true,
      dangerSense:true,greatWeapon:true,mastery:"cleave",grit:true,passive:12,returns:"ingridVeteran",returnChance:.1,
      gearText:"巨斧 +1、铁骨护身符、治疗药水",
      description:"狂战士。以巨斧鲁莽进攻，狂暴时抵抗钝击、穿刺与挥砍伤害。危险感知有助于避开机关，伤势越重，战意越强。",
      biography:["“断斧”英格丽德","无所属。诺尔德人。","凯尔旧公国北部雪原氏族出身的重装女战士。霜河战争末期力竭被俘，因在战俘营中拒不宣誓效忠维尔兰王室，被押往西坡矿场服苦役四年，三年前趁矿区暴乱砸断脚镣脱逃。如今她以高昂的雇佣金受聘于边境各路见不得光的商队与探险团。"],
      lines:{entry:"锁着的门归我劈，别缩在后面磨蹭。",pain:"就这点力道？连西坡矿场塌方都不如！",door:"破木板也想关住我？碎！",
        deep:"血热起来了！谁也别想让我往回退！",retreat:"啧，算你这破洞够硬……下回老娘带更大的斧子来！"}},
    elias:{base:"sorcerer",name:"“灰烬之子”伊莱亚斯",level:5,bounty:820,fixedHp:42,ac:16,acDex:false,
      abilities:[8,14,16,8,10,18],primary:"cha",spellAbility:"cha",initiative:5,magicSpell:1,spellSaveDC:15,
      fireResist:true,potions:2,slots:[4,3,2],sorcery:5,carefulSpell:true,elementalAdept:"火焰",passive:13,
      spellId:"fire-bolt",burst:false,dice:[1,10,0],attack:"火焰箭",ignoreHalfCover:true,
      gearText:"战争法师魔杖 +1、治疗药水 ×2、施法材料袋",
      prepared:["fire-bolt","ray-of-frost","shocking-grasp","mind-sliver","mage-hand","shield","magic-missile","burning-hands","absorb-elements",
        "scorching-ray","misty-step","shatter","fireball","counterspell","chromatic-orb","command","alter-self","dragons-breath","fear","fly"],
      description:"龙族术士。红龙血脉赋予他火焰抗性，能够施放火球术、粉碎音波及多种元素法术，并以谨慎法术保护队友。",
      biography:["“灰烬之子”伊莱亚斯","无所属。萨利安人。","出生于萨利安自由城邦的炼金工匠世家，自幼便因体内沸腾的红龙血脉而频频引发无名火灾。早年被送入瓦卢瓦术法学院接受约束训练，却因在实操考核中蓄意以烈焰烧伤嘲弄其出身的贵族学徒，被学院永久除名。此后他以独立攻城施法者的身份混迹于北方行省的雇佣兵黑市。"],
      lines:{entry:"屋里挤满了怪？那正好省得我挨个瞄准。",flame:"就这点火苗？连给我暖手都不够格！",spell:"闪开两步——看我把这间屋子烧成灰！",
        contact:"全凑一块儿了，真是贴心。",retreat:"……这洞比雇主说的硬得多，不干了，撤！"}},
    lorenzo:{base:"fighter",name:"“苍白剑士”洛伦佐",level:5,bounty:950,fixedHp:60,ac:16,shield:false,
      abilities:[16,16,16,11,10,12],primary:"dex",initiative:6,styleDamage:0,mastery:null,weapon:"sword",
      damageType:"穿刺",undead:true,physicalResist:true,poisonImmune:true,regeneration:5,lifeDrain:[2,6,0],trapSkip:35,
      gearText:"轻甲、细剑、高领黑呢大衣",climb:30,saves:["dex","wis"],passive:13,stealth:6,bonus:"不死敏捷",
      senses:"黑暗视觉 60 尺，被动察觉 13",
      clawAttack:{weapon:"claw",attack:"爪击",dice:[2,4,3],damageType:"挥砍",lifeDrain:null,grappleDC:13},
      biteAttack:{weapon:"claw",attack:"啃咬",dice:[1,4,3],damageType:"穿刺",lifeDrain:null,attackSave:"con",attackDC:14,
        damageParts:[{dice:[3,6,0],type:"暗蚀",drain:true,reduceMax:true}]},
      description:"轻甲剑士，出手迅疾，擅长以汲血剑术维持战力。其躯体能够再生，抵抗钝击、穿刺、挥砍和黯蚀伤害，免疫毒素。火焰会暂时阻断再生，常规治疗与药水对他无效。能够攀行墙面，也受流水、日照和穿心等吸血鬼弱点制约。",
      biography:["“苍白剑士”洛伦佐","无所属。身份不明。","近来活跃于奥斯特莱因行省北部的流浪剑士，自称没落贵族旁支，常以极低的佣金受雇于缺乏前排的探险小队。其人终年身着高领黑呢大衣，同行的佣兵私下议论他剑法狠辣且极度耐打，即便在昏暗洞窟中遭重物砸中胸肋，亦不曾听见他发出一声痛呼。"],
      lines:{entry:"天黑了，正好开工。火把拿远点，晃眼睛。",rocks:"咔哒……脖子歪了。几块破石头，也想砸碎骨头？",
        arrows:"冷箭？连血都放不出来几滴。",mist:"腐烂的草药味……真是无趣的把戏。",flame:"啧！拿开这该死的明火！",
        healing:"别把那股恶心的圣光往我身上凑。",lastSurvivor:"有意思的巢穴……可惜火光太盛，改日再会吧。",
        retreat:"有意思的巢穴……可惜火光太盛，改日再会吧。",alone:"有意思的巢穴……可惜火光太盛，改日再会吧。",death:"呵……这副躯壳，终究撑不住了么……"}}
  });
  cards.ingridVeteran={...cards.ingrid,level:5,previous:"ingrid",returns:null,bounty:880,fixedHp:65,ac:15,magicHit:2,potions:2,
    speedBonus:10,fireResist:true,poisonResist:true,gearText:"抗火抗毒兽皮甲、铁骨护身符、重型巨斧 +2、治疗药水 ×2",
    lines:{...cards.ingrid.lines,entry:"上次没拆干净的破门，今天连墙一块儿给你砸烂。"}};
  const builds = {
    fighter:{role:"前卫",weapon:"长剑"},archer:{role:"射手",weapon:"短弓"},ranger:{role:"陷阱侦察",weapon:"长弓"},
    rogue:{role:"夺宝",weapon:"短剑"},paladin:{role:"守护",weapon:"长剑"},barbarian:{role:"破阵",weapon:"巨斧"},
    monk:{role:"机动",armor:"护身臂环"},cleric:{role:"急救",weapon:"硬头锤"},bard:{role:"支援",weapon:"轻弩"},
    druid:{role:"控场",focus:"月镰",replace:"槲寄生法器"},warlock:{role:"远程",focus:"契约守护权杖",replace:"奥术法器"},
    sorcerer:{role:"爆发",focus:"血源瓶",replace:"水晶法器"},mage:{role:"塑能",focus:"奥法秘典",replace:"法术书"}
  };
  const knownSpells = {
    mage:["scorching-ray","magic-missile","fireball","knock","dispel-magic","shield","find-familiar"],
    sorcerer:["scorching-ray","shatter","lightning-bolt","shield"],
    warlock:["shatter","hellish-rebuke"], druid:["entangle","moonbeam"], cleric:["guiding-bolt","revivify"],
    bard:["dissonant-whispers","blindness-deafness"]
  };
  function build(type,level,enhancement = 1) {
    const set = builds[type];
    if (!set || level < 3) return {};
    const bonus = level >= 4 && [1,2,3].includes(enhancement) ? enhancement : 0;
    const item = set.weapon ?? set.focus;
    return {buildRole:set.role,potions:level >= 4 ? (level >= 5 ? 2 : 1) : 0,
      magicHit:set.weapon ? bonus : 0, magicSpell:set.focus ? bonus : 0,
      acBonus:level >= 4 && ["monk","fighter","paladin","cleric"].includes(type) ? 1 : 0,
      temp:level === 3 ? 2 : 0, magicGear:item && bonus ? `${item} +${bonus}` : level >= 4 ? set.armor : null,
      replacesGear:set.weapon ?? set.replace,
      prepared:knownSpells[type]?.filter(id => id !== "hellish-rebuke" && id !== "dissonant-whispers" &&
        (!["dispel-magic","revivify"].includes(id) || level >= 5)) ?? []};
  }
  return {cards,dialogue,build};
})();
