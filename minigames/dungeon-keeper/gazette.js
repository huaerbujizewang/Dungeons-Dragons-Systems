"use strict";

const GAZETTE = (() => {
  const articles = {
    ...MAINLINE.articles,
    maps: {
      title: "手绘藏宝图流入酒馆", days: 3, maxTreasure: 150,
      body: "近日，镇西酒馆附近出现多份标价五铜币的“北山旧址手绘地图”。尽管纸张粗糙、标注模糊，仍有不少外地见习冒险者购买后结伴进山。镇务处提醒，此类图纸未经测绘核实，请谨慎辨别。",
      effect: "冒险者更不愿因重伤撤退。"
    },
    miners: {
      title: "停工矿工转向北山", days: 2, minTreasure: 30,
      body: "受西坡铁矿塌方停工影响，数十名滞留本镇的矿工生计受挫。据东街旅店老板透露，已有数名矿工购置廉价武器，计划前往北山荒洞碰碰运气。",
      effect: "通过门格更快，每名冒险者的击倒赏金减少 3 GP。"
    },
    bets: {
      title: "酒馆私设探险赌局", days: 3, minTreasure: 90,
      body: "橡木桶酒馆近日在吧台后挂出赔率板，接受镇民就每日进山小队能否带回财物下注。治安官对此口头警告未果，反倒引来不少冒险者自掏腰包加注自身。",
      effect: "每名冒险者的击倒赏金增加 4 GP。"
    },
    chamber: {
      title: "“前朝密室”旧闻再起", days: 4, minTreasure: 150,
      body: "坊间再度流传北山洞窟实为前朝没落贵族避难私库的说法。虽无史料佐证，但昨日有目击者称在洞口附近拾获一枚旧式金币，令周边行商与雇佣兵的关注度明显上升。",
      effect: "来访队伍按额外 20 点宝藏价值判定。"
    },
    market: {
      title: "东口夜市涌现二手装备", days: 3, minKills: 15,
      body: "本周镇口夜市的二手兵甲交易量较上月翻倍，其中不乏几乎全新的短剑与皮甲。多名摊主均称货源来自“转行离镇的冒险者”，拒绝透露更多细节。",
      effect: "每名冒险者撤离时有 45% 概率遗落 1d4 GP。"
    },
    ale: {
      title: "酒馆低价清仓微酸麦酒", short: "劣质麦酒清仓", days: 2,
      body: "因地窖受潮，橡木桶酒馆将三桶微酸的麦酒半价出售。昨日傍晚已有不少次日准备进山的冒险者痛饮至深夜，旅店方面称今晨多名住客精神欠佳。",
      effect: "冒险者全员先攻 −3，极难因重伤撤退。"
    },
    rain: {
      title: "北山连降冷雨", days: 3,
      body: "灰石镇及北山一带持续阴雨，山道泥泞难行。多支今日出发的队伍被迫放缓行军速度，鞋靴与斗篷均已浸透。",
      effect: "冒险者全员速度 −5 尺。"
    },
    blessing: {
      title: "小教堂举行免费祈福", days: 2, minTreasure: 60,
      body: "圣光小教堂本周开展例行募捐，牧师在门前为过往行人分发干粮并施放基础祝福。多名计划进山的冒险者一早便排队领取。",
      effect: "随队牧师每次治疗多恢复 2 HP。队伍没有牧师时，全员以 2 点临时生命进场。"
    },
    armor: {
      title: "行商抛售旧式链甲", days: 3, minTreasure: 90,
      body: "一支路过本镇的南方商队今日清仓处理一批略带锈迹的淘汰链甲与圆盾，售价远低于铁匠铺常规报价，镇内多名近战雇佣兵已趁机换装。",
      effect: "战士与牧师 AC +1，击倒他们额外回收 4 GP。"
    },
    herbs: {
      title: "劣质止血草流入市面", days: 3,
      body: "药剂师行会发出通报，称近期有流动摊贩将晒干的普通田间杂草冒充止血草出售。已有数名冒险者服用后出现腹痛症状，提醒采购补给时认准正规药铺。",
      effect: "冒险者进场时少 2 HP，最低保留 1 HP。"
    },
    strings: {
      title: "连日潮湿致弓弦松弛", days: 2,
      body: "近日空气湿度偏高，杂货铺售出的平价亚麻弓弦普遍出现回潮发软现象。几位资深猎手表示，未做防潮处理的弓具在近两日很难保证准头。",
      effect: "弓手命中 −1。"
    },
    scrolls: {
      title: "流浪法师兜售残缺卷轴", days: 3, minTreasure: 120,
      body: "一名身份不明的流浪施法者昨日在旅店大厅低价售卖一批边角破损的低环法术卷轴。虽存在施法不稳的风险，仍被几名年轻法术学徒迅速买空。",
      effect: "法师命中后额外造成 2 点伤害。"
    },
    shields: {
      title: "重型铁盾销量激增", days: 3, count: ["arrows", 2],
      body: "据多名自北山逃回的伤者描述，洞内暗箭密集，普通木盾难以招架。老铁匠铺连夜赶制了一批加厚铁盾，虽沉重不便行动，但上架半日即告售罄。",
      effect: "冒险者受到的箭雨机关伤害 −2，全员速度 −5 尺。"
    },
    burns: {
      title: "全镇烫伤药膏紧缺", days: 3, count: ["flame", 2],
      body: "受北山洞内频繁发生的火焰灼伤事故影响，镇内两家草药铺的烫伤药膏均已断货。药铺掌柜称，新一批原料最快需等下周商队运抵。",
      effect: "队伍受过喷火台伤害后，更容易因重伤撤退。"
    },
    detox: {
      title: "教堂增设夜间解毒服务", days: 3, count: ["mist", 2],
      body: "近三日陆续有吸入不明毒雾的冒险者前往教堂求助，症状多为剧烈咳嗽与视线模糊。教堂方面已临时延长晚间值守时间，并建议进洞者自备湿布遮掩口鼻。",
      effect: "冒险者探索时谨慎推进，非战斗、非撤离的移动速度降低 18%。"
    },
    locksmiths: {
      title: "锁匠随行费用上涨三成", days: 3, count: ["doors", 4],
      body: "近期返镇的探险者普遍反映，北山洞内通道被大量门扇反复隔断，推进极为耗时。镇上仅有的两名专业锁匠已于今晨宣布将随行出场费上调三成。",
      effect: "冒险者通过门格更慢。"
    },
    relay: {
      title: "洞内不明蓝光装置引关注", days: 3, count: ["relay", 1],
      body: "多名幸存者证实，洞窟房间内存在会发出蓝光的奇怪装置，一旦被触发，周边区域的魔物便会迅速合围。目前镇内小队普遍对房间内的不明设施心存忌惮。",
      effect: "发报器发出警报时，能看见装置的附近冒险者短暂停顿。"
    },
    helmets: {
      title: "加厚铁盔意外热卖", days: 3, count: ["rocks", 2],
      body: "继昨日一名冒险者被洞顶坠落的机关巨石砸成重伤后，铁匠铺原本滞销的重型铁盔销量大增。不少法师与弓手亦破例购置，尽管视野因此受到一定遮挡。",
      effect: "冒险者受到的落石伤害 −2，全员命中 −1。"
    },
    vaults: {
      title: "传言洞内设有多个藏宝室", days: 3, count: ["vaults", 2],
      body: "一名曾深入洞窟中段的探险者在酒馆透露，北山洞内并非只有一处藏宝室，外围房间或许只是障眼法。该说法已引发多支小队重新规划探索路线。",
      effect: "无数值影响。"
    }
  };

  const specialArticles = {
    simonDead:[1,"流浪军乐手失联北山，旅店遗留未完诗稿","近来常在橡木桶酒馆弹唱的维尔兰籍乐手西蒙昨日随雇佣兵团进山后未归。旅店清理其房间时，在木桌上发现数页尚未定稿的新曲谱。"],
    simonEscaped:[1,"北山新谣传遍酒馆，镇务处口头警告乐手离境","曾任随军号手的流浪诗人西蒙昨日自北山脱险，当晚便在酒馆即兴弹唱了一首影射北山怪事的新歌谣。镇务处今晨以“煽动流言”为由对其下达驱离令。"],
    ingridDead:[1,"西坡矿场在逃重犯疑似折戟北山","据镇口杂货商辨认，昨日进山未归的一支外地雇佣兵队伍中，身背巨斧的诺尔德女战士与三年前自西坡矿场越狱的通缉犯英格丽德体貌高度吻合。"],
    ingridEscaped:[1,"通缉女战士带伤现身黑市，高价求购精钢重斧","昨日自北山脱身的一名诺尔德女战士在避开巡丁盘查后，于深夜现身镇外黑市。有铁匠学徒证实，该女子不惜抵押金饰定制了一柄重型破门战斧与防毒披风，扬言不日便会再度入山。"],
    ingridVeteranDead:[1,"重斧女战士再赴北山，未见归途","曾在镇外黑市定制重斧与防护装备的英格丽德昨日再次进山后未归。铁匠称，其临行前已经结清全部货款。"],
    ingridVeteranEscaped:[1,"诺尔德女战士重伤离镇，黑市重斧订单终结","英格丽德昨日再度从北山负伤脱身，随后收拾行装离开灰石镇。镇外铁匠未再收到她的新订单。"],
    eliasDead:[1,"北山深夜传出剧烈爆鸣，萨利安施法者未归","昨日入夜前后，灰石镇北郊多名居民听见北山方向传来连续闷响，山体上方一度映出火光。镇西驿站证实，此前高调包房入住的萨利安籍施法者伊莱亚斯自昨日午后进山后便再未露面。"],
    eliasEscaped:[1,"外地施法者仓皇南逃，沿途驿站现焦黑马厩","昨日傍晚自北山撤出的一名萨利安籍术士在镇外强行征用快马连夜南逃。因与其发生口角，南郊驿站一处草料棚在争执中被不明火焰引燃，幸未造成人员伤亡。"],
    lorenzoDead:[1,"夜行黑衣剑士入山未归，旅店房内不见日常用具","近半月来仅在夜间外出的流浪剑士洛伦佐昨日随队进山后音讯全无。石杉旅店掌柜按规清理其逾期房间时发现，屋内床铺整洁如新、毫无使用痕迹，桌上亦未留下任何干粮与水袋。"],
    lorenzoEscaped:[1,"流浪剑士连夜辞别灰石镇，目击者称其无视重伤","昨日深夜，此前随队进山的流浪剑士洛伦佐独自踏出北山并迅速结清旅店账目离去。镇口守夜巡丁称，该男子当时衣甲破损、胸腹处隐约可见塌石砸出的深痕，却步履如常且未前往草药铺购药，径直消失于北郊密林之中。"],
    vivianDead:[1,"邻郡男爵府急寻幼女，北山失踪案再添疑云","昨日午后，一名自称邻郡男爵府管家的男子急抵灰石镇，称其府中小姐私带精良护甲与佩剑离家出走，最后一次现身位于北山山道附近。镇务处已协助组织民兵在山脚搜寻，但截至本报发稿，仍未发现其踪迹。"],
    vivianEscaped:[1,"离家贵族少女脱险返镇，已被家仆接回","昨日傍晚，一名身着昂贵护甲的年轻女子满身泥泞逃出北山，随即在镇口被赶来寻人的贵族随从认领。据旅店目击者称，该女子登车离镇时情绪激动，连声表示往后再也不涉足冒险行当。"],
    tobyDead:[1,"北山山口现烧焦卷轴残片，疑有年轻施法者遇难","今晨上山打柴的镇民在北山洞外拾获数张边缘焦黑的法术卷轴残页及半截银饰断杖。经旅店内识字行商辨认，多为外地法术学院的制式教具，目前暂无人前往镇务处认领。"],
    tobyEscaped:[1,"见习法师狼狈逃归，连夜雇车离镇","一名衣袍破损的年轻施法者昨日仓皇跑回镇西驿站，未作休整便高价包车离去。赶车马夫事后向本报透露，该学徒一路神色惶恐，反复盘算如何向导师交代用尽的法术卷轴。"],
    jackDead:[1,"游侠杰克进山未归，镇内多处赌账恐成坏账","常驻橡木桶酒馆的赏金游侠杰克于昨日进山后彻底失联。因其生前曾在镇内多处牌局赊欠高额赌债，数名债主今晨已强行清理其旅店居所。"],
    jackEscaped:[1,"杰克带伤脱险，典当旧产订购破甲箭","昨日自北山负伤逃归的游侠杰克并未如常人般就此停手。老铁匠铺证实，杰克今晨已将随身私产悉数典当，高价定制了一批破甲箭矢与解毒药剂。"],
    grayDead:[1,"外地苦行僧入洞失联，寄放行囊无人认领","三日前云游至本镇的一名赤脚苦行僧，昨日随探险队伍进入北山洞窟后至今未归。因其入住客栈时未登记籍贯与宗门，镇务处已将其留下的草鞋与钵盂按无主物件封存。"],
    grayEscaped:[1,"苦行僧结束北山之行，清晨辞别灰石镇","昨日自北山脱身的外地苦行僧已于今晨动身南行。离镇前他在镇口告示栏旁留下一纸简信，称北山洞内戾气过重，非寻常修身之人所能化解，劝告本镇居民切勿轻率入内。"],
    victorDead:[1,"资深测绘师折戟北山，多支小队宣布暂缓行程","在周边城镇颇具名气的地下城测绘师维克托，昨日经同行证实已失踪于北山洞窟深处。消息传回橡木桶酒馆后，原定于本周进山的两支外地佣兵团均已宣布延期出发。"],
    victorRich:[3,"北山通道草图惊现黑市，引多方竞价","资深游荡者维克托昨日自北山携财脱身后，迅速将一份标注了外围房室与部分机关位置的手绘草图高价转手，随后连夜乘车离镇。据悉，镇内已有数支冒险小队正在凑钱抄录该份图纸。","普通冒险者更容易发现并绕过陷阱。"],
    victorEscaped:[1,"测绘师放弃北山勘探，直言“得不偿失”","昨日入洞测绘的游荡者维克托在未能触及核心藏宝室后选择提前撤离。他在旅店结清房费时坦言，该处洞窟的通道与机关布局过于刁钻，已将其从个人探险名录中永久划除。"],
    rolandDead:[1,"见习圣武士失踪北山，教堂已致函主城教区","近日暂驻本镇的圣光教团见习圣武士罗兰，昨日随队进入北山清剿魔物后音讯全无。圣光小教堂神父向本报证实，已按教规向主城教区呈报此事，后续不排除有高阶神职人员前来调查。"],
    rolandEscaped:[1,"见习圣武士重伤返镇，已启程回主城进修","昨日自北山逃脱的见习圣武士罗兰经小教堂救治后已脱离危险，并于今日午后正式动身返回主城大教堂。据教堂侍僧透露，罗兰行前立下重誓，待通过考核晋升正式圣武士并配齐战甲后，必将重返灰石镇清剿北山。"],
    jackVeteranDead:[1,"破甲箭未能带杰克归镇","为清偿旧债再赴北山的杰克昨日未能返回。同队幸存者称，其最终亦未能带出北山的财物。"],
    jackVeteranEscaped:[1,"游侠杰克再次脱险，已离开灰石镇","杰克昨日带伤返回镇上，结清旅费后离开。镇西的铁匠说，他没有再订制箭矢。"],
    rolandKnightDead:[1,"主城圣武士再访北山后失踪","先前从本镇返回主城受训的圣武士罗兰再次进山后失踪，教团已接到随队人员报讯。"],
    rolandKnightEscaped:[1,"圣武士罗兰撤离北山，教团召其返城","主城教团派员接走了从北山撤出的罗兰。小教堂称，近日不会再组织清剿。"]
  };
  for (const [id,[days,title,body,effect]] of Object.entries(specialArticles)) {
    articles[id] = {days,title,body,effect:effect ?? "无数值影响。",event:true};
  }

  const ads = [
    ["铁匠铺回收", "长期收购各类品相完好的二手兵器与护甲，自带污渍可代为清洗，价格公道，现钱结清。"],
    ["草药铺告示", "本店各类治疗药水与绷带一律现结，概不赊账。望各位探险者体谅小本生意。"],
    ["马厩认领启事", "本月初有三匹挽马及两匹骡子寄养于东门马厩，主人至今未归且已拖欠草料费。三日内若仍无人认领，将按镇规折价拍卖。"],
    ["书吏事务所", "提供财产公证与遗嘱代书服务，每份两枚银币。建议有远行或探险计划的人士提前办理，免生家产纠纷。"],
    ["镇务处通告", "近日发现有镇民私自典当农具与耕牛以换取武器进山。镇务处重申，北山洞窟尚未探明安全状况，请广大居民以农忙生计为重。"],
    ["杂货商收购", "高价收购完整的巨蜥蜴鳞片与干燥的龙蜕。验货付款。"],
    ["皮靴铺上新", "新到一批轻便软底长靴，鞋底防滑耐磨，适合在潮湿石面快速折返与长途奔走，欢迎进店试穿。"]
  ];

  function eligible(article, dungeon) {
    if (article.event || dungeon.treasure < (article.minTreasure ?? 0) || dungeon.treasure > (article.maxTreasure ?? Infinity) ||
        dungeon.total.killed < (article.minKills ?? 0)) return false;
    if (!article.count) return true;
    const [type, minimum] = article.count;
    const count = type === "vaults" ? dungeon.vaults.length : type === "doors" ?
      dungeon.tiles.filter(tile => tile === 2).length : dungeon.placements.filter(item => item.type === type).length;
    return count >= minimum;
  }

  function active(issue, day) {
    return issue?.headlines.filter(id => day < issue.day + articles[id].days) ?? [];
  }

  function valid(issue) {
    return issue && Number.isSafeInteger(issue.number) && issue.number > 0 &&
      Number.isSafeInteger(issue.day) && issue.day >= 2 &&
      Array.isArray(issue.headlines) && issue.headlines.length === 2 && new Set(issue.headlines).size === 2 &&
      issue.headlines.every(id => Object.hasOwn(articles, id)) &&
      Number.isInteger(issue.ad) && issue.ad >= 0 && issue.ad < ads.length &&
      (issue.read == null || typeof issue.read === "boolean") &&
      issue.coverage && Object.entries(issue.coverage).every(([id, count]) =>
        Object.hasOwn(articles, id) && Number.isSafeInteger(count) && count > 0);
  }

  function publish(dungeon, day) {
    const previous = dungeon.gazette;
    if (previous?.day === day && previous.headlines.some(id => MAINLINE.articles[id])) return previous;
    const queued = (dungeon.newsQueue ?? []).filter(report => report.day <= day);
    const reports = [...queued.filter(report => MAINLINE.articles[report.id]),
      ...queued.filter(report => !MAINLINE.articles[report.id])].slice(0,2);
    if (!reports.length && active(previous, day).length) return previous;
    if (reports.length) dungeon.newsQueue = dungeon.newsQueue.filter(report => !reports.includes(report));
    const coverage = { ...previous?.coverage };
    const choices = Object.keys(articles).filter(id => !MAINLINE.articles[id] && eligible(articles[id], dungeon));
    const headlines = reports.map(report=>report.id);
    for (const id of headlines) coverage[id] = (coverage[id] ?? 0) + 1;
    for (let index = headlines.length; index < 2; index++) {
      const least = Math.min(...choices.map(id => coverage[id] ?? 0));
      const candidates = choices.filter(id => (coverage[id] ?? 0) === least);
      const id = candidates[dungeon.roll(candidates.length) - 1];
      headlines.push(id);
      choices.splice(choices.indexOf(id), 1);
      coverage[id] = (coverage[id] ?? 0) + 1;
    }
    const ad = previous ? (previous.ad + dungeon.roll(ads.length - 1)) % ads.length : dungeon.roll(ads.length) - 1;
    return { number: (previous?.number ?? 0) + 1, day, headlines, ad, coverage,
      printedDay:reports.find(report=>MAINLINE.articles[report.id])?.printedDay };
  }

  return { articles, ads, active, publish, valid };
})();
