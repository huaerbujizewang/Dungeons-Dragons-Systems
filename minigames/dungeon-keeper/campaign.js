"use strict";

const CAMPAIGN = (() => {
  const principal = 100000;
  const daysPerWeek = 7;
  const gifts = { goblin: 3, arrows: 1 };
  const day2Gifts = { ironDoor: 1, lever: 1 };
  const rewardMonster = "goblinBoss";
  const rewardGuide = "将【地精老大】部署在较深的房间（入口处放置高危单位会直接吓跑低级冒险者）";
  const roomTutor = [
    ["茜拉", "normal", "老板，你管这叫地下城？虚线碎成这样、门框里外还套着半截房间，连守军自己都搞不清哪块归哪块管。", ["plan", "wall", "floor"]],
    ["茜拉", "smile", "先拿【铺地板】和【砌墙】把格局修整利索，再用【规划房间】对角一拉——那玩意儿**免费**，能把整片屋子干净利落地框成一间。", ["plan"]],
    ["茜拉", "normal", "边角里多余的碎框，直接点一下选【取消划区】清掉；每间屋子用墙围死、再留扇像样的门，才算真正成型的房间——否则你花大钱摆进去的【发报器】也只能干瞪眼传不出信。", ["plan", "wall"]]
  ];
  const recruitLines = [
    ["茜拉", "normal", "我顺手帮你把【地精老大】的招募权限给开了。往后想招更狠的怪物，都得自己花钱先把门路解锁出来，可别指望那几只瘦猴地精能替你扛一辈子。", ["#tools-tab-monsters"], true],
    ["茜拉", "smile", "外加姐姐私人请客，送你**一次免费雇佣**！白嫖的便宜不占白不占，趁热把它摆进地牢里镇场子吧——", [rewardMonster]],
    ["茜拉", "normal", "不过先别急着往大门口塞——这种**狠角色**可不能直接摆在刚进门的地方。"],
    ["茜拉", "smile", "你想啊，外头来的大多是些胆小的菜鸟，一进门就撞见这么个大块头，还没挨揍就吓得掉头跑路了，咱们上哪儿扒金币去？"],
    ["茜拉", "normal", "得把它**往深处藏**，或者摆在**宝库必经的后半段**。等那帮贪心鬼钻到半道、甚至摸着点甜头，觉得‘来都来了’的时候再亮出来——到那会儿，他们咬着牙也得硬着头皮往上冲！", [rewardMonster]]
  ];
  const rewardStages = ["reward", "rewardLate", "rewardDeploy", "rewardPlaced", "rewardPlacedNear", "rewardDone"];
  const scenes = {
    opening: [
      ["茜拉", "normal", "哟，新上任的倒霉魔王，醒啦？恭喜继承这座破地牢——以及前任留下的天价欠条。"],
      ["茜拉", "smile", "我是深渊银行派来盯梢的茜拉。规矩很简单：**每周**交一次利息，拖得越久利息滚得越狠。手头宽裕记得还点**本金**，还不上？哼哼~"],
      ["茜拉", "normal", "啧，看这儿的门都破成什么样了。总不能第一天就让你被冒险者拍死吧。行了，算银行倒贴你的开张礼——**三只地精喽啰**，外加一个**箭雨机关**。"],
      ["茜拉", "smile", "先拿这几样凑合着设个埋伏吧。把地精和箭雨机关摆进地牢里，长按可以拖动微调。记住，**入口禁布怪区**别塞东西，一进门就把人吓跑了还怎么抢钱？", ["goblin", "arrows"]]
    ],
    ready: [
      ["茜拉", "smile", "听见动静没？门口已经来了批想捡漏的菜鸟！点右边【开启探险】，把你这辈子的第一桶金扒下来！", ["#start"]]
    ],
    encounter: [
      ["战士", null, "酒馆地图上标的就是这儿？门都破成这样了，看着像座荒废的地牢。"],
      ["弓手", null, "荒废的才好啊！趁那些大公会还没盯上，咱俩进去随便摸两把就发财了。"]
    ],
    debrief: [
      ["茜拉", "smile", "漂亮！总算开张见着回头钱了。这些笨蛋自带干粮上门送金币，比老实去村里打劫划算多了吧？"],
      ["茜拉", "normal", "不过光靠这破洞，平时也就吸引点穷酸菜鸟。攒够钱记得点左边【添置宝物】往宝库里摆点好东西——宝藏越值钱，闻着味儿来的大冤种才越肥！", ["hoard", "#treasure"]],
      ["茜拉", "normal", "往后赚了钱怎么花你看着办：是赶紧还**本金**压住利息，还是拿去【开挖房间】**、**【装门】、堆宝藏赌一把大的，全看你的胆子。", ["room", "door", "#bank-open"]],
      ["茜拉", "smile", "盯紧右边那个宝藏门槛，堆够了就能钓来更值钱的肥羊。去干活吧老板，下周结账我可不会手软哦~", ["#next-party-track"]]
    ],
    reward: [
      ["茜拉", "smile", "哟，第一笔利息结得这么痛快？我还以为你得哭着抱我大腿求宽限呢。"],
      ["茜拉", "normal", "行吧，既然老板这么讲信用，深渊银行也不是光会吸血的周扒皮——按老规矩，头一回按时交账，送你点‘守约返利’。"],
      ...recruitLines
    ],
    rewardLate: [
      ["茜拉", "normal", "啧，拖了一周总算把账补上了？行吧，看在你没跑路的份上，给新人的‘门路礼’还是照样给你——下次再敢赊账，可就真没这么好说话了。"],
      ...recruitLines
    ],
    rewardPlaced: [
      ["茜拉", "smile", "嗯哼，藏得够阴险，深得我心。先放小喽啰和破烂把人勾进来，深处再拿老大关门打狗——"]
    ],
    rewardPlacedNear: [
      ["茜拉", "normal", "喂喂，真摆这么靠前啊？行吧，地牢你说了算——"]
    ],
    day2Tutor: [
      ["茜拉", "normal", "别急着把这点赏金全拿去喂杂兵。昨天那俩只是连门闩都摸不清的穷鬼，往后带着重锤和撬锁铁丝的家伙上门，光靠破木门可撑不了几下。", ["#tools-tab-mechanisms"]],
      ["茜拉", "smile", "算了，好人做到底——虽然姐姐不是人。再记一笔‘防线升级预支’，白送你一扇**铁门**和一个**普通拉杆**，就放在**联动**栏里，趁热摆出来试试。", ["ironDoor", "lever"]],
      ["茜拉", "normal", "铁门耐砸得多；要是再用**拉杆**连成**机关封闭**，连盗贼都没地方插撬棍。点选拉杆就能把它联动到门或陷阱上，放进来还是关门憋死，全看你何时扳手。", ["ironDoor", "lever"]],
      ["茜拉", "smile", "记住咯，机关可不止对面会用——开战后**选中守军再去右键拉杆或压力板**，就能叫自家守军去拉闸、踩板、把高阶小队压在踏板上的**石头**踢开，或者顺手拍死法师放出来的**魔宠**。不过**智力 5 及以下**的蠢货（比如巨蜥蜴、食人魔、山丘巨人、白龙雏龙）可使唤不动，它们只认打架。", ["lever"]]
    ]
  };

  const collectionScenes = {
    notice: [
      ["茜拉", "smile", "叮咚~ 第一周到啦，交保护费……不对，交利息的时间到咯！"]
    ],
    paid: [
      ["茜拉", "smile", "光交利息可甩不掉我哦？提醒一句，下周利息又要往上蹿了~"]
    ],
    grace: [
      ["茜拉", "smile", "哟，这就想赊账了？胆子不小嘛，老板。"],
      ["茜拉", "normal", "行吧，看在你头一回开口求饶的份上，姐姐大方点，宽限你**一周**。"],
      ["茜拉", "normal", "记住，这是你唯一一次机会。要是再敢跟我两手空空——下次我就不是来讨债，而是来收房收人了。赶紧去宰几个冒险者凑钱吧！"]
    ],
    seized: [
      ["茜拉", "normal", "……又交不出来？看来你是真没把深渊银行的规矩放在眼里啊。"],
      ["茜拉", "normal", "行了，催债的戏码到此为止。从现在起，这座地牢归银行查封拍卖——至于你嘛，乖乖跟我回深渊打一辈子黑工抵债吧，前任魔王大人。"]
    ]
  };

  const ending = "你的地牢连夜被深渊银行贴上了封条，手底下的怪物和陷阱全被折价抵了账。至于你，正戴着茜拉亲手锁上的契约项圈，在深渊第一层过着每天搬砖还债的悲惨生活……";

  function create() {
    return { principal, day: 1, loanTerms: "v0.7", unlocked: [], stage: "opening", line: 0 };
  }

  function rate(day, bank) {
    const weeksElapsed = Math.floor((day - 1) / daysPerWeek);
    return bank && !bank.loanTerms ? 200 + 50 * weeksElapsed : 5 + weeksElapsed;
  }

  function interest(balance, basisPoints) {
    return Math.ceil(balance * basisPoints / 10000);
  }

  function bill(bank, endDay) {
    const arrears = bank.arrears ?? 0;
    return Math.min(Number.MAX_SAFE_INTEGER, arrears + interest(bank.principal + arrears, rate(endDay, bank)));
  }

  function validCollection(bank) {
    const bill = bank.collection;
    if (bill == null) return true;
    return Number.isSafeInteger(bill.week) && bill.week > 0 &&
      Number.isSafeInteger(bill.due) && bill.due > 0 &&
      ["notice", "choice", "paid", "grace", "seized", "ending"].includes(bill.phase) &&
      Number.isSafeInteger(bill.line) && bill.line >= 0 &&
      bill.line < (collectionScenes[bill.phase]?.length ?? 1);
  }

  function valid(state) {
    const stages = ["opening", "deploy", "ready", "start", "encounter", "battle", "report", "retry", "debrief", "day2Tutor", "done", ...rewardStages];
    return state && Number.isSafeInteger(state.principal) && state.principal >= 0 &&
      Number.isSafeInteger(state.day) && state.day >= 1 &&
      Array.isArray(state.unlocked) && state.unlocked.every(key => Object.hasOwn(DATA.monsters, key)) &&
      stages.includes(state.stage) && Number.isSafeInteger(state.line) && state.line >= 0 &&
      state.line < (scenes[state.stage]?.length ?? 1) &&
      (state.arrears == null || (Number.isSafeInteger(state.arrears) && state.arrears >= 0)) &&
      (state.graceUsed == null || typeof state.graceUsed === "boolean") &&
      (state.loanTerms == null || state.loanTerms === "v0.7") &&
      (state.roomTutorSeen == null || typeof state.roomTutorSeen === "boolean") &&
      (!rewardStages.includes(state.stage) || state.unlocked.includes(rewardMonster)) && validCollection(state);
  }

  const openingWon = raid => raid.killed > 0 && raid.stolen === 0;

  return { daysPerWeek, gifts, day2Gifts, rewardMonster, rewardGuide, roomTutor, rewardStages, scenes, collectionScenes, ending,
    create, rate, bill, valid, openingWon };
})();
