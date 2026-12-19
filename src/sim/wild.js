// 外面的世界（野外）與捕捉。
// 野外和瓶子用同一套模擬引擎，差別是：野外很寬、天氣自己會變、被抓走的生物會慢慢再來，
// 小小人村莊一開始就蓋好（frozen：不擴建、不換時代）。瓶子裡的水、光、空氣則完全靠玩家。

import { bridgeAt, DEEP, react } from "./people.js";
import { rngChance, rngInt, rngNext, seedFrom } from "./rng.js";
import { addEntity, createWorld } from "./world.js";

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const pickRange = (world, [a, b]) => a + (b - a) * rngNext(world);

// ---------------- 建立野外 ----------------
export function createWild(db, seed = 1) {
  const W = db.wild;
  if (!W) throw new Error("沒有野外設定 wild.json");
  const world = createWorld(db, seed, { kind: "wild", cols: W.cols });
  world.caps = W.caps ?? {};
  const g = W.ground;
  for (const k of world.cols) {
    k.soil = pickRange(world, g.soil);
    k.humus = g.humus;
    k.water = g.water;
    k.nutrients = g.nutrients;
  }
  const randomCol = () => rngInt(world, 0, W.cols - 1);
  for (const p of W.place) {
    const n = p.n ?? p.cols?.length ?? 1;
    for (let i = 0; i < n; i++) {
      const col = p.cols ? p.cols[i % p.cols.length] : randomCol();
      const sp = db.species[p.sp];
      const e = addEntity(world, db, p.sp, { col, stage: p.stage ?? 0, origin: "nature", dead: p.dead, mass: p.dead ? sp.biomass ?? 2 : undefined });
      // 放好的植物從階段中段開始，看起來比較自然
      if (e && !p.dead) e.stageH = rngNext(world) * (sp.stages[e.stage].duration_h ?? 0) * 0.5;
    }
  }
  setupVillage(world, db, W.village);
  world.weather = { state: W.weather.start, left_h: pickRange(world, W.weather.states[W.weather.start].h), rainAgo_h: 999 };
  return world;
}

function setupVillage(world, db, V) {
  if (!V || !db.civ) return;
  for (const b of V.buildings) {
    const e = addEntity(world, db, b.sp, { col: b.col, origin: "nature", state: "done" });
    if (!e) continue;
    e.mem.w = db.civ.buildings[b.sp]?.w ?? 1;
    e.stock = 1;
  }
  const home = V.buildings.find((b) => db.civ.buildings[b.sp]?.housing)?.col ?? V.buildings[0]?.col ?? 0;
  for (const [stage, n] of Object.entries(V.humans)) {
    for (let i = 0; i < n; i++) {
      const h = addEntity(world, db, "human", { col: home + rngInt(world, -2, 3), stage, origin: "nature" });
      if (h && stage === "child") h.state = "play";
    }
  }
  world.civ = { era: V.era, eraH: 0, hours: 0, food: V.food, wood: V.wood, brick: 0, badH: 0, barrenH: 0, lost: false, born: world.time, frozen: true };
}

// ---------------- 天氣（只在野外） ----------------
export function updateWeather(world, db, dtH) {
  const W = db.wild?.weather;
  const wx = world.weather;
  if (!W || !wx) return;
  const st = W.states[wx.state];
  wx.left_h -= dtH;
  wx.rainAgo_h = wx.state === "rain" ? 0 : (wx.rainAgo_h ?? 999) + dtH;
  if (st.water_per_h) {
    const max = db.config.water.max;
    for (const k of world.cols) k.water = Math.min(max * 0.8, k.water + st.water_per_h * dtH);
  }
  // 晴天：像放了陽光一樣，積水會被曬乾
  world.env.sunBoost = st.sun ?? 0;
  world.env.sunHours = st.sun ? 1 : 0;
  if (wx.left_h <= 0) {
    let r = rngNext(world), next = wx.state;
    for (const [k, p] of Object.entries(st.next)) { if ((r -= p) <= 0) { next = k; break; } }
    wx.state = next;
    wx.left_h = pickRange(world, W.states[next].h);
  }
  wx.pools=wx.state==="rain" || wx.rainAgo_h<W.after_rain_h ? db.wild.rain_pools : [];
}

/** 天氣讓光變暗的倍數（step.js 計算光照時用） */
export const weatherLightMul = (world, db) => (world.weather ? db.wild?.weather.states[world.weather.state]?.light_mul ?? 1 : 1);

export function weatherInfo(world, db) {
  const wx = world.weather;
  if (!wx) return null;
  const st = db.wild.weather.states[wx.state];
  return { state: wx.state, name: st.name, left_h: wx.left_h, afterRain: wx.rainAgo_h < db.wild.weather.after_rain_h };
}

