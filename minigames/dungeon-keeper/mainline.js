"use strict";

const MAINLINE = (() => {
  const chapters = [
  {
    "name": "「断矛」赏金班",
    "min": 120,
    "level": 3,
    "party": [
      "buck",
      "finn",
      "kara",
      "martha"
    ],
    "reports": [
      {
        "title": "资深赏金团“断矛”结束休整，明日进山清理北山洞窟",
        "body": "常驻橡木桶酒馆的“断矛”赏金班昨日购入了大批火把、铁撬与治疗补给。队长巴克在结账时公开宣称，北山洞窟之所以频频吞人，不过是先前进山的散户缺乏配合，其团队将于明日清晨进洞清场，并接管洞内一切无主财物。",
        "days": 1,
        "edition": "预告头版",
        "effect": ""
      },
      {
        "title": "“断矛”赏金班入洞失联，酒馆赌盘被迫停盘",
        "body": "昨日高调进山的“断矛”赏金班至今未有一人返回。橡木桶酒馆已紧急撤下北山赌板；镇务处方面首次就北山失踪事件表态，称已着手核实洞内魔物规模。",
        "days": 1,
        "edition": "次日头版",
        "effect": ""
      }
    ],
    "before": [
      [
        "茜拉",
        "normal",
        "哟，钓到条像样的肥鱼了。明天上门的可不是那些临时拼凑的草台班子，是镇上专门吃这碗饭的‘断矛’老油条。"
      ],
      [
        "茜拉",
        "normal",
        "要是让他们摸进主宝库端了老窝，咱俩这买卖可就直接黄了——趁今晚赶紧把防线补结实点吧。"
      ]
    ],
    "after": [
      [
        "茜拉",
        "normal",
        "干得漂亮！连镇上最横的地头蛇都被你留下来当化肥了。不过这下动静可瞒不住了，镇子里的正经官差八成要坐不住咯。"
      ]
    ],
    "cues": {
      "entry": [
        [
          "巴克",
          null,
          "别拿那帮菜鸟跟咱们比。按老规矩推，把里头彻底清干净。"
        ]
      ],
      "kara.special": [
        [
          "卡拉",
          null,
          "地上有猫腻，绕过去。后排那只怪交给我点掉！"
        ]
      ],
      "martha.healing": [
        [
          "玛莎",
          null,
          "盾举稳了，有我在，别慌！"
        ]
      ],
      "buck.down": [
        [
          "巴克",
          null,
          "见鬼……这破洞里哪来这么硬的茬子……"
        ]
      ]
    }
  },
  {
    "name": "灰石镇治安清剿队",
    "min": 600,
    "level": 4,
    "party": [
      "harlan",
      "vera",
      "green",
      "ben"
    ],
    "reports": [
      {
        "title": "镇务处联合商行组建清剿队，治安官哈兰明日亲自带队进山",
        "body": "鉴于近期北山洞窟失踪人数持续攀升，已严重影响镇内治安与商路劳工招募，镇务处昨日召开紧急会议，决定由治安队长哈兰率领特聘施法者与德鲁伊组成清剿队，于明日对北山魔窟实施彻底清查与封堵。",
        "days": 1,
        "edition": "预告头版",
        "effect": ""
      },
      {
        "title": "治安清剿队全员未归，镇务处宣布紧急封锁北山山道",
        "body": "昨日带队进山清剿的治安队长哈兰及三名特聘专家截至今日午时仍无音讯。镇务处已宣布暂停一切官方搜救，并在山脚设立临时警示木桩；镇长证实已连夜派快马向邻郡男爵府及地区冒险者公会分部递交急报。",
        "days": 1,
        "edition": "次日头版",
        "effect": ""
      }
    ],
    "before": [
      [
        "茜拉",
        "normal",
        "好消息是，你现在正式成灰石镇头号公害了；坏消息是，镇上的治安官明天要带着全套拆迁队来抄家。"
      ],
      [
        "茜拉",
        "normal",
        "带头的是个死脑筋的圣武士，身边还跟着专拆发报器的魔契师和爱炸门的术士。把能扛的大块头和杀招都挪到深处，准备打硬仗吧。"
      ]
    ],
    "after": [
      [
        "茜拉",
        "normal",
        "连一镇治安官都折在你手里了，老板，你这破窑洞现在可算真打出名堂了！"
      ]
    ],
    "cues": {
      "entry": [
        [
          "哈兰",
          null,
          "奉镇务处之令，彻底清剿北山魔窟。今日只进不退，诸位稳住阵型。"
        ],
        [
          "薇拉",
          null,
          "墙角那些发蓝光的玩意儿归我，绝不让它们把怪物招来包夹。"
        ]
      ],
      "green.special": [
        [
          "格林",
          null,
          "锁这么死干嘛？闪开，连门带后头的家伙一块儿炸了！"
        ]
      ],
      "ben.special": [
        [
          "本",
          null,
          "这点毒烟伤不了我，继续往前压！"
        ]
      ],
      "harlan.down": [
        [
          "哈兰",
          null,
          "灰石镇……已经按不住这地方了……"
        ]
      ]
    }
  },
  {
    "name": "男爵领「铁印」讨伐队",
    "min": 1200,
    "level": 5,
    "party": [
      "gareth",
      "audrey",
      "dominic",
      "kane"
    ],
    "reports": [
      {
        "title": "男爵府特派“铁印”讨伐队抵镇，北山最终清剿明日展开",
        "body": "应本镇急报，领地男爵府与地区公会联合征调的王牌讨伐队“铁印”已于昨日傍晚抵达灰石镇。据知情人士透露，该队由领地巡境骑士加雷斯亲自领衔，随队配备高阶施法者与战地牧师，旨在明日一举拔除北山祸患。镇务处提醒，清剿期间所有平民严禁靠近北山两里之内。",
        "days": 1,
        "edition": "预告号外",
        "effect": ""
      },
      {
        "title": "“铁印”讨伐队全军覆没，男爵府正式将北山划为永久禁区",
        "body": "昨日进山执行清剿任务的“铁印”讨伐队至今音讯全无，驻守山脚的哨兵仅在深夜听见洞内传出数声法术爆响后归于死寂。男爵府已于今晨下达领地通告，正式将北山洞窟定性为不可控高危魔窟，无限期封锁北山支道，并已起草文书准备向行省与邻近主城求援。",
        "days": 1,
        "edition": "次日特刊",
        "effect": ""
      }
    ],
    "before": [
      [
        "茜拉",
        "normal",
        "啧，这片地界的男爵总算被你逼急眼了。明天来的‘铁印’讨伐队，基本就是这方圆百里能掏出来的最高规格了——双攻击的铁罐头、会砸三环大法术的法师、再加上能把死人奶活的战地牧师。"
      ],
      [
        "茜拉",
        "normal",
        "要是明天被他们端掉宝库，你直接打包跟我回帝…….深渊还债；要是能把这帮男爵的心头肉也永远留在洞里……呵，这片灰石镇周边，往后可就真没人敢拿你当软柿子捏了。压箱底的钱别省着，全砸防线上吧！"
      ]
    ],
    "after": [
      [
        "茜拉",
        "normal",
        "哇哦……真让你把男爵手底下的王牌都给吃干抹净了？行啊老板，当初连门都修不起的破产魔王，现在居然逼得一整片领地竖起禁区牌子了。"
      ],
      [
        "茜拉",
        "normal",
        "听说男爵已经急着往外地主城发求援信，过阵子，真正从大城市来的狠角色怕是要成群结队找上门喽。"
      ],
      [
        "茜拉",
        "smile",
        "不过那是明天的麻烦事啦。今晚先数数扒下来的战利品吧——当然，别忘了下周还是照常收利息哦，大老板~"
      ]
    ],
    "cues": {
      "entry": [
        [
          "加雷斯",
          null,
          "连一镇治安官都折在里头，看来不是寻常魔窟。列阵，全员按清剿高危巢穴的规矩打。"
        ],
        [
          "奥黛丽",
          null,
          "三环法术已经备好，前排把那些大块头顶住，别让它们近我的身。"
        ]
      ],
      "kane.special": [
        [
          "凯恩",
          null,
          "防线再密也有缝，门和机关交给我，你们牵制住主力。"
        ]
      ],
      "dominic.special": [
        [
          "多米尼克",
          null,
          "别乱了阵脚，只要我还站着，谁也死不了！"
        ]
      ],
      "gareth.contact": [
        [
          "加雷斯",
          null,
          "终于冒出像样的大家伙了，都退半步，我来劈开它！"
        ]
      ],
      "gareth.down": [
        [
          "加雷斯",
          null,
          "居然连我们也交代在这儿……男爵大人，北山道……必须彻底封死了……"
        ]
      ]
    }
  }
];
  const biographies = {
  "vivian": [
    "薇薇安·冯·布兰德",
    "所属于布兰德男爵家族。维尔兰人。",
    "邻郡领主奥古斯特·布兰德男爵的次女。布兰德家素以军功立世，其长兄在霜河战争中阵亡后，男爵愈发执着于以政治联姻维系家势，遂将年仅十七岁的薇薇安定于年底嫁入行省总督府。自幼随父兄习剑的薇薇安对此极度抵触，私下坚信唯有亲手立下战功，方能证明自己具备继承领地的资格。她在管家疏忽之际盗出家族武库中王都名匠锻造的礼仪重甲与佩剑，独自潜逃至北方的灰石镇，试图以清剿传闻中的北山魔窟作为扬名之始。"
  ],
  "toby": [
    "托比·米勒",
    "所属于瓦卢瓦术法学院·奥斯特莱因分院。萨利安人。",
    "萨利安丝绸商人的庶子，因展露施法天赋而被家族出资送入奥斯特莱因分院求学。其人天资平庸却虚荣心极重，为跻身学院内的贵族子弟圈子，常年借贷挥霍，欠下巨额学费与赌债。在得知导师准备于月末清点私藏库房、而自己挪用公款一事即将败露后，托比孤注一掷窃走了导师用于防身的高阶法术卷轴，连夜逃往偏僻的灰石镇，企图借卷轴之威在北山遗迹中捞取一笔足以平账的横财。"
  ],
  "jack": [
    "“黑鸦”杰克·霍克",
    "无所属。诺尔德人。",
    "原凯尔旧公国“黑鸦斥候营”的幸存兵士。霜河战争期间，他曾率小队在暴雪中潜伏七昼夜，成功引导旧公国弓手伏击了维尔兰辎重队，也因此被王军悬赏多年。公国覆灭后，杰克借大赦令隐姓埋名迁居灰石镇，靠猎捕山兽与接取私活度日。战后长期的失意令他沉溺于橡木桶酒馆的牌局与劣酒，最终欠下镇内地下放贷团伙无力偿还的巨债。"
  ],
  "gray": [
    "格雷",
    "所属于灰石山“无名石苦修院”。泽地人与诺尔德混血。",
    "出身于霜河沿岸的破落渔村，幼年因战火失去双亲，被深山中的隐修长老收留。他所属的灰衣苦修派本是晨曦教会的古老分支，却因公开抨击主城教区贩卖赎罪券与征缴重税而被逐出正统教籍，沦为赤脚云游的民间苦行僧。格雷以严苛的体魄苦修闻名北境，常年徒步往返于矿区与荒村之间，为无力延医的贫民驱邪治病。"
  ],
  "victor": [
    "维克托·莫雷尔",
    "无所属。萨利安人。",
    "曾任萨利安城邦工程行会的高级制图官，参与编纂过享誉南方的《北方古道与防御工事图志》。五年前，因揭发同僚在城防修缮预算中虚报石料，反被行会高层以“泄露机密图纸”的罪名除名并吊销执照。此后维克托游走于各大边境遗迹，凭精湛的开锁、拆械技艺与精准的测绘能力，专门绘制高危地牢的内部平面图高价售予富商与冒险公会。"
  ],
  "roland": [
    "罗兰·德·维尔",
    "所属于晨曦正教会·白银圣言骑士团。维尔兰人。",
    "奥斯特莱因行省一名低阶骑士的幼子。其父在霜河战争中为掩护撤退战死，临终前托付教会抚养罗兰。自小在修道院长大的罗兰深受骑士宣讲与正统教义熏陶，性格刚烈纯粹，对世间的贪婪与邪祟怀有近乎偏执的憎恶。数月前，他被派往灰石镇圣光小教堂担任驻堂见习骑士，以完成晋升正式圣武士前的基层历练。眼见镇上赌风日盛、冒险者接连葬身北山而镇务处迟迟无作为，罗兰决意亲身入洞净化邪秽，以证明自己配得上白银圣徽。"
  ],
  "buck": [
    "巴克·斯通",
    "所属于“断矛”赏金班。维尔兰人。",
    "原维尔兰王国第三步兵联队军士长，曾作为先锋攻破凯尔旧公国的霜河石桥。战后因拒绝替贵族军官顶替克扣军饷的罪名，被草草勒令退役，连应得的退伍田产也遭扣押。走投无路之下，巴克在北境拉拢了几名同病相怜的底层好手组建“断矛”班，专接官方不愿出面的脏活与遗迹清扫。"
  ],
  "finn": [
    "芬恩·科尔",
    "所属于“断矛”赏金班。萨利安人。",
    "早年是奥斯特莱因锁匠行会的学徒，因擅长破解精巧机括而颇受师傅器重。二十岁那年，因盗开当地税吏保险柜替病母凑药费被捕，逃狱后一路北逃至三不管的灰石镇，被巴克收留。在“断矛”班中，芬恩负责一切撬锁、探路与估价事宜。他嘴上总挂着及时行乐的浑话，实则极度厌恶再过东躲西藏的日子。"
  ],
  "kara": [
    "卡拉·冰溪",
    "所属于“断矛”赏金班。诺尔德人。",
    "世代居住于北山林区的诺尔德猎户之女。霜河战争结束后，多恩男爵将北山南麓的大片公有林划为贵族猎场，其父因越界捕鹿被处以重罚，家产尽毁。失去生计的卡拉凭借对山林地形与陷阱的敏锐直觉加入了巴克的佣兵班。尽管她内心对维尔兰出身的巴克仍存芥蒂，但“断矛”班公平分赃的规矩让她得以按月寄钱养活山下的弟妹。"
  ],
  "martha": [
    "修女玛莎",
    "所属于“断矛”赏金班。维尔兰人。",
    "曾作为随军医护修女亲历霜河战争最惨烈的围城战，在染血的帐篷里亲手锯断过数十名年轻士兵的肢体，却眼睁睁看着后方主教以“异端余孽”为由下令焚毁投降的诺尔德伤兵营。战后玛莎自请脱离教会编制，脱下神职长袍流落边境。她与曾在战场上救过自己一命的巴克重逢后随队同行，对外宣称只为挣取银币。"
  ],
  "harlan": [
    "治安队长·哈兰·格雷",
    "所属于灰石镇镇务处。维尔兰人。",
    "原属王室轻骑兵团的资深骑官，在霜河战争中因不忍执行屠村命令而被调离主力，贬职至偏远的灰石镇担任治安官至今已有九年。虽仕途断绝，他却将此地视作余生的责任，曾亲手率领民兵击退过三股流窜山匪，在镇民与诺尔德矿工间皆享有极高威望。北山失踪案频发后，哈兰多次上书男爵府求援却石沉大海。眼见镇上青壮与过境商旅不断被贪欲吞噬，他最终说服镇商行凑齐经费，以圣武士之誓立下军令状，亲率清剿队进山封窟。"
  ],
  "vera": [
    "“黑瞳”薇拉·诺克斯",
    "受雇于灰石镇镇务处。诺尔德人。",
    "原为凯尔旧公国末代宫廷史官的女儿。王军破城之夜，她在燃烧的公国书库中为躲避搜捕坠入地下古祭坛，意外与沉眠于星界裂隙中的未知存在缔结契约，换取了洞穿暗影与魔力节点的双瞳，代价是左眼化作毫无眼白的漆黑。此后她以处理诡异委托为生，深受正教会忌惮，却因手段干脆而屡被边境官吏暗中聘用。"
  ],
  "green": [
    "“爆破手”格林·铁锤",
    "所属于灰石镇矿业商行。诺尔德人。",
    "出身于西坡铁矿的世家矿工，天生流淌着连他自己都说不清来历的炽烈火脉血统。青年时期在一次矿井塌方中，他情急之下以赤手迸发的烈焰熔断巨岩救出七名工友，从此被矿业商行高薪聘为专门处理顽石与地下通道的爆破顾问。由于北山淘金热导致大批熟练矿工旷工失踪、铁矿几近停摆，商行主事遂派格林随治安官出征，要求他不计代价将北山洞窟彻底炸塌掩埋。"
  ],
  "ben": [
    "老药师·本",
    "无所属。泽地人。",
    "霜河下游泽地部族的古老德鲁伊长老。早年因部族领地被维尔兰修筑运河淹没，他带领残存族人迁往北山脚下隐居，并在灰石镇开了间不起眼的草药铺，以低价向贫苦矿工提供药膏而获准留居。出于守护山林生态的本能，年迈的本罕见地答应了人类治安官的请求，携法杖同行入洞。"
  ],
  "gareth": [
    "巡境骑士·加雷斯·瓦尔登",
    "所属于多恩男爵府。维尔兰人。",
    "多恩男爵最倚重的直属家臣，出身寒微的雇佣步兵，凭借在霜河战争中孤身斩杀敌方两名旗官的赫赫战功破格受封骑士。战后十二年间，他统领着直属男爵府的精锐执法小队“铁印”，先后平息过三次矿区暴动与两起邪教渗透案，以冷酷果决、从不留活口著称。得知连老部下哈兰都折戟灰石镇后，加雷斯深知若让丑闻传至行省总督耳中，多恩男爵将面临失职弹劾。"
  ],
  "audrey": [
    "“破法者”奥黛丽·德·拉·克鲁瓦",
    "所属于多恩男爵府。维尔兰人。",
    "王都皇家术法学院的优等毕业生，曾著有论文《论三环塑能法术在狭小工事中的破阵效能》，一度被视为宫廷首席法师的热门人选。然而三年前因在朝堂派系倾轧中站错阵营，被政敌排挤出王都，外放至偏僻的奥斯特莱因行省充任地方领主顾问。心高气傲的奥黛丽将此次讨伐视作重返权力中心的阶梯——只要能亲手平定这座令地方束手无策的诡异魔窟并提交详尽报告，她便有筹码向王都军务部申请调回。"
  ],
  "dominic": [
    "战地司祭·多米尼克",
    "所属于晨曦正教会·奥斯特莱因大教堂。维尔兰人。",
    "大教堂强硬派主教的心腹干将，坚决主张以铁腕武力清除北境一切异端与未登记的魔物巢穴。在霜河战争中，他曾作为随军司祭多次亲赴前线，以高阶神术硬生生顶住溃退的防线，被士兵私下敬畏地称为“铁甲司祭”。在收到异端魔窟蔓延的急函后，多米尼克主动请缨随“铁印”队出征，意图在查明魔窟底细的同时，顺势强化教会在多恩男爵领内的驻军话语权。"
  ],
  "kane": [
    "“影刃”凯恩",
    "所属于多恩男爵府。诺尔德人。",
    "原凯尔旧公国情报网的基层暗探，在霜河战争末期看清大势已去，亲手向维尔兰王军献出了旧公国主城的暗渠图纸，以此换取全族免死与多恩男爵的庇护。虽被绝大多数诺尔德同胞唾骂为叛徒，凯恩本人却对此嗤之以鼻，信奉唯有活下来的人才有资格谈论尊严。"
  ]
};
  const defeat = {
  "lines": [
    [
      "茜拉",
      "normal",
      "防线全毁、宝库见底，洞口马上就要被他们彻底封死。没了产出的破地牢，银行可不会继续给你放宽限——走吧老板，收拾收拾跟我回深渊搬砖抵债去。"
    ]
  ],
  "text": "讨伐小队彻底击穿了你的防线，洗劫宝库并封死了整座北山洞窟。失去据点与收入来源后，深渊银行迅速终止了你的所有赊账宽限。你被茜拉押回深渊底层，开始了遥遥无期的抵债苦役。"
};

  const cards = {
    buck: {base:"fighter",level:3,ac:19,fixedHp:31,abilities:[16,12,16,10,13,8],temp:2,potions:1,
      styleDamage:0,secondWind:2,surge:true,champion:true,gearText:"链甲、盾牌、长剑、战斧、标枪、治疗药水",
      features:["防御、武器精通（长剑／战斧／标枪）","回气 ×2、战术头脑、动作如潮","强化重击（19–20）、卓越运动员"]},
    finn: {base:"rogue",level:3,ac:15,fixedHp:24,abilities:[8,17,14,14,12,10],temp:2,door:.22,disarm:90,lootSeconds:.65,fastHands:true,
      gearText:"镶钉皮甲、短剑、匕首、盗贼工具",
      features:["巧手与隐匿专精、盗贼黑话、武器精通","偷袭 2d6、灵巧动作、稳定瞄准","快手、二楼行家"]},
    kara: {base:"ranger",level:3,ac:15,fixedHp:28,abilities:[10,17,14,8,14,12],temp:2,detect:95,passive:16,hunter:true,backline:true,
      mastery:"slow",spellAbility:"wis",slots:[3],prepared:["entangle","cure-wounds","alarm","speak-with-animals","hunters-mark"],
      gearText:"镶钉皮甲、长弓、短剑、自然法器",
      features:["射术、武器精通（长弓／短剑）","熟练探索者（察觉专精）、宿敌（猎人印记 ×2）","猎人学识、巨像屠戮者"]},
    martha: {base:"cleric",level:3,ac:17,fixedHp:24,abilities:[10,12,14,8,17,14],temp:2,life:true,
      slots:[4,2],prepared:["guiding-bolt","healing-word","sanctuary","command","shield-of-faith","warding-bond","aid","bless","cure-wounds","lesser-restoration"],
      gearText:"胸甲、盾牌、硬头锤、圣徽、白金戒指 ×2",
      features:["神圣职分（奇术士）","引导神力 ×2（神力火花／驱散不死／维持生命 15 HP）","生命门徒"]},
    harlan: {base:"paladin",level:4,ac:20,fixedHp:36,abilities:[16,10,14,8,13,16],potions:1,morale:true,glory:true,
      spellAbility:"cha",slots:[3],prepared:["guiding-bolt","heroism","bless","command","shield-of-faith","cure-wounds","protection-from-evil-and-good","divine-smite"],
      gearText:"链甲、盾牌 +1、长剑、标枪、圣徽、治疗药水",
      features:["防御、武器精通（长剑／标枪）、圣疗 20 HP","至圣斩首次免费、引导神力 ×2","神圣感知、激励斩、无双运动员、荣耀之誓法术"]},
    vera: {base:"warlock",level:4,ac:14,fixedHp:31,abilities:[8,14,14,10,12,18],potions:1,magicSpell:1,pact:true,
      slots:[0,2],offense:["dissonant-whispers","tashas-hideous-laughter"],prepared:["misty-step","darkness","armor-of-agathys","hellish-rebuke","hold-person","detect-thoughts","dissonant-whispers","phantasmal-force","tashas-hideous-laughter"],
      gearText:"镶钉皮甲、契约守护权杖 +1、治疗药水",
      features:["契约魔法（2 个二环位）、魔法巧计、法术狙击手","魔能祈唤：魔鬼视界、痛苦魔爆、魔能心智","觉醒心灵、灵能法术、魔法学徒：火焰箭／冷冻射线／侦测魔法"]},
    green: {base:"sorcerer",level:4,ac:16,fixedHp:30,abilities:[8,14,14,10,12,19],potions:1,magicSpell:1,
      slots:[4,3],offense:["shatter","scorching-ray","burning-hands"],prepared:["shield","burning-hands","thunderwave","shatter","scorching-ray","misty-step","mirror-image","alter-self","chromatic-orb","command","dragons-breath"],
      gearText:"血源瓶 +1、匕首、治疗药水",
      features:["先天术法 ×2、魔力泉涌 4 点","谨慎法术、强化法术","龙族韧性、龙族术法"]},
    ben: {base:"druid",level:4,ac:18,fixedHp:31,abilities:[10,14,14,8,18,12],potions:1,magicSpell:1,poisonImmune:true,land:true,
      slots:[4,3],offense:["spike-growth","entangle","animal-friendship"],prepared:["animal-friendship","entangle","healing-word","cure-wounds","spike-growth","gust-of-wind","protection-from-poison","misty-step","shocking-grasp","sleep","speak-with-animals"],
      gearText:"胸甲、盾牌、月镰 +1、防毒护符、治疗药水",
      features:["德鲁伊语、原初职分（守卫）、战法师","荒野形态 ×2、荒野伙伴、温带结社法术","大地之援、防毒护符（毒素与中毒免疫）"]},
    gareth: {base:"fighter",level:5,ac:21,fixedHp:44,abilities:[18,14,14,10,12,8],potions:2,magicHit:2,
      secondWind:3,surge:true,battleMaster:true,styleDamage:0,gearText:"半身板甲 +1、盾牌、长剑 +2、标枪、战斧、短剑、高等治疗药水 ×2",
      features:["防御、武器精通（四项）、挥砍者","回气 ×3、战术头脑、动作如潮、额外攻击、战术换位","战学门生、卓越战技（d8 ×4）：绊摔／精准／诱敌换位"]},
    audrey: {base:"mage",level:5,ac:12,fixedHp:32,abilities:[8,14,14,19,12,10],potions:2,magicSpell:2,abjurer:true,
      slots:[4,3,2],offense:["fireball","web","magic-missile"],prepared:["mage-armor","shield","magic-missile","misty-step","mirror-image","web","fireball","counterspell","dispel-magic"],
      gearText:"奥法秘典 +2、法术材料包、匕首、高等治疗药水 ×2",
      features:["仪式专家、奥术回想、牢记法术","防护学者、防护结界（14 HP）","法师护甲、护盾术、法术反制"]},
    dominic: {base:"cleric",level:5,ac:21,fixedHp:43,abilities:[15,10,13,8,18,12],potions:2,magicSpell:1,life:true,
      slots:[4,3,2],offense:["spirit-guardians","guiding-bolt"],prepared:["aid","bless","cure-wounds","lesser-restoration","mass-healing-word","revivify","healing-word","sanctuary","command","shield-of-faith","guiding-bolt","spirit-guardians","dispel-magic","warding-bond","protection-from-energy"],
      gearText:"板甲 +1、盾牌、硬头锤、虔诚护符 +1、300 GP 钻石、白金戒指 ×2、高等治疗药水 ×2",
      features:["神圣职分（保护者）、健壮、战法师","引导神力 ×2，护符另有 1 次；维持生命 25 HP","生命门徒、灼烧不死、群体治愈真言、回生术"]},
    kane: {base:"rogue",level:5,ac:17,fixedHp:38,abilities:[8,18,14,14,12,10],potions:2,magicHit:1,
      door:.14,disarm:95,lootSeconds:.45,fastHands:true,uncanny:true,dice:[1,8,0],attack:"刺剑（Rapier）",
      gearText:"镶钉皮甲 +1、刺剑 +1、短弓、匕首、盗贼工具、毒药工具、高等治疗药水 ×2",
      features:["巧手与隐匿专精、盗贼黑话、潜行者、武器精通","偷袭 3d6、稳定瞄准、灵巧动作、快手、二楼行家","直觉闪避、诡诈打击（下毒／摔绊／撤步）"]}
  };

  const articles = {};
  chapters.forEach((chapter, index) => {
    chapter.reports.forEach((article, event) => {
      articles[articleId(index, event)] = article;
    });
  });

  function articleId(index, event) {
    return "mainline" + index + (event ? "Victory" : "Warning");
  }

  function fresh() {
    return {wins:[0,0,0],next:0,scenes:[]};
  }

  function enqueue(state, lines, news = null) {
    if (lines?.length) state.scenes.push({lines,news,line:0});
  }

  function record(state, raid) {
    const attraction = raid.startAttraction ?? raid.startTreasure;
    if (!Number.isFinite(attraction) || raid.stolen || !(raid.killed === raid.size ||
        raid.engaged && raid.escaped + raid.killed === raid.size)) return;
    chapters.forEach((chapter,index) => {
      if (attraction >= chapter.min) state.wins[index] = Math.min(4,state.wins[index]+1);
    });
  }

  return {chapters,biographies,cards,defeat,articles,articleId,fresh,enqueue,record};
})();
