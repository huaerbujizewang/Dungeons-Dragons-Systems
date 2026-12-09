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
