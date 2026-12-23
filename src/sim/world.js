// 世界狀態：建立新瓶子、放入元素、新增個體、記錄事件。
// 世界是純資料（可以直接 JSON 存檔），所有邏輯都在函式裡。

import { react } from "./people.js";
import { rngNext, seedFrom } from "./rng.js";

export const SAVE_VERSION = 2;

/**
 * opts.kind：
 *   "classic"（預設，舊版瓶子：房間的光自然照進來）、
 *   "jar"（玩家自己照顧的瓶子：光要靠檯燈或陽光，空氣要靠植物）、
 *   "wild"（外面的世界，由 wild.js 建立）。
 * opts.cols：欄數（野外比較寬）。
 */
export function createWorld(db, seed = 1, opts = {}) {
  const c = db.config;
  const nCols = opts.cols ?? c.cols;
  const cols = [];
  for (let i = 0; i < nCols; i++) {
    cols.push({ soil: 0, humus: 0, nutrients: 0, water: 0, pool: 0, soaked: 0, humidity: c.humidity.start, shade: 0, light: 0, light_day: c.env.light_base });
  }
  return {
    version: SAVE_VERSION,
    kind: opts.kind ?? "classic",
    ...(opts.kind === "jar" ? { civ: { store: {}, food: 0 }, started: c.start_hour * 60 } : {}),
    capMul: nCols / c.cols,
    lamp: opts.kind === "jar" ? false : undefined,
    seed: String(seed),
    rng: seedFrom(seed),
    time: c.start_hour * 60, // 遊戲分鐘，從第 0 天 start_hour 點開始
    pendingMin: 0, // 還沒湊滿一個步驟的遊戲分鐘
    env: { pollution: 0, humidity: c.humidity.start, vapor: 0, light: 0, light_day: c.env.light_base, sunBoost: 0, sunHours: 0, sunLight: 0 },
    cols,
    entities: [],
    nextUid: 1,
    log: [],
    logSeq: 0,
    toasts: [],
    discovered: { events: {}, species: {} },
  };
}

export const gameDay = (world) => Math.floor(world.time / 1440);
export const gameHour = (world) => (world.time % 1440) / 60;

const clampCol = (world, i) => Math.max(0, Math.min(world.cols.length - 1, i));

export const livingOf = (world, spId) => world.entities.filter((e) => e.sp === spId && !e.dead && !e.removed);

/**
 * 新增一個個體。超過物種容量時回傳 null。
 * opts: { col, stage, origin, dead, mass, stock, state }
 */
export function addEntity(world, db, spId, opts) {
  const sp = db.species[spId];
  if (!sp) throw new Error(`沒有物種「${spId}」`);
  const stage = opts.stage ?? 0;
  const stageIdx = typeof stage === "string" ? sp.stageIndex[stage] : stage;
  if (stageIdx === undefined) throw new Error(`物種 ${spId} 沒有階段「${stage}」`);
  const col = clampCol(world, opts.col);
  if (!opts.dead) {
    const cap = sp.capacity || {};
    const living = livingOf(world, spId);
    const perJar = world.caps?.[spId] ?? (cap.per_jar === undefined ? undefined : Math.round(cap.per_jar * (world.capMul ?? 1)));
    if (perJar !== undefined && living.length >= perJar) return null;
    if (cap.per_col !== undefined && living.filter((e) => e.col === col).length >= cap.per_col) return null;
  }
  const st = sp.stages[stageIdx];
  const ent = {
    uid: world.nextUid++, sp: spId, stage: stageIdx, stageH: 0, age_h: 0,
    col, state: opts.state ?? "idle", hp: 1, mass: opts.dead ? opts.mass ?? sp.biomass ?? 1 : 0,
    dead: !!opts.dead, flags: {}, mem: {}, hunger: 0,
    stock: opts.stock ?? st.stock_max ?? 0,
    seed: Math.floor(rngNext(world) * 1e9), origin: opts.origin ?? "nature", born: world.time,
  };
  world.entities.push(ent);
  if (!world.discovered.species[spId]) world.discovered.species[spId] = world.time;
  return ent;
}

/**
 * 記錄事件；第一次發生的「發現」事件會排入提示佇列。
 * data: { cause, target（另一個個體）, col, firstOnly（只在第一次發生時記錄） }
 */
