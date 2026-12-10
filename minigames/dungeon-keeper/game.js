"use strict";

(() => {
  const storage = window.parent !== window ? window.parent.MiniGameSession?.storage : null;
  if (!storage) { window.location.replace('../../minigames.html'); return; }
  const el = id => document.getElementById(id);
  const canvas = el("map");
  const ctx = canvas.getContext("2d");
  const rootKey = "dungeon-workshop.v6.";
  const unknown = "尚未遭遇";
  const portraits = new Map();
  const doorDirections = new Map();
  const zoneTiles = new WeakMap();
  const facingPose = new WeakMap();
  let activeSlot = null;
  let sandbox = false;
  let known = new Set();
  let seenRaiders = [];
  let discoveries = [];
  let selection = null;
  let buildTab = "monsters";
  let floorView = 0;
  let orderPick = null;
  let linkPick = null;
  let linkDraft = null;
  let battleOrderPick = null;
  let boxAttackPick = false;
  let patrolPick = false;
  let patrolEdit = null;
  let patrolPreview = null;
  let tool = null;
  let hover = null;
  let keyCell = DATA.entrance;
  let paused = false;
  let waveRefresh = false;
  let logRefresh = false;
  let showPath = true;
  let showRooms = true;
  let roundStats = false;
  let speed = 1;
  let codexGroup = "monsters";
  let codexItem = null;
  let codexVariant = null;
  let toastTimer;
  let withdrawCell = null;
  let view = null;
  let press = null;
  const audio = new DungeonAudio(read("audio") || readLegacy("audio") || {});
  let dungeon = new Dungeon(event);

  function modeKey(kind) {
    return `slot.${activeSlot}.${kind}`;
  }

  function read(key) {
    try {
      return JSON.parse(storage.getItem(rootKey + key));
    } catch {
      return null;
    }
  }

  function readLegacy(key) {
    try {
      for (const version of [5, 4, 3, 2, 1]) {
        const value = storage.getItem(`dungeon-workshop.v${version}.${key}`);
        if (value != null) return JSON.parse(value);
      }
      return null;
    } catch {
      return null;
    }
  }

  function write(key, data) {
    try {
      storage.setItem(rootKey + key, JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }

  function payload(save) {
    if (!save?.state || ![1, 2].includes(save.format)) return null;
    if (save.format === 2) return WORLD.migrate(save.state);
    const { vault, treasure, raid, ...rest } = structuredClone(save.state);
    if (!Number.isInteger(vault) || !Number.isFinite(treasure)) return null;
    const migrated = {
      ...rest, vaults: [{ cell: vault, value: treasure }], raid: null,
      units: [], pending: [], shots: [], trapStates: [],
      history: Array.isArray(rest.history) ? rest.history.map(({ vault, treasure, ...state }) =>
        ({ ...state, vaults: [{ cell: vault, value: treasure }] })) : []
    };
    if (raid && migrated.total) {
      migrated.total.raids++;
      for (const key of ["killed", "escaped", "earned", "stolen"]) migrated.total[key] += raid[key] || 0;
      const entry = { text: "已迁移旧版存档。在建造阶段继续，上一轮已结算的收益与损失保留。",
        at: rest.clock, type: "neutral" };
      if (Array.isArray(migrated.log)) migrated.log.unshift(entry);
    }
    return WORLD.migrate(migrated);
  }

  function makeSave(includeHistory = true) {
    const state = dungeon.snapshot();
    if (!includeHistory) state.history = [];
    return {
      format: 2, mode: sandbox ? "sandbox" : "campaign",
      date: new Date().toISOString(), state, known: [...known], seenRaiders,
      doors:[...doorDirections]
    };
  }

  function autoSave() {
    return Boolean(activeSlot && write(modeKey("auto"), makeSave()));
  }

  function dayCheckpoint(day = dungeon.raidDay - 1) {
    return activeSlot && (read(modeKey("days")) ?? []).find(entry => entry.day === day);
  }

  function checkpointDay() {
    if (!activeSlot) return;
    const recent = (read(modeKey("days")) ?? []).filter(entry => entry.day < dungeon.raidDay).slice(-1);
    const save = makeSave(false);
    if (dungeon.openingDay && save.state.campaign.stage === "battle") {
      save.state.campaign = {...save.state.campaign,stage:"start",line:0};
    }
    if (!write(modeKey("days"), [...recent,{day:dungeon.raidDay,save,discoveries}])) {
      message("浏览器存储不足，未能保留今日的回退档。");
    }
  }

  function rewindDay(targetDay = dungeon.raidDay - 1) {
    const target = dayCheckpoint(targetDay);
    const sameDay = target?.day === dungeon.raidDay;
    if (!target || !window.confirm(sameDay ?
        `重新开始第 ${target.day} 天？其后的进度会从当前自动档撤回。` :
        `回到第 ${target.day} 天出征前？其后的进度会从当前自动档撤回。`)) return;
    const days = read(modeKey("days")) ?? [];
    if (!fileReady(target.save) || !write(modeKey("beforeRewind"),{...makeSave(false),days,discoveries}) ||
        !write(modeKey("auto"),target.save)) {
      message("无法读取回退档或保留当前进度。");
      return;
    }
    write(modeKey("encounters"),target.discoveries ?? []);
    write(modeKey("days"),days.filter(entry => entry.day <= target.day));
    for (const id of ["main-menu","save","debt-ending","story","gazette","discovery"]) {
      if (el(id).open) el(id).close();
    }
    loadSlot(activeSlot);
  }

  function slotTitle() {
    if (activeSlot === "sandbox") return "沙盒";
    return read("slots")?.find(slot => slot.id === activeSlot)?.name ?? "未命名地牢";
  }

  function slotSummary(save) {
    const state = save?.state;
    if (!state) return "空存档";
    const progress = state.campaign ? `第 ${state.campaign.day} 天` : `已完成 ${state.total.raids} 次探险`;
    const detail = save.mode === "sandbox" ? "沙盒" : (DATA.difficulties[state.difficulty]?.name ?? "简单") + " · " + state.gold + " 金币";
    return `${progress} · ${detail} · ${new Date(save.date).toLocaleString()}`;
  }

  function menuView(page) {
    el("menu-actions").hidden = page !== "main";
    el("new-campaign").hidden = page !== "new";
    el("menu-slots").hidden = page !== "slots";
    setText("menu-status", "");
  }

  function showMenu() {
    autoSave();
    const latest = activeSlot ?? read("active");
    const save = latest && read(`slot.${latest}.auto`);
    el("menu-continue").hidden = !save;
    menuView("main");
    if (!el("main-menu").open) el("main-menu").showModal();
  }

  function newSlot(name, save) {
    const id = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
    const slots = read("slots") ?? [];
    let slot = id;
    while (slots.some(entry => entry.id === slot)) slot += "0";
    const key = `slot.${slot}.auto`;
    if (!write(key, save)) return null;
    if (!write("slots", [...slots, { id: slot, name }])) {
      storage.removeItem(rootKey + key);
      return null;
    }
    return slot;
  }

  function loadSlot(id, kind = "auto") {
    const save = read(`slot.${id}.${kind}`);
    if (!fileReady(save)) {
      setText(el("save").open ? "save-status" : "menu-status", "这个存档无法读取。");
      return false;
    }
    if (activeSlot && id !== activeSlot) autoSave();
    activeSlot = id;
    sandbox = save.mode === "sandbox";
    known = new Set((Array.isArray(save.known) ? save.known : []).filter(key => {
      if (typeof key !== "string") return false;
      const [group,type] = key.split(".");
      return Object.hasOwn(DATA.groups[group] ?? {},type);
    }));
    seenRaiders = Array.isArray(save.seenRaiders) ? save.seenRaiders.filter(entry =>
      Object.hasOwn(DATA.raiders, entry?.type) && Number.isInteger(entry.level) && entry.level >= 0 &&
      entry.level <= 5 && typeof entry.opening === "boolean") : [];
    if (save.mode === "campaign" && (save.state?.total?.raids || save.state?.raid)) {
      for (const type of ["fighter","archer"]) if (known.has("raiders." + type)) recordRaider({type,level:1,opening:true});
    }
    for (const unit of save.state?.units ?? []) if (unit.faction === "raiders") {
      recordRaider({type:unit.type,level:unit.level,opening:save.mode === "campaign" &&
        save.state.total?.raids === 0 && ["fighter","archer"].includes(unit.type)});
    }
    codexItem = codexVariant = null;
    if (kind === "beforeRewind") {
      if (Array.isArray(save.days)) write(modeKey("days"),save.days);
      if (Array.isArray(save.discoveries)) write(modeKey("encounters"),save.discoveries);
    } else if (kind === "manual") {
      const day = save.state?.campaign?.day ?? save.state?.expeditionDay;
      if (day) write(modeKey("days"),(read(modeKey("days")) ?? []).filter(entry=>entry.day<day));
    }
    discoveries = (read(modeKey("encounters")) ?? []).filter(entry =>
      Object.hasOwn(DATA.groups[entry?.group] ?? {},entry?.type));
    write("active", id);
    changeDungeon(payload(save));
    if (Array.isArray(save.doors)) for (const pair of save.doors) {
      if (Array.isArray(pair) && dungeon.tiles[pair[0]] === 2 && typeof pair[1] === "boolean") {
        doorDirections.set(pair[0],pair[1]);
      }
    }
    if (el("save").open) el("save").close();
    if (el("main-menu").open) el("main-menu").close();
    autoSave();
    showCampaignScene();
    showDiscovery();
    return true;
  }

  function showSlots() {
    menuView("slots");
    const list = el("slot-list");
    list.replaceChildren();
    const entries = [...(read("slots") ?? []), { id: "sandbox", name: "沙盒" }];
    for (const entry of entries.reverse()) {
      const auto = read(`slot.${entry.id}.auto`);
      const manual = read(`slot.${entry.id}.manual`);
      const beforeRewind = read(`slot.${entry.id}.beforeRewind`);
      if (!auto && !manual) continue;
      const card = document.createElement("article");
      card.className = "save-slot";
      const name = document.createElement("strong");
      name.textContent = entry.name;
      const progress = document.createElement("small");
      progress.textContent = slotSummary(auto ?? manual);
      card.append(name, progress);
      for (const [kind, save, title] of [["auto", auto, "载入自动档"], ["manual", manual, "载入手动档"],
        ["beforeRewind",beforeRewind,"载入回退前备份"]]) {
        if (!save) continue;
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = title;
        button.title = slotSummary(save);
        button.onclick = () => loadSlot(entry.id, kind);
        card.append(button);
      }
      list.append(card);
    }
    for (const [key, name] of [["campaign.auto", "旧版经营 · 自动档"], ["campaign.manual", "旧版经营 · 手动档"],
      ["sandbox.auto", "旧版沙盒 · 自动档"], ["sandbox.manual", "旧版沙盒 · 手动档"]]) {
      const save = readLegacy(key);
      if (!fileReady(save)) continue;
      const card = document.createElement("article");
      card.className = "save-slot";
      const title = document.createElement("strong");
      title.textContent = name;
      const details = document.createElement("small");
      details.textContent = slotSummary(save);
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "载入为独立存档";
      button.onclick = () => {
        if (!importSlot(name, save)) setText("menu-status", "浏览器存储不可用。");
      };
      card.append(title, details, button);
      list.append(card);
    }
    if (!list.childElementCount) setText("menu-status", "还没有存档。");
  }

  function importSlot(name, save) {
    const id = newSlot(name, save);
    return Boolean(id && loadSlot(id));
  }

  function highlightStory(targets = [], reveal = false) {
    document.querySelectorAll(".story-target").forEach(target => target.classList.remove("story-target"));
    const toolTargets = targets.filter(target => !target.startsWith("#"));
    if (reveal) {
      if (targets.includes("#tools-tab-monsters")) refreshBuildTabs("monsters");
      if (toolTargets.length) {
        const categories = [...new Set([...document.querySelectorAll(".tool-group")].map(section => section.dataset.category))];
        const tab = [buildTab, ...categories].find(category =>
          toolTargets.every(key => document.querySelector(`[data-category="${category}"] [data-tool="${key}"]`)));
        if (tab) refreshBuildTabs(tab);
      }
    }
    const newTargets = targets.map(target => target.startsWith("#") ? document.querySelector(target) :
      [...document.querySelectorAll(`[data-tool="${target}"]`)].find(button => !button.closest(".tool-group").hidden))
      .filter(Boolean);
    newTargets.forEach(target => target.classList.add("story-target"));
    if (reveal && (newTargets[0]?.dataset.tool || newTargets[0]?.dataset.buildTab)) {
      newTargets[0].scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  function syncGuide() {
    const campaign = dungeon.campaign;
    const deployment = campaign && (campaign.stage === "deploy" ||
      (campaign.stage === "start" && !dungeon.giftsPlaced()));
    const day2Guide = campaign && !dungeon.openingDay && !dungeon.raid &&
      (campaign.stage === "day2Tutor" ||
       (campaign.stage === "done" && (dungeon.giftRemaining("ironDoor") > 0 || dungeon.giftRemaining("lever") > 0)));
    const recruit = campaign?.stage === "rewardDeploy";
    el("guide").hidden = !deployment && !day2Guide && !recruit;
    if (deployment) {
      setText("guide", `待布置 · 地精喽啰 ${dungeon.giftRemaining("goblin")} · 箭雨机关 ${dungeon.giftRemaining("arrows")}`);
      if (!el("story").open) highlightStory(["goblin", "arrows"]);
    } else if (day2Guide) {
      setText("guide", `第 2 天赠礼 · 免费铁门 ${dungeon.giftRemaining("ironDoor")} · 免费拉杆 ${dungeon.giftRemaining("lever")}（战时可选中智力>5的守军右键机关互动）`);
      if (!el("story").open && campaign.stage === "day2Tutor") highlightStory(["ironDoor", "lever"]);
    } else if (recruit) {
      const full = dungeon.capacityUsed()[0] >= WORLD.capacity[dungeon.progress.population][0];
      setText("guide", CAMPAIGN.rewardGuide + (full ?
        "。免费地精老大已留在库存，腾出一个普通人口名额或升级容量后即可布置。" : ""));
      if (!el("story").open) highlightStory([CAMPAIGN.rewardMonster]);
    } else if (!el("story").open) {
      highlightStory(campaign?.stage === "start" ? ["#start"] : []);
    }
  }

  function showInterestScene(bill) {
    if (bill.phase === "ending") {
      setText("ending-title", "结局 · 深渊抵债人");
      setText("ending-text", CAMPAIGN.ending);
      setText("ending-rewind", "回到上一天");
      el("ending-rewind").disabled = !dayCheckpoint();
      setText("ending-status", "");
      if (!el("debt-ending").open) el("debt-ending").showModal();
    } else if (bill.phase === "choice") {
      const arrears = dungeon.campaign.arrears ?? 0;
      const amounts = [["账期", `第 ${bill.week} 周`], ["本周利息", bill.due - arrears + " 金币"]];
      if (arrears) amounts.push(["上周欠息", arrears + " 金币"]);
      amounts.push(["应交", bill.due + " 金币"], ["手头金币", dungeon.gold]);
      fillAttributes(el("interest-stats"), amounts);
      el("interest-pay").disabled = dungeon.gold < bill.due;
      setText("interest-note", dungeon.campaign.graceUsed ? "再次不交将触发查封。" : "首次不交可宽限一周。");
      if (!el("interest-collection").open) el("interest-collection").showModal();
    } else {
      const line = CAMPAIGN.collectionScenes[bill.phase]?.[bill.line];
      if (line) renderStoryLine(line, "继续");
    }
  }

  function showCampaignScene() {
    const state = dungeon.campaign;
    if (!activeSlot || !state || el("main-menu").open || el("save").open || el("bank").open) return;
    if (state.collection) {
      showInterestScene(state.collection);
      return;
    }
    if (state.stage === "report" || state.stage === "retry") {
      const retry = state.stage === "retry";
      setText("first-report-title", retry ? "第一天战报 · 未获胜" : "第一天战报");
      setText("first-report-close", retry ? "调整布防" : "关闭战报");
      fillAttributes(el("first-report-stats"), reportValues(dungeon.lastRaid));
      if (!el("first-report").open) el("first-report").showModal();
      return;
    }
    const line = CAMPAIGN.scenes[state.stage]?.[state.line];
    if (line) {
      renderStoryLine(line, state.stage === "encounter" && state.line === 1 ? "开始探险" : "继续");
      return;
    }
    if (dungeon.checkRoomTutor()) autoSave();
    const scene = state.mainline.scenes[0];
    if (scene?.news && !dungeon.gazette?.headlines.includes(scene.news)) {
      delete scene.news;
      autoSave();
    }
    if (scene?.news) {
      if (!anyDialogOpen()) openGazette();
    } else if (scene) {
      if (!anyDialogOpen() || el("story").open) renderStoryLine(scene.lines[scene.line], "继续");
    } else if (state.mainline.defeated && !anyDialogOpen()) {
      const sameDay = Boolean(dayCheckpoint(dungeon.raidDay));
      setText("ending-title","地牢覆灭");
      setText("ending-text",MAINLINE.defeat.text);
      setText("ending-rewind", sameDay ? "重新开始这一天" : "回到上一天");
      el("ending-rewind").disabled = !dayCheckpoint(sameDay ? dungeon.raidDay : dungeon.raidDay - 1);
      setText("ending-status","");
      el("debt-ending").showModal();
    }
  }

  function renderStoryLine(line, buttonLabel) {
    const [savedSpeaker, portrait, words, targets, reward] = line;
    // Older saves can carry queued lines with the original table header attached.
    const speaker = savedSpeaker.startsWith("原台词 |") ? savedSpeaker.split("|").at(-1).trim() : savedSpeaker;
    setText("story-speaker", speaker);
    el("story-portrait").hidden = !portrait;
    if (portrait) {
      el("speaker-art").src = `assets/portraits/story/xila-${portrait}.webp`;
      el("speaker-art").alt = speaker;
    }
    el("story-line").replaceChildren(...words.split("**").map((part, i) => {
      if (i % 2 === 0) return document.createTextNode(part);
      const strong = document.createElement("strong");
      strong.textContent = part;
      return strong;
    }));
    el("story-reward").hidden = !reward;
    highlightStory(targets, true);
    setText("story-next", buttonLabel);
    if (!el("story").open) el("story").showModal();
  }

  function finishStoryLine() {
    const state = dungeon.campaign;
    const bill = state.collection;
    if (bill) {
      if (++bill.line >= CAMPAIGN.collectionScenes[bill.phase].length) {
        if (bill.phase === "notice") Object.assign(bill, { phase: "choice", line: 0 });
        else if (bill.phase === "seized") Object.assign(bill, { phase: "ending", line: 0 });
        else delete state.collection;
        el("story").close();
      }
      refresh();
      autoSave();
      showCampaignScene();
      showDiscovery();
      return;
    }
    const campaignLines = CAMPAIGN.scenes[state.stage];
    if (!campaignLines) {
      const scene = state.mainline.scenes[0];
      if (!scene) return;
      if (++scene.line >= scene.lines.length) {
        state.mainline.scenes.shift();
        el("story").close();
      }
      refresh();
      autoSave();
      showCampaignScene();
      showDiscovery();
      return;
    }
    if (++state.line < campaignLines.length) {
      autoSave();
      showCampaignScene();
      return;
    }
    const previous = state.stage;
    state.line = 0;
    state.stage = {
      opening: "deploy", ready: "start", encounter: "start", debrief: "day2Tutor", day2Tutor: "done",
      reward: "rewardDeploy", rewardLate: "rewardDeploy", rewardPlaced: "rewardDone", rewardPlacedNear: "rewardDone"
    }[previous];
    el("story").close();
    if (previous === "encounter") dungeon.startRaid();
    refresh();
    autoSave();
    showCampaignScene();
    showDiscovery();
  }

  function refreshBank() {
    const { day, principal, arrears = 0 } = dungeon.campaign;
    const balance = principal + arrears;
    const week = Math.floor((day - 1) / CAMPAIGN.daysPerWeek) + 1;
    const rate = CAMPAIGN.rate(day, dungeon.campaign);
    const next = week * CAMPAIGN.daysPerWeek;
    const max = Math.min(dungeon.gold, principal);
    fillAttributes(el("bank-stats"), [
      ["地牢时间", `第 ${day} 天 · 第 ${week} 周`], ["剩余本金", principal + " 金币"],
      ["宽限中的欠息", arrears + " 金币"],
      ["本周利率", balance ? rate / 100 + "%" : "已结清"],
      ["下次结息", balance ? `第 ${next} 天探险结束 · ${CAMPAIGN.bill(dungeon.campaign, next)} 金币` : "—"],
      ["可用金币", dungeon.gold]
    ]);
    el("repay-form").hidden = principal === 0;
    el("repay-amount").max = max;
    el("repay-max").disabled = max <= 0;
    el("repay-form").querySelector('[type="submit"]').disabled = max <= 0;
  }

  function message(text) {
    clearTimeout(toastTimer);
    el("toast").textContent = text;
    el("toast").hidden = false;
    toastTimer = setTimeout(() => { el("toast").hidden = true; }, 2600);
  }

  function stamp(seconds) {
    const minute = Math.floor(seconds / 60).toString().padStart(2, "0");
    const second = Math.floor(seconds % 60).toString().padStart(2, "0");
    return minute + ":" + second;
  }

  function recordRaider({type,level,opening}) {
    if (seenRaiders.some(entry => entry.type === type && entry.level === level && entry.opening === opening)) return false;
    seenRaiders.push({type,level,opening});
    return true;
  }

  function event(type, detail) {
    if (type === "layout-error") {
      setText("layout-error-detail",detail);
      if (!el("layout-error").open) el("layout-error").showModal();
    } else if (type === "checkpoint") {
      checkpointDay();
    } else if (type === "sound") {
      audio.play(detail);
    } else if (type === "discover") {
      const entry = { group: detail.faction, type: detail.type, id:detail.id,
        level:detail.level, opening:detail.opening };
      const key = entry.group + "." + entry.type;
      const variant = entry.group === "raiders" && recordRaider(entry);
      if (DATA.raiders[entry.type]?.mainline && entry.group === "raiders") {
        known.add(key);
        return;
      }
      if (known.has(key)) {
        if (variant) autoSave();
        return;
      }
      known.add(key);
      if (!dungeon.openingDay) {
        discoveries.push(entry);
        write(modeKey("encounters"), discoveries);
        showDiscovery();
        audio.play("discover");
        autoSave();
      }
    } else if (type === "log") {
      if (dungeon.raid) logRefresh = true;
      else refreshLog();
    } else if (type === "wave") {
      waveRefresh = true;
    } else {
      if (type === "build") {
        for (const cell of doorDirections.keys()) {
          if (dungeon.tiles[cell] !== 2) doorDirections.delete(cell);
        }
      }
      if (type === "start" || type === "end") {
        linkPick = null;
        tool = null;
        selection = null;
        battleOrderPick = null;
        patrolPick = false;
        patrolEdit = null;
        paused = false;
        if (type === "end") roundStats = true;
      }
      if (type === "start" && dungeon.raid?.boss != null) {
        for (const key of dungeon.raidParty()) {
          known.add("raiders." + key);
          recordRaider({type:key,level:DATA.raiders[key].level,opening:false});
        }
      }
      if (type === "build" && dungeon.campaign?.stage === "deploy" && dungeon.giftsPlaced()) {
        dungeon.campaign.stage = "ready";
      }
      if (type !== "build" && type !== "campaign") audio.play(type);
      refresh();
      autoSave();
      if (["start","end","build","scene"].includes(type)) showCampaignScene();
    }
  }

  function itemIcon(stats, group) {
    return stats.icon || (group === "monsters" || group === "raiders" ? "●" : "◆");
  }

  function buildTools() {
    const groups = [
      ["intro", "monsters", ["goblin"]],
      ["intro", "traps", ["arrows"]],
      ["monsters", "monsters", Object.keys(DATA.monsters)],
      ["traps", "traps", Object.keys(DATA.traps)],
      ["traps", "buildings", ["relief"]],
      ["buildings", "buildings", ["hoard", "vault", "room", "plan", "relay", "water", "floor", "wall", "sell"]],
      ["mechanisms", "buildings", [...Object.keys(MECHANISMS.doors),...Object.keys(MECHANISMS.devices)]]
    ];
    for (const [category, group, keys] of groups) {
      const section = document.createElement("section");
      section.className = "tool-group";
      section.dataset.category = category;
      if (keys.includes("relief")) section.id = "relief-tools";
      for (const key of keys) {
        const stats = DATA.groups[group][key];
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.tool = key;
        button.className = "tool-button";
        button.title = stats.description ?? stats.name;
        button.style.setProperty("--item", stats.color);
        button.innerHTML = '<span class="tool-icon" aria-hidden="true"></span><span class="tool-name"></span><span class="cost"></span>';
        button.children[0].textContent = itemIcon(stats, group);
        button.children[1].textContent = stats.name;
        button.children[2].textContent = group === "monsters" ? dungeon.recruitmentPrice(key) :
          key === "room" ? stats.cost + "/格" : stats.cost || "—";
        button.addEventListener("click", () => chooseTool(group, key));
        section.append(button);
      }
      el("tools").append(section);
    }
    document.querySelectorAll("[data-build-tab]").forEach(button => {
      button.onclick = () => {
        refreshBuildTabs(button.dataset.buildTab);
        syncGuide();
      };
    });
  }

  function refreshBuildTabs(tab = buildTab) {
    const intro = dungeon.openingDay && !dungeon.raid;
    buildTab = tab === "intro" && !intro ? "monsters" : tab;
    el("tools-tab-intro").hidden = !intro;
    document.querySelectorAll("[data-build-tab]").forEach(button =>
      button.setAttribute("aria-pressed", button.dataset.buildTab === buildTab));
    document.querySelectorAll(".tool-group").forEach(section => {
      const unavailable = section.id === "relief-tools" && (dungeon.raid || !dungeon.reliefAvailable());
      section.hidden = section.dataset.category !== buildTab || Boolean(unavailable);
    });
  }

  function capacityNote(key) {
    const { size } = DATA.monsters[key];
    const slot = size === "large" ? 1 : size === "huge" ? 2 : 0;
    const level = WORLD.capacity.findIndex(caps => caps[slot] > 0);
    const available = WORLD.capacity[dungeon.progress.population][slot];
    const used = dungeon.capacityUsed()[slot];
    const limit = DATA.monsters[key]?.deployLimit;
    return WORLD.labels[slot] + "人口 " + used + "/" + available +
      (!available ? "（人口 " + level + " 级开放）" : used >= available ? "（已满）" : "") +
      (limit != null ? ` · 全地牢限 ${dungeon.monsterDeployUsed(key)}/${limit}` : "");
  }

  function showMonsterUnlock(key) {
    const { name, unlock } = DATA.monsters[key];
    const cost = dungeon.recruitmentPrice(key);
    setText("monster-unlock-title", "解锁「" + name + "」");
    setText("monster-unlock-summary", "永久解锁 " + unlock + " GP · 每只招募 " + cost + " GP · " + capacityNote(key));
    setText("monster-unlock-balance", "手头金币 " + dungeon.gold + (dungeon.gold < unlock ? " · 金币不足" : ""));
    const confirm = el("monster-unlock-confirm");
    confirm.disabled = !sandbox && dungeon.gold < unlock;
    confirm.textContent = "解锁 · " + unlock + " 金币";
    confirm.onclick = () => {
      const error = dungeon.unlockMonster(key);
      if (error) { setText("monster-unlock-balance", error); return; }
      el("monster-unlock").close();
      chooseTool("monsters", key);
    };
    el("monster-unlock").showModal();
  }

  function switchFloor(floor) {
    if (!dungeon.dimensions(floor)) return;
    floorView = floor;
    if (!tool?.moving) tool = null;
    if (battleOrderPick !== "move") selection = null;
    hover = orderPick = patrolEdit = null;
    patrolPick = false;
    keyCell = floor ? dungeon.progress.stairs[floor - 1][1] : DATA.entrance;
    resize();
    refresh();
  }

  function refreshFloorNav() {
    const nav = el("floor-nav");
    if (nav.childElementCount !== dungeon.progress.floors.length) {
      nav.replaceChildren(...dungeon.progress.floors.map((_, floor) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "第 " + (floor + 1) + " 层";
        button.onclick = () => switchFloor(floor);
        return button;
      }));
    }
    [...nav.children].forEach((button, floor) => button.setAttribute("aria-pressed", floor === floorView));
  }

  function refreshUpgrade() {
    const root = el("upgrade-content");
    root.replaceChildren();
    setText("upgrade-gold", sandbox ? "∞ GP" : dungeon.gold + " GP");
    const section = title => {
      const area = document.createElement("section");
      const heading = document.createElement("h3");
      heading.textContent = title;
      area.append(heading);
      root.append(area);
      return area;
    };
    const row = (area, label, note, kind, id, action) => {
      const box = document.createElement("div");
      box.className = "upgrade-row";
      const summary = document.createElement("div");
      const name = document.createElement("strong");
      const details = document.createElement("small");
      name.textContent = label;
      details.textContent = note;
      summary.append(name, details);
      box.append(summary);
      const price = dungeon.upgradePrice(kind, id);
      if (price != null) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = action + " · " + price + " GP";
        button.disabled = Boolean(dungeon.raid || dungeon.campaign?.collection || (!sandbox && price > dungeon.gold));
        button.onclick = () => {
          const error = dungeon.buyUpgrade(kind, id);
          setText("upgrade-message", error ?? "");
          if (!error) {
            if (kind === "floor") switchFloor(id);
            else if (kind === "expand" && id === floorView) resize();
            refreshUpgrade();
          }
        };
        box.append(button);
      }
      area.append(box);
    };
    const building = section("地牢扩建");
    dungeon.progress.floors.forEach((rank, floor) => row(building, "第 " + (floor + 1) + " 层",
      WORLD.dimensions[rank].join("×") + " · 扩建 " + rank + "/3", "expand", floor, "扩建"));
    const next = dungeon.progress.floors.length;
    if (next < 3) row(building, "开启第 " + (next + 1) + " 层", dungeon.progress.floors.at(-1) === 3 ?
      "楼梯连接上一层" : "上一层扩建至 Ⅲ 后可购买", "floor", next, "购买");
    const current = dungeon.progress.population;
    row(section("人口与陷阱容量"), "等级 " + current + "/9", dungeon.capacityUsed().map((n,i) => {
      const levels = WORLD.capacity;
      return WORLD.labels[i] + " " + n + "/" + levels[current][i] +
        (levels[current + 1] ? " → " + levels[current + 1][i] : "");
    }).join(" · "), "population", null, "升级");
    const monsters = section("怪物组合包");
    for (const [id, pack] of Object.entries(WORLD.monsterPacks)) {
      const names = pack.members.map(type => DATA.monsters[type].name).join("、");
      const owned = dungeon.progress.owned.includes(id);
      row(monsters, owned ? pack.name + "（已购买）" : pack.name,
        dungeon.monsterPackLocked(id) ? "击败序章最终 Boss「铁印」讨伐队后开放购买与招募" :
          "解锁" + names + "的购买权限", "monsterPack", id, "购买");
    }
    const traps = section("陷阱组合包");
    const mechanisms = section("门与联动机关");
    row(mechanisms,"建筑位置","布防 → 联动 · 木门与普通锁开局可用");
    row(mechanisms,"联动机关容量",
      `${dungeon.placements.filter(entry=>MECHANISMS.devices[entry.type]).length} / ${MECHANISMS.capacity(dungeon)} · 随人口容量等级提升`);
    row(mechanisms,"厚重石门",
      `${Object.values(dungeon.mechanisms.doors).filter(door=>door.type==="stoneGate").length} / ${MECHANISMS.stoneLimit(dungeon)} · 人口与陷阱容量 Ⅳ级 1 座，Ⅶ级 2 座`);
    for (const [id, pack] of Object.entries(WORLD.trapPacks)) {
      const owned = id === "basic" || dungeon.progress.owned.includes(id);
      const rank = dungeon.progress.trapRanks[id] ?? 1;
      const doors=Object.values(MECHANISMS.doors).filter(spec=>spec.pack===id)
        .map(spec=>`${spec.name}（${spec.cost} GP）`);
      const devices=Object.values(MECHANISMS.devices).filter(spec=>spec.pack===id).map(spec=>spec.name);
      const unlocks=[...doors,...devices,...(id==="magic" ? ["秘法锁","隐藏门"] : [])];
      const note=(owned ? ["Ⅰ","Ⅱ","Ⅲ"][rank-1]+"级 · " : "")+
        pack.members.map(type=>DATA.traps[type].name).join("、")+
        (unlocks.length ? "；布防 → 联动："+unlocks.join("、") : "")+
        (id==="mechanical" ? "；毒针仅在撬锁失败时触发" : "");
      row(traps,pack.name,note,owned ? "trapRank" : "trapPack",id,owned ? "升级" : "购买");
    }
  }

  el("upgrade-open").onclick = () => {
    setText("upgrade-message", "");
    refreshUpgrade();
    el("upgrade-dialog").showModal();
  };

  function addGuardOrders(root, guard) {
    const panel = document.createElement("div");
    panel.className = "inspect-actions guard-orders";
    const orders = guard.orders ?? {};
    const add = (text, action) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.onclick = action;
      panel.append(button);
    };
    for (const [kind, label] of [["station", "驻守"], ["relay", "发报联动"], ["ambush", "伏击"], ["rally", "集结"]]) {
      add(label + (orders[kind] == null ? "" : " ✓"), () => {
        tool = null;
        orderPick = {cell:guard.cell,kind};
        message(kind === "relay" ? "请选择发报器。" : "请在本层选择目标格。");
      });
    }
    add(orders.wait ? "待命 ✓" : "待命",()=>dungeon.setGuardOrder(guard.cell,"wait",!orders.wait));
    const targets = document.createElement("select");
    targets.setAttribute("aria-label", "攻击目标偏好");
    for (const [key,text] of [["near","优先最近"],["weak","优先残血"],["caster","优先施法者"],["carrier","优先携宝者"]]) {
      const option = document.createElement("option");
      option.value = key;
      option.textContent = text;
      targets.append(option);
    }
    targets.value = orders.target ?? "near";
    targets.onchange = () => {
      const error = dungeon.setGuardOrder(guard.cell, "target", targets.value);
      if (error) message(error);
    };
    panel.append(targets);
    if (Object.keys(orders).length) add("清除指令", () => dungeon.setGuardOrder(guard.cell,"clear"));
    root.append(panel);
  }

  function chooseTool(group, key) {
    if (dungeon.raid || dungeon.campaign?.collection || !dungeon.availableTool(key)) return;
    orderPick = null;
    linkPick = null;
    patrolPick = false;
    patrolEdit = null;
    if (dungeon.restrictedMonster(key)) {
      tool = null;
      selection = { group, key };
      refresh();
      showMonsterUnlock(key);
      return;
    }
    tool = tool?.key === key && tool.source == null ? null : { key, group };
    selection = tool && { group, key };
    if (tool?.key === "room" || tool?.key === "plan") message("选择房间的第一个角。");
    if (tool?.key === "hoard") message("可连续点击宝库，每次添置 30 GP。按 Esc 退出。");
    refresh();
  }

  function setText(id, value) {
    el(id).textContent = value;
  }

  function refresh() {
    const { raid, total, history, lastRaid, treasure, gold, campaign } = dungeon;
    const tier = dungeon.attraction();
    const attraction = dungeon.attractionValue;
    const next = DATA.tiers.find(item => item.min > attraction);
    const previous = DATA.tiers.filter(item => item.min <= attraction).at(-1);
    const percent = next ? (attraction - previous.min) / (next.min - previous.min) * 100 : 100;
    const rumor = attraction - treasure;
    setText("gold", sandbox ? "∞" : gold);
    refreshFloorNav();
    const caps = WORLD.capacity[dungeon.progress.population];
    setText("capacities", dungeon.capacityUsed().map((n,i) => WORLD.labels[i] + " " + n + "/" + caps[i]).join(" · "));
    setText("treasure", treasure);
    setText("phase", phaseLabel());
    setText("difficulty-label", DATA.difficulties[dungeon.difficulty].name);
    const wave = raid?.wave ?? 1;
    setText("wave", `第 ${dungeon.raidDay} 天 · 第 ${wave} 波`);
    setText("expedition-title", raid ? "来访队伍" : "下一支队伍");
    setText("party-name", DATA.partyLabel(raid ? dungeon.raidParty() : tier.party));
    setText("party-detail", raid ? partyStatus(raid) : tier.levelLabel);
    setText("next-threshold", next ? `宝藏价值达到 ${next.min - rumor} 时吸引 ${next.levelLabel} 冒险者${rumor ? `（传闻 +${rumor}）` : ""}` :
      "已达最高探险档位 · 新添宝物只增加库存");
    el("attraction-bar").style.width = percent + "%";
    el("start").disabled = Boolean(raid || campaign?.collection || campaign?.mainline.defeated ||
      campaign?.mainline.scenes.length || patrolEdit || patrolPick) ||
      (dungeon.openingDay && (campaign.stage !== "start" || !dungeon.giftsPlaced()));
    el("bank-open").hidden = !campaign;
    el("start").firstChild.textContent = raid ? "探险进行中 " : tier.boss == null ? "开启探险 " : "开启讨伐 ";
    const bossDefeat = Boolean(campaign?.mainline?.defeated);
    const sameDay = bossDefeat && Boolean(dayCheckpoint(dungeon.raidDay));
    el("rewind-day").disabled = !dayCheckpoint();
    setText("ending-rewind", sameDay ? "重新开始这一天" : "回到上一天");
    el("ending-rewind").disabled = !dayCheckpoint(sameDay ? dungeon.raidDay : dungeon.raidDay - 1);
    const boss = raid?.boss ?? tier.boss;
    if (boss != null) setText("expedition-title",MAINLINE.chapters[boss].name);
    el("pause").disabled = !raid;
    setText("pause", paused ? "继续" : "暂停");
    if (!raid) boxAttackPick = false;
    el("box-attack").hidden = !raid;
    el("box-attack").setAttribute("aria-pressed", Boolean(boxAttackPick || battleOrderPick === "focus"));
    el("undo").disabled = Boolean(raid) || (patrolEdit ? !patrolEdit.points.length : !history.length);
    refreshBuildTabs();
    el("inspect-clear").hidden = !selection;
    el("stats-toggle").disabled = !raid && !lastRaid;
    document.querySelectorAll("[data-tool]").forEach(button => {
      button.disabled = Boolean(raid || campaign?.collection);
      const key = button.dataset.tool;
      button.hidden = !dungeon.availableTool(key);
      const stats = DATA.monsters[key] || DATA.traps[key] || DATA.buildings[key];
      const cost = DATA.monsters[key] ? dungeon.recruitmentPrice(key) : stats.cost;
      const gift = dungeon.giftRemaining(key);
      const freeRecruit = key === CAMPAIGN.rewardMonster && gift > 0;
      const locked = dungeon.restrictedMonster(key);
      button.setAttribute("aria-pressed", tool?.key === key);
      button.classList.toggle("tool-free", freeRecruit);
      button.classList.toggle("tool-locked", locked);
      const deployLimit = DATA.monsters[key]?.deployLimit;
      const deployUsed = deployLimit != null ? dungeon.monsterDeployUsed(key) : 0;
      button.querySelector(".cost").textContent = freeRecruit ? "免费（剩 1 次）" : gift ? "赠 " + gift : locked ?
        "解锁 " + stats.unlock : deployLimit != null && deployUsed >= deployLimit ? `已满 ${deployUsed}/${deployLimit}` :
        deployLimit != null ? `${cost} · ${deployUsed}/${deployLimit}` :
        key === "room" ? cost + "/格" : cost || "—";
    });
    syncGuide();
    refreshGazette();
    refreshLog();
    refreshStats();
    refreshInspector();
  }

  function refreshGazette() {
    const issue = dungeon.gazette;
    const button = el("gazette-open");
    button.hidden = !issue;
    if (!issue) return;
    const day = dungeon.raidDay;
    const active = GAZETTE.active(issue, day);
    const article = GAZETTE.articles[active[0] ?? issue.headlines[0]];
    const left = Math.max(0, issue.day + article.days - day);
    const summary = `小报：${article.short ?? article.title} · 剩 ${left} 天`;
    setText("gazette-summary", summary);
    button.title = summary + "，点击回看本期";
    el("gazette-new").hidden = issue.day !== day || Boolean(issue.read);
  }

  function openGazette() {
    const issue = dungeon.gazette;
    if (!issue) return;
    issue.read = true;
    refreshGazette();
    autoSave();
    const special = issue.headlines.map(id=>GAZETTE.articles[id]).find(article=>article.edition);
    setText("gazette-edition", `第 ${issue.number} 期 · 第 ${issue.printedDay ?? issue.day} 天出刊${special ? " · " + special.edition.replace(/^预告|^次日/,"") : ""}`);
    const day = dungeon.raidDay;
    const headlines = issue.headlines.map(id => {
      const { title, body, days, effect, edition } = GAZETTE.articles[id];
      const article = document.createElement("article");
      const heading = document.createElement("h3");
      heading.textContent = title;
      const status = document.createElement("small");
      const left = Math.max(0, issue.day + days - day);
      status.textContent = edition ?? (left ? `挂牌 ${days} 天 · 剩 ${left} 天` : `挂牌 ${days} 天 · 已结束`);
      const paragraph = document.createElement("p");
      paragraph.textContent = body;
      const effectLine = document.createElement("p");
      effectLine.className = "gazette-effect";
      effectLine.textContent = effect;
      article.append(heading, status, paragraph);
      if (effect) article.append(effectLine);
      return article;
    });
    el("gazette-headlines").replaceChildren(...headlines);
    const [title, body] = GAZETTE.ads[issue.ad];
    const heading = document.createElement("h3");
    heading.textContent = `【${title}】`;
    const ad = document.createElement("p");
    ad.textContent = body;
    el("gazette-ad").replaceChildren(heading, ad);
    el("gazette").showModal();
  }

  function phaseLabel() {
    const raid = dungeon.raid;
    if (!raid) return "建造阶段";
    if (paused) return "已暂停";
    if (raid.finishedAt) return "结算中";
    if (!dungeon.pending.length && !dungeon.livingRaiders().length) {
      const downed = dungeon.units.filter(unit => dungeon.downed(unit));
      if (downed.length) return downed.some(unit => unit.deathSaves.nextAt != null) ? "死亡豁免中" : "冒险者倒地";
    }
    return raid.retreat ? "冒险者撤离中" : "冒险队探查中";
  }

  function partyStatus(raid) {
    const carried = dungeon.units.reduce((sum, unit) => sum + (unit.hp > 0 ? dungeon.carried(unit) : 0), 0);
    const down = dungeon.units.filter(unit => dungeon.downed(unit)).length;
    return `第 ${raid.wave ?? 1} 波 · ${raid.levelLabel ?? raid.level + " 级"} · 击杀 ${raid.killed} · 已撤离 ${raid.escaped}${down ? ` · 倒地 ${down}` : ""}${raid.strandedDeaths ? ` · 受困死亡 ${raid.strandedDeaths}` : ""}\n已收集宝藏 ${carried + raid.stolen}/${raid.capacity}`;
  }

  function reportValues(stats) {
    return [["击杀", stats.killed], ["撤离", stats.escaped], ["回收金币", stats.earned], ["损失宝藏", stats.stolen],
      ...(stats.strandedDeaths ? [["受困死亡", stats.strandedDeaths]] : []),
      ...(stats.revivedBounty ? [["复活扣回赏金", stats.revivedBounty]] : [])];
  }

  function refreshStats() {
    const current = dungeon.raid || dungeon.lastRaid;
    const round = roundStats && current;
    const stats = round ? current : dungeon.total;
    setText("stats-title", round ? `第 ${current.number} 次战报` : "累计战报");
    setText("stats-toggle", round ? "累计" : "本轮");
    fillAttributes(el("stats"), reportValues(stats));
    el("analysis-open").hidden = !dungeon.lastAnalysis;
  }

  let analysisCell = null;
  let analysisMap = null;

  function renderBattleAnalysis() {
    const report = dungeon.lastAnalysis;
    if (!report) return;
    const wave = Number(el("analysis-wave").value);
    const waves = wave ? report.waves.filter(entry=>entry.wave===wave) : report.waves;
    const sum = key => waves.reduce((total,entry)=>total+(entry[key] ?? 0),0);
    const merge = key => {
      const values = {};
      for (const entry of waves) for (const [name,count] of Object.entries(entry[key])) {
        values[name] = (values[name] ?? 0)+count;
      }
      return values;
    };
    const adventurers = wave ? sum("size") : waves.reduce((total,entry)=>total+(entry.arrivals ?? entry.size),0);
    fillAttributes(el("analysis-kpis"), [["击杀冒险者",sum("killed")+"/"+adventurers],
      ["获得金币","+"+sum("earned")],["宝藏损失",String(sum("stolen"))]]);
    fillAttributes(el("analysis-extra"), [["守军倒地",sum("guardDown")],["机关触发 / 被解除",sum("triggered")+" / "+sum("disarmed")],
      ["控制效果生效次数",sum("control")],["战斗持续时间",stamp(sum("seconds"))],
      ...(sum("trapped") ? [["受困等待",sum("trapped")]] : []),
      ...(sum("strandedDeaths") ? [["末波受困死亡",sum("strandedDeaths")]] : []),
      ...(sum("revivedBounty") ? [["复活扣回赏金",sum("revivedBounty")]] : [])
    ]);
    el("analysis-partial").hidden = waves.every(entry=>!entry.partial);
    const list = el("analysis-damage");
    list.replaceChildren();
    const sources = Object.entries(merge("damage")).sort((a,b)=>b[1]-a[1]);
    for (const [name,amount] of sources) {
      const row = document.createElement("li");
      const label = document.createElement("span");
      const value = document.createElement("strong");
      const bar = document.createElement("meter");
      label.textContent = name;
      value.textContent = amount;
      bar.max = sources[0][1];
      bar.value = amount;
      bar.setAttribute("aria-label",name+"伤害");
      row.append(label,value,bar);
      list.append(row);
    }
    if (!sources.length) {
      const row = document.createElement("li");
      row.textContent = "无伤害记录";
      list.append(row);
    }
    const i = Number(el("analysis-floor").value);
    const {width,height,tiles} = report.layout[i];
    const layer = el("analysis-layer").value;
    const values = merge(layer);
    const cells = Object.entries(values).filter(([cell])=>WORLD.floorOf(Number(cell))===i);
    const max = Math.max(0,...cells.map(([,value])=>value));
    const map = el("analysis-map");
    const pixel = 16;
    analysisMap = {width,height,values,floor:i,layer,tiles};
    map.width = width*pixel;
    map.height = height*pixel;
    const paint = map.getContext("2d");
    const colors = {visits:[75,192,176],injuries:[249,167,75],deaths:[241,99,115]};
    for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
      const terrain = Number(tiles[y*width+x]);
      const amount = values[dungeon.cell(x,i*WORLD.stride+y)] ?? 0;
      paint.fillStyle = terrain===2 ? "#806349" : terrain===6 ? "#22494e" : terrain ? "#313b35" : "#161c19";
      paint.fillRect(x*pixel,y*pixel,pixel-1,pixel-1);
      if (!amount || !max) continue;
      paint.fillStyle = `rgba(${colors[layer].join(",")},${.3+.7*Math.sqrt(amount/max)})`;
      paint.fillRect(x*pixel,y*pixel,pixel-1,pixel-1);
    }
    const peak = cells.sort((a,b)=>b[1]-a[1])[0];
    const point = peak && dungeon.point(Number(peak[0]));
    const scale = {visits:"次",injuries:"点",deaths:"人"}[layer];
    setText("analysis-legend",point ? `本层峰值 ${max} ${scale} · (${Math.floor(point.x)+1}, ${Math.floor(point.y)%WORLD.stride+1})` : "本层无记录");
    if (analysisCell && (analysisCell.x>=width || analysisCell.y>=height)) analysisCell = null;
    if (!analysisCell && point) analysisCell = {x:Math.floor(point.x),y:Math.floor(point.y)%WORLD.stride};
    showAnalysisCell(analysisCell);
  }

  function showAnalysisCell(cell) {
    if (!analysisMap || !cell || !Number(analysisMap.tiles[cell.y*analysisMap.width+cell.x])) {
      setText("analysis-cell","");
      return;
    }
    analysisCell = cell;
    const {floor,values,layer} = analysisMap;
    const count = values[dungeon.cell(cell.x,cell.y+floor*WORLD.stride)] ?? 0;
    setText("analysis-cell",`格 (${cell.x+1}, ${cell.y+1}) · ${count} ${{visits:"次经过",injuries:"点伤害",deaths:"人死亡"}[layer]}`);
  }

  function openBattleAnalysis() {
    const report = dungeon.lastAnalysis;
    if (!report) return;
    setText("analysis-title",`第 ${report.day} 天 · 战斗分析`);
    el("analysis-wave").replaceChildren(new Option("全部波次","0"),
      ...report.waves.map(wave=>new Option(`第 ${wave.wave} 波`,wave.wave)));
    el("analysis-floor").replaceChildren(...report.layout.map((_,i)=>new Option(`第 ${i+1} 层`,i)));
    analysisCell = null;
    renderBattleAnalysis();
    el("battle-analysis").showModal();
  }

  function refreshLog() {
    const log = el("log");
    const oldScroll = log.scrollTop;
    log.replaceChildren();
    if (!dungeon.log.length) {
      const entry = document.createElement("li");
      entry.textContent = "布置地牢后，点击「开启探险」。";
      log.append(entry);
      return;
    }
    dungeon.log.slice(0, 35).forEach(item => {
      const line = document.createElement("li");
      const time = document.createElement("time");
      const description = document.createElement("span");
      time.textContent = stamp(item.at);
      description.className = item.type;
      description.textContent = item.text;
      line.append(time, description);
      log.append(line);
    });
    log.scrollTop = oldScroll;
  }

  function loadPortrait(group, key, name, slot) {
    const cacheKey = group + "/" + key;
    if (!portraits.has(cacheKey)) {
      portraits.set(cacheKey, new Promise(resolve => {
        const formats = ["png", "webp", "jpg", "jpeg"];
        function attempt() {
          const extension = formats.shift();
          if (!extension) { resolve(null); return; }
          const image = new Image();
          const path = "assets/portraits/" + cacheKey + "." + extension;
          image.onload = () => resolve(path);
          image.onerror = attempt;
          image.src = path;
        }
        attempt();
      }));
    }
    portraits.get(cacheKey).then(path => {
      if (!path || !slot.isConnected) return;
      const image = document.createElement("img");
      image.alt = name + "立绘";
      image.src = path;
      slot.append(image);
    });
  }

  function fillAttributes(container, values) {
    container.replaceChildren(...values.map(([label, value]) => {
      const wrapper = document.createElement("div");
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = label;
      dd.textContent = value;
      wrapper.append(dt, dd);
      return wrapper;
    }));
  }

  function profile(group, key, unit = null, variant = null) {
    const stats = group === "raiders" && variant ?
      dungeon.unitStats(group,key,variant.level,variant.opening) :
      group === "traps" ? dungeon.trapStats(key) : group === "monsters" || group === "raiders" ?
        dungeon.unitStats(group, key, unit?.level ?? (group === "raiders" ? dungeon.attraction().level : 1)) :
        DATA.groups[group][key];
    const fragment = document.createElement("div");
    fragment.className = "inspect-body";
    fragment.style.setProperty("--item", stats.color);
    const biographyKey = {jackVeteran:"jack",rolandKnight:"roland"}[key] ?? key;
    const biography = group === "raiders" && (ADVENTURERS.cards[key]?.biography ?? MAINLINE.biographies[biographyKey]);
    const header = document.createElement("div");
    header.className = "profile";
    const heading = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = stats.name;
    const role = document.createElement("p");
    role.className = "role";
    role.textContent = stats.role || DATA.groupNames[group];
    heading.append(title, role);
    const isUnit = group === "monsters" || group === "raiders";
    if (stats.hp && isUnit) {
      const picture = document.createElement("div");
      const dot = document.createElement("span");
      picture.className = "portrait";
      picture.setAttribute("aria-label", "2:3 立绘位置");
      dot.className = "portrait-dot";
      picture.append(dot);
      header.append(picture);
      loadPortrait(group, key, stats.name, picture);
    }
    header.append(heading);
    const description = document.createElement("p");
    description.className = "profile-description";
    description.textContent = stats.description ?? "";
    const attributes = document.createElement("dl");
    attributes.className = "attributes";
    const values = [];
    if (stats.hp && isUnit) {
      if (stats.level != null) values.push(["等级", variant?.opening ? "1（初次探险）" : stats.level]);
      if (stats.buildRole) values.push(["构筑",stats.buildRole]);
      if (stats.potions) values.push(["治疗药水",unit?.potions ?? stats.potions]);
      if (stats.scrolls?.length) values.push(["法术卷轴",(unit?.scrolls ?? stats.scrolls).map(id=>SPELLS.get(id).name).join("、") || "已用完"]);
      if (stats.special) values.push(["击杀回收",stats.bounty+" GP"]);
      const span = dungeon.unitSpan(stats);
      if (span > 1) values.push(["部署空间", span + "×" + span + " 格"]);
      if (group === "monsters" && stats.deployLimit != null) {
        values.push(["全地牢上限", `${dungeon.monsterDeployUsed(key)}/${stats.deployLimit} 只`]);
      }
      const hp = unit ? `${unit.hp}/${unit.maxHp}` : stats.hp;
      const initiative = ((stats.initiative ?? stats.dex) >= 0 ? "+" : "") + (stats.initiative ?? stats.dex);
      const armor = unit ? SPELL_RUNTIME.armor(dungeon,unit,stats.ac,stats.dex) :
        stats.abjurer ? Math.max(stats.ac,13+stats.dex+(stats.difficultyBonus ?? 0)) : stats.ac;
      values.push(["生命", stats.hpDice ? `${hp}（${stats.hpDice}）` : hp], ["AC", armor],
        ["命中", "+" + stats.toHit], ["伤害骰", DATA.notation(stats.dice)],
        ["射程", stats.throwRange ? `${stats.range} 尺触及 / ${stats.throwRange}/${stats.throwLong} 尺投掷` :
          (stats.longRange ? stats.range + "/" + stats.longRange : stats.range) + " 尺"],
        ["速度", stats.speed + " 尺"], ["先攻", unit ? `${unit.initiative}（${initiative}）` :
          stats.cr ? `${(stats.initiative ?? stats.dex) >= 0 ? "+" : ""}${stats.initiative ?? stats.dex}（${10 + (stats.initiative ?? stats.dex)}）` : initiative]);
      if (stats.damagePercent > 100) values.push(["伤害加成", "+" + (stats.damagePercent-100) + "%"]);
      if (unit?.deathSaves) {
        const { successes, failures, nextAt } = unit.deathSaves;
        const save = unit.hp > 0 ? `保留失败 ${failures}/3` :
          nextAt == null ? `稳定 · 保留失败 ${failures}/3` : `成功 ${successes}/3 · 失败 ${failures}/3`;
        values.push(["死亡豁免", save]);
      }
      if (unit?.hp > 0 && dungeon.prone(unit)) values.push(["状态", "伏地"]);
    if (unit?.restrainedUntil > dungeon.clock) values.push(["状态", unit.holdMode === "grappled" ? "受擒" : "束缚"]);
    if (unit?.poisonUntil > dungeon.clock) values.push(["状态", "中毒"]);
      if (stats.cr) values.push(["挑战等级", `CR ${stats.cr}（XP ${stats.xp} · PB +${stats.proficiency}）`]);
      if (stats.stealth) values.push(["技能", `隐匿 +${stats.stealth}${stats.sleight ? ` · 巧手 +${stats.sleight}` : ""}`]);
      if (stats.senses) values.push(["感官",stats.senses]);
      if (stats.languages) values.push(["语言",stats.languages]);
      if (stats.gear || stats.daggers) values.push(["装备", stats.gear ?? `匕首（${unit?.daggers ?? stats.daggers}）`]);
      if (stats.monsterSkills) values.push(["技能", stats.monsterSkills]);
      if (stats.monsterSenses) values.push(["感官", stats.monsterSenses]);
      if (stats.monsterLanguage) values.push(["语言", stats.monsterLanguage]);
      const speeds = [["游泳",stats.swim],["攀爬",stats.climb],["飞行",stats.fly],["掘穴",stats.burrow]]
        .filter(([,value]) => value).map(([name,value]) => name + " " + value + " 尺");
      if (speeds.length) values.push(["其他速度", speeds.join(" · ")]);
      if (stats.fireImmune) values.push(["伤害免疫", "火焰"]);
      if (stats.coldImmune) values.push(["伤害免疫", "寒冷"]);
      if (stats.poisonImmune) values.push(["伤害免疫","毒素"]);
      const resistances=[stats.physicalResist ? "钝击、穿刺、挥砍、黯蚀" : "",stats.fireResist ? "火焰" : "",stats.poisonResist ? "毒素" : ""].filter(Boolean);
      if (resistances.length) values.push(["伤害抗性",resistances.join("、")]);
      if (stats.regeneration) values.push(["再生","每轮恢复 "+stats.regeneration+" HP，受到火焰伤害后下一轮不生效"]);
      if (stats.undead) values.push(["治疗","常规治疗与治疗药水无效"]);
      if (stats.militaryMusic) values.push(["军乐激励","30 尺内队友命中、开锁及拆除机关 +1；失能或沉默时失效"]);
      if (stats.iceWalk) values.push(["冰上行走", "在冰雪上移动、攀爬无需检定，忽略冰雪困难地形"]);
      if (stats.powers) for (const power of stats.powers) values.push([power.name,
        [power.dice ? DATA.notation(power.dice) : "", power.dc ? "DC " + power.dc : "", power.recharge ? "充能 5–6" : power.once ? "1 次/日" : ""].filter(Boolean).join(" · ")]);
      if (stats.bonus) values.push(["附赠动作", stats.bonus]);
      if (stats.reaction) values.push(["反应", stats.reaction]);
      if (stats.altAttack) values.push(["远程射程", (stats.altAttack.longRange ?
        stats.altAttack.range + "/" + stats.altAttack.longRange : stats.altAttack.range) + " 尺"]);
      if (stats.spellDC) {
        values.push(["法术豁免", "DC " + stats.spellDC], ["随意施法", SPELLS.hex.illusion.name]);
        for (const key of ["blindness", "fire", "grease"]) {
          values.push([SPELLS.hex[key].name, unit?.hexUsed?.includes(key) ? "已用" : "1 次 / 日"]);
        }
      }
      if (stats.spellSaveDC != null) {
        values.push(["法术攻击", "+" + stats.spellAttackBonus], ["法术豁免", "DC " + stats.spellSaveDC]);
      }
      if (stats.damageType) values.push(["伤害类型", stats.damageType]);
      if (stats.door) values.push(["过门专长", stats.breaksDoor ? "破门" : "撬锁"]);
      if (stats.detect) values.push(["侦测机关", key === "kara" ? "察觉 +6" : stats.detect + "%"]);
      if (stats.disarm) values.push(["临场拆除机关", stats.fastHands ? "盗贼工具 +" +
        (stats.dex+stats.proficiency) : stats.disarm + "%"]);
      if (stats.lootSeconds) values.push(["取宝用时", stats.lootSeconds + " 秒"]);
      if (stats.mark) values.push(["猎人印记", "额外 1d6 力场"]);
      if (stats.sneak) values.push(["偷袭", `${Math.ceil(stats.level / 2)}d6`]);
      if (stats.smite) values.push(["圣疗储量", unit?.layPool ?? stats.level * 5],
        ["至圣斩", unit?.smiteUses ?? (stats.level >= 3 ? 4 : 3)]);
      if (stats.rage) values.push(["狂暴次数", unit?.rageUses ?? (stats.level >= 3 ? 3 : 2)]);
      if (stats.inspire) values.push(["吟游激励次数", unit?.inspirationUses ?? stats.cha]);
      if (stats.innate) values.push(["先天术法次数", unit?.innateUses ?? 2]);
      if (stats.sabotage) values.push(["破坏设施", "看见发报器后可攻击"]);
      if (unit?.tempHp) values.push(["临时生命", unit.tempHp]);
      if (stats.attacks > 1) values.push(["攻击次数", stats.attacks + " 次 / 轮"]);
    if (stats.heal && !stats.mainline) values.push(["治愈真言", DATA.notation(stats.heal)], ["剩余法术位",
        (unit?.healSlots ?? stats.healSlots).map((count, index) => `${index + 1}环:${count}`).join(" ")]);
      if (stats.slots && (stats.mainline || !stats.heal)) values.push(["法术位", (unit?.spellSlots ?? stats.slots)
        .map((count,index)=>`${index+1}环：${count}`).join(" · ")]);
      if (stats.sorcery) values.push(["术法点",unit?.sorceryPoints ?? stats.sorcery]);
      if (stats.mainline && stats.potions) values.push([stats.level >= 5 ? "高等治疗药水" : "治疗药水",
        `${unit?.potions ?? stats.potions} 瓶`]);
      if (unit?.arcaneWard != null) values.push(["防护结界",unit.arcaneWard + " HP"]);
      if (unit && dungeon.carried(unit)) values.push(["携带宝藏", dungeon.carried(unit)]);
      const attack = document.createElement("p");
      attack.className = "role";
      attack.textContent = stats.attack;
      heading.append(attack);
    } else if (group === "traps") {
      values.push(["组合包等级", ["Ⅰ","Ⅱ","Ⅲ"][stats.rank - 1]]);
      if (stats.dice[0]) values.push(["伤害骰", DATA.notation(stats.dice) +
        (stats.extraDice ? " ＋ " + DATA.notation(stats.extraDice) : "")]);
      if (stats.radius) values.push(["影响半径", stats.radius + " 格"]);
      if (stats.range) values.push(["射程", stats.range + " 尺"]);
      values.push(["重新装填", Number.isFinite(stats.cooldown) ? stats.cooldown + " 秒" : "下次探险"]);
      if (stats.save) values.push(["豁免", (stats.save === "dex" ? "敏捷" : "体质") + " DC " + stats.dc]);
      if (stats.escapeDC) values.push(["脱离检定", "运动 DC " + stats.escapeDC]);
      if (stats.turret) {
        const live = dungeon.raid && selection?.cell != null && dungeon.trapStates.find(trap => trap.cell === selection.cell && trap.type === key);
        values.push(["AC", stats.ac], ["生命", live ? live.hp + "/" + stats.hp : stats.hp]);
      }
      if (stats.toHit) values.push(["命中", "+" + stats.toHit]);
    }
    if (stats.cost) values.push(["造价", (group === "monsters" ? dungeon.recruitmentPrice(key) : stats.cost) +
      (key === "room" ? " 金币/格" : " 金币")]);
    fillAttributes(attributes, values);
    fragment.append(header, description);
    if (values.length) fragment.append(attributes);
    if (biography) {
      const story = document.createElement("section");
      const title = document.createElement("h4");
      title.textContent = biography[0];
      const origin = document.createElement("strong");
      origin.textContent = biography[1];
      const body = document.createElement("p");
      body.textContent = biography[2];
      story.append(title,origin,body);
      fragment.append(story);
    }
    if ((stats.mainline || stats.special && stats.biography) && stats.prepared) {
      const spells = document.createElement("p");
      spells.textContent = "准备法术　" + stats.prepared.map(id=>SPELLS.get(id)?.name ?? id).join("、");
      fragment.append(spells);
    }
    if (stats.abilityRows) {
      const table = document.createElement("table");
      table.className = "ability-table";
      table.setAttribute("aria-label", "属性和豁免");
      const heading = table.createTHead().insertRow();
      for (const label of ["属性", "数值", "调整", "豁免"]) {
        const cell = document.createElement("th");
        cell.scope = "col";
        cell.textContent = label;
        heading.append(cell);
      }
      const body = table.createTBody();
      for (const [name, score, modifier, save] of stats.abilityRows) {
        const row = body.insertRow();
        row.insertCell().textContent = name;
        row.insertCell().textContent = score;
        row.insertCell().textContent = modifier >= 0 ? "+" + modifier : modifier;
        row.insertCell().textContent = save >= 0 ? "+" + save : save;
      }
      fragment.append(table);
    }
    return fragment;
  }

  function roomInspector(root, room) {
    const title = document.createElement("h3");
    title.textContent = room.name;
    const summary = document.createElement("p");
    summary.className = "empty";
    summary.textContent = room.enclosed ? `已围合 · ${room.cells.length} 格 · ${room.doors.length} 道门` :
      room.openings.length ? `开放区域 · ${room.openings.length} 个通向外部的开口` : "已围墙，仍需一道通向外部的门";
    const details = document.createElement("p");
    details.className = "empty";
    const relays = dungeon.relaySites().filter(site => site.room === room).length;
    const capacity = dungeon.roomDeployment(room.cells[0]);
    const usage = `驻军 ${capacity.used}/${capacity.limit}（大2/巨4） · 炮台 ${capacity.turrets}/${capacity.turretLimit} · `;
    details.textContent = usage + (room.enclosed ? `守军在 ${DATA.alarmRange} 格内且彼此看得见时才传令 · 已启用发报器 ${relays}` :
      "用墙封住开口并留一道门，才会启用房间传令。");
    root.replaceChildren(title, summary, details);
    if (dungeon.raid) return;
    const form = document.createElement("form");
    form.className = "room-editor";
    const input = document.createElement("input");
    input.value = room.name;
    input.maxLength = 18;
    input.setAttribute("aria-label", "房间名称");
    const rename = document.createElement("button");
    rename.type = "submit";
    rename.textContent = "改名";
    form.append(input, rename);
    form.onsubmit = event => {
      event.preventDefault();
      const error = dungeon.editRoom(room.id, input.value);
      if (error) message(error);
    };
    const erase = document.createElement("button");
    erase.type = "button";
    erase.textContent = "取消划区";
    erase.onclick = () => {
      selection = null;
      dungeon.editRoom(room.id, null);
    };
    root.append(form, erase);
  }

  function placementGroup(entry) {
    if (DATA.monsters[entry.type]) return "monsters";
    return DATA.traps[entry.type] ? "traps" : "buildings";
  }

  function patrolGuard(cell) {
    if (dungeon.raid || cell == null || dungeon.entryProtected(cell)) return null;
    return dungeon.placements.find(guard => guard.cell === cell && DATA.monsters[guard.type]);
  }

  function refreshPatrolControls() {
    const guard = patrolGuard(patrolEdit?.cell ?? selection?.cell);
    const waypoints = patrolEdit?.points ?? guard?.patrol ?? [];
    const path = guard && dungeon.patrolPath(guard.cell, waypoints);
    patrolPreview = path?.length ? { waypoints, path } : null;
    const active = patrolPick || Boolean(patrolEdit);
    const button = el("guard-patrol");
    button.disabled = Boolean(dungeon.raid || dungeon.campaign?.collection);
    button.setAttribute("aria-pressed", active);
    button.textContent = guard && !active ? "编辑巡逻" : "巡逻";
    el("patrol-toolbar").hidden = !active;
    for (const id of ["patrol-save", "patrol-undo", "patrol-clear"]) el(id).hidden = !patrolEdit;
    el("patrol-undo").disabled = !waypoints.length;
    el("patrol-clear").disabled = !waypoints.length;
    if (patrolEdit && guard) {
      setText("patrol-status", `${DATA.monsters[guard.type].name} · 已设 ${waypoints.length} 点，点击地图添加途经点`);
    } else if (patrolPick) setText("patrol-status", "点击地图上的守军，编辑它的巡逻路线。");
  }

  function beginPatrol(guard) {
    patrolPick = !guard;
    patrolEdit = guard ? { cell: guard.cell, points: [...(guard.patrol ?? [])] } : null;
    selection = guard ? { group: "monsters", key: guard.type, cell: guard.cell } : null;
    tool = null;
    refresh();
    canvas.focus({ preventScroll: true });
  }

  function cancelPatrol() {
    patrolPick = false;
    patrolEdit = null;
    refresh();
  }

  function undoPatrolPoint() {
    patrolEdit.points.pop();
    refresh();
  }

  function mechanismOption(options,value) {
    const select = document.createElement("select");
    for (const [id,label] of options) select.add(new Option(label,id));
    select.value = value == null ? "" : String(value);
    return select;
  }

  function mechanismLabel(form,label,field) {
    const wrapper = document.createElement("label");
    wrapper.append(label,field);
    form.append(wrapper);
  }

  function mechanismButton(root,title,action,type = "button") {
    const button = document.createElement("button");
    button.type=type;
    button.textContent=title;
    if (action) button.onclick=action;
    root.append(button);
    return button;
  }

  function openLink(from,to,link = null) {
    const actions = MECHANISMS.actionsAt(dungeon,to);
    if (!actions?.length) { message("请选择门、陷阱、发报器或守军。"); return; }
    linkPick = null;
    linkDraft = {from,to,originalAction:link?.action};
    el("link-action").replaceChildren(...actions.map(action=>new Option(MECHANISMS.labels[action],action)));
    if (link) el("link-action").value=link.action;
    el("link-mode").value=link?.latch ? "latch" : "live";
    fillAttributes(el("link-endpoints"),[["触发器",MECHANISMS.label(dungeon,from)],["联动目标",MECHANISMS.label(dungeon,to)]]);
    updateLink(true);
    el("mechanism-link").showModal();
  }

  function updateLink(loadJoin = false) {
    if (!linkDraft) return;
    const action=el("link-action").value;
    if (loadJoin) el("link-join").value=dungeon.mechanisms.joins[MECHANISMS.stateKey(linkDraft.to,action)] ?? "or";
    const join=el("link-join").value==="and" ? "全部输入满足" : "任一输入满足";
    const duration=el("link-mode").value==="latch" ? "首次满足后维持至本次探险结束。" : "只在条件满足时生效。";
    setText("link-preview",join+"时，"+MECHANISMS.labels[action]+"「"+MECHANISMS.label(dungeon,linkDraft.to)+"」。"+duration);
  }

  function mechanismInspector(root,cell,unit) {
    if (unit?.faction==="monsters" && dungeon.raid?.mechanisms) {
      const smart = MECHANISMS.canOperate(dungeon, unit);
      if (!smart) {
        if (dungeon.placements.some(entry => ["lever", "holdLever"].includes(entry.type) ||
            (entry.type === "plate" && dungeon.raid.mechanisms.signals[entry.cell]?.weight))) {
          const note = document.createElement("small");
          note.textContent = "智力 5 及以下，无法主动操作拉杆/踏板。";
          root.append(note);
        }
      } else {
        for (const entry of dungeon.placements.filter(entry => ["lever", "holdLever"].includes(entry.type) &&
            WORLD.floorOf(entry.cell) === WORLD.floorOf(dungeon.cellAt(unit.x, unit.y)))) {
          const signal = dungeon.raid.mechanisms.signals[entry.cell];
          if (signal?.disabled) continue;
          const near = dungeon.distance(unit, dungeon.point(entry.cell)) <= 1.09 &&
            dungeon.sight(unit, dungeon.point(entry.cell), true);
          const held = signal?.holder === unit.id;
          mechanismButton(root, held ? "松开持续拉杆" :
              (near ? "操作" : "前往操作") + MECHANISMS.devices[entry.type].name, () => {
            if (near && MECHANISMS.operate(dungeon, unit, entry.cell)) {
              MECHANISMS.tick(dungeon); refresh(); autoSave();
            } else {
              const err = dungeon.commandGuard(unit.id, "lever", entry.cell);
              if (err) message(err);
              else { refresh(); autoSave(); }
            }
          });
        }
        for (const entry of dungeon.placements.filter(entry => entry.type === "plate" &&
            dungeon.raid.mechanisms.signals[entry.cell]?.weight &&
            WORLD.floorOf(entry.cell) === WORLD.floorOf(dungeon.cellAt(unit.x, unit.y)))) {
          const near = dungeon.distance(unit, dungeon.point(entry.cell)) <= 1.09 &&
            dungeon.sight(unit, dungeon.point(entry.cell), true);
          mechanismButton(root, near ? "移开踏板重物" : "前往移开踏板重物", () => {
            if (near && MECHANISMS.clearWeight(dungeon, unit, entry.cell)) {
              MECHANISMS.tick(dungeon); refresh(); autoSave();
            } else {
              const err = dungeon.commandGuard(unit.id, "clearWeight", entry.cell);
              if (err) message(err);
              else { refresh(); autoSave(); }
            }
          });
        }
      }
    }
    if (cell==null || MECHANISMS.isHidden(dungeon,cell)) return;
    const door=MECHANISMS.installed(dungeon,cell);
    const device=MECHANISMS.trigger(dungeon,cell);
    if (!door && !device) return;
    const specs=door && MECHANISMS.profile(dungeon,cell);
    if (specs) {
      const stats=document.createElement("dl");
      stats.className="attributes";
      const values=[["门状态",MECHANISMS.condition(dungeon,cell)],["护甲等级",specs.ac ?? "—"],
        ["门体",specs.solid ? "不可破坏" : (MECHANISMS.door(dungeon,cell)?.hp ?? specs.hp)+"/"+specs.hp],
        ["强行打开",specs.dc ? "DC "+specs.dc : "不可强开"]];
      const activity=MECHANISMS.doorActivity(dungeon,cell);
      if (activity) {
        values.unshift(["交互状态",activity.status]);
        if (activity.last) {
          const actor=dungeon.units.find(unit=>unit.id===activity.last.actor);
          const name=actor ? DATA.groups[actor.faction][actor.type].name+" · " : "";
          values.splice(1,0,["上次动作",name+activity.last.action+" · "+activity.last.result]);
        }
      }
      fillAttributes(stats,values);
      root.append(stats);
    }
    if (device && dungeon.raid) {
      const status=document.createElement("small");
      const signal = dungeon.raid.mechanisms?.signals[cell];
      status.textContent=(signal?.on ? "已触发" : "未触发") + (signal?.weight ? " · 压有重物" : "");
      root.append(status);
    }
    if (dungeon.raid || dungeon.campaign?.collection) return;
    const form=document.createElement("form");
    form.className="mechanism-fields";
    const values={};
    if (door) {
      if (!specs.solid) {
        values.lock=mechanismOption([["","无锁"],["mundane","普通锁 · 5 GP"],
          ...(MECHANISMS.available(dungeon,{pack:"magic"}) ? [["arcane","秘法锁 · 25 GP"]] : [])],door.lock ?? "");
        mechanismLabel(form,"门锁",values.lock);
        if (MECHANISMS.available(dungeon,{pack:"magic"})) {
          values.hidden=document.createElement("input");
          values.hidden.type="checkbox";
          values.hidden.checked=Boolean(door.hidden);
          mechanismLabel(form,"隐藏 · 10 GP",values.hidden);
        }
      }
      values.open=document.createElement("input");
      values.open.type="checkbox";
      values.open.checked=Boolean(door.open);
      mechanismLabel(form,"初始开启",values.open);
      form.onsubmit=event=>{
        event.preventDefault();
        const error=MECHANISMS.configure(dungeon,cell,{lock:values.lock?.value ?? "",hidden:values.hidden?.checked,open:values.open.checked});
        if (error) message(error);
      };
    } else {
      if (["plate","roomSensor"].includes(device.type)) {
        values.faction=mechanismOption([["raiders","冒险者"],["monsters","怪物"],["all","所有单位"]],device.faction);
        mechanismLabel(form,"触发阵营",values.faction);
      }
      if (["killSensor","roomSensor"].includes(device.type)) {
        values.room=mechanismOption([["","未绑定"],...dungeon.rooms.map(room=>[room.id,room.name])],device.room);
        mechanismLabel(form,"绑定房间",values.room);
      }
      if (device.type==="killSensor") {
        values.guard=mechanismOption([["","房间内初始守军"],...dungeon.placements.filter(entry=>DATA.monsters[entry.type])
          .map(entry=>[entry.cell,MECHANISMS.label(dungeon,entry.cell)])],device.guard);
        mechanismLabel(form,"绑定守军",values.guard);
      }
      if (device.type==="roomSensor") {
        values.count=document.createElement("input");
        Object.assign(values.count,{type:"number",min:1,max:12,value:device.count,required:true});
        mechanismLabel(form,"触发人数",values.count);
      }
      if (device.type==="plate") {
        values.sticky=document.createElement("input");
        values.sticky.type="checkbox";
        values.sticky.checked=Boolean(device.sticky);
        mechanismLabel(form,"踩中后持续生效",values.sticky);
      }
      form.onsubmit=event=>{
        event.preventDefault();
        const error=MECHANISMS.configure(dungeon,cell,{faction:values.faction?.value ?? "raiders",
          count:Number(values.count?.value ?? 1), room:values.room?.value ? Number(values.room.value) : null,
          guard:values.guard?.value ? Number(values.guard.value) : null, sticky:values.sticky?.checked});
        if (error) message(error);
      };
    }
    if (form.childElementCount) { mechanismButton(form,"保存属性",null,"submit"); root.append(form); }
    if (device) mechanismButton(root,"添加联动",()=>{
      linkPick=cell;
      tool=orderPick=null;
      message("请选择联动目标；Esc 取消。");
    });
    for (const link of dungeon.mechanisms.links.filter(link=>link.from===cell || link.to===cell)) {
      const row=document.createElement("div");
      row.className="mechanism-link-row";
      const detail=document.createElement("small");
      const other=link.from===cell ? link.to : link.from;
      detail.textContent=MECHANISMS.labels[link.action]+" · "+MECHANISMS.label(dungeon,other)+
        " · "+(dungeon.mechanisms.joins[MECHANISMS.stateKey(link.to,link.action)]==="and" ? "AND" : "OR")+
        (link.latch ? " · 保持" : "");
      row.append(detail);
      mechanismButton(row,"编辑",()=>openLink(link.from,link.to,link));
      mechanismButton(row,"移除",()=>MECHANISMS.link(dungeon,link,
        dungeon.mechanisms.joins[MECHANISMS.stateKey(link.to,link.action)] ?? "or",true));
      root.append(row);
    }
  }

  function familiarInspector(root,owner) {
    const pet=owner.familiar;
    const body=document.createElement("div");
    body.className="inspect-body";
    body.style.setProperty("--item","#cdb8e8");
    const title=document.createElement("h3");
    title.textContent="魔宠";
    const stats=document.createElement("dl");
    stats.className="attributes";
    const job=pet.hp>0 && owner.hp>0 ? pet.job : null;
    const status=pet.hp<=0 ? "已失去" : owner.hp<=0 ? "主人无法指挥" : owner.awaitingParty ? "待命" :
      ({trap:"前往触发机关",lever:"前往操作拉杆",hold:"持续拉住机关"})[job?.kind] ?? "跟随主人";
    const values=[["生命",Math.max(0,pet.hp)+"/1"],["主人",DATA.raiders[owner.type].name],["状态",status]];
    const cell=dungeon.cellAt(pet.x,pet.y);
    if (pet.hp>0 && cell>=0) values.push(["位置",MECHANISMS.label(dungeon,cell)]);
    if (job?.cell!=null) values.push(["当前目标",MECHANISMS.label(dungeon,job.cell)]);
    if (job?.gate!=null) values.push(["联动目标",MECHANISMS.label(dungeon,job.gate)]);
    fillAttributes(stats,values);
    const actions=document.createElement("div");
    actions.className="inspect-actions";
    mechanismButton(actions,"查看主人",()=>{
      selection={group:"raiders",key:owner.type,id:owner.id};
      refreshInspector();
    });
    if (dungeon.raid && pet.hp > 0 && selectedGuards().length) {
      mechanismButton(actions,"集火魔宠",()=>issueBattleOrder("focusFamiliar",owner.id));
    }
    body.append(title,stats,actions);
    root.replaceChildren(body);
  }

  function unitMechanismInspector(root,unit) {
    if (!unit || !dungeon.raid) return;
    const actions=document.createElement("div");
    actions.className="inspect-actions";
    if (unit.familiar) mechanismButton(actions,"查看魔宠",()=>{
      selection={group:"familiar",id:unit.id};
      refreshInspector();
    });
    const recent=unit.doorAction;
    const action=recent?.wave===dungeon.raid.number && dungeon.clock-recent.at<=DATA.round ? recent : null;
    if (action) {
      const stats=document.createElement("dl");
      stats.className="attributes";
      fillAttributes(stats,[["最近机关动作",action.action+" · "+action.result]]);
      root.prepend(stats);
    }
    const cell=action?.cell ?? dungeon.cellAt(unit.x,unit.y);
    if (dungeon.tiles[cell]===2 && !MECHANISMS.isHidden(dungeon,cell)) {
      const door=MECHANISMS.installed(dungeon,cell);
      mechanismButton(actions,"查看"+MECHANISMS.doors[door.type].name,()=>{
        selection={group:"buildings",key:door.type,cell};
        refreshInspector();
      });
    }
    if (actions.childElementCount) root.prepend(actions);
  }

  function refreshInspector() {
    refreshPatrolControls();
    refreshBattleOrders();
    const root = el("inspector");
    if (selection?.roomId) {
      const room = dungeon.rooms.find(room => room.id === selection.roomId);
      if (room) { roomInspector(root, room); return; }
      selection = null;
    }
    if (!selection) {
      const hint = document.createElement("p");
      hint.className = "empty";
      hint.textContent = "点击单位、机关或宝库查看面板。建造时可长按拖动布置。";
      root.replaceChildren(hint);
      return;
    }
    const { group, key, id, ids, cell } = selection;
    const placement = dungeon.placements.find(entry => entry.cell === cell);
    const unit = id ? dungeon.units.find(unit => unit.id === id) : null;
    if (group === "monsters" && ids?.length) {
      const guards = selectedGuards();
      if (!guards.length) { selection = null; refreshInspector(); return; }
      if (guards.length === 1) {
        selection = { group: "monsters", key: guards[0].type, id: guards[0].id };
        refreshInspector();
        return;
      }
      const body = document.createElement("div");
      body.className = "inspect-body";
      body.style.setProperty("--item", "#d9c293");
      const title = document.createElement("h3");
      title.textContent = `已框选 ${guards.length} 名守军`;
      const hint = document.createElement("p");
      hint.className = "empty";
      hint.textContent = "左键拖框冒险者、点「集火/移动」或直接右键目标，可集体下令。";
      const list = document.createElement("div");
      list.className = "inspect-actions";
      const orderNames = { move: "移动", focus: "集火", focusFamiliar: "打魔宠", hold: "坚守", lever: "拉杆", clearWeight: "移重物" };
      for (const guard of guards) {
        const btn = document.createElement("button");
        btn.type = "button";
        const tag = orderNames[guard.battleOrder?.kind] ?? "自动";
        btn.textContent = `${DATA.monsters[guard.type].name} (${guard.hp}/${guard.maxHp}) · ${tag}`;
        btn.onclick = () => {
          selection = { group: "monsters", key: guard.type, id: guard.id };
          refreshInspector();
        };
        list.append(btn);
      }
      body.append(title, hint, list);
      root.replaceChildren(body);
      return;
    }
    if (group==="familiar") {
      if (unit?.familiar) familiarInspector(root,unit);
      else { selection=null; refreshInspector(); }
      return;
    }
    root.replaceChildren(profile(group, key, unit));
    if (patrolEdit) return;
    unitMechanismInspector(root,unit);
    mechanismInspector(root,cell,unit);
    if (!dungeon.raid && dungeon.tiles[cell] === 2) {
      const doorKey = MECHANISMS.installed(dungeon, cell).type;
      const actions = document.createElement("div");
      actions.className = "inspect-actions";
      const rotate = document.createElement("button");
      rotate.type = "button";
      rotate.textContent = "旋转门 90°";
      rotate.onclick = () => {
        doorDirections.set(cell, !doorIsHorizontal(cell));
        audio.play("confirm");
        autoSave();
      };
      const move = document.createElement("button");
      move.type = "button";
      move.textContent = "移动";
      move.onclick = () => {
        tool = { group: "buildings", key: doorKey, source: cell, moving: true };
        message("请选择要移动到的空地板。");
        refresh();
      };
      const sell = document.createElement("button");
      sell.type = "button";
      sell.textContent = "出售";
      sell.onclick = () => {
        const error = dungeon.change("sellDoor", cell);
        if (error) message(error);
        else { doorDirections.delete(cell); selection = null; tool = null; refresh(); }
      };
      actions.append(rotate, move, sell);
      root.append(actions);
    }
    if (!dungeon.raid && (group === "monsters" || group === "traps") && cell != null && dungeon.entryProtected(cell)) {
      const warning = document.createElement("p");
      warning.className = "empty";
      warning.textContent = "旧存档中的禁区布置。移出禁区后才能在探险中启用。";
      root.append(warning);
    }
    const vault = key === "vault" ? dungeon.vaultAt(cell) : null;
    if (vault) {
      const value = document.createElement("dl");
      value.className = "attributes";
      fillAttributes(value, [["库存宝藏价值", vault.value]]);
      root.append(value);
    }
    if (key === "relay" || placement?.relief) {
      const hint = document.createElement("p");
      hint.className = "empty";
      hint.textContent = key === "relay" ?
        (dungeon.raid?.disabledRelays?.includes(cell) ? "已被击停，本轮无法发报。" :
          dungeon.closedRoomAt(cell) ? "已接入这间房的警报线路。" : "所在区域未围合，发报器离线。") :
        "应急布防，拆除无退款。";
      root.append(hint);
    }
    if (!dungeon.raid && placement && DATA.monsters[placement.type]) addGuardOrders(root, placement);
    if (!dungeon.raid && key === "stair" && cell != null) {
      const pairIndex = dungeon.progress.stairs.findIndex(pair => pair.includes(cell));
      if (pairIndex >= 0) {
        const lower = dungeon.progress.stairs[pairIndex][1] === cell;
        const info = document.createElement("dl");
        info.className = "attributes";
        fillAttributes(info, [
          ["类型", lower ? `上行楼梯（⇩ 返回第 ${pairIndex + 1} 层）` : `下行楼梯（⇧ 前往第 ${pairIndex + 2} 层）`],
          ["连通楼层", `第 ${pairIndex + 1} 层 ↔ 第 ${pairIndex + 2} 层`]
        ]);
        const actions = document.createElement("div");
        actions.className = "inspect-actions";
        const move = document.createElement("button");
        move.type = "button";
        move.textContent = "移动楼梯";
        move.onclick = () => {
          tool = { group: "buildings", key: "stair", source: cell, moving: true };
          message("请在本层选择空地板调整楼梯位置（也可长按楼梯直接拖动）。");
          refresh();
        };
        actions.append(move);
        root.append(info, actions);
      }
    }
    if (!dungeon.raid && cell != null && (vault || placement)) {
      const isNeedle = placement?.type === "needle";
      const moveGroup = isNeedle ? "traps" : group;
      const moveKey = isNeedle ? "needle" : key;
      const actions = document.createElement("div");
      actions.className = "inspect-actions";
      const move = document.createElement("button");
      move.type = "button";
      move.textContent = vault ? "免费搬迁" : isNeedle ? "移动毒针" : "移动";
      move.onclick = () => {
        tool = { group: moveGroup, key: moveKey, source: cell, moving:true };
        message("可切换到已开放楼层，再选目标格。跨层搬动守军会清除原楼层指令和巡逻路线。");
        refresh();
      };
      const sell = document.createElement("button");
      sell.type = "button";
      sell.textContent = isNeedle ? "拆出毒针" : placement?.gift ? "收回赠礼" : placement?.relief ? "拆除" : "出售";
      sell.onclick = () => {
        const error = dungeon.change("sell", cell);
        if (error) message(error);
        else { selection = null; tool = null; refresh(); }
      };
      actions.append(move);
      if (vault) {
        const hoard = document.createElement("button");
        hoard.type = "button";
        hoard.textContent = "添置宝物 · 30 GP";
        hoard.onclick = () => purchase("hoard", cell);
        if (dungeon.attractionValue >= DATA.tiers.at(-1).min) {
          const notice = document.createElement("p");
          notice.className = "empty";
          notice.textContent = "已达最高探险档位。继续添置只增加库存宝藏。";
          root.append(notice);
        }
        const withdraw = document.createElement("button");
        withdraw.type = "button";
        withdraw.textContent = "取出金币";
        withdraw.disabled = !vault.value || Boolean(dungeon.campaign?.collection);
        withdraw.onclick = () => {
          withdrawCell = cell;
          const amount = el("vault-withdraw-amount");
          amount.max = vault.value;
          amount.value = Math.min(vault.value, DATA.buildings.hoard.value);
          setText("vault-withdraw-hint", `这座宝库可取出 ${vault.value} GP。每取出 1 GP，宝藏价值降低 1 点。`);
          el("vault-withdraw-error").hidden = true;
          el("vault-withdraw").showModal();
          amount.select();
        };
        actions.append(hoard, withdraw);
      }
      if (!vault || vault.value === 0) actions.append(sell);
      root.append(actions);
    }
  }

  function showDiscovery() {
    const dialog = el("discovery");
    const entry = discoveries[0];
    if (!activeSlot || !entry || dungeon.campaign?.mainline.scenes.length || (anyDialogOpen() && !dialog.open)) return;
    const unit = dungeon.units.find(unit => unit.id === entry.id && unit.type === entry.type && unit.faction === entry.group);
    const variant = entry.group === "raiders" && Number.isInteger(entry.level) ? entry : null;
    el("discovery-body").replaceChildren(profile(entry.group, entry.type, unit, variant));
    setText("discovery-count", discoveries.length > 1 ? `待查看 ${discoveries.length}` : "已收录图鉴");
    setText("discovery-next", discoveries.length > 1 ? "下一条" : "继续");
    if (!dialog.open) dialog.showModal();
  }

  function refreshCodex() {
    const tabs = el("codex-tabs");
    const list = el("codex-list");
    const detail = el("codex-detail");
    const entries = Object.keys(DATA.groups[codexGroup]);
    const unlocked = (group, key) => group !== "monsters" && group !== "raiders" ||
      known.has(group + "." + key);
    tabs.replaceChildren();
    list.replaceChildren();
    for (const [group, title] of Object.entries(DATA.groupNames)) {
      const button = document.createElement("button");
      button.type = "button";
      const keys = Object.keys(DATA.groups[group]);
      const count = keys.filter(key => unlocked(group, key)).length;
      button.textContent = `${title} ${count}/${keys.length}`;
      button.setAttribute("aria-pressed", group === codexGroup);
      button.onclick = () => { codexGroup = group; codexItem = codexVariant = null; refreshCodex(); };
      tabs.append(button);
    }
    codexItem ||= entries.find(key => unlocked(codexGroup, key)) || entries[0];
    for (const key of entries) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = unlocked(codexGroup, key) ? DATA.groups[codexGroup][key].name : "？ " + unknown;
      button.setAttribute("aria-pressed", key === codexItem);
      button.onclick = () => { codexItem = key; codexVariant = null; refreshCodex(); };
      list.append(button);
    }
    const variants = codexGroup === "raiders" ? seenRaiders.filter(entry => entry.type === codexItem)
      .sort((a,b) => a.level - b.level || Number(b.opening) - Number(a.opening)) : [];
    if (unlocked(codexGroup, codexItem) && codexGroup !== "raiders") {
      detail.replaceChildren(profile(codexGroup, codexItem));
    } else if (variants.length) {
      const levels = document.createElement("div");
      levels.className = "codex-tabs";
      levels.setAttribute("aria-label","已遭遇的等级");
      if (!variants.includes(codexVariant)) codexVariant = variants[0];
      for (const variant of variants) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = variant.opening ? "初次探险 · 1 级" : variant.level + " 级";
        button.setAttribute("aria-pressed",variant === codexVariant);
        button.onclick = () => { codexVariant = variant; refreshCodex(); };
        levels.append(button);
      }
      detail.replaceChildren(levels,profile(codexGroup,codexItem,null,codexVariant));
    } else {
      const hint = document.createElement("p");
      hint.className = "empty";
      hint.textContent = unlocked(codexGroup,codexItem) ?
        "旧档只保留了已遭遇的职业。再次遇到后将记录当次等级的面板。" :
        "该单位首次在探险中出现时，会解锁它的介绍与面板。";
      detail.replaceChildren(hint);
    }
  }

  function changeDungeon(snapshot) {
    dungeon = new Dungeon(event, sandbox, snapshot);
    if (!dungeon.raid) dungeon.updateGazette();
    doorDirections.clear();
    floorView = 0;
    orderPick = null;
    battleOrderPick = null;
    boxAttackPick = false;
    keyCell = DATA.entrance;
    buildTab = dungeon.openingDay ? "intro" : "monsters";
    patrolPick = false;
    patrolEdit = null;
    selection = null;
    tool = null;
    paused = false;
    roundStats = false;
    resize();
    if (!dungeon.raid && dungeon.followupLevel) dungeon.startRaid();
    refresh();
    showDiscovery();
  }

  function purchase(key, cell, source = null) {
    const hadDoorDir = source != null && MECHANISMS.doors[key] && doorDirections.has(source);
    const oldDir = hadDoorDir ? doorDirections.get(source) : null;
    const error = dungeon.change(key, cell, source);
    if (error) { message(error); return false; }
    if (hadDoorDir) {
      doorDirections.set(cell, oldDir);
      doorDirections.delete(source);
    }
    if ((key === "sell" || key === "sellDoor") && dungeon.tiles[cell] !== 2) doorDirections.delete(cell);
    audio.play(source == null || key === "room" ? "build" : "move");
    if (key === "hoard") message("该宝库价值 +" + DATA.buildings.hoard.value +
      (dungeon.attractionValue >= DATA.tiers.at(-1).min ? " · 已达最高来敌档位" : ""));
    return true;
  }

  function movable(cell) {
    if (dungeon.stairAt(cell) != null) return { group: "buildings", key: "stair", cell };
    if (dungeon.vaultAt(cell)) return { group: "buildings", key: "vault", cell };
    const spot = dungeon.occupant(cell);
    if (spot && spot.type !== "needle") return { group: placementGroup(spot), key: spot.type, cell:spot.cell };
    if (dungeon.tiles[cell] === 2) return { group: "buildings", key: MECHANISMS.installed(dungeon, cell).type, cell };
    if (spot) return { group: placementGroup(spot), key: spot.type, cell:spot.cell };
    return null;
  }

  function selectedGuards() {
    if (!dungeon.raid || selection?.group !== "monsters") return [];
    const ids = selection.ids ?? (selection.id != null ? [selection.id] : []);
    return ids.map(id => dungeon.units.find(unit => unit.id === id && unit.hp > 0)).filter(Boolean);
  }

  function selectedGuard() {
    return selectedGuards()[0] ?? null;
  }

  function unitsInBox(faction, start, end) {
    const left = Math.min(start.x, end.x);
    const right = Math.max(start.x, end.x);
    const top = Math.min(start.y, end.y);
    const bottom = Math.max(start.y, end.y);
    return dungeon.units.filter(unit => {
      if (unit.faction !== faction || unit.hp <= 0 || WORLD.rowFloor(unit.y) !== floorView) return false;
      const span = dungeon.unitSpan(DATA.groups[unit.faction][unit.type]);
      return unit.x + span - 0.65 >= left && unit.x - 0.35 <= right &&
        unit.y + span - 0.65 >= top && unit.y - 0.35 <= bottom;
    });
  }

  function refreshBattleOrders() {
    const guards = selectedGuards();
    const guard = guards[0] ?? null;
    el("battle-orders").hidden = !guards.length;
    if (!dungeon.raid) boxAttackPick = false;
    if (!guards.length) {
      battleOrderPick = null;
      if (el("box-attack")) el("box-attack").setAttribute("aria-pressed", Boolean(boxAttackPick));
      return;
    }
    const labels = {move:"移动，到达后守住目标格",focus:"集火",focusFamiliar:"追击敌方魔宠",
      lever:"前往操作拉杆",clearWeight:"前往移开踏板重物",hold:"原地坚守",auto:"自动战斗"};
    setText("battle-order-status",
      battleOrderPick === "move" ? "点击目标格，Esc 取消。" :
      battleOrderPick === "focus" ? "点击或拖框要集火的冒险者，Esc 取消。" :
      guards.length > 1 ? `已框选 ${guards.length} 名守军 · 可拖框/点击「集火」或右键目标` :
        labels[guard.battleOrder?.kind ?? "auto"]);
    for (const button of el("battle-orders").querySelectorAll("[data-battle-order]")) {
      const pressed = guards.length === 1 ? (battleOrderPick ?? guard.battleOrder?.kind ?? "auto") : battleOrderPick;
      button.setAttribute("aria-pressed", button.dataset.battleOrder === pressed);
    }
    if (el("box-attack")) el("box-attack").setAttribute("aria-pressed", Boolean(boxAttackPick || battleOrderPick === "focus"));
  }

  function issueBattleOrder(kind, target = null) {
    const guards = selectedGuards();
    if (!guards.length) return;
    let ok = 0;
    let lastError = null;
    for (const guard of guards) {
      const error = dungeon.commandGuard(guard.id, kind, target);
      if (!error) ok++;
      else lastError = error;
    }
    battleOrderPick = null;
    boxAttackPick = false;
    refreshBattleOrders();
    if (!ok) { message(lastError); return; }
    refreshInspector();
    autoSave();
    audio.play("confirm");
  }

  function issueBoxFocus(guards, enemies, kind = "focus") {
    if (!guards.length || !enemies.length) return;
    let ok = 0;
    let lastError = null;
    for (const guard of guards) {
      const target = enemies.slice().sort((a, b) => dungeon.distance(guard, a) - dungeon.distance(guard, b))[0];
      const error = dungeon.commandGuard(guard.id, kind, kind === "focusFamiliar" ? target.ownerId : target.id);
      if (!error) ok++;
      else lastError = error;
    }
    battleOrderPick = null;
    boxAttackPick = false;
    refreshBattleOrders();
    if (!ok) { message(lastError); return; }
    refreshInspector();
    autoSave();
    audio.play("confirm");
    message(`已下令 ${ok} 名守军${kind === "focusFamiliar" ? "攻击魔宠" : "攻击框选目标"}。`);
  }

  function unitAtPointer(cell, point) {
    const closest = (a,b)=>dungeon.distance(a,point)-dungeon.distance(b,point);
    return dungeon.units.filter(unit=>unit.hp>0 && (dungeon.distance(unit,point)<.46 ||
      dungeon.footprint(dungeon.cellAt(unit.x,unit.y),dungeon.unitSpan(DATA.groups[unit.faction][unit.type])).includes(cell)))
      .sort(closest)[0] ??
      dungeon.units.filter(unit=>dungeon.downed(unit) && dungeon.distance(unit,point)<.46).sort(closest)[0];
  }

  function selectCell(cell, worldPoint = dungeon.point(cell)) {
    if (cell < 0 || cell >= dungeon.tiles.length || WORLD.floorOf(cell) !== floorView) return;
    if (linkPick!=null && !dungeon.raid) { openLink(linkPick,cell); return; }
    if (battleOrderPick) {
      if (battleOrderPick === "focus") {
        const petOwner = dungeon.units.find(unit => unit.hp > 0 && unit.familiar?.hp > 0 &&
          unit.familiar.job && dungeon.distance(unit.familiar, worldPoint) < 0.25);
        if (petOwner) {
          issueBattleOrder("focusFamiliar", petOwner.id);
          return;
        }
      }
      issueBattleOrder(battleOrderPick,battleOrderPick === "move" ? cell : unitAtPointer(cell,worldPoint)?.id);
      return;
    }
    if (orderPick) {
      const error = dungeon.setGuardOrder(orderPick.cell, orderPick.kind, cell);
      if (error) { message(error); return; }
      orderPick = null;
      refresh();
      return;
    }
    if (patrolPick && !dungeon.raid) {
      const guard = patrolGuard(cell);
      if (guard) beginPatrol(guard);
      else message("请选择已经部署且位于禁区外的守军。");
      return;
    }
    if (patrolEdit && !dungeon.raid) {
      const points = [...patrolEdit.points, cell];
      if (!dungeon.patrolPath(patrolEdit.cell, points)) {
        message("请选择尚未使用且可达的格子，路线不能通过入口禁区。");
        return;
      }
      patrolEdit.points = points;
      refresh();
      return;
    }
    const entry = dungeon.occupant(cell);
    if (tool && !dungeon.raid) {
      if ((tool.key === "room" || tool.key === "plan") && tool.source == null) {
        tool.source = cell;
        message("选择对角格，确认房间范围。");
        return;
      }
      const freeRecruit = tool.key === CAMPAIGN.rewardMonster && tool.source == null && dungeon.giftRemaining(tool.key);
      if (purchase(tool.key, cell, tool.source ?? null)) {
        if (tool.key === "room" || tool.key === "plan") {
          const room = dungeon.roomAt(cell) || dungeon.rooms.at(-1);
          selection = room && { roomId: room.id, cell };
          delete tool.source;
          refresh();
          if (tool.key === "plan") message(room?.enclosed ? "房间已围合，传令可用。" : "已划区，围墙并加门后可传令。");
        } else if (tool.key === "relief" || freeRecruit) {
          selection = freeRecruit ? { group: "monsters", key: CAMPAIGN.rewardMonster, cell } :
            { group: "traps", key: "arrows", cell };
          tool = null;
          refresh();
        } else if (tool.key === "hoard") {
          selection = { group: "buildings", key: "vault", cell };
          refresh();
        } else if (tool.source != null) {
          selection = { group: tool.group, key: tool.key, cell };
          tool = null;
          refresh();
        }
      }
      return;
    }
    const petOwner=dungeon.units.find(unit=>unit.hp>0 && unit.familiar?.hp>0 &&
      unit.familiar.job && dungeon.distance(unit.familiar,worldPoint)<.2);
    const clicked = petOwner ? null : unitAtPointer(cell,worldPoint);
    if (petOwner) selection={group:"familiar",id:petOwner.id};
    else if (clicked) {
      selection = { group: clicked.faction, key: clicked.type, id: clicked.id };
      if (boxAttackPick && clicked.faction === "monsters" && clicked.hp > 0) {
        battleOrderPick = "focus";
        message("已选中守军，请点击或拖框要攻击的冒险者。");
      } else if (boxAttackPick && clicked.faction === "raiders") {
        boxAttackPick = false;
      }
    }
    else if (dungeon.tiles[cell] === 2 && !MECHANISMS.isHidden(dungeon,cell)) {
      selection = {group:"buildings",key:MECHANISMS.installed(dungeon,cell).type,cell};
    } else if (entry && (!dungeon.raid || DATA.traps[entry.type] || entry.type === "relay" || MECHANISMS.devices[entry.type])) {
      selection = { group: placementGroup(entry), key: entry.type, cell:entry.cell };
    } else if (dungeon.vaultAt(cell)) selection = { group: "buildings", key: "vault", cell };
    else if (dungeon.stairAt(cell) != null) selection = { group: "buildings", key: "stair", cell };
    else if (cell === DATA.entrance) {
      selection = null;
      message("冒险队从这里进出。入口周围 4 格内禁止布置怪物和机关，双方都在这里停火。");
    } else {
      const room = dungeon.roomAt(cell);
      selection = dungeon.tiles[cell] === 6 ? {group:"buildings",key:"water",cell} : room ? { roomId: room.id, cell } :
        { group: "buildings", key: dungeon.tiles[cell] ? "floor" : "wall", cell };
    }
    refreshInspector();
    el("inspect-clear").hidden = !selection;
  }

  function resize() {
    const frame = el("canvas-frame").getBoundingClientRect();
    const ratio = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(frame.width * ratio);
    canvas.height = Math.round(frame.height * ratio);
    const [cols, rows] = dungeon.dimensions(floorView);
    const tile = Math.min((frame.width - 36) / cols, (frame.height - 31) / rows);
    view = {
      ratio, width: frame.width, height: frame.height, tile,
      left: (frame.width - cols * tile) / 2,
      top: (frame.height - rows * tile) / 2
    };
  }

  function pointerWorld(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left - view.left) / view.tile,
      y: (event.clientY - rect.top - view.top) / view.tile + floorView * WORLD.stride };
  }

  function circle(x, y, radius, color, outline = null, lineWidth = 0.06) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    if (color) { ctx.fillStyle = color; ctx.fill(); }
    if (outline) { ctx.lineWidth = lineWidth; ctx.strokeStyle = outline; ctx.stroke(); }
  }

  function tileLabel(x, y, label, color) {
    const tile = view.tile;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1 / tile, 1 / tile);
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `${Math.max(8, tile * 0.39)}px "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif`;
    ctx.fillText(label, 0, 0);
    ctx.restore();
  }

  function doorIsHorizontal(cell) {
    if (doorDirections.has(cell)) return doorDirections.get(cell);
    const { x, y } = dungeon.point(cell);
    const open = (dx, dy) => Number(Boolean(dungeon.tiles[dungeon.cellAt(x + dx, y + dy)]));
    return open(-1, 0) + open(1, 0) > open(0, -1) + open(0, 1);
  }

  function drawTiles() {
    ctx.fillStyle = "#1b231c";
    const [cols, rows] = dungeon.dimensions(floorView);
    const offset = floorView * WORLD.stride;
    ctx.fillRect(0, offset, cols, rows);
    for (let row = 0; row < rows; row++) for (let x = 0; x < cols; x++) {
      const y = row + offset;
      const i = dungeon.cell(x, y);
      const setup = dungeon.tiles[i] === 2 ? MECHANISMS.installed(dungeon,i) : null;
      const tile = MECHANISMS.isHidden(dungeon,i) ? 0 : dungeon.tiles[i];
      const variant = (x * 19 + y * 13 + x * y * 7) % 5;
      if (!tile) {
        ctx.fillStyle = ["#1b221d", "#1d251f", "#202922", "#202822", "#1e261f"][variant];
        ctx.fillRect(x + 0.016, y + 0.016, 0.968, 0.968);
        ctx.fillStyle = variant < 3 ? "#273129" : "#151c16";
        ctx.fillRect(x + 0.13, y + 0.11 + variant * 0.12, 0.2 + 0.06 * variant, 0.027);
      } else {
        ctx.fillStyle = ["#2b3930", "#2d3b32", "#2f3d34", "#304035", "#2d3c33"][variant];
        ctx.fillRect(x, y, 1, 1);
        ctx.strokeStyle = "#34463a";
        ctx.lineWidth = 0.025;
        ctx.strokeRect(x + 0.015, y + 0.015, 0.97, 0.97);
        ctx.strokeStyle = "#5c6e5a";
        ctx.lineWidth = 0.048;
        ctx.beginPath();
        if (!dungeon.tiles[i - DATA.width]) { ctx.moveTo(x, y); ctx.lineTo(x + 1, y); }
        if (!dungeon.tiles[i + DATA.width]) { ctx.moveTo(x, y + 1); ctx.lineTo(x + 1, y + 1); }
        if (!dungeon.tiles[i - 1]) { ctx.moveTo(x, y); ctx.lineTo(x, y + 1); }
        if (!dungeon.tiles[i + 1]) { ctx.moveTo(x + 1, y); ctx.lineTo(x + 1, y + 1); }
        ctx.stroke();
      }
      if (tile === 6) {
        const item = DATA.buildings.water;
        ctx.fillStyle = item.color + "37";
        ctx.fillRect(x + 0.055, y + 0.055, 0.89, 0.89);
        tileLabel(x + 0.5, y + 0.5, item.icon, item.color);
      }
      if (setup) {
        ctx.save();
        ctx.translate(x + 0.5, y + 0.5);
        if (doorIsHorizontal(i)) ctx.rotate(Math.PI / 2);
        const door = MECHANISMS.profile(dungeon,i);
        const open = dungeon.doorOpen(i) || !dungeon.raid && setup.open;
        if (setup.hidden) {
          ctx.strokeStyle = door.color;
          ctx.lineWidth = .095;
          ctx.setLineDash([.12,.07]);
          ctx.beginPath();
          if (!open) { ctx.moveTo(0,-.36); ctx.lineTo(0,.36); }
          for (const edge of [-.36,.36]) { ctx.moveTo(-.18,edge); ctx.lineTo(.18,edge); }
          ctx.stroke();
        } else {
          ctx.fillStyle = door.color;
          if (!open && door===MECHANISMS.doors.portcullis) {
            for (let bar=-3;bar<=3;bar++) ctx.fillRect(-.06,bar*.11-.025,.12,.05);
          } else if (!open) ctx.fillRect(-0.075, -0.42, 0.15, 0.84);
          ctx.fillRect(-0.18, -0.39, 0.36, 0.09);
          ctx.fillRect(-0.18, 0.30, 0.36, 0.09);
        }
        ctx.restore();
      }
    }
  }

  function drawExploration() {
    if (!showPath || !dungeon.raid) return;
    const { checked, goal } = dungeon.raid.search;
    dungeon.tiles.forEach((value, cell) => {
      if (!value) return;
      const point = dungeon.point(cell);
      const visible = dungeon.visibleCells.has(cell);
      ctx.fillStyle = visible ? "#83d6b035" : checked[cell] ? "#83d6b00f" : "#07100d87";
      ctx.fillRect(point.x - 0.48, point.y - 0.48, 0.96, 0.96);
    });
    if (goal != null && !dungeon.raid.retreat) {
      const next = dungeon.point(goal);
      circle(next.x, next.y, 0.4, null, "#8ed8b8ac", 0.055);
    }
  }

  function drawEntryBuffer() {
    if (dungeon.raid || floorView !== 0) return;
    const selectedMonster = tool?.group === "monsters";
    for (let cell = 0; cell < dungeon.tiles.length; cell++) {
      if (!dungeon.tiles[cell] || !dungeon.entryProtected(cell)) continue;
      const { x, y } = dungeon.point(cell);
      ctx.fillStyle = selectedMonster ? "#b9744c60" : "#a880572a";
      ctx.fillRect(x - 0.48, y - 0.48, 0.96, 0.96);
      if (!selectedMonster) continue;
      ctx.strokeStyle = "#ffd2a948";
      ctx.lineWidth = 0.036;
      ctx.beginPath();
      ctx.moveTo(x - 0.35, y + 0.35);
      ctx.lineTo(x + 0.35, y - 0.35);
      ctx.stroke();
    }
    const entrance = dungeon.point(DATA.entrance);
    tileLabel(entrance.x + 1.26, entrance.y + 1.82, "入口禁布怪区", selectedMonster ? "#ffd5ae" : "#c9aa85");
  }

  function drawRoomPlan() {
    if (!showRooms) return;
    const colors = ["#81cbb4", "#83b9e2", "#a4cf88", "#d8b778"];
    for (const room of dungeon.rooms) {
      if (!room.cells.length) continue;
      const active = selection?.roomId === room.id;
      const color = room.enclosed ? colors[(room.id - 1) % colors.length] : "#d1aa83";
      ctx.fillStyle = color + (active ? "23" : dungeon.raid ? "0a" : "13");
      ctx.strokeStyle = color + (active ? "e0" : "82");
      ctx.lineWidth = active ? 0.066 : 0.042;
      ctx.setLineDash(room.enclosed ? [] : [0.13, 0.12]);
      ctx.beginPath();
      for (const cell of room.cells) {
        const x = cell % DATA.width;
        const y = Math.floor(cell / DATA.width);
        ctx.fillRect(x, y, 1, 1);
        if (dungeon.roomAt(cell - DATA.width) !== room) { ctx.moveTo(x, y); ctx.lineTo(x + 1, y); }
        if (dungeon.roomAt(cell + DATA.width) !== room) { ctx.moveTo(x, y + 1); ctx.lineTo(x + 1, y + 1); }
        if (x === 0 || dungeon.roomAt(cell - 1) !== room) { ctx.moveTo(x, y); ctx.lineTo(x, y + 1); }
        if (x === DATA.width - 1 || dungeon.roomAt(cell + 1) !== room) { ctx.moveTo(x + 1, y); ctx.lineTo(x + 1, y + 1); }
      }
      ctx.stroke();
      ctx.setLineDash([]);
      if (!dungeon.raid || active) {
        const top = Math.min(...room.cells);
        const point = dungeon.point(top);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, DATA.width, DATA.height);
        ctx.clip();
        tileLabel(point.x + 0.48, point.y - 0.14, room.name.slice(0, 10), color);
        ctx.restore();
      }
    }
  }

  function drawLandmarks() {
    for (const pair of dungeon.progress.stairs) {
      pair.forEach((cell, i) => {
        if (WORLD.floorOf(cell) !== floorView) return;
        const point = dungeon.point(cell);
        ctx.fillStyle = "#6c6144";
        ctx.fillRect(point.x - .44, point.y - .44, .88, .88);
        if (selection?.key === "stair" && selection.cell === cell) {
          ctx.strokeStyle = "#fff0bf";
          ctx.lineWidth = 0.055;
          ctx.strokeRect(point.x - .44, point.y - .44, .88, .88);
        }
        tileLabel(point.x, point.y, i ? "⇧" : "⇩", "#ffe1a9");
      });
    }
    const entrance = dungeon.point(DATA.entrance);
    ctx.fillStyle = "#335c4a";
    ctx.fillRect(entrance.x - 0.44, entrance.y - 0.44, 0.88, 0.88);
    tileLabel(entrance.x, entrance.y - 0.01, "→", "#a4e8bb");
    tileLabel(entrance.x + 0.5, entrance.y - 1.8, "入口", "#a3c5ae");
    for (const vault of dungeon.vaults) {
      const point = dungeon.point(vault.cell);
      circle(point.x, point.y, 0.42, vault.value ? "#6c5034" : "#39332b", "#be9564");
      tileLabel(point.x, point.y, vault.value ? "◆" : "◇", "#ffd18a");
      tileLabel(point.x, point.y + 0.62, String(vault.value), "#dfb37e");
    }
    const mainVault = dungeon.raid?.bossVault ?? (dungeon.campaign?.mainline.scheduled ? dungeon.vaults[0]?.cell : null);
    if (mainVault != null && WORLD.floorOf(mainVault) === floorView) {
      const point = dungeon.point(mainVault);
      circle(point.x,point.y,.47,null,"#f08c74",.065);
      tileLabel(point.x,point.y-.67,"主宝库","#ffb49b");
    }
    for (const drop of dungeon.raid?.search.drops || []) {
      const point = dungeon.point(drop.cell);
      tileLabel(point.x, point.y - 0.4, "◆", "#ffbf78");
    }
  }

  function drawPiece(x, y, color, radius, faction, health = 1, facing = null, elite = false) {
    circle(x + 0.04, y + 0.10, radius + 0.065, "#0c130d91");
    circle(x, y, radius + 0.09, color + "27");
    circle(x, y, radius, color, "#161c17", 0.065);
    circle(x - 0.07, y - 0.09, radius * 0.28, "#fff8de88");
    if (elite) circle(x, y, radius + 0.09, null, faction === "raiders" ? "#b8ffdf" : "#f4c27e", 0.05);
    if (facing !== null) circle(x + Math.cos(facing) * radius * 0.8, y + Math.sin(facing) * radius * 0.8, 0.05, "#252e29");
    ctx.fillStyle = "#0b100d";
    ctx.fillRect(x - 0.31, y - radius - 0.18, 0.62, 0.075);
    ctx.fillStyle = health > 0.33 ? color : "#e7785a";
    ctx.fillRect(x - 0.31, y - radius - 0.18, 0.62 * health, 0.075);
  }

  function heldWeaponScale(span, weapon) {
    if (span <= 1 || !["dagger", "sword", "bow", "pick", "axe", "spear", "mace", "hexStick"].includes(weapon)) return 1;
    return 1 + (span - 1) * 0.8;
  }

  function drawWeapon(x, y, facing, stats, swingAngle = 0) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(facing);
    ctx.lineWidth = 0.06;
    ctx.strokeStyle = "#ebd9a9";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (stats.shield) {
      ctx.fillStyle = "#b18756";
      ctx.beginPath();
      ctx.moveTo(0.25, -0.32);
      ctx.lineTo(0.43, -0.21);
      ctx.lineTo(0.48, -0.39);
      ctx.lineTo(0.32, -0.54);
      ctx.lineTo(0.16, -0.47);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      circle(0.32, -0.37, 0.05, "#ffdfac");
    }
    ctx.rotate(swingAngle);
    const scale = heldWeaponScale(dungeon.unitSpan(stats), stats.weapon);
    if (scale !== 1) ctx.scale(scale, scale);
    ctx.beginPath();
    if (stats.weapon === "dagger") {
      ctx.moveTo(0.13, 0.28);
      ctx.lineTo(0.43, 0.28);
      ctx.lineTo(0.30, 0.17);
      ctx.lineTo(0.18, 0.22);
      ctx.moveTo(0.16, 0.17);
      ctx.lineTo(0.16, 0.33);
    } else if (stats.weapon === "sword") {
      ctx.moveTo(0.06, 0.36);
      ctx.lineTo(0.46, 0.36);
      ctx.lineTo(0.57, 0.31);
      ctx.lineTo(0.48, 0.25);
      ctx.lineTo(0.18, 0.28);
      ctx.moveTo(0.18, 0.19);
      ctx.lineTo(0.18, 0.43);
    } else if (stats.weapon === "bow") {
      ctx.moveTo(0.22, -0.43);
      ctx.quadraticCurveTo(0.65, 0, 0.22, 0.43);
      ctx.lineTo(0.22, -0.43);
    } else if (stats.weapon === "pick" || stats.weapon === "axe") {
      ctx.moveTo(0.07, 0.35);
      ctx.lineTo(0.53, 0.27);
      ctx.moveTo(0.48, 0.48);
      if (stats.weapon === "pick") ctx.quadraticCurveTo(0.57, 0.30, 0.45, 0.11);
      else {
        ctx.lineTo(0.57, 0.46);
        ctx.quadraticCurveTo(0.72, 0.28, 0.57, 0.11);
        ctx.lineTo(0.48, 0.15);
        ctx.closePath();
        ctx.fillStyle = "#dfcfad";
        ctx.fill();
      }
    } else if (stats.weapon === "spear") {
      ctx.moveTo(-0.15, 0.37);
      ctx.lineTo(0.67, 0.27);
      ctx.lineTo(0.49, 0.22);
      ctx.lineTo(0.47, 0.34);
      ctx.lineTo(0.67, 0.27);
    } else if (stats.weapon === "fist") {
      circle(0.27, -0.22, 0.08, "#f1dbc0");
      circle(0.43, 0.18, 0.085, "#f1dbc0");
      ctx.beginPath();
    } else if (stats.weapon === "mace") {
      ctx.moveTo(0.03, 0.32);
      ctx.lineTo(0.46, 0.36);
      ctx.fillStyle = "#dbbc8c";
      ctx.fillRect(0.38, 0.25, 0.19, 0.23);
    } else if (stats.weapon === "hexStick") {
      ctx.moveTo(0.08, 0.34);
      ctx.lineTo(0.45, 0.31);
      ctx.stroke();
      circle(0.48, 0.30, 0.08, stats.color, "#ecd7ff", 0.035);
      ctx.beginPath();
    } else if (stats.weapon === "bolt") {
      ctx.moveTo(0.06, 0.33);
      ctx.lineTo(0.46, 0.38);
      circle(0.5, 0.39, 0.085, stats.color, "#eff6fd", 0.034);
      ctx.beginPath();
      ctx.moveTo(0.06, 0.33);
      ctx.lineTo(0.42, 0.38);
    } else {
      ctx.moveTo(0.16, -0.19);
      ctx.lineTo(0.38, -0.13);
      ctx.moveTo(0.16, 0.19);
      ctx.lineTo(0.38, 0.13);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawMonsterFootprint(x,y,span,color) {
    if (span <= 1) return;
    ctx.fillStyle = color+"26";
    ctx.strokeStyle = color+"a8";
    ctx.lineWidth = .04;
    ctx.fillRect(x-.48,y-.48,span-.04,span-.04);
    ctx.strokeRect(x-.48,y-.48,span-.04,span-.04);
    for (let offset=1; offset<span; offset++) {
      ctx.beginPath();
      ctx.moveTo(x-.48+offset,y-.48);ctx.lineTo(x-.48+offset,y+span-.52);
      ctx.moveTo(x-.48,y-.48+offset);ctx.lineTo(x+span-.52,y-.48+offset);
      ctx.stroke();
    }
  }

  function drawPlacedMonster(x, y, stats) {
    const span = dungeon.unitSpan(stats);
    const offset = (span - 1) / 2;
    drawMonsterFootprint(x, y, span, stats.color);
    drawPiece(x + offset, y + offset, stats.color, span > 1 ? .31 * span : .24, "monsters");
    drawWeapon(x + offset, y + offset, Math.PI, stats);
  }

  function drawPlacements() {
    for (const entry of dungeon.placements) {
      const { x, y } = dungeon.point(entry.cell);
      const stats = DATA.traps[entry.type];
      if (entry.type === "relay") {
        const online = !dungeon.raid?.disabledRelays?.includes(entry.cell) &&
          MECHANISMS.enabled(dungeon,entry.cell) && dungeon.closedRoomAt(entry.cell);
        const sending = dungeon.raid?.relayAlarms?.[online?.id]?.until > dungeon.clock;
        circle(x, y, 0.28, online ? "#28435a" : "#3d3c43", sending ? "#dceeff" : online ? "#8abcdc" : "#7a7983");
        tileLabel(x, y, "⌁", online ? "#c3e3ff" : "#aaa8b1");
      } else if (MECHANISMS.devices[entry.type]) {
        const device=MECHANISMS.devices[entry.type];
        const state=dungeon.raid?.mechanisms?.signals[entry.cell];
        circle(x,y,.26,state?.on ? "#485844" : "#34332a",state?.on ? "#a3d8a4" : device.color);
        tileLabel(x,y,state?.disabled ? "×" : device.icon,device.color);
        if (state?.weight) circle(x + .14, y - .14, .11, "#9aa0a6", "#31363b", .035);
      } else if (stats) {
        const state = dungeon.trapStates.find(trap => trap.cell === entry.cell);
        const ready = !dungeon.raid || !state || (!state.disabled && state.ready <= dungeon.clock &&
          MECHANISMS.enabled(dungeon,entry.cell));
        ctx.fillStyle = ready ? "#76648d69" : "#444344";
        ctx.strokeStyle = ready ? stats.color + "c0" : "#766b77";
        ctx.lineWidth = 0.05;
        ctx.fillRect(x - 0.27, y - 0.27, 0.54, 0.54);
        ctx.strokeRect(x - 0.27, y - 0.27, 0.54, 0.54);
        tileLabel(x, y, state?.disabled ? "×" : stats.icon, ready ? stats.color : "#aba397");
        if (stats.turret && state?.hp > 0) {
          ctx.fillStyle = "#352b2a";
          ctx.fillRect(x-.24,y-.38,.48,.055);
          ctx.fillStyle = stats.color;
          ctx.fillRect(x-.24,y-.38,.48 * state.hp / stats.hp,.055);
        }
      } else if (!dungeon.raid) {
        if (tool?.moving && tool.source === entry.cell) continue;
        drawPlacedMonster(x, y, DATA.monsters[entry.type]);
      }
    }
  }

  function swingPose(effect) {
    const now = dungeon.clock;
    if (now < effect.impactAt) {
      const progress = Math.max(0,Math.min(1,(now - effect.start) / (effect.impactAt - effect.start)));
      const angle = progress <= 0.58 ? -Math.sin(progress / 0.58 * Math.PI / 2) * 1.12 :
        -1.12 + Math.pow((progress - 0.58) / 0.42, 1.5) * 1.4;
      return { angle, lunge: DATA.meleeLunge * Math.pow(progress, 6) - 0.06 * Math.sin(progress * Math.PI) };
    }
    const progress = Math.max(0,Math.min(1,(now - effect.impactAt) / (effect.until - effect.impactAt)));
    return { angle: (0.28 + 0.75 * Math.sin(progress * Math.PI)) * (1 - progress),
      lunge: DATA.meleeLunge * (1 - progress) ** 2 };
  }

  function drawUnits() {
    const swings = new Map(dungeon.effects.filter(effect => effect.kind === "swing")
      .map(effect => [effect.source, effect]));
    for (const unit of dungeon.units) {
      if (unit.hp>0 || WORLD.rowFloor(unit.y)!==floorView) continue;
      if (dungeon.downed(unit)) {
        const stable = unit.deathSaves.nextAt == null;
        const color = stable ? "#9ec8c4" : "#ff998b";
        circle(unit.x, unit.y, 0.22, "#26302d", color,
          selection?.group!=="familiar" && selection?.id===unit.id ? .085 : .045);
        tileLabel(unit.x, unit.y, "×", color);
        if (unit.deathSaves.failures) tileLabel(unit.x, unit.y + 0.35, `${unit.deathSaves.failures}/3`, color);
        continue;
      }
      if (unit.corpseAt!=null && dungeon.clock-unit.corpseAt<=60) {
        circle(unit.x,unit.y,.2,"#262825","#80736d",.04);
        tileLabel(unit.x,unit.y,"×","#b09990");
      }
    }
    for (const unit of dungeon.units) {
      if (unit.hp<=0) continue;
      const pet=unit.familiar;
      if (pet?.hp>0 && pet.job && WORLD.rowFloor(pet.y)===floorView) {
        circle(pet.x,pet.y,.135,"#413551",
          selection?.group==="familiar" && selection.id===unit.id ? "#fff0bf" : "#cdb8e8",.04);
        tileLabel(pet.x,pet.y,"✦","#ead8ff");
      }
      const base = DATA.groups[unit.faction][unit.type];
      const far = base.altAttack && unit.altWeapon && !unit.swing;
      const stats = far ? { ...base, weapon: base.altAttack.weapon } : base;
      if (dungeon.glowing(unit)) circle(unit.x, unit.y, 0.38, "#cd6afa3d", "#dd9cff", 0.045);
      const radius = base.size === "huge" ? .41 : base.size === "large" ? .32 : .24;
      const swing = swings.get(unit.id);
      const pose = swing && swingPose(swing);
      const desired = swing && (unit.swing || dungeon.clock - swing.impactAt < 0.12) ? swing.angle :
        unit.attackFacingUntil > dungeon.clock ? unit.attackFacing : unit.facing;
      const past = facingPose.get(unit) ?? desired;
      const turn = Math.atan2(Math.sin(desired-past),Math.cos(desired-past));
      const facing = swing ? desired : past+Math.max(-.22,Math.min(.22,turn));
      facingPose.set(unit,facing);
      const x = unit.x + Math.cos(facing) * (pose?.lunge || 0);
      const y = unit.y + Math.sin(facing) * (pose?.lunge || 0);
      const span = dungeon.unitSpan(base);
      drawMonsterFootprint(x,y,span,stats.color);
      const offset = (span-1)/2;
      drawMovementTrail(unit,x+offset,y+offset,radius);
      const tokenRadius = span > 1 ? .31*span : radius;
      const marks = COMBAT_VISUALS.activeMarks(unit,dungeon);
      ctx.save();
      if (marks.invisible) ctx.globalAlpha = .48;
      drawPiece(x+offset,y+offset,stats.color,tokenRadius,unit.faction,unit.hp/unit.maxHp,facing,unit.level>=3);
      drawWeapon(x+offset, y+offset, facing, stats, pose?.angle);
      ctx.restore();
      drawSpellMarks(x+offset,y+offset,tokenRadius,marks);
      if (unit.flashUntil > dungeon.clock) {
        ctx.save();
        ctx.globalAlpha = (unit.flashUntil - dungeon.clock) / 0.16;
        circle(x, y, radius + 0.045, "#fff7de5e", "#fff4d8", 0.05);
        ctx.restore();
      }
      if (dungeon.carried(unit)) tileLabel(x, y - 0.68, "◆", "#ffca82");
      if (selection?.group!=="familiar" &&
          (selection?.id===unit.id || (selection?.group==="monsters" && selection?.ids?.includes(unit.id))))
        circle(x+offset, y+offset, (span>1 ? .31*span : radius) + 0.14, null, "#fff0bf", 0.055);
    }
  }

  function drawSpellMarks(x,y,radius,marks) {
    if (!marks.barrier && !marks.affected && !marks.invisible) return;
    ctx.save();
    if (marks.barrier) {
      ctx.strokeStyle = "#abe8ffbd";
      ctx.lineWidth = .044;
      const phase = dungeon.clock*.7;
      ctx.beginPath();
      ctx.arc(x,y,radius+.085,phase,phase+1.45);
      ctx.moveTo(x+Math.cos(phase+Math.PI)*(radius+.085),y+Math.sin(phase+Math.PI)*(radius+.085));
      ctx.arc(x,y,radius+.085,phase+Math.PI,phase+Math.PI+1.45);
      ctx.stroke();
    }
    if (marks.affected) {
      ctx.translate(x,y-radius-.16);
      ctx.rotate(Math.PI/4);
      ctx.fillStyle="#dda9eedc";
      ctx.fillRect(-.050,-.050,.10,.10);
    }
    ctx.restore();
  }

  function drawMovementTrail(unit, x, y, radius) {
    const motion = dungeon.movement.get(unit);
    // Movement state can exist before a unit has actually moved.
    if (!motion || ![motion.movedAt,motion.speed,motion.angle,x,y,radius].every(Number.isFinite) ||
        radius <= 0 || dungeon.clock - motion.movedAt > .09 || motion.speed < 1.80) return;
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(motion.angle);
    const tail = Math.min(1.2,.22*motion.speed);
    const gradient = ctx.createLinearGradient(-tail,0,-radius*.3,0);
    gradient.addColorStop(0,"#e7e1ca00");
    gradient.addColorStop(1,"#e7e1ca88");
    ctx.strokeStyle = gradient;
    ctx.lineWidth = .04;
    ctx.beginPath();
    for (const offset of [-radius*.45,radius*.38]) {
      ctx.moveTo(-tail,offset);
      ctx.lineTo(-radius*.3,offset);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawBattleOrder() {
    for (const guard of selectedGuards()) {
      const order = guard.battleOrder;
      if (!order) continue;
      const enemy = order.kind === "focus" ? dungeon.units.find(unit=>unit.id === order.target && unit.hp > 0) :
        order.kind === "focusFamiliar" ? dungeon.familiarTarget(order.target) : null;
      const point = ["move","lever","clearWeight"].includes(order.kind) ? dungeon.point(order.target) : enemy;
      if (!point || WORLD.rowFloor(point.y) !== floorView) continue;
      const size = order.kind === "move" ? dungeon.unitSpan(DATA.monsters[guard.type]) : 1;
      ctx.save();
      ctx.strokeStyle = enemy ? "#ef9e86" : "#93e9ce";
      ctx.lineWidth = .055;
      ctx.setLineDash([.13,.11]);
      ctx.strokeRect(point.x-.46,point.y-.46,size-.08,size-.08);
      ctx.restore();
    }
    if (press?.boxing && press.boxStart && press.boxEnd &&
        WORLD.rowFloor(press.boxStart.y) === floorView) {
      const left = Math.min(press.boxStart.x, press.boxEnd.x);
      const top = Math.min(press.boxStart.y, press.boxEnd.y);
      const width = Math.abs(press.boxEnd.x - press.boxStart.x);
      const height = Math.abs(press.boxEnd.y - press.boxStart.y);
      ctx.save();
      ctx.fillStyle = battleOrderPick === "focus" ? "#ef9e8628" : "#8be4b526";
      ctx.strokeStyle = battleOrderPick === "focus" ? "#ef9e86" : "#a8f0c8";
      ctx.lineWidth = 0.055;
      ctx.fillRect(left, top, width, height);
      ctx.strokeRect(left, top, width, height);
      ctx.restore();
    }
  }

  function drawProjectiles() {
    for (const shot of dungeon.shots) {
      const { x, y } = dungeon.shotPoint(shot, dungeon.clock);
      if (WORLD.rowFloor(y) !== floorView) continue;
      ctx.save();
      ctx.translate(x, y);
      const angle = Math.atan2(shot.toY - shot.y, shot.toX - shot.x);
      ctx.rotate(angle);
      const visual = shot.shape ? shot : COMBAT_VISUALS.projectile(shot.weapon,shot.damageType);
      COMBAT_VISUALS.paintProjectile(ctx,visual.shape,visual.color,dungeon.clock-shot.start,Math.hypot(x-shot.x,y-shot.y));
      ctx.restore();
    }
  }

  function drawCombatText(effect) {
    const progress = (dungeon.clock - effect.start) / (effect.until - effect.start);
    const x = effect.x + effect.drift * Math.min(1, progress * 1.8);
    const y = effect.y - effect.lift - (1 - (1 - progress) ** 2) * 0.95;
    const size = Math.max(effect.emphasis ? 15 : 12, view.tile * (effect.emphasis ? 0.66 : 0.48));
    const pop = 1 + Math.max(0, 0.26 - progress * 1.6);
    ctx.translate(x, y);
    ctx.scale(pop / view.tile, pop / view.tile);
    ctx.globalAlpha = Math.min(1, (1 - progress) / 0.32);
    ctx.font = `800 ${size}px "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = effect.emphasis ? 3.5 : 2.8;
    ctx.strokeStyle = "#181a17";
    ctx.strokeText(effect.text, 0, 0);
    ctx.fillStyle = effect.color;
    ctx.fillText(effect.text, 0, 0);
  }

  function drawSwingTrail(effect) {
    const elapsed = dungeon.clock - effect.impactAt;
    if (elapsed < -0.045 || elapsed > 0.22) return;
    const progress = Math.max(0, (elapsed + 0.045) / 0.265);
    const source = dungeon.units.find(unit=>unit.id === effect.source);
    const span = source ? dungeon.unitSpan(DATA.groups[source.faction][source.type]) : 1;
    const weaponScale = heldWeaponScale(span, effect.weapon);
    const reach = (effect.weapon === "mace" ? 1.08 : effect.weapon === "claw" ? 0.86 : 1.15) + (weaponScale - 1) * 0.56;
    const angle = effect.angle + progress * 0.82;
    ctx.globalAlpha = (1 - progress) * (effect.weapon === "mace" ? 0.94 : 0.88);
    const inner = reach - (effect.weapon === "mace" ? 0.25 : 0.18) * Math.sqrt(weaponScale);
    const anchor = elapsed < 0 ? source ?? effect : effect;
    const offset = weaponScale > 1 ? (span - 1) / 2 : 0;
    const origin = {x:anchor.x + offset,y:anchor.y + offset};
    const gradient = ctx.createRadialGradient(origin.x, origin.y, inner - 0.05, origin.x, origin.y, reach);
    gradient.addColorStop(0, effect.color + "08");
    gradient.addColorStop(0.54, effect.color + "b0");
    gradient.addColorStop(1, "#fff7db");
    ctx.fillStyle = gradient;
    const arcs = effect.weapon === "claw" ? [-0.18, 0.16] : [0];
    for (const offset of arcs) {
      const start = angle - (effect.weapon === "mace" ? 0.67 : 0.97) + offset;
      const end = angle + (effect.weapon === "claw" ? 0.43 : 0.72) + offset;
      const radius = offset > 0 ? reach - 0.16 : reach;
      ctx.beginPath();
      ctx.arc(origin.x, origin.y, radius, start, end);
      ctx.arc(origin.x, origin.y, inner - (offset > 0 ? 0.14 : 0), end, start + 0.17, true);
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawImpact(effect) {
    const progress = (dungeon.clock - effect.start) / (effect.until - effect.start);
    ctx.globalAlpha = (1 - progress) ** 1.35;
    const count = effect.style === "critical" ? 9 : effect.style === "shield" ? 7 : 5;
    const length = effect.style === "critical" ? 0.74 : 0.51;
    for (let i = 0; i < count; i++) {
      const angle = effect.angle + i * 2.39996;
      const inner = 0.13 + progress * length * (0.51 + i % 3 * 0.19);
      const outer = inner + 0.15 * (1 - progress) + 0.045;
      ctx.beginPath();
      ctx.moveTo(effect.x + Math.cos(angle) * inner, effect.y + Math.sin(angle) * inner);
      ctx.lineTo(effect.x + Math.cos(angle) * outer, effect.y + Math.sin(angle) * outer);
      ctx.strokeStyle = i % 3 === 0 ? "#fff5da" : effect.color;
      ctx.lineWidth = 0.04 + 0.027 * (1 - progress);
      ctx.stroke();
    }
  }

  function drawHexTerrain() {
    for (const area of dungeon.raid?.hexGrease ?? []) {
      if (area.until > dungeon.clock) drawSpellZone(area,"grease",1,"cube");
    }
    for (const area of dungeon.raid?.thorns ?? []) {
      if (area.until > dungeon.clock && dungeon.units.some(unit =>
          unit.id === area.source && unit.hp > 0 && unit.concentration === area.id)) drawSpellZone(area,"thorns",4);
    }
    for (const zone of dungeon.raid?.spellZones ?? []) {
      if (zone.until > dungeon.clock) drawSpellZone(zone,zone.kind,zone.radius/DATA.feetPerTile,zone.shape);
    }
    const illusion = dungeon.raid?.search?.illusion;
    if (illusion) {
      const { x, y } = dungeon.point(illusion.cell);
      circle(x, y, 0.24, "#91baf040", "#bce0f8", 0.04);
    }
  }

  function clipEffectTiles(tiles) {
    ctx.beginPath();
    for (const cell of tiles) {
      const {x,y}=dungeon.point(cell);
      ctx.rect(x-.5,y-.5,1,1);
    }
    ctx.clip();
  }

  function drawSpellZone(zone,kind,radius,shape) {
    if (WORLD.rowFloor(zone.y) !== floorView || !Number.isFinite(radius)) return;
    const bounds = [zone.x-radius,zone.y-radius,zone.x+radius,zone.y+radius].map(Math.floor).join("/");
    if (zoneTiles.get(zone)?.bounds !== bounds) {
      zoneTiles.set(zone,{bounds,tiles:dungeon.visualFloorTiles(zone,radius)});
    }
    ctx.save();
    clipEffectTiles(zoneTiles.get(zone).tiles);
    COMBAT_VISUALS.paintZone(ctx,{x:zone.x,y:zone.y,kind,shape},radius,dungeon.clock);
    ctx.restore();
  }

  function drawFireBreath(effect) {
    const cold = effect.damageType === "寒冷";
    const progress = Math.min(1,(dungeon.clock-effect.start)/(effect.until-effect.start));
    const reach = effect.reach;
    const front = reach * Math.min(1,.18+3.4*progress);
    const halfAngle = Math.PI/6;
    ctx.beginPath();
    for (const cell of effect.tiles) {
      const point = dungeon.point(cell);
      ctx.rect(point.x-.5,point.y-.5,1,1);
    }
    ctx.clip();
    ctx.translate(effect.x,effect.y);
    ctx.rotate(effect.angle);
    ctx.beginPath();
    ctx.moveTo(0,0);
    ctx.arc(0,0,front,-halfAngle,halfAngle);
    ctx.closePath();
    ctx.clip();
    ctx.globalAlpha = 1-progress;
    const flame = ctx.createLinearGradient(0,0,front,0);
    flame.addColorStop(0,cold ? "#efffff" : "#fff2b3");
    flame.addColorStop(.32,cold ? "#b8ecffd9" : "#ffb338d9");
    flame.addColorStop(.74,cold ? "#71b9e9a6" : "#f76124a6");
    flame.addColorStop(1,cold ? "#528ac42f" : "#c934122f");
    ctx.fillStyle = flame;
    ctx.fillRect(0,-front,front,2*front);
    for (let i = 0; i < 30; i++) {
      const distance = reach * (((i*.618 + progress*.82) % 1) * .94);
      const spread = .50*Math.sin(i*2.4 + progress*2.5);
      ctx.fillStyle = cold ? (i % 3 ? "#c4efff" : "#f4ffff") : (i % 3 ? "#ffd26d" : "#fff1bc");
      ctx.globalAlpha = (1-progress)*(.28+.51*Math.abs(Math.cos(i)));
      const size = .035 + (i % 4)*.023 + .05*distance/reach;
      ctx.fillRect(Math.cos(spread)*distance,Math.sin(spread)*distance,size*2.7,size);
    }
  }

  function drawProjectileEffect(effect) {
    const progress = (dungeon.clock-effect.start)/(effect.until-effect.start);
    if (progress < 0 || progress >= 1) return;
    const locked = effect.homingTarget == null ? null : dungeon.units.find(unit=>unit.id===effect.homingTarget);
    const track = locked && WORLD.rowFloor(locked.y)===WORLD.rowFloor(effect.y);
    const contact = effect.blocked ? .88 : 1;
    const dx = track ? (locked.x-effect.x)*contact : effect.toX-effect.x;
    const dy = track ? (locked.y-effect.y)*contact : effect.toY-effect.y;
    const heading = Math.atan2(dy,dx);
    const fraction = progress;
    const bow = Math.sin(Math.PI*fraction)*effect.spread;
    const slope = Math.PI*Math.cos(Math.PI*fraction)*effect.spread;
    ctx.translate(effect.x+dx*fraction-Math.sin(heading)*bow,effect.y+dy*fraction+Math.cos(heading)*bow);
    ctx.rotate(heading+Math.atan2(slope,Math.hypot(dx,dy)));
    COMBAT_VISUALS.paintProjectile(ctx,effect.shape,effect.color,dungeon.clock-effect.start,Math.hypot(dx,dy)*progress);
  }

  function drawEffects() {
    for (const effect of dungeon.effects) {
      if (WORLD.rowFloor(effect.y) !== floorView || effect.start > dungeon.clock) continue;
      ctx.save();
      if (effect.kind === "swing") drawSwingTrail(effect);
      else if (effect.kind === "text") drawCombatText(effect);
      else if (effect.kind === "impact") drawImpact(effect);
      else if (effect.kind === "fireBreath") drawFireBreath(effect);
      else if (effect.kind === "projectile") drawProjectileEffect(effect);
      else if (effect.kind === "spellPulse") COMBAT_VISUALS.paintPulse(ctx,effect,
        (dungeon.clock-effect.start)/(effect.until-effect.start));
      else if (effect.kind === "spellArea") {
        clipEffectTiles(effect.tiles);
        COMBAT_VISUALS.paintArea(ctx,effect,(dungeon.clock-effect.start)/(effect.until-effect.start));
      }
      else if (effect.kind === "trail") {
        ctx.globalAlpha = Math.min(1, (effect.until - dungeon.clock) / .18);
        ctx.strokeStyle = effect.color;
        ctx.lineWidth = .075;
        ctx.beginPath();
        ctx.moveTo(effect.x,effect.y);
        ctx.lineTo(effect.toX,effect.toY);
        ctx.stroke();
      } else {
        ctx.globalAlpha = Math.min(1, (effect.until - dungeon.clock) / 0.18);
        circle(effect.x, effect.y, effect.radius, effect.color + "2a", effect.color, 0.065);
      }
      ctx.restore();
    }
  }

  function drawGuardOrders() {
    if (dungeon.raid || selection?.cell == null) return;
    const guard = dungeon.placements.find(entry => entry.cell === selection.cell);
    for (const [kind, icon, color] of [["station","驻","#a2dbba"],["ambush","伏","#eab584"],
      ["relay","联","#9abbeb"],["rally","集","#ccabe9"]]) {
      const cell = guard?.orders?.[kind];
      if (cell == null) continue;
      const {x,y} = dungeon.point(cell);
      circle(x,y,.41,null,color,.05);
      tileLabel(x,y+.42,icon,color);
    }
  }

  function drawLinkTargets() {
    if (dungeon.raid || selection?.cell==null) return;
    const cell=selection.cell;
    const selected=dungeon.mechanisms.links.filter(link=>link.from===cell || link.to===cell);
    for (const other of new Set(selected.map(link=>link.from===cell ? link.to : link.from))) {
      if (WORLD.floorOf(other)!==floorView) continue;
      const p=dungeon.point(other);
      circle(p.x,p.y,.42,null,"#c5ace4",.05);
    }
  }

  function drawPatrolPreview() {
    if (!patrolPreview || dungeon.raid) return;
    const { path, waypoints } = patrolPreview;
    ctx.strokeStyle = "#ffcb80";
    ctx.lineWidth = 0.085;
    ctx.setLineDash([0.19, 0.11]);
    ctx.beginPath();
    for (const [index, cell] of path.entries()) {
      const { x, y } = dungeon.point(cell);
      if (!index) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    for (const [index, cell] of waypoints.entries()) {
      const { x, y } = dungeon.point(cell);
      circle(x, y, 0.23, "#211a12", "#ffc783", 0.048);
      tileLabel(x, y, String(index + 1), "#ffe3b4");
    }
  }

  function drawSpeech() {
    const px = view.tile;
    for (const unit of dungeon.units) {
      const speech = unit.speech;
      if (!speech || speech.until <= dungeon.clock || (unit.hp <= 0 && !speech.lastWords)) continue;
      ctx.save();
      ctx.translate(unit.x, unit.y);
      ctx.scale(1 / px, 1 / px);
      const font = Math.max(10, Math.min(14, px * 0.44));
      ctx.font = `600 ${font}px "Microsoft YaHei", system-ui, sans-serif`;
      ctx.textBaseline = "middle";
      const limit = Math.min(290, DATA.width * px - 20);
      const lines = [""];
      for (const char of speech.text) {
        const last = lines.length - 1;
        if (ctx.measureText(lines[last] + char).width > limit && lines[last]) lines.push(char);
        else lines[last] += char;
      }
      const width = Math.max(...lines.map(line => ctx.measureText(line).width)) + 15;
      const lineHeight = font + 3;
      const height = lines.length * lineHeight + 8;
      const localLeft = Math.max(-unit.x * px, Math.min(-width / 2, (DATA.width - unit.x) * px - width));
      const above = unit.y * px >= height + px * 0.7;
      const localTop = above ? -height - px * 0.69 : px * 0.65;
      ctx.fillStyle = "#f2e1bd";
      ctx.strokeStyle = "#553b2a";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(localLeft, localTop, width, height, 5);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      const tail = Math.max(localLeft + 5, Math.min(0, localLeft + width - 5));
      const edge = above ? localTop + height - 1 : localTop + 1;
      ctx.moveTo(tail - 4, edge);
      ctx.lineTo(0, edge + (above ? 6 : -6));
      ctx.lineTo(tail + 4, edge);
      ctx.fill();
      ctx.fillStyle = "#302219";
      lines.forEach((line, i) => ctx.fillText(line, localLeft + 7.5, localTop + 4 + (i + 0.5) * lineHeight));
      ctx.restore();
    }
  }

  function drawDoorActivity() {
    const state=dungeon.raid?.mechanisms;
    if (!state?.breachJobs && !state?.doorActions) return;
    const cells=new Set([...Object.keys(state.breachJobs ?? {}),...Object.keys(state.doorActions ?? {})]);
    for (const key of cells) {
      const cell=Number(key);
      if (WORLD.floorOf(cell)!==floorView) continue;
      const activity=MECHANISMS.doorActivity(dungeon,cell);
      if (!activity || !activity.last && activity.status!=="集合破门") continue;
      const {x,y}=dungeon.point(cell);
      tileLabel(x+.26,y-.27,"⚒","#ffd09c");
    }
  }

  function draw() {
    if (!view || view.tile <= 0) return;
    const { ratio, width, height, tile, left, top } = view;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = "#111612";
    ctx.fillRect(0, 0, width, height);
    ctx.translate(left, top);
    ctx.scale(tile, tile);
    const [cols, rows] = dungeon.dimensions(floorView);
    const offset = floorView * WORLD.stride;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, cols, rows);
    ctx.clip();
    ctx.translate(0, -offset);
    drawTiles();
    drawExploration();
    drawEntryBuffer();
    drawRoomPlan();
    drawLandmarks();
    drawHexTerrain();
    drawPlacements();
    drawPatrolPreview();
    drawGuardOrders();
    drawLinkTargets();
    drawBattleOrder();
    drawDoorActivity();
    drawUnits();
    drawProjectiles();
    drawEffects();
    drawSpeech();

    if (selection?.cell != null) {
      const point = dungeon.point(selection.cell);
      ctx.strokeStyle = "#f0bd85";
      ctx.lineWidth = 0.054;
      ctx.strokeRect(point.x - 0.47, point.y - 0.47, 0.94, 0.94);
    }
    const cursor = hover ?? (document.activeElement === canvas ? keyCell : null);
    if (cursor != null && cursor >= 0) {
      if ((tool?.key === "room" || tool?.key === "plan") && tool.source != null) {
        const area = dungeon.rectangle(tool.source, cursor);
        const width = area.right - area.left + 1;
        const height = area.bottom - area.top + 1;
        ctx.fillStyle = "#c9e6cb27";
        ctx.fillRect(area.left, area.top, width, height);
        ctx.strokeStyle = "#c9e6cb";
        ctx.lineWidth = 0.06;
        ctx.strokeRect(area.left, area.top, width, height);
      }
      const { x, y } = dungeon.point(cursor);
      const stats = tool && DATA.groups[tool.group][tool.key];
      const movingMonster = tool?.moving && tool.group === "monsters";
      const movingStair = tool?.key === "stair" && tool.source != null;
      const span = movingMonster ? dungeon.unitSpan(stats) : 1;
      const forbidden = (tool?.group === "monsters" && (dungeon.entryProtected(cursor) ||
        (span > 1 && dungeon.footprint(cursor, span).some(cell => dungeon.entryProtected(cell))))) ||
        (movingStair && (WORLD.floorOf(cursor) !== WORLD.floorOf(tool.source) ||
          dungeon.entryProtected(cursor) || dungeon.tiles[cursor] !== 1 ||
          cursor === DATA.entrance || (cursor !== tool.source && (dungeon.stairAt(cursor) != null ||
          Boolean(dungeon.vaultAt(cursor)) || Boolean(dungeon.occupant(cursor))))));
      ctx.fillStyle = forbidden ? "#c45b485a" : stats ? stats.color + "35" : "#dbe9ce20";
      ctx.fillRect(x - 0.49, y - 0.49, span - 0.02, span - 0.02);
      ctx.strokeStyle = forbidden ? "#ff9a80" : stats?.color ?? "#91aa97";
      ctx.lineWidth = 0.04;
      ctx.strokeRect(x - 0.49, y - 0.49, span - 0.02, span - 0.02);
      if (movingMonster) {
        ctx.save();
        ctx.globalAlpha = forbidden ? 0.46 : 0.85;
        drawPlacedMonster(x, y, stats);
        ctx.restore();
      }
      if (forbidden) tileLabel(x, y, "×", "#ffb29e");
      else if (stats && !movingMonster) tileLabel(x, y, itemIcon(stats, tool.group), stats.color);
    }
    ctx.strokeStyle = "#4e6051";
    ctx.lineWidth = 0.06;
    ctx.strokeRect(0, offset, cols, rows);
    ctx.restore();
  }

  function togglePause() {
    if (!dungeon.raid) return;
    paused = !paused;
    refresh();
    if (paused) autoSave();
  }

  function fileReady(save) {
    const state = payload(save);
    const size = DATA.width * DATA.height;
    const validCell = cell => Number.isInteger(cell) && cell >= 0 && cell < size;
    const validLoot = loot => Array.isArray(loot) && loot.every(item =>
      state.vaults.some(vault => vault.cell === item.source) && Number.isInteger(item.value) && item.value > 0);
    const validDeathSaves = unit => {
      const saves = unit.deathSaves;
      if (saves == null) return true;
      const validCount = count => Number.isInteger(count) && count >= 0 && count < 3;
      return unit.faction === "raiders" && validCount(saves.successes) && validCount(saves.failures) &&
        (unit.hp === 0 ? saves.nextAt === null || Number.isFinite(saves.nextAt) :
          unit.hp > 0 && saves.nextAt == null && saves.successes === 0);
    };
    if (!state || !WORLD.valid(state.progress) || (state.difficulty != null && !Object.hasOwn(DATA.difficulties,state.difficulty)) ||
      (state.campaign != null && (save.mode !== "campaign" || !CAMPAIGN.valid(state.campaign) ||
      (["report","retry"].includes(state.campaign.stage) && !state.lastRaid) || (state.campaign.stage === "battle" && !state.raid))) ||
      (state.encounterSeed != null && (!Number.isInteger(state.encounterSeed) ||
        state.encounterSeed < 0 || state.encounterSeed > 0xffffffff)) ||
      (state.gazette != null && (!GAZETTE.valid(state.gazette) || state.gazette.day > (state.campaign?.day ?? state.expeditionDay ?? 1))) ||
      !["campaign", "sandbox"].includes(save.mode) || !Number.isFinite(state.gold) ||
      state.gold < 0 || !Array.isArray(state.tiles) ||
      state.tiles.length !== size || !state.tiles.every(tile => [0, 1, 2, 6].includes(tile)) ||
      !MECHANISMS.valid(state.mechanisms,state.tiles,state.raid?.mechanisms) ||
      !state.tiles[DATA.entrance] || !Array.isArray(state.vaults) ||
      !state.vaults.every(vault => validCell(vault.cell) && state.tiles[vault.cell] === 1 &&
        Number.isInteger(vault.value) && vault.value >= 0) ||
      new Set(state.vaults.map(vault => vault.cell)).size !== state.vaults.length ||
      !Array.isArray(state.placements) || !Array.isArray(state.units) ||
      !Array.isArray(state.trapStates) || !Array.isArray(state.pending) ||
      !Array.isArray(state.history) || !Array.isArray(state.log) || !state.total || !Array.isArray(state.shots) ||
      !state.placements.every(entry => validCell(entry.cell) && state.tiles[entry.cell] &&
        (Object.hasOwn(DATA.traps, entry.type) || Object.hasOwn(DATA.monsters, entry.type) ||
          Object.hasOwn(MECHANISMS.devices,entry.type) || entry.type === "relay") &&
        (entry.patrol == null || (Object.hasOwn(DATA.monsters, entry.type) &&
          Array.isArray(entry.patrol) && entry.patrol.length <= size && entry.patrol.every(validCell)))) ||
      !state.units.every(unit => (unit.faction === "raiders" || unit.faction === "monsters") &&
        Object.hasOwn(DATA.groups[unit.faction], unit.type) &&
        Number.isFinite(unit.x) && Number.isFinite(unit.y) && Number.isInteger(unit.level) &&
        unit.level >= (unit.faction === "raiders" && DATA.raiders[unit.type].npc ? 0 : 1) &&
        unit.level <= 20 && validLoot(unit.loot) && Array.isArray(unit.healSlots) && validDeathSaves(unit)) ||
      !state.trapStates.every(trap => validCell(trap.cell) && Object.hasOwn(DATA.traps, trap.type)) ||
      !state.pending.every(type => Object.hasOwn(DATA.raiders, type))) return false;
    if (state.rooms != null && (!Array.isArray(state.rooms) || state.rooms.length > size ||
      !state.rooms.every(room => room && Number.isSafeInteger(room.id) && room.id > 0 &&
        typeof room.name === "string" && Array.isArray(room.cells) && room.cells.every(validCell)) ||
      new Set(state.rooms.map(room => room.id)).size !== state.rooms.length)) return false;
    if (state.contacts != null && (!Array.isArray(state.contacts) ||
      !state.contacts.every(entry => Array.isArray(entry) && Number.isInteger(entry[0]) && entry[1] &&
        Number.isFinite(entry[1].x) && Number.isFinite(entry[1].y) && Number.isFinite(entry[1].until)))) return false;
    const search = state.raid?.search;
    const party = state.raid?.party;
    if (party != null && (!Array.isArray(party) || party.length !== state.raid.size ||
        !party.every(type => Object.hasOwn(DATA.raiders, type)))) return false;
    if (state.raid && (!search || !Array.isArray(search.tiles) || search.tiles.length !== size ||
      !Array.isArray(search.checked) || !Array.isArray(search.vaults) || !Array.isArray(search.drops) ||
      !search.drops.every(drop => validCell(drop.cell) && validLoot(drop.loot)))) return false;
    const checkedDungeon = new Dungeon(() => {}, save.mode === "sandbox", state);
    if (!checkedDungeon.progress.stairs.every(pair => pair.every(cell => checkedDungeon.groundCell(cell) &&
        WORLD.walkable(checkedDungeon.tiles[cell])))) return false;
    return checkedDungeon.progress.stairs.every(pair => checkedDungeon.route(DATA.entrance, pair[1]) !== null) &&
      state.vaults.every(vault => checkedDungeon.route(DATA.entrance, vault.cell) !== null) &&
      state.placements.every(entry => !entry.patrol || entry.patrol.every(cell => validCell(cell) && WORLD.walkable(state.tiles[cell])));
  }

  const anyDialogOpen = () => Boolean(document.querySelector("dialog[open]"));

  function dragCell(point, state) {
    const cell = dungeon.cellAt(point.x, point.y);
    if (cell < 0 || !state?.drag) return cell;
    const anchor = dungeon.cellAt(point.x - state.offsetX, point.y - state.offsetY);
    return anchor >= 0 && WORLD.floorOf(anchor) === WORLD.floorOf(cell) ? anchor : -1;
  }

  function clearPress(keepTool = false) {
    if (!press) return null;
    const previous = press;
    clearTimeout(previous.timer);
    press = null;
    if (canvas.hasPointerCapture(previous.pointer)) canvas.releasePointerCapture(previous.pointer);
    canvas.classList.remove("dragging");
    if (previous.drag && !keepTool) tool = null;
    return previous;
  }

  canvas.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || !view) return;
    const point = pointerWorld(event);
    const entry = !dungeon.raid && !patrolEdit && !patrolPick && !orderPick && linkPick==null &&
      tool?.key !== "hoard" && movable(dungeon.cellAt(point.x, point.y));
    const state = { pointer: event.pointerId, entry, x: event.clientX, y: event.clientY,
      boxStart: dungeon.raid && !orderPick && !anyDialogOpen() ? point : null,
      boxEnd: point, boxing: false,
      cancelled: false, drag: false, timer: null, offsetX: 0, offsetY: 0 };
    press = state;
    canvas.setPointerCapture(event.pointerId);
    if (!entry) return;
    const origin = dungeon.point(entry.cell);
    state.offsetX = Math.floor(point.x) - Math.floor(origin.x);
    state.offsetY = Math.floor(point.y) - Math.floor(origin.y);
    state.timer = setTimeout(() => {
      if (press !== state || state.cancelled || dungeon.raid) return;
      state.drag = true;
      tool = { key: entry.key, group: entry.group, source: entry.cell, moving:true };
      selection = entry;
      hover = entry.cell;
      canvas.classList.add("dragging");
      audio.play("move");
      refresh();
    }, 380);
  });
  canvas.addEventListener("pointermove", event => {
    if (!view) return;
    const point = pointerWorld(event);
    if (press && !press.drag && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 14) {
      clearTimeout(press.timer);
      if (press.boxStart) {
        press.boxing = true;
        press.boxEnd = point;
      } else press.cancelled = true;
    } else if (press?.boxing) {
      press.boxEnd = point;
    }
    hover = dragCell(point, press);
    setText("coordinates", hover >= 0 ? `格 ${Math.floor(point.x) + 1}, ${Math.floor(point.y) % WORLD.stride + 1}` : "");
  });
  canvas.addEventListener("pointerleave", () => { hover = null; setText("coordinates", ""); });
  canvas.addEventListener("pointercancel", () => { clearPress(); refresh(); });
  canvas.addEventListener("lostpointercapture", () => {
    if (press) { clearPress(); refresh(); }
  });
  canvas.addEventListener("pointerup", event => {
    if (!press || event.pointerId !== press.pointer) return;
    const state = clearPress(true);
    if (state.cancelled) return;
    const point = pointerWorld(event);
    if (state.boxing && state.boxStart && state.boxEnd) {
      const guardsInBox = unitsInBox("monsters", state.boxStart, state.boxEnd);
      const raidersInBox = unitsInBox("raiders", state.boxStart, state.boxEnd);
      const left = Math.min(state.boxStart.x, state.boxEnd.x);
      const right = Math.max(state.boxStart.x, state.boxEnd.x);
      const top = Math.min(state.boxStart.y, state.boxEnd.y);
      const bottom = Math.max(state.boxStart.y, state.boxEnd.y);
      const familiarsInBox = dungeon.livingRaiders()
        .filter(u => u.familiar?.hp > 0 && WORLD.rowFloor(u.familiar.y) === floorView &&
          u.familiar.x >= left - 0.3 && u.familiar.x <= right + 0.3 &&
          u.familiar.y >= top - 0.3 && u.familiar.y <= bottom + 0.3)
        .map(u => dungeon.familiarTarget(u.id)).filter(Boolean);
      const selected = selectedGuards();
      if (battleOrderPick === "focus" && selected.length && (raidersInBox.length || familiarsInBox.length)) {
        if (raidersInBox.length) issueBoxFocus(selected, raidersInBox, "focus");
        else issueBoxFocus(selected, familiarsInBox, "focusFamiliar");
      } else if (guardsInBox.length) {
        selection = guardsInBox.length === 1 ?
          { group: "monsters", key: guardsInBox[0].type, id: guardsInBox[0].id } :
          { group: "monsters", ids: guardsInBox.map(unit => unit.id) };
        if (boxAttackPick || battleOrderPick === "focus") {
          battleOrderPick = "focus";
          boxAttackPick = false;
          message(`已框选 ${guardsInBox.length} 名守军，请点击或拖框要攻击的冒险者。`);
        } else {
          battleOrderPick = null;
        }
        refreshInspector();
        el("inspect-clear").hidden = !selection;
        audio.play("confirm");
      } else if (raidersInBox.length) {
        if (battleOrderPick === "focus") {
          battleOrderPick = null;
          boxAttackPick = false;
          refreshBattleOrders();
          message("请先左键拖框选中己方守军。");
        } else {
          selection = { group: "raiders", key: raidersInBox[0].type, id: raidersInBox[0].id };
          refreshInspector();
          el("inspect-clear").hidden = !selection;
          if (selected.length) message("已查看冒险者；若要攻击请点「集火 / 框选攻击」或右键目标。");
        }
      }
      return;
    }
    const cell = dragCell(point, state);
    if (cell >= 0) keyCell = cell;
    if (state.drag && cell === state.entry.cell) {
      message("点击目标格，或再次长按拖动。");
      return;
    }
    if (state.drag && cell < 0) {
      const floorButton = document.elementFromPoint(event.clientX,event.clientY)?.closest("#floor-nav button");
      if (floorButton) switchFloor([...el("floor-nav").children].indexOf(floorButton));
      else { tool = null; refresh(); }
      return;
    }
    selectCell(cell, point);
  });
  canvas.addEventListener("contextmenu", event => {
    event.preventDefault();
    if (press) return;
    if (view && selectedGuard()) {
      const point = pointerWorld(event);
      const cell = dungeon.cellAt(point.x,point.y);
      if (cell >= 0 && WORLD.floorOf(cell) === floorView) {
        const petOwner = dungeon.units.find(unit => unit.hp > 0 && unit.familiar?.hp > 0 &&
          unit.familiar.job && dungeon.distance(unit.familiar, point) < 0.28);
        if (petOwner) {
          issueBattleOrder("focusFamiliar", petOwner.id);
          return;
        }
        const unit = unitAtPointer(cell,point);
        if (unit?.faction === "raiders" && unit.hp > 0) {
          issueBattleOrder("focus", unit.id);
          return;
        }
        const setup = MECHANISMS.trigger(dungeon, cell);
        if (setup && ["lever", "holdLever"].includes(setup.type)) {
          issueBattleOrder("lever", cell);
          return;
        }
        if (setup?.type === "plate" && dungeon.raid?.mechanisms?.signals[cell]?.weight) {
          issueBattleOrder("clearWeight", cell);
          return;
        }
        issueBattleOrder("move", cell);
        if (setup?.type === "plate" && setup.faction === "raiders" &&
            selectedGuards().some(g => MECHANISMS.canOperate(dungeon, g))) {
          message("守军已前往踩住压力板（注意：该踏板当前设为仅由冒险者触发）。");
        }
        return;
      }
    }
    orderPick = null;
    battleOrderPick = null;
    boxAttackPick = false;
    patrolPick = false;
    patrolEdit = null;
    tool = null;
    selection = null;
    refresh();
  });
  canvas.addEventListener("keydown", event => {
    const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (event.key === "Enter") {
      event.preventDefault();
      selectCell(keyCell);
    } else if (directions[event.key]) {
      event.preventDefault();
      const point = dungeon.point(keyCell);
      const [dx, dy] = directions[event.key];
      const next = dungeon.cellAt(point.x + dx, point.y + dy);
      if (next >= 0 && WORLD.floorOf(next) === floorView) keyCell = next;
      hover = null;
    }
  });

  document.addEventListener("keydown", event => {
    if (anyDialogOpen()) return;
    if (event.key === "Escape") {
      if (linkPick!=null) { linkPick=null; event.preventDefault(); return; }
      if (battleOrderPick || boxAttackPick) {
        battleOrderPick = null;
        boxAttackPick = false;
        refreshBattleOrders();
        return;
      }
      orderPick = null;
      clearPress();
      if (patrolEdit || patrolPick) {
        cancelPatrol();
        return;
      } else {
        tool = null;
        selection = null;
      }
      refresh();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      if (patrolEdit) undoPatrolPoint();
      else dungeon.undo();
    }
    if (event.code === "Space" && dungeon.raid &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName) && !event.target.isContentEditable) {
      event.preventDefault();
      if (!event.repeat) togglePause();
    }
  });

  for (const key of ["effects", "music"]) {
    el(key).setAttribute("aria-pressed", audio.settings[key]);
    el(key).onclick = () => {
      el(key).setAttribute("aria-pressed", audio.toggle(key));
      write("audio", audio.settings);
      audio.play("confirm");
    };
  }
  document.addEventListener("pointerdown", () => audio.unlock());
  document.addEventListener("keydown", () => audio.unlock());

  el("undo").onclick = () => {
    if (patrolEdit) { undoPatrolPoint(); return; }
    selection = null;
    tool = null;
    dungeon.undo();
  };
  el("start").onclick = () => {
    const layoutError=MECHANISMS.validate(dungeon,dungeon.attraction().party.length);
    if (layoutError) { event("layout-error",layoutError); return; }
    if (dungeon.openingDay && dungeon.campaign.stage === "start" && dungeon.giftsPlaced()) {
      dungeon.campaign.stage = "encounter";
      autoSave();
      showCampaignScene();
    } else if (!dungeon.openingDay) dungeon.startRaid();
  };
  el("pause").onclick = togglePause;
  el("box-attack").onclick = () => {
    if (!dungeon.raid) return;
    if (battleOrderPick === "focus" || boxAttackPick) {
      battleOrderPick = null;
      boxAttackPick = false;
      refreshBattleOrders();
      return;
    }
    if (selectedGuards().length) {
      battleOrderPick = "focus";
      boxAttackPick = false;
      refreshBattleOrders();
      message("请点击或拖框选中要攻击的冒险者，Esc 取消。");
    } else {
      boxAttackPick = true;
      refreshBattleOrders();
      message("请左键拖框选中己方守军，再拖框或点击目标冒险者，Esc 取消。");
    }
    canvas.focus({ preventScroll: true });
  };
  for (const button of el("battle-orders").querySelectorAll("[data-battle-order]")) {
    button.onclick = () => {
      const kind = button.dataset.battleOrder;
      if (kind === "hold" || kind === "auto") {
        issueBattleOrder(kind);
      } else if (selectedGuard()) {
        battleOrderPick = kind;
        refreshBattleOrders();
        canvas.focus({preventScroll:true});
      }
    };
  }
  el("guard-patrol").onclick = () => {
    if (patrolPick || patrolEdit) cancelPatrol();
    else beginPatrol(patrolGuard(selection?.cell));
  };
  el("patrol-save").onclick = () => {
    if (!patrolEdit) return;
    const error = dungeon.setPatrol(patrolEdit.cell, patrolEdit.points);
    if (error) message(error);
    else cancelPatrol();
  };
  el("patrol-undo").onclick = undoPatrolPoint;
  el("patrol-clear").onclick = () => {
    if (!patrolEdit) return;
    patrolEdit.points = [];
    refresh();
  };
  el("patrol-cancel").onclick = cancelPatrol;
  el("inspect-clear").onclick = () => { selection = null; tool = null; cancelPatrol(); };
  el("stats-toggle").onclick = () => { roundStats = !roundStats; refreshStats(); };
  el("link-action").onchange=()=>updateLink(true);
  el("link-join").onchange=el("link-mode").onchange=()=>updateLink();
  el("link-form").onsubmit=event=>{
    event.preventDefault();
    const error=MECHANISMS.link(dungeon,{...linkDraft,action:el("link-action").value,
      latch:el("link-mode").value==="latch"},el("link-join").value,false,linkDraft.originalAction);
    if (error) message(error);
    else el("mechanism-link").close();
  };
  el("analysis-open").onclick = openBattleAnalysis;
  for (const key of ["analysis-wave","analysis-floor","analysis-layer"]) el(key).onchange = () => {
    analysisCell = null;
    renderBattleAnalysis();
  };
  const analysisCanvas = el("analysis-map");
  analysisCanvas.addEventListener("pointermove",event=>{
    if (!analysisMap) return;
    const {left,top,width,height} = analysisCanvas.getBoundingClientRect();
    showAnalysisCell({x:Math.floor((event.clientX-left)*analysisMap.width/width),
      y:Math.floor((event.clientY-top)*analysisMap.height/height)});
  });
  analysisCanvas.addEventListener("keydown",event=>{
    const movement = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
    if (!movement || !analysisMap) return;
    event.preventDefault();
    const {x,y} = analysisCell ?? {x:0,y:0};
    analysisCell = {x:Math.max(0,Math.min(analysisMap.width-1,x+movement[0])),
      y:Math.max(0,Math.min(analysisMap.height-1,y+movement[1]))};
    showAnalysisCell(analysisCell);
  });
  el("room-toggle").onclick = event => {
    showRooms = !showRooms;
    event.currentTarget.setAttribute("aria-pressed", showRooms);
  };
  el("path-toggle").onclick = event => {
    showPath = !showPath;
    event.currentTarget.setAttribute("aria-pressed", showPath);
  };
  document.querySelectorAll("[data-speed]").forEach(button => {
    button.onclick = () => {
      speed = Number(button.dataset.speed);
      document.querySelectorAll("[data-speed]").forEach(item =>
        item.setAttribute("aria-pressed", item === button));
    };
  });
  document.querySelectorAll("[data-close]").forEach(button => {
    button.onclick = () => el(button.dataset.close).close();
  });

  el("discovery").addEventListener("cancel", event => event.preventDefault());
  el("discovery-next").onclick = () => {
    discoveries.shift();
    write(modeKey("encounters"), discoveries);
    if (discoveries.length) showDiscovery();
    else el("discovery").close();
  };
  el("codex-open").onclick = () => {
    refreshCodex();
    el("codex").showModal();
  };
  el("menu-open").onclick = showMenu;
  el("menu-continue").onclick = () => loadSlot(activeSlot ?? read("active"));
  function describeDifficulty() {
    const {price,bonus,hp,damage,bossStep} = DATA.difficulties[el("campaign-difficulty").value];
    const base = bonus ?
      `招募价 +${price-100}% · AC/命中/DC +${bonus} · 生命 +${hp-100}% · 伤害 +${damage-100}%` :
      "基础招募价格与基础面板";
    const boss = `Boss 额外 +0/+${bossStep}/+${bossStep*2}%（逐队 +${bossStep}%）`;
    setText("difficulty-summary", `${base}；2–5 级通用生命/伤害 +5%–+20%（断矛除外），${boss}。`);
  }
  el("campaign-difficulty").onchange = describeDifficulty;
  el("menu-new").onclick = () => {
    menuView("new");
    el("campaign-name").value = "地牢 " + ((read("slots")?.length ?? 0) + 1);
    el("campaign-difficulty").value = "easy";
    describeDifficulty();
    el("campaign-name").select();
  };
  el("menu-load").onclick = showSlots;
  document.querySelectorAll("[data-menu-back]").forEach(button => button.onclick = () => menuView("main"));
  el("main-menu").addEventListener("cancel", event => {
    event.preventDefault();
    if (activeSlot) loadSlot(activeSlot);
  });
  el("new-campaign").onsubmit = event => {
    event.preventDefault();
    const name = el("campaign-name").value.trim();
    if (!name) {
      setText("menu-status", "请输入存档名称。");
      return;
    }
    if (!startNamedCampaign(name,el("campaign-difficulty").value)) setText("menu-status", "浏览器存储不可用，无法创建存档。");
  };

  function startNamedCampaign(name, difficulty) {
    const fresh = new Dungeon(() => {}, false, null, true, difficulty);
    const id = newSlot(name, { format: 2, mode: "campaign", date: new Date().toISOString(),
      state: fresh.snapshot(), known: [] });
    if (!id) return false;
    if (el("debt-ending").open) el("debt-ending").close();
    return loadSlot(id);
  }

  el("menu-sandbox").onclick = () => {
    if (!read("slot.sandbox.auto")) {
      const fresh = new Dungeon(() => {}, true);
      if (!write("slot.sandbox.auto", { format: 2, mode: "sandbox", date: new Date().toISOString(),
        state: fresh.snapshot(), known: [] })) {
        setText("menu-status", "浏览器存储不可用，无法创建沙盒。");
        return;
      }
    }
    loadSlot("sandbox");
  };
  el("story").addEventListener("cancel", event => event.preventDefault());
  el("story-next").onclick = finishStoryLine;
  el("first-report").addEventListener("cancel", event => {
    event.preventDefault();
    el("first-report-close").click();
  });
  el("first-report-close").onclick = () => {
    dungeon.campaign.stage = dungeon.campaign.stage === "retry" ? "start" : "debrief";
    el("first-report").close();
    refresh();
    autoSave();
    showCampaignScene();
  };
  for (const id of ["interest-collection", "debt-ending"]) {
    el(id).addEventListener("cancel", event => event.preventDefault());
  }
  for (const [id, pay] of [["interest-pay", true], ["interest-skip", false]]) {
    el(id).onclick = () => {
      const error = dungeon.settleInterest(pay);
      if (error) {
        setText("interest-note", error);
        return;
      }
      el("interest-collection").close();
      showCampaignScene();
      showDiscovery();
    };
  }
  el("ending-load").onclick = () => {
    el("debt-ending").close();
    showMenu();
    showSlots();
  };
  el("rewind-day").onclick = () => rewindDay();
  el("ending-rewind").onclick = () => rewindDay(
    dungeon.campaign?.mainline?.defeated && dayCheckpoint(dungeon.raidDay) ? dungeon.raidDay : dungeon.raidDay - 1
  );
  el("gazette").addEventListener("close", () => {
    const scene = dungeon.campaign?.mainline.scenes[0];
    if (scene?.news && dungeon.gazette?.headlines.includes(scene.news)) {
      for (const pending of dungeon.campaign.mainline.scenes) {
        if (dungeon.gazette.headlines.includes(pending.news)) delete pending.news;
      }
      refresh();
      autoSave();
      showCampaignScene();
    }
  });
  el("ending-restart").onclick = () => {
    const name = "地牢 " + ((read("slots")?.length ?? 0) + 1);
    if (!startNamedCampaign(name,dungeon.difficulty)) setText("ending-status", "浏览器存储不可用，无法创建存档。");
  };
  el("gazette-open").onclick = openGazette;
  el("bank-open").onclick = () => {
    el("repay-amount").value = "";
    setText("bank-status", "");
    refreshBank();
    el("bank").showModal();
  };
  el("repay-form").onsubmit = event => {
    event.preventDefault();
    const amount = el("repay-amount").valueAsNumber;
    const error = dungeon.repay(amount);
    if (!error) {
      el("repay-amount").value = "";
      refreshBank();
    }
    setText("bank-status", error ?? `已偿还 ${amount} 金币本金。`);
  };
  el("repay-max").onclick = () => {
    el("repay-amount").value = Math.min(dungeon.gold, dungeon.campaign.principal);
    el("repay-form").requestSubmit();
  };
  el("vault-withdraw-form").onsubmit = event => {
    event.preventDefault();
    const amount = el("vault-withdraw-amount").valueAsNumber;
    const error = dungeon.withdrawVault(withdrawCell, amount);
    if (error) {
      setText("vault-withdraw-error", error);
      el("vault-withdraw-error").hidden = false;
      return;
    }
    el("vault-withdraw").close();
    audio.play("confirm");
    message(`取出 ${amount} GP，宝藏价值 −${amount}。`);
  };
  el("vault-withdraw-all").onclick = () => {
    el("vault-withdraw-amount").value = dungeon.vaultAt(withdrawCell)?.value ?? 0;
    el("vault-withdraw-form").requestSubmit();
  };
  el("vault-withdraw").addEventListener("close", () => { withdrawCell = null; });
  el("save-open").onclick = () => {
    const manual = read(modeKey("manual"));
    setText("save-details", slotTitle());
    el("load-now").disabled = !payload(manual);
    setText("save-status", manual ? "手动档 · " + slotSummary(manual) : "");
    el("save").showModal();
  };
  el("save-now").onclick = () => {
    const saved = write(modeKey("manual"), makeSave(false));
    el("load-now").disabled = !saved && !payload(read(modeKey("manual")));
    setText("save-status", saved ? "已保存手动存档。" : "浏览器存储不可用，可以导出存档。");
  };
  el("load-now").onclick = () => loadSlot(activeSlot, "manual");
  el("export-save").onclick = () => {
    const link = document.createElement("a");
    const url = URL.createObjectURL(new Blob([JSON.stringify(makeSave(), null, 2)], { type: "application/json" }));
    link.href = url;
    const name = slotTitle().replace(/[<>:"/\\|?*]/g, "-");
    link.download = `${name}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
    setText("save-status", "已导出当前进度。");
  };
  async function importFile(event) {
    const input = event.target;
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    try {
      if (file.size > 2_000_000) throw new Error("oversize");
      const save = JSON.parse(await file.text());
      if (!fileReady(save)) throw new Error("format");
      if (!importSlot(file.name.replace(/\.json$/i, "").slice(0, 48) || "导入的存档", save)) throw new Error("storage");
    } catch (error) {
      setText(el("save").open ? "save-status" : "menu-status",
        error.message === "storage" ? "浏览器存储不可用。" : "无法读取这个存档文件。");
    }
  }
  document.querySelectorAll("[data-import]").forEach(button => {
    const input = el(button.dataset.import);
    button.onclick = () => input.click();
    input.onchange = importFile;
  });
  [el("save"), el("codex"), el("bank")].forEach(dialog => dialog.addEventListener("close", () => {
    showCampaignScene();
    showDiscovery();
  }));
  addEventListener("pagehide", autoSave);

  buildTools();
  refresh();
  showMenu();
  new ResizeObserver(resize).observe(el("canvas-frame"));
  let previousTime = performance.now();
  let accumulator = 0;
  let refreshAt = 0;
  let lastAutoSave = dungeon.clock;
  const step = 1 / 40;
  function frame(time) {
    try {
      const elapsed = Math.min(0.075, (time - previousTime) / 1000);
      previousTime = time;
      if (time >= refreshAt && dungeon.campaign?.mainline.scenes.length && !anyDialogOpen()) {
        showCampaignScene();
      }
      if (dungeon.raid && !paused && !anyDialogOpen()) {
        accumulator = Math.min(accumulator + elapsed * speed, 6 * step);
        const deadline = performance.now() + 7;
        let steps = 0;
        // Keep a live draw even when a burst of AI work cannot keep up at 4x.
        while (accumulator >= step && dungeon.raid && !anyDialogOpen() &&
            (steps===0 || performance.now()<deadline)) {
          accumulator -= step;
          steps++;
          dungeon.step(step);
        }
        if (dungeon.clock < lastAutoSave) lastAutoSave = dungeon.clock;
        if (dungeon.raid && (waveRefresh || dungeon.clock - lastAutoSave > 5)) {
          lastAutoSave = dungeon.clock;
          autoSave();
        }
      } else accumulator = 0;
      if (waveRefresh) {
        waveRefresh = false;
        refresh();
        logRefresh = false;
      }
      if (time >= refreshAt) {
        if (logRefresh) {
          refreshLog();
          logRefresh = false;
        }
        setText("timer", stamp(dungeon.clock));
        if (dungeon.raid) {
          setText("gold", sandbox ? "∞" : dungeon.gold);
          setText("treasure", dungeon.treasure);
          setText("phase", phaseLabel());
          setText("party-detail", partyStatus(dungeon.raid));
          if (selection?.key === "vault" || dungeon.tiles[selection?.cell]===2 ||
              MECHANISMS.devices[selection?.key]) refreshInspector();
          refreshStats();
          if (selection?.id || selection?.ids?.length) refreshInspector();
        }
        refreshAt = time + 230;
      }
      draw();
    } catch (error) {
      console.error(error);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
