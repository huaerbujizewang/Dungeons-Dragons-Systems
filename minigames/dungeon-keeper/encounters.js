"use strict";

const ENCOUNTERS = (() => {
  const keyOf = party => JSON.stringify([...party].sort());
  const scripted = new Map(DATA.partyDialogue.map(script => [keyOf(script.party), script]));
  const pools = new Map();
  const arrivalChances = [.25, .50, .75, 1];

  function random(seed) {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let value = Math.imul(state ^ state >>> 15, state | 1);
      value ^= value + Math.imul(value ^ value >>> 7, value | 61);
      return ((value ^ value >>> 14) >>> 0) / 4294967296;
    };
  }

  function candidates(level) {
    return Object.keys(DATA.raiders).sort().flatMap(type => {
      const profile = DATA.raiders[type];
      if (profile.special) return [];
      const novice = profile.npc || profile.fixedHp != null;
      const first = profile.minRaidLevel ?? (novice ? 1 : 2);
      const last = profile.maxRaidLevel ?? (novice ? 1 : Infinity);
      return level >= first && level <= last ? [{ type, limit: profile.unique ? 1 : 2 }] : [];
    });
  }

  function pool(tier) {
    if (pools.has(tier.level)) return pools.get(tier.level);
    const cards = candidates(tier.level);
    const largest = Math.max(...tier.sizes);

    // ways[i][count] counts rosters of count members from card i onward.
    const ways = Array.from({ length: cards.length + 1 }, () => Array(largest + 1).fill(0));
    ways[cards.length][0] = 1;
    for (let i = cards.length - 1; i >= 0; i--) {
      for (let count = 0; count <= largest; count++) {
        for (let copies = 0; copies <= Math.min(cards[i].limit, count); copies++) {
          ways[i][count] += ways[i + 1][count - copies];
        }
      }
    }

    const sizes = tier.sizes.filter(size => ways[0][size]);
    const config = { cards, ways, sizes };
    pools.set(tier.level, config);
    return config;
  }

  function rosterAt({ cards, ways }, size, rank) {
    const party = [];
    for (let i = 0; i < cards.length && size > 0; i++) {
      const { type, limit } = cards[i];
      for (let copies = 0; copies <= Math.min(limit, size); copies++) {
        const count = ways[i + 1][size - copies];
        if (rank < count) {
          for (let copy = 0; copy < copies; copy++) party.push(type);
          size -= copies;
          break;
        }
        rank -= count;
      }
    }
    return party;
  }

  function walkOrder(party, pick) {
    for (let i = party.length - 1; i > 0; i--) {
      const index = Math.floor(pick() * (i + 1));
      [party[i], party[index]] = [party[index], party[i]];
    }
    const lead = type => {
      const profile = DATA.raiders[type];
      if (profile.detect) return 3;
      if (profile.range <= 5) return profile.shield || profile.rage ? 2 : 1;
      return 0;
    };
    return party.sort((a, b) => lead(b) - lead(a));
  }

  function generate(tier, seed, raidNumber, maxSize = Infinity) {
    const config = pool(tier);
    const pick = random(seed ^ Math.imul(raidNumber, 0x9e3779b1) ^ Math.imul(tier.level, 0x85ebca6b));
    const sizes = config.sizes.filter(size => size <= maxSize);
    const size = sizes[Math.floor(pick() * sizes.length)];
    const rank = Math.floor(pick() * config.ways[0][size]);
    const members = rosterAt(config, size, rank);
    const script = scripted.get(keyOf(members));
    const label = { min: tier.min, level: tier.level, levelLabel: tier.levelLabel };
    if (script) return { ...label, ...script, party: [...script.party] };
    const party = walkOrder(members, pick);
    return { ...label, party };
  }

  function eligibleDebuts(level, roster) {
    return Object.keys(ADVENTURERS.cards).filter(id => {
      const card = ADVENTURERS.cards[id];
      return !card.previous && card.level === level && !roster[id];
    });
  }

  function recordSpecialWait(level, party, roster, wait) {
    for (const id of party ?? []) delete wait[id];
    for (const id of eligibleDebuts(level, roster)) {
      if (!party?.includes(id)) wait[id] = Math.min((wait[id] ?? 0) + 1, arrivalChances.length - 1);
    }
  }

  function withSpecial(tier, seed, raidNumber, day, roster, wait) {
    const maxSize = tier.level === 1 && day <= 4 ? 2 : Infinity;
    const out = generate(tier,seed,raidNumber,maxSize);
    const pick = random((seed ^ Math.imul(raidNumber,0x1b873593)) >>> 0);
    const due = Object.keys(ADVENTURERS.cards).filter(id => {
      const card = ADVENTURERS.cards[id];
      const record = roster[card.previous];
      return card.previous && card.level <= tier.level && record?.state === "returning" &&
        record.returnDay <= day && !roster[id];
    });
    let selection = due;
    if (!selection.length) {
      const passed = eligibleDebuts(tier.level, roster).filter(id => pick() < arrivalChances[wait[id] ?? 0]);
      if (passed.length) {
        const longestWait = Math.max(...passed.map(id => wait[id] ?? 0));
        selection = passed.filter(id => (wait[id] ?? 0) === longestWait);
      }
    }
    if (!selection.length) return out;
    const id = selection[Math.floor(pick()*selection.length)];
    const party = [...out.party];
    const same = party.findIndex(type => type === ADVENTURERS.cards[id].base);
    party[same < 0 ? party.length-1 : same] = id;
    return {...out,party:walkOrder(party,pick),entry:undefined,exit:undefined,tactics:undefined};
  }
  return { generate,withSpecial,recordSpecialWait };
})();