export function emit(world, db, eventId, ent = null, data = {}) {
  const def = db.events[eventId];
  const first = world.discovered.events[eventId] === undefined;
  if (data.firstOnly && !first) return;
  const name = ent ? db.species[ent.sp].name : "";
  const tname = data.target ? db.species[data.target.sp].name : "";
  const text = def?.log
    ? def.log.replace("{name}", name).replace("{target}", tname).replace("{cause}", data.cause ?? "")
    : eventId;
  world.logSeq = (world.logSeq || 0) + 1;
  world.log.push({
    seq: world.logSeq, t: world.time, ev: eventId, uid: ent?.uid ?? null, sp: ent?.sp ?? null,
    tuid: data.target?.uid ?? null, tsp: data.target?.sp ?? null, col: ent?.col ?? data.col ?? null,
    cause: data.cause ?? null, text,
  });
  const max = db.config.log_max;
  if (world.log.length > max) world.log.splice(0, world.log.length - max);
  if (def?.discover && first) {
    world.discovered.events[eventId] = world.time;
    if (def.text) world.toasts.push({ t: world.time, ev: eventId, text: def.text, col: ent?.col ?? null });
  }
}

/**
 * 個體死亡：留下遺體，之後由分解規則處理。回傳是否真的死了。
 * 離線溫和模式下，玩家親手放入的物種會保住最後一隻（壽終除外），讓玩家回來不會看到滅絕。
 */
export function killEntity(world, db, ent, cause) {
  if (ent.dead) return false;
  if (world.gentle && cause !== "壽終" && world.placed?.[ent.sp] && livingOf(world, ent.sp).length <= 1) {
    ent.hp = Math.max(ent.hp, 0.15);
    delete ent.flags.captured;
    return false;
  }
  ent.dead = true;
  ent.state = "remains";
  const sp = db.species[ent.sp];
  ent.mass = sp.stages[ent.stage].biomass ?? sp.biomass ?? 1; // 種子、幼苗的遺體比成株小很多
  emit(world, db, "death", ent, { cause });
  return true;
}

/** 確保欄位有一攤水窪（積水夠多時形成）；已經有的話加水量 */
function ensurePuddle(world, db, col, amount) {
  const spId = db.config.puddle_species;
  if (!spId || !db.species[spId]) return;
  const k = world.cols[col];
  const thr = k.soil > 0 ? db.config.puddle.on_soil : db.config.puddle.on_glass;
  if (k.water < thr) return;
  const existing = world.entities.find((e) => e.sp === spId && e.col === col && !e.dead && !e.removed);
  const max = db.species[spId].stages[0].stock_max ?? 1;
  if (existing) existing.stock = Math.min(max * 2, existing.stock + amount);
  else if (addEntity(world, db, spId, { col, origin: "player", stock: max })) emit(world, db, "puddle", world.entities[world.entities.length - 1], { firstOnly: true });
}

