"use strict";

const DIALOGUE = (() => {
  const pools = {
    scoutEntry: ["踩着我脚印走，别乱迈步。", "先别动，我看看地上有没有猫腻。", "慢着点，前头地砖颜色不太对。"],
    breakerEntry: ["门锁着？闪开，让我踹。", "待会儿门板飞出来可别怪我，往后站站。", "遇着拦路的门喊我就行，别挡我抡家伙。"],
    disarmEntry: ["手都老实点，看着暗扣先叫我。", "别手贱乱摸，锁和机括留给我拆。", "前面有异响就退半步，别抢我的活。"],
    robberEntry: ["咱们是来捞钱的，能不打就别惹。", "少恋战，摸到值钱货立马溜。", "能绕就绕，钱揣兜里才算自己的。"],
    warlockEntry: ["墙角要是有冒蓝光的玩意儿，指给我，我轰碎它。", "留心那些发蓝光的鬼东西，别凑近，交给我。", "我盯着暗处的报警家伙，你们管好前头。"],
    entry: ["拐角多长个心眼，记着出去的门在哪儿。", "别走散了，这破洞里黑得要命。", "各自盯紧身后，走！"],
    fighterEntry: ["我顶前头，声音放轻点。", "盾举好了，我先探一步。"],
    archerEntry: ["前边岔口我架着弓，放心走。", "拐角交给我盯着，有动静我就放箭。"],
    fighterContact: ["有活物！举盾！", "前头有东西扑过来了！", "来了来了，都别退！"],
    archerContact: ["暗处藏着家伙！", "看见东西了，我先放一箭！", "前面有怪，别挡着道！"],
    mageContact: ["前排闪半步，法术不长眼！", "矮一头，我要出手了！", "扎堆了正好，看我的！"],
    clericContact: ["有怪！靠过来点，离太远奶不到！", "小心接敌，掉了血喊我！", "别跑散了，紧跟着我！"],
    contactAlone: ["糟了，怎么还有怪，连个替我挡的都没有！", "别追了别追了，我一个人打不过！"],
    loot: ["嘿，真有货，快搭把手！", "金子！都在这儿呢，麻利装！", "这趟没白钻洞，赶紧往袋子里塞！"],
    lootAfterLoss: ["拿上钱就走，别让刚才的兄弟白死。", "带出去……好歹给躺下的留份抚恤。"],
    greedyLootAfterLoss: ["嘿，少个人分，咱们多揣点！", "钱比人实在，快装！"],
    lootAlone: ["全归我了？抓一把赶紧溜！", "真有金子……拿了就跑，别把命搭进去！", "就剩我一个，能揣多少揣多少！"],
    retreat: ["撤撤撤，一个别落下！", "打不过，都顺原路往外冲！", "别恋战了，全员先退，留着命再说！", "先出去喘口气，别把人折里头！"],
    fighterRetreat: ["我断后，你们先往洞口撤！", "我顶着，大伙儿赶紧往回退！"],
    clericRetreat: ["还能动弹的都紧跟着我！", "法术位见底了，别硬撑，一起退！"],
    archerRetreat: ["快走，我架着弓盯后头！", "先退！我掩护你们过拐角！"],
    paladinRetreat: ["保住阵型，全员缓缓往外退！", "别乱，跟着我的盾一起撤！"],
    retreatAfterLoss: ["管不了躺下的了，活着的快跑！", "别回头看！能跑的赶紧冲出去！", "已经折人了，再不撤全得交代在这儿！", "快撤，好歹把剩下的带出去！"],
    fighterRetreatAfterLoss: ["别管他了，快走，我给你们断后！", "已经死了兄弟，别再送了，撤！"],
    clericRetreatAfterLoss: ["救不回来了……活着的快跟我退！", "顾不上地上的了，都往洞口跑！"],
    archerRetreatAfterLoss: ["别盯着尸体发愣了！后头追上来了，快跑！", "快走！再慢连咱们也出不去！"],
    noviceRetreatAfterLoss: ["妈呀真死人了！剩下几个赶紧溜！", "这钱谁爱挣谁挣，快撤！"],
    retreatAlone: ["全完了……就剩我一个，快跑！", "妈呀怎么全躺了！先逃出去再说！", "钱不要了钱不要了，保命要紧！", "这鬼地方谁爱来谁来，老子不干了！"],
    fragileRetreatAlone: ["前排都死光了，我还留这儿干嘛？溜！", "没人顶着了，跑啊！"],
    fighterRetreatAlone: ["弟兄们……这笔账记下了，先杀出去！", "全折里头了？操，先撤！"],
    noviceRetreatAlone: ["一个都没活下来……我要回家！", "早知道老实种地了，快跑！"],

    arrows: ["哎哟！墙里射暗箭！", "低头！哪儿飞来的冷箭！", "这破墙怎么全是眼儿啊？！", "盾！快把盾举起来！"],
    flame: ["烫烫烫！眉毛要烧没了！", "地上喷火了！快跳开！", "什么玩意儿，烤肉呢这是？！", "别踩那块焦黑的砖！"],
    mist: ["咳咳……捂住嘴！这烟有毒！", "眼睛辣得睁不开了！", "别吸气，赶紧冲出这间屋！", "哪个缺德玩意儿埋的毒罐子！"],
    rocks: ["头上！快闪开！", "洞要塌了？！不对，是机关！", "差点给我拍成肉饼！", "看顶上！别光顾着看脚下！"],
    relay: ["糟了！那蓝球亮了！", "完了完了，把隔壁的怪全招来了！", "谁踩响的？！快把那东西砸了！", "准备迎敌，四面八方都有脚步声！"],
    rangerDetour: ["这儿埋着绊线，从左边贴墙绕。", "雕虫小技，当我是瞎子？", "脚下有空洞，跨过去。"],
    rogueDisarm: ["咔哒——行了，这机关废了。", "小意思，簧片已经卡死了，放心踩。"],
    rogueDoor: ["这破锁连酒馆地窖都不如，开了！", "锁芯锈成这样，捅两下就开。"],
    rogueFailed: ["手滑了！快趴下！", "见鬼，这玩意儿怎么还有二道簧！"],
    axeDoor: ["锁什么锁，一斧子的事！", "破木板也想拦我？开！", "咚！搞定，进屋！"],
    pickDoor: ["锁什么锁，一镐头的事！", "破木板也想拦我？开！", "咚！搞定，进屋！"],
    warlockRelay: ["闭嘴吧，破灯球。", "报警的家伙碎了，放心推进。", "早看见你藏在墙角了。"],
    monkDodge: ["慢了半拍，没碰着我。", "落脚轻点，机关都懒得理你。"],
    druidMist: ["这点瘴气，比烂泥沼泽差远了。", "深呼吸都没事，我先过去。"],
    druidBeast: ["安静点，小畜生。"],
    sorcererDoor: ["管它里头是怪还是机关，一块儿炸了省事！", "门锁着正好，连门带后头的家伙一块儿轰！"],
    downed: ["喂！别躺那儿，快拉他一把！", "坏了，前排倒了！", "撑住，别闭眼！", "牧师！人倒了，快给口奶！"],
    greedyDowned: ["他好像不动了……那他的那份归我？", "啧，真不抗揍，少个人分钱倒是清净。"],
    lastSurvivor: ["喂？！不会就剩我一个了吧？！", "全躺了？！开什么玩笑！", "一个都不剩了……完蛋！", "都死了？！这破洞里到底藏着什么东西！"],
    fragileLastSurvivor: ["前排全没了？那我怎么办？！", "喂！至少留一个替我挡刀啊！"],
    wounded: ["嘶……肋骨好像断了两根。", "有没有多余的红药水？匀我半瓶！", "血糊住眼睛了，谁来替我顶两秒！", "再挨一下我就得交代在这儿了！"],
    woundedAlone: ["没人给奶了……再挨一下就得躺！", "血糊眼睛了，得赶紧找路出去！", "完了，连个递药水的人都没了！"],
    healing: ["站稳了，伤口合上！", "别死我前头，拉你一口！", "顶住，还能再扛两下！", "省着点挨打，我环位不多了！"],
    paladinRally: ["谁也不准退！站我盾后头！", "还没到绝路，顶回去！"],
    bardRally: ["伙计们振作点，钱还没分完呢！", "别慌，按刚才的节奏来！"],
    tough: ["这怎么砍不动啊？！", "刀都卷刃了，法师快用魔法烧它！"],
    empty: ["空的？白撬半天门！", "怎么又是空的？这洞修得有毛病吧！", "走错了，这间屋连个铜板都没有。"],
    bait: ["才这么点？肯定还有藏得更深的屋子！", "先装起来，往里走走看还有没有大头。", "不对，外头就摆着钱，里头八成更值钱！"],
    greedyStays: ["这点伤算个屁，钱我都摸着边了！", "放手？门儿都没有，老子今天非搬空这屋！", "疼是疼了点，但值啊！"],
    packed: ["袋子满啦！全员往洞口冲！", "到手了到手了，别贪，一起溜！", "够本了，快顺原路往外撤！"],
    packedAlone: ["好歹摸着钱了，赶紧揣着跑路！", "拿命换来的金子，快溜！"]
  };

  const legacy = new Map([
    ["我先看地面，你们踩着我的脚印走。", "scoutEntry"],
    ["遇到锁门就让我来，身后留点地方。", "breakerEntry"],
    ["有锁或机关就叫我，别急着上手。", "disarmEntry"],
    ["能绕过去就绕，找到值钱的就收手。", "robberEntry"],
    ["留意那些蓝光装置，发现了我来处理。", "warlockEntry"],
    ["看清岔路再往前，回来的路记牢。", "entry"]
  ]);

  function entry(profile) {
    if (profile.detect) return "scoutEntry";
    if (profile.breaksDoor) return "breakerEntry";
    if (profile.disarm) return "disarmEntry";
    if (profile.snatch) return "robberEntry";
    if (profile.sabotage) return "warlockEntry";
    return "entry";
  }

  function fragile(type) {
    return ["mage", "archer", "rogue"].includes(type);
  }

  function retreat(unit, { present, size, killed, engaged }) {
    const type = unit.type;
    const priest = type === "cleric" || type === "noviceCleric";
    const novice = DATA.raiders[type].npc;
    let lines;
    if (present === 1) {
      if (size < 2 || killed !== size - 1) lines = pools.retreatAlone.slice(2);
      else {
        const role = fragile(type) ? pools.fragileRetreatAlone :
          type === "fighter" || type === "barbarian" ? pools.fighterRetreatAlone :
          novice ? pools.noviceRetreatAlone : [];
        lines = [...pools.retreatAlone, ...role];
      }
    } else if (killed > 0) {
      const role = type === "fighter" ? pools.fighterRetreatAfterLoss :
        priest ? pools.clericRetreatAfterLoss : type === "archer" ? pools.archerRetreatAfterLoss :
        novice ? pools.noviceRetreatAfterLoss : [];
      lines = [...pools.retreatAfterLoss, ...role];
    } else if (present === size) {
      const role = type === "fighter" ? pools.fighterRetreat :
        priest ? (unit.healSlots?.some(count => count > 0) ? pools.clericRetreat.slice(0, 1) : pools.clericRetreat) :
        type === "archer" ? pools.archerRetreat : type === "paladin" ? pools.paladinRetreat : [];
      lines = [...pools.retreat, ...role];
    } else lines = [pools.retreat[1], pools.retreat[3]];
    if (unit.level <= 1 && engaged && unit.hp <= unit.maxHp * 0.3) lines = [...lines, "救命啊！"];
    return lines;
  }

  function pick(lines, seed, key) {
    let hash = seed;
    for (const letter of key) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
    return lines[(hash >>> 0) % lines.length];
  }

  return { pools, legacy, entry, fragile, retreat, pick };
})();