// ---------------- 生物慢慢再來 ----------------
export function respawnWild(world, db, dtH, isDay) {
  const R = db.wild?.respawn?.list;
  if (!R) return;
  const info = weatherInfo(world, db);
  const people = world.entities.filter(e => e.sp === "human" && !e.dead && !e.removed);
  if (people.length + (world.onContract??0) < db.wild.village.target && rngChance(world, .35 * dtH)) {
    const col = rngChance(world, .5) ? 0 : world.cols.length - 1;
    const h = addEntity(world, db, "human", { col, stage: "adult", state: "traveler" });
    if (h) h.mem.traveler = true;
  }
  // 大樹周圍留出可採集的幼株，避免野外只剩挖不動的成樹。
  const trees = world.entities.filter(e => e.sp === "tree" && !e.dead && !e.removed);
  const mature = trees.filter(e => e.stage === db.species.tree.stageIndex.mature);
  for (const stage of ["seed", "sapling"]) {
    if (!mature.length || trees.filter(e => e.stage === db.species.tree.stageIndex[stage]).length >= 3 ||
        !rngChance(world, .16 * dtH)) continue;
    const spots = new Set();
    for (const tree of mature) for (let col=tree.col-4; col<=tree.col+4; col++) {
      if (!world.cols[col] || world.entities.some(e => !e.dead && !e.removed && (e.sp === "tree" ||
          db.species[e.sp].archetype === "building") && col >= e.col && col < e.col+(e.mem.w??1))) continue;
      spots.add(col);
    }
    if (spots.size) addEntity(world, db, "tree", {col:[...spots][rngInt(world,0,spots.size-1)], stage});
  }
  for (const r of R) {
    if (r.when === "day" && !isDay) continue;
    if (r.when === "night" && isDay) continue;
    if (r.when === "after_rain" && !info?.afterRain) continue;
    const n = world.entities.filter((e) => e.sp === r.sp && !e.dead && !e.removed).length;
    if (n >= r.target || !rngChance(world, r.per_h * dtH)) continue;
    const col = r.cols ? rngInt(world, r.cols[0], r.cols[1]) : rngChance(world, 0.5) ? rngInt(world, 0, 2) : rngInt(world, world.cols.length - 3, world.cols.length - 1);
    const sp = db.species[r.sp];
    const stage = r.stage ?? sp.stages.findIndex((s) => s.stage === "adult");
    const e = addEntity(world, db, r.sp, { col, stage: stage >= 0 ? stage : 0, origin: "nature" });
    if (e) e.mem.arrived = true;
  }
}

// ---------------- 從地面上看得到嗎？ ----------------
const UNDERGROUND_STATES = new Set(["in_nest", "tunneling", "digging", "queen"]);
const SURFACE_BURROWER_STATES = new Set(["exposed", "surfacing", "curled"]);

/**
 * 野外只看得到地表：躲在土裡的生物（螞蟻在巢裡、蚯蚓和幼蟲在地下）看不到，也抓不到，
 * 要等牠們鑽出地面。蟻巢只看得到地面上的小土丘。
 */
export function surfaceVisible(world, db, ent) {
  if (!ent || ent.removed) return false;
  const sp = db.species[ent.sp];
  const arch = sp.stages[ent.stage]?.archetype ?? sp.archetype;
  if (ent.flags?.underground) return false;
  if (arch === "burrower") return SURFACE_BURROWER_STATES.has(ent.state);
  if (arch === "crawler" && UNDERGROUND_STATES.has(ent.state) && sp.behavior?.burrow) return false;
  return true;
}

// ---------------- 捕捉 ----------------
export function catchChance(world, db, ent, toolId) {
  const C = db.wild?.capture;
  const tool = C?.tools[toolId];
  if (!tool || !ent || ent.dead && db.species[ent.sp].kingdom === "animal") return 0;
  const sp = db.species[ent.sp];
  const arch = sp.stages[ent.stage]?.archetype ?? sp.archetype;
  if (toolId === "invite") {
    if (world.kind !== "wild" || ent.sp !== "human" || ent.dead || ent.removed ||
        !surfaceVisible(world,db,ent) || ent.flags.sleeping || ent.flags.indoors || ["sleep","sleeping","indoors","in_home","walk_home","shy","resting"].includes(ent.state) ||
        ent.mem.invitedDay === Math.floor(world.time / 1440)) return 0;
    return tool.chance[sp.stages[ent.stage].stage] ?? 0;
  }
  if (C.not_catchable.includes(arch)) return 0;
  if (world.kind === "wild" && !surfaceVisible(world, db, ent)) return 0;
  if (sp.id === "tree" && !ent.dead && ent.stage !== sp.stageIndex.withered && ent.stage > sp.stageIndex[C.tree_max_stage]) return 0;
  let p = tool.chance[arch] ?? tool.chance.default ?? 0;
  if (p <= 0) return 0;
  if (toolId === "net" && world.netUpgrade) p += .15;
  if (sp.kingdom === "animal") {
    if (ent.state === "resting" || ent.flags?.sleeping) p += C.sleeping_bonus;
    if (ent.hp < 0.5) p += C.hp_fail_bonus;
  }
  return clamp(p, 0, 1);
}

