"use strict";

const WORLD = (() => {
  const width = 40;
  const stride = 40;
  const height = stride * 3;
  const dimensions = [[27, 17], [32, 22], [36, 26], [40, 30]];
  const expansion = [120, 220, 360];
  const floors = [0, 650, 1100];
  const capacity = [
    [4,0,0,5], [6,0,0,7], [8,0,0,9], [10,1,0,12], [12,2,0,15],
    [15,3,0,18], [18,4,1,22], [22,5,2,26], [26,6,3,31], [30,8,4,36]
  ];
  const populationCost = [75, 115, 175, 255, 360, 490, 650, 820, 1050];
  const labels = ["普通", "大型", "巨型", "陷阱"];
  const monsterPacks = {
    kuo: { name: "寇涛组合包", cost: 100, members: ["kuo","kuoWhip","kuoMonitor","kuoPriest"] },
    lizard: { name: "蜥蜴组合包", cost: 150, members: ["giantLizard","lizardScout","lizardGeomancer","lizardSovereign"] },
    giant: { name: "初级巨人组合包", cost: 250, members: ["ogre","hillGiant","stoneGiant"] },
    whiteDragon: { name: "初级白龙组合包", cost: 400, members: ["whiteWyrmling","youngWhite"] },
    dragon: { name: "红龙组合包", cost: 400, members: ["redWyrmling","youngRed"], prologueOnly: true }
  };
  const trapPacks = {
    basic: { name: "基础陷阱组合", cost: 0, upgrade: [65,140], members: ["arrows","flame","rocks","mist"] },
    mechanical: { name: "机械机关组合包", cost: 90, upgrade: [75,150], members: ["net","needle","pit"] },
    magic: { name: "魔法机关组合包", cost: 155, upgrade: [105,190], members: ["frostRune","stormRune"] },
    artillery: { name: "炮台组合包", cost: 260, upgrade: [145,250], members: ["ballista","arcaneTurret","heavyTurret"] }
  };
  const packFor = (packs, key) => Object.keys(packs).find(id => packs[id].members.includes(key));
  const fresh = () => ({ floors: [0], stairs: [], population: 0, owned: [], trapRanks: {}, dragonPacksVersion: 1 });
  const floorOf = cell => Math.floor(cell / (width * stride));
  const rowFloor = y => Math.floor(y / stride);
  const walkable = tile => tile === 1 || tile === 2 || tile === 6;
  const retiredTiles = new Map([[3,0],[4,1],[5,1]]);
  const retiredMonsters = new Map([
    ["crawler", { cost:34, unlock:100 }],
    ["sentinel", { cost:50, unlock:180 }],
    ["spore", { cost:46, unlock:145 }]
  ]);

  function restoreRetiredContent(state) {
    const refund = state.campaign?.unlocked?.reduce((gold,type) => gold + (retiredMonsters.get(type)?.unlock ?? 0), 0);
    if (refund) state.campaign.unlocked = state.campaign.unlocked.filter(type => !retiredMonsters.has(type));
    for (const layout of [state, ...state.history ?? []]) {
      if (Array.isArray(layout.tiles)) layout.tiles = layout.tiles.map(tile => retiredTiles.get(tile) ?? tile);
      if (!Array.isArray(layout.placements)) continue;
      const kept = [];
      let gold = refund ?? 0;
      for (const placement of layout.placements) {
        const retired = retiredMonsters.get(placement.type);
        if (!retired) kept.push(placement);
        else if (state.campaign && !placement.gift && !placement.relief) gold += retired.cost;
      }
      layout.placements = kept;
      if (gold && Number.isFinite(layout.gold)) layout.gold += gold;
    }
    const search = state.raid?.search;
    if (Array.isArray(search?.tiles)) search.tiles = search.tiles.map(tile => retiredTiles.get(tile) ?? tile);
    const removed = new Set(state.units?.filter(unit => unit.faction === "monsters" &&
      retiredMonsters.has(unit.type)).map(unit => unit.id));
    if (!removed.size) return state;
    const interrupted = new Set();
    state.units = state.units.filter(unit => !removed.has(unit.id));
    if (state.shots) state.shots = state.shots.filter(shot => {
      if (!removed.has(shot.source) && !removed.has(shot.target)) return true;
      interrupted.add(shot.source);
      return false;
    });
    for (const unit of state.units) {
      if (interrupted.has(unit.id) && unit.combo?.waiting) delete unit.combo;
    }
    if (state.contacts) state.contacts = state.contacts.filter(([id]) => !removed.has(id));
    return state;
  }

  // Version 2 saves from the original 27×17 board retain their positions in floor one.
  function migrate(snapshot) {
    if (!snapshot) return snapshot;
    if (snapshot.progress && snapshot.progress.dragonPacksVersion !== 1) {
      snapshot = structuredClone(snapshot);
      snapshot.progress.dragonPacksVersion = 1;
      if (snapshot.progress.owned?.includes('dragon') && !snapshot.progress.owned.includes('whiteDragon')) {
        snapshot.progress.owned.push('whiteDragon');
      }
    }
    if (snapshot.tiles?.length !== 27 * 17) {
      const outdated = layout => layout.tiles?.some?.(tile => retiredTiles.has(tile)) ||
        layout.placements?.some?.(entry => retiredMonsters.has(entry.type));
      if (!outdated(snapshot) && !snapshot.history?.some(outdated) &&
          !outdated(snapshot.raid?.search ?? {}) &&
          !snapshot.campaign?.unlocked?.some(type => retiredMonsters.has(type)) &&
          !snapshot.units?.some(unit => unit.faction === "monsters" && retiredMonsters.has(unit.type))) return snapshot;
      return restoreRetiredContent(structuredClone(snapshot));
    }
    const state = structuredClone(snapshot);
    const convert = cell => Number.isInteger(cell) && cell >= 0 ? Math.floor(cell / 27) * width + cell % 27 : cell;
    const board = (values, fill) => {
      const tiles = Array(width * height).fill(fill);
      values?.forEach((value, cell) => { tiles[convert(cell)] = value; });
      return tiles;
    };
    const positions = list => list?.forEach(entry => {
      entry.cell = convert(entry.cell);
      if (entry.patrol) entry.patrol = entry.patrol.map(convert);
    });
    const layout = saved => {
      saved.tiles = board(saved.tiles, 0);
      positions(saved.vaults);
      positions(saved.placements);
      saved.rooms?.forEach(room => { room.cells = room.cells.map(convert); });
    };
    layout(state);
    state.history?.forEach(layout);
    positions(state.trapStates);
    state.units?.forEach(unit => {
      unit.home = convert(unit.home);
      if (unit.step) unit.step.cell = convert(unit.step.cell);
      if (unit.nimbleMove) unit.nimbleMove.cell = convert(unit.nimbleMove.cell);
      for (const key of ["patrol","knownTraps"]) if (unit[key]) unit[key] = unit[key].map(convert);
      unit.loot?.forEach(item => { item.source = convert(item.source); });
    });
    if (state.raid?.search) {
      const raid = state.raid;
      if (raid.breachedDoors) raid.breachedDoors = raid.breachedDoors.map(convert);
      if (raid.disabledRelays) raid.disabledRelays = raid.disabledRelays.map(convert);
      const search = raid.search;
      search.tiles = board(search.tiles, 0);
      search.checked = board(search.checked, false);
      search.vaults = search.vaults?.map(convert);
      search.goal = convert(search.goal);
      if (search.illusion) search.illusion.cell = convert(search.illusion.cell);
      positions(search.drops);
      search.drops?.forEach(drop => drop.loot.forEach(item => { item.source = convert(item.source); }));
    }
    return restoreRetiredContent(state);
  }

  function valid(progress) {
    return progress == null || (Array.isArray(progress.floors) && progress.floors.length >= 1 &&
      progress.floors.length <= 3 && progress.floors.every((rank, i) => Number.isInteger(rank) && rank >= 0 && rank <= 3 &&
        (i === progress.floors.length - 1 || rank === 3)) &&
      Array.isArray(progress.stairs) && progress.stairs.length === progress.floors.length - 1 &&
      progress.stairs.every((pair, i) => Array.isArray(pair) && pair.length === 2 &&
        pair.every((cell, j) => Number.isInteger(cell) && floorOf(cell) === i + j && cell % width > 0)) &&
      Number.isInteger(progress.population) && progress.population >= 0 && progress.population < capacity.length &&
      Array.isArray(progress.owned) && progress.owned.every(id => Object.hasOwn(monsterPacks, id) || Object.hasOwn(trapPacks, id)) &&
      progress.trapRanks && Object.entries(progress.trapRanks).every(([id, n]) =>
        Object.hasOwn(trapPacks, id) && Number.isInteger(n) && n >= 1 && n <= 3));
  }

  return { width, stride, height, dimensions, expansion, floors, capacity, populationCost, labels, monsterPacks,
    trapPacks, packFor, fresh, floorOf, rowFloor, walkable, migrate, valid };
})();