/** 玩家放入元素。col 是瓶內欄位（0 = 最左）。回傳新增的個體（可能是空陣列）；失敗回傳 null。 */
export function applyElement(world, db, elementId, col) {
  if (world.kind==="model") return null;
  const el = db.elements[elementId];
  if (!el) throw new Error(`沒有元素「${elementId}」`);
  const c = db.config;
  const ef = el.effect;
  col = clampCol(world, col);
  const spread = (n, fn) => {
    for (let d = -n; d <= n; d++) {
      const i = col + d;
      if (i < 0 || i >= world.cols.length) continue;
      fn(world.cols[i], 1 / (1 + Math.abs(d)));
    }
  };
  const added = [];
  switch (ef.op) {
    case "add_soil":
      // 新式瓶子：泥土、腐葉土一次只填一格（jar_spread）；舊規則瓶子維持原本的範圍
      spread(world.kind === "jar" && ef.jar_spread !== undefined ? ef.jar_spread : ef.spread, (k, f) => {
        k.soil += ef.depth;
        k.humus = (k.humus || 0) + (ef.humus ?? 0);
        k.nutrients = Math.min(c.nutrients.max, k.nutrients + ef.nutrients * f);
        k.water = Math.min(c.water.max, k.water + ef.water * f);
      });
      break;
    case "remove_water": {
      // 撈水：只撈地表積水（超過土能吸住的部分），中間撈 amount，旁邊依距離少撈一點
      let got = 0;
      spread(ef.spread, (k, f) => {
        const cap = Math.min(c.water.soak_max ?? Infinity, c.water.soak_base + c.water.soak_per_soil * Math.max(0, k.soil));
        const take = Math.min(Math.max(0, k.water - cap), ef.amount * f);
        if (take <= 0) return;
        k.water -= take;
        k.pool = Math.max(0, (k.pool || 0) - take);
        got += take;
      });
      if (got <= 0) return null;
      break;
    }
    case "remove_soil": {
      // 挖土：中間挖 depth，旁邊依距離少挖一點；養分、腐葉土跟著土一起變少，土裡的水也一起被挖走
      let dug = 0;
      spread(ef.spread, (k, f) => {
        const d = Math.min(k.soil, ef.depth * f);
        if (d <= 0) return;
        const keep = k.soil > 0 ? (k.soil - d) / k.soil : 0;
        k.nutrients *= keep;
        k.humus = Math.min(k.humus || 0, k.soil - d);
        const cap = Math.min(c.water.soak_max ?? Infinity, c.water.soak_base + c.water.soak_per_soil * k.soil);
        k.water -= Math.min(k.water, cap) * (1 - keep);
        k.soil -= d;
        dug += d;
      });
      if (dug <= 0) return null;
      break;
    }
    case "add_water":
      for (const h of livingOf(world,"human")) if (Math.abs(h.col-col)<=1) react(world,db,h,"water",col);
      // 瓶子（jar）的水可以超過土能吸的量，多的變成地表積水，會流到低處積成水池
      // 瓶子每次澆的水比較少（jar_amount），比較不容易一下子就淹水
      const amount = world.kind === "jar" ? ef.jar_amount ?? ef.amount : ef.amount;
      spread(ef.spread, (k, f) => { k.water = Math.min(world.kind === "jar" ? c.water.pool_max : c.water.max, k.water + amount * f); });
      if (world.kind !== "jar") ensurePuddle(world, db, col, 0.6);
      break;
    case "lamp":
      world.lamp = !world.lamp;
      break;
    case "sun_boost":
      world.env.sunBoost = ef.amount;
      world.env.sunHours = ef.hours;
      break;
    case "food":
      if (!world.civ) return null;
      world.civ.food = Math.min(120,world.civ.food + ef.amount);
      break;
    case "spawn": {
      const n = ef.count ?? 1;
      for (let i = 0; i < n; i++) {
        const e = addEntity(world, db, ef.species, { col, stage: ef.stage, origin: "player", dead: ef.dead, mass: ef.mass });
        if (e) added.push(e);
      }
      if (!added.length) return null;
      (world.placed ??= {})[ef.species] = true;
      break;
    }
    default:
      throw new Error(`元素 ${elementId}：不認得的效果「${ef.op}」`);
  }
  world.logSeq = (world.logSeq || 0) + 1;
  world.log.push({ seq: world.logSeq, t: world.time, ev: "placed", uid: added[0]?.uid ?? null, col, text: `放入了${el.name}` });
  return added;
}

// ---------------- 拿出來放旁邊 ----------------
// 玩家可以把瓶子裡的東西拿出來，放在瓶子旁邊的小托盤（不會回到素材列）。放在旁邊的東西時間是停住的，
// 之後可以再放回瓶子的任何位置。巢、建築、小小人、水窪這類「長在瓶子裡」的東西不能拿。
export const HOLD_MAX = 6;
const NOT_PICKABLE = new Set(["nest", "building", "human", "puddle", "hive"]);

export function canPickUp(world, db, ent) {
  if (!ent || ent.removed) return false;
  if (NOT_PICKABLE.has(db.species[ent.sp].archetype)) return false;
  return (world.held?.length ?? 0) < HOLD_MAX;
}

export function pickUp(world, db, uid) {
  const ent = world.entities.find((e) => e.uid === uid);
  if (!canPickUp(world, db, ent)) return false;
  world.entities = world.entities.filter((e) => e !== ent);
  // 離開巢、蜂巢、家
  delete ent.flags.underground; delete ent.flags.captured;
  if (ent.flags.queen) { delete ent.flags.queen; }
  delete ent.mem.home;
  ent.state = ent.dead ? "remains" : "idle";
  (world.held ??= []).push(ent);
  world.logSeq = (world.logSeq || 0) + 1;
  world.log.push({ seq: world.logSeq, t: world.time, ev: "picked", uid: ent.uid, sp: ent.sp, col: ent.col, text: `把${db.species[ent.sp].name}拿出來放在旁邊` });
  return true;
}

/** 把旁邊第 i 個東西放回瓶子的 col 欄。回傳放回的個體 */
export function putBack(world, db, i, col) {
  const ent = world.held?.[i];
  if (!ent) return null;
  world.held.splice(i, 1);
  ent.col = clampCol(world, col);
  world.entities.push(ent);
  world.logSeq = (world.logSeq || 0) + 1;
  world.log.push({ seq: world.logSeq, t: world.time, ev: "placed", uid: ent.uid, col: ent.col, text: `把${db.species[ent.sp].name}放回瓶子` });
  return ent;
}