/**
 * 用工具抓野外的一個個體。成功時把它移出世界並回傳個體（交給採集盒），
 * 失敗回傳 { fail: 原因 }。結果用世界的亂數決定，存檔重玩也一樣。
 */
export function catchEntity(world, db, uid, toolId) {
  const ent = world.entities.find((e) => e.uid === uid);
  if (!ent) return { fail: "gone" };
  const p = catchChance(world, db, ent, toolId);
  if (p <= 0) return { fail: "wrong_tool" };
  const sp = db.species[ent.sp];
  world.logSeq = (world.logSeq || 0) + 1;
  // 捕捉用獨立的亂數序列：不和模擬的亂數交錯，玩家點的時機才不會讓結果有規律
  const roll = { rng: world.catchRng ?? seedFrom(world.seed + ":catch") };
  const hit = rngNext(roll) < p;
  world.catchRng = roll.rng;
  if (toolId === "invite") ent.mem.invitedDay = Math.floor(world.time / 1440);
  if (!hit) {
    if (toolId === "invite") {
      ent.state = "shy";
      ent.mem.shyUntil = world.time + 60;
    }
    // 沒抓到：動物會受驚跑開一點
    if (sp.kingdom === "animal") { ent.col = clamp(ent.col + (rngChance(world, 0.5) ? 2 : -2), 0, world.cols.length - 1); ent.mem.startled = world.time; }
    world.log.push({ seq: world.logSeq, t: world.time, ev: "catch_miss", uid, sp: ent.sp, col: ent.col, text: ent.sp === "human" ? "小小人害羞地跑回家了" : `${sp.name}溜走了` });
    return { fail: "missed", who: ent }; // who：失手時給畫面播「溜走」動畫用（不是抓到的東西）
  }
  world.entities = world.entities.filter((e) => e !== ent);
  detach(ent);
  world.log.push({ seq: world.logSeq, t: world.time, ev: "caught", uid, sp: ent.sp, col: ent.col, text: ent.sp === "human" ? "小小人接受了邀請" : `抓到了${sp.name}` });
  return { ent };
}

/** 個體離開原本的世界時，清掉只對那個世界有意義的記憶（巢、家、目標） */
export function detach(ent) {
  delete ent.flags.underground; delete ent.flags.captured; delete ent.flags.queen;
  delete ent.mem.home; delete ent.mem.target; delete ent.mem.nest; delete ent.mem.hive;
  ent.state = ent.dead ? "remains" : "idle";
  ent.caughtFrom = "wild";
}

/** 把採集盒裡的個體放進另一個世界（瓶子）。uid 會重新編號，避免和瓶子裡的撞號 */
export function releaseInto(world, db, ent, col) {
  if (world.kind==="model") return null;
  if (ent.sp==="human" && world.cols[col]?.pool>DEEP && !bridgeAt(world,col)) return null;
  const sp = db.species[ent.sp];
  if (!ent.dead && sp.capacity?.per_jar !== undefined) {
    const n = world.entities.filter((e) => e.sp === ent.sp && !e.dead && !e.removed).length;
    if (n >= (world.caps?.[ent.sp] ?? capOf(world, sp.capacity.per_jar))) return null;
  }
  if (!ent.dead && sp.capacity?.per_col && world.entities.filter(e => e.col === col && e.sp === ent.sp && !e.dead && !e.removed).length >= sp.capacity.per_col) return null;
  if (ent.sp === "human") {
    ent.mem = { invitedDay: ent.mem.invitedDay };
    ent.flags = {};
  }
  (world.placed ??= {})[ent.sp] = true;
  ent.uid = world.nextUid++;
  ent.col = clamp(Math.round(col), 0, world.cols.length - 1);
  ent.origin = "player";
  world.entities.push(ent);
  if (ent.sp==="human" && world.kind==="jar") react(world,db,ent,"arriving");
  if (!world.discovered.species[ent.sp]) world.discovered.species[ent.sp] = world.time;
  world.logSeq = (world.logSeq || 0) + 1;
  world.log.push({ seq: world.logSeq, t: world.time, ev: "released", uid: ent.uid, sp: ent.sp, col: ent.col, text: `把${sp.name}放進瓶子` });
  return ent;
}

/** 物種容量依世界寬度放大（野外比瓶子寬，能住比較多） */
export const capOf = (world, perJar) => Math.round(perJar * (world.capMul ?? 1));
