const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname,'../minigames/dungeon-keeper');
const context = vm.createContext({structuredClone,console});
for (const [,file] of fs.readFileSync(path.join(root,'index.html'),'utf8').matchAll(/<script defer src="([^"?]+)/g)) {
  if (!['game.js','audio.js'].includes(file)) {
    vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});
  }
}
const {Dungeon,DATA,CAMPAIGN} = vm.runInContext('({Dungeon,DATA,CAMPAIGN})',context);
const campaign = () => new Dungeon(()=>{},false,null,true);

{
  const d = campaign();
  d.campaign.stage = 'start';
  const startGold = d.gold;
  assert.match(d.startRaid(),/先部署/);
  assert.equal(d.change('goblin',d.cell(7,7)),null);
  assert.equal(d.change('goblin',d.cell(8,8)),null);
  assert.equal(d.change('goblin',d.cell(9,9)),null);
  assert.match(d.startRaid(),/箭雨机关/);
  assert.equal(d.change('arrows',d.cell(7,8)),null);
  d.undo();
  assert.match(d.startRaid(),/箭雨机关/,'undo restores the deployment gate');
  d.placements.push({type:'arrows',gift:true,cell:DATA.entrance});
  assert.match(d.startRaid(),/箭雨机关/,'illegal gift placements do not count');
  d.placements.pop();
  assert.equal(d.change('arrows',d.cell(7,8)),null);
  assert(d.giftsPlaced());
  assert.equal(d.gold,startGold);
  const treasure = d.treasure;
  assert.equal(d.startRaid(),undefined);
  assert.equal(d.campaign.stage,'battle');
  assert.match(d.repay(10),/首战结算后/);

  d.gold += 24;
  d.vaults[0].value -= 9;
  Object.assign(d.raid,{killed:1,escaped:1,earned:24,stolen:9});
  const resumed = new Dungeon(()=>{},false,structuredClone(d.snapshot()));
  resumed.endRaid();
  assert.equal(resumed.raidDay,1);
  assert.equal(resumed.total.raids,0);
  assert.equal(resumed.campaign.stage,'retry');
  assert.equal(resumed.gold,startGold);
  assert.equal(resumed.treasure,treasure);
  assert(resumed.giftsPlaced() && CAMPAIGN.valid(resumed.campaign));

  resumed.campaign.stage = 'start';
  resumed.startRaid();
  Object.assign(resumed.raid,{escaped:2});
  resumed.endRaid();
  assert.equal(resumed.campaign.stage,'retry','no-bounty retreat does not complete the tutorial');

  resumed.campaign.stage = 'start';
  resumed.startRaid();
  Object.assign(resumed.raid,{killed:1,escaped:1,earned:24});
  resumed.gold += 24;
  resumed.endRaid();
  assert.equal(resumed.raidDay,2);
  assert.equal(resumed.campaign.stage,'report');
  assert.equal(resumed.total.raids,1);
  assert.equal(resumed.gold,startGold+24);
}

for (const [x,y,stage,cue] of [[8,8,'rewardPlacedNear','真摆这么靠前'],[15,6,'rewardPlaced','藏得够阴险']]) {
  const d = campaign();
  d.total.raids = 7;
  d.grantRecruitReward(1);
  d.campaign.stage = 'rewardDeploy';
  const gold = d.gold;
  assert.equal(d.change(CAMPAIGN.rewardMonster,d.cell(x,y)),null);
  assert.equal(d.campaign.stage,stage);
  assert.equal(d.campaign.line,0);
  assert.equal(d.gold,gold);
  assert(CAMPAIGN.valid(d.campaign));
  assert(CAMPAIGN.scenes[stage][0][2].includes(cue));
}
for (const stage of ['reward','rewardLate']) {
  assert.deepEqual(Array.from(CAMPAIGN.scenes[stage].slice(-3),line=>line[2]),[
    '不过先别急着往大门口塞——这种**狠角色**可不能直接摆在刚进门的地方。',
    '你想啊，外头来的大多是些胆小的菜鸟，一进门就撞见这么个大块头，还没挨揍就吓得掉头跑路了，咱们上哪儿扒金币去？',
    '得把它**往深处藏**，或者摆在**宝库必经的后半段**。等那帮贪心鬼钻到半道、甚至摸着点甜头，觉得‘来都来了’的时候再亮出来——到那会儿，他们咬着牙也得硬着头皮往上冲！'
  ]);
}

console.log('PASS: opening deployment gate, retry and save recovery, victory progression, and both recruitment tutorial branches.');
