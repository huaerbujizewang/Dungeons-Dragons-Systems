"use strict";

const fiveFootReach = 5 / DATA.feetPerTile + 1e-8;
const deploymentTiles = 8;
const turretTiles = 16;
const roomTurretCap = 3;
const threatBudget = [50,100,200,400,500,1100];
const advancedThreatBudget = [1400,1700,2100,2600,3100,4100,4700,5400,6200,7800,9800,11700,14200,17200,22000];
const breakableTraps = new Set(["net","pit","arrows","rocks","flame","mist","needle","frostRune","stormRune"]);
const trapClues = new Set(["net","pit","arrows","needle"]);
const isDragonBreath = power => power.shape === "cone" && ["火焰","寒冷"].includes(power.damageType);

class Dungeon {
  constructor(onEvent, sandbox = false, snapshot = null, newCampaign = false, difficulty = "easy") {
    this.onEvent = onEvent;
    this.sandbox = sandbox;
    Object.assign(this, structuredClone(DATA.start), {
      units: [], trapStates: [], pending: [], effects: [], shots: [], history: [], log: [],
      raid: null, lastRaid: null, clock: 0, nextId: 1
    });
    snapshot = WORLD.migrate(snapshot);
    if (snapshot) Object.assign(this, snapshot);
    this.mechanisms ??= MECHANISMS.empty();
    if (!BATTLE_ANALYSIS.valid(this.lastAnalysis)) delete this.lastAnalysis;
    this.difficulty = this.difficulty ?? difficulty;
    if (!Object.hasOwn(DATA.difficulties,this.difficulty)) this.difficulty = "easy";
    this.progress ??= WORLD.fresh();
    this.specialRoster ??= {};
    this.specialWait ??= {};
    this.newsQueue ??= [];
    this.expeditionDay ??= this.total.raids + 1;
    if (this.total.captured || this.lastRaid?.captured) {
      delete this.total.captured;
      if (this.lastRaid) delete this.lastRaid.captured;
      for (const entry of this.log) entry.text = entry.text.replace(/，被俘 \d+ 人(?=。守军与机关已恢复。)/, "");
    }
    this.encounterSeed ??= Math.floor(Math.random() * 4294967296);
    if (newCampaign) {
      this.gold = 100;
      this.placements = [];
      this.campaign = CAMPAIGN.create();
    }
    if (this.campaign) this.campaign.mainline ??= MAINLINE.fresh();
    if (this.campaign?.collection?.week === 1 && this.campaign.collection.phase === "paid") {
      this.grantRecruitReward(1);
      delete this.campaign.collection;
    }
    this.guardFloor = null;
    this.movement = new WeakMap();
    this.finishTargets = new Map();
    this.safetyWake = new WeakMap();
    this.checkFinishingAt = 0;
    this.contacts = new Map(snapshot?.contacts);
    this.visibleCells = new Set();
    this.rooms ??= DATA.starterRooms(this.tiles);
    this.nextRoomId ??= Math.max(0, ...this.rooms.map(room => room.id)) + 1;
    this.normalizeRooms();
    if (this.raid) {
      if (!this.raid.mechanisms) {
        MECHANISMS.initialize(this);
        for (const cell of this.raid.breachedDoors ?? []) {
          const door=MECHANISMS.door(this,cell);
          if (door) Object.assign(door,{hp:0,broken:true,open:true});
        }
        for (const [cell,hp] of Object.entries(this.raid.doorHp ?? {})) {
          const door=MECHANISMS.door(this,cell);
          if (door && !door.broken && Number.isFinite(hp) && hp>0) door.hp=Math.min(door.hp,hp);
        }
      }
      for (const [cell,attempt] of Object.entries(this.raid.mechanisms.escapeBreaches ?? {})) {
        if (!attempt?.attackStarted) delete this.raid.mechanisms.escapeBreaches[cell];
      }
      for (const [cell,job] of Object.entries(this.raid.mechanisms.breachJobs ?? {})) {
        if (!job || typeof job!=="object") delete this.raid.mechanisms.breachJobs[cell];
        else if (!job.weaponAttacks) Object.assign(job,{started:this.clock,weaponAttacks:true});
      }
      if (this.units.some(unit => this.downed(unit))) delete this.raid.finishedAt;
      if (this.raid.boss == null) this.clearSpeech();
      else this.restoreBossBubbles();
      this.raid.search.planAt = 0;
      this.raid.search.observeAt = 0;
      for (const unit of this.units) {
        if (unit.vexTarget != null && unit.vexUntil > this.clock && !unit.vex) {
          unit.vex = { [unit.vexTarget]: unit.vexUntil };
        }
        if (this.openingDay && unit.faction === "raiders" && DATA.openingParty.party.includes(unit.type)) {
          const hp = this.unitStats(unit.faction,unit.type,unit.level).hp;
          if (unit.maxHp > hp) {
            if (unit.hp > 0) unit.hp = Math.max(1,unit.hp - (unit.maxHp - hp));
            unit.maxHp = hp;
          }
        }
        if (unit.swing && unit.hp > 0) this.showSwing(unit);
        if (unit.faction !== "monsters" || unit.hp <= 0) continue;
        if (this.entryProtected(unit.home)) unit.hp = 0;
        else if (this.entryProtected(this.cellAt(unit.x, unit.y))) {
          Object.assign(unit, this.point(unit.home), { step: null, target: null });
        }
      }
    }
  }

  roomAt(cell) {
    return this.roomIndex.get(cell);
  }

  closedRoomAt(cell) {
    const room = this.roomAt(cell);
    return room?.enclosed ? room : null;
  }

  roomBoundary(cells) {
    const interior = new Set(cells);
    const openings = new Set();
    const doors = new Set();
    for (const cell of cells) {
      for (const neighbor of this.adjacent(cell)) {
        if (interior.has(neighbor)) continue;
        if (WORLD.walkable(this.tiles[neighbor]) && this.tiles[neighbor] !== 2) openings.add(neighbor);
        if (this.tiles[neighbor] === 2 && this.adjacent(neighbor).some(cell =>
          WORLD.walkable(this.tiles[cell]) && this.tiles[cell] !== 2 && !interior.has(cell))) doors.add(neighbor);
      }
    }
    return { enclosed: openings.size === 0 && doors.size > 0, openings: [...openings], doors: [...doors] };
  }

  normalizeRooms() {
    const distinct = new Set();
    const rooms = [];
    let roomNumber = 1;
    for (const room of this.rooms) {
      const automatic = room.automatic ?? /^房间 \d+(?: · \d+)*$/.test(room.name);
      const unvisited = new Set(room.cells.filter(cell => WORLD.walkable(this.tiles[cell]) && this.tiles[cell] !== 2 && !distinct.has(cell)));
      let part = 0;
      while (unvisited.size) {
        const first = unvisited.values().next().value;
        const cells = [first];
        unvisited.delete(first);
        for (let index = 0; index < cells.length; index++) {
          const cell = cells[index];
          distinct.add(cell);
          for (const edge of this.adjacent(cell)) {
            if (unvisited.delete(edge)) cells.push(edge);
          }
        }
        rooms.push({
          id: part ? this.nextRoomId++ : room.id,
          name: automatic ? "房间 " + roomNumber++ : part ? room.name.slice(0, 14) + " · " + (part + 1) : room.name,
          automatic, cells, ...this.roomBoundary(cells)
        });
        part++;
      }
    }
    this.rooms = rooms;
    this.roomIndex = new Map(rooms.flatMap(room => room.cells.map(cell => [cell, room])));
  }

  planCells(area) {
    const cells = [];
    for (let y = area.top; y <= area.bottom; y++) {
      for (let x = area.left; x <= area.right; x++) {
        const cell = this.cell(x, y);
        if (WORLD.walkable(this.tiles[cell]) && this.tiles[cell] !== 2) cells.push(cell);
      }
    }
    if (!cells.length) return false;
    const planned = new Set(cells);
    for (const room of this.rooms) room.cells = room.cells.filter(cell => !planned.has(cell));
    const id = this.nextRoomId++;
    this.rooms.push({ id, name: "房间 " + id, automatic:true, cells });
    return true;
  }

  editRoom(id, name) {
    if (this.campaign?.collection) return "请先处理当前账单。";
    if (this.raid) return "探险期间不可改建。";
    const room = this.rooms.find(entry => entry.id === id);
    if (!room) return "找不到这间房。";
    const old = this.buildingState();
    if (name === null) this.rooms = this.rooms.filter(entry => entry.id !== id);
    else {
      const label = name.trim();
      if (!label || label.length > 18) return "房间名称需要 1 至 18 个字。";
      if (label === room.name) return null;
      room.name = label;
      room.automatic = false;
    }
    this.commitBuild(old, "plan");
    return null;
  }

  hasMessyRooms() {
    if (this.rooms.some(room => /\s·\s\d+$/.test(room.name))) return true;
    if (this.rooms.filter(room => room.cells.length > 0 && room.cells.length <= 4).length >= 2) return true;
    if (this.placements.some(entry => entry.type === "relay" && !this.closedRoomAt(entry.cell))) return true;
    if (this.rooms.filter(room => room.cells.length > 0 && !room.enclosed).length >= 3) return true;
    const floorsWithRooms = new Set(this.rooms.flatMap(room => room.cells.length ? [WORLD.floorOf(room.cells[0])] : []));
    const visited = new Set();
    for (let cell = 0; cell < this.tiles.length; cell++) {
      if (!floorsWithRooms.has(WORLD.floorOf(cell)) || visited.has(cell) ||
          !WORLD.walkable(this.tiles[cell]) || this.tiles[cell] === 2 || this.roomAt(cell)) continue;
      const stack = [cell];
      visited.add(cell);
      let size = 0;
      while (stack.length) {
        const current = stack.pop();
        size++;
        for (const next of this.adjacent(current)) {
          if (!visited.has(next) && WORLD.walkable(this.tiles[next]) && this.tiles[next] !== 2 && !this.roomAt(next)) {
            visited.add(next);
            stack.push(next);
          }
        }
      }
      if (size >= 16) return true;
    }
    return false;
  }

  checkRoomTutor() {
    const state = this.campaign;
    if (!state || this.raid || this.openingDay || state.day < 2 || state.roomTutorSeen ||
        state.collection || state.mainline?.defeated ||
        !["done", "rewardDeploy", "rewardDone"].includes(state.stage)) return false;
    if (!this.hasMessyRooms()) return false;
    state.roomTutorSeen = true;
    MAINLINE.enqueue(state.mainline, CAMPAIGN.roomTutor);
    return true;
  }

  reliefAvailable() {
    return !this.sandbox && !this.giftRemaining("arrows") && this.gold < DATA.traps.arrows.cost && !this.placements.some(entry =>
      (DATA.traps[entry.type] || DATA.monsters[entry.type]) && !this.entryProtected(entry.cell));
  }

  get treasure() {
    return this.vaults.reduce((total, vault) => total + vault.value, 0);
  }

  vaultAt(cell) {
    return this.vaults.find(vault => vault.cell === cell);
  }

  cell(x, y) {
    return y * DATA.width + x;
  }

  point(cell) {
    return { x: cell % DATA.width + 0.5, y: Math.floor(cell / DATA.width) + 0.5 };
  }

  rectangle(a, b) {
    const x = [a % DATA.width, b % DATA.width].sort((first, second) => first - second);
    const y = [Math.floor(a / DATA.width), Math.floor(b / DATA.width)].sort((first, second) => first - second);
    return { left: x[0], right: x[1], top: y[0], bottom: y[1] };
  }

  cellAt(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y) ||
        x < 0 || y < 0 || x >= DATA.width || y >= DATA.height) return -1;
    return this.cell(Math.floor(x), Math.floor(y));
  }

  adjacent(cell) {
    const x = cell % DATA.width;
    const y = Math.floor(cell / DATA.width);
    const result = [];
    if (x > 0) result.push(cell - 1);
    if (x < DATA.width - 1) result.push(cell + 1);
    if (y > 0) result.push(cell - DATA.width);
    if (y < DATA.height - 1) result.push(cell + DATA.width);
    return result;
  }

  dimensions(floor) {
    return WORLD.dimensions[this.progress.floors[floor]];
  }

  stairAt(cell) {
    for (const [upper, lower] of this.progress.stairs) {
      if (upper === cell) return lower;
      if (lower === cell) return upper;
    }
    return null;
  }

  neighbors(cell, tiles = this.tiles) {
    const neighbors = this.adjacent(cell).filter(next => WORLD.walkable(tiles[next]));
    const stair = this.stairAt(cell);
    if (stair != null && WORLD.walkable(tiles[stair])) neighbors.push(stair);
    return neighbors;
  }

  groundCell(cell) {
    if (!Number.isInteger(cell) || cell < 0 || cell >= this.tiles.length) return false;
    const floor = WORLD.floorOf(cell);
    const dimensions = this.dimensions(floor);
    if (!dimensions) return false;
    const [width, height] = dimensions;
    const column = cell % WORLD.width;
    const row = Math.floor(cell / WORLD.width) % WORLD.stride;
    return column > 0 && column < width - 1 && row > 0 && row < height - 1;
  }

  monsterPackLocked(id) {
    return Boolean(WORLD.monsterPacks[id]?.prologueOnly && !this.sandbox &&
      !(this.campaign?.mainline?.next >= MAINLINE.chapters.length));
  }

  availableTool(key) {
    const mechanism = MECHANISMS.doors[key] ?? MECHANISMS.devices[key];
    if (mechanism) return (MECHANISMS.available(this,mechanism) || this.giftRemaining(key) > 0) &&
      (key!=="stoneGate" || MECHANISMS.stoneLimit(this)>0);
    const monster = WORLD.packFor(WORLD.monsterPacks, key);
    const trap = WORLD.packFor(WORLD.trapPacks, key);
    return (!monster || (!this.monsterPackLocked(monster) && this.progress.owned.includes(monster))) &&
      (!trap || trap === "basic" || this.progress.owned.includes(trap));
  }

  monsterDeployUsed(type) {
    return this.placements.filter(entry => entry.type === type).length;
  }

  capacityUsed() {
    const used = [0,0,0,0];
    for (const entry of this.placements) {
      const monster = DATA.monsters[entry.type];
      if (monster) used[monster.size === "large" ? 1 : monster.size === "huge" ? 2 : 0]++;
      else if (DATA.traps[entry.type]) used[3]++;
    }
    return used;
  }

  upgradePrice(kind, id) {
    if (kind === "expand") return WORLD.expansion[this.progress.floors[id]];
    if (kind === "floor") return id === this.progress.floors.length && this.progress.floors[id - 1] === 3 ? WORLD.floors[id] : undefined;
    if (kind === "population") return WORLD.populationCost[this.progress.population];
    if (kind === "monsterPack") return !this.monsterPackLocked(id) && !this.progress.owned.includes(id) ? WORLD.monsterPacks[id]?.cost : undefined;
    if (kind === "trapPack") return id !== "basic" && !this.progress.owned.includes(id) ? WORLD.trapPacks[id]?.cost : undefined;
    if (kind === "trapRank" && (id === "basic" || this.progress.owned.includes(id))) {
      return WORLD.trapPacks[id]?.upgrade[(this.progress.trapRanks[id] ?? 1) - 1];
    }
  }

  buyUpgrade(kind, id) {
    if (this.raid || this.campaign?.collection) return "当前不能升级。";
    if (kind === "monsterPack" && this.monsterPackLocked(id)) return "击败序章最终 Boss「铁印」讨伐队后开放红龙组合包。";
    const price = this.upgradePrice(kind, id);
    if (!Number.isSafeInteger(price)) return "此升级尚不可用或已达上限。";
    if (!this.sandbox && this.gold < price) return "金币不足。";
    if (kind === "floor") {
      const busy = new Set([...this.placements.flatMap(entry=>this.footprint(entry.cell,
        this.unitSpan(DATA.monsters[entry.type]))), ...this.vaults.map(vault => vault.cell),
        ...this.progress.stairs.flat()]);
      const upper = this.tiles.findLastIndex((tile, cell) => tile === 1 && WORLD.floorOf(cell) === id - 1 &&
        !busy.has(cell) && !this.entryProtected(cell) && this.route(DATA.entrance, cell) !== null);
      if (upper < 0) return "上一层需要一个与入口连通的空地板来安置楼梯。";
      const offset = id * WORLD.stride;
      for (let y = 5; y <= 11; y++) for (let x = 2; x <= 10; x++) this.tiles[this.cell(x, y + offset)] = 1;
      this.progress.stairs.push([upper, this.cell(3, offset + 8)]);
      this.progress.floors.push(0);
    } else if (kind === "expand") this.progress.floors[id]++;
    else if (kind === "population") this.progress.population++;
    else if (kind === "monsterPack" || kind === "trapPack") this.progress.owned.push(id);
    else this.progress.trapRanks[id] = (this.progress.trapRanks[id] ?? 1) + 1;
    if (!this.sandbox) this.gold -= price;
    this.guardFloor = null;
    this.history = [];
    this.onEvent("campaign");
    return null;
  }

  trapStats(type) {
    const base = DATA.traps[type];
    const id = WORLD.packFor(WORLD.trapPacks, type) ?? "basic";
    const rank = this.progress.trapRanks[id] ?? 1;
    const control = !base.dice?.[0];
    return { ...base, rank, dc: base.dc == null ? undefined : base.dc + (control ? rank - 1 : Number(rank === 3)),
      toHit: base.toHit == null ? undefined : base.toHit + Number(rank === 3),
      escapeDC: base.escapeDC == null ? undefined : base.escapeDC + rank - 1,
      dice: control ? base.dice : [base.dice[0], base.dice[1], base.dice[2] + rank - 1] };
  }

  entryProtected(cell) {
    if (cell < 0 || cell >= this.tiles.length) return false;
    if (WORLD.floorOf(cell) !== 0) return false;
    const x = Math.abs(cell % DATA.width - DATA.entrance % DATA.width);
    const y = Math.abs(Math.floor(cell / DATA.width) - Math.floor(DATA.entrance / DATA.width));
    return Math.max(x, y) <= DATA.entranceBuffer;
  }

  guardTerrain() {
    if (!this.guardFloor) this.guardFloor = this.tiles.map((tile, cell) => this.entryProtected(cell) ? 0 : tile);
    return this.guardFloor;
  }

  route(from, to, occupied = null, tiles = this.tiles, unit = null, exclude = null) {
    if (from === to) return [];
    if (!WORLD.walkable(tiles[from]) || !WORLD.walkable(tiles[to])) return null;
    for (const { cell, previous } of this.reachableCells(from,occupied,tiles,unit,to,exclude)) {
      if (cell !== to) continue;
      const path = [];
      for (let step = to; step !== from; step = previous[step]) path.push(step);
      return path.reverse();
    }
    return null;
  }

  *reachableCells(from, occupied, tiles, unit, destination = null, exclude = null) {
    const stats = unit && DATA.groups[unit.faction][unit.type];
    const span = this.unitSpan(stats);
    const previous = new Int16Array(this.tiles.length).fill(-1);
    const costs = new Int32Array(this.tiles.length).fill(-1);
    const buckets = [[from]];
    costs[from] = 0;
    for (let cost = 0; cost < buckets.length; cost++) {
      for (const cell of buckets[cost] ?? []) {
        if (costs[cell] !== cost) continue;
        yield {cell,cost,previous};
        for (const next of this.neighbors(cell, tiles)) {
          if (exclude?.(next) || unit && this.raid?.mechanisms &&
              this.footprint(next,span).some(c=>MECHANISMS.blocks(this,unit,c))) continue;
          if (next !== destination && occupied && this.footprint(next,span).some(point=>occupied.has(point))) continue;
          if (span > 1 && !this.fitsAt(next,span,tiles)) continue;
          const water = stats && tiles[next] === 6;
          const terrainCost = water ? stats.swim ? Math.max(1, Math.round(4 * stats.speed / stats.swim)) : 8 : 4;
          const nextCost = cost + terrainCost;
          if (costs[next] !== -1 && costs[next] <= nextCost) continue;
          costs[next] = nextCost;
          previous[next] = cell;
          (buckets[nextCost] ??= []).push(next);
        }
      }
    }
  }

  unitSpan(stats) {
    return stats?.size === "huge" ? 3 : stats?.size === "large" ? 2 : 1;
  }

  footprint(cell,span) {
    if (cell < 0 || cell%DATA.width+span > DATA.width ||
        WORLD.floorOf(cell) !== WORLD.floorOf(cell + (span-1)*DATA.width)) return [];
    const cells = [];
    for (let y=0; y<span; y++) for (let x=0; x<span; x++) cells.push(cell+y*DATA.width+x);
    return cells;
  }

  fitsAt(cell,span,tiles=this.tiles) {
    const footprint = this.footprint(cell,span);
    return footprint.length === span*span && footprint.every(point=>WORLD.walkable(tiles[point]));
  }

  squeezing(unit) {
    const span = this.unitSpan(DATA.groups[unit.faction][unit.type]);
    return span > 1 && !this.fitsAt(this.cellAt(unit.x,unit.y),span);
  }

  deploymentArea(cell, tiles=this.tiles, closed=this.closedRoomAt(cell)) {
    if (closed) return new Set(closed.cells.filter(point=>WORLD.walkable(tiles[point]) && !this.entryProtected(point)));
    const queue = [cell];
    const cells = new Set(queue);
    for (let index=0; index<queue.length; index++) for (const next of this.adjacent(queue[index])) {
      if (tiles[next] === 2 || !WORLD.walkable(tiles[next]) || cells.has(next)) continue;
      cells.add(next);
      queue.push(next);
    }
    return new Set([...cells].filter(point=>!this.entryProtected(point)));
  }

  deploymentWeight(type) {
    const size = DATA.monsters[type]?.size;
    return size === "huge" ? 4 : size === "large" ? 2 : DATA.monsters[type] ? 1 : 0;
  }

  roomDeployment(cell) {
    const area = this.deploymentArea(cell);
    const used = this.placements.reduce((sum, entry) =>
      sum + (area.has(entry.cell) ? this.deploymentWeight(entry.type) : 0), 0);
    const turrets = this.placements.filter(entry => DATA.traps[entry.type]?.turret && area.has(entry.cell)).length;
    return {
      used,
      limit: Math.floor(area.size / deploymentTiles),
      turrets,
      turretLimit: Math.min(roomTurretCap, Math.floor(area.size / turretTiles))
    };
  }

  occupant(cell) {
    return this.placements.find(entry=>this.footprint(entry.cell,this.unitSpan(DATA.monsters[entry.type])).includes(cell));
  }

  doorOpen(cell) {
    if (MECHANISMS.door(this,cell)) {
      return MECHANISMS.isOpen(this,cell) || this.units.some(unit => unit.hp > 0 && unit.faction === "monsters" &&
        this.footprint(this.cellAt(unit.x, unit.y), this.unitSpan(DATA.monsters[unit.type])).includes(cell));
    }
    return Boolean(this.raid?.breachedDoors?.includes(cell)) || this.units.some(unit => unit.hp > 0 &&
      this.distance(unit, this.point(cell)) < 0.82);
  }

  trace(from, to, clear, allowEndpoint = false) {
    let x = Math.floor(from.x);
    let y = Math.floor(from.y);
    const endX = Math.floor(to.x);
    const endY = Math.floor(to.y);
    if (WORLD.rowFloor(from.y) !== WORLD.rowFloor(to.y) ||
        this.cellAt(from.x, from.y) < 0 || this.cellAt(to.x, to.y) < 0) return false;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const stepX = Math.sign(dx);
    const stepY = Math.sign(dy);
    const deltaX = dx ? Math.abs(1 / dx) : Infinity;
    const deltaY = dy ? Math.abs(1 / dy) : Infinity;
    let crossX = dx ? Math.abs(((stepX > 0 ? x + 1 : x) - from.x) / dx) : Infinity;
    let crossY = dy ? Math.abs(((stepY > 0 ? y + 1 : y) - from.y) / dy) : Infinity;
    while (x !== endX || y !== endY) {
      if (x === endX) crossX = Infinity;
      if (y === endY) crossY = Infinity;
      if (Math.abs(crossX - crossY) < 1e-8) {
        if (!clear(this.cell(x + stepX, y)) || !clear(this.cell(x, y + stepY))) return false;
        x += stepX;
        y += stepY;
        crossX += deltaX;
        crossY += deltaY;
      } else if (crossX < crossY) {
        x += stepX;
        crossX += deltaX;
      } else {
        y += stepY;
        crossY += deltaY;
      }
      if (allowEndpoint && x === endX && y === endY) return true;
      if (!clear(this.cell(x, y))) return false;
    }
    return true;
  }

  sight(from, to, revealObstacle = false, known = null) {
    const obscured = this.raid?.spellZones?.some(zone=>zone.kind==="fog" || zone.kind==="darkness");
    if (obscured && (SPELL_RUNTIME.cannotSee(this,from) || (!revealObstacle && SPELL_RUNTIME.cannotSee(this,to,from)))) return false;
    return this.trace(from, to, cell => {
      const tile = known ? known[cell] : this.tiles[cell];
      return WORLD.walkable(tile) && (tile !== 2 || this.doorOpen(cell) || MECHANISMS.bars(this,cell)) &&
        (!obscured || !SPELL_RUNTIME.cannotSee(this,this.point(cell),from));
    }, revealObstacle);
  }

  combatDistance(a,b) {
    const ordinary = this.distance(a,b);
    if (!Number.isFinite(ordinary)) return ordinary;
    const spanA = a.faction && a.type ? this.unitSpan(DATA.groups[a.faction][a.type]) : 1;
    const spanB = b.faction && b.type ? this.unitSpan(DATA.groups[b.faction][b.type]) : 1;
    if (spanA===1 && spanB===1) return ordinary;
    const gap = delta=>Math.max(0,Math.abs(delta)-(delta>=0 ? spanA-1 : spanB-1));
    return Math.hypot(gap(b.x-a.x),gap(b.y-a.y));
  }

  distance(a, b) {
    return WORLD.rowFloor(a.y) === WORLD.rowFloor(b.y) ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity;
  }

  get openingDay() {
    return Boolean(this.campaign && this.total.raids === 0);
  }

  giftRemaining(type) {
    if (!this.campaign) return 0;
    const day2Ready = this.campaign.day >= 2 && !this.openingDay &&
      !["report", "retry"].includes(this.campaign.stage);
    const total = type === CAMPAIGN.rewardMonster && CAMPAIGN.rewardStages.includes(this.campaign.stage) ?
      1 : CAMPAIGN.gifts[type] ?? (day2Ready ? CAMPAIGN.day2Gifts?.[type] : 0) ?? 0;
    if (!total) return 0;
    if (MECHANISMS.doors[type]) {
      const deployed = Object.entries(this.mechanisms.doors).filter(([cell, door]) => {
        const index = Number(cell);
        return door.type === type && door.gift && this.tiles[index] === 2 && !this.entryProtected(index);
      }).length;
      return Math.max(0, total - deployed);
    }
    const deployed = new Set(this.placements.filter(entry => entry.type === type && entry.gift &&
      [1,6].includes(this.tiles[entry.cell]) && !this.entryProtected(entry.cell)).map(entry=>entry.cell));
    return Math.max(0, total - deployed.size);
  }

  giftsPlaced() {
    return Object.keys(CAMPAIGN.gifts).every(type => !this.giftRemaining(type));
  }

  restrictedMonster(type) {
    return Boolean(DATA.monsters[type]?.unlock && (this.campaign ? !this.campaign.unlocked.includes(type) :
      WORLD.packFor(WORLD.monsterPacks, type) && !this.progress.sandboxUnlocked?.includes(type)));
  }

  unlockMonster(type) {
    if (this.campaign?.collection) return "请先处理当前账单。";
    if (this.raid) return "探险期间不可解锁怪物。";
    if (!this.availableTool(type)) return "请先购买对应怪物组合包。";
    if (!this.restrictedMonster(type)) return null;
    const { unlock, name } = DATA.monsters[type];
    if (!this.sandbox && this.gold < unlock) return "金币不足。";
    if (!this.sandbox) this.gold -= unlock;
    const unlocked = this.campaign ? this.campaign.unlocked : (this.progress.sandboxUnlocked ??= []);
    unlocked.push(type);
    this.history = [];
    this.writeLog(`已花费 ${unlock} 金币解锁${name}。`, "loss");
    this.onEvent("campaign");
    return null;
  }

  repay(amount) {
    if (this.campaign?.collection) return "请先处理当前账单。";
    if (this.openingDay && this.raid) return "请在首战结算后还款。";
    if (!this.campaign || !Number.isSafeInteger(amount) || amount <= 0) return "请输入要偿还的整数金币。";
    if (amount > this.campaign.principal) return "还款金额超过剩余本金。";
    if (amount > this.gold) return "金币不足。";
    this.gold -= amount;
    this.campaign.principal -= amount;
    this.history = [];
    this.writeLog(this.campaign.principal ? `已偿还 ${amount} 金币本金。` : "本金已全部还清。深渊银行停止计息。", "gain");
    this.onEvent("campaign");
    return null;
  }

  advanceCampaign() {
    const bank = this.campaign;
    if (!bank) return;
    const day = bank.day++;
    if (bank.stage === "battle") bank.stage = "report";
    if (day % CAMPAIGN.daysPerWeek || (!bank.principal && !bank.arrears)) return;
    const week = day / CAMPAIGN.daysPerWeek;
    bank.collection = { week, due: CAMPAIGN.bill(bank, day), phase: week === 1 ? "notice" : "choice", line: 0 };
  }

  grantRecruitReward(week) {
    const bank = this.campaign;
    if (CAMPAIGN.rewardStages.includes(bank.stage)) return;
    if (!bank.unlocked.includes(CAMPAIGN.rewardMonster)) bank.unlocked.push(CAMPAIGN.rewardMonster);
    bank.stage = week === 1 ? "reward" : "rewardLate";
    bank.line = 0;
  }

  settleInterest(pay) {
    const bank = this.campaign;
    const bill = bank?.collection;
    if (bill?.phase !== "choice") return "当前没有待付的账单。";
    if (pay && this.gold < bill.due) return "金币不足。";
    this.history = [];
    if (pay) {
      this.gold -= bill.due;
      if (bill.week === 1 || (bill.week === 2 && bank.arrears > 0)) this.grantRecruitReward(bill.week);
      bank.arrears = 0;
      delete bank.collection;
      this.writeLog(`第 ${bill.week} 周账单已付 ${bill.due} 金币。`, "loss");
    } else {
      bank.arrears = bill.due;
      bill.phase = bank.graceUsed ? "seized" : "grace";
      bank.graceUsed = true;
      this.writeLog(bill.phase === "grace" ? `欠息 ${bill.due} 金币，银行宽限至下周。` :
        "再次违约，深渊银行查封了地牢。", "loss");
    }
    this.onEvent("campaign");
    return null;
  }

  get raidDay() {
    return this.campaign?.day ?? this.expeditionDay;
  }

  updateGazette() {
    if (this.raidDay >= 2 && (this.campaign || this.gazette || this.newsQueue.length)) {
      this.gazette = GAZETTE.publish(this,this.raidDay);
    }
  }

  hasNews(id) {
    if (id==="victorRich" && this.victorMapsDay != null) {
      return this.raidDay>=this.victorMapsDay && this.raidDay < this.victorMapsDay+3;
    }
    return (this.raid ? this.raid.news ?? [] :
      GAZETTE.active(this.gazette,this.raidDay)).includes(id);
  }

  get attractionValue() {
    return this.treasure + (this.hasNews("chamber") ? 20 : 0);
  }

  castSpell(id, request) {
    return SPELLS.cast(this,id,request);
  }

  lowestSpellSlot(unit, minLevel = 1) {
    if (!minLevel) return 0;
    const slots = unit?.spellSlots ?? [];
    const index = slots.findIndex((count, i) => i >= minLevel - 1 && count > 0);
    return index >= 0 ? index + 1 : 0;
  }

  syncHealSlots(unit) {
    if (unit?.healSlots?.length && unit.spellSlots?.length) {
      unit.healSlots = [...unit.spellSlots];
    }
  }

  relayHp(cell) {
    return this.raid?.relayHp?.[cell] ?? 8;
  }

  turretTarget(cell) {
    const trap = this.trapStates.find(entry => entry.cell === cell &&
      DATA.traps[entry.type]?.turret && !entry.disabled && entry.hp > 0);
    if (!trap) return null;
    return { kind: "turret", isObject: true, id: "turret:" + cell, cell, turretCell: cell,
      ...this.point(cell), hp: trap.hp, ac: DATA.traps[trap.type].ac, type: trap.type };
  }

  relayTarget(cell) {
    const entry = this.placements.find(item => item.cell === cell && item.type === "relay");
    if (!entry || this.raid?.disabledRelays?.includes(cell) || !MECHANISMS.enabled(this, cell)) return null;
    return { kind: "relay", isObject: true, id: "relay:" + cell, cell, relayCell: cell,
      ...this.point(cell), hp: this.relayHp(cell), ac: 12 };
  }

  familiarTarget(ownerId) {
    const owner = this.units.find(other => other.id === ownerId && other.hp > 0);
    const pet = owner?.familiar;
    if (!pet || pet.hp <= 0) return null;
    return { kind: "familiar", isObject: true, id: "familiar:" + owner.id, ownerId: owner.id,
      x: pet.x, y: pet.y, hp: pet.hp, maxHp: 1, ac: 11 };
  }

  objectTarget(ref) {
    if (!ref) return null;
    if (ref.doorCell != null || ref.kind === "door") return MECHANISMS.attackTarget(this, ref.doorCell ?? ref.cell);
    if (ref.turretCell != null || ref.kind === "turret") return this.turretTarget(ref.turretCell ?? ref.cell);
    if (ref.relayCell != null || ref.kind === "relay") return this.relayTarget(ref.relayCell ?? ref.cell);
    if (ref.ownerId != null || ref.kind === "familiar") return this.familiarTarget(ref.ownerId);
    return null;
  }

  attackableObjects() {
    const objects = [];
    for (const key of Object.keys(this.raid?.mechanisms?.doors ?? {})) {
      const door = MECHANISMS.attackTarget(this, Number(key));
      if (door) objects.push(door);
    }
    for (const trap of this.trapStates) {
      const turret = this.turretTarget(trap.cell);
      if (turret) objects.push(turret);
    }
    for (const entry of this.placements) {
      if (entry.type === "relay") {
        const relay = this.relayTarget(entry.cell);
        if (relay) objects.push(relay);
      }
    }
    for (const unit of this.livingRaiders()) {
      const fam = this.familiarTarget(unit.id);
      if (fam) objects.push(fam);
    }
    return objects;
  }

  damageObject(unit, target, result) {
    const live = this.objectTarget(target);
    if (!live) return;
    if (live.kind === "door") {
      MECHANISMS.damageDoor(this, unit, live.cell, result);
      return;
    }
    const validType = type => !["毒素", "心灵"].includes(type);
    const primary = result.hit && validType(result.damageType) ? Math.max(0, result.damage) : 0;
    const extra = result.hit && result.secondary && validType(result.secondary.type) ? Math.max(0, result.secondary.amount) : 0;
    const total = primary + extra;
    if (live.kind === "turret") {
      if (!result.hit) {
        this.combatText(live, "未命中");
        return;
      }
      const trap = this.trapStates.find(entry => entry.cell === live.cell);
      if (!trap) return;
      const damage = Math.min(trap.hp, total);
      trap.hp -= damage;
      this.combatText(live, damage > 0 ? "炮台 −" + damage : "炮台未受损", damage > 0 ? "#ffb28b" : "#d1cbc1");
      if (damage > 0) this.onEvent("sound", "impact");
      if (!trap.hp) {
        trap.disabled = true;
        BATTLE_ANALYSIS.active(this).disarmed++;
        this.writeLog(DATA.traps[trap.type].name + "被冒险者摧毁。", "loss");
      }
      return;
    }
    if (live.kind === "relay") {
      if (!result.hit) {
        this.combatText(live, "未命中");
        return;
      }
      const health = this.raid.relayHp ??= {};
      const current = health[live.cell] ?? 8;
      const damage = Math.min(current, total);
      health[live.cell] = current - damage;
      this.combatText(live, damage > 0 ? "发报器 −" + damage : "发报器未受损", damage > 0 ? "#b8dcff" : "#d1cbc1");
      if (damage > 0) this.onEvent("sound", "impact");
      if (health[live.cell] <= 0) {
        (this.raid.disabledRelays ??= []).push(live.cell);
        const room = this.closedRoomAt(live.cell);
        if (room && this.raid.relayAlarms && !this.relaySites().some(site => site.room === room)) {
          delete this.raid.relayAlarms[room.id];
        }
        const name = unit ? this.unitStats(unit.faction, unit.type, unit.level).name : "魔法";
        this.writeLog((unit && !this.advancedRaid() && !DATA.raiders[unit.type]?.special ? "魔契师" : name) + "打坏了发报器，本轮停止收发。", "loss");
        if (unit) this.speak(unit, "warlockRelay", { key: "brokenRelay." + live.cell, priority: 3 });
      }
      return;
    }
    if (live.kind === "familiar") {
      if (!result.hit || total <= 0) {
        this.combatText(live, result.hit ? "魔宠未受损" : "未命中");
        return;
      }
      const owner = this.units.find(other => other.id === live.ownerId);
      const pet = owner?.familiar;
      if (!pet || pet.hp <= 0) return;
      pet.hp = 0;
      delete pet.job;
      for (const signal of Object.values(this.raid?.mechanisms?.signals ?? {})) {
        if (signal.petHolder === owner.id) delete signal.petHolder;
      }
      this.combatText(live, "击杀魔宠", "#cbb7e5");
      this.onEvent("sound", "impact");
      this.writeLog(`${DATA.monsters[unit?.type]?.name ?? "守军"}击杀了${DATA.raiders[owner.type].name}的魔宠。`);
    }
  }

  recruitmentPrice(type) {
    return Math.ceil(DATA.monsters[type].cost * DATA.difficulties[this.difficulty].price / 100);
  }

  raiderTierBonus(level = 1, boss = null, difficulty = this.difficulty) {
    if (boss === 0) return 0;
    const lvl = Math.max(1, Math.min(5, Number(level) || 1));
    const bossStep = DATA.difficulties[difficulty]?.bossStep ?? 0;
    const bossBonus = Number.isInteger(boss) && boss > 0 ? boss * bossStep : 0;
    return (lvl - 1) * 5 + bossBonus;
  }

  raiderDifficulty(type, opening = this.openingDay, level = null, boss = undefined) {
    if (opening && DATA.openingParty.party.includes(type)) return DATA.difficulties.easy;
    const diff = DATA.difficulties[this.difficulty];
    const bossIndex = boss !== undefined ? boss :
      this.raid?.boss != null ? this.raid.boss :
      DATA.raiders[type]?.mainline ? MAINLINE.chapters.findIndex(chapter => chapter.party.includes(type)) : -1;
    const resolvedBoss = bossIndex >= 0 ? bossIndex : null;
    const resolvedLevel = level ?? this.raid?.level ??
      (resolvedBoss != null ? MAINLINE.chapters[resolvedBoss].level : DATA.raiders[type]?.level ?? this.attraction().level);
    const extra = this.raiderTierBonus(resolvedLevel, resolvedBoss, this.difficulty);
    if (!extra) return diff;
    return { ...diff, hp: diff.hp + extra, damage: diff.damage + extra };
  }

  unitStats(group, type, level = 1, opening = this.openingDay) {
    const base = DATA.combatant(group, type, level, opening && group === "raiders");
    if (group !== "raiders") return base;
    const {bonus,hp,damage} = this.raiderDifficulty(type, opening, Math.max(1, base.level || level));
    if (!bonus && hp === 100 && damage === 100 && !(this.raid?.news?.length || this.gazette)) return base;
    const front = type === "fighter" || type === "cleric";
    const armor = front && this.hasNews("armor");
    return {
      ...base, ac: base.ac + Number(armor) + bonus, difficultyBonus:bonus, damagePercent:damage,
      hp:Math.round(base.hp*hp/100),
      ...(base.spellSaveDC == null ? {} : {
        spellSaveDC:base.spellSaveDC+bonus, spellAttackBonus:base.spellAttackBonus+bonus
      }),
      speed: Math.max(5, base.speed - 5 * (Number(this.hasNews("rain")) + Number(this.hasNews("shields")))),
      toHit: base.toHit + bonus - Number(this.hasNews("helmets")) - Number(type === "archer" && this.hasNews("strings")),
      bounty: base.special ? base.bounty :
        base.bounty - 3 * Number(this.hasNews("miners")) + 4 * Number(this.hasNews("bets")) + 4 * Number(armor),
      dice: type === "mage" && this.hasNews("scrolls") ? [base.dice[0], base.dice[1], base.dice[2] + 2] : base.dice
    };
  }

  attraction() {
    if (this.openingDay) return DATA.openingParty;
    const scheduled = this.campaign?.mainline.scheduled;
    if (scheduled && !this.followupLevel) {
      const chapter = MAINLINE.chapters[scheduled.index];
      return {boss:scheduled.index,party:chapter.party,level:chapter.level,levelLabel:chapter.level + " 级"};
    }
    const first = DATA.tiers.findLast(tier => this.attractionValue >= tier.min);
    const tier = this.followupLevel ? DATA.tiers.find(tier => tier.level === this.followupLevel) : first;
    return ENCOUNTERS.withSpecial(tier,this.encounterSeed,this.total.raids+1,this.raidDay,this.specialRoster,this.specialWait);
  }

  raidParty() {
    if (this.raid?.party) return this.raid.party;
    return [...this.units.filter(unit => unit.faction === "raiders").map(unit => unit.type), ...this.pending];
  }

  setGuardOrder(cell, kind, value) {
    if (this.raid || this.campaign?.collection) return "只能在建设阶段设置指令。";
    const guard = this.placements.find(entry => entry.cell === cell && DATA.monsters[entry.type]);
    if (!guard) return "请选择守军。";
    if (kind === "target") {
      if (!["near","weak","caster","carrier"].includes(value)) return "无效目标偏好。";
    } else if (kind !== "clear" && kind !== "wait") {
      if (!["station","relay","ambush","rally"].includes(kind) || !this.groundCell(value) ||
          WORLD.floorOf(cell) !== WORLD.floorOf(value) ||
          !WORLD.walkable(this.guardTerrain()[value]) ||
          this.route(cell,value,null,this.guardTerrain(),{faction:"monsters",type:guard.type}) === null) {
        return "目标必须在本层且可以到达。";
      }
      if (kind === "relay" && !this.relaySites().some(site => site.cell === value)) {
        return "请选择发报器。";
      }
    }
    const old = this.buildingState();
    if (kind === "clear") delete guard.orders;
    else if (kind==="wait" && !value) { if (guard.orders) delete guard.orders.wait; }
    else (guard.orders ??= {})[kind] = value;
    this.commitBuild(old, "patrol");
    return null;
  }

  patrolPath(cell, waypoints, tiles = this.guardTerrain()) {
    if (!waypoints.length) return [];
    const type = this.placements.find(entry => entry.cell === cell && DATA.monsters[entry.type])?.type;
    const guard = type ? {faction:"monsters",type} : null;
    if (!tiles[cell] || new Set(waypoints).size !== waypoints.length || waypoints.includes(cell)) return null;
    const path = [cell];
    for (const waypoint of [...waypoints, cell]) {
      if (!Number.isInteger(waypoint) || !tiles[waypoint]) return null;
      const leg = this.route(path.at(-1), waypoint, null, tiles, guard);
      if (!leg) return null;
      path.push(...leg);
    }
    return path;
  }

  setPatrol(cell, waypoints) {
    if (this.raid || this.campaign?.collection) return "只能在布防时编辑巡逻。";
    const guard = this.placements.find(entry => entry.cell === cell && DATA.monsters[entry.type]);
    if (!guard) return "请选择地图上的守军。";
    if (!this.patrolPath(cell, waypoints)) return "巡逻点必须连通，且不能经过入口禁区。";
    const old = this.buildingState();
    if (waypoints.length) guard.patrol = [...waypoints];
    else delete guard.patrol;
    this.commitBuild(old, "patrol");
    return null;
  }

  followPatrol(unit, dt) {
    const waypoints = unit.patrol;
    if (!waypoints?.length) return false;
    const here = this.cellAt(unit.x, unit.y);
    const tiles = this.guardTerrain();
    let index = unit.patrolIndex ?? 0;
    let target = index === waypoints.length ? unit.home : waypoints[index];
    if (this.distance(unit, this.point(target)) < 0.08) {
      index = (index + 1) % (waypoints.length + 1);
      unit.patrolIndex = index;
      target = index === waypoints.length ? unit.home : waypoints[index];
    }
    if (!this.walk(unit, target, dt) && this.route(here, target, null, tiles, unit) === null) {
      for (let step = 1; step <= waypoints.length; step++) {
        const nextIndex = (index + step) % (waypoints.length + 1);
        const candidate = nextIndex === waypoints.length ? unit.home : waypoints[nextIndex];
        if (this.route(here, candidate, null, tiles, unit) !== null) {
          unit.patrolIndex = nextIndex;
          this.walk(unit, candidate, dt);
          break;
        }
      }
    }
    return true;
  }

  writeLog(text, type = "neutral") {
    this.log.unshift({ text, type, at: this.clock, wave: this.raid?.number });
    this.log.length = Math.min(this.log.length, 80);
    this.onEvent("log");
  }

  buildingState() {
    const { gold, vaults, tiles, placements, rooms, nextRoomId, mechanisms } = this;
    return structuredClone({ gold, vaults, tiles, placements, rooms, nextRoomId, mechanisms, stairs: this.progress.stairs });
  }

  restoreBuildingState(state) {
    const { stairs, ...rest } = state;
    Object.assign(this, rest);
    if (stairs) this.progress.stairs = stairs;
  }

  withdrawVault(cell, amount) {
    if (this.raid) return "探险期间不能从宝库取钱。";
    if (this.campaign?.collection) return "请先处理当前账单。";
    const vault = this.vaultAt(cell);
    if (!vault) return "找不到这座宝库。";
    if (!Number.isSafeInteger(amount) || amount <= 0) return "请输入大于零的整数金额。";
    if (amount > vault.value) return "这座宝库的库存不足。";
    const previous = this.buildingState();
    vault.value -= amount;
    this.gold += amount;
    this.writeLog(`从宝库取出 ${amount} 金币，宝藏价值降低 ${amount}。`, "gain");
    this.commitBuild(previous, "withdraw");
    return null;
  }

  change(tool, cell, source = null) {
    if (this.campaign?.collection) return "请先处理当前账单。";
    if (this.raid) return "探险期间不可改建。";
    const { monsters, traps, buildings } = DATA;
    const item = tool === "sellDoor" ? buildings.sell : monsters[tool] || traps[tool] || buildings[tool];
    if (!item) return "请选择建造项目。";
    if (!this.availableTool(tool === "sellDoor" ? "sell" : tool) && !(source != null && (
        (monsters[tool] && this.placements.some(entry => entry.cell === source && entry.type === tool)) ||
        (MECHANISMS.devices[tool] && this.placements.some(entry => entry.cell === source && entry.type === tool)) ||
        (MECHANISMS.doors[tool] && this.tiles[source] === 2 && MECHANISMS.installed(this, source)?.type === tool)))) {
      return "请先购买对应组合包。";
    }
    const crossFloor = source != null && WORLD.floorOf(source) !== WORLD.floorOf(cell);
    if (crossFloor && ["room","plan"].includes(tool)) return "请选择同一楼层上的目标。";
    const gift = source === null && this.giftRemaining(tool) > 0;
    if (source==null && MECHANISMS.devices[tool] && this.placements.filter(entry=>
        MECHANISMS.devices[entry.type]).length>=MECHANISMS.capacity(this)) return "联动机关容量已满。";
    if (tool==="stoneGate" && source === null && Object.entries(this.mechanisms.doors)
        .filter(([id,door])=>Number(id)!==cell && door.type===tool).length>=
        MECHANISMS.stoneLimit(this)) return "已达到全地牢厚重石门上限。";
    const rewardPending = gift && tool === CAMPAIGN.rewardMonster;
    const deployLimit = monsters[tool]?.deployLimit;
    if (source === null && deployLimit != null && this.monsterDeployUsed(tool) >= deployLimit) {
      return `${monsters[tool].name}全地牢最多部署 ${deployLimit} 只。`;
    }
    if (source === null && (monsters[tool] || traps[tool] || tool === "relief")) {
      const size = monsters[tool]?.size;
      const slot = monsters[tool] ? size === "large" ? 1 : size === "huge" ? 2 : 0 : 3;
      if (this.capacityUsed()[slot] >= WORLD.capacity[this.progress.population][slot]) {
        return rewardPending ? "免费地精老大仍在库存。请腾出一个普通人口名额或升级容量。" :
          WORLD.labels[slot] + "容量已满，请先升级人口容量。";
      }
    }
    const old = this.buildingState();
    const spot = this.occupant(cell);
    const vault = this.vaultAt(cell);
    if (source === null && this.restrictedMonster(tool)) return "先在怪物面板解锁。";
    let cost = source === null && !gift ? monsters[tool] ? this.recruitmentPrice(tool) : item.cost : 0;
    if (tool === "plan") {
      const inside = point => Number.isInteger(point) && point >= 0 && point < this.tiles.length;
      if (!inside(source) || !inside(cell) || !this.groundCell(source) || !this.groundCell(cell)) return "请选择房间的两个对角格。";
      if (!this.planCells(this.rectangle(source, cell))) return "选区内没有可划入房间的地板。";
    } else if (tool === "hoard") {
      if (!vault) return "请选择要存放宝物的宝库。";
      vault.value += item.value;
    } else {
      if (!this.groundCell(cell) || cell === DATA.entrance || this.stairAt(cell) != null) return "入口、楼梯和外缘岩层不可改建。";

      if (tool === "stair") {
        if (source == null) return "楼梯随开启新楼层生成，只能调整现有楼梯位置。";
        const pairIndex = this.progress.stairs.findIndex(pair => pair.includes(source));
        if (pairIndex < 0) return "找不到要移动的楼梯。";
        const endIndex = this.progress.stairs[pairIndex].indexOf(source);
        if (WORLD.floorOf(cell) !== WORLD.floorOf(source)) return "楼梯只能在本层内移动。";
        if (cell === source) return "请选择其他地板。";
        if (this.entryProtected(cell)) return "入口禁区内不能安置楼梯。";
        if (spot || vault || this.tiles[cell] !== 1) return "请选择空地板。";
        this.progress.stairs[pairIndex][endIndex] = cell;
      } else if (tool === "room") {
        const area = this.rectangle(source, cell);
        if (!this.groundCell(source)) return "房间不能延伸到外缘岩层。";
        let excavated = 0;
        for (let y = area.top; y <= area.bottom; y++) {
          for (let x = area.left; x <= area.right; x++) {
            const tile = this.cell(x, y);
            if (this.tiles[tile]) continue;
            this.tiles[tile] = 1;
            excavated++;
          }
        }
        if (!excavated) return "选区里没有可开挖的岩层。";
        cost = excavated * item.cost;
        this.planCells(area);
      } else if (tool === "sellDoor") {
        if (this.tiles[cell] !== 2) return "这里没有可出售的门。";
        const needle = this.placements.find(entry => entry.cell === cell && entry.type === "needle");
        const doorData = MECHANISMS.installed(this, cell);
        cost = (doorData?.gift ? 0 : -Math.floor(MECHANISMS.profile(this, cell).cost / 2)) -
          (needle ? Math.floor(traps.needle.cost / 2) : 0);
        if (needle) this.placements = this.placements.filter(entry => entry !== needle);
        MECHANISMS.relocate(this, cell);
        this.tiles[cell] = 1;
      } else if (tool === "sell") {
        if (spot) {
          const price = monsters[spot.type] ? this.recruitmentPrice(spot.type) :
            (traps[spot.type] || buildings[spot.type]).cost;
          cost = spot.relief || spot.gift ? 0 : -Math.floor(price / 2);
          this.placements = this.placements.filter(entry => entry !== spot);
          MECHANISMS.relocate(this,spot.cell,null,spot.type==="needle");
        } else if (vault) {
          if (vault.value > 0) return "有宝物的宝库可以搬迁。";
          cost = -Math.floor(buildings.vault.cost / 2);
          this.vaults = this.vaults.filter(item => item !== vault);
        } else if (this.tiles[cell] === 2) {
          const doorData = MECHANISMS.installed(this, cell);
          cost = doorData?.gift ? 0 : -Math.floor(MECHANISMS.profile(this,cell).cost / 2);
          MECHANISMS.relocate(this,cell);
          this.tiles[cell] = 1;
        } else return "这里没有可出售的布置。";
      } else if (monsters[tool] || traps[tool] || MECHANISMS.devices[tool] || tool === "vault" || tool === "relay" || tool === "relief") {
        if (tool === "relay" && !this.closedRoomAt(cell)) return "发报器需要已围合并有门的规划房间。";
        if (tool === "relief" && (source !== null || !this.reliefAvailable())) return "已有可用布防或金币充足。";
        if ((monsters[tool] || traps[tool] || MECHANISMS.devices[tool] || tool === "relief") && this.entryProtected(cell)) {
          return "入口周围 4 格内不能放置怪物或机关。";
        }
        const tile = this.tiles[cell];
        if ((spot && spot.cell !== source) || vault || (tool === "needle" ? tile !== 2 :
            !(tile === 1 || ((monsters[tool] || traps[tool]) && tile === 6)))) {
          return tool === "needle" ? "请选择尚未装机关的门。" : "请选择空地板。";
        }
        if (this.route(DATA.entrance, cell) === null) return "请先接通这个位置。";
        const span = this.unitSpan(monsters[tool]);
        if (monsters[tool]) {
          const area = this.deploymentArea(cell);
          const limit = Math.floor(area.size/deploymentTiles);
          const weight = this.deploymentWeight(tool);
          const used = this.placements.reduce((sum,entry)=>
            sum + (entry.cell !== source && area.has(entry.cell) ? this.deploymentWeight(entry.type) : 0), 0);
          if (used + weight > limit && !(source != null && area.has(source))) {
            return `该区域的驻军占用将超出上限（需 ${weight} 点，当前 ${used}/${limit}，大型占 2、巨型占 4）。`;
          }
          const footprint = this.footprint(cell,span);
          if (footprint.length !== span*span || footprint.some(point=>this.stairAt(point) != null ||
              !area.has(point) || this.vaultAt(point) || (this.occupant(point) && this.occupant(point).cell!==source))) {
            return `需要 ${span}×${span} 格完整、空出的部署区。`;
          }
        }
        if (traps[tool]?.turret) {
          const area = this.deploymentArea(cell);
          const turretLimit = Math.min(roomTurretCap, Math.floor(area.size / turretTiles));
          const turrets = this.placements.filter(entry => DATA.traps[entry.type]?.turret &&
            entry.cell !== source && area.has(entry.cell)).length;
          if (turrets >= turretLimit && !(source != null && area.has(source))) {
            return turretLimit ? `该区域的炮台数量已达上限（${turrets}/${turretLimit} 座，每 16 格 1 座，单区最多 ${roomTurretCap} 座）。` :
              "炮台需要至少 16 格可用地板区域。";
          }
        }
        if (tool === "vault") {
          if (source === null) this.vaults.push({ cell, value: 0 });
          else {
            const original = this.vaultAt(source);
            if (!original) return "找不到要搬迁的宝库。";
            original.cell = cell;
          }
        }
        else if (source !== null) {
          const entry = this.placements.find(placement => placement.cell === source && placement.type === tool);
          if (!entry) return "找不到要移动的布置。";
          entry.cell = cell;
          MECHANISMS.relocate(this,source,cell,tool==="needle");
          if (crossFloor && monsters[tool]) {
            delete entry.patrol;
            const target = entry.orders?.target;
            entry.orders = target ? { target } : undefined;
          }
          if (tool === "relay" && !crossFloor) {
            for (const guard of this.placements) if (guard.orders?.relay === source) guard.orders.relay = cell;
          }
        } else this.placements.push(tool === "relief" ? { cell, type: "arrows", relief: true } :
          gift ? { cell, type: tool, gift: true } : { cell, type: tool });
      } else if (MECHANISMS.doors[tool]) {
        if (vault || (spot && !(source === null && this.tiles[cell] === 2 && spot.type === "needle"))) {
          return "先移动或出售格子里的布置。";
        }
        if (this.entryProtected(cell)) return "入口禁区内不能安装门。";
        if (source !== null) {
          if (this.tiles[source] !== 2 || MECHANISMS.installed(this, source).type !== tool) return "找不到要移动的门。";
          if (cell === source) return "请选择其他地板。";
          if (this.tiles[cell] !== 1) return "请选择空地板。";
          this.tiles[source] = 1;
          this.tiles[cell] = 2;
          MECHANISMS.relocate(this, source, cell);
          const needle = this.placements.find(entry => entry.cell === source && entry.type === "needle");
          if (needle) needle.cell = cell;
        } else if (this.tiles[cell] === 2) {
          const current = MECHANISMS.installed(this, cell);
          if (current.type === tool) return "这里已经安装了这种门。";
          if (!gift && !current.gift) cost -= Math.floor(MECHANISMS.profile(this, cell).cost / 2);
          this.mechanisms.doors[cell] = { ...current, type: tool, ...(gift ? { gift: true } : {}) };
          if (!gift) delete this.mechanisms.doors[cell].gift;
        } else {
          if (this.tiles[cell] !== 1) return "请先挖开并铺设普通地板。";
          this.tiles[cell] = 2;
          this.mechanisms.doors[cell] = { type: tool, ...(gift ? { gift: true } : {}) };
        }
      } else {
        const tile = { floor: 1, wall: 0, water: 6 }[tool];
        if (spot || vault || this.tiles[cell] === 2) return "先移动或出售格子里的布置。";
        if (this.tiles[cell] === tile) return "这里已经是这种地形。";
        if (tool === "water" && this.tiles[cell] !== 1) return "请先挖开并铺设普通地板。";
        this.tiles[cell] = tile;
      }
    }

    if (!this.sandbox && cost > this.gold) {
      this.restoreBuildingState(old);
      this.normalizeRooms();
      return "金币不足。";
    }
    const reachable = this.vaults.every(vault => this.route(DATA.entrance, vault.cell) !== null) &&
      this.placements.every(entry => this.route(DATA.entrance, entry.cell) !== null) &&
      this.progress.stairs.every(pair => this.route(DATA.entrance, pair[1]) !== null);
    if (!reachable) {
      this.restoreBuildingState(old);
      this.normalizeRooms();
      return "改建会切断入口与宝库或布置的通路。";
    }
    if (this.placements.some(entry => entry.patrol?.length)) {
      const tiles = this.tiles.map((tile, point) => this.entryProtected(point) ? 0 : tile);
      if (this.placements.some(entry => entry.patrol?.length && !this.patrolPath(entry.cell, entry.patrol, tiles))) {
        this.restoreBuildingState(old);
        this.normalizeRooms();
        return "改建会切断巡逻路线，请先调整相关守军的巡逻点。";
      }
    }
    if ((MECHANISMS.doors[tool] || ["plan","room","floor","wall","sell","sellDoor"].includes(tool)) &&
        this.placements.some(entry=>DATA.monsters[entry.type] || DATA.traps[entry.type]?.turret)) {
      this.normalizeRooms();
      const examined = new Set();
      const previousRooms = new Map(old.rooms.filter(room=>room.enclosed)
        .flatMap(room=>room.cells.map(point=>[point,room])));
      for (const placed of this.placements) {
        const isGuard = Boolean(DATA.monsters[placed.type]);
        const isTurret = Boolean(DATA.traps[placed.type]?.turret);
        if ((!isGuard && !isTurret) || examined.has(placed.cell)) continue;
        const area = this.deploymentArea(placed.cell);
        for (const point of area) examined.add(point);
        const troopUsed = this.placements.reduce((sum,entry)=>
          sum + (area.has(entry.cell) ? this.deploymentWeight(entry.type) : 0), 0);
        const turretsUsed = this.placements.filter(entry=>
          DATA.traps[entry.type]?.turret && area.has(entry.cell)).length;
        const overTroop = troopUsed > Math.floor(area.size / deploymentTiles);
        const overTurret = turretsUsed > Math.min(roomTurretCap, Math.floor(area.size / turretTiles));
        if (!overTroop && !overTurret) continue;
        const before = this.deploymentArea(placed.cell,old.tiles,previousRooms.get(placed.cell) ?? null);
        if ([...area].every(point=>before.has(point)) && area.size===before.size) continue;
        this.restoreBuildingState(old);
        this.normalizeRooms();
        return overTurret ? "改建会让这个区域的炮台超过数量上限。" : "改建会让这个区域的驻军超过部署上限。";
      }
    }
    if (!this.sandbox) this.gold -= cost;
    if (gift && tool === CAMPAIGN.rewardMonster && this.campaign.stage === "rewardDeploy") {
      const entranceHall = this.roomAt(DATA.entrance) ?? this.rooms.find(room=>room.id===1);
      const length = this.route(DATA.entrance,cell)?.length ?? Infinity;
      const near = entranceHall?.cells.includes(cell) || length <= DATA.entranceBuffer + DATA.raiders.fighter.sight;
      this.campaign.stage = near ? "rewardPlacedNear" : "rewardPlaced";
      this.campaign.line = 0;
    }
    this.commitBuild(old, tool);
    return null;
  }

  commitBuild(old, tool) {
    this.guardFloor = null;
    this.normalizeRooms();
    this.clearInvalidOrders();
    this.checkRoomTutor();
    this.history.push(old);
    if (this.history.length > 24) this.history.shift();
    this.onEvent("build", tool);
  }

  clearInvalidOrders() {
    const relayCells = new Set(this.relaySites().map(site => site.cell));
    for (const guard of this.placements) {
      if (!guard.orders) continue;
      const placement = { faction:"monsters",type:guard.type };
      for (const kind of ["station","ambush","rally","relay"]) {
        const target = guard.orders[kind];
        if (target == null) continue;
        if ((kind !== "relay" || relayCells.has(target)) && WORLD.floorOf(guard.cell) === WORLD.floorOf(target) &&
            this.route(guard.cell,target,null,this.guardTerrain(),placement) !== null) continue;
        delete guard.orders[kind];
        const label = {station:"驻守",ambush:"伏击",rally:"集结",relay:"发报联动"}[kind];
        this.writeLog(DATA.monsters[guard.type].name + "的" + label + "目标已失效，指令已清除。");
      }
    }
  }

  undo() {
    if (this.campaign?.collection || this.raid || !this.history.length) return;
    const previous = this.history.pop();
    this.restoreBuildingState(previous);
    this.mechanisms = previous.mechanisms ?? MECHANISMS.empty();
    if (!previous.rooms) {
      this.rooms = DATA.starterRooms(this.tiles);
      this.nextRoomId = 5;
    }
    this.guardFloor = null;
    this.normalizeRooms();
    this.onEvent("build");
  }

  startRaid(previousWave = null) {
    const story = this.campaign?.mainline;
    if (this.campaign?.collection || story?.defeated || story?.scenes.length || this.raid) return;
    if (this.openingDay && !this.giftsPlaced()) return "请先部署三只地精喽啰和一个箭雨机关。";
    if (!previousWave) {
      const error = MECHANISMS.validate(this,this.attraction().party.length);
      if (error) { this.onEvent("layout-error",error); return error; }
    }
    if (!previousWave && !this.followupLevel) this.onEvent("checkpoint");
    const future = previousWave ? this.futureWaves(previousWave).slice(1) : null;
    if (!previousWave) {
      this.clearInvalidOrders();
      for (const guard of this.placements) {
        if (!guard.patrol?.length || this.patrolPath(guard.cell,guard.patrol)) continue;
        delete guard.patrol;
        this.writeLog(DATA.monsters[guard.type].name + "的旧巡逻路线空间不足，已清除。");
      }
      this.clock = 0;
      this.effects = [];
      this.units = [];
      this.trapStates = this.placements.filter(entry => DATA.traps[entry.type])
        .map(entry => ({ ...entry, ready: 0, ...(DATA.traps[entry.type].turret ? {hp:DATA.traps[entry.type].hp} : {}) }));
    } else {
      this.units = this.units.filter(unit => unit.faction === "monsters" || unit.awaitingParty && unit.hp>0 ||
        unit.corpseAt != null && this.clock-unit.corpseAt<=60);
      for (const guard of this.units.filter(unit=>unit.faction==="monsters")) {
        guard.target = null;
        delete guard.combo;
        delete guard.swing;
        delete guard.attackFacingUntil;
        delete guard.blockedSince;
        guard.step=null;
        this.movement.delete(guard);
      }
      this.effects = this.effects.filter(effect => effect.kind !== "swing");
    }
    if (this.openingDay) Object.assign(this.campaign, { stage: "battle", line: 0 });
    const tier = this.attraction();
    const label = tier.boss == null ? DATA.partyLabel(tier.party) : MAINLINE.chapters[tier.boss].name;
    this.history = [];
    this.shots = [];
    this.contacts.clear();
    this.visibleCells.clear();
    this.finishTargets.clear();
    this.checkFinishingAt = this.clock;
    this.speechState = null;
    this.deferredRetreat = null;
    this.pending = tier.level >= 3 ? this.advancedOrder(tier.party.map(type=>({type})),
      unit=>this.unitStats("raiders",unit.type,tier.level)).order.map(unit=>unit.type) : [...tier.party];
    this.raid = {
      number: this.total.raids + 1, name: label, level: tier.level, startTreasure:this.treasure,
      startAttraction:this.attractionValue, visitedRooms:[],
      boss:tier.boss, bossVault:tier.boss == null ? undefined : this.vaults[0]?.cell ?? DATA.start.vaults[0].cell,
      day:this.raidDay, wave:previousWave ? (previousWave.wave ?? 1)+1 : this.followupLevel ? 2 : 1,
      queuedWaves:future ?? this.scheduleWaves(tier),
      party: [...tier.party], levelLabel: tier.levelLabel,
      entryLine: tier.entry, exitLine: tier.exit, tactics: tier.tactics,
      size: tier.party.length, arrivals: tier.party.length, killed: 0, escaped: 0, earned: 0, stolen: 0,
      spawnAt: this.clock, retreat: false, engaged: false,
      analysis:BATTLE_ANALYSIS.create(this.clock),
      news: GAZETTE.active(this.gazette,this.raidDay),
      blessedByTemple: !tier.party.some(type => type === "cleric" || type === "noviceCleric") && this.hasNews("blessing"),
      capacity: tier.party.length * (12 + 4 * (tier.level - 1)),
      search: { tiles: Array.from(this.tiles, () => 0), checked: [], vaults: [],
        drops: previousWave?.search.drops ?? [], planAt: this.clock, goal: null, progress: 0 }
    };
    if (this.openingDay) this.raid.openingFunds = { gold:this.gold, vaults:structuredClone(this.vaults) };
    const wave = this.raid.wave;
    delete this.followupLevel;
    MECHANISMS.initialize(this,previousWave);
    if (previousWave) {
      for (const key of ["breachedDoors","disabledRelays","relayAlarms","spellZones","hexGrease"]) {
        if (previousWave[key]) this.raid[key] = previousWave[key];
      }
      this.clearSpeech();
    } else {
      for (const entry of this.placements) {
        if (DATA.monsters[entry.type] && !this.entryProtected(entry.cell)) {
          const guard = this.spawn(entry.type, "monsters", entry.cell);
          if (entry.patrol?.length) guard.patrol = [...entry.patrol];
          if (entry.orders) guard.orders = {...entry.orders};
        }
      }
      if (this.placements.some(entry => DATA.monsters[entry.type] && this.entryProtected(entry.cell))) {
        this.writeLog("旧布置中位于入口禁布区的怪物本轮不会出战，搬出禁区即可恢复。");
      }
    }
    if (tier.boss != null) {
      this.raid.cues = {};
      this.raid.capacity = this.vaultAt(this.raid.bossVault)?.value ?? 0;
      MAINLINE.enqueue(story,MAINLINE.chapters[tier.boss].cues.entry);
    }
    this.spawnNext();
    this.writeLog(`第 ${this.raidDay} 天，第 ${this.raid.wave} 波，${label}进入地牢。`);
    this.onEvent(wave > 1 && previousWave ? "wave" : "start");
  }

  scheduleWaves(tier) {
    return tier.boss==null && tier.level>=4 ? [tier.level-1] : [];
  }

  futureWaves(raid=this.raid) {
    if (!raid) return [];
    // Old in-progress saves predate the explicit queue.
    return raid.queuedWaves ?? ((raid.wave ?? 1)===1 ? this.scheduleWaves(raid) : []);
  }

  roll(sides) {
    return Math.floor(Math.random() * sides) + 1;
  }

  dice([count, sides, bonus], critical = false, minimum = 1) {
    for (let i = 0; i < count * (critical ? 2 : 1); i++) bonus += Math.max(minimum,this.roll(sides));
    return Math.max(0, bonus);
  }

  spawn(type, faction, cell) {
    const level = faction === "raiders" ? this.raid.level : 1;
    const stats = this.unitStats(faction, type, level);
    const unit = {
      id: this.nextId++, type, faction, home: cell, ...this.point(cell),
      hp: stats.hp, maxHp: stats.hp, level: stats.level ?? level, loot: [], healSlots: [...(stats.healSlots || [])],
      initiative: this.roll(20) + (stats.initiative ?? stats.dex), ready: null, healReady: 0,
      step: null, target: null, facing: faction === "raiders" ? 0 : Math.PI
    };
    if (faction === "raiders") {
      if (this.hasNews("ale")) unit.initiative -= 3;
      if (this.hasNews("herbs")) unit.hp = Math.max(1, unit.hp - 2);
      unit.tempHp = Math.max(this.raid.blessedByTemple ? 2 : 0,stats.temp ?? 0);
      if (stats.potions) unit.potions = stats.potions;
      if (stats.scrolls) unit.scrolls = stats.scrolls.slice(0,2 + (this.encounterSeed % 2));
      if (stats.prepared?.length) {
        unit.spellSlots = [...(stats.slots ?? (unit.level >= 5 ? [4,3,2] : [4,2]))];
      } else if (unit.healSlots?.length) {
        unit.spellSlots = [...unit.healSlots];
      }
      this.syncHealSlots(unit);
      if (stats.prepared?.includes("revivify") && unit.diamonds == null) unit.diamonds=1;
      if (this.advancedRaid()) {
        unit.plateWeights=1;
        if (stats.prepared?.includes("find-familiar") || stats.abjurer) unit.familiar={hp:1,x:unit.x,y:unit.y};
      }
    }
    if (stats.layOnHands) unit.layPool = level * 5;
    if (stats.smite) unit.smiteUses = stats.glory ? 1 : 1 + (level >= 3 ? 3 : 2);
    if (stats.inspire) unit.inspirationUses = Math.max(1, stats.cha);
    if (stats.rage) unit.rageUses = level >= 3 ? 3 : 2;
    if (stats.innate) unit.innateUses = 2;
    if (stats.sorcery) unit.sorceryPoints = stats.sorcery;
    if (stats.regeneration) unit.regenerateAt = this.clock+DATA.round;
    if (stats.mark) unit.markUses = stats.slots ? (level >= 5 ? 3 : 2) : 2 + (level >= 3 ? 3 : 2);
    if (stats.daggers) unit.daggers = stats.daggers;
    if (stats.ammo) unit.ammo = stats.ammo;
    if (stats.faith) unit.faithUses = stats.faith;
    if (stats.spellDC) unit.hexUsed = [];
    this.units.push(unit);
    if (faction === "raiders") {
      if (stats.mainline) BOSS_COMBAT.setup(this,unit,stats);
      else if (stats.special) this.specialRoster[type] = {state:"visiting"};
    }
    this.onEvent("discover", { faction, type, id: unit.id, level:unit.level,
      opening:this.openingDay && faction === "raiders" && ["fighter","archer"].includes(type) });
    return unit;
  }

  spawnNext() {
    if (!this.pending.length) return;
    const unit = this.spawn(this.pending.shift(), "raiders", DATA.entrance);
    this.invalidateSpeech();
    const arrivals = this.activeRaiders();
    if (DATA.raiders[unit.type].special) {
      if (arrivals.length >= 2) this.speak(unit,"entry",{key:"entry."+unit.type,priority:4});
    } else if (arrivals.length === 2) this.speak(arrivals.find(raider=>DATA.raiders[raider.type].special) ?? arrivals[0],"entry");
    this.raid.spawnAt = this.clock + 0.76;
  }

  livingRaiders() {
    return this.units.filter(unit => unit.faction === "raiders" && unit.hp > 0);
  }

  activeRaiders() {
    return this.livingRaiders().filter(unit=>!unit.awaitingParty);
  }

  doorSay(unit,event,suffix="",options={}) {
    if (!this.raid || unit?.faction!=="raiders" || !unit.hp) return 0;
    const pool=DOOR_DIALOGUE[event];
    const count=options.count ?? this.activeRaiders().length;
    const eligible=[...(pool.any ?? []),...(count>1 ? pool.group ?? [] : pool.solo ?? [])];
    const lines=options.allowed ? eligible.filter((_,index)=>options.allowed.includes(index)) : eligible;
    const key=event+":"+suffix;
    const spoken=this.raid.doorSpoken ??= {};
    if (!lines.length || spoken[key]) return 0;
    spoken[key]=true;
    const text=DIALOGUE.pick(lines,this.encounterSeed ^ unit.id,key);
    const duration=Math.max(2.4,Math.min(5,text.length*.13));
    const speech={text,until:this.clock+duration,lastWords:Boolean(options.lastWords),door:true};
    if (!options.immediate && unit.speech?.door && unit.speech.until>this.clock) {
      (this.raid.doorSpeech ??= []).push({unit:unit.id,text,duration,expires:this.clock+12});
    } else unit.speech=speech;
    return duration;
  }

  playDoorSpeech() {
    if (!this.raid.doorSpeech) return;
    this.raid.doorSpeech=this.raid.doorSpeech.filter(entry=>{
      const unit=this.units.find(unit=>unit.id===entry.unit && unit.hp>0);
      if (!unit || entry.expires<this.clock) return false;
      if (unit.speech?.door && unit.speech.until>this.clock) return true;
      unit.speech={text:entry.text,until:this.clock+entry.duration,door:true};
      return false;
    });
  }

  clearSpeech() {
    for (const speaker of this.units) if (!speaker.speech?.door) delete speaker.speech;
    this.raid.speechAt = this.clock;
    this.speechState = null;
  }

  invalidateSpeech() {
    const state = this.speechState;
    if (state && (state.unit.hp <= 0 ||
        (state.present != null && state.present !== this.livingRaiders().length))) this.clearSpeech();
  }

  speak(unit, moment, { key = moment, priority, allowed } = {}) {
    if (!unit || unit.hp <= 0 || unit.speech?.door && unit.speech.until>this.clock ||
        unit.faction !== "raiders" || (moment === "entry" && this.openingDay)) return false;
    if (this.raid.boss != null) return this.bossCue(unit.type,moment === "rogueDisarm" || moment === "druidMist" ||
      moment === "sorcererDoor" ? "special" : moment);
    if (moment === "entry" && this.livingRaiders().length < 2) return false;
    const size = this.raid.size ?? this.raidParty().length;
    const contextual = ["dangerAlone","dangerDeep","dangerShallow","aidStart","aidSuccess","aidFail","retreat", "panic", "snatch", "packed", "contact", "loot", "wounded", "greedyStays",
      "paladinRally", "bardRally", "healing", "downed", "greedyDowned", "lastSurvivor"].includes(moment);
    const present = contextual ? this.livingRaiders().length : null;
    if (present === 1 && ["paladinRally", "bardRally", "healing", "downed", "greedyDowned"].includes(moment)) return false;
    if (moment === "lastSurvivor" && present !== 1) return false;
    if (present === 1 && ["contact", "wounded", "greedyStays", "loot"].includes(moment)) {
      key = moment === "contact" ? "contact.alone" :
        moment === "loot" ? "loot.alone" : "wounded.alone." + unit.id;
    }
    if (moment === "loot" && present > 1 && this.raid.killed > 0) key = "loot.afterLoss";

    const leaving = ["retreat","panic","snatch","packed","dangerAlone","dangerShallow"].includes(moment);
    const importance = priority ?? (moment === "lastSurvivor" ? 6 : leaving ? 5 : 1);
    const spoken = this.raid.spoken ??= {};
    if (spoken[key]) return false;
    if (leaving && this.speechState?.moment === "lastSurvivor" && this.raid.speechAt > this.clock) {
      this.deferredRetreat = { unit, moment, key };
      return false;
    }
    const currentPriority = this.raid.speechPriority ?? 1;
    if (!leaving && moment !== "lastSurvivor" && this.raid.speechAt > this.clock &&
        (currentPriority >= importance || (currentPriority >= 3 && this.clock - (this.raid.speechSince ?? 0) < 0.55))) return false;

    const script = moment === "entry" ? this.raid.entryLine : null;
    const isRawScript = script && !DIALOGUE.legacy.has(script);
    const profile = DATA.raiders[unit.type];
    const type = unit.type === "noviceCleric" ? "cleric" : unit.type;
    const killed = this.raid.killed;
    let pool = DIALOGUE.legacy.get(script) ?? moment;
    let lines;
    if (moment === "entry" && !script) {
      pool = !this.raid.party && unit.type === "fighter" ? "fighterEntry" :
        !this.raid.party && unit.type === "archer" ? "archerEntry" : DIALOGUE.entry(profile);
    }
    if (moment === "contact") {
      pool = present === 1 ? "contactAlone" : type === "archer" || type === "hunter" || type === "ranger" ? "archerContact" :
        profile.spell && type !== "cleric" ? "mageContact" : type === "cleric" ? "clericContact" : "fighterContact";
      if (pool === "fighterContact" && !profile.shield) allowed = [1, 2];
    }
    if (moment === "loot" || moment === "snatch") {
      const noviceParty = killed > 0 && this.raidParty().some(member => DATA.raiders[member]?.npc);
      pool = present === 1 ? "lootAlone" : killed > 0 ? (noviceParty ? "greedyLootAfterLoss" : "lootAfterLoss") : "loot";
    }
    if (moment === "retreat" || moment === "panic") {
      lines = DIALOGUE.retreat(unit, { present, size, killed, engaged: this.raid.engaged });
    }
    if (moment === "packed" && present === 1) pool = "packedAlone";
    if (present === 1 && (moment === "wounded" || moment === "greedyStays")) pool = "woundedAlone";
    if (moment === "lastSurvivor") {
      if (killed !== size - 1) allowed = [0];
      else if (DIALOGUE.fragile(type)) lines = [...DIALOGUE.pools.lastSurvivor, ...DIALOGUE.pools.fragileLastSurvivor];
    }
    const specialLines = profile.lines;
    if (specialLines) {
      const key = moment === "dangerAlone" ? "alone" : moment === "dangerDeep" ? "deep" :
        moment === "trapPain" || moment === "wounded" ? "pain" : moment === "dangerShallow" ? "retreat" :
        moment === "retreat" || moment === "packed" ? (unit.type === "victor" ? this.carried(unit) ? "rich" : "empty" :
          present === 1 ? "alone" : unit.type === "toby" && unit.scrolls?.length ? "" : "retreat") : moment;
      if (specialLines[key]) { lines = [specialLines[key]]; allowed = undefined; }
    }
    lines ??= ADVENTURERS.dialogue[pool] ?? DIALOGUE.pools[pool];
    if (!lines?.length) return false;
    if (allowed) lines = lines.filter((line, index) => allowed.includes(index));
    const seed = this.encounterSeed ^ Math.imul(this.raid.number, 0x9e3779b1) ^ unit.id;
    if (!lines.length) return false;
    const line = isRawScript && !specialLines?.entry ? script : DIALOGUE.pick(lines, seed, key);
    this.clearSpeech();
    spoken[key] = true;
    const duration = Math.max(3, Math.min(7, line.length * 0.15));
    this.raid.speechAt = this.clock + duration;
    this.raid.speechSince = this.clock;
    this.raid.speechPriority = importance;
    unit.speech = { text: line, until: this.clock + duration };
    this.speechState = { unit, present, moment };
    return true;
  }

  nearbyRaider(point, radius = 5) {
    return this.units.filter(unit => unit.faction === "raiders" && unit.hp > 0 &&
      !(unit.blindUntil > this.clock) && this.distance(unit, point) <= radius && this.sight(unit, point))
      .sort((a, b) => this.distance(a, point) - this.distance(b, point))[0];
  }

  carried(unit) {
    return unit.loot.reduce((total, item) => total + item.value, 0);
  }

  combatText(point, text, color = "#e1e9d9", emphasis = false) {
    const stack = point.id == null ? 0 : this.effects.filter(effect => effect.kind === "text" &&
      effect.unit === point.id && this.clock - effect.start < 0.5).length;
    this.effects.push({
      kind: "text", unit: point.id, x: point.x, y: point.y - 0.54, text, color, emphasis,
      drift: stack === 0 ? 0 : (stack % 2 ? 1 : -1) * Math.min(0.7, (0.23 + stack * 0.15)),
      lift: Math.min(0.38, stack * 0.12), start: this.clock, until: this.clock + 1.15
    });
  }

  sparks(point, angle, color, style = "hit") {
    this.effects.push({ kind: "impact", x: point.x, y: point.y, angle, color, style,
      start: this.clock, until: this.clock + (style === "critical" ? 0.48 : 0.35) });
  }

  downed(unit) {
    return unit.faction === "raiders" && unit.hp === 0 && Boolean(unit.deathSaves);
  }

  prone(unit) {
    return SPELL_RUNTIME.unconscious(this,unit) || unit.proneUntil > this.clock;
  }

  nextDeathSave(unit) {
    const turn = unit.ready ?? Math.max(0.05, (23 - unit.initiative) * 0.065);
    const elapsed = Math.floor((this.clock - turn + 1e-8) / DATA.round);
    return turn + Math.max(0, elapsed + 1) * DATA.round;
  }

  pauseDeathSaves(unit) {
    if (!unit.deathSaves) return;
    const {failures} = unit.deathSaves;
    if (unit.hp > 0) this.safetyWake.delete(unit);
    if (unit.hp === 0 || failures) unit.deathSaves = {successes:0,failures,nextAt:null};
    else delete unit.deathSaves;
  }

  restoreHealth(unit, amount, recovery = "healing") {
    if (DATA.raiders[unit.type]?.undead && !["regeneration","drain"].includes(recovery)) return 0;
    if (SPELL_RUNTIME.has(this,unit,"noHeal")) return 0;
    const max = unit.maxHp + (SPELL_RUNTIME.effect(this,unit,"aid")?.bonus ?? 0);
    const healed = Math.max(0, Math.min(max - unit.hp, amount));
    if (!healed) return 0;
    const downed = this.downed(unit);
    unit.hp += healed;
    if (downed) {
      this.pauseDeathSaves(unit);
      if (recovery === "safe" || recovery === "stable") delete unit.proneUntil;
      else unit.proneUntil = Math.max(unit.proneUntil ?? 0, this.clock + DATA.round / 2);
      this.invalidateSpeech();
      const name = DATA.raiders[unit.type].name;
      const message = recovery === "natural20" ? "掷出自然 20，恢复 1 HP 并苏醒。" :
        recovery === "safe" ? "脱离守军威胁，恢复 1 HP 并起身。" :
        recovery === "stable" ? "伤势稳定后恢复意识，以 1 HP 起身。" : "受到治疗，恢复了意识。";
      this.writeLog(name + message, "loss");
    }
    return healed;
  }

  militarySupport(unit) {
    if (SPELL_RUNTIME.silence(this,unit) || SPELL_RUNTIME.has(this,unit,"deaf")) return null;
    return this.units.find(ally => ally !== unit && ally.faction === unit.faction &&
      DATA.raiders[ally.type]?.militaryMusic && !SPELL_RUNTIME.incapacitated(this,ally) &&
      !SPELL_RUNTIME.silence(this,ally) && this.distance(ally,unit)*DATA.feetPerTile <= 30);
  }

  tickRegeneration() {
    for (const unit of this.units) {
      const amount = DATA.raiders[unit.type]?.regeneration;
      if (!amount || unit.hp <= 0) continue;
      unit.regenerateAt ??= this.clock+DATA.round;
      if (this.clock < unit.regenerateAt) continue;
      unit.regenerateAt += DATA.round;
      if (!unit.regenerationBlocked) {
        const healed = this.restoreHealth(unit,amount,"regeneration");
        if (healed) this.combatText(unit,"再生 +"+healed,"#d4b2e6");
      }
      delete unit.regenerationBlocked;
    }
  }

  failDeathSave(unit, count) {
    const saves = unit.deathSaves;
    if (saves.nextAt === null) this.safetyWake.delete(unit);
    saves.failures += count;
    if (saves.failures >= 3) this.killRaider(unit);
    else {
      saves.nextAt ??= this.nextDeathSave(unit);
      this.combatText(unit, `死亡豁免 · 失败 ${saves.failures}/3`, "#ff958a");
    }
  }

  rollDeathSave(unit) {
    const saves = unit.deathSaves;
    if (saves.nextAt == null || this.clock < saves.nextAt) return;
    const roll = SPELL_RUNTIME.rollD20(this, SPELL_RUNTIME.has(this, unit, "beacon"), false);
    saves.nextAt += DATA.round;
    if (roll === 20) {
      this.restoreHealth(unit, 1, "natural20");
      this.combatText(unit, "自然 20 · 苏醒 +1", "#9ce8a5");
    } else if (roll < 10) this.failDeathSave(unit, roll === 1 ? 2 : 1);
    else if (++saves.successes === 3) {
      this.pauseDeathSaves(unit);
      this.combatText(unit, "死亡豁免 · 稳定", "#b7dbd7");
    } else this.combatText(unit, `死亡豁免 · 成功 ${saves.successes}/3`, "#b7dbd7");
  }

  hurt(unit, damage, { critical = false, shield = false, save = false, angle = 0, physical = false, damageType,
    secondary, source, attacker = source, trap, reportSource = attacker, magicMissile = false, spellDamage = false } = {}) {
    if (SPELL_RUNTIME.has(this,unit,"banished")) return;
    const downed = this.downed(unit);
    if (unit.hp <= 0 && !downed) return;
    if (magicMissile && SPELL_RUNTIME.has(this,unit,"shield")) return "shield";
    const resistanceWard=magicMissile ? SPELL_RUNTIME.effect(this,unit,"resistance") : null;
    const wardUsed=resistanceWard?.used;
    const adjusted = (amount,type,isPhysical) => {
      const immune = type === "火焰" && DATA.monsters[unit.type]?.fireImmune ||
        type === "寒冷" && DATA.monsters[unit.type]?.coldImmune;
      if (amount > 0 && SPELL_EFFECTS["absorb-elements"].types.includes(type) && !immune &&
          !SPELL_RUNTIME.resistance(this,unit,type) &&
          this.unitStats(unit.faction,unit.type,unit.level).prepared?.includes("absorb-elements")) {
        this.castSpell("absorb-elements",{caster:unit,type,slot:this.lowestSpellSlot(unit,1),
          event:{kind:"elementalDamage",at:this.clock,caster:unit,type,damage:amount}});
      }
      const resistant = isPhysical && DATA.raiders[unit.type]?.physicalResist || !(spellDamage && attacker &&
        this.unitStats(attacker.faction,attacker.type,attacker.level).elementalAdept === type) &&
        SPELL_RUNTIME.resistance(this,unit,type);
      if ((immune || resistant) && type && amount > 0 && attacker?.faction === "raiders" &&
          this.advancedRaid() && this.sight(attacker,unit)) {
        (this.advancedState().resistance[unit.id] ??= {})[type] = immune ? 2 : 1;
      }
      if (immune) return 0;
      if (type === "毒素" && DATA.raiders[unit.type]?.poisonImmune) return 0;
      amount = SPELL_RUNTIME.reduceDamage(this,unit,amount,type);
      return (isPhysical && unit.ragingUntil > this.clock) ||
        (type === "毒素" && DATA.raiders[unit.type]?.poisonResist) || resistant ?
        Math.floor(amount/2) : amount;
    };
    let drainDamage = 0;
    let reduceMax = false;
    let fireDamage = 0;
    damage = adjusted(damage,damageType,physical);
    if (damageType === "火焰") fireDamage += damage;
    for (const part of Array.isArray(secondary) ? secondary : secondary ? [secondary] : []) {
      const value = adjusted(part.amount,part.type,["钝击","穿刺","挥砍"].includes(part.type));
      damage += value;
      if (part.drain) drainDamage += value;
      if (part.reduceMax && value > 0) reduceMax = true;
      if (part.type === "火焰") fireDamage += value;
    }
    if (attacker?.faction === "raiders") {
      const dmgPct = this.raiderDifficulty(attacker.type, this.openingDay, attacker.level).damage;
      damage = Math.round(damage * dmgPct / 100);
      drainDamage = Math.round(drainDamage * dmgPct / 100);
    }
    if (magicMissile && unit.hp>0) {
      const loss=Math.max(0,damage-(unit.arcaneWard ?? 0)-(unit.tempHp ?? 0));
      if ((loss>=unit.hp || loss*4>=unit.maxHp) &&
          this.unitStats(unit.faction,unit.type,unit.level).prepared?.includes("shield") &&
          this.castSpell("shield",{caster:unit,slot:this.lowestSpellSlot(unit,1),event:{kind:"wouldHit",at:this.clock,caster:unit}}).ok) {
        if (resistanceWard) {
          if (wardUsed==null) delete resistanceWard.used;
          else resistanceWard.used=wardUsed;
        }
        return "shield";
      }
    }
    if (unit.arcaneWard > 0 && damage > 0) {
      const absorbed = Math.min(damage,unit.arcaneWard);
      unit.arcaneWard -= absorbed;
      damage -= absorbed;
      this.combatText(unit,"防护结界 −"+absorbed);
      if (!damage) return;
    }
    if (DATA.raiders[unit.type]?.uncanny && source && this.sight(unit,source) && damage>0 &&
        SPELL_RUNTIME.canReact(this,unit) && (physical || critical)) {
      damage = Math.floor(damage/2);
      unit.reactionAt = this.clock+DATA.round;
      this.combatText(unit,"直觉闪避");
    }
    if (damage > 0) {
      SPELL_RUNTIME.endSleep(this,unit);
      if (unit.faction === "raiders") {
        unit.lastHurtAt = this.clock;
        if (attacker?.faction === "monsters") this.reportRaiderFight(unit,attacker);
      }
    }
    const absorbed = Math.min(unit.tempHp ?? 0, damage);
    if (absorbed) unit.tempHp -= absorbed;
    if (downed) {
      if (damage - absorbed >= unit.maxHp) this.killRaider(unit);
      else if (damage > 0) this.failDeathSave(unit, critical ? 2 : 1);
      return;
    }
    const color = unit.faction === "raiders" ? "#ffb08c" : "#a4f0d6";
    const before = unit.hp;
    unit.hp = Math.max(0, unit.hp - (damage - absorbed));
    if (fireDamage > 0 && damage > 0 && DATA.raiders[unit.type]?.regeneration) unit.regenerationBlocked = true;
    if (drainDamage > 0 && attacker?.hp > 0) {
      const drained = before-unit.hp-Math.min(before,Math.max(0,damage-drainDamage-absorbed));
      const healed = this.restoreHealth(attacker,Math.max(0,drained),"drain");
      if (healed) this.combatText(attacker,"汲血 +"+healed,"#d4b2e6");
      if (reduceMax && drained > 0) {
        unit.maxHp = Math.max(0,unit.maxHp-drained);
        unit.hp = Math.min(unit.hp,unit.maxHp);
      }
    }
    BATTLE_ANALYSIS.damage(this,unit,before-unit.hp+absorbed,reportSource,trap);
    if ((unit.markTarget != null || unit.concentration != null) && damage > 0 &&
        (!unit.hp || !this.savingThrow(unit, "con", Math.min(30, Math.max(10, Math.floor(damage / 2))), null, { isConcentration: true }))) {
      SPELL_RUNTIME.endConcentration(unit);
    }
    if (!damage) {
      if (save) {
        this.combatText(unit, "豁免 · 0", "#c4deed");
      } else if (shield) {
        this.combatText(unit, "格挡", "#e2eaff");
        this.sparks(unit, angle, "#d6e6ff", "shield");
        this.onEvent("sound", "shield");
      } else {
        this.combatText(unit, "未命中");
        this.onEvent("sound", "miss");
      }
      return;
    }
    const damageColor = critical ? "#ffd07a" : color;
    this.combatText(unit, (critical ? "暴击 " : save ? "豁免 " : "") + "−" + damage, damageColor, critical);
    this.sparks(unit, angle, damageColor, critical ? "critical" : "hit");
    unit.flashUntil = this.clock + 0.16;
    this.onEvent("sound", critical ? "critical" : "impact");
    if (unit.hp > 0) {
      if (damage > 0 && attacker?.faction && attacker.faction !== unit.faction && attacker.hp > 0 &&
          this.unitStats(unit.faction, unit.type, unit.level).prepared?.includes("hellish-rebuke")) {
        const slot = this.lowestSpellSlot(unit, 1);
        if (slot > 0) {
          this.castSpell("hellish-rebuke", {
            caster: unit, target: attacker, slot,
            event: { kind: "tookDamage", at: this.clock, caster: unit }
          });
        }
      }
      if (unit.faction === "raiders" && before > unit.maxHp * 0.28 && unit.hp <= unit.maxHp * 0.28) {
        const greedy = (unit.type === "thug" || unit.type === "barbarian") && !this.raid.retreat &&
          !unit.fleeing && this.units.some(other => other.hp > 0 && other.faction === unit.faction && this.carried(other) > 0);
        this.speak(unit, greedy ? "greedyStays" : "wounded", { key: "wounded." + unit.id, priority: 3 });
      }
      return;
    }
    if (unit.swing) {
      this.effects = this.effects.filter(effect => effect.kind !== "swing" || effect.source !== unit.id);
      delete unit.swing;
    }
    delete unit.combo;
    this.effects.push({ kind: "ring", x: unit.x, y: unit.y, radius: 0.5, color, until: this.clock + 0.55 });
    if (unit.faction === "raiders") {
      delete unit.firstAidFailed;
      unit.deathSaves = { successes: 0, failures: unit.deathSaves?.failures ?? 0, nextAt: this.nextDeathSave(unit) };
      if (this.raid.boss != null) {
        if (unit.vaultProof) this.raid.proofDrop = this.cellAt(unit.x,unit.y);
        delete unit.vaultProof;
        delete unit.wolfUntil;
        this.bossCue(unit.type,"down");
      }
      unit.step = null;
      unit.target = null;
      delete unit.ragingUntil;
      this.movement.delete(unit);
      this.checkFinishingAt = this.clock;
      this.invalidateSpeech();
      const witness = this.nearbyRaider(unit);
      const survivors = this.livingRaiders();
      const instantDeath = damage - absorbed - before >= unit.maxHp || DATA.raiders[unit.type]?.undead;
      if (survivors.length > 1 && witness) {
        const greedy = witness.level <= 1 && (witness.type === "thug" || witness.type === "burglar");
        const allowed = [0, 2];
        if (DATA.raiders[unit.type].range <= 5 && !DATA.raiders[unit.type].healAbility) allowed.push(1);
        if (survivors.some(ally => ally !== witness && ["cleric", "noviceCleric"].includes(ally.type))) allowed.push(3);
        this.speak(witness, greedy ? "greedyDowned" : "downed",
          { key: "downed." + unit.id, priority: 4, allowed: greedy ? undefined : allowed });
      }
      if (unit.loot.length) {
        const search = this.raid.search;
        const cell = this.cellAt(unit.x, unit.y);
        const drop = search.drops.find(item => item.cell === cell);
        if (drop) drop.loot.push(...unit.loot);
        else search.drops.push({ cell, loot: unit.loot });
        unit.loot = [];
        search.planAt = 0;
        this.writeLog("携宝者倒下，宝藏掉在原地。");
        const recovered = this.units.reduce((sum, ally) => ally.faction === "raiders" && ally.hp > 0 ?
          sum + this.carried(ally) : sum, this.raid.stolen);
        const stillReady = this.raid.tactics === "snatch" ? recovered > 0 : recovered >= this.raid.capacity;
        if (this.raid.packed && !stillReady && !this.raid.fearRetreat) {
          this.raid.retreat = false;
          this.raid.packed = false;
          search.goal = null;
          for (const ally of this.units) {
            if (ally.faction === "raiders") ally.step = null;
          }
        }
      }
      if (instantDeath) this.killRaider(unit);
      else this.writeLog(`${DATA.raiders[unit.type].name}倒地，开始进行死亡豁免。`);
    } else {
      if (this.raid) BATTLE_ANALYSIS.active(this).guardDown++;
      this.writeLog(`${DATA.monsters[unit.type].name}倒下，将在休整时恢复。`, "loss");
    }
  }

  killRaider(unit) {
    if (!this.downed(unit)) return;
    const lastWords = DATA.raiders[unit.type]?.lines?.death;
    if (lastWords) unit.speech = {text:lastWords,until:this.clock+5,lastWords:true};
    const bounty = this.recordRaiderDeath(unit);
    const survivors = this.livingRaiders();
    if (survivors.length === 1 && !this.pending.length && !this.units.some(ally => this.downed(ally))) {
      this.speak(survivors[0], "lastSurvivor");
    }
    this.writeLog(`${DATA.raiders[unit.type].name}死亡，回收 ${bounty} 金币。`, "gain");
  }

  recordRaiderDeath(unit, stranded = false) {
    this.admitWaitingRaider(unit);
    unit.hp = 0;
    delete unit.deathSaves;
    if (stranded) {
      unit.strandedDeath = true;
      this.raid.strandedDeaths = (this.raid.strandedDeaths ?? 0) + 1;
    } else this.raid.killed++;
    const bounty = this.unitStats("raiders", unit.type, unit.level).bounty;
    unit.corpseAt = this.clock;
    unit.killBounty = bounty;
    unit.deathRaid = this.raid.number;
    unit.deathCell = this.cellAt(unit.x,unit.y);
    BATTLE_ANALYSIS.increment(BATTLE_ANALYSIS.active(this).deaths,unit.deathCell);
    this.specialOutcome(unit,false);
    this.raid.earned += bounty;
    this.gold += bounty;
    return bounty;
  }

  onCorpseRevived(corpse, spellId = "revivify") {
    const current = corpse.deathRaid == null || corpse.deathRaid === this.raid.number;
    const countKey = corpse.strandedDeath ? "strandedDeaths" : "killed";
    corpse.hp = 1;
    delete corpse.deathSaves;
    const bounty = corpse.killBounty ?? 0;
    const records = current ? [this.raid] : [this.total, ...(this.lastAnalysis?.waves ?? []).filter(wave => wave.number === corpse.deathRaid),
      ...(this.lastRaid?.number === corpse.deathRaid ? [this.lastRaid] : [])];
    for (const record of records) {
      record[countKey] = Math.max(0, (record[countKey] ?? 0) - 1);
      record.earned = Math.max(0, record.earned - bounty);
      if (bounty) record.revivedBounty = (record.revivedBounty ?? 0) + bounty;
    }
    const deaths = current ? this.raid.analysis?.deaths :
      this.lastAnalysis?.waves.find(wave => wave.number === corpse.deathRaid)?.deaths;
    if (deaths?.[corpse.deathCell] > 0 && !--deaths[corpse.deathCell]) delete deaths[corpse.deathCell];
    this.gold = Math.max(0, this.gold - bounty);
    if (bounty) this.writeLog(`${DATA.raiders[corpse.type].name}被复活，扣回 ${bounty} 金币赏金。`, "loss");
    for (const key of ["corpseAt", "killBounty", "deathRaid", "deathCell", "firstAidFailed", "strandedDeath"]) delete corpse[key];
    if (!current && this.raid.boss == null) corpse.awaitingParty = true;
    if (ADVENTURERS.cards[corpse.type]) {
      this.specialRoster[corpse.type] = { state: "visiting" };
      this.newsQueue = this.newsQueue.filter(entry => entry.id !== corpse.type + "Dead" || entry.day !== this.raidDay + 1);
    }
    this.combatText(corpse, current ? SPELLS.get(spellId).name : "五环复活");
    this.showSpellPulse(corpse, { motif: "heal", color: "#ffe4a4" }, "impact", 0, .78);
  }

  tryRevive(caster, stats, dt = 0) {
    if ((!stats.prepared?.includes("revivify") && !stats.prepared?.includes("raise-dead")) || !caster.diamonds ||
        caster.awaitingParty || caster.combo || caster.ready > this.clock || caster.slotUntil > this.clock ||
        SPELL_RUNTIME.incapacitated(this, caster) || SPELL_RUNTIME.silence(this, caster)) return false;
    const currentWave = ally => ally.deathRaid == null || ally.deathRaid === this.raid.number;
    const spellFor = ally => currentWave(ally) ? "revivify" : "raise-dead";
    const slotFor = ally => this.lowestSpellSlot(caster, currentWave(ally) ? 3 : 5);
    const corpse = this.units.filter(ally => ally.faction === caster.faction && ally.hp === 0 && ally.corpseAt != null &&
      slotFor(ally) > 0 && this.clock - ally.corpseAt <= 60 && this.distance(caster, ally) <= 6 && this.sight(caster, ally))
      .sort((a, b) => a.corpseAt - b.corpseAt)[0];
    if (!corpse) return false;
    if (this.combatDistance(caster, corpse) > fiveFootReach) {
      if (dt && this.advancedRaid() && !this.raid.retreat && this.localAidSafe(corpse, caster) &&
          this.advancedSafeRoute(caster, this.cellAt(corpse.x, corpse.y))) {
        return this.walk(caster, this.cellAt(corpse.x, corpse.y), dt);
      }
      return false;
    }
    const spellId = spellFor(corpse);
    const material = { gold: currentWave(corpse) ? 300 : 500 };
    const result = this.castSpell(spellId, { caster, target: corpse, slot: slotFor(corpse), material });
    if (!result.ok) return false;
    if (material.spent) caster.diamonds--;
    this.syncHealSlots(caster);
    return true;
  }

  specialOutcome(unit,escaped,amount=0) {
    const card = ADVENTURERS.cards[unit.type];
    if (!card) return;
    let id = unit.type + (escaped ? "Escaped" : "Dead");
    if (unit.type === "victor" && escaped && amount) {
      id = "victorRich";
      this.victorMapsDay = this.raidDay+1;
    }
    const returns = escaped && card.returns && (card.returnChance == null || this.roll(100) <= card.returnChance*100);
    this.specialRoster[unit.type] = returns ? {
      state:"returning",returnDay:this.raidDay + (unit.type === "jack" ? 6+this.roll(8) : 14)
    } : {state:escaped ? "retired" : "dead"};
    if (GAZETTE.articles[id]) this.newsQueue.push({id,day:this.raidDay+1});
  }

  checkDanger(raiders) {
    if (this.pending.length || !raiders.length || this.raid.withdrawn) return;
    if (this.raid.retreat && this.advancedRaid()) {
      this.raid.fightingDanger = false;
      return;
    }
    if (this.raid.fearRetreat) {
      this.raid.retreat = true;
      this.raid.fightingDanger = false;
      return;
    }
    const budget = raiders.reduce((sum,unit) => sum + (threatBudget[unit.level] ??
      advancedThreatBudget[Math.min(20,unit.level)-6] ?? threatBudget[5]),0);
    let visibleXP = 0;
    let danger;
    let witness;
    for (const guard of this.units) {
      if (guard.faction !== "monsters" || guard.hp <= 0) continue;
      const observer = raiders.find(unit => !(unit.blindUntil > this.clock) && !SPELL_RUNTIME.has(this,unit,"blind") &&
        !SPELL_RUNTIME.concealed(this,unit,guard) && this.distance(unit,guard) <= DATA.raiders[unit.type].sight &&
        this.sight(unit,guard));
      if (!observer) continue;
      const xp = DATA.monsters[guard.type].xp ?? 0;
      visibleXP += xp;
      if (!danger || xp > DATA.monsters[danger.type].xp) {
        danger = guard;
        witness = observer;
      }
    }
    if (!danger || visibleXP < Math.ceil(budget * 1.25)) {
      this.raid.fightingDanger = !this.raid.fearRetreat && raiders.length>=2 &&
        (this.raid.dangerUntil ?? 0)>this.clock && this.units.some(unit=>unit.id===this.raid.dangerId && unit.hp>0);
      return;
    }
    this.raid.fightingDanger = false;
    if (raiders.length === 1) {
      if (!this.raid.fearRetreat) {
        if (!this.raid.retreat) this.retreat("最后一名冒险者发现高危怪物，立即撤退。","dangerAlone",witness);
        else this.speak(witness,"dangerAlone",{priority:6});
      }
      this.raid.fearRetreat = true;
      return;
    }
    if (this.raid.fearRetreat) return;
    const loaded = raiders.some(unit=>this.carried(unit)>0);
    const commitment = (this.raid.visitedRooms?.length ?? 0) >= 4 || this.raid.touchedTreasure || loaded;
    if (!commitment) {
      if (!this.raid.retreat) this.retreat("冒险队发现守军过强，立即折返。","dangerShallow",witness);
      this.raid.fearRetreat = true;
      return;
    }
    if (this.advancedRaid() && !this.pending.length && raiders.length <= this.raid.size / 2 &&
        raiders.every(unit => !this.advancedHealing(unit) && unit.hp * 2 <= unit.maxHp) &&
        (this.advancedSafeRoute(witness,DATA.entrance) ||
          this.route(this.cellAt(witness.x,witness.y),DATA.entrance,null,this.raid.search.tiles,witness) !== null)) {
      this.retreat("冒险队减员且治疗耗尽，沿已探明的安全路线撤离。");
      this.raid.fearRetreat = true;
      return;
    }
    this.raid.fightingDanger = true;
    this.raid.dangerId = danger.id;
    this.raid.dangerUntil = this.clock+2;
    this.raid.retreat = false;
    if (!this.raid.retreat) {
      const named = raiders.find(unit=>DATA.raiders[unit.type].lines?.deep && this.sight(unit,danger));
      this.speak(named ?? witness,"dangerDeep",{priority:5,allowed:loaded ? undefined : [0,2,3]});
    }
  }

  ambushZone(unit, target) {
    const cell = unit.orders?.ambush;
    if (cell == null) return true;
    const room = this.roomAt(cell);
    return room ? this.roomAt(this.cellAt(target.x,target.y)) === room :
      this.distance(target,this.point(cell)) <= 1.08;
  }

  planFinishingBlows() {
    if (this.clock < this.checkFinishingAt) return;
    this.checkFinishingAt = this.clock + 0.2;
    for (const [guard, target] of this.finishTargets) {
      if (guard.hp <= 0 || guard.battleOrder || !this.downed(target) ||
          (!guard.ambushTriggered && !this.ambushZone(guard,target))) this.finishTargets.delete(guard);
    }
    const downed = this.units.filter(unit => this.downed(unit));
    if (!downed.length) return;
    const guards = this.units.filter(unit => unit.faction === "monsters" && unit.hp > 0 && !unit.battleOrder && this.canFight(unit));
    const assigned = new Set(this.finishTargets.values());
    const tiles = this.guardTerrain();
    for (const target of downed) {
      if (assigned.has(target)) {
        this.safetyWake.delete(target);
        continue;
      }
      const targetCell = this.cellAt(target.x, target.y);
      let best = null;
      let bestScore = Infinity;
      let reachable = false;
      if (tiles[targetCell]) {
        for (const guard of guards) {
          if (!guard.ambushTriggered && !this.ambushZone(guard,target)) continue;
          const stats = DATA.monsters[guard.type];
          if ((stats.ranged ?? stats.range > 5) && !stats.meleeFallback) continue;
          const distance = this.combatDistance(guard,target);
          const span = this.unitSpan(stats);
          const path = distance <= fiveFootReach && this.sight(guard,target) ? [] :
            this.adjacent(targetCell)
              .filter(cell => this.fitsAt(cell, span, tiles) &&
                !guards.some(other => other !== guard && this.footprint(this.cellAt(other.x, other.y), this.unitSpan(DATA.monsters[other.type])).includes(cell)))
              .map(cell=>this.route(this.cellAt(guard.x,guard.y),cell,null,tiles,guard))
              .filter(Boolean).sort((a,b)=>a.length-b.length)[0];
          if (!path) continue;
          reachable = true;
          const score = path.length + distance * 0.1;
          if (score < bestScore && !this.finishTargets.has(guard)) {
            best = guard;
            bestScore = score;
          }
        }
      }
      if (reachable) {
        this.safetyWake.delete(target);
        if (best) this.finishTargets.set(best, target);
      } else if (target.deathSaves.nextAt === null) {
        const wakeAt = this.safetyWake.get(target) ?? this.clock + 1.5;
        if (this.clock >= wakeAt) {
          this.safetyWake.delete(target);
          this.restoreHealth(target, 1, "safe");
          this.combatText(target, "起身 +1", "#9ce8a5");
        } else this.safetyWake.set(target, wakeAt);
      }
    }
  }

  stateFor(unit) {
    if (!this.movement.has(unit)) this.movement.set(unit, {});
    return this.movement.get(unit);
  }

  guardInteractCells(unit, targetCell, tiles = this.guardTerrain()) {
    const here = this.cellAt(unit.x, unit.y);
    const span = this.unitSpan(DATA.monsters[unit.type]);
    const targetPoint = this.point(targetCell);
    const candidates = [targetCell, ...this.adjacent(targetCell)];
    return candidates.filter(cell => this.fitsAt(cell, span, tiles) &&
      this.distance(this.point(cell), targetPoint) <= 1.09 &&
      this.sight(this.point(cell), targetPoint, true) &&
      this.route(here, cell, null, tiles, unit) !== null);
  }

  commandGuard(id, kind, target = null) {
    const unit = this.units.find(other=>other.id === id && other.faction === "monsters" && other.hp > 0);
    if (!this.raid || this.raid.finishedAt || !unit) return "没有可指挥的守军。";
    const span = this.unitSpan(DATA.monsters[unit.type]);
    const tiles = this.guardTerrain();
    if (kind === "move") {
      if (!Number.isInteger(target) || !this.fitsAt(target,span,tiles) ||
          !this.route(this.cellAt(unit.x,unit.y),target,null,tiles,unit)) return "守军无法到达这格。";
      if (MECHANISMS.trigger(this, target)?.type === "plate" && !MECHANISMS.canOperate(this, unit)) {
        return "智力 5 及以下的守军无法主动踩踏板。";
      }
    } else if (kind === "focus") {
      const enemy = this.units.find(other=>other.id === target && other.faction === "raiders" && other.hp > 0);
      if (!enemy || !this.canFight(enemy) || this.distance(unit,enemy) === Infinity) return "请选择同层的可攻击目标。";
    } else if (kind === "focusFamiliar") {
      const pet = this.familiarTarget(target);
      if (!pet || !this.canFight(pet) || this.distance(unit, pet) === Infinity) return "请选择同层的敌方魔宠。";
    } else if (kind === "lever") {
      if (!MECHANISMS.canOperate(this, unit)) return "智力 5 及以下的守军无法操作拉杆。";
      const setup = MECHANISMS.trigger(this, target);
      const signal = this.raid.mechanisms?.signals[target];
      if (!setup || !["lever", "holdLever"].includes(setup.type) || !signal || signal.disabled) {
        return "请选择可用的拉杆或持续拉杆。";
      }
      if (!this.guardInteractCells(unit, target, tiles).length) return "守军无法到达该拉杆附近。";
    } else if (kind === "clearWeight") {
      if (!MECHANISMS.canOperate(this, unit)) return "智力 5 及以下的守军无法移开重物。";
      const setup = MECHANISMS.trigger(this, target);
      const signal = this.raid.mechanisms?.signals[target];
      if (setup?.type !== "plate" || !signal?.weight || signal.disabled) return "这里没有需要移开的重物。";
      if (!this.guardInteractCells(unit, target, tiles).length) return "守军无法到达该压力板附近。";
    } else if (kind !== "hold" && kind !== "auto") return "无效的战斗指令。";
    if (kind !== "hold") {
      for (const [c, signal] of Object.entries(this.raid.mechanisms?.signals ?? {})) {
        if (signal.holder === unit.id && !(kind === "lever" && Number(c) === target)) {
          delete signal.holder;
        }
      }
    }
    if (kind === "auto") delete unit.battleOrder;
    else unit.battleOrder = {kind,target};
    unit.step = null;
    this.movement.delete(unit);
    this.finishTargets.delete(unit);
    return null;
  }

  terrainFor(unit) {
    return unit.faction === "raiders" ? this.raid.search.tiles : this.guardTerrain();
  }

  clearStep(unit, to, tiles, throughOpenDoor = false) {
    const offsets = [[0, 0], [0.22, 0], [-0.22, 0], [0, 0.22], [0, -0.22]];
    return offsets.every(([x, y]) => {
      const from = { x: unit.x + x, y: unit.y + y };
      const target = { x: to.x + x, y: to.y + y };
      return this.trace(from, target, cell =>
        (WORLD.walkable(tiles[cell]) && tiles[cell] !== 2) || (throughOpenDoor && tiles[cell] === 2 && this.doorOpen(cell)));
    });
  }

  walk(unit, target, dt) {
    if (SPELL_RUNTIME.incapacitated(this,unit) || SPELL_RUNTIME.restraint(this,unit) ||
        this.prone(unit) || unit.restrainedUntil > this.clock) return false;
    const here = this.cellAt(unit.x, unit.y);
    const tiles = this.terrainFor(unit);
    if (!WORLD.walkable(tiles[here]) || !WORLD.walkable(tiles[target])) return false;
    const move = this.stateFor(unit);
    if (move.goal !== target) {
      move.goal = target;
      move.retryAt = 0;
      move.waitingForTraffic = false;
      unit.step = null;
    }
    if (move.yieldStair) {
      const { cell, landing, until } = move.yieldStair;
      if (this.clock < until && this.units.some(other => other !== unit && other.hp > 0 &&
          this.distance(other,landing) < .72)) {
        const aside = this.point(cell);
        if (this.distance(unit,aside) > .08) this.moveToward(unit,aside,dt,tiles);
        return true;
      }
      delete move.yieldStair;
      unit.step = null;
    }
    if (move.retryAt > this.clock) return Boolean(move.waitingForTraffic);
    if (!unit.step) {
      const enemies = this.units.filter(other => other.hp > 0 && other.faction !== unit.faction);
      const occupied = new Set(enemies.flatMap(other => this.footprint(this.cellAt(other.x,other.y),
        this.unitSpan(DATA.groups[other.faction][other.type]))));
      const avoided = unit.knownTraps?.filter(cell => this.trapStates.some(trap => trap.cell === cell && !trap.disabled &&
        trap.ready <= this.clock)) ?? [];
      const careful = avoided.length ? this.route(here, target, new Set([...occupied, ...avoided]), tiles, unit) : null;
      if (unit.type === "ranger" && careful && !this.raid.spoken?.rangerDetour) {
        const direct = this.route(here, target, occupied, tiles, unit);
        if (direct?.some(cell => avoided.includes(cell))) {
          const first = this.point(careful[0] ?? here);
          const forward = this.point(direct[0] ?? here);
          const left = (forward.x - unit.x) * (first.y - unit.y) < (forward.y - unit.y) * (first.x - unit.x);
          this.speak(unit, "rangerDetour", { priority: 2, allowed: left ? undefined : [1, 2] });
        }
      }
      let path = careful || this.route(here, target, occupied, tiles, unit) || this.route(here, target, null, tiles, unit);
      if (!path) {
        move.retryAt = this.clock + 0.17;
        move.waitingForTraffic = false;
        return false;
      }

      let tilesToAvoid = careful ? new Set(avoided) : new Set();
      if (move.waitingForTraffic || (move.detourUntil ?? 0) > this.clock) {
        const allies = this.units.filter(other => other !== unit && other.hp > 0 &&
          other.faction === unit.faction && this.distance(unit, other) < 2.2)
          .flatMap(other => this.footprint(this.cellAt(other.x,other.y),this.unitSpan(DATA.groups[other.faction][other.type])));
        const blocked = new Set([...occupied, ...tilesToAvoid, ...allies]);
        const detour = this.route(here, target, blocked, tiles, unit);
        if (detour && detour.length <= path.length + 1 &&
            ((move.detourUntil ?? 0) > this.clock || this.clock - (unit.blockedSince ?? this.clock) >= 0.35)) {
          path = detour;
          tilesToAvoid = new Set([...tilesToAvoid, ...allies]);
          if (move.waitingForTraffic) move.detourUntil = this.clock + 0.9;
        }
      }
      let next = path[0] ?? here;
      if (this.stairAt(here) === next) {
        const center = this.point(here);
        if (this.distance(unit, center) > 0.08) return this.moveToward(unit, center, dt, tiles);
        const landing = this.point(next);
        const blockers = this.units.filter(other => other !== unit && other.hp > 0 && this.distance(other,landing) < .62);
        if (blockers.length) {
          // Opposing traffic must clear one end before another unit enters the stairs.
          if (blockers.some(other => this.stateFor(other).goal != null &&
              WORLD.floorOf(this.stateFor(other).goal) === WORLD.floorOf(here))) {
            const aside = this.adjacent(here).find(cell => WORLD.walkable(tiles[cell]) && tiles[cell] !== 2 &&
              !this.units.some(other => other !== unit && other.hp > 0 && this.distance(other,this.point(cell)) < .62));
            if (aside != null && here < next) {
              move.yieldStair = {cell:aside,landing,until:this.clock+2};
              this.moveToward(unit,this.point(aside),dt,tiles);
            }
          }
          return true;
        }
        if ((unit.faction === "raiders" && this.advancedRaid() && !this.advancedCrossing(unit,landing,target)) ||
            !MECHANISMS.cross(this,unit,next) || !this.opportunityAttacks(unit,landing)) return false;
        Object.assign(unit, landing, { step: null });
        return true;
      }
      const smoothingTiles = tilesToAvoid.size ? tiles.map((value, cell) => tilesToAvoid.has(cell) ? 0 : value) : tiles;
      for (const cell of path.slice(1, 5)) {
        const point = this.point(cell);
        if (path.slice(0,path.indexOf(cell)+1).some(step => tiles[step] === 6) || tiles[here] === 6 ||
            this.unitSpan(DATA.groups[unit.faction][unit.type]) > 1 ||
            tiles[here] === 2 || tiles[cell] === 2 || !this.clearStep(unit, point, smoothingTiles)) continue;
        const dx = point.x - unit.x;
        const dy = point.y - unit.y;
        const lengthSquared = dx * dx + dy * dy;
        const blocked = enemies.some(enemy => {
          const projection = ((enemy.x - unit.x) * dx + (enemy.y - unit.y) * dy) / lengthSquared;
          if (projection <= 0 || projection >= 1) return false;
          return Math.hypot(enemy.x - unit.x - projection * dx, enemy.y - unit.y - projection * dy) < 0.62;
        });
        if (!blocked) next = cell;
      }
      unit.step = { cell: next };
    }
    const goal = this.point(unit.step.cell);
    const moved = this.moveToward(unit, goal, dt, tiles);
    if (moved) {
      move.waitingForTraffic = false;
      if (this.distance(unit, goal) < 0.0001) unit.step = null;
      return true;
    }
    unit.step = null;
    move.waitingForTraffic = Boolean(move.collision);
    move.retryAt = this.clock + (move.waitingForTraffic ? 0.18 : 0.12);
    return move.waitingForTraffic;
  }

  moveToward(unit, goal, dt, tiles) {
    const motion = this.stateFor(unit);
    motion.collision = false;
    if (SPELL_RUNTIME.incapacitated(this,unit) || this.prone(unit) || SPELL_RUNTIME.restraint(this,unit)) return false;
    const fear = SPELL_RUNTIME.has(this,unit,"heroism") ? null : SPELL_RUNTIME.effect(this,unit,"frightened");
    const source = fear && this.units.find(other=>other.id===fear.source);
    if (source && this.sight(unit,source) && this.distance(goal,source) < this.distance(unit,source)) return false;
    const distance = this.distance(unit, goal);
    if (distance < 0.0001 || unit.restrainedUntil > this.clock || unit.paralyzedUntil > this.clock) return false;
    const raider = unit.faction === "raiders";
    const stats = raider ? BOSS_COMBAT.form(this,unit,this.unitStats(unit.faction, unit.type, unit.level)) :
      DATA.monsters[unit.type];
    const fromCell = this.cellAt(unit.x, unit.y);
    const toCell = this.cellAt(goal.x, goal.y);
    const slowDoor = cell => this.tiles[cell] === 2 && !this.raid?.breachedDoors?.includes(cell);
    const slowed = slowDoor(toCell) || slowDoor(fromCell);
    const terrain = this.tiles[fromCell];
    const fast = SPELL_RUNTIME.has(this,unit,"haste") ? 2 : 1;
    const long = SPELL_RUNTIME.has(this,unit,"longstrider") ? 10 : 0;
    const slowedBySpell = unit.slowUntil > this.clock || SPELL_RUNTIME.has(this,unit,"slow10");
    const spiritSlow = unit.faction === "monsters" && SPELL_RUNTIME.zoneAt(this,unit,"spiritGuardians");
    const baseSpeed = terrain === 6 ? stats.swim || stats.speed : Math.max(stats.speed,stats.fly ?? 0);
    const speed = Math.max(0, baseSpeed * fast * (unit.chargeUntil > this.clock ? 1.35 : 1) *
      (spiritSlow ? .5 : 1) + long - (slowedBySpell ? 10 : 0));
    const pace = speed / DATA.feetPerTile / DATA.round;
    const thorns = this.raid?.thorns?.find(area => area.until > this.clock && this.distance(area,unit) <= 4 &&
      this.units.some(source => source.id === area.source && source.hp > 0 && source.concentration === area.id));
    const ice = SPELL_RUNTIME.zoneAt(this,unit,"ice","swarm","web","entangle");
    const difficult = ice || thorns || this.greaseAt(unit) || this.squeezing(unit) || (terrain === 6 && !stats.swim);
    const doorPace = raider ? 0.62 + (stats.door ?? 0) + 0.13 * Number(this.hasNews("miners")) -
      0.19 * Number(this.hasNews("locksmiths")) : 0.62;
    const exploring = raider && !unit.target && !unit.fleeing && !this.raid?.retreat && this.hasNews("detox");
    const hurrying = unit.trapHurryUntil > this.clock;
    const travel = Math.min(distance, pace * dt * (unit.target ? 1 : 1.65) * (slowed ? doorPace : 1) *
      (difficult ? 0.5 : 1) * (exploring ? 0.82 : 1) * (hurrying ? 1.25 : 1));
    if (!travel) return false;
    const angle = Math.atan2(goal.y - unit.y, goal.x - unit.x);
    motion.intentAngle = angle;
    let trial = travel >= distance ? goal :
      { x: unit.x + travel * Math.cos(angle), y: unit.y + travel * Math.sin(angle) };
    let trialCell = this.cellAt(trial.x,trial.y);
    const span = this.unitSpan(stats);
    if (span === 1 && !WORLD.walkable(tiles[trialCell])) {
      const slideX = { x: trial.x, y: unit.y };
      const slideY = { x: unit.x, y: trial.y };
      const pick = [slideX, slideY].find(cand => WORLD.walkable(tiles[this.cellAt(cand.x, cand.y)]) &&
        this.distance(cand, goal) < distance - 0.001);
      if (!pick) return false;
      trial = pick;
      trialCell = this.cellAt(trial.x, trial.y);
    }
    if (raider && this.advancedRaid() && !this.advancedCrossing(unit,trial,motion.goal)) return false;
    if (!WORLD.walkable(tiles[trialCell]) || (span > 1 && trialCell !== fromCell &&
        !this.fitsAt(trialCell,span,tiles))) return false;
    if (trialCell!==fromCell && !MECHANISMS.cross(this,unit,trialCell)) return false;
    const leavingEntry = unit.faction === "raiders" && this.entryProtected(fromCell);
    const blockers = this.units.filter(other => {
      if (other === unit || other.hp <= 0) return false;
      if (leavingEntry && other.faction !== unit.faction) return false;
      const otherSpan = this.unitSpan(DATA.groups[other.faction][other.type]);
      if (this.distance(trial,other) !== Infinity && (span > 1 || otherSpan > 1)) {
        const overlap = (first,second) => first.x+.38 > second.x-.38 && first.y+.38 > second.y-.38;
        const at = (point,length) => ({x:point.x+length-1,y:point.y+length-1});
        const hit = (point) => overlap(at(point,span),other) && overlap(at(other,otherSpan),point);
        if (hit(trial) && !hit(unit)) return true;
      }
      const separation = this.distance(trial, other);
      return separation < (other.faction === unit.faction ? 0.46 : 0.59) &&
        separation < this.distance(unit, other) - 0.001 && this.sight(trial, other);
    });
    const queue = blockers.some(other => {
      if (other.faction !== unit.faction) return true;
      const movement = this.stateFor(other);
      const sameDirection = movement.movedAt + 0.22 > this.clock && Math.cos(movement.angle - angle) > 0.5;
      const waitingAhead = movement.waitingForTraffic && movement.retryAt > this.clock &&
        Math.cos(movement.intentAngle - angle) > 0.65;
      const holdingFront = other.target != null && this.units.some(enemy => enemy.id === other.target && enemy.hp > 0 &&
        this.distance(other, enemy) <= 1.06 && this.sight(other, enemy));
      return (sameDirection || waitingAhead || holdingFront) && this.clock - (unit.blockedSince ?? this.clock) < 1.2;
    });
    if (queue || (blockers.length && this.clock - (unit.blockedSince ?? this.clock) < 0.34)) {
      motion.collision = true;
      unit.blockedSince ??= this.clock;
      return false;
    }
    if (!this.opportunityAttacks(unit,trial)) return false;
    motion.movedAt = this.clock;
    motion.angle = angle;
    motion.speed = travel / dt;
    Object.assign(unit, trial, { facing: angle });
    const crossed = this.cellAt(unit.x, unit.y);
    if (thorns && crossed !== fromCell) {
      const source = this.units.find(caster => caster.id === thorns.source);
      this.hurt(unit,this.dice([2,4,0]),{damageType:"穿刺",source});
    }
    if (!this.raid?.mechanisms && raider && crossed !== fromCell && slowDoor(crossed) && unit.hp > 0) {
      this.tryNeedle(unit,crossed);
      if (stats.breaksDoor) {
        this.breachDoor(unit, crossed);
        this.speak(unit, unit.type === "miner" ? "pickDoor" : "axeDoor", { key: "breach." + crossed, priority: 3 });
      } else if (unit.type === "rogue" || unit.type === "victor") {
        this.speak(unit, "rogueDoor", { key: "lock." + crossed, priority: 2 });
      }
    }
    if (!blockers.length) delete unit.blockedSince;
    return true;
  }

  takeCover(unit, stats, threats, dt) {
    if ((stats.abilities?.[3] ?? 0) < 8 || this.unitSpan(stats) < 2) return false;
    const archers = threats.filter(({enemy}) => DATA.raiders[enemy.type]?.range>5);
    const motion = this.stateFor(unit);
    if (!archers.length && !threats.length && motion.coverCell != null && motion.holdCoverUntil > this.clock) {
      if (this.distance(unit,this.point(motion.coverCell)) > .1) this.walk(unit,motion.coverCell,dt);
      return true;
    }
    if (!archers.length || threats.some(({distance})=>distance <= 1.06)) return false;
    const here = this.cellAt(unit.x,unit.y);
    const tiles = this.guardTerrain();
    if ((motion.coverUntil ?? 0) <= this.clock) {
      motion.coverUntil = this.clock+1;
      motion.coverCell = null;
      const exposed = archers[0].enemy;
      const path = this.route(here,this.cellAt(exposed.x,exposed.y),null,tiles,unit);
      if (path) return false;
      for (const {cell,cost} of this.reachableCells(here,null,tiles,unit)) {
        if (cost > 24) break;
        if (cell !== here && archers.every(({enemy})=>this.footprint(cell,this.unitSpan(stats))
          .every(point=>!this.sight(enemy,this.point(point))))) {
          motion.coverCell = cell;
          motion.holdCoverUntil = this.clock+6;
          break;
        }
      }
    }
    return motion.coverCell != null && this.walk(unit,motion.coverCell,dt);
  }

  approachMelee(unit, enemy, reach, dt, swinging = false) {
    const distance = this.combatDistance(unit, enemy);
    const gap = distance - reach;
    if (gap <= (swinging ? -.18 : 0) || gap > 1.6) return false;
    const fraction = (gap + .22) / this.distance(unit,enemy);
    const point = { x: unit.x + (enemy.x - unit.x) * fraction, y: unit.y + (enemy.y - unit.y) * fraction };
    const tiles = this.terrainFor(unit);
    if (!this.canFight(point) || !tiles[this.cellAt(point.x, point.y)] || !this.clearStep(unit, point, tiles, true) ||
        !this.moveToward(unit, point, dt, tiles)) return false;
    unit.step = null;
    return true;
  }

  approachingDoor(unit, destination) {
    const tiles = this.terrainFor(unit);
    const here = this.cellAt(unit.x, unit.y);
    if (tiles[here] !== 2 && !this.adjacent(here).some(cell => tiles[cell] === 2)) return false;
    const route = this.route(here, destination, null, tiles, unit);
    return Boolean(route?.length && (tiles[here] === 2 || tiles[route[0]] === 2));
  }

  canFight(point) {
    const cell = this.cellAt(point.x, point.y);
    return cell >= 0 && !this.entryProtected(cell) && !SPELL_RUNTIME.has(this,point,"banished");
  }

  canThreaten(unit, enemy, allowDowned = false) {
    return unit.hp > 0 && (enemy.hp > 0 || (allowDowned && this.downed(enemy))) && enemy.faction !== unit.faction &&
      this.canFight(unit) && this.canFight(enemy) && SPELL_RUNTIME.effect(this,unit,"charmed")?.source !== enemy.id;
  }

  rangedThreatened(unit) {
    return this.units.some(enemy => enemy.faction !== unit.faction &&
      this.combatDistance(unit,enemy) <= fiveFootReach && this.canThreaten(enemy,unit) &&
      !SPELL_RUNTIME.incapacitated(this,enemy) && !(enemy.blindUntil > this.clock) &&
      !SPELL_RUNTIME.has(this,enemy,"blind") && !SPELL_RUNTIME.concealed(this,enemy,unit) && this.sight(enemy,unit));
  }

  opportunityAttacks(unit, destination) {
    if (unit.disengagedUntil > this.clock || !this.canFight(unit)) return true;
    const landing = {x:destination.x,y:destination.y,faction:unit.faction,type:unit.type};
    for (const enemy of this.units) {
      if (enemy.faction === unit.faction || !this.canThreaten(enemy,unit) ||
          !SPELL_RUNTIME.canReact(this,enemy) || SPELL_RUNTIME.has(this,enemy,"noOpportunity") ||
          enemy.blindUntil > this.clock || SPELL_RUNTIME.has(this,enemy,"blind") ||
          SPELL_RUNTIME.concealed(this,enemy,unit)) continue;
      const stats = BOSS_COMBAT.form(this,enemy,this.unitStats(enemy.faction,enemy.type,enemy.level));
      const melee = !(stats.ranged ?? stats.range > 5) && !stats.spell;
      const range = melee ? stats.range / DATA.feetPerTile + 1e-8 : fiveFootReach;
      if (this.combatDistance(enemy,unit) > range || this.combatDistance(enemy,landing) <= range ||
          !this.sight(enemy,unit) || this.closedGratingBetween(enemy,unit)) continue;
      const profile = melee ? stats : this.unarmedStrike(stats);
      enemy.reactionAt = this.clock + DATA.round;
      const angle = Math.atan2(unit.y-enemy.y,unit.x-enemy.x);
      enemy.facing = angle;
      this.combatText(enemy,"借机攻击");
      const result = this.rollAttack(enemy,unit,profile,[],true);
      this.impact(enemy,unit,result,angle);
      SPELL_RUNTIME.clearInvisibility(this,enemy);
      if (unit.hp <= 0 || this.prone(unit) || SPELL_RUNTIME.restraint(this,unit) ||
          unit.restrainedUntil > this.clock || SPELL_RUNTIME.incapacitated(this,unit)) return false;
    }
    return true;
  }

  visibleEnemies(unit, stats, origins = [unit]) {
    if (unit.hp <= 0 || unit.blindUntil > this.clock || SPELL_RUNTIME.has(this,unit,"blind") || !this.canFight(unit)) return [];
    const charmer = SPELL_RUNTIME.effect(this,unit,"charmed")?.source;
    const threats = [];
    for (const enemy of this.units) {
      if (enemy.hp <= 0 || enemy.faction===unit.faction || enemy.id===charmer) continue;
      const distance = this.combatDistance(unit,enemy);
      if (distance > stats.sight+1e-8 || !this.canFight(enemy) || SPELL_RUNTIME.concealed(this,unit,enemy) ||
          enemy.hidden!=null && distance>1.06 && !(stats.passive>=enemy.hidden) && !this.glowing(enemy) ||
          !origins.some(origin=>this.sight(origin,enemy))) continue;
      threats.push({enemy,distance});
    }
    return threats;
  }

  chooseTarget(unit, threats, ranged) {
    const ordered = unit.battleOrder?.kind === "focus" && threats.find(entry=>entry.enemy.id === unit.battleOrder.target);
    if (ordered) return ordered;
    let chosen;
    let bestScore = Infinity;
    for (const entry of threats) {
      const enemy = entry.enemy;
      const shielded = DATA.groups[enemy.faction][enemy.type].shield;
      const bias = unit.orders?.target === "weak" ? 8 * (1 - enemy.hp / enemy.maxHp) :
        unit.orders?.target === "caster" ? 10 * Number(Boolean(DATA.raiders[enemy.type]?.spell || DATA.raiders[enemy.type]?.healAbility)) :
        unit.orders?.target === "carrier" ? 12 * Number(this.carried(enemy) > 0) : 0;
      const backline = DATA.raiders[unit.type]?.backline && (DATA.monsters[enemy.type]?.range > 5 ||
      DATA.monsters[enemy.type]?.altAttack || DATA.monsters[enemy.type]?.spellDC) ? 7 : 0;
      const tactics = unit.faction === "raiders" && this.advancedRaid() ?
        this.advancedTargetBonus(unit,entry,ranged) : 0;
      const score = entry.distance * (ranged ? 0.24 : 1) - bias - backline - tactics +
        (ranged && shielded ? 0.7 : 0) -
        (ranged ? (1 - enemy.hp / enemy.maxHp) * 2.2 : 0) -
        (enemy.id === unit.target ? 0.36 : 0);
      if (score < bestScore) {
        chosen = entry;
        bestScore = score;
      }
    }
    return chosen;
  }

  combatContact(unit, stats, personal) {
    if (personal) {
      const enemy = personal.enemy;
      unit.lastSeen = { id: enemy.id, x: enemy.x, y: enemy.y, until: this.clock + 3.3 };
      return unit.lastSeen;
    }
    const here = this.cellAt(unit.x, unit.y);
    if (unit.faction === "raiders") {
      let nearest;
      let distance = stats.sight + 2;
      for (const contact of this.contacts.values()) {
        const nextDistance = this.distance(unit, contact);
        if (contact.until > this.clock && nextDistance < distance) {
          nearest = contact;
          distance = nextDistance;
        }
      }
      if (nearest && this.cellAt(nearest.x, nearest.y) !== here) return nearest;
    }
    const memory = unit.lastSeen;
    const enemy = memory && this.units.find(other => other.id === memory.id);
    if (memory && enemy && this.canThreaten(unit, enemy) && memory.until > this.clock &&
        this.distance(unit, memory) > 0.48) return memory;
    const warning = unit.guardAlarm;
    if (!warning || warning.until <= this.clock) {
      delete unit.guardAlarm;
      return null;
    }
    const alarmEnemy = warning.id != null ? this.units.find(other => other.id === warning.id) : null;
    const nearbyActive = unit.faction === "monsters" &&
      this.activeRaiders().some(raider => this.distance(raider, warning) <= 4);
    if ((alarmEnemy && alarmEnemy.hp <= 0 && !this.downed(alarmEnemy) && !nearbyActive) ||
        (this.distance(unit, warning) <= (nearbyActive ? 0.48 : 0.95) && this.sight(unit, warning))) {
      if (!nearbyActive || this.distance(unit, warning) <= 0.48) delete unit.guardAlarm;
      return null;
    }
    return warning;
  }

  reportRaiderFight(ally,enemy) {
    if (ally.faction!=="raiders" || ally.hp<=0 || enemy?.faction!=="monsters" || enemy.hp<=0) return;
    ally.fightReport={id:enemy.id,x:enemy.x,y:enemy.y,wave:this.raid.number,until:this.clock+DATA.round+1};
  }

  raiderReinforcement(unit) {
    let contact, distance=Infinity;
    for (const ally of this.units) {
      const report=ally.fightReport;
      if (!report || ally===unit || ally.faction!=="raiders" || ally.hp<=0 || ally.awaitingParty || ally.fleeing ||
          report?.wave!==this.raid.number || report.until<=this.clock ||
          !this.units.some(enemy=>enemy.id===report.id && enemy.hp>0)) continue;
      const front=this.cellAt(ally.x,ally.y);
      if (!WORLD.walkable(this.raid.search.tiles[front])) continue;
      const enemy=this.units.find(other=>other.id===report.id && other.hp>0);
      const score=enemy ? this.distance(ally,enemy) : this.distance(unit,ally);
      if (contact && score>=distance) continue;
      contact={...report,front};
      distance=score;
    }
    return contact;
  }

  relaySites() {
    return this.placements.filter(entry => entry.type === "relay" && !this.raid?.disabledRelays?.includes(entry.cell) &&
      MECHANISMS.enabled(this,entry.cell))
      .map(entry => ({ ...this.point(entry.cell), cell:entry.cell, room: this.closedRoomAt(entry.cell) }))
      .filter(site => site.room);
  }

  alarmInReach(from, receiver) {
    return this.distance(from, receiver) <= DATA.alarmRange && this.sight(from, receiver);
  }

  receiveAlarm(unit, alarm, room, radio = alarm.radio) {
    if (radio && unit.orders?.relay != null && unit.orders.relay !== alarm.relayCell) return false;
    if (unit.guardAlarm && unit.guardAlarm.sentAt >= alarm.sentAt) return false;
    unit.guardAlarm = { ...alarm, room: room?.id ?? null, radio, forwardAt: this.clock + DATA.alarmStep };
    const movement = this.stateFor(unit);
    delete movement.tactic;
    return true;
  }

  shareRoomAlarm(from, room, alarm, guards, radio = alarm.radio) {
    for (const guard of guards) {
      if (guard !== from && this.closedRoomAt(this.cellAt(guard.x, guard.y)) === room &&
          this.alarmInReach(from, guard)) this.receiveAlarm(guard, alarm, room, radio);
    }
  }

  sendRelayAlarm(from, room, alarm, sites) {
    const sender = sites.find(site => site.room === room && this.alarmInReach(from, site));
    if (alarm.radio || !sender) return;
    const signals = this.raid.relayAlarms ??= {};
    if (signals[room.id]?.sentAt >= alarm.sentAt) return;
    if (!signals[room.id] || signals[room.id].until <= this.clock) {
      this.writeLog(room.name + "的发报器发出了警报。");
      this.speak(this.nearbyRaider(sender), "relay", { key: "relay." + room.id, priority: 3 });
    }
    signals[room.id] = { ...alarm, room: room.id, forwardAt: this.clock + DATA.alarmStep };
    if (this.hasNews("relay")) {
      const pulses = this.raid.relayPulses ??= {};
      if ((pulses[room.id] ?? 0) <= this.clock) {
        pulses[room.id] = this.clock + DATA.round;
        for (const raider of this.units) {
          if (raider.faction !== "raiders" || !this.canThreaten(from, raider) || !this.alarmInReach(sender, raider)) continue;
          raider.confusedUntil = this.clock + 0.9;
          this.combatText(raider, "混乱");
        }
      }
    }
  }

  warnGuards(victim, attacker, origin) {
    if (victim.faction !== "monsters" || !this.raid || !origin || !this.canFight(origin)) return;
    if (attacker?.faction === victim.faction) return;
    const room = this.closedRoomAt(this.cellAt(victim.x, victim.y));
    const alarm = { id: attacker?.id ?? null, x: origin.x, y: origin.y, sentAt: this.clock,
      until: this.clock + (room ? 36 : 10), radio: false };
    this.receiveAlarm(victim, alarm, room);
    if (!room) return;
    const guards = this.units.filter(unit => unit.faction === "monsters" && unit.hp > 0);
    this.shareRoomAlarm(victim, room, alarm, guards);
    this.sendRelayAlarm(victim, room, alarm, this.relaySites());
  }

  passGuardAlarms() {
    if (this.clock < (this.raid.guardSignalAt || 0)) return;
    this.raid.guardSignalAt = this.clock + DATA.alarmStep;
    const guards = this.units.filter(unit => unit.faction === "monsters" && unit.hp > 0);
    const senders = guards.flatMap(unit => {
      const alarm = unit.guardAlarm;
      const room = this.closedRoomAt(this.cellAt(unit.x, unit.y));
      return alarm?.until > this.clock && alarm.forwardAt <= this.clock && room?.id === alarm.room ?
        [{ unit, alarm, room }] : [];
    });
    const signals = this.raid.relayAlarms || {};
    for (const [id, packet] of Object.entries(signals)) if (packet.until <= this.clock) delete signals[id];
    if (!senders.length && !Object.keys(signals).length) return;
    const sites = this.relaySites();
    for (const { unit, room, alarm } of senders) {
      this.shareRoomAlarm(unit, room, alarm, guards);
      this.sendRelayAlarm(unit, room, alarm, sites);
    }
    for (const site of sites) {
      const newest = Object.values(signals).filter(alarm =>
        alarm.room !== site.room.id && alarm.forwardAt <= this.clock)
        .reduce((best, alarm) => !best || alarm.sentAt > best.sentAt ? alarm : best, null);
      if (newest) this.shareRoomAlarm(site, site.room, {...newest, relayCell:site.cell}, guards, true);
    }
  }

  combatPosition(unit, stats, contact, threats, mode) {
    const motion = this.stateFor(unit);
    const here = this.cellAt(unit.x, unit.y);
    const target = this.cellAt(contact.x, contact.y);
    const cached = motion.tactic;
    if (cached?.mode === mode && cached.until > this.clock &&
        (cached.target === target || (Number.isInteger(cached.cell) && contact.id != null && cached.enemy === contact.id &&
          this.adjacent(cached.target).includes(target)))) return cached.cell;
    const tiles = this.terrainFor(unit);
    const ranged = stats.ranged ?? stats.range > 5;
    const range = Math.min(stats.range / DATA.feetPerTile, stats.sight);
    const allies = this.units.filter(other => other !== unit && other.hp > 0 && other.faction === unit.faction);
    const enemies = threats.map(entry => entry.enemy);
    const enemy = enemies.find(entry=>entry.id === contact.id) ?? contact;
    const span = this.unitSpan(stats);
    const occupied = new Set(enemies.filter(enemy=>enemy.hp>0).flatMap(enemy => this.footprint(this.cellAt(enemy.x,enemy.y),
      this.unitSpan(DATA.groups[enemy.faction][enemy.type]))));
    const safeDistance = point => Math.min(this.distance(point, contact),
      ...enemies.map(enemy => this.distance(point, enemy)));
    const currentSafety = safeDistance(unit);
    const maxSteps = mode === "back" ? 4 : ranged ? 6 : 10;
    const queue = [{ cell: here, steps: 0 }];
    const visited = new Set([here]);
    let best = null;
    let bestScore = Infinity;
    let nearest = null;
    let nearestDistance = this.combatDistance(unit,enemy) - .15;
    for (let i = 0; i < queue.length; i++) {
      const { cell, steps } = queue[i];
      const point = this.point(cell);
      const distance = ranged ? this.distance(point,contact) :
        this.combatDistance({ ...point,faction:unit.faction,type:unit.type },enemy);
      const safety = safeDistance(point);
      const firing = distance <= range + 0.06 && this.canFight(point) && this.sight(point, contact, false, tiles) &&
        (!ranged || this.projectilePath(point, contact));
      if (mode === "engage" && cell !== here && distance < nearestDistance) {
        nearest = cell;
        nearestDistance = distance;
      }
      const eligible = mode === "back" ?
        steps > 0 && safety > currentSafety + 0.48 && safety > 1.3 :
        cell !== target && firing;
      if (eligible) {
        const crowd = allies.reduce((penalty, ally) => penalty +
          (this.cellAt(ally.x, ally.y) === cell ? 2.1 : 0) +
          (this.stateFor(ally).tactic?.cell === cell ? 1.4 : 0), 0);
        const tactics = unit.faction === "raiders" && this.advancedRaid() ?
          this.advancedPositionPenalty(unit,point,enemies,ranged,tiles) : 0;
        const score = steps * (mode === "back" ? 0.8 : 1) + crowd + tactics +
          (mode === "back" ? (firing ? 0 : 1.6) - Math.min(3.5, safety) * 1.45 :
            ranged ? Math.max(0, 2.65 - safety) * 2.35 : distance);
        if (score < bestScore) {
          best = cell;
          bestScore = score;
        }
      }
      if (steps >= maxSteps) continue;
      for (const next of this.neighbors(cell, tiles)) {
        if (visited.has(next) || next === target || !this.fitsAt(next,span,tiles) ||
            (this.raid?.mechanisms && this.footprint(next,span).some(point=>MECHANISMS.blocks(this,unit,point))) ||
            this.footprint(next,span).some(point=>occupied.has(point))) continue;
        visited.add(next);
        queue.push({ cell: next, steps: steps + 1 });
      }
    }
    const reachableTarget = Boolean(best != null || this.route(here, target, null, tiles, unit));
    const cell = best ?? (reachableTarget && this.sight(unit, contact, false, tiles) ? nearest : null);
    motion.tactic = { mode, target, enemy: contact.id, cell, until: this.clock + 0.65 };
    return cell;
  }

  restrain(unit, dc, source = null, mode = "restrained") {
    Object.assign(unit, { restrainedUntil:this.clock + 600, escapeDC:dc, escapeAt:this.clock, restrainedBy:source, holdMode:mode });
  }

  savingThrow(unit, ability, dc, origin = null, { ignoreCover = false, disadvantage: extraDisadv = false, isConcentration = false } = {}) {
    const held = SPELL_RUNTIME.paralyzed(this,unit) || SPELL_RUNTIME.unconscious(this,unit) ||
      SPELL_RUNTIME.has(this,unit,"stunned");
    if (held && (ability === "str" || ability === "dex")) return false;
    const disadvantage = extraDisadv || (ability === "dex" && (this.squeezing(unit) || SPELL_RUNTIME.restraint(this,unit) ||
      (unit.holdMode !== "grappled" && unit.restrainedUntil > this.clock)));
    const traits = this.unitStats(unit.faction,unit.type,unit.level);
    const advantage = ability === "dex" && traits.dangerSense && !SPELL_RUNTIME.incapacitated(this,unit) ||
      ability === "str" && unit.ragingUntil > this.clock ||
      ability === "con" && (unit.type === "ben" || unit.type === "dominic" || unit.type === "vera") &&
      Boolean(unit.concentration) || ability === "dex" && SPELL_RUNTIME.has(this,unit,"haste") ||
      ability === "wis" && SPELL_RUNTIME.has(this,unit,"beacon");
    const roll = SPELL_RUNTIME.rollD20(this,advantage,disadvantage);
    const aura = unit.faction === "raiders" && this.units.some(other=>other.faction==="raiders" &&
      other.hp>0 && DATA.raiders[other.type].aura && this.distance(unit,other)<=2);
    const bonus = (aura ? 2 : 0) + this.unitStats(unit.faction,unit.type,unit.level).savingThrows[ability] +
      SPELL_RUNTIME.saveModifier(this,unit,ability,isConcentration) +
      (ability === "dex" && origin && !ignoreCover ? this.coverBonus(origin,unit) : 0);
    if (roll+bonus >= dc) return true;
    if (!unit.inspiration || unit.hp <= 0) return false;
    unit.inspiration = false;
    return this.roll(20)+bonus >= dc;
  }

  occupiedPoints(position, span) {
    const origins = [];
    for (let y = 0; y < span; y++) {
      for (let x = 0; x < span; x++) origins.push({x:position.x+x,y:position.y+y});
    }
    return origins;
  }

  inFireBreath(origin,target,angle,reach) {
    const distance = this.distance(origin,target);
    return distance <= reach+1e-8 &&
      (distance < .5 || Math.cos(Math.atan2(target.y-origin.y,target.x-origin.x)-angle) >= Math.cos(Math.PI/6)-1e-8) &&
      this.projectilePath(origin,target);
  }

  aimFireBreath(unit, stats, power, position, enemies) {
    const reach = power.reach / DATA.feetPerTile;
    const allies = this.units.filter(other => other !== unit && other.hp > 0 && other.faction === unit.faction &&
      !(power.damageType === "火焰" ? DATA.monsters[other.type]?.fireImmune : DATA.monsters[other.type]?.coldImmune));
    let best;
    for (const origin of this.occupiedPoints(position,this.unitSpan(stats))) {
      if (!this.fitsAt(this.cellAt(origin.x,origin.y),1,this.guardTerrain())) continue;
      const exposed = enemies.filter(enemy => this.distance(origin,enemy) <= reach+1e-8 && this.sight(origin,enemy) &&
        this.projectilePath(origin,enemy));
      for (const enemy of exposed) {
        const distance = this.distance(origin,enemy);
        const angle = Math.atan2(enemy.y-origin.y,enemy.x-origin.x);
        const inCone = target => this.inFireBreath(origin,target,angle,reach);
        if (allies.some(inCone)) continue;
        const count = exposed.filter(inCone).length;
        if (!best || count > best.count || (count === best.count && distance < best.distance)) {
          best = {origin,angle,count,distance};
        }
      }
    }
    return best;
  }

  moveForFireBreath(unit, stats, power, threats, contact, dt) {
    if (!contact || unit.orders?.station != null || unit.blindUntil > this.clock ||
        SPELL_RUNTIME.has(this,unit,"blind") || (unit.powerReady?.[power.name] ?? 0) > this.clock ||
        unit.powerReady?.[power.name] === -1) return false;
    const motion = this.stateFor(unit);
    const target = this.cellAt(contact.x,contact.y);
    if (motion.breath?.target !== target || motion.breath.until <= this.clock) {
      motion.breath = {target,until:this.clock+.5};
      const here = this.cellAt(unit.x,unit.y);
      const enemies = threats.length ? threats.map(({enemy}) => enemy) : [contact];
      const tiles = this.guardTerrain();
      const occupied = new Set(this.units.filter(other => other.hp > 0 && other !== unit).flatMap(other =>
        this.footprint(this.cellAt(other.x,other.y),this.unitSpan(DATA.groups[other.faction][other.type]))));
      for (const {cell,cost} of this.reachableCells(here,occupied,tiles,unit)) {
        if (cost > 32) break;
        if (WORLD.floorOf(cell) !== WORLD.floorOf(here) ||
            this.footprint(cell,this.unitSpan(stats)).some(point => occupied.has(point))) continue;
        if (this.aimFireBreath(unit,stats,power,this.point(cell),enemies)) {
          motion.breath.cell = cell;
          break;
        }
      }
    }
    const cell = motion.breath.cell;
    return cell != null && this.walk(unit,cell,dt);
  }

  tryMonsterAbility(unit, stats, threats) {
    if (!threats.length || unit.blindUntil > this.clock || SPELL_RUNTIME.has(this,unit,"blind") ||
        unit.swing || unit.combo || (unit.ready ?? 0) > this.clock) return false;
    const ordered = unit.battleOrder?.kind === "focus" && threats.find(({enemy})=>enemy.id === unit.battleOrder.target);
    const closest = ordered || [...threats].sort((a,b)=>a.distance-b.distance)[0];
    if (stats.faith && unit.faithUses > 0 && !SPELL_RUNTIME.has(this,unit,"faith") && !(unit.faithUntil > this.clock)) {
      if (this.castSpell("shield-of-faith",{caster:unit,target:unit,innate:true}).ok) unit.faithUses--;
    }
    if (!unit.battleOrder && stats.charge && closest.distance > 1.06 && closest.distance <= stats.speed / DATA.feetPerTile &&
        this.clearStep(unit,closest.enemy,this.guardTerrain(),true) && (unit.chargeAt ?? 0) <= this.clock) {
      unit.chargeAt = this.clock + DATA.round;
      unit.chargeUntil = this.clock + Math.min(DATA.round,(closest.distance-1)*DATA.feetPerTile*DATA.round/stats.speed);
      this.combatText(unit,"冲锋");
    }
    if (stats.net && !unit.netUsed && closest.distance <= 3 && !(closest.enemy.restrainedUntil > this.clock)) {
      unit.netUsed = true;
      unit.ready = this.clock + DATA.round;
      if (!this.savingThrow(closest.enemy,"dex",stats.net)) this.restrain(closest.enemy,stats.net);
      this.combatText(unit,"粘性捕网");
      return true;
    }
    for (const power of stats.powers ?? []) {
      const states = unit.powerReady ??= {};
      if (states[power.name] === -1 || (states[power.name] ?? 0) > this.clock) continue;
      const breath = isDragonBreath(power);
      if (!breath && closest.distance > power.reach / DATA.feetPerTile) continue;
      const aim = breath ? this.aimFireBreath(unit,stats,power,unit,ordered ? [ordered.enemy] : threats.map(({enemy})=>enemy)) : null;
      if (breath && !aim) continue;
      if (power.recharge && states[power.name] > 0) {
        if (this.roll(6) < power.recharge) {
          states[power.name] = this.clock + DATA.round;
          continue;
        }
        states[power.name] = 0;
      }
      if (aim) {
        const {origin,angle} = aim;
        const reach = power.reach / DATA.feetPerTile;
        const targets = this.units.filter(target => target !== unit && (target.hp > 0 || this.downed(target)) &&
          this.inFireBreath(origin,target,angle,reach));
        this.applyMonsterPower(unit,power,origin,targets,angle);
        return true;
      }
      const origin = power.shape === "pulse" || power.shape === "cone" ? unit : closest.enemy;
      const angle = Math.atan2(closest.enemy.y-unit.y,closest.enemy.x-unit.x);
      const targets = power.shape === "pair" ?
        threats.filter(t => t.distance <= power.reach / DATA.feetPerTile).slice(0,2).map(t => t.enemy) :
        this.units.filter(target => target !== unit && (target.hp > 0 || this.downed(target)) &&
          this.projectilePath(origin,target) && this.distance(origin,target) <= (power.radius ?? power.reach) / DATA.feetPerTile &&
          (power.shape !== "cone" || this.distance(unit,target) < .5 ||
            Math.cos(Math.atan2(target.y-unit.y,target.x-unit.x)-angle) >= .866));
      if (!targets.length || (power.shape !== "pulse" && targets.some(target => target.faction === unit.faction))) continue;
      if (power.spellId) {
        const spellRequest = power.spellId === "destructive-wave" ?
          {caster:unit,point:unit,targets:targets.filter(target=>target.faction!==unit.faction),saveDC:power.dc,type:"暗蚀",innate:true} :
          power.spellId === "hold-monster" ?
          {caster:unit,target:targets[0],targets,slot:targets.length>1 ? 6 : 5,saveDC:power.dc,innate:true} :
          {caster:unit,point:origin,innate:true};
        if (!this.castSpell(power.spellId,spellRequest).ok) continue;
        unit.powerReady[power.name] = power.once ? -1 : this.clock + DATA.round;
        this.raid.engaged = true;
      } else this.applyMonsterPower(unit,power,origin,targets,angle);
      return true;
    }
    return false;
  }

  applyMonsterPower(unit,power,origin,targets,angle) {
    unit.powerReady[power.name] = power.once ? -1 : this.clock + DATA.round;
    unit.ready = this.clock + DATA.round;
    const damage = power.dice ? this.dice(power.dice) + (power.extraDice ? this.dice(power.extraDice) : 0) : 0;
    if (power.shape === "thorns") {
      delete unit.faithUntil;
      unit.concentration = this.clock;
      (this.raid.thorns ??= []).push({ x:origin.x, y:origin.y, source:unit.id, id:unit.concentration, until:this.clock+600 });
    } else for (const target of targets) {
      if (power.shape === "pulse" && target.faction === unit.faction) continue;
      const saved = this.savingThrow(target,power.save,power.dc,origin);
      if (power.dice) {
        this.hurt(target,saved ? Math.floor(damage/2) : damage,{save:saved,damageType:power.damageType,reportSource:unit});
      }
      if (!saved && power.prone) target.proneUntil = this.clock + DATA.round/2;
      if (!saved && power.paralyze) {
        SPELL_RUNTIME.endConcentration(target);
        delete unit.faithUntil;
        unit.concentration = this.clock;
        Object.assign(target,{paralyzedUntil:this.clock+60,paralyzeDC:power.dc,paralyzeSaveAt:this.clock+DATA.round,
          paralyzeSource:unit.id,paralyzeId:unit.concentration});
      }
    }
    this.combatText(unit,power.spellId ? SPELLS.get(power.spellId).name : power.name);
    const reach = (power.radius ?? power.reach) / DATA.feetPerTile;
    if (isDragonBreath(power) && Number.isFinite(angle)) {
      if (this.advancedRaid() && this.livingRaiders().some(ally =>
        this.advancedAvailable(ally) && this.distance(ally,origin) <= this.advancedProfile(ally).sight &&
        this.sight(ally,origin))) this.advancedState().breath[unit.id] = {x:origin.x,y:origin.y,angle,reach};
      unit.facing = angle;
      Object.assign(unit,{attackFacing:angle,attackFacingUntil:this.clock+.36});
      const tiles = [];
      for (let y = Math.floor(origin.y-reach); y <= Math.floor(origin.y+reach); y++) {
        for (let x = Math.floor(origin.x-reach); x <= Math.floor(origin.x+reach); x++) {
          const cell = this.cellAt(x+.5,y+.5);
          if (cell >= 0 && this.projectilePath(origin,{x:x+.5,y:y+.5})) tiles.push(cell);
        }
      }
      this.effects.push({kind:"fireBreath",damageType:power.damageType,x:origin.x,y:origin.y,angle,reach,tiles,start:this.clock,until:this.clock+.68});
    } else if (!power.spellId) {
      this.effects.push({kind:"ring",x:origin.x,y:origin.y,radius:reach,
        color:power.damageType==="火焰" ? "#f5a267" : "#b9a8df",until:this.clock+.5});
    }
    this.onEvent("sound","magic");
    this.raid.engaged = true;
  }

  redirectAttack(attacker, defender) {
    if (!DATA.monsters[defender.type]?.redirect || !SPELL_RUNTIME.canReact(this,defender) ||
        defender.blindUntil > this.clock || !this.sight(defender, attacker)) return defender;
    const ally = this.units.filter(unit => unit !== defender && unit.faction === defender.faction &&
      unit.hp > 0 && this.canFight(unit) && this.distance(unit, defender) <= 1.06)
      .sort((a, b) => this.distance(a, defender) - this.distance(b, defender))[0];
    if (!ally) return defender;
    const { x, y } = defender;
    Object.assign(defender, { x: ally.x, y: ally.y, step: null, reactionAt: this.clock + DATA.round });
    Object.assign(ally, { x, y, step: null });
    for (const effect of this.effects) {
      if (effect.kind !== "swing") continue;
      if (effect.source === ally.id) Object.assign(effect, { x, y });
      if (effect.source === defender.id) Object.assign(effect, { x: defender.x, y: defender.y });
    }
    this.combatText(defender, "挡刀");
    return ally;
  }

  glowing(unit) {
    if (SPELL_RUNTIME.has(this,unit,"faerie")) return true;
    const mark = unit.faerie;
    return mark?.until > this.clock && this.units.some(caster =>
      caster.id === mark.source && caster.hp > 0 && caster.concentration === mark.id);
  }

  startRage(unit) {
    if (!(unit.rageUses > 0) || unit.ragingUntil > this.clock || unit.bonusUntil > this.clock) return;
    unit.rageUses--;
    unit.ragingUntil = this.clock + DATA.round;
    unit.bonusUntil = this.clock + DATA.round;
    this.combatText(unit, "狂暴", "#ffaf77");
  }

  prepareStrike(unit, enemy, stats) {
    if (stats.rage) {
      this.startRage(unit);
      if (unit.ragingUntil > this.clock) unit.ragingUntil = this.clock + DATA.round;
    }
    if (stats.reckless && stats.primary === "str" && stats.range <= 5) unit.recklessUntil = this.clock+DATA.round;
    if (unit.bonusUntil > this.clock) return;
    if (stats.innate && unit.innateUses > 0 && !(unit.innateUntil > this.clock)) {
      unit.innateUses--;
      unit.innateUntil = this.clock + 60;
      unit.bonusUntil = this.clock + DATA.round;
      this.combatText(unit, "先天术法", "#ffb7da");
    }
    if (enemy.isObject || !stats.mark) return;
    const markedLiving = unit.markTarget && this.units.some(other => other.id === unit.markTarget && other.hp > 0);
    if (markedLiving) return;
    if (unit.concentration?.startsWith("spell:hunters-mark:")) {
      if (this.castSpell("hunters-mark",{caster:unit,target:enemy,innate:true,transfer:true}).ok) {
        unit.markTarget = enemy.id;
      }
      return;
    }
    const innate = unit.markUses > 0;
    const slot = innate ? 1 : this.lowestSpellSlot(unit,1);
    if (!slot) return;
    if (this.castSpell("hunters-mark",{caster:unit,target:enemy,slot,innate}).ok) {
      if (innate) unit.markUses--;
      unit.markTarget = enemy.id;
    }
  }

  classDamage(unit, enemy, stats, critical, advantage, disadvantage, reaction) {
    let extra = 0;
    const secondary = [];
    if (stats.rage && unit.ragingUntil > this.clock) extra += 2;
    if (!stats.spell && stats.range <= 5) {
      const rider = SPELL_RUNTIME.meleeRider(this,unit,critical);
      if (rider) secondary.push(rider);
    }
    if (enemy.isObject) return {extra,secondary};
    if (!reaction && stats.greatWeapon && !stats.followup) extra += stats.proficiency;
    if (stats.frenzy && unit.ragingUntil > this.clock && unit.recklessUntil > this.clock && !(unit.frenzyAt > this.clock)) {
      unit.frenzyAt = this.clock+DATA.round;
      extra += this.dice([2,6,0],critical);
    }
    if (stats.lifeDrain && !(unit.drainAt > this.clock)) {
      unit.drainAt = this.clock+DATA.round;
      secondary.push({amount:this.dice(stats.lifeDrain,critical),type:"暗蚀",drain:true});
    }
    if (SPELL_RUNTIME.effect(this,enemy,"hunterMark")?.source === unit.id) {
      secondary.push({amount:this.dice([1,6,0],critical),type:"力场"});
    }
    if (stats.hunter && enemy.hp < enemy.maxHp && !(unit.hunterExtraAt > this.clock)) {
      unit.hunterExtraAt = this.clock+DATA.round;
      extra += this.dice([1,8,0],critical);
    }
    if (stats.sneak && !(disadvantage && !advantage) && !(unit.sneakAt > this.clock)) {
      const nearbyAlly = this.units.some(ally => ally !== unit && ally.faction === unit.faction &&
        ally.hp > 0 && (ally.proneUntil ?? 0) <= this.clock &&
        this.distance(ally, enemy) <= 1.06 && this.sight(ally, enemy));
      if ((advantage && !disadvantage) || nearbyAlly) {
        unit.sneakAt = this.clock + DATA.round;
        const trip = unit.type === "kane" && this.combatDistance(unit,enemy) <= fiveFootReach &&
          DATA.monsters[enemy.type]?.size !== "huge" && !this.prone(enemy);
        extra += this.dice([Math.ceil(unit.level / 2)-Number(trip), 6, 0], critical);
        if (trip && !this.savingThrow(enemy,"dex",15+(stats.difficultyBonus ?? 0))) enemy.proneUntil = this.clock+DATA.round;
        this.combatText(unit, "偷袭", "#ddc0fb");
      }
    }
    if (!reaction && (stats.glory || stats.smite) && !(unit.bonusUntil > this.clock)) {
      const innate = unit.smiteUses > 0;
      const slot = innate ? 1 : this.lowestSpellSlot(unit,1);
      if (slot > 0) {
        const smite = this.castSpell("divine-smite",{
          caster:unit,target:enemy,slot,innate,
          event:{kind:"meleeHit",at:this.clock,caster:unit,critical,deferred:true}
        });
        if (smite.ok) {
          if (innate) unit.smiteUses--;
          if (smite.damage > 0) secondary.push({amount:smite.damage,type:smite.damageType});
          if (stats.glory && unit.channelDivinity > 0) {
            unit.channelDivinity--;
            let boost = this.dice([2,8,unit.level]);
            for (const ally of this.livingRaiders().filter(ally=>this.distance(unit,ally)<=6)
              .sort((a,b)=>a.hp/a.maxHp-b.hp/b.maxHp)) {
              const value = Math.min(boost,Math.ceil(boost/2));
              ally.tempHp = Math.max(ally.tempHp ?? 0,value);
              boost -= value;
            }
            this.combatText(unit,"激励斩");
          }
        }
      }
    }
    return {extra,secondary};
  }

  burstDamage(stats, critical) {
    let extra = stats.cha;
    let damage = 0;
    let count = stats.dice[0] * (critical ? 2 : 1);
    while (count-- > 0) {
      const face = this.roll(8);
      damage += face;
      if (face === 8 && extra > 0) {
        count++;
        extra--;
      }
    }
    return damage + stats.dice[2];
  }

  resolveAttackRoll(attacker, target, { bonus = 0, isSpell = false, ranged = false, maxRangeFeet = 0,
    champion = false, battleMaster = false, origin = attacker, allowBuffs = !attacker.isFacility } = {}) {
    const object = Boolean(target.isObject);
    const targetStats = object ? target : this.unitStats(target.faction,target.type,target.level);
    const distance = this.combatDistance(origin,target);
    const close = distance <= fiveFootReach;
    const unconscious = !object && SPELL_RUNTIME.unconscious(this,target);
    const prone = !object && this.prone(target);
    const mocked = allowBuffs && SPELL_RUNTIME.effect(this,attacker,"mocked");
    const frightened = allowBuffs && SPELL_RUNTIME.effect(this,attacker,"frightened");
    const feared = frightened && this.units.find(other=>other.id===frightened.source && this.sight(attacker,other));
    const disadvantage = Boolean(mocked || feared ||
      (allowBuffs && (SPELL_RUNTIME.restraint(this,attacker) || SPELL_RUNTIME.has(this,attacker,"blind") ||
        SPELL_RUNTIME.has(this,attacker,"poison") || this.squeezing(attacker) || attacker.sapUntil > this.clock ||
        attacker.blindUntil > this.clock || attacker.poisonUntil > this.clock ||
        (attacker.restrainedUntil > this.clock && (attacker.holdMode !== "grappled" || attacker.restrainedBy !== target.id)) ||
        this.prone(attacker) || (ranged && this.rangedThreatened(attacker)))) ||
      (!object && (SPELL_RUNTIME.has(this,target,"blur") || (prone && !close))) ||
      (ranged && maxRangeFeet && distance > maxRangeFeet / DATA.feetPerTile));
    if (allowBuffs) {
      attacker.vex ??= {};
      for (const id of Object.keys(attacker.vex)) if (attacker.vex[id] <= this.clock) delete attacker.vex[id];
    }
    const guide = !object && SPELL_RUNTIME.effect(this,target,"guided");
    const paralyzed = !object && SPELL_RUNTIME.paralyzed(this,target);
    const advantage = Boolean((allowBuffs && isSpell && attacker.innateUntil > this.clock) ||
      (allowBuffs && !isSpell && !ranged && attacker.recklessUntil > this.clock) ||
      (!object && target.recklessUntil > this.clock) || !object &&
      (guide || paralyzed || SPELL_RUNTIME.restraint(this,target) || SPELL_RUNTIME.has(this,target,"stunned") ||
      (allowBuffs && SPELL_RUNTIME.has(this,attacker,"invisible")) || this.squeezing(target) || unconscious ||
      (target.restrainedUntil > this.clock && target.holdMode !== "grappled") ||
      (allowBuffs && attacker.vex[target.id]) || target.blindUntil > this.clock || SPELL_RUNTIME.has(this,target,"blind") ||
      this.glowing(target) || (prone && close) ||
      (allowBuffs && attacker.hidden != null && attacker.hidden > targetStats.passive) ||
      (allowBuffs && attacker.wolfUntil > this.clock && this.units.some(ally=>ally!==attacker && ally.faction===attacker.faction &&
        ally.hp>0 && this.combatDistance(ally,target)<=fiveFootReach && !SPELL_RUNTIME.has(this,ally,"stunned") &&
        !SPELL_RUNTIME.has(this,ally,"paralyzed")))));
    if (allowBuffs) {
      delete attacker.hidden;
      attacker.sapUntil = 0;
      delete attacker.vex[target.id];
    }
    const rolled = SPELL_RUNTIME.rollD20(this,advantage,disadvantage);
    const naturalCritical = rolled === 20 || champion && rolled === 19;
    let total = rolled + bonus + (allowBuffs ? SPELL_RUNTIME.attackModifier(this,attacker,target) :
      -(SPELL_RUNTIME.has(this,target,"bladeWard") ? this.roll(4) : 0));
    if (allowBuffs) {
      SPELL_RUNTIME.consume(attacker,mocked);
      SPELL_RUNTIME.consume(target,guide);
    } else if (guide) {
      SPELL_RUNTIME.consume(target,guide);
    }
    let baseDefense = object ? target.ac : this.defenseAgainst(target,origin,targetStats);
    if (!object && isSpell && DATA.groups[attacker.faction]?.[attacker.type]?.ignoreHalfCover && this.coverBonus(origin,target) === 2) {
      baseDefense -= 2;
    }
    if (allowBuffs && rolled > 1 && !naturalCritical && total < baseDefense && attacker.inspiredUntil > this.clock) {
      delete attacker.inspiredUntil;
      total += this.roll(6);
      this.combatText(attacker, "吟游激励", "#efb5e1");
    }
    const maneuverSpent = allowBuffs && battleMaster && rolled > 1 && total < baseDefense && attacker.superiority > 0;
    if (maneuverSpent) {
      attacker.superiority--;
      total += this.roll(8);
      this.combatText(attacker,"精准攻击");
    }
    const defense = !object && rolled !== 1 ? BOSS_COMBAT.shield(this,target,origin,total,baseDefense,naturalCritical) : baseDefense;
    const jinxed = allowBuffs && !object && (naturalCritical || (rolled !== 1 && total >= defense)) && this.tryJinx(attacker,target);
    const hit = !jinxed && (naturalCritical || (rolled !== 1 && total >= defense));
    const blocked = !jinxed && rolled !== 1 && !naturalCritical && total >= baseDefense && total < defense;
    const critical = hit && (naturalCritical || (!object && (unconscious || paralyzed) && close));
    const shield = !hit && !jinxed && rolled > 1 && !object && targetStats?.shield && total >= defense - 2;
    return {rolled,total,defense,baseDefense,hit,blocked,critical,shield,advantage,disadvantage,maneuverSpent};
  }

  rollAttack(unit, enemy, stats, threats, reaction = false) {
    if (!reaction) this.prepareStrike(unit, enemy, stats);
    const object = Boolean(enemy.isObject);
    const ranged = stats.ranged ?? stats.range > 5;
    const roll = stats.attackSave && !object ? {hit:!this.savingThrow(enemy,stats.attackSave,stats.attackDC,unit),
      critical:false,shield:false,advantage:false,disadvantage:false} : this.resolveAttackRoll(unit,enemy,{
      bonus:stats.toHit,isSpell:Boolean(stats.spell),ranged,maxRangeFeet:stats.range,
      champion:Boolean(stats.champion),battleMaster:Boolean(stats.battleMaster)
    });
    const {hit,critical,shield,advantage,disadvantage,maneuverSpent} = roll;
    if (!hit) return {damage:0,critical:false,shield,hit:false};
    const bonusDice = advantage && !disadvantage ? stats.advantageDice : null;
    const bonus = bonusDice ? this.dice(bonusDice, critical) : 0;
    const base = stats.burst ? this.burstDamage(stats, critical) :
      this.dice(stats.dice, critical, stats.spell && stats.elementalAdept === stats.damageType ? 2 : 1);
    const {extra,secondary:classSecondary} = this.classDamage(unit, enemy, stats, critical, advantage, disadvantage, reaction);
    let tripDamage = 0;
    if (!object && stats.battleMaster && !maneuverSpent && unit.superiority>0 && DATA.monsters[enemy.type]?.size === "large" &&
        !this.prone(enemy)) {
      unit.superiority--;
      tripDamage = this.dice([1,8,0],critical);
      if (!this.savingThrow(enemy,"str",15+(stats.difficultyBonus ?? 0))) enemy.proneUntil = this.clock+DATA.round;
      this.combatText(unit,"绊摔攻击");
    }
    if (!object && unit.wolfUntil > this.clock && this.unitSpan(DATA.monsters[enemy.type]) === 1) {
      enemy.proneUntil = this.clock+DATA.round;
    }
    const extraDice = !object && stats.extraDice && !(stats.extraType === "火焰" && DATA.monsters[enemy.type]?.fireImmune) ?
      this.dice(stats.extraDice, critical) : 0;
    const physical = stats.damageType ? ["穿刺", "挥砍", "钝击", "挥砍 / 穿刺"].includes(stats.damageType) :
      !stats.spell && stats.weapon !== "bolt" && stats.weapon !== "hexStick";
    const charisma = unit.type === "vera" && stats.spell ? stats.cha : 0;
    const secondary = [...classSecondary,...(extraDice ? [{amount:extraDice,type:stats.extraType}] : []),
      ...(!object ? (stats.damageParts ?? []).map(part=>({...part,amount:this.dice(part.dice,critical)})) : [])];
    const result = { damage: base + bonus + extra + tripDamage + charisma,
      critical, shield:false, hit:true, mastery: stats.mastery, physical,
      damageType: stats.damageType, onHit: stats.onHit,
      grappleDC:stats.grappleDC,cleave:!stats.followup && stats.mastery === "cleave",greatWeapon:!stats.followup && stats.greatWeapon,
      secondary: secondary.length ? secondary : undefined,
      poisonArrow: !object && stats.poisonArrow ? (unit.level>=4 ? 14 : 12)+(stats.difficultyBonus ?? 0) : 0 };
    if (unit.faction === "monsters" && ranged && bonusDice && !critical) result.advantageDamage = true;
    return result;
  }

  attack(unit, enemy, stats, threats) {
    if (stats.spellId && !SPELL_RUNTIME.canUseComponents(this,unit,SPELLS.get(stats.spellId),true)) {
      this.finishStrike(unit);
      return;
    }
    this.launchAttack(unit,enemy,stats,threats);
  }

  unarmedStrike(stats) {
    return {range:5,ranged:false,weapon:"fist",toHit:stats.str+stats.proficiency+(stats.difficultyBonus ?? 0),
      dice:[0,1,1+stats.str],damageType:"钝击",champion:stats.champion};
  }

  attackReady(unit) {
    return !unit.swing && !unit.combo?.waiting &&
      this.clock >= (unit.combo ? unit.combo.nextAt : unit.ready ?? Infinity);
  }

  attackTurn(unit,target,stats,threats=[],finishing=false) {
    if (!this.attackReady(unit)) return false;
    if (!unit.combo) {
      const extraAttack = !stats.spell && SPELL_RUNTIME.has(this,unit,"haste") ? 1 : 0;
      const surge = !target.isObject && unit.surge && target.hp>stats.dice[2]+stats.dice[1];
      if (surge) {
        unit.surge=false;
        this.combatText(unit,"动作如潮");
      }
      unit.combo={remaining:(stats.attacks || 1)*(surge ? 2 : 1)+extraAttack,waiting:false,nextAt:this.clock};
      unit.ready=this.clock+DATA.round;
    }
    unit.combo.remaining--;
    if (!target.isObject && stats.biteAttack && !(unit.biteAt > this.clock) &&
        (SPELL_RUNTIME.incapacitated(this,target) || SPELL_RUNTIME.restraint(this,target) || target.restrainedUntil > this.clock)) {
      unit.biteAt=this.clock+DATA.round;
      stats={...stats,...stats.biteAttack};
    } else if (!target.isObject && stats.clawAttack && this.unitSpan(DATA.groups[target.faction][target.type]) <= 1 &&
        this.unitStats(target.faction,target.type,target.level).range > 5 && !(target.restrainedUntil > this.clock)) {
      stats={...stats,...stats.clawAttack};
    }
    if (!target.isObject && !finishing && stats.spellDC && !unit.combo.spellUsed &&
        this.tryHexSpell(unit,target,stats.spellDC)) {
      unit.combo.spellUsed=true;
      this.finishStrike(unit);
    } else this.attack(unit,target,stats,threats);
    return true;
  }

  weaponCanTarget(unit,target) {
    return target.isObject ? unit.hp>0 && target.hp>0 && this.canFight(unit) && this.canFight(target) :
      this.canThreaten(unit,target,unit.faction==="monsters");
  }

  launchAttack(unit, enemy, stats, threats) {
    if (!this.weaponCanTarget(unit,enemy)) { this.finishStrike(unit); return; }
    if (enemy.kind === "door" && stats.lines?.door) this.speak(unit,"door",{key:"door:"+enemy.cell,priority:3});
    SPELL_RUNTIME.clearInvisibility(this,unit);
    const angle = Math.atan2(enemy.y - unit.y, enemy.x - unit.x);
    unit.facing = angle;
    Object.assign(unit,{attackFacing:angle,attackFacingUntil:this.clock+.20});
    if (unit.combo) unit.combo.waiting = true;
    const objectRef = enemy.isObject ? {kind:enemy.kind,cell:enemy.cell,doorCell:enemy.doorCell,ownerId:enemy.ownerId} : null;
    if (!(stats.ranged ?? stats.range > 5)) {
      const second = Boolean(stats.secondStrike && unit.combo?.remaining === 0);
      const windup = stats.weapon === "mace" ? 0.25 : stats.weapon === "claw" ? 0.17 : 0.21;
      unit.swing = { target: enemy.id, angle, second, range:stats.range, start: this.clock, impactAt: this.clock + windup, attack:stats };
      if (objectRef) Object.assign(unit.swing,{objectRef,doorCell:enemy.doorCell,attack:stats});
      this.showSwing(unit);
      this.onEvent("sound", "swing");
      return;
    }

    if (stats.weapon === "dagger") unit.daggers--;
    if (unit.ammo != null) unit.ammo--;
    if (!enemy.isObject) enemy = this.redirectAttack(unit, enemy);
    const result = this.rollAttack(unit, enemy, stats, threats);
    const weapon = !stats.spell && stats.attack?.includes("弩") ? "quarrel" : stats.weapon;
    const visual = COMBAT_VISUALS.projectile(weapon,stats.damageType,stats.spell);
    const distance = this.distance(unit, enemy);
    const flight = Math.min(0.72, Math.max(0.20, distance / 12));
    const offset = result.hit || result.shield ? 0 : 0.43;
    this.shots.push({
      ...result, x: unit.x, y: unit.y,
      toX: enemy.x - Math.sin(angle) * offset, toY: enemy.y + Math.cos(angle) * offset,
      source: unit.id, target: enemy.id, weapon: stats.weapon,
      objectRef, doorCell:enemy.doorCell,
      ...visual,
      start: this.clock, lastAt: this.clock, until: this.clock + flight
    });
    this.showSpellPulse(unit,{motif:stats.spell ? visual.shape : "steel",color:visual.color},"cast",0,.27);
    this.onEvent("sound", stats.spell || stats.weapon === "bolt" ? "magic" : "bow");
  }

  showSwing(unit) {
    const stats = DATA.groups[unit.faction][unit.type];
    const { angle, start, impactAt } = unit.swing;
    this.effects.push({ kind: "swing", source: unit.id, x: unit.x, y: unit.y, angle, start, impactAt,
      weapon: unit.swing.attack?.weapon ?? stats.weapon, color: stats.color, until: impactAt + 0.29 });
  }

  finishStrike(unit) {
    while (unit?.hp > 0 && unit.followupAttacks?.length) {
      const next = unit.followupAttacks.shift();
      const target = this.units.find(other=>other.id === next.target && other.hp > 0);
      if (!target || !this.sight(unit,target) || this.combatDistance(unit,target) > fiveFootReach) continue;
      this.launchAttack(unit,target,next.attack,[]);
      return;
    }
    if (!unit?.combo) return;
    if (unit.combo.remaining > 0 && unit.hp > 0) {
      unit.combo.waiting = false;
      unit.combo.nextAt = this.clock + 0.15;
    } else delete unit.combo;
  }

  impact(unit, enemy, result, angle, projectile = null) {
    if (enemy.isObject) {
      this.damageObject(unit,enemy,result);
      return;
    }
    const origin = projectile ?? unit;
    if (enemy.hp <= 0 && !this.downed(enemy)) return;
    if (projectile && unit?.faction === "monsters" && result.hit && !result.critical &&
        this.downed(enemy) && this.distance(origin, enemy) <= fiveFootReach) {
      const stats = DATA.monsters[unit.type];
      const weapon = stats.altAttack?.weapon === result.weapon ? stats.altAttack : stats;
      const [count, sides] = weapon.dice ?? stats.dice;
      let extraDamage = this.dice([count, sides, 0]);
      const bonusDice = weapon.advantageDice ?? stats.advantageDice;
      if (result.advantageDamage && bonusDice) extraDamage += this.dice([bonusDice[0], bonusDice[1], 0]);
      result = { ...result, damage: result.damage + extraDamage, critical: true };
    }
    if (result.hit && result.mastery === "sap") enemy.sapUntil = this.clock + DATA.round;
    if (result.damage > 0 || result.shield) this.warnGuards(enemy, unit, origin);
    if (result.hit && enemy.hp > 0 && projectile && result.physical && DATA.monsters[enemy.type]?.deflect &&
        (enemy.deflectAt ?? 0) <= this.clock && SPELL_RUNTIME.canReact(this,enemy)) {
      const deflected = Math.max(0, result.damage - this.dice([1,10,6]));
      Object.assign(enemy, { deflectAt:this.clock + DATA.round, reactionAt:this.clock + DATA.round });
      if (!deflected && unit?.hp > 0 && this.distance(enemy,unit) <= 12 && this.sight(enemy,unit) &&
          !this.savingThrow(unit, "dex", 17)) this.hurt(unit, this.dice([1,10,6]), { damageType:"力场" });
      result = {...result, damage:deflected};
    }
    if (result.hit && unit && result.damage > 0) {
      if (result.grappleDC && this.unitSpan(DATA.groups[enemy.faction][enemy.type]) <= 1) {
        this.restrain(enemy,result.grappleDC,unit.id,"grappled");
      }
      if (result.onHit === "vitality") unit.tempHp = Math.max(unit.tempHp ?? 0, result.damage);
      if (result.onHit === "prone") enemy.proneUntil = Math.max(enemy.proneUntil ?? 0, this.clock + DATA.round / 2);
      if (result.onHit === "poison" && !DATA.raiders[enemy.type]?.poisonImmune) enemy.poisonUntil = this.clock + DATA.round * 2;
      if (result.onHit === "pincer" && enemy.hp > 0) {
        this.restrain(enemy, 12, unit.id, "grappled");
        unit.pincerTarget = enemy.id;
      }
    }
    if (!result.hit && unit?.hp > 0 && DATA.monsters[enemy.type]?.stickyShield &&
        origin === unit && this.distance(unit, enemy) <= fiveFootReach && SPELL_RUNTIME.canReact(this,enemy)) {
      enemy.reactionAt = this.clock + DATA.round;
      if (!this.savingThrow(unit, "str", 11)) this.restrain(unit, 11, enemy.id, "grappled");
    }
    const frost = !projectile && result.hit && enemy.tempHp > 0 ? SPELL_RUNTIME.effect(this,enemy,"agathys") : null;
    const venom = result.hit && result.poisonArrow && enemy.hp > 0 &&
      !this.savingThrow(enemy,"con",result.poisonArrow) ? {amount:this.dice([1,4,0]),type:"毒素"} : undefined;
    this.hurt(enemy, result.damage, { critical: result.critical, shield: result.shield, physical: result.physical, angle,
      damageType: result.damageType, source: origin,attacker:unit,spellDamage:Boolean(DATA.groups[unit?.faction]?.[unit?.type]?.spell),
      secondary:[...(Array.isArray(result.secondary) ? result.secondary : result.secondary ? [result.secondary] : []),
        venom].filter(Boolean) });
    if (result.hit && unit?.hp > 0 && (result.cleave || result.greatWeapon)) {
      const stats=this.unitStats(unit.faction,unit.type,unit.level);
      const nearby=this.units.filter(other=>other !== enemy && other.hp > 0 && other.faction !== unit.faction &&
        this.combatDistance(unit,other) <= fiveFootReach && this.sight(unit,other));
      if (result.cleave && !(unit.cleaveAt > this.clock)) {
        const target=nearby.find(other=>this.combatDistance(enemy,other) <= fiveFootReach);
        if (target) {
          unit.cleaveAt=this.clock+DATA.round;
          (unit.followupAttacks ??= []).push({target:target.id,attack:{...stats,followup:true,
            dice:[stats.dice[0],stats.dice[1],stats.dice[2]-Math.max(0,stats.str)]}});
          this.combatText(unit,"顺劈");
        }
      }
      if (result.greatWeapon && (result.critical || !enemy.hp) && !(unit.bonusUntil > this.clock)) {
        const target=enemy.hp > 0 ? enemy : nearby[0];
        if (target) {
          unit.bonusUntil=this.clock+DATA.round;
          (unit.followupAttacks ??= []).push({target:target.id,attack:{...stats,followup:true}});
          this.combatText(unit,"重斧追击");
        }
      }
    }
    if (frost && unit?.hp > 0) this.hurt(unit,frost.amount,{damageType:"寒冷",source:enemy});
    const fire = result.hit && !projectile && unit?.hp > 0 && this.distance(unit,enemy) <= fiveFootReach &&
      SPELL_RUNTIME.effect(this,enemy,"fireShield");
    if (fire) this.hurt(unit,this.dice([2,8,0]),{damageType:fire.type,source:enemy});
    if (result.damage > 0 && enemy.hp > 0 && unit?.hp > 0 && result.mastery === "vex") {
      unit.vex ??= {};
      unit.vex[enemy.id] = this.clock + DATA.round + 0.9;
    }
  }

  resolveSwing(unit, stats) {
    const swing = unit.swing;
    delete unit.swing;
    stats = swing.attack ?? stats;
    stats = { ...stats, ...(swing.second ? stats.secondStrike : null), range:swing.range ?? stats.range };
    const objectRef = swing.objectRef ?? (swing.doorCell != null ? {kind:"door",cell:swing.doorCell} : null);
    const enemy = objectRef ? this.objectTarget(objectRef) :
      this.units.find(other=>other.id===swing.target);
    if (enemy && this.weaponCanTarget(unit,enemy) && this.sight(unit,enemy,Boolean(enemy.doorCell!=null)) &&
        this.combatDistance(unit,enemy) <= stats.range / DATA.feetPerTile +
          (this.downed(enemy) ? 1e-8 : 0.06 + DATA.meleeLunge)) {
      const target = enemy.isObject ? enemy : this.redirectAttack(unit, enemy);
      const angle = Math.atan2(target.y-unit.y,target.x-unit.x);
      const effect = this.effects.findLast(entry=>entry.kind === "swing" && entry.source === unit.id && entry.start === swing.start);
      if (effect) Object.assign(effect,{x:unit.x,y:unit.y,angle});
      this.impact(unit, target, this.rollAttack(unit, target, stats, []), angle);
    } else {
      this.combatText({ x: unit.x + Math.cos(swing.angle) * 0.9, y: unit.y + Math.sin(swing.angle) * 0.9 }, "挥空");
      this.onEvent("sound", "miss");
    }
    this.finishStrike(unit);
  }

  shotPoint(shot, time) {
    const progress = Math.max(0, Math.min(1, (time - shot.start) / (shot.until - shot.start)));
    return { x: shot.x + (shot.toX - shot.x) * progress, y: shot.y + (shot.toY - shot.y) * progress };
  }

  showProjectile(from, to, shape, {hit = true, blocked = false, index = 0, count = 1, color, damageType, impact = true, homing = false} = {}) {
    if (this.distance(from,to) === Infinity) return 0;
    const visual = shape === "missile" ? {shape,color:"#b3ceff"} : COMBAT_VISUALS.projectile(shape,damageType);
    const start = this.clock + index*.025;
    const until = start + Math.min(.48,Math.max(.24,this.distance(from,to)/17));
    const angle = Math.atan2(to.y-from.y,to.x-from.x);
    const miss = hit ? 0 : ((index%2 ? -1 : 1)*.37);
    const end = blocked ? {x:from.x+(to.x-from.x)*.88,y:from.y+(to.y-from.y)*.88} :
      {x:to.x-Math.sin(angle)*miss,y:to.y+Math.cos(angle)*miss};
    this.effects.push({kind:"projectile",shape:visual.shape,x:from.x,y:from.y,toX:end.x,
      toY:end.y,color:color ?? visual.color,
      spread:(index-(count-1)/2)*.25,start,until,
      ...(homing ? {homingTarget:to.id,blocked} : {})});
    if (impact) this.showSpellPulse(end,{motif:blocked ? "guard" : visual.shape,
      color:blocked ? "#bdefff" : color ?? visual.color},hit || blocked ? "impact" : "cast",until-this.clock,.27);
    return until-this.clock;
  }

  showSpellPulse(point, visual, phase = "impact", delay = 0, duration = .53) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    const start = this.clock+delay;
    this.effects.push({kind:"spellPulse",x:point.x,y:point.y,...visual,phase,start,until:start+duration});
  }

  showSpellArea(origin, aim, area, visual, delay = 0) {
    const radial = ["radius","cube"].includes(area.shape);
    const from = radial ? aim : origin;
    const size = area.size / DATA.feetPerTile;
    if (!(size > 0)) return;
    const start = this.clock+delay;
    this.effects.push({kind:"spellArea",x:from.x,y:from.y,size,shape:area.shape,...visual,
      angle:radial ? 0 : Math.atan2(aim.y-origin.y,aim.x-origin.x),
      tiles:this.visualFloorTiles(from,size+1,true),start,until:start+.66});
  }

  visualFloorTiles(from, radius, ray = false) {
    const tiles = [];
    const open = cell => WORLD.walkable(this.tiles[cell]) && (this.tiles[cell] !== 2 || this.doorOpen(cell));
    for (let y=Math.floor(from.y-radius);y<=Math.floor(from.y+radius);y++) {
      for (let x=Math.floor(from.x-radius);x<=Math.floor(from.x+radius);x++) {
        const point = {x:x+.5,y:y+.5};
        const cell = this.cellAt(point.x,point.y);
        if (cell >= 0 && WORLD.rowFloor(point.y) === WORLD.rowFloor(from.y) && WORLD.walkable(this.tiles[cell]) &&
            (!ray || this.trace(from,point,open))) tiles.push(cell);
      }
    }
    return tiles;
  }

  shotContact(from, to, enemy) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const x = from.x - enemy.x;
    const y = from.y - enemy.y;
    const radius = 0.29;
    const c = x * x + y * y - radius * radius;
    if (c <= 0) return from;
    const a = dx * dx + dy * dy;
    const b = x * dx + y * dy;
    const discriminant = b * b - a * c;
    if (!a || b >= 0 || discriminant < 0) return null;
    const contact = (-b - Math.sqrt(discriminant)) / a;
    return contact >= 0 && contact <= 1 ? { x: from.x + dx * contact, y: from.y + dy * contact } : null;
  }

  projectilePath(from, to, targetDoor = null) {
    const clear = cell => WORLD.walkable(this.tiles[cell]) && !this.entryProtected(cell) &&
      (cell===targetDoor || this.tiles[cell] !== 2 || this.doorOpen(cell) || MECHANISMS.bars(this,cell));
    return clear(this.cellAt(from.x, from.y)) && this.trace(from, to, clear);
  }

  closedGratingBetween(from,to) {
    return Boolean(this.raid?.mechanisms && this.distance(from,to)!==Infinity &&
      !this.trace(from,to,cell=>!MECHANISMS.bars(this,cell) || this.doorOpen(cell)));
  }

  coverBonus(from, target) {
    if (!Number.isFinite(this.distance(from,target))) return 0;
    const span = this.unitSpan(DATA.groups[target.faction]?.[target.type]);
    const center = {x:target.x+(span-1)/2,y:target.y+(span-1)/2};
    const distance = this.distance(from,center);
    if (distance < .01) return 0;
    if (this.closedGratingBetween(from,center) && this.projectilePath(from,center)) return 5;
    const dx = (center.x-from.x)/distance;
    const dy = (center.y-from.y)/distance;
    const clear = cell => WORLD.walkable(this.tiles[cell]) && (this.tiles[cell] !== 2 || this.doorOpen(cell));
    const samples = [-.36,-.12,.12,.36].map(offset =>
      ({x:center.x-dy*offset*span,y:center.y+dx*offset*span}));
    const obstructed = samples.filter(point => !this.trace(from,point,clear)).length;
    if (obstructed >= 3) return 5;
    if (obstructed >= 2) return 2;
    const blockers = this.units.filter(unit => unit !== from && unit.id !== from.id && unit !== target &&
      unit.hp > 0 && !SPELL_RUNTIME.has(this,unit,"banished") &&
      Number.isFinite(this.distance(from,unit))).flatMap(unit =>
      this.occupiedPoints(unit,this.unitSpan(DATA.groups[unit.faction][unit.type])));
    const blocked = samples.filter(point => !this.trace(from,point,clear) || blockers.some(body => {
      const forward = (body.x-from.x)*dx+(body.y-from.y)*dy;
      if (forward <= .15 || forward >= distance-.15) return false;
      const fraction = forward/distance;
      return Math.hypot(body.x-from.x-(point.x-from.x)*fraction,body.y-from.y-(point.y-from.y)*fraction) <= .38;
    })).length;
    return blocked >= 2 ? 2 : 0;
  }

  defenseAgainst(target, origin, stats = this.unitStats(target.faction,target.type,target.level)) {
    const base = target.wolfUntil > this.clock ? 12+(stats.difficultyBonus ?? 0) : stats.ac;
    return SPELL_RUNTIME.armor(this,target,base,stats.dex) + this.coverBonus(origin,target) +
      (target.faithUntil > this.clock && !SPELL_RUNTIME.has(this,target,"faith") ? 2 : 0);
  }

  tryJinx(attacker, target) {
    const dc = DATA.monsters[target.type]?.spellDC;
    if (!dc || !SPELL_RUNTIME.canReact(this,target) || target.blindUntil > this.clock ||
        SPELL_RUNTIME.has(this,target,"blind") || SPELL_RUNTIME.concealed(this,target,attacker) ||
        !this.sight(target,attacker)) return false;
    target.reactionAt = this.clock + DATA.round;
    if (this.savingThrow(attacker,"wis",dc)) return false;
    this.combatText(target,"倒霉");
    return true;
  }

  resolveShots() {
    this.shots = this.shots.filter(shot => {
      const source = this.units.find(unit => unit.id === shot.source);
      const objectRef = shot.objectRef ?? (shot.doorCell != null ? {kind:"door",cell:shot.doorCell} : null);
      const enemy = objectRef ? this.objectTarget(objectRef) :
        this.units.find(unit=>unit.id===shot.target);
      const from = this.shotPoint(shot, shot.lastAt ?? shot.start);
      const to = this.shotPoint(shot, this.clock);
      const contact = (shot.hit || shot.shield) && enemy &&
        (enemy.hp > 0 || this.downed(enemy)) && this.canFight(enemy) ?
        this.shotContact(from, to, enemy) : null;
      const angle = Math.atan2(shot.toY - shot.y, shot.toX - shot.x);
      if (this.canFight(shot) && this.projectilePath(from,contact || to,shot.doorCell)) {
        if (contact) {
          this.impact(source, enemy, shot, angle, shot);
          this.showSpellPulse(contact,{motif:shot.shield ? "guard" : shot.shape ?? "steel",
            color:shot.shield ? "#c0e8ff" : shot.color},"impact",0,.25);
        }
        else if (this.clock < shot.until) {
          shot.lastAt = this.clock;
          return true;
        } else if (enemy?.isObject) this.impact(source,enemy,shot,angle,shot);
        else {
          this.combatText(to, "未命中");
          this.onEvent("sound", "miss");
        }
      } else {
        this.sparks(from, angle, "#dbbe96", "wall");
      }
      this.finishStrike(source);
      return false;
    });
  }

  advancedRaid() {
    return (this.raid?.level ?? 0) >= 3;
  }

  advancedState() {
    // Stored with the wave, so restoring a save cannot reset spent attempts.
    return this.raid.advanced ??= {searched:{},attempts:{},breath:{},resistance:{}};
  }

  advancedAvailable(unit) {
    return unit.hp > 0 && !unit.fleeing && !(unit.blindUntil > this.clock) &&
      !(unit.restrainedUntil > this.clock) && !(unit.climbOutUntil > this.clock) &&
      !(unit.paralyzedUntil > this.clock) && !(unit.confusedUntil > this.clock) &&
      !this.prone(unit) && !SPELL_RUNTIME.has(this,unit,"blind") &&
      !SPELL_RUNTIME.incapacitated(this,unit) && !SPELL_RUNTIME.restraint(this,unit);
  }

  advancedSkill(stats, kind) {
    const ability = {perception:"wis",tools:"dex",arcana:"int",medicine:"wis"}[kind];
    const defaults = {
      perception: Boolean(stats.detect || stats.mapLeader),
      tools: Boolean(stats.disarm || stats.fastHands || stats.gear?.includes("盗贼工具")),
      arcana: stats.spellAbility === "int" || (stats.int >= 1 && Boolean(stats.prepared?.length)),
      medicine: stats.healAbility === "wis" || Boolean(stats.life || stats.land || stats.heal && !stats.inspire)
    };
    const rank = Number(stats.skills?.[kind] ?? defaults[kind]);
    return {bonus: (stats[ability] ?? 0) + rank * stats.proficiency, rank};
  }

  advancedPassive(stats) {
    return stats.passivePerception ?? (stats.passive != null && stats.passive !== 10 + stats.wis ?
      stats.passive : 10 + this.advancedSkill(stats,"perception").bonus);
  }

  advancedProfile(unit) {
    return this.unitStats("raiders",unit.type,unit.level);
  }

  advancedCheck(unit, kind, help = false) {
    const stats = this.advancedProfile(unit);
    const {bonus,rank} = this.advancedSkill(stats,kind);
    const reliable = rank > 0 && unit.level >= 7 && (stats.reliableTalent ?? Boolean(stats.sneak));
    const roll = SPELL_RUNTIME.rollD20(this,help,unit.poisonUntil > this.clock || SPELL_RUNTIME.has(this,unit,"poison"));
    return Math.max(roll,reliable ? 10 : 1) + bonus +
      (stats.jackOfAllTrades && !rank ? Math.floor(stats.proficiency/2) : 0) +
      (kind === "tools" ? Number(Boolean(this.militarySupport(unit))) : 0);
  }

  advancedHealing(unit) {
    const stats = this.advancedProfile(unit);
    return unit.healSlots?.some(count=>count>0) || unit.layPool>0 ||
      (stats.prepared?.some(id=>SPELL_EFFECTS[id]?.effect === "heal") &&
        unit.spellSlots?.some(count=>count>0));
  }

  advancedOrder(active, profile) {
    const stats = new Map(active.map(unit=>[unit,profile(unit)]));
    const scout = active.slice().sort((a,b)=>this.advancedPassive(stats.get(b)) - this.advancedPassive(stats.get(a)))[0];
    const handler = active.filter(unit=>unit !== scout).sort((a,b)=>
      this.advancedSkill(stats.get(b),"tools").bonus - this.advancedSkill(stats.get(a),"tools").bonus)[0];
    const shields = active.filter(unit=>stats.get(unit).shield).sort((a,b)=>stats.get(b).ac - stats.get(a).ac);
    const caster = unit => Number(Boolean(stats.get(unit).prepared?.length || stats.get(unit).heal || stats.get(unit).spell));
    const rest = active.slice().sort((a,b)=>caster(b)-caster(a));
    return {scout,order:[...new Set([scout,handler,...shields,...rest].filter(Boolean))]};
  }

  advancedFormation(raiders) {
    const active = raiders.filter(unit=>this.advancedAvailable(unit));
    const {scout,order} = this.advancedOrder(active,unit=>this.advancedProfile(unit));
    const ai = this.advancedState();
    const free = order.filter(unit=>!MECHANISMS.isHolding(this,unit));
    const ordered = free.length ? [...free,...order.filter(unit=>!free.includes(unit))] : order;
    ai.scout = (free.includes(scout) ? scout : free[0] ?? scout)?.id ?? null;
    ai.formation = ordered.map(unit=>unit.id);
    return ordered[0];
  }

  advancedReveal(unit, trap, exposed = false) {
    const first = unit && !unit.knownTraps?.includes(trap.cell);
    const point = this.point(trap.cell);
    for (const ally of this.livingRaiders()) {
      if (ally !== unit && (!unit || this.distance(ally,unit) > 7) &&
          (!exposed || this.distance(ally,point) > 7 || !this.sight(ally,point))) continue;
      const known = ally.knownTraps ??= [];
      if (known.includes(trap.cell)) continue;
      known.push(trap.cell);
      ally.step = null;
      this.stateFor(ally).retryAt = 0;
    }
    if (first && !exposed) this.combatText(unit,"发现机关","#b5dcff");
    if (first && !exposed && trap.type==="needle") this.doorSay(unit,"needle",trap.cell);
  }

  advancedNotice(unit, stats, upcoming = null) {
    if (!this.advancedAvailable(unit) || (upcoming == null && unit.trapNoticeAt > this.clock)) return;
    unit.trapNoticeAt = this.clock + .22;
    const ai = this.advancedState();
    const tiles = this.raid.search.tiles;
    const feature = cell => tiles[cell] === 2 || this.stairAt(cell) != null || (() => {
      const sides = this.adjacent(cell).filter(next=>WORLD.walkable(tiles[next]));
      return sides.length === 2 && sides[0] + sides[1] !== 2 * cell;
    })();
    const canSearch = ai.scout === unit.id && !this.raid.retreat && !unit.combo && unit.target == null;
    const approach = upcoming != null && feature(upcoming);
    const keyFor = cell => cell + ":" + unit.id;
    // On a new threshold, search even when there is no trap. Reuse that result for nearby clues.
    if (approach && canSearch && !Object.hasOwn(ai.searched,keyFor(upcoming))) {
      ai.searched[keyFor(upcoming)] = this.advancedCheck(unit,"perception");
    }
    for (const trap of this.trapStates) {
      const point = this.point(trap.cell);
      if (trap.disabled || this.entryProtected(trap.cell) || this.distance(unit,point)>3.4 ||
          !this.sight(unit,point,trap.type === "needle")) continue;
      const profile = this.trapStats(trap.type);
      if (unit.knownTraps?.includes(trap.cell) || profile.turret || trap.exposed ||
          this.advancedPassive(stats) >= (profile.noticeDC ?? 15)) {
        this.advancedReveal(unit,trap);
      } else {
        const approachRoll = approach && this.distance(this.point(upcoming),point) <= 1.1 ?
          ai.searched[keyFor(upcoming)] : undefined;
        const key = keyFor(trap.cell);
        if (ai.scout === unit.id && (!Object.hasOwn(ai.searched,key) || key === keyFor(upcoming))) {
          if (approachRoll !== undefined) ai.searched[key] = approachRoll;
          else if ((profile.visibleTrigger ?? trapClues.has(trap.type)) && canSearch) {
            ai.searched[key] = this.advancedCheck(unit,"perception");
          }
          if (ai.searched[key] >= (profile.noticeDC ?? 15)) this.advancedReveal(unit,trap);
        }
      }
      if (upcoming == null && !this.raid.retreat && !unit.fleeing && unit.knownTraps?.includes(trap.cell) &&
          breakableTraps.has(trap.type) && MECHANISMS.enabled(this,trap.cell) &&
          !(unit.ready > this.clock) && !unit.combo &&
          this.distance(unit,point) <= 1.5 && this.sight(unit,point,trap.type === "needle") &&
          !this.visibleEnemies(unit,stats).some(entry=>entry.distance <= 1.25)) {
        this.advancedBreakTrap(unit,trap);
      }
    }
  }

  advancedSafeRoute(unit,target,except = null) {
    const blocked = new Set(this.trapStates.filter(trap=>!trap.disabled && trap.cell !== except &&
      unit.knownTraps?.includes(trap.cell)).map(trap=>trap.cell));
    return this.route(this.cellAt(unit.x,unit.y),target,blocked,this.raid.search.tiles,unit);
  }

  advancedDisarmTrap(unit,trap) {
    const info = this.trapStats(trap.type);
    if (info.turret || trap.type === "needle" || trap.disabled || trap.disarmTried?.includes(unit.id)) return false;
    (trap.disarmTried ??= []).push(unit.id);
    unit.ready = Math.max(unit.ready ?? 0,this.clock) + DATA.round;
    if (this.advancedCheck(unit,"tools") < (info.dc ?? 12)) {
      this.speak(unit,"rogueFailed",{key:"failedDisarm."+trap.cell,priority:3});
      return false;
    }
    trap.disabled = true;
    BATTLE_ANALYSIS.active(this).disarmed++;
    this.combatText(unit,"拆除机关","#abe5aa");
    this.writeLog(`${DATA.raiders[unit.type].name}拆除了${info.name}，本轮失效。`);
    this.speak(unit,DATA.raiders[unit.type].lines?.disarm ? "disarm" : "rogueDisarm",
      {key:"disarm."+trap.cell,priority:4});
    return true;
  }

  advancedInEmergency(unit,stats) {
    return Boolean(this.raid.retreat || unit.fleeing || this.raiderReinforcement(unit) ||
      this.visibleEnemies(unit,stats).length ||
      [...this.contacts.values()].some(entry=>entry.until > this.clock &&
        this.units.some(enemy=>enemy.id === entry.id && enemy.hp > 0)));
  }

  advancedCrossing(unit,point,goal) {
    const here = this.cellAt(unit.x,unit.y);
    const next = this.cellAt(point.x,point.y);
    const motion = this.stateFor(unit);
    if (here !== next && (motion.noticeCell !== next || motion.noticeFrom !== here)) {
      motion.noticeCell = next;
      motion.noticeFrom = here;
      this.advancedNotice(unit,this.advancedProfile(unit),next);
    }
    const trap = this.trapStates.find(entry => entry.cell === next && !entry.disabled &&
      unit.knownTraps?.includes(next) && this.distance(unit,this.point(next)) > .54 &&
      this.distance(point,this.point(next)) <= .54);
    if (!trap) return true;
    const stats = this.advancedProfile(unit);
    const emergency = this.advancedInEmergency(unit,stats);
    if (!emergency && trap.type !== "needle" && trap.ready <= this.clock && MECHANISMS.enabled(this,trap.cell)) {
      const info = this.trapStats(trap.type);
      const spot = this.point(next);
      if (!info.turret && MECHANISMS.familiarTrap(this,trap)) return false;
      if (!info.turret && this.advancedSkill(stats,"tools").rank > 0 &&
          !trap.disarmTried?.includes(unit.id) && !(unit.ready > this.clock) && !unit.combo) {
        if (this.advancedDisarmTrap(unit,trap)) return true;
      }
      const disarmer = !info.turret && this.activeRaiders().find(ally=>ally !== unit && this.advancedAvailable(ally) &&
        this.advancedSkill(this.advancedProfile(ally),"tools").rank > 0 && !trap.disarmTried?.includes(ally.id) &&
        !(ally.ready > this.clock) && !ally.combo && this.distance(ally,spot) <= 1.5 && this.sight(ally,spot,true));
      if (disarmer && (trap.disarmWaitUntil ??= this.clock + 1.2) > this.clock) return false;
    }
    this.advancedBreakTrap(unit,trap);
    return true;
  }

  advancedTrapDisarmStep(unit,stats,threats,dt) {
    if (threats.length || this.raid.retreat || this.raid.fightingDanger ||
        this.advancedSkill(stats,"tools").rank <= 0 || (unit.ready ?? 0) > this.clock || unit.combo) return false;
    const trap = this.trapStates.find(entry=>!entry.disabled && entry.type !== "needle" && entry.ready <= this.clock &&
      !this.trapStats(entry.type).turret && MECHANISMS.enabled(this,entry.cell) &&
      unit.knownTraps?.includes(entry.cell) && !entry.disarmTried?.includes(unit.id) &&
      this.distance(unit,this.point(entry.cell)) <= 2.6 && this.sight(unit,this.point(entry.cell),true));
    if (!trap) return false;
    if (this.distance(unit,this.point(trap.cell)) <= 1.5) {
      this.advancedDisarmTrap(unit,trap);
      return true;
    }
    return this.walk(unit,trap.cell,dt);
  }

  advancedBreakTrap(unit,trap) {
    if (!breakableTraps.has(trap.type) || trap.disabled || !MECHANISMS.enabled(this,trap.cell) ||
        !this.advancedTrapRoll(unit,trap.cell,this.trapStats(trap.type).name)) return false;
    trap.disabled = true;
    return true;
  }

  advancedTrapRoll(unit,cell,name) {
    if (unit.faction !== "raiders" || !this.advancedRaid() || !this.advancedAvailable(unit)) return false;
    const attempts = this.advancedState().attempts;
    if (["broken","cross"].includes(attempts[cell]?.result)) return false;
    const broken = this.roll(10) <= 3;
    (attempts[cell] ??= {}).result = broken ? "broken" : "cross";
    if (!broken) return false;
    unit.ready = Math.max(unit.ready ?? 0,this.clock) + DATA.round;
    BATTLE_ANALYSIS.active(this).disarmed++;
    this.combatText(unit,"暴力破坏机关","#abe5aa");
    this.writeLog(`${DATA.raiders[unit.type].name}砸坏了${name}，本轮失效。`);
    return true;
  }

  advancedTargetBonus(unit, {enemy,distance}, ranged) {
    const stats = DATA.monsters[enemy.type];
    const ai = this.advancedState();
    const attack = this.advancedProfile(unit);
    const weak = enemy.hp <= Math.max(1,attack.dice[0]*(attack.dice[1]+1)/2+attack.dice[2]) *
      (attack.attacks ?? 1);
    const exposedCaster = stats.spellId || stats.spellDC || stats.powers?.some(power=>power.spellId) ||
      enemy.concentration != null;
    const guardsAlly = this.livingRaiders().some(ally=>ally!==unit && this.distance(ally,enemy)<=2 &&
      this.sight(unit,ally));
    return (weak ? 1.8 : 0) + (ranged && exposedCaster ? 1.75 : 0) +
      (!ranged && attack.shield && guardsAlly && distance<=3.2 ? 1.6 : 0) +
      (ai.resistance[enemy.id]?.[attack.damageType] ?? 0) * -1;
  }

  advancedPositionPenalty(unit,point,enemies,ranged,tiles) {
    const ai = this.advancedState();
    let penalty = 0;
    for (const enemy of enemies) {
      const breath = ai.breath[enemy.id];
      if (breath && this.distance(enemy,point) <= breath.reach &&
          this.inFireBreath(enemy,point,breath.angle,breath.reach)) penalty += 3;
      const span = this.unitSpan(DATA.monsters[enemy.type]);
      if (ranged && span > 1 && !this.fitsAt(this.cellAt(point.x,point.y),span,tiles)) penalty -= 1.4;
    }
    if (ranged) {
      const here = this.cellAt(point.x,point.y);
      if (tiles[here] === 2) penalty += 4;
      if (!this.trace(unit,point,cell=>tiles[cell] !== 2)) penalty += 1;
      for (const ally of this.livingRaiders()) {
        if (ally !== unit && this.distance(point,ally) < 1.15) penalty += 1.4;
      }
    }
    for (const cell of unit.knownTraps ?? []) {
      const trap = this.trapStates.find(entry => entry.cell === cell && !entry.disabled && entry.ready <= this.clock);
      if (trap && this.distance(point,this.point(cell)) <= (this.trapStats(trap.type).radius ?? 0.65) + 0.1) {
        penalty += 6;
      }
    }
    return penalty;
  }

  advancedHealOrder(a,b) {
    const urgency = unit => this.downed(unit) ? 10 + unit.deathSaves.failures +
      4 * Number(this.units.some(enemy=>enemy.faction === "monsters" && enemy.hp > 0 &&
        this.combatDistance(unit,enemy) <= 1.06 && this.sight(enemy,unit))) : 1-unit.hp/unit.maxHp;
    return urgency(b)-urgency(a);
  }

  advancedSupportMove(unit,stats,threats,dt) {
    const patient = this.units.filter(ally=>ally.faction==="raiders" && this.downed(ally) &&
      this.distance(unit,ally)<=6 && this.sight(unit,ally)).sort((a,b)=>this.advancedHealOrder(a,b))[0];
    if (!patient) return false;
    const danger = threats.find(({enemy})=>this.combatDistance(enemy,patient)<=1.4 && this.sight(enemy,patient));
    if (stats.shield && danger && !threats.some(entry=>entry.distance<=1.06)) {
      const cover = this.combatPosition(unit,stats,danger.enemy,threats,"engage");
      if (Number.isInteger(cover) && this.walk(unit,cover,dt)) return true;
    }
    if (unit.layPool > 0 && this.distance(unit,patient)>1.06 && this.distance(unit,patient)<=4 &&
        !threats.some(entry=>entry.distance<=1.25) &&
        this.advancedSafeRoute(unit,this.cellAt(patient.x,patient.y)) &&
        this.walk(unit,this.cellAt(patient.x,patient.y),dt)) {
      return true;
    }
    return false;
  }

  advancedFormationMove(unit,leader,dt) {
    const ids = this.advancedState().formation ?? [];
    const index = ids.indexOf(unit.id);
    const aheadRaw = this.units.find(ally=>ally.id === ids[index-1] && ally.hp > 0) ?? leader;
    const ahead = this.distance(unit,leader) < this.distance(aheadRaw,leader) ? leader : aheadRaw;
    const stats = this.advancedProfile(unit);
    const spacing = index === 1 ? 1.15 : stats.spell || stats.heal || stats.range > 5 ? 1.85 : 1.35;
    if (!this.advancedInEmergency(unit,stats)) {
      const hazard = this.trapStates.find(trap=>{
        if (trap.disabled || trap.type === "needle" || trap.ready > this.clock || !unit.knownTraps?.includes(trap.cell)) return false;
        const info = this.trapStats(trap.type);
        if (info.turret || !MECHANISMS.enabled(this,trap.cell)) return false;
        const radius = info.radius ?? 0.65;
        const spot = this.point(trap.cell);
        const leadDist = this.distance(leader,spot);
        const selfDist = this.distance(unit,spot);
        const familiarBusy = this.activeRaiders().some(ally=>ally.familiar?.hp > 0 && ally.familiar.job?.kind === "trap" &&
          ally.familiar.job.cell === trap.cell);
        return (familiarBusy || leadDist <= Math.max(1.1,radius + 0.1)) &&
          selfDist > radius + 0.15 && selfDist <= radius + 1.4 && this.sight(unit,spot);
      });
      if (hazard) {
        unit.step = null;
        return true;
      }
    }
    if (this.distance(unit,ahead) > spacing || this.distance(unit,leader) > spacing * Math.max(1.5,index) ||
        !this.sight(unit,ahead)) {
      return this.walk(unit,this.cellAt(ahead.x,ahead.y),dt);
    }
    unit.step = null;
    return true;
  }

  advancedSpells(unit,stats,threats) {
    if (unit.combo || (unit.ready ?? 0)>this.clock || !this.advancedAvailable(unit)) return false;
    const prepared = stats.prepared ?? [];
    const dispelSlot = (unit.spellSlots ?? []).findIndex((count,index)=>index>=2 && count>0);
    if (dispelSlot >= 2 && prepared.includes("dispel-magic")) {
      for (const zone of this.raid.spellZones ?? []) {
        const source = this.units.find(other=>other.id===zone.source);
        if (!source || source.faction===unit.faction || !zone.difficult || !SPELL_RUNTIME.zoneActive(this,zone) ||
            !this.livingRaiders().some(ally=>SPELL_RUNTIME.zoneContains(this,zone,ally))) continue;
        if (this.castSpell("dispel-magic",{caster:unit,slot:dispelSlot+1,event:{zone}}).ok) return true;
      }
    }
    const patients = this.units.filter(ally=>ally.faction === "raiders" && !DATA.raiders[ally.type]?.undead &&
      (this.downed(ally) || ally.hp > 0 && ally.hp*2 <= ally.maxHp && !threats.some(entry=>entry.distance<=1.25)) &&
      this.sight(unit,ally)).sort((a,b)=>this.advancedHealOrder(a,b));
    for (const target of patients) {
      for (const id of prepared.filter(id=>SPELL_EFFECTS[id]?.effect === "heal")) {
        const spell = SPELLS.get(id);
        if (!this.downed(target) && target.hp*3 > target.maxHp && spell?.castingTime !== "附赠动作") continue;
        const slot = this.lowestSpellSlot(unit,spell.level);
        if (slot && this.castSpell(id,{caster:unit,target,point:target,slot}).ok) {
          this.syncHealSlots(unit);
          return true;
        }
      }
    }
    const selected = this.chooseTarget(unit,threats,true);
    if (!selected) return false;
    const target = selected.enemy;
    const ai = this.advancedState();
    const strong = threats.filter(({enemy})=>this.advancedHighThreat(enemy));
    const expensive = strong.length > 0 || threats.length >= 3 || this.raid.fightingDanger;
    const known = ai.resistance[target.id] ?? {};
    const scroll = unit.scrolls?.[0];
    const choices = [...new Set([...prepared,...(scroll && expensive ? [scroll] : [])])]
      .sort((a,b)=>(known[SPELL_EFFECTS[a]?.type] ?? 0)-(known[SPELL_EFFECTS[b]?.type] ?? 0) ||
        (expensive ? -1 : 1)*((SPELLS.get(a)?.level ?? 0)-(SPELLS.get(b)?.level ?? 0)));
    for (const id of choices) {
      const spell = SPELLS.get(id);
      const profile = SPELL_EFFECTS[id];
      if (!spell || !profile || profile.trigger || !["damage","zone","thorns","status"].includes(profile.effect) ||
          known[profile.type] === 2 || (spell.level >= 2 && !expensive) ||
          (spell.level === 1 && !expensive && !strong.length && !known[stats.damageType]) ||
          (!spell.level && stats.spellId === id) ||
          (spell.concentration && unit.concentration != null)) continue;
      const area = profile.area || profile.zone || profile.effect === "thorns";
      const centers = area ? threats.flatMap(({enemy})=>[enemy,...this.adjacent(this.cellAt(enemy.x,enemy.y))
        .filter(cell=>WORLD.walkable(this.raid.search.tiles[cell])).map(cell=>this.point(cell))]) : [target];
      const aims = [];
      for (const point of centers) {
        const affected = area ? SPELL_RUNTIME.areaTargets(this,unit,point,profile) : [];
        const protectedAllies = stats.carefulSpell && unit.sorceryPoints > 0 && profile.area &&
          profile.roll && !["attack","direct"].includes(profile.roll) &&
          affected.filter(ally=>ally.faction==="raiders").every(ally=>ally !== unit) &&
          affected.filter(ally=>ally.faction==="raiders").length <= stats.cha;
        if (area && (affected.some(ally=>ally.faction==="raiders") && !protectedAllies ||
           !affected.some(enemy=>enemy.faction==="monsters"))) continue;
        if ((profile.zone || profile.effect === "thorns") &&
            !this.livingRaiders().every(ally=>this.advancedClearExit(ally,point,profile))) continue;
        aims.push({point,count:affected.length});
      }
      for (const {point} of aims.sort((a,b)=>b.count-a.count)) {
        const innate = scroll === id && expensive;
        const slot = innate ? spell.level : this.lowestSpellSlot(unit,spell.level);
        if ((!spell.level || innate || slot > 0) && this.castSpell(id,{caster:unit,target,point,slot,innate}).ok) {
          if (innate) unit.scrolls.shift();
          this.syncHealSlots(unit);
          return true;
        }
      }
    }
    return false;
  }

  advancedHighThreat(enemy) {
    const stats = DATA.monsters[enemy.type];
    return stats.spellDC || stats.spellId || (stats.xp ?? 0) >= 450 || enemy.concentration != null;
  }

  advancedClearExit(unit,point,profile) {
    const path = this.advancedSafeRoute(unit,DATA.entrance) ??
      this.route(this.cellAt(unit.x,unit.y),DATA.entrance,null,this.raid.search.tiles,unit);
    const radius = (profile.radius ?? (profile.effect === "thorns" ? 20 : 0)) / DATA.feetPerTile;
    if (!path || !radius) return false;
    return !path.some(cell=>{
      const tile = this.point(cell);
      if (this.distance(tile,point) === Infinity) return false;
      return profile.shape === "cube" ? Math.max(Math.abs(tile.x-point.x),Math.abs(tile.y-point.y))<=radius :
        this.distance(tile,point)<=radius;
    });
  }

  advancedWithdraw(unit,stats,threats,dt) {
    if (this.raid.fearRetreat || unit.fleeing || this.carried(unit) || !stats.shield || !threats.length) return false;
    const carrier = this.livingRaiders().find(ally=>this.carried(ally)>0 && this.distance(unit,ally)<=4 &&
      this.sight(unit,ally));
    const near = threats.find(entry=>entry.distance <= (stats.longRange || stats.range)/DATA.feetPerTile + .06);
    if (!carrier || !near || unit.hp*3 <= unit.maxHp) return false;
    const ai = this.advancedState();
    if (ai.rearguard && !this.livingRaiders().some(ally=>ally.id===ai.rearguard.unit &&
        this.distance(ally,carrier)<=4 && this.advancedAvailable(ally))) delete ai.rearguard;
    ai.rearguard ??= {unit:unit.id,until:this.clock+DATA.round};
    if (ai.rearguard.unit !== unit.id || ai.rearguard.until <= this.clock) return false;
    const here = this.cellAt(unit.x,unit.y);
    const path = this.advancedSafeRoute(carrier,DATA.entrance);
    if (path?.includes(here)) {
      const aside = this.adjacent(here).find(cell=>WORLD.walkable(this.raid.search.tiles[cell]) &&
        !path.includes(cell) && !unit.knownTraps?.includes(cell));
      if (aside != null) return this.walk(unit,aside,dt);
      return false;
    }
    unit.step = null;
    return true;
  }

  allyCellClaimed(unit, cell, allies = this.livingRaiders()) {
    return allies.some(ally => ally !== unit && (
      this.cellAt(ally.x, ally.y) === cell ||
      ally.step?.cell === cell ||
      ally.deviceCover?.cover === cell ||
      this.stateFor(ally).goal === cell
    ));
  }

  tryAttachDeviceCover(unit, turretCell) {
    if (unit.faction !== "raiders" || !this.advancedRaid()) return;
    const here = this.cellAt(unit.x, unit.y);
    const allies = this.livingRaiders();
    if (allies.some(ally => ally !== unit && this.cellAt(ally.x, ally.y) === here)) return;
    const tiles = this.raid.search?.tiles ?? this.grid;
    const turretPoint = this.point(turretCell);
    const freeCover = this.adjacent(here).find(cell =>
      WORLD.walkable(tiles[cell]) &&
      !this.projectilePath(turretPoint, this.point(cell)) &&
      !unit.knownTraps?.includes(cell) &&
      !this.allyCellClaimed(unit, cell, allies)
    );
    if (freeCover == null) return;
    const exits = this.adjacent(here).filter(adj => WORLD.walkable(tiles[adj])).length;
    if (exits <= 2 && allies.some(ally => ally !== unit && this.distance(ally, this.point(here)) < 2.2)) return;
    unit.deviceCover = { type: "turret", cell: turretCell, from: here, cover: freeCover, until: unit.ready + 2 };
  }

  advancedDeviceCover(unit,stats,threats,dt) {
    if (!stats.range || stats.range <= 5 && (!stats.altAttack || unit.ammo === 0) ||
        threats.length > 0 || this.raid.fightingDanger) return false;
    const focus = unit.deviceCover;
    if (!focus || focus.until <= this.clock ||
        (focus.type === "relay" ? this.raid.disabledRelays?.includes(focus.cell) :
          !this.trapStates.some(trap=>trap.cell === focus.cell && !trap.disabled))) return false;
    const here = this.cellAt(unit.x,unit.y);
    const point = this.point(focus.cell);
    const allies = this.livingRaiders();
    if (this.clock >= (unit.ready ?? 0)) {
      if (this.distance(unit, point) <= stats.sight && this.facilityWeapon(unit,stats,point,false)) return false;
      const fromBlocked = here !== focus.from && this.allyCellClaimed(unit, focus.from, allies);
      if (fromBlocked || !this.advancedSafeRoute(unit,focus.from) || this.distance(unit,this.point(focus.from)) > 4) {
        let altFrom = null;
        const tiles = this.raid.search.tiles;
        for (const entry of this.reachableCells(here, null, tiles, unit)) {
          if (entry.cost > 16) break;
          const { cell } = entry;
          if (!WORLD.walkable(tiles[cell]) || unit.knownTraps?.includes(cell)) continue;
          if (cell !== here && this.allyCellClaimed(unit, cell, allies)) continue;
          const spot = this.point(cell);
          if (this.distance(spot, point) <= stats.sight && this.facilityWeapon(unit, stats, point, false, spot)) {
            altFrom = cell;
            break;
          }
        }
        if (altFrom != null) focus.from = altFrom;
        else if (fromBlocked) {
          delete unit.deviceCover;
          return false;
        }
      }
      const moving = here !== focus.from && this.distance(unit,this.point(focus.from)) <= 4 &&
        Boolean(this.advancedSafeRoute(unit,focus.from)) && !this.allyCellClaimed(unit, focus.from, allies);
      const step = moving && this.walk(unit,focus.from,dt);
      if (!step && (!moving || !this.stateFor(unit).waitingForTraffic)) delete unit.deviceCover;
      return step || (moving && Boolean(this.stateFor(unit).waitingForTraffic));
    }
    if (!this.projectilePath(point,unit)) {
      if (allies.some(ally => ally !== unit && this.cellAt(ally.x, ally.y) === here)) {
        delete unit.deviceCover;
        return false;
      }
      unit.step = null;
      return true;
    }
    const covers = this.adjacent(here).filter(cell=>WORLD.walkable(this.raid.search.tiles[cell]) &&
      !this.projectilePath(point,this.point(cell)) && !unit.knownTraps?.includes(cell) &&
      !threats.some(({enemy})=>this.distance(enemy,this.point(cell)) < 2) &&
      !this.allyCellClaimed(unit, cell, allies));
    const cover = (focus.cover != null && covers.includes(focus.cover) ? focus.cover : null) ?? covers[0] ?? null;
    if (cover != null) {
      focus.cover = cover;
      return this.walk(unit,cover,dt);
    }
    delete unit.deviceCover;
    return false;
  }

  noticeTraps(unit, stats) {
    if (this.advancedRaid()) return this.advancedNotice(unit,stats);
    const scout = this.livingRaiders().find(raider=>DATA.raiders[raider.type].mapLeader);
    const bonus = !stats.special && this.hasNews("victorRich") ? 15 : 0;
    const detect = Math.min(99,(stats.detect ?? 0)+bonus+(scout && this.distance(scout,unit)<=7 ? 30 : 0));
    if (!detect || unit.blindUntil > this.clock || unit.trapNoticeAt > this.clock) return;
    unit.trapNoticeAt = this.clock + 0.22;
    for (const trap of this.trapStates) {
      const point = this.point(trap.cell);
      if (trap.disabled || unit.trapsChecked?.includes(trap.cell) ||
          this.distance(unit, point) > 3.4 || !this.sight(unit, point)) continue;
      (unit.trapsChecked ??= []).push(trap.cell);
      if (unit.type === "kara" ? this.roll(20)+6 < (this.trapStats(trap.type).dc ?? 12) :
          this.roll(100) > detect) continue;
      this.speak(unit,"avoid",{key:"trapAvoid."+trap.cell,priority:4});
      (unit.knownTraps ??= []).push(trap.cell);
      if (stats.mapLeader) for (const ally of this.livingRaiders()) {
        if (ally===unit || this.distance(ally,unit)>7) continue;
        if (!(ally.knownTraps ??= []).includes(trap.cell)) ally.knownTraps.push(trap.cell);
        ally.step = null;
      }
      unit.step = null;
      this.stateFor(unit).retryAt = 0;
      this.combatText(unit, "发现机关", "#b5dcff");
    }
  }

  prioritizeLoot(unit, leader, threats, dt) {
    if (this.raid.fightingDanger) return false;
    const advanced = this.advancedRaid();
    if (!advanced && this.raid.tactics !== "snatch" && this.raid.tactics !== "rush" && !DATA.raiders[unit.type].snatch) return false;
    if (!leader || unit.combo?.waiting || threats.some(threat => threat.distance < 0.85)) return false;
    const search = this.raid.search;
    const target = search.goal;
    if (target === null || !search.tiles[target]) return false;
    const item = search.vaults.includes(target) || search.drops.some(drop => drop.cell === target);
    if (advanced && (!item || threats.length)) return false;
    if (!item && this.raid.tactics === "rush" && threats.length && unit.type !== "rogue" && unit.type !== "monk") return false;
    if (item && this.distance(unit, this.point(target)) <= 0.47) return true;
    return this.walk(unit, target, dt);
  }

  facilityWeapon(unit, stats, point, allowMelee = false, origin = unit) {
    const canSpeak = weapon => !weapon.spellId || SPELL_RUNTIME.canUseComponents(this, unit, SPELLS.get(weapon.spellId), true);
    const ranged = stats.ranged ?? stats.range > 5;
    if (allowMelee && !ranged && canSpeak(stats) && this.distance(origin, point) <= stats.range / DATA.feetPerTile + 0.06 &&
        !this.closedGratingBetween(origin, point)) {
      return stats;
    }
    const alt = ranged ? stats : (unit.ammo !== 0 && stats.altAttack ? { ...stats, ...stats.altAttack } : null);
    if (alt && (alt.ranged ?? alt.range > 5) && canSpeak(alt) &&
        this.distance(origin, point) <= alt.range / DATA.feetPerTile && this.projectilePath(origin, point)) {
      return alt;
    }
    return null;
  }

  assistFacility(unit, stats, threats, dt) {
    if (this.raid.retreat || unit.fleeing || unit.blindUntil > this.clock ||
        SPELL_RUNTIME.has(this, unit, "blind") || threats.length > 0) return false;
    const advanced = this.advancedRaid();
    const ranged = stats.range > 5 ? stats : unit.ammo !== 0 && stats.altAttack ? { ...stats, ...stats.altAttack } : null;
    const allies = this.livingRaiders();
    const spotted = target => allies.some(ally =>
      ally.deviceCover?.cell === target.cell ||
      (this.sight(ally, target) && this.distance(ally, target) <= DATA.raiders[ally.type].sight));
    const facilities = [
      ...this.trapStates.map(trap => this.turretTarget(trap.cell)).filter(t => t && this.canFight(t)),
      ...((stats.sabotage || (advanced && ranged)) ?
        this.placements.filter(entry => entry.type === "relay").map(entry => this.relayTarget(entry.cell)).filter(Boolean) : [])
    ].filter(spotted).sort((a, b) => (a.kind === "turret" ? 0 : 1) - (b.kind === "turret" ? 0 : 1) ||
      this.distance(unit, a) - this.distance(unit, b));
    if (!facilities.length) return false;
    const tiles = this.raid.search.tiles;
    const here = this.cellAt(unit.x, unit.y);
    const sharingTile = allies.some(ally => ally !== unit && this.cellAt(ally.x, ally.y) === here);
    const exitsHere = this.adjacent(here).filter(adj => WORLD.walkable(tiles[adj])).length;
    const allySpreadPoint = (ally) => {
      const goal = this.stateFor(ally).goal;
      return goal != null ? this.point(goal) : ally;
    };
    const facilityCellScore = (cell, cost, target, isRanged, allyPoints) => {
      const point = this.point(cell);
      const coverWait = allies.some(ally => ally !== unit && ally.deviceCover?.from === cell) ? 2 : 0;
      const closePenalty = isRanged && this.distance(point, target) < 1.5 ? 1.5 : 0;
      let spreadPenalty = 0;
      let chokePenalty = 0;
      if (isRanged) {
        const exits = this.adjacent(cell).filter(adj => WORLD.walkable(tiles[adj])).length;
        chokePenalty = exits <= 1 ? 7 : exits === 2 ? 4 : 0;
        for (const allyPos of allyPoints) {
          const dist = this.distance(point, allyPos);
          if (dist < 1.15) spreadPenalty += 8;
          else if (dist < 1.8) spreadPenalty += 3.5;
          else if (dist < 2.2) spreadPenalty += 0.8;
        }
      }
      return (isRanged ? cost * 0.25 : cost) + coverWait + closePenalty + spreadPenalty + chokePenalty;
    };
    const allyPoints = allies.filter(ally => ally !== unit).map(allySpreadPoint);
    const holding = facilities.find(target =>
      this.sight(unit, target) && this.distance(unit, target) <= stats.sight &&
      this.facilityWeapon(unit, stats, target, target.kind === "turret"));
    const holdingWeapon = holding ? this.facilityWeapon(unit, stats, holding, holding.kind === "turret") : null;
    const holdingRanged = Boolean(holdingWeapon && (holdingWeapon.ranged ?? holdingWeapon.range > 5));
    const crowdedRanged = holdingRanged && allyPoints.some(pos => this.distance(unit, pos) < 1.35);
    const doorwayChoke = holdingRanged && exitsHere <= 2 &&
      allies.some(ally => ally !== unit && (this.distance(unit, ally) < 2.4 || this.distance(this.point(here), allySpreadPoint(ally)) < 2.4));
    if (holding && !sharingTile && !crowdedRanged && !doorwayChoke) {
      unit.step = null;
      unit.facing = Math.atan2(holding.y - unit.y, holding.x - unit.x);
      return true;
    }
    const holdingScore = holding ? facilityCellScore(here, 0, holding, holdingRanged, allyPoints) : Infinity;
    const motion = this.stateFor(unit);
    const reachable = this.reachableCells(here, null, tiles, unit);
    let sawFacility = null;
    for (const target of facilities) {
      if (!sawFacility && this.sight(unit, target) && this.distance(unit, target) <= stats.sight) sawFacility = target;
      let best = null;
      let bestScore = Infinity;
      for (const entry of reachable) {
        if (entry.cost > 36) break;
        const { cell, cost } = entry;
        if (!WORLD.walkable(tiles[cell]) || unit.knownTraps?.includes(cell)) continue;
        if ((cell !== here || sharingTile) && this.allyCellClaimed(unit, cell, allies)) continue;
        const point = this.point(cell);
        if (this.distance(point, target) > stats.sight) continue;
        const weapon = this.facilityWeapon(unit, stats, target, target.kind === "turret", point);
        if (!weapon) continue;
        const isRanged = weapon.ranged ?? weapon.range > 5;
        const score = facilityCellScore(cell, cost, target, isRanged, allyPoints);
        if (score < bestScore) {
          bestScore = score;
          best = cell;
        }
      }
      if (best != null && best !== here && (!holding || sharingTile ||
          ((motion.spreadAt ?? 0) <= this.clock && bestScore + 1.2 < holdingScore))) {
        motion.spreadAt = this.clock + 0.75;
        return this.walk(unit, best, dt);
      }
      if (best === here && !holding && this.distance(unit, this.point(best)) > 0.02) {
        return this.walk(unit, best, dt);
      }
    }
    if (holding) {
      unit.step = null;
      unit.facing = Math.atan2(holding.y - unit.y, holding.x - unit.x);
      return true;
    }
    const allyEngaging = sawFacility && allies.some(ally => ally !== unit && (
      ally.deviceCover?.cell === sawFacility.cell ||
      (this.sight(ally, sawFacility) && this.distance(ally, sawFacility) <= DATA.raiders[ally.type].sight &&
        this.facilityWeapon(ally, this.unitStats("raiders", ally.type, ally.level), sawFacility, sawFacility.kind === "turret"))
    ));
    if (sawFacility && allies.length > 1 && allyEngaging) {
      unit.step = null;
      unit.facing = Math.atan2(sawFacility.y - unit.y, sawFacility.x - unit.x);
      return true;
    }
    return false;
  }

  tryRelayShot(unit, stats, threats) {
    const advanced = unit.faction === "raiders" && this.advancedRaid();
    const ranged = stats.range > 5 ? stats : unit.ammo !== 0 && stats.altAttack ? {...stats,...stats.altAttack} : null;
    if ((!stats.sabotage && !(advanced && ranged)) || unit.blindUntil > this.clock || SPELL_RUNTIME.has(this,unit,"blind") ||
        unit.swing || unit.combo?.waiting ||
        this.clock < (unit.combo ? unit.combo.nextAt : unit.ready ?? 0) ||
        threats.some(threat => threat.distance < 2)) return false;
    const maxDist = advanced && ranged ? Math.min(stats.sight, ranged.range / DATA.feetPerTile) : stats.sight;
    const candidate = this.placements
      .map(entry => {
        if (entry.type !== "relay") return null;
        const target = this.relayTarget(entry.cell);
        if (!target || this.distance(unit, target) > maxDist || !this.sight(unit, target)) return null;
        const weapon = this.facilityWeapon(unit, stats, target, false);
        return weapon ? { target, weapon } : null;
      })
      .find(Boolean);
    if (!candidate) return false;
    unit.ready ??= this.clock;
    if (!this.attackTurn(unit, candidate.target, candidate.weapon)) return false;
    if (advanced) {
      const turret = this.trapStates.find(trap => !trap.disabled && this.trapStats(trap.type).turret &&
        this.projectilePath(this.point(trap.cell), unit));
      if (turret) this.tryAttachDeviceCover(unit, turret.cell);
    }
    return true;
  }

  breachDoor(unit, cell) {
    (this.raid.breachedDoors ??= []).push(cell);
    this.writeLog(`${DATA.raiders[unit.type].name}破开了一道门，本轮通行无阻。`);
    this.combatText(this.point(cell), "破门", "#ffca87");
    this.onEvent("sound", "impact");
    this.doorSay(unit,"broken",cell);
  }

  contactSpeech(unit, threats) {
    if (this.raid.boss != null) {
      if (unit.type === "gareth" && threats.some(({enemy})=>this.unitSpan(DATA.monsters[enemy.type])>=2)) this.bossCue(unit.type,"contact");
      if (unit.type === "kara" && unit.knownTraps?.length && threats.some(({enemy})=>DATA.monsters[enemy.type].range>5 ||
          DATA.monsters[enemy.type].altAttack)) this.bossCue(unit.type,"special");
      return;
    }
    if (this.livingRaiders().length === 1) {
      this.speak(unit, "contact");
      return;
    }
    const hard = threats.some(({ enemy }) => {
      const [top, bottom = 1] = (DATA.monsters[enemy.type].cr ?? "0").split("/");
      return Number(top) / Number(bottom) > this.raid.level;
    });
    if (hard) {
      const hasMage = this.livingRaiders().some(other => other !== unit && ["mage", "apprentice"].includes(other.type));
      if (this.speak(unit, "tough", { priority: 2, allowed: hasMage ? undefined : [0] })) return;
    }
    if (unit.type === "druid" && threats.some(({ enemy }) => enemy.type === "giantLizard")) {
      if (this.speak(unit, "druidBeast", { priority: 2 })) return;
    }
    this.speak(unit, "contact");
  }

  tryRaiderSpell(unit,stats,threats) {
    if (!threats.length || unit.combo || (unit.ready ?? 0)>this.clock || unit.blindUntil>this.clock) return false;
    const target = threats[0].enemy;
    const scroll = unit.scrolls?.[0];
    const names = scroll ? [scroll] : [...(stats.prepared ?? [])].reverse();
    if (!names.length) return false;
    for (const id of names) {
      if (!scroll && ["knock","dispel-magic"].includes(id)) continue;
      const profile = SPELL_EFFECTS[id];
      if (!profile) continue;
      const area = profile.area || profile.zone || profile.effect === "thorns";
      if (area) {
        const affected = SPELL_RUNTIME.areaTargets(this,unit,target,profile);
        if (affected.some(ally=>ally.faction===unit.faction) ||
            !affected.some(enemy=>enemy.faction==="monsters")) continue;
      }
      const innate = Boolean(scroll);
      const spellLevel = SPELLS.get(id)?.level ?? 0;
      const slot = innate ? spellLevel : this.lowestSpellSlot(unit,spellLevel);
      if (spellLevel && !innate && !slot) continue;
      const result = this.castSpell(id,{caster:unit,target,point:target,slot,innate});
      if (!result.ok) continue;
      this.syncHealSlots(unit);
      if (scroll) {
        unit.scrolls.shift();
        this.speak(unit,"scroll",{key:"scroll."+unit.id+"."+unit.scrolls.length,priority:5});
      }
      return true;
    }
    return false;
  }

  trySupport(unit, stats, threats) {
    if (unit.bonusUntil > this.clock) return;
    if (stats.layOnHands && unit.layPool > 0) {
      const ally = this.units.filter(other => other.faction === unit.faction && !DATA.raiders[other.type]?.undead &&
        (this.downed(other) || (other.hp > 0 && other.maxHp - other.hp >= 5)) &&
        this.distance(unit, other) <= 1.06 && this.sight(unit, other))
        .sort((a, b) => this.advancedRaid() ? this.advancedHealOrder(a,b) : a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (ally) {
        const healed = this.restoreHealth(ally, unit.layPool);
        unit.layPool -= healed;
        unit.bonusUntil = this.clock + DATA.round;
        this.combatText(ally, `圣疗 +${healed}`, "#f5dda1");
        if (threats.length) this.speak(unit, "paladinRally", { priority: 3 });
        this.onEvent("sound", "heal");
        return;
      }
    }
    if (stats.inspire && unit.inspirationUses > 0 && threats.length) {
      const ally = this.units.find(other => other !== unit && other.faction === unit.faction && other.hp > 0 &&
        !(other.inspiredUntil > this.clock) && this.distance(unit, other) <= 12 && this.sight(unit, other));
      if (ally) {
        unit.inspirationUses--;
        unit.bonusUntil = this.clock + DATA.round;
        ally.inspiredUntil = this.clock + 600;
        this.combatText(ally, "受到激励", "#efb5e1");
        this.speak(unit, stats.lines?.rally ? "rally" : "bardRally", { priority: 3 });
      }
    }
  }

  tryHeal(unit, stats) {
    const slot = this.lowestSpellSlot(unit, 1);
    if (!stats.heal || !slot || unit.bonusUntil > this.clock || unit.slotUntil > this.clock ||
        unit.blindUntil > this.clock || SPELL_RUNTIME.has(this, unit, "blind")) return;
    const totalSlots = (unit.spellSlots ?? []).reduce((total,count) => total + count, 0);
    const ally = this.units.filter(candidate => candidate.faction === "raiders" && !DATA.raiders[candidate.type]?.undead &&
      (this.downed(candidate) || (candidate.hp > 0 && candidate.maxHp - candidate.hp >= 5)) &&
      (!this.advancedRaid() || this.downed(candidate) || candidate.hp*2 <= candidate.maxHp ||
        (totalSlots > 2 && candidate.hp*3 <= candidate.maxHp*2)) &&
      this.distance(unit, candidate) <= 60 / DATA.feetPerTile &&
      this.sight(unit, candidate))
      .sort((a, b) => this.advancedRaid() ? this.advancedHealOrder(a,b) : a.hp / a.maxHp - b.hp / b.maxHp)[0];
    if (!ally) return;
    const result = this.castSpell("healing-word", { caster: unit, target: ally, slot });
    if (!result.ok) return;
    this.syncHealSlots(unit);
    if (unit.type === "cleric" || unit.type === "noviceCleric") {
      const limited = (unit.spellSlots ?? []).reduce((total, count) => total + count, 0) <= 2;
      this.speak(unit, "healing", { priority: 3, allowed: limited ? undefined : [0, 1, 2] });
    }
  }

  spellTargets(center, halfSize) {
    return this.units.filter(unit => (unit.hp > 0 || this.downed(unit)) && this.canFight(unit) &&
      Math.abs(unit.x - center.x) <= halfSize && Math.abs(unit.y - center.y) <= halfSize &&
      this.projectilePath(center, unit));
  }

  tryHexSpell(caster, target, dc) {
    if (caster.blindUntil > this.clock || SPELL_RUNTIME.has(this, caster, "blind")) return false;
    const used = caster.hexUsed ??= [];
    const { fire, grease } = SPELLS.hex;
    const enemiesOnly = spell => {
      const targets = this.spellTargets(target, spell.halfSize);
      return targets.length && targets.every(unit => unit.faction !== caster.faction) ? targets : [];
    };
    const fireTargets = used.includes("fire") ? [] : enemiesOnly(fire);
    const greaseTargets = used.includes("grease") ? [] : enemiesOnly(grease);
    let kind;
    if (fireTargets.length > 1 || (fireTargets.length && used.includes("blindness"))) kind = "fire";
    else if (!used.includes("blindness")) kind = "blindness";
    else if (greaseTargets.length) kind = "grease";
    else return false;
    const res = this.castSpell(SPELLS.hex[kind].id, {
      caster,
      target: kind === "blindness" ? target : undefined,
      point: target,
      targets: kind === "fire" ? fireTargets : undefined,
      saveDC: dc,
      innate: true,
      replaceAttack: true
    });
    if (!res.ok) return false;
    used.push(kind);
    delete caster.hidden;
    return true;
  }

  greaseAt(unit) {
    return this.raid?.hexGrease?.find(area => this.clock < area.until &&
      Math.abs(unit.x - area.x) <= 1 && Math.abs(unit.y - area.y) <= 1 &&
      this.projectilePath(area, unit));
  }

  checkGrease(unit, area) {
    if (!area) {
      delete unit.greaseContact;
      return;
    }
    if (unit.greaseContact?.id === area.id && this.clock < unit.greaseContact.until) return;
    unit.greaseContact = { id: area.id, until: this.clock + DATA.round };
    if (!this.savingThrow(unit, "dex", area.dc)) {
      const speed = this.unitStats(unit.faction, unit.type, unit.level).speed;
      unit.proneUntil = this.clock + DATA.round * 0.5 * Math.min(1, 30 / speed);
      this.combatText(unit, "倒地");
    }
  }

  tryMinorIllusion(caster, leader, dc) {
    const search = this.raid.search;
    if (!leader || this.raid.retreat || this.raid.engaged || search.illusion ||
        caster.blindUntil > this.clock || this.clock < (caster.illusionAt ?? 0) ||
        leader.seenIllusions?.includes(caster.id) || this.distance(caster, leader) > 8) return;
    caster.illusionAt = this.clock + 0.6;
    const { tiles } = search;
    const from = this.cellAt(leader.x, leader.y);
    const home = this.cellAt(caster.x, caster.y);
    const spot = this.adjacent(home).filter(cell => {
      const point = this.point(cell);
      return tiles[cell] === 1 && this.canFight(point) && this.distance(point, leader) <= 6 &&
        this.distance(point, leader) >= 1.25 && !this.sight(leader, point) &&
        this.route(from, cell, null, tiles) !== null;
    }).sort((a, b) => this.distance(this.point(a), leader) - this.distance(this.point(b), leader))[0];
    if (spot == null) return;
    this.castSpell("minor-illusion",{caster,point:this.point(spot),saveDC:dc,innate:true});
  }

  applyMinorIllusion(caster,spot,dc) {
    const search = this.raid.search;
    caster.illusionAt = this.clock + DATA.round;
    search.illusion = { cell: spot, source: caster.id, until: this.clock + 60, dc, studyAt: 0 };
    search.planAt = 0;
    this.combatText(caster, SPELLS.hex.illusion.name, SPELLS.hex.illusion.color);
    this.onEvent("sound", "magic");
  }

  tryNimbleEscape(unit, stats, threats, dt) {
    if (unit.hp > 2 || !stats.bonus || !stats.stealth || unit.blindUntil > this.clock) return false;
    if (!threats.length) {
      const enemy = this.units.find(other => other.id === unit.lastSeen?.id && this.canThreaten(unit, other));
      if (enemy && !this.sight(enemy, unit) && this.clock >= (unit.nimbleReady || 0)) {
        unit.nimbleReady = this.clock + DATA.round;
        const check = this.roll(20) + stats.stealth;
        if (check >= 15) {
          unit.hidden = check;
          this.combatText(unit, "躲藏");
        }
      }
      return false;
    }
    if (unit.nimbleMove && this.clock < unit.nimbleMove.until &&
        this.walk(unit, unit.nimbleMove.cell, dt)) return true;
    const near = threats.find(entry => entry.distance <= 1.25);
    if (!near || this.clock < (unit.nimbleReady || 0)) return false;
    const destination = this.combatPosition(unit, stats, near.enemy, threats, "back");
    if (!Number.isInteger(destination)) return false;
    const disengaged = unit.disengagedUntil;
    unit.disengagedUntil = this.clock + DATA.round;
    if (!this.walk(unit, destination, dt)) {
      unit.disengagedUntil = disengaged;
      return false;
    }
    unit.nimbleReady = this.clock + DATA.round;
    unit.nimbleMove = { cell: destination, until: this.clock + 0.8 };
    this.combatText(unit, "撤离");
    return true;
  }

  act(unit, dt, leader) {
    if (this.downed(unit)) this.rollDeathSave(unit);
    if (unit.hp <= 0 || unit.confusedUntil > this.clock || SPELL_RUNTIME.has(this,unit,"banished") ||
        SPELL_RUNTIME.has(this,unit,"paralyzed") || SPELL_RUNTIME.has(this,unit,"stunned") ||
        SPELL_RUNTIME.has(this,unit,"lethargic") || SPELL_RUNTIME.has(this,unit,"sleeping") ||
        SPELL_RUNTIME.has(this,unit,"incapacitated")) return;
    if (unit.awaitingParty) return;
    if (unit.deflectAt > 0 && unit.deflectAt <= this.clock) {
      unit.deflectAt = this.roll(6) >= 5 ? 0 : this.clock + DATA.round;
    }
    if (unit.paralyzedUntil > this.clock) {
      if (!this.units.some(source => source.id === unit.paralyzeSource && source.hp > 0 &&
          source.concentration === unit.paralyzeId)) delete unit.paralyzedUntil;
      else if (this.clock >= unit.paralyzeSaveAt) {
        unit.paralyzeSaveAt = this.clock + DATA.round;
        if (this.savingThrow(unit, "wis", unit.paralyzeDC)) delete unit.paralyzedUntil;
      }
      if (unit.paralyzedUntil > this.clock) return;
    }
    if (unit.climbOutUntil > this.clock) return;
    const vines = SPELL_RUNTIME.restraint(this,unit);
    if (vines && !(unit.ready > this.clock)) {
      const stats = this.unitStats(unit.faction,unit.type,unit.level);
      if (this.roll(20) + stats.str >= vines.dc) {
        SPELL_RUNTIME.consume(unit,vines);
        this.combatText(unit,"脱困");
      }
      unit.ready = this.clock+DATA.round;
      return;
    }
    if (unit.restrainedUntil > this.clock && unit.escapeAt <= this.clock) {
      const holder = unit.restrainedBy && this.units.find(other => other.id === unit.restrainedBy);
      if (holder?.hp <= 0 || this.roll(20) + (this.unitStats(unit.faction,unit.type,unit.level).str || 0) >= unit.escapeDC) {
        delete unit.restrainedUntil;
        this.combatText(unit, "脱困");
      }
      unit.escapeAt = unit.ready = this.clock + DATA.round;
      return;
    }
    if (unit.blindUntil > this.clock && unit.blindSaveAt <= this.clock) {
      if (this.savingThrow(unit, "con", unit.blindDC)) delete unit.blindUntil;
      else unit.blindSaveAt = this.clock + DATA.round;
    }
    let stats = BOSS_COMBAT.form(this,unit,this.unitStats(unit.faction, unit.type, unit.level));
    const raider = unit.faction === "raiders";
    const advanced = raider && this.advancedRaid();
    const reinforcement=raider && !this.raid.retreat && !unit.fleeing ? this.raiderReinforcement(unit) : null;
    if (raider && this.tryRevive(unit,stats,reinforcement ? 0 : dt)) return;
    if (!raider && unit.orders?.wait && !unit.released) return;
    if (!raider && this.entryProtected(this.cellAt(unit.x, unit.y))) return;
    if (unit.swing && this.clock >= unit.swing.impactAt) this.resolveSwing(unit, stats);
    if (unit.hp <= 0) return;
    if (!raider && unit.swing) {
      const target=this.units.find(target=>target.id===unit.swing.target);
      if (target && this.downed(target)) return;
    }
    let order = !raider && unit.battleOrder;
    const focus = order?.kind === "focus" && this.units.find(other=>other.id === order.target && other.hp > 0);
    if (order?.kind === "focus" && !focus) {
      delete unit.battleOrder;
      order = null;
    }
    const focusFamiliar = order?.kind === "focusFamiliar" ? this.familiarTarget(order.target) : null;
    if (order?.kind === "focusFamiliar" && (!focusFamiliar || !this.canFight(focusFamiliar))) {
      delete unit.battleOrder;
      order = null;
    }
    const orderedPosition = order?.kind === "move" ? order.target : null;
    const orderedHold = order?.kind === "hold" || orderedPosition != null;
    const retreating = raider && (this.raid.retreat || unit.fleeing);
    if (raider && !reinforcement && !this.raid.withdrawn && !this.raid.fearRetreat &&
        !unit.fleeing && this.firstAidAction(unit,dt)) return;
    if (retreating && this.raid.boss != null && !this.raid.withdrawn && !unit.vaultProof &&
        this.distance(unit,this.point(DATA.entrance)) < 1.5) {
      const carrier = this.livingRaiders().find(ally=>ally.vaultProof);
      const here = this.cellAt(unit.x,unit.y);
      const sidestep = this.adjacent(here).find(cell=>WORLD.walkable(this.tiles[cell]) &&
        this.distance(this.point(cell),this.point(DATA.entrance)) >= 1.5 &&
        (!carrier || this.distance(this.point(cell),carrier) > .75));
      if (sidestep != null && this.walk(unit,sidestep,dt)) return;
    }
    if (retreating && this.distance(unit, this.point(DATA.entrance)) < 0.45) {
      this.escape(unit);
      return;
    }
    if (unit.fleeing && !this.raid.retreat) {
      unit.target = null;
      this.walk(unit, DATA.entrance, dt);
      return;
    }
    if (raider) {
      if (!stats.mainline) this.tryHeal(unit, stats);
      if (unit.potions > 0 && unit.hp*2 <= unit.maxHp && !(unit.bonusUntil > this.clock)) {
        const healed = this.restoreHealth(unit,this.dice(stats.mainline && unit.level >= 5 ? [4,4,4] : [2,4,2]));
        if (healed) {
          unit.potions--;
          unit.bonusUntil = this.clock+DATA.round;
          this.combatText(unit,"治疗药水 +"+healed,"#9ce8a5");
        }
      }
      this.noticeTraps(unit, stats);
    }
    let threats = this.visibleEnemies(unit, stats);
    const heldLeverEntry = !raider && this.raid.mechanisms ?
      Object.entries(this.raid.mechanisms.signals).find(([,signal]) => signal.holder === unit.id) : null;
    if (heldLeverEntry &&
        (!order || order.kind === "hold" || (order.kind === "lever" && order.target === Number(heldLeverEntry[0]))) &&
        !threats.some(entry=>entry.distance<=1.5)) return;
    const closeThreat=raider && !retreating && (threats.find(entry=>entry.distance<=1.65) ||
      (this.raid.engaged ? threats[0] : threats.find(entry=>entry.distance<=3.5)));
    if (closeThreat) this.reportRaiderFight(unit,closeThreat.enemy);
    if (raider && MECHANISMS.mainPartyAction(this,unit,leader,threats,dt,reinforcement?.front)) return;
    const fireBreath = !raider && stats.powers?.find(isDragonBreath);
    const fear = SPELL_RUNTIME.has(this,unit,"heroism") ? null : SPELL_RUNTIME.effect(this,unit,"frightened");
    const source = fear && this.units.find(other=>other.id===fear.source);
    if (!order && source && this.sight(unit,source) && this.distance(unit,source) !== Infinity) {
      const back = this.combatPosition(unit,stats,source,threats,"back");
      if (Number.isInteger(back) && this.walk(unit,back,dt)) return;
    }
    if (!raider && this.finishTargets.has(unit) && !this.downed(this.finishTargets.get(unit))) {
      this.finishTargets.delete(unit);
      const motion = this.stateFor(unit);
      delete motion.tactic;
      delete motion.unreachableGoal;
    }
    if (!raider && !order && unit.orders) {
      const orders = unit.orders;
      if (orders.ambush != null && !unit.ambushTriggered) {
        const assigned = this.finishTargets.get(unit);
        unit.ambushTriggered = threats.some(({enemy}) => this.ambushZone(unit,enemy)) ||
          Boolean(assigned && this.downed(assigned) && this.ambushZone(unit,assigned));
        if (!unit.ambushTriggered) return;
      }
      if (orders.rally != null && unit.guardAlarm?.until > this.clock && unit.ralliedAt !== unit.guardAlarm.sentAt) {
        if (this.distance(unit,this.point(orders.rally)) > .32 && !threats.some(entry => entry.distance <= 1.06)) {
          this.walk(unit,orders.rally,dt);
          return;
        }
        unit.ralliedAt = unit.guardAlarm.sentAt;
      }
      const canAttackFromHere = ({enemy,distance}) => distance <= stats.range / DATA.feetPerTile ||
        (unit.ammo !== 0 && stats.altAttack && distance <= (stats.altAttack.longRange || stats.altAttack.range) / DATA.feetPerTile &&
          this.projectilePath(unit,enemy));
      const stationDist = orders.station != null ? this.distance(unit,this.point(orders.station)) : 0;
      const stationLeash = orders.station != null && threats[0] &&
        this.distance(this.point(orders.station),threats[0].enemy) <= 2.2;
      if (orders.station != null && !fireBreath && !this.finishTargets.has(unit) && !threats.some(canAttackFromHere) &&
          (!stationLeash || stationDist > 1.5) && stationDist > .2) {
        this.walk(unit,orders.station,dt);
        return;
      }
    }
    let usedRaiderAction = false;
    if (raider) this.trySupport(unit, stats, threats);
    if (advanced && !retreating) {
      if (this.advancedSupportMove(unit,stats,threats,dt) ||
          !reinforcement && !threats.length && (this.advancedTrapDisarmStep(unit,stats,threats,dt) ||
          this.advancedDeviceCover(unit,stats,threats,dt))) return;
    }
    if (raider && !retreating) {
      if (stats.rage && threats.some(threat => threat.distance <= 2.1)) this.startRage(unit);
      if (threats.length) this.contactSpeech(unit, threats);
      usedRaiderAction = !threats.some(entry => entry.distance <= 1.1) && this.tryAttackTurret(unit,stats);
      if (!usedRaiderAction) {
        usedRaiderAction = stats.mainline && BOSS_COMBAT.act(this,unit,stats,threats) ||
          (advanced ? this.advancedSpells(unit,stats,threats) : !stats.mainline && this.tryRaiderSpell(unit,stats,threats)) ||
          this.tryRelayShot(unit,stats,threats);
      }
      if (usedRaiderAction && threats.length) this.reportRaiderFight(unit,this.chooseTarget(unit,threats,true)?.enemy);
    }
    if (!order && stats.stealth && this.tryNimbleEscape(unit, stats, threats, dt)) return;
    const finishTarget = raider || order ? null : this.finishTargets.get(unit);
    const atFinishingReach = finishTarget && this.combatDistance(unit,finishTarget) <= 1.06 && this.sight(unit, finishTarget);
    const finishing = Boolean(finishTarget && this.downed(finishTarget) &&
      (!threats.length || (atFinishingReach && !threats.some(threat => threat.distance <= 1.06))));
    if (finishing && !(unit.blindUntil > this.clock) && this.sight(unit, finishTarget)) {
      const distance = this.combatDistance(unit,finishTarget);
      if (distance <= stats.sight) threats = [{ enemy: finishTarget, distance }];
    }
    if (finishing) stats = {...stats,range:5,longRange:undefined,ranged:false};
    const rangedAttack = (unit.ammo === 0 ? null : stats.altAttack) ?? (stats.throwRange && (unit.daggers ??= stats.daggers) > 1 ?
      { range: stats.throwRange, longRange: stats.throwLong } : null);
    const pincerHeld = this.units.some(ally => ally.id === unit.pincerTarget && ally.restrainedUntil > this.clock);
    const switchDamage = advanced && rangedAttack?.damageType && threats.some(({enemy,distance})=>
      distance <= stats.range / DATA.feetPerTile + .06 && this.advancedState().resistance[enemy.id]?.[stats.damageType] >
      (this.advancedState().resistance[enemy.id]?.[rangedAttack.damageType] ?? 0));
    if (!finishing && rangedAttack && (switchDamage || pincerHeld || !threats.some(entry => entry.distance <= stats.range / DATA.feetPerTile + .06)) &&
        threats.some(entry => entry.distance <= (rangedAttack.longRange || rangedAttack.range) / DATA.feetPerTile &&
          this.projectilePath(unit, entry.enemy))) {
      stats = { ...stats, ...rangedAttack };
    }
    if (stats.altAttack) unit.altWeapon = stats.weapon === stats.altAttack.weapon;
    if (stats.spellDC && !threats.length && !finishing) this.tryMinorIllusion(unit, leader, stats.spellDC);
    const ranged = stats.ranged ?? stats.range > 5;
    const span = this.unitSpan(stats);
    const breathThreats = fireBreath && !finishing && span > 1 ?
      this.visibleEnemies(unit,stats,this.occupiedPoints(unit,span)) : threats;
    const usedAbility = usedRaiderAction ||
      (!raider && !finishing && this.tryMonsterAbility(unit,stats,fireBreath ? breathThreats : threats));
    const range = (stats.longRange || stats.range) / DATA.feetPerTile;
    const reach = range + (finishing && !ranged ? 1e-8 : 0.06);
    const reachable = threats.filter(entry => entry.distance <= reach &&
      (ranged ? this.projectilePath(unit, entry.enemy) : !this.closedGratingBetween(unit,entry.enemy)));
    const inReach = this.chooseTarget(unit, reachable, ranged);
    const personal = inReach || this.chooseTarget(unit, threats, false);
    const seen = personal || this.chooseTarget(unit,breathThreats,false);
    const remembered = finishing && !seen ? finishTarget :
      !seen && reinforcement ? reinforcement : this.combatContact(unit,stats,seen);
    const contact = retreating ? null : focus || remembered;
    unit.target = personal?.enemy.id ?? contact?.id ?? null;
    if (fireBreath && !orderedHold && !finishing && !inReach && !unit.combo && !usedAbility) {
      if (this.moveForFireBreath(unit,stats,fireBreath,breathThreats,contact,dt)) return;
      if (!finishTarget && unit.orders?.station == null && !threats.some(entry=>entry.distance<=3.5) &&
          this.takeCover(unit,stats,breathThreats,dt)) return;
    }
    if ((contact || personal) && unit.ready === null) {
      unit.ready = this.clock + Math.max(0.05, (23 - unit.initiative) * 0.065);
    }

    const immediate = ranged && !retreating && !finishing && threats.find(entry =>
      entry.distance < (DATA.groups[entry.enemy.faction][entry.enemy.type].range <= 5 ? 1.65 : 1.07));
    if (!usedAbility && this.attackReady(unit)) {
      if (!inReach) delete unit.combo;
      else {
        this.raid.engaged = true;
        if (raider && !retreating) this.reportRaiderFight(unit,inReach.enemy);
        else if (!raider && !finishing) this.reportRaiderFight(inReach.enemy,unit);
        this.attackTurn(unit,inReach.enemy,stats,threats,finishing);
      }
    }
    if (unit.hp <= 0) return;
    if (orderedHold) {
      if (orderedPosition != null && this.distance(unit,this.point(orderedPosition)) > .08) {
        this.walk(unit,orderedPosition,dt);
      } else unit.step = null;
      return;
    }
    if (!raider && order && (order.kind === "lever" || order.kind === "clearWeight")) {
      const signal = this.raid.mechanisms?.signals[order.target];
      const setup = MECHANISMS.trigger(this, order.target);
      const valid = signal && !signal.disabled && MECHANISMS.canOperate(this, unit) &&
        (order.kind === "lever" ? setup && ["lever", "holdLever"].includes(setup.type) :
          setup?.type === "plate" && signal.weight);
      if (!valid) {
        delete unit.battleOrder;
        order = null;
      } else {
        const point = this.point(order.target);
        if (order.kind === "lever" && signal.holder === unit.id) {
          unit.step = null;
          unit.facing = Math.atan2(point.y - unit.y, point.x - unit.x);
          return;
        }
        if (this.distance(unit, point) <= 1.09 && this.sight(unit, point, true)) {
          const acted = order.kind === "lever" ? MECHANISMS.operate(this, unit, order.target) :
            MECHANISMS.clearWeight(this, unit, order.target);
          if (acted && (order.kind === "clearWeight" || setup.type === "lever")) delete unit.battleOrder;
          unit.step = null;
          unit.facing = Math.atan2(point.y - unit.y, point.x - unit.x);
          return;
        }
        const cells = this.guardInteractCells(unit, order.target);
        const approach = cells.sort((a, b) => this.distance(unit, this.point(a)) - this.distance(unit, this.point(b)))[0];
        if (approach != null) {
          this.walk(unit, approach, dt);
          return;
        }
        delete unit.battleOrder;
        order = null;
      }
    }
    if (!raider && focusFamiliar) {
      const alt = unit.ammo === 0 ? null : stats.altAttack;
      const petDist = this.combatDistance(unit, focusFamiliar);
      const petWeapon = !(stats.ranged ?? stats.range > 5) && petDist <= stats.range / DATA.feetPerTile + 0.06 &&
        !this.closedGratingBetween(unit, focusFamiliar) ? stats :
        ((stats.ranged ?? stats.range > 5) ? stats : alt ? { ...stats, ...alt } : null);
      const petRanged = Boolean(petWeapon && (petWeapon.ranged ?? petWeapon.range > 5));
      const petReach = petWeapon ? (petWeapon.longRange || petWeapon.range) / DATA.feetPerTile + (petRanged ? 0 : 0.06) : 0;
      const canHitPet = Boolean(petWeapon && petDist <= petReach &&
        (petRanged ? this.projectilePath(unit, focusFamiliar) : this.sight(unit, focusFamiliar) && !this.closedGratingBetween(unit, focusFamiliar)));
      if (canHitPet) {
        if (this.attackReady(unit)) this.attackTurn(unit, focusFamiliar, petWeapon, []);
        unit.step = null;
        unit.facing = Math.atan2(focusFamiliar.y - unit.y, focusFamiliar.x - unit.x);
        return;
      }
      const pos = this.combatPosition(unit, stats, focusFamiliar, [], "engage") ?? this.cellAt(focusFamiliar.x, focusFamiliar.y);
      this.walk(unit, pos, dt);
      return;
    }
    if (!raider && !order && !finishing && !threats.length) {
      const petEntries = this.livingRaiders().map(owner => {
        const target = this.familiarTarget(owner.id);
        if (!target || !this.canFight(target) || !this.sight(unit, target)) return null;
        const dist = this.combatDistance(unit, target);
        if (dist > stats.sight) return null;
        return { owner, target, dist, busy: Boolean(owner.familiar?.job) };
      }).filter(Boolean).sort((a, b) => Number(b.busy) - Number(a.busy) || a.dist - b.dist);
      const petPick = petEntries[0];
      if (petPick) {
        const alt = unit.ammo === 0 ? null : stats.altAttack;
        const petWeapon = !(stats.ranged ?? stats.range > 5) && petPick.dist <= stats.range / DATA.feetPerTile + 0.06 &&
          !this.closedGratingBetween(unit, petPick.target) ? stats :
          ((stats.ranged ?? stats.range > 5) ? stats : alt ? { ...stats, ...alt } : null);
        const petRanged = Boolean(petWeapon && (petWeapon.ranged ?? petWeapon.range > 5));
        const petReach = petWeapon ? (petWeapon.longRange || petWeapon.range) / DATA.feetPerTile + (petRanged ? 0 : 0.06) : 0;
        if (petWeapon && petPick.dist <= petReach &&
            (petRanged ? this.projectilePath(unit, petPick.target) : !this.closedGratingBetween(unit, petPick.target))) {
          if (this.attackReady(unit)) this.attackTurn(unit, petPick.target, petWeapon, []);
          unit.step = null;
          unit.facing = Math.atan2(petPick.target.y - unit.y, petPick.target.x - unit.x);
          return;
        }
        if (petPick.busy && !orderedHold && !unit.orders?.wait && (!unit.orders?.ambush || unit.ambushTriggered) &&
            (unit.orders?.station == null || this.distance(this.point(unit.orders.station), petPick.target) <= 2.2)) {
          const pos = this.combatPosition(unit, stats, petPick.target, [], "engage") ?? this.cellAt(petPick.target.x, petPick.target.y);
          if (this.walk(unit, pos, dt)) return;
        }
      }
    }
    if (retreating) {
      if (advanced && this.advancedWithdraw(unit,stats,threats,dt)) return;
      if (MECHANISMS.retreatAction(this,unit,dt)) return;
      if (!this.walk(unit, DATA.entrance, dt) && this.raid.exitGoal!=null) this.walk(unit,this.raid.exitGoal,dt);
      return;
    }
    if (raider && !contact && !usedRaiderAction && this.assistFacility(unit,stats,threats,dt)) return;
    if (raider && !contact && this.prioritizeLoot(unit,leader,threats,dt)) return;
    if (!raider && !order && !inReach && !fireBreath && !finishTarget && this.takeCover(unit,stats,threats,dt)) return;
    if (inReach && (!focus || inReach.enemy === focus)) {
      const breath = advanced && threats.find(({enemy})=> {
        const seen = this.advancedState().breath[enemy.id];
        return seen && this.inFireBreath(enemy,unit,seen.angle,seen.reach);
      });
      const backingUp = (immediate || breath) && this.combatPosition(unit,stats,(immediate || breath).enemy,threats,"back");
      if (Number.isInteger(backingUp) && this.walk(unit,backingUp,dt)) return;
      if (!ranged && !finishing && unit.swing && this.sight(unit,inReach.enemy) &&
          this.approachMelee(unit,inReach.enemy,reach,dt,true)) return;
      unit.step = null;
      unit.facing = Math.atan2(inReach.enemy.y - unit.y, inReach.enemy.x - unit.x);
      return;
    }

    const support = stats.heal && leader && leader !== unit && DATA.raiders[leader.type].range <= 5;
    const withinStation = unit.orders?.station != null && contact &&
      this.distance(this.point(unit.orders.station),contact) <= 2.2 &&
      this.distance(unit,this.point(unit.orders.station)) <= 1.5;
    const tiles = this.terrainFor(unit);
    const here = this.cellAt(unit.x, unit.y);
    const contactCell = contact ? this.cellAt(contact.x, contact.y) : null;
    const motion = this.stateFor(unit);
    if (personal && contactCell != null && (inReach ||
        (WORLD.walkable(tiles[contactCell]) && this.route(here, contactCell, null, tiles, unit) !== null))) {
      delete motion.unreachableGoal;
    }
    const goalBlocked = Boolean(contact && !focus &&
      motion.unreachableGoal?.until > this.clock && motion.unreachableGoal.cell === contactCell);
    if (contact && !goalBlocked && (finishing || focus || unit.orders?.station == null || withinStation)) {
      const target = focus || personal?.enemy;
      if (!ranged && target && this.approachMelee(unit,target,reach,dt)) return;
      const knownContact = contactCell;
      if (!raider && this.approachingDoor(unit,knownContact) && this.walk(unit,knownContact,dt)) return;
      const position = this.combatPosition(unit, stats, contact, threats, "engage");
      let engageGoal = position ?? knownContact;
      if (raider && !WORLD.walkable(this.raid.search.tiles[engageGoal])) {
        const tiles = this.raid.search.tiles;
        const here = this.cellAt(unit.x, unit.y);
        let frontier = null;
        let bestDist = Infinity;
        for (const { cell } of this.reachableCells(here, null, tiles, unit)) {
          if (cell !== here && this.adjacent(cell).some(adj => !this.raid.search.checked[adj])) {
            const dist = this.distance(this.point(cell), contact);
            if (dist < bestDist) {
              bestDist = dist;
              frontier = cell;
            }
          }
        }
        engageGoal = frontier ?? (reinforcement && WORLD.walkable(tiles[reinforcement.front]) ? reinforcement.front : null) ??
          this.raid.search.goal ?? knownContact;
      }
      const goalReachable = WORLD.walkable(tiles[engageGoal]) && this.route(here, engageGoal, null, tiles, unit) !== null;
      if (goalReachable && this.walk(unit, engageGoal, dt)) {
        if ((motion.movedAt ?? 0) >= this.clock - 0.1) delete motion.stalledGoalAt;
        return;
      }
      if (Number.isInteger(position) && this.distance(unit, this.point(position)) <= 0.08) return;
      if (reinforcement && !personal &&
          this.distance(unit,contact) > this.distance(this.point(reinforcement.front),contact) + 0.5 &&
          this.distance(unit,this.point(reinforcement.front)) > 1.2 && this.walk(unit,reinforcement.front,dt)) return;
      if (goalReachable) {
        motion.stalledGoalAt ??= this.clock;
        if (personal || this.clock - motion.stalledGoalAt < 2.0) return;
      }
      delete motion.stalledGoalAt;
      motion.unreachableGoal = { cell: knownContact, until: this.clock + 2.0 };
      unit.step = null;
    }

    if (!raider) {
      if (unit.orders?.station != null) {
        if (this.distance(unit,this.point(unit.orders.station)) > .2) this.walk(unit,unit.orders.station,dt);
        return;
      }
      if (unit.patrol?.length && this.followPatrol(unit, dt)) return;
      if (this.distance(unit, this.point(unit.home)) > 0.15) {
        if (!this.walk(unit, unit.home, dt) && this.distance(unit, this.point(unit.home)) <= 1.25 &&
            this.stateFor(unit).waitingForTraffic) {
          unit.step = null;
        }
      } else unit.step = null;
    } else if (leader && unit !== leader) {
      if (advanced && this.advancedFormationMove(unit,leader,dt)) return;
      const spacing = support || ranged ? 2.1 : 1.12;
      if (this.distance(unit, leader) > spacing || !this.sight(unit, leader)) {
        this.walk(unit, this.cellAt(leader.x, leader.y), dt);
      }
    } else if (unit === leader && this.raid.search.goal !== null) {
      this.walk(unit, this.raid.search.goal, dt);
    }
  }

  leaveRaid(unit, reason) {
    if (unit.fleeing) return;
    unit.fleeing = true;
    unit.step = null;
    this.raid.search.planAt = 0;
    this.speak(unit, reason);
    const detail = reason === "panic" ? "看到同伴倒下，独自撤离。" : "拿到一笔宝物，独自撤离。";
    this.writeLog(DATA.raiders[unit.type].name + detail, "loss");
  }

  checkPanic(survivors) {
    if (this.raid.retreat || !this.raid.killed) return;
    const active = survivors.filter(unit => !unit.fleeing);
    const rattled = active.filter(unit => {
      if (!DATA.raiders[unit.type].panicOnLoss) return false;
      if (!this.militarySupport(unit)) return true;
      const checks = this.raid.moraleChecks ??= {};
      const key = unit.id+":"+this.raid.killed;
      return !(checks[key] ??= SPELL_RUNTIME.rollD20(this,true,false) >= 10);
    });
    if (!rattled.length) return;
    if (rattled.length === active.length && !this.pending.length) {
      this.retreat("矿工看到同伴倒下，丢下活计撤走。", "retreat", rattled[0]);
    } else {
      for (const miner of rattled) this.leaveRaid(miner, "panic");
    }
  }

  retreat(reason, moment = "retreat", speaker = this.units.find(unit => unit.faction === "raiders" && unit.hp > 0)) {
    if (this.raid.retreat || this.raid.boss != null && !this.raid.withdrawn && !this.livingRaiders().some(unit=>unit.vaultProof)) return;
    this.raid.retreat = true;
    if (moment) this.speak(speaker, moment);
    for (const unit of this.units) {
      if (unit.faction === "raiders") unit.step = null;
    }
    this.writeLog(reason, "loss");
  }

  escape(unit) {
    if (this.raid.boss != null) {
      if (!this.raid.retreat || this.distance(unit,this.point(DATA.entrance)) >= .45) return;
      if (unit.vaultProof) this.raid.bossEscaped = true;
    }
    unit.hp = 0;
    delete unit.deathSaves;
    this.raid.escaped++;
    this.invalidateSpeech();
    const name = DATA.raiders[unit.type].name;
    const amount = this.carried(unit);
    this.specialOutcome(unit,true,amount);
    if (amount) {
      for (const item of unit.loot) this.vaultAt(item.source).value -= item.value;
      unit.loot = [];
      this.raid.stolen += amount;
      this.writeLog(`${name}带走了价值 ${amount} 的宝藏。`, "loss");
      this.onEvent("sound", "loot");
    } else this.writeLog(`${name}从入口撤离。`);
    if (this.hasNews("market") && this.roll(100) <= 45) {
      const coins = this.roll(4);
      this.gold += coins;
      this.raid.earned += coins;
      this.writeLog(`${name}仓促撤离时遗落了 ${coins} 金币。`, "gain");
    }
  }

  tryNeedle(unit, cell, failedDisarm = false) {
    const trap = this.trapStates.find(entry => entry.cell === cell && entry.type === "needle" && !entry.disabled);
    const advanced = this.advancedRaid();
    if (!trap || this.entryProtected(cell) || this.clock < trap.ready || !MECHANISMS.enabled(this,cell)) return;
    if (advanced && unit.knownTraps?.includes(cell) && this.advancedBreakTrap(unit,trap)) return;
    if (!advanced && (!(["rogue","burglar","victor"].includes(unit.type) ||
        DATA.raiders[unit.type]?.fastHands) || trap.disarmTried?.includes(unit.id))) return;
    const raider = this.unitStats(unit.faction,unit.type,unit.level);
    if (!advanced) {
      (trap.disarmTried ??= []).push(unit.id);
      if (this.roll(20) + raider.dex + raider.proficiency >= 15) return;
    } else {
      trap.exposed = true;
      this.advancedReveal(unit,trap,true);
    }
    const stats = this.trapStats("needle");
    trap.ready = this.clock + stats.cooldown;
    const saved = this.savingThrow(unit,"con",stats.dc);
    const damage = this.dice(stats.dice);
    BATTLE_ANALYSIS.active(this).triggered++;
    this.hurt(unit,saved ? Math.floor(damage/2) : damage,{save:saved,damageType:"毒素",trap:trap.type});
    if (!saved && unit.hp > 0 && !raider.poisonImmune) unit.poisonUntil = this.clock + 3600;
    this.raid.engaged = true;
    this.writeLog(failedDisarm ? "拆除失手，毒针机关触发。" : "撬锁失手，毒针机关触发。");
    this.onEvent("sound","trap");
  }

  tryAttackTurret(unit, stats) {
    if (unit.blindUntil > this.clock || SPELL_RUNTIME.has(this, unit, "blind") ||
        unit.swing || unit.combo?.waiting ||
        this.clock < (unit.combo ? unit.combo.nextAt : unit.ready ?? 0)) return false;
    const candidates = this.trapStates
      .map(trap => {
        const target = this.turretTarget(trap.cell);
        if (!target || !this.canFight(target) || this.distance(unit, target) > stats.sight || !this.sight(unit, target)) return null;
        const weapon = this.facilityWeapon(unit, stats, target, true);
        return weapon ? { target, weapon } : null;
      })
      .filter(Boolean)
      .sort((a, b) => this.distance(unit, a.target) - this.distance(unit, b.target));
    const entry = candidates[0];
    if (!entry) return false;
    unit.ready ??= this.clock;
    if (!this.attackTurn(unit, entry.target, entry.weapon)) return false;
    if (this.advancedRaid() && entry.weapon.range > 5) {
      this.tryAttachDeviceCover(unit, entry.target.cell);
    }
    return true;
  }

  fireTurret(trap, stats, raiders) {
    const from = this.point(trap.cell);
    const candidates = raiders.filter(unit => unit.hp > 0 && this.canFight(unit) &&
      this.distance(from,unit) <= stats.range / DATA.feetPerTile && this.projectilePath(from,unit))
      .sort((a,b)=>Number(this.downed(a))-Number(this.downed(b)) || this.distance(from,a)-this.distance(from,b));
    const target = candidates[0];
    if (!target || !this.canFight(from)) return;
    trap.ready = this.clock + stats.cooldown;
    BATTLE_ANALYSIS.active(this).triggered++;
    const color = stats.color;
    this.onEvent("sound","trap");
    this.raid.engaged = true;
    if (stats.radius) {
      this.showProjectile(from,target,"shell",{color:"#eabf89"});
      const damage = this.dice(stats.dice);
      for (const unit of raiders) {
        if (this.distance(target,unit) > stats.radius || !this.projectilePath(target,unit)) continue;
        const saved = this.savingThrow(unit,stats.save,stats.dc,target);
        this.hurt(unit,saved ? Math.floor(damage/2) : damage,{save:saved,physical:true,damageType:"钝击",trap:trap.type});
      }
      this.effects.push({kind:"ring",x:target.x,y:target.y,radius:stats.radius,color,until:this.clock+.5});
    } else {
      const turretOrigin = {id:"turret:"+trap.cell,x:from.x,y:from.y,faction:"monsters",isFacility:true};
      const roll = this.resolveAttackRoll(turretOrigin,target,{bonus:stats.toHit,ranged:true,origin:from,allowBuffs:false});
      this.showProjectile(from,target,trap.type === "ballista" ? "quarrel" : "orb",
        {hit:roll.hit,color:trap.type === "ballista" ? "#f2d59f" : "#d6c4ff"});
      this.hurt(target,roll.hit ? this.dice(stats.dice,roll.critical) : 0,{critical:roll.critical,shield:roll.shield,
        physical:trap.type === "ballista",damageType:trap.type === "ballista" ? "穿刺" : "力场",trap:trap.type});
    }
  }

  triggerTraps() {
    const raiders = this.units.filter(unit => unit.faction === "raiders" && (unit.hp > 0 || this.downed(unit)));
    for (const trap of this.trapStates) {
      if (trap.disabled || this.clock < trap.ready || trap.type === "needle" || !MECHANISMS.enabled(this,trap.cell)) continue;
      const stats = this.trapStats(trap.type);
      if (this.entryProtected(trap.cell)) continue;
      if (stats.turret) { this.fireTurret(trap,stats,raiders); continue; }
      const from = this.point(trap.cell);
      const stepping = raiders.filter(unit => unit.hp > 0 && this.canFight(unit) && this.distance(from, unit) <= 0.54)
        .filter(unit=> {
          const chance = ["arrows","rocks","net","pit"].includes(trap.type) ? DATA.raiders[unit.type].trapSkip : 0;
          if (!chance) return true;
          const checks = trap.skipped ??= {};
          if (!checks[unit.id] || checks[unit.id].until < this.clock) {
            checks[unit.id] = {until:this.clock+1.15,pass:this.roll(100)<=chance};
            if (checks[unit.id].pass) this.speak(unit,"avoid",{key:"skip."+trap.cell,priority:4});
          }
          return !checks[unit.id].pass;
        });
      const familiar=this.activeRaiders().map(unit=>unit.familiar).find(pet=>pet?.hp>0 &&
        pet.job?.kind==="trap" && pet.job.cell===trap.cell && this.distance(from,pet)<=.54);
      if (!stepping.length && !familiar) continue;
      const disarmer = stepping.find(unit => (DATA.raiders[unit.type].disarm ||
        (this.advancedRaid() && this.advancedSkill(this.advancedProfile(unit),"tools").rank > 0)) &&
        !trap.disarmTried?.includes(unit.id));
      if (disarmer) {
        (trap.disarmTried ??= []).push(disarmer.id);
        const profile = DATA.raiders[disarmer.type];
        const tools = this.unitStats(disarmer.faction,disarmer.type,disarmer.level);
        const roll = this.roll(profile.fastHands ? 20 : 100);
        const toolsRoll = profile.fastHands && disarmer.knownTraps?.includes(trap.cell) ? Math.max(roll,this.roll(20)) : roll;
        const disarmed = this.advancedRaid() ?
          this.advancedCheck(disarmer,"tools",disarmer.knownTraps?.includes(trap.cell)) >= (stats.dc ?? 12) :
          profile.fastHands ? toolsRoll+tools.dex+tools.proficiency >= (stats.dc ?? 12) :
          roll <= profile.disarm;
        if (disarmed) {
          trap.disabled = true;
          BATTLE_ANALYSIS.active(this).disarmed++;
          this.combatText(disarmer, "拆除机关", "#abe5aa");
          this.writeLog(`${DATA.raiders[disarmer.type].name}拆除了${DATA.traps[trap.type].name}，本轮失效。`);
          this.speak(disarmer, DATA.raiders[disarmer.type].lines?.disarm ? "disarm" : "rogueDisarm",
            {key:"disarm."+trap.cell,priority:4});
          continue;
        }
        this.speak(disarmer, "rogueFailed", { key: "failedDisarm." + trap.cell, priority: 3 });
      }
      if (trap.type === "pit") trap.disabled = true;
      else trap.ready = this.clock + stats.cooldown;
      BATTLE_ANALYSIS.active(this).triggered++;
      if (familiar) {
        familiar.hp=0;
        delete familiar.job;
        this.combatText(familiar,"魔宠触发机关","#cbb7e5");
      }
      if (this.advancedRaid()) {
        trap.exposed = true;
        this.advancedReveal(stepping[0],trap,true);
      }
      this.effects.push({ ...from, kind: "ring", radius: stats.radius, color: stats.color, until: this.clock + 0.54 });
      this.writeLog(`${stats.name}触发。`);
      this.onEvent("sound", "trap");
      const damage = this.dice(stats.dice) + (stats.extraDice ? this.dice(stats.extraDice) : 0);
      for (const unit of raiders) {
        if (["net","pit"].includes(trap.type) && unit !== stepping[0]) continue;
        const downed = this.downed(unit);
        if ((!downed && unit.hp <= 0) || !this.canFight(unit) ||
            this.distance(from, unit) > stats.radius || !this.sight(from, unit)) continue;
        if (this.advancedRaid() && unit.faction === "raiders") {
          trap.exposed = true;
          (unit.knownTraps ??= []);
          if (!unit.knownTraps.includes(trap.cell)) unit.knownTraps.push(trap.cell);
          this.advancedReveal(unit,trap,true);
        }
        const saved = stats.save ? this.savingThrow(unit, stats.save, stats.dc, from) : false;
        const reduction = (trap.type === "arrows" && this.hasNews("shields")) ||
          (trap.type === "rocks" && this.hasNews("helmets")) ? 2 : 0;
        const afterSave = saved ? Math.floor(damage / 2) : damage;
        const inflicted = Math.max(0, afterSave - reduction);
        if (trap.type === "arrows") {
          for (let index=0;index<3;index++) {
            const launch = this.distance(from,unit) > .18 ? from : {x:from.x+.39,y:from.y-.29};
            this.showProjectile(launch,unit,"arrow",{hit:inflicted>0,index,count:3,impact:index===2});
          }
        } else if (trap.type === "rocks") this.showSpellPulse(unit,{motif:"stone",color:"#dbc099"});
        if (inflicted > 0) {
          this.raid.engaged = true;
          if (trap.type === "flame" && this.hasNews("burns")) this.raid.scorched = true;
        }
        if (!downed && saved && unit.type === "monk" && inflicted === 0) {
          this.speak(unit, "monkDodge", { key: "monkDodge." + trap.cell, priority: 3 });
        }
        if (!downed && trap.type === "mist" && (unit.type === "ben" ||
            saved && unit.type === "druid" && inflicted <= (unit.tempHp ?? 0))) {
          this.speak(unit, "druidMist", { key: "druidMist." + trap.cell, priority: 3 });
        }
        if (!saved && unit.hp > 0) {
          if (trap.type === "net") {
            this.restrain(unit,stats.escapeDC);
            this.combatText(unit,"束缚",stats.color);
          }
          if (trap.type === "frostRune") unit.slowUntil = this.clock + DATA.round;
          if (trap.type === "pit") unit.climbOutUntil = this.clock + 3;
        }
        if (trap.type !== "net") this.hurt(unit, inflicted, {
          save: saved, trap:trap.type, damageType: {flame:"火焰",frostRune:"寒冷",mist:"毒素",stormRune:"闪电",
            arrows:"穿刺",rocks:"钝击",pit:"穿刺"}[trap.type],
          physical: trap.type === "arrows" || trap.type === "rocks" || trap.type === "pit",
          angle: Math.atan2(unit.y - from.y, unit.x - from.x)
        });
      }
      const witness = stepping.find(unit => unit.hp > 0 && DATA.raiders[unit.type].lines?.[trap.type]) ??
        stepping.find(unit => unit.hp > 0) ?? this.nearbyRaider(from);
      const allyShield = raiders.some(unit => unit.hp > 0 && DATA.raiders[unit.type].shield);
      if (witness && DATA.raiders[witness.type].lines?.pain) this.speak(witness,"trapPain",{priority:4});
      if (DIALOGUE.pools[trap.type] || DATA.raiders[witness?.type]?.lines?.[trap.type]) this.speak(witness, trap.type, { key: "trap." + trap.type, priority: 3,
        allowed: trap.type === "arrows" && !allyShield ? [0, 1, 2] : undefined });
    }
  }

  observe(raiders) {
    const search = this.raid.search;
    this.visibleCells.clear();
    MECHANISMS.observe(this,raiders);
    for (const [id, contact] of this.contacts) {
      if (contact.until < this.clock || !this.units.some(unit => unit.id === id && unit.hp > 0)) {
        this.contacts.delete(id);
      }
    }
    for (const unit of raiders) {
      const radius = DATA.raiders[unit.type].sight;
      const left = Math.max(0, Math.floor(unit.x - radius));
      const right = Math.min(DATA.width - 1, Math.floor(unit.x + radius));
      const top = Math.max(0, Math.floor(unit.y - radius));
      const bottom = Math.min(DATA.height - 1, Math.floor(unit.y + radius));
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
          const cell = this.cell(x, y);
          if (this.visibleCells.has(cell)) continue;
          const point = this.point(cell);
          const dx = point.x-unit.x, dy = point.y-unit.y;
          if (dx*dx+dy*dy > radius*radius || !this.sight(unit, point, true)) continue;
          this.visibleCells.add(cell);
          search.checked[cell] = true;
          search.tiles[cell] = MECHANISMS.isHidden(this,cell) ? 0 : this.tiles[cell];
          const landing = this.stairAt(cell);
          if (landing != null) {
            search.tiles[landing] = this.tiles[landing];
            search.checked[landing] = true;
          }
        }
      }
      for (const { enemy } of this.visibleEnemies(unit, DATA.raiders[unit.type])) {
        this.contacts.set(enemy.id, { id: enemy.id, x: enemy.x, y: enemy.y, until: this.clock + 4.2 });
      }
    }
    if (this.raid.retreat) return;
    for (const vault of this.vaults) {
      if (search.vaults.includes(vault.cell) || !this.visibleCells.has(vault.cell)) continue;
      search.vaults.push(vault.cell);
      search.planAt = 0;
      this.writeLog(`冒险者发现一座宝库${vault.value ? "。" : "，里面没有宝物。"}`);
      if (vault.value > 0 && vault.value <= this.raid.capacity / 2) {
        this.speak(this.nearbyRaider(this.point(vault.cell), 8), "bait", { key: "bait." + vault.cell, priority: 2 });
      }
      this.onEvent("sound", "discover");
    }
  }

  available(vault) {
    let reserved = 0;
    for (const unit of this.units) {
      for (const item of unit.loot) if (item.source === vault.cell) reserved += item.value;
    }
    for (const drop of this.raid.search.drops) {
      for (const item of drop.loot) if (item.source === vault.cell) reserved += item.value;
    }
    return vault.value - reserved;
  }

  plan(leader) {
    const search = this.raid.search;
    const here = this.cellAt(leader.x, leader.y);
    const stage = MECHANISMS.stagingGoal(this,leader);
    if (stage!=null) {
      search.goal=stage;
      search.progress=0;
      search.planAt=this.clock+.32;
      return;
    }
    const stranded=this.livingRaiders().find(unit=>unit.awaitingParty && this.distance(leader,unit)<=this.advancedProfile(leader).sight &&
      this.sight(leader,unit) && this.route(here,this.cellAt(unit.x,unit.y),null,search.tiles,leader));
    if (stranded) {
      search.goal=this.cellAt(stranded.x,stranded.y);
      search.planAt=this.clock+.32;
      return;
    }
    if (this.raid.boss != null) {
      const target = this.raid.proofDrop ?? this.raid.bossVault;
      if (search.tiles[target] && this.route(here,target,null,search.tiles)) {
        search.goal = target;
        search.planAt = this.clock + .32;
        return;
      }
    }
    const lure = search.illusion;
    if (lure) {
      if (this.raid.engaged || this.clock >= lure.until || !this.route(here, lure.cell, null, search.tiles)) {
        delete search.illusion;
      } else if (this.distance(leader, this.point(lure.cell)) < 0.55 && this.clock >= lure.studyAt) {
        const int = this.unitStats(leader.faction, leader.type, leader.level).int;
        if (this.roll(20) + int >= lure.dc) {
          (leader.seenIllusions ??= []).push(lure.source);
          delete search.illusion;
        } else lure.studyAt = this.clock + DATA.round;
      }
      if (search.illusion) {
        search.goal = lure.cell;
        search.planAt = this.clock + 0.32;
        return;
      }
    }
    const interesting = new Set(search.drops.map(drop => drop.cell));
    for (const cell of search.vaults) {
      const vault = this.vaultAt(cell);
      if (vault && this.available(vault) > 0) interesting.add(cell);
    }
    const goal = search.goal;
    if (interesting.has(goal) && this.route(here, goal, null, search.tiles,leader)) return;

    let frontier = null;
    let frontierScore = Infinity;
    let treasure = null;
    for (const { cell, cost } of this.reachableCells(here,null,search.tiles,leader)) {
      if (interesting.has(cell)) {
        treasure = cell;
        break;
      }
      if (this.raidRecovery?.raid===this.raid && this.raidRecovery.avoidGoal===cell ||
          cell===here && this.distance(leader,this.point(cell))<=.12) continue;
      const unknownSides = this.adjacent(cell).filter(next => !search.checked[next]).length;
      if (unknownSides) {
        const point = this.point(cell);
        const direction = Math.atan2(point.y - leader.y, point.x - leader.x);
        const score = cost / 4 - (unknownSides - 1) * 0.68 -
          Math.cos(direction - leader.facing) * 0.32 - (goal === cell ? 0.9 : 0);
        if (score < frontierScore) {
          frontier = cell;
          frontierScore = score;
        }
      }

    }
    const next = treasure ?? frontier;
    if (next !== goal) {
      search.goal = next;
      search.progress = 0;
    }
    search.planAt = this.clock + 0.32;
    if (next !== null || this.pending.length) return;
    const activeContact = [...this.contacts.values()].some(contact => contact.until > this.clock);
    const activeTurret = this.trapStates.some(trap => !trap.disabled && this.trapStats(trap.type).turret &&
      this.livingRaiders().some(ally => ally.deviceCover?.cell === trap.cell ||
        (this.sight(ally, this.point(trap.cell)) && this.distance(ally, this.point(trap.cell)) <= DATA.raiders[ally.type].sight)));
    if (!activeContact && !activeTurret && !MECHANISMS.waitForClue(this,leader)) this.retreat("视野已扫过所有可达区域，冒险队开始撤离。");
  }

  planEscapeRoute(leader) {
    const search=this.raid.search;
    const here=this.cellAt(leader.x,leader.y);
    if (this.route(here,DATA.entrance,null,search.tiles,leader)) {
      delete this.raid.exitGoal;
      return;
    }
    const next=[...this.reachableCells(here,null,search.tiles,leader)]
      .find(({cell})=>cell!==here && this.adjacent(cell).some(adj=>!search.checked[adj]));
    this.raid.exitGoal=next?.cell;
  }

  noticeEmptyRoom(leader) {
    if (!leader || this.raid.retreat || leader.blindUntil > this.clock || this.raid.spoken?.empty ||
        this.visibleEnemies(leader, DATA.raiders[leader.type]).length) return;
    const search = this.raid.search;
    const cell = this.cellAt(leader.x, leader.y);
    if (!this.canFight(leader) || this.distance(leader, this.point(cell)) > 0.48 || !search.checked[cell]) return;
    const room = this.roomAt(cell);
    const cells = room?.cells ?? [cell];
    const searched = room ? cells.every(place => search.checked[place]) :
      this.adjacent(cell).every(place => search.checked[place]) && this.neighbors(cell, search.tiles).length === 1;
    if (!searched || this.vaults.some(vault => cells.includes(vault.cell)) ||
        search.drops.some(drop => cells.includes(drop.cell)) ||
        this.units.some(unit => unit.hp > 0 && unit.faction === "monsters" && cells.includes(this.cellAt(unit.x, unit.y)))) return;
    this.speak(leader, "empty", { allowed: room?.enclosed ? undefined : [1, 2] });
  }

  loot(leader, raiders, dt) {
    const search = this.raid.search;
    const carried = raiders.reduce((value, unit) => value + this.carried(unit), this.raid.stolen);
    if (this.raid.retreat || this.raid.fightingDanger || search.goal === null) return;
    const goal = search.goal;
    const candidates = [leader, ...raiders.filter(unit => unit !== leader)]
      .filter(unit => unit && !unit.fleeing && this.distance(unit, this.point(goal)) <= 0.49);
    const time = unit => DATA.raiders[unit.type].lootSeconds ?? 1.4;
    const picker = candidates.reduce((fastest, unit) => !fastest || time(unit) < time(fastest) ? unit : fastest, null);
    const chest = search.vaults.includes(goal) ? this.vaultAt(goal) : null;
    const drop = search.drops.find(item => item.cell === goal);
    if (!picker || !drop && !(chest && this.available(chest) > 0)) {
      search.progress = 0;
      return;
    }
    if (search.picker !== picker.id) {
      search.picker = picker.id;
      search.progress = 0;
    }
    search.progress += dt;
    if (search.progress < time(picker)) return;
    const snatch = this.raid.tactics === "snatch";
    const personalSnatch = DATA.raiders[picker.type].snatch;
    let remaining = Math.max(0, Math.min(this.raid.capacity - carried, snatch || personalSnatch ? 8 : Infinity));
    let amount = 0;
    if (drop) {
      for (const item of drop.loot) {
        const value = Math.min(item.value, remaining);
        if (!value) break;
        picker.loot.push({ source: item.source, value });
        item.value -= value;
        remaining -= value;
        amount += value;
      }
      drop.loot = drop.loot.filter(item => item.value > 0);
      if (!drop.loot.length) search.drops = search.drops.filter(item => item !== drop);
    }
    if (chest && remaining > 0) {
      const value = Math.min(this.available(chest), remaining);
      if (value > 0) {
        picker.loot.push({ source: chest.cell, value });
        amount += value;
      }
    }
    search.progress = 0;
    search.goal = null;
    search.planAt = 0;
    if (amount > 0) {
      this.raid.touchedTreasure = true;
      if (DATA.raiders[picker.type].special) this.speak(picker,"loot",{priority:4,key:"specialLoot."+picker.id});
    }
    this.writeLog(`${DATA.raiders[picker.type].name}装入了价值 ${amount} 的宝藏。`, "loss");
    this.onEvent("sound", "loot");
    const full = carried + amount >= this.raid.capacity;
    if (full || (snatch && amount > 0)) {
      this.raid.packed = true;
      this.retreat(full ? "战利品已装满，冒险队提前撤离。" : "盗墓混混摸到第一笔宝物，开始撤离。",
        full ? "packed" : "snatch", picker);
    } else if (amount > 0) {
      if (personalSnatch) this.leaveRaid(picker, "snatch");
      else this.speak(picker, "loot");
    }
  }

  localAidSafe(target,helper) {
    const cell = this.cellAt(target.x,target.y);
    const room = this.roomAt(cell);
    return !this.raid.fearRetreat && !this.raid.fightingDanger &&
      this.clock-(target.lastHurtAt ?? -Infinity) >= 1.2 &&
      !this.units.some(unit=>unit.faction === "monsters" && unit.hp > 0 && (
        room && this.roomAt(this.cellAt(unit.x,unit.y)) === room ||
        this.distance(unit,target) <= 6 && this.sight(unit,target) ||
        helper && this.distance(unit,helper)<=4 && this.sight(unit,helper))) &&
      !this.shots.some(shot => shot.target===target.id || shot.target===helper?.id);
  }

  needsFirstAid(unit) {
    return unit && this.downed(unit) && unit.deathSaves.nextAt != null && !unit.firstAidFailed;
  }

  planFirstAid(raiders) {
    const current = this.raid.firstAid;
    const patient = current && this.units.find(unit=>unit.id===current.target);
    const helper = current && raiders.find(unit=>unit.id===current.helper);
    if (helper && this.needsFirstAid(patient) && this.localAidSafe(patient,helper)) {
      if (this.clock-current.started < 10) return;
      helper.firstAidRetryAt = this.clock + 10;
    }
    if (current) delete this.raid.firstAid;
    if (this.raid.fearRetreat || this.raid.fightingDanger || this.clock<(this.raid.nextAidAt ?? 0)) return;
    this.raid.nextAidAt = this.clock + .3;
    for (const target of this.units) {
      if (!this.needsFirstAid(target) || !this.localAidSafe(target,null)) continue;
      if (raiders.some(unit => {
        if (!this.advancedAvailable(unit) || !this.sight(unit,target)) return false;
        const distance = this.distance(unit,target);
        const bonus = !(unit.bonusUntil > this.clock);
        if (unit.layPool>0 && bonus && distance<=1.06) return true;
        if (distance > 60 / DATA.feetPerTile || SPELL_RUNTIME.silence(this,unit)) return false;
        const slotAvailable = bonus && !(unit.slotUntil > this.clock) && unit.spellSlots?.some(count=>count>0);
        if (unit.healSlots?.some(count=>count>0) && slotAvailable) return true;
        const stats = DATA.raiders[unit.type];
        return !this.raid.retreat && (stats?.life || stats?.land) && slotAvailable;
      })) continue;
      const spot = this.cellAt(target.x,target.y);
      const advanced = this.advancedRaid();
      const helper = raiders.filter(unit=>!unit.fleeing && !(unit.proneUntil>this.clock) &&
        !(unit.firstAidRetryAt > this.clock) &&
        this.distance(unit,target)<=8 && this.localAidSafe(target,unit) &&
        (advanced ? this.advancedAvailable(unit) && this.advancedSafeRoute(unit,spot) :
          this.route(this.cellAt(unit.x,unit.y),spot,null,this.raid.search.tiles,unit) !== null))
        .sort((a,b)=>(advanced ? this.advancedSkill(this.advancedProfile(b),"medicine").bonus -
          this.advancedSkill(this.advancedProfile(a),"medicine").bonus : 0) ||
          this.distance(a,target)-this.distance(b,target))[0];
      if (helper) {
        this.raid.firstAid = {helper:helper.id,target:target.id,started:this.clock};
        return;
      }
    }
  }

  firstAidAction(unit,dt) {
    const action = this.raid.firstAid;
    if (action?.helper !== unit.id) return false;
    const target = this.units.find(candidate=>candidate.id===action.target);
    if (!this.needsFirstAid(target)) return false;
    if (this.distance(unit,target)>1.06 || !this.sight(unit,target)) {
      this.walk(unit,this.cellAt(target.x,target.y),dt);
      return true;
    }
    if (action.resolveAt == null) {
      if ((unit.ready ?? 0)>this.clock) return true;
      action.resolveAt = this.clock+1.2;
      unit.ready = this.clock+DATA.round;
      const allowed = this.livingRaiders().length === 1 ? [1,2,3] : undefined;
      this.speak(unit,"aidStart",{key:"aidStart."+target.id+"."+this.clock,priority:6,allowed});
    } else if (this.clock>=action.resolveAt) {
      const stats = this.unitStats(unit.faction,unit.type,unit.level);
      const medicine = stats.wis + (["cleric","noviceCleric","druid"].includes(unit.type) ? stats.proficiency : 0);
      const roll = this.advancedRaid() ? this.advancedCheck(unit,"medicine") : this.roll(20)+medicine;
      if (roll>=10) this.pauseDeathSaves(target);
      else target.firstAidFailed = true;
      this.writeLog(`${stats.name}进行急救，医学 ${roll} / DC 10。`);
      this.speak(unit,roll>=10 ? "aidSuccess" : "aidFail",
        {key:"aidResult."+target.id+"."+this.clock,priority:7,allowed:roll>=10?[0,1,3]:undefined});
      this.raid.nextAidAt = this.clock + (roll>=10 ? .3 : 3);
      delete this.raid.firstAid;
    }
    return true;
  }

  step(dt) {
    if (!this.raid || this.campaign?.mainline.scenes.length) return;
    this.clock += dt;
    this.playDoorSpeech();
    this.tickRegeneration();
    SPELL_RUNTIME.tick(this);
    MECHANISMS.tick(this,dt);
    this.effects = this.effects.filter(effect => effect.until > this.clock);
    if (this.raid.finishedAt) {
      this.resolveShots();
      if (this.units.some(unit => this.downed(unit)) || this.livingRaiders().length) {
        delete this.raid.finishedAt;
        return;
      }
      if (this.clock >= this.raid.finishedAt) this.endRaid();
      return;
    }
    if (this.clock >= this.raid.spawnAt) this.spawnNext();
    this.mergeStrandedRaiders();
    const raiders = this.activeRaiders();
    const leader = (this.advancedRaid() ? this.advancedFormation(raiders) : null) ??
      raiders.find(unit => !unit.fleeing && !SPELL_RUNTIME.incapacitated(this,unit) &&
      !(unit.restrainedUntil > this.clock) && !SPELL_RUNTIME.restraint(this,unit) &&
      !MECHANISMS.isHolding(this,unit)) ??
      raiders.find(unit => !unit.fleeing && !SPELL_RUNTIME.incapacitated(this,unit) &&
      !(unit.restrainedUntil > this.clock) && !SPELL_RUNTIME.restraint(this,unit)) ??
      raiders.find(unit => !unit.fleeing);
    const rooms = this.raid.visitedRooms ??= [];
    for (const unit of raiders) {
      const room = this.roomAt(this.cellAt(unit.x,unit.y));
      // The starter entrance hall opens directly onto the entry corridor.
      if (room && (room.enclosed || room.id === 1) && !rooms.includes(room.id)) rooms.push(room.id);
    }
    if (this.raid.boss == null && this.clock >= (this.raid.checkDangerAt ?? 0)) {
      this.checkDanger(raiders);
      this.raid.checkDangerAt = this.clock + .18;
    }
    this.planFirstAid(raiders);
    if (leader && this.clock >= (this.raid.search.observeAt || 0)) {
      this.observe(raiders);
      this.noticeEmptyRoom(leader);
      if (!this.raid.retreat && this.clock >= this.raid.search.planAt) this.plan(leader);
      else if (this.raid.retreat && this.raid.mechanisms) this.planEscapeRoute(leader);
      this.raid.search.observeAt = this.clock + 0.18;
    }
    this.passGuardAlarms();
    this.planFinishingBlows();
    this.units.filter(unit=>unit.hp>0 || this.downed(unit))
      .sort((a,b)=>b.initiative-a.initiative).forEach(unit=>this.act(unit,dt,leader));
    BATTLE_ANALYSIS.sample(this);
    if (this.raid.bossEscaped) {
      this.endRaid();
      return;
    }
    this.resolveShots();
    this.triggerTraps();
    BATTLE_ANALYSIS.sample(this);
    if (this.raid.hexGrease?.length) {
      this.raid.hexGrease = this.raid.hexGrease.filter(area => area.until > this.clock);
      for (const unit of this.units) if (unit.hp > 0) this.checkGrease(unit, this.greaseAt(unit));
    }
    const survivors = this.activeRaiders();
    if (survivors.length) {
      if (this.recoverRaidSurvivors(survivors)) return;
      if (!this.raid.fightingDanger) {
        const supporter = survivors.find(unit=>DATA.raiders[unit.type].morale && !unit.fleeing);
        if (supporter && !this.raid.retreat && this.raid.killed>0 && survivors.some(unit=>
          DATA.raiders[unit.type].panicOnLoss || unit.fleeing && !this.carried(unit))) {
          for (const unit of survivors) if (DATA.raiders[unit.type].panicOnLoss || !this.carried(unit)) unit.fleeing=false;
          this.speak(supporter,"rally",{priority:5});
        } else this.checkPanic(survivors);
      }
      const active = survivors.filter(unit => !unit.fleeing);
      if (!active.length && !this.pending.length) this.retreat("冒险者已经各自开始撤离。", null);
      if (this.raid.boss == null) this.loot(this.advancedRaid() ? leader : active[0], survivors, dt);
      else this.occupyBossVault(survivors);
      const ale = this.hasNews("ale");
      const reluctance = ale ? 0.05 : this.hasNews("maps") ? 0.12 : 0.22;
      const retreatHealth = reluctance + (this.raid.scorched ? (ale ? 0.07 : 0.16) : 0);
      const morale = active.find(unit=>DATA.raiders[unit.type].morale);
      const stocked = active.some(unit=>this.carried(unit)>0);
      const shaken = morale && active.some(unit=>unit!==morale) &&
        active.filter(unit=>unit!==morale).every(unit=>unit.hp/unit.maxHp<=retreatHealth);
      if (shaken && this.raid.engaged && !this.raid.retreat && !this.raid.fearRetreat && !this.raid.rolandRallied) {
        this.raid.rolandRallied = true;
        for (const ally of survivors) ally.fleeing = false;
        this.speak(morale,"rally",{priority:6});
      }
      if (!this.raid.fightingDanger && !this.raid.retreat && this.raid.packed &&
          survivors.reduce((sum,unit)=>sum+this.carried(unit),this.raid.stolen) >= this.raid.capacity) {
        this.retreat("战利品已装满，冒险队继续撤离。","packed",active[0]);
      }
      if (this.raid.engaged && !this.raid.retreat && !this.raid.fightingDanger && !this.pending.length &&
          !this.raid.firstAid && active.length && active.every(unit => {
            const greedy = DATA.raiders[unit.type].grit || unit.type === "thug" && stocked;
            const threshold = morale || greedy ? Math.min(retreatHealth,.05) : retreatHealth;
            return unit.hp + (unit.tempHp ?? 0) <= unit.maxHp*threshold;
          })) this.retreat("剩余队员都已重伤，冒险队撤离。");
    } else if (!this.pending.length && !this.shots.length && !this.waitingOnDowned()) {
      const waiting = this.livingRaiders().filter(unit=>unit.awaitingParty);
      if (waiting.length && !this.futureWaves().length) {
        this.settleStranded(waiting);
        return;
      }
      if (this.futureWaves().length) {
        this.endRaid();
        return;
      }
      this.raid.finishedAt = this.clock + 1.15;
    }
    if (this.deferredRetreat && this.raid.speechAt <= this.clock) {
      const { unit, moment, key } = this.deferredRetreat;
      this.deferredRetreat = null;
      if (unit.fleeing || this.raid.retreat) this.speak(unit, moment, { key });
    }
  }

  waitingOnDowned() {
    const downed = this.units.filter(unit=>this.downed(unit));
    if (!downed.length || downed.some(unit=>unit.deathSaves.nextAt!=null)) {
      delete this.raid.stableOnlyAt;
      return downed.length > 0;
    }
    this.raid.stableOnlyAt ??= this.clock;
    // A stalled finishing blow must not keep the wave open indefinitely.
    if (this.clock - this.raid.stableOnlyAt >= DATA.round * 3) {
      for (const unit of downed) this.restoreHealth(unit,1,"stable");
    }
    return true;
  }

  admitWaitingRaider(unit) {
    if (!unit.awaitingParty) return;
    delete unit.awaitingParty;
    this.raid.arrivals ??= this.raid.size;
    this.raid.party.push(unit.type);
    this.raid.size++;
  }

  mergeStrandedRaiders() {
    const waiting=this.livingRaiders().filter(unit=>unit.awaitingParty);
    if (!waiting.length || this.clock<(this.raid.mergeAt ?? 0)) return;
    this.raid.mergeAt=this.clock+.25;
    const arrivals=this.activeRaiders();
    const merged=[];
    let responder;
    for (const unit of waiting) {
      const ally=arrivals.find(candidate=>this.distance(candidate,unit)<=3 && this.sight(candidate,unit) &&
        this.route(this.cellAt(candidate.x,candidate.y),this.cellAt(unit.x,unit.y),null,this.tiles,candidate,
          cell=>this.tiles[cell]===2 && !this.doorOpen(cell)));
      if (!ally) continue;
      responder ??= ally;
      merged.push(unit);
      this.admitWaitingRaider(unit);
      unit.fleeing=false;
      unit.step=null;
    }
    if (merged.length) {
      this.doorSay(merged[0],"rescued",merged[0].id,{count:merged.length,immediate:true});
      this.doorSay(responder,"rescuers",merged[0].id,{immediate:true});
      this.writeLog(`${merged.length} 名被困冒险者与新队伍汇合。`);
      this.raid.search.planAt=0;
    }
  }

  settleStranded(survivors) {
    survivors=survivors.filter(unit=>unit.hp>0);
    if (!survivors.length) return;
    const raid=this.raid;
    raid.withdrawn=true;
    if (this.futureWaves().length) {
      raid.trapped=(raid.trapped ?? 0)+survivors.filter(unit=>!unit.awaitingParty).length;
      this.doorSay(survivors[0],"waitWave",raid.wave,{count:survivors.length,immediate:true});
      for (const unit of survivors) {
        unit.awaitingParty=true;
        unit.step=null;
        unit.target=null;
        delete unit.combo;
        delete unit.swing;
      }
      this.writeLog(`${survivors.length} 名冒险者原地等待后续队伍。`);
      this.endRaid();
      return;
    }
    const duration=this.doorSay(survivors[0],"lastWave",raid.wave,
      {count:survivors.length,immediate:true,lastWords:true});
    let bounty=0;
    for (const unit of survivors) {
      unit.loot=[];
      bounty+=this.recordRaiderDeath(unit,true);
    }
    this.writeLog(`末波受困：${survivors.length} 名冒险者死亡，回收 ${bounty} 金币。`, "gain");
    raid.finishedAt=this.clock+Math.max(.8,duration);
  }

  recoverRaidSurvivors(survivors) {
    const raid = this.raid;
    if (this.pending.length || raid.withdrawn && !raid.mechanisms) return;
    const recovery = this.raidRecovery?.raid === raid ? this.raidRecovery :
      (this.raidRecovery = {raid,checkAt:this.clock,since:this.clock,places:new Set()});
    if (this.clock < recovery.checkAt) return;
    recovery.checkAt = this.clock+1;
    const signature = [raid.retreat,raid.killed,raid.escaped,raid.stolen,raid.holder,
      ...(raid.disabledRelays ?? []),
      ...this.trapStates.map(trap=>trap.cell+":"+(trap.hp ?? 0)+":"+Boolean(trap.disabled)),
      ...Object.values(raid.mechanisms?.doors ?? {}).map(door=>door.hp+":"+door.open),
      ...this.units.map(unit=>[unit.id,unit.hp,unit.tempHp,unit.arcaneWard,this.downed(unit),this.carried(unit)].join("/"))].join(":");
    let progressed = signature !== recovery.signature;
    if (recovery.retreat !== raid.retreat) recovery.places.clear();
    for (const unit of survivors) {
      const key = unit.id+":"+this.cellAt(unit.x,unit.y);
      if (!recovery.places.has(key)) progressed = true;
      recovery.places.add(key);
    }
    recovery.signature = signature;
    recovery.retreat = raid.retreat;
    if (progressed) {
      recovery.since = this.clock;
      delete recovery.replanned;
      delete recovery.avoidGoal;
    }
    const stalledFor = this.clock-recovery.since;
    if (raid.mechanisms && raid.retreat) {
      const status=survivors.map(unit=>MECHANISMS.escapeBreachStatus(this,unit,stalledFor));
      const failed=status.every(result=>result==="failed" ||
        (result==="unknown" || result==="clear") && stalledFor>=30);
      if (failed) {
        if (this.waitingOnDowned()) return true;
        this.settleStranded(this.futureWaves().length ? survivors : this.livingRaiders());
        return true;
      }
    }
    delete raid.stableOnlyAt;
    if (progressed) return;
    const fightingFacility = !raid.retreat && survivors.some(unit => unit.deviceCover?.until > this.clock ||
      this.trapStates.some(trap => !trap.disabled && this.trapStats(trap.type).turret &&
        this.sight(unit, this.point(trap.cell)) && this.distance(unit, this.point(trap.cell)) <= DATA.raiders[unit.type].sight));
    if (stalledFor >= 3 && !recovery.replanned && !fightingFacility) {
      recovery.replanned = true;
      raid.search.planAt = 0;
      if (!raid.retreat) {
        recovery.avoidGoal = raid.search.goal;
        raid.search.goal = null;
      }
      for (const unit of this.units) {
        unit.step = null;
        this.movement.delete(unit);
      }
    }
    const breaching = Object.keys(raid.mechanisms?.breachJobs ?? {}).length>0;
    const resolving = raid.firstAid || raid.holdSince!=null || this.units.some(unit=>this.downed(unit) && unit.deathSaves.nextAt!=null);
    if (stalledFor < (breaching || resolving || fightingFacility ? 36 : 14) || raid.retreat || raid.fearRetreat) return;
    raid.withdrawn = true;
    if (raid.mechanisms) this.doorSay(survivors[0],"findExit",raid.wave,{count:survivors.length});
    this.retreat("冒险队迟迟无法推进，决定撤回入口。","retreat",survivors[0]);
  }

  endRaid() {
    const previousWave = this.raid;
    const { number, name, size, killed, escaped, earned, stolen, level, wave=1, day=this.raidDay } = previousWave;
    if (previousWave.boss == null && !this.openingDay) {
      ENCOUNTERS.recordSpecialWait(level,previousWave.party,this.specialRoster,this.specialWait);
    }
    this.lastRaid = { number, name, size, killed, escaped, earned, stolen, level, wave, day,
      arrivals:previousWave.arrivals ?? size, revivedBounty:previousWave.revivedBounty ?? 0,
      trapped:previousWave.trapped ?? 0,strandedDeaths:previousWave.strandedDeaths ?? 0 };
    this.lastAnalysis = BATTLE_ANALYSIS.finish(this,previousWave,this.lastRaid);
    const mainline = this.campaign?.mainline;
    const retryOpening = this.openingDay && !CAMPAIGN.openingWon(previousWave);
    if (!retryOpening) {
      this.total.raids++;
      this.total.killed += killed;
      this.total.escaped += escaped;
      this.total.earned += earned;
      this.total.revivedBounty=(this.total.revivedBounty ?? 0)+(previousWave.revivedBounty ?? 0);
      this.total.stolen += stolen;
      this.total.strandedDeaths=(this.total.strandedDeaths ?? 0)+(previousWave.strandedDeaths ?? 0);
      if (mainline && previousWave.boss == null) MAINLINE.record(mainline,previousWave);
    }
    if (!retryOpening && this.futureWaves(previousWave).length) {
      this.writeLog(`第 ${wave} 波结束。击杀 ${killed} 人，撤离 ${escaped} 人。`, "gain");
      this.followupLevel = this.futureWaves(previousWave)[0];
      this.raid = null;
      this.startRaid(previousWave);
      return;
    }
    const stranded = previousWave.strandedDeaths ? `，受困死亡 ${previousWave.strandedDeaths} 人` : "";
    this.writeLog(`探险结束。击杀 ${killed} 人${stranded}，撤离 ${escaped} 人。守军与机关已恢复。`, "gain");
    this.raid = null;
    this.units = [];
    this.effects = [];
    this.shots = [];
    this.visibleCells.clear();
    this.contacts.clear();
    delete this.followupLevel;
    if (retryOpening) {
      const funds = previousWave.openingFunds;
      this.gold = funds?.gold ?? Math.max(0,this.gold-earned);
      if (funds?.vaults) this.vaults = funds.vaults;
      else if (stolen && this.vaults.length) this.vaults[0].value += stolen;
      Object.assign(this.campaign,{stage:"retry",line:0});
      this.writeLog("首战未获胜。金币与宝库已恢复，调整布防后重试第一天。", "loss");
      this.onEvent("end");
      return;
    }
    if (previousWave.bossEscaped) {
      mainline.defeated = true;
      MAINLINE.enqueue(mainline,MAINLINE.defeat.lines);
      this.onEvent("end");
      return;
    }
    if (this.campaign) this.advanceCampaign();
    else this.expeditionDay++;
    if (mainline && (previousWave.boss == null || !previousWave.withdrawn || !escaped)) this.advanceMainline(previousWave);
    this.checkRoomTutor();
    this.updateGazette();
    this.onEvent("end");
  }

  bossCue(type, event) {
    if (this.raid?.boss == null) return false;
    const key = type + "." + event;
    const cues = this.raid.cues ??= {};
    const line = MAINLINE.chapters[this.raid.boss].cues[key]?.[0];
    if (!line || cues[key] || !this.bossBubble(key,line[2])) return false;
    cues[key] = true;
    return true;
  }

  bossBubble(key, text) {
    const [type, event] = key.split(".");
    const unit = this.units.find(candidate => candidate.faction === "raiders" && candidate.type === type);
    if (!unit || (unit.hp <= 0 && event !== "down")) return false;
    const duration = Math.max(3, Math.min(7, text.length * 0.15));
    unit.speech = {text, until:this.clock + duration, lastWords:event === "down"};
    return true;
  }

  restoreBossBubbles() {
    const chapter = MAINLINE.chapters[this.raid.boss];
    const story = this.campaign?.mainline;
    if (!chapter || !story?.scenes.length) return;
    const cuesByText = new Map();
    for (const [key, lines] of Object.entries(chapter.cues)) {
      if (key !== "entry") for (const line of lines) cuesByText.set(line[2], key);
    }
    story.scenes = story.scenes.filter(scene => {
      const text = scene.lines[scene.line]?.[2];
      const key = cuesByText.get(text);
      if (!key) return true;
      this.bossBubble(key,text);
      return false;
    });
  }

  advanceMainline(raid) {
    const state = this.campaign.mainline;
    if (raid.boss != null) {
      const index = raid.boss;
      const chapter = MAINLINE.chapters[index];
      delete state.scheduled;
      state.next = index + 1;
      const id = MAINLINE.articleId(index,1);
      this.newsQueue.unshift({id,day:this.raidDay});
      MAINLINE.enqueue(state,chapter.after,id);
    }
    const index = state.next;
    const chapter = MAINLINE.chapters[index];
    if (!chapter || state.scheduled || state.wins[index] < 4) return;
    const id = MAINLINE.articleId(index,0);
    state.scheduled = {index};
    this.newsQueue.push({id,day:this.raidDay,printedDay:raid.boss == null ? raid.day : this.raidDay});
    MAINLINE.enqueue(state,chapter.before,id);
  }

  occupyBossVault(survivors) {
    const raid = this.raid;
    if (raid.withdrawn || survivors.some(unit => unit.vaultProof)) return;
    if (raid.retreat) {
      raid.retreat = false;
      raid.holdSince = null;
      raid.search.planAt = this.clock;
      for (const unit of survivors) unit.step = null;
    }
    const cell = raid.proofDrop ?? raid.bossVault;
    const point = this.point(cell);
    const room = this.closedRoomAt(cell);
    const picker = survivors.find(unit => this.distance(unit,point) <= .48);
    const contested = picker && this.units.some(unit => unit.faction === "monsters" && unit.hp > 0 &&
      (room ? this.roomAt(this.cellAt(unit.x,unit.y)) === room :
        this.distance(unit,point) <= 2 && this.sight(unit,point)) &&
      !SPELL_RUNTIME.has(this,unit,"banished") && !SPELL_RUNTIME.has(this,unit,"paralyzed") &&
      !SPELL_RUNTIME.has(this,unit,"stunned") && !SPELL_RUNTIME.has(this,unit,"sleeping"));
    if (!picker || contested || picker.lastHurtAt > (raid.holdSince ?? this.clock)) {
      raid.holdSince = null;
      return;
    }
    if (raid.holder !== picker.id || raid.holdSince == null) {
      raid.holder = picker.id;
      raid.holdSince = this.clock;
      return;
    }
    if (this.clock < raid.holdSince + (raid.proofDrop == null ? DATA.round : 1)) return;
    const vault = this.vaultAt(raid.bossVault);
    if (vault?.value) {
      raid.search.drops = raid.search.drops.flatMap(drop => {
        drop.loot = drop.loot.filter(item => item.source !== raid.bossVault);
        return drop.loot.length ? [drop] : [];
      });
      picker.loot.push({source:raid.bossVault,value:vault.value});
    }
    delete raid.proofDrop;
    picker.vaultProof = true;
    this.retreat("讨伐队夺取了主宝库，正在撤往入口。守住出口还有机会夺回战利品。",null);
  }

  snapshot() {
    const { gold, vaults, tiles, placements, rooms, nextRoomId, mechanisms, progress, units, trapStates, pending, history,
      raid, lastRaid, lastAnalysis, clock, nextId, total, log, shots, encounterSeed } = this;
    const snapshot = { gold, vaults, tiles, placements, rooms, nextRoomId, mechanisms, progress, units, trapStates, pending, history,
      raid, lastRaid, lastAnalysis, clock, nextId, total, log, shots, encounterSeed, contacts: [...this.contacts],
      specialRoster:this.specialRoster,specialWait:this.specialWait,newsQueue:this.newsQueue,expeditionDay:this.expeditionDay,
      followupLevel:this.followupLevel,victorMapsDay:this.victorMapsDay,difficulty:this.difficulty };
    if (this.campaign) snapshot.campaign = this.campaign;
    if (this.gazette) snapshot.gazette = this.gazette;
    return snapshot;
  }
}

SPELLS.register("knock", {
  canCast(d, card, request) {
    const cell = MECHANISMS.resolveDoorCell(d, request);
    return MECHANISMS.canKnock(d, request.caster, cell);
  },
  apply(d, card, request) {
    const cell = MECHANISMS.resolveDoorCell(d, request);
    return MECHANISMS.applyKnock(d, cell);
  }
});

SPELLS.register("revivify", {
  canCast(d, card, request) {
    const { caster, target } = request;
    return Boolean(target && d.units.includes(target) && target.faction === caster.faction &&
      target.hp === 0 && target.corpseAt != null &&
      (target.deathRaid == null || target.deathRaid === d.raid.number) &&
      d.clock - target.corpseAt <= 60 && d.combatDistance(caster, target) <= fiveFootReach &&
      d.sight(caster, target));
  },
  apply(d, card, request) {
    d.onCorpseRevived(request.target, card.id);
    return { ok: true, targets: [request.target.id] };
  }
});

SPELLS.register("raise-dead", {
  canCast(d, card, request) {
    const { caster, target } = request;
    return Boolean(target && d.units.includes(target) && target.faction === caster.faction &&
      target.hp === 0 && target.corpseAt != null &&
      d.clock - target.corpseAt <= 10 * 86400 && d.combatDistance(caster, target) <= fiveFootReach &&
      d.sight(caster, target));
  },
  apply(d, card, request) {
    d.onCorpseRevived(request.target, card.id);
    return { ok: true, targets: [request.target.id] };
  }
});
