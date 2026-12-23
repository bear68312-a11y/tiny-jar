// v0.9：小小人自己經營瓶子 —— 砍柴、採集、堆肥（部落就會）、耕地／播種／收成、澆水（農耕時代）、挖水池、種樹（村莊時代）。
// 這些工作真的會改變瓶子：田長在欄位上（col.farm），挖水池會把土挖低，澆水是從水池把水搬到田裡。
// 開關：world.jobs = { farm, pond, tree }（false 代表關掉），蓋房子仍由 world.autoBuild 控制。
import { walkTo, workSpot } from "./people.js";
import { addEntity, livingOf } from "./world.js";

export const JOB = {
  till_h: 2, sow_h: 0.5, harvest_h: 1, harvest_food: 18,
  grow_daylight_h: 36,          // 有水、有光的白天累積 36 小時成熟（大約三天）
  moist: 8,                    // 田裡的水低於這個就停止生長、開始缺水
  crop_drink_per_h: 0.08,
  dry_wilt_h: 24, dry_lost_h: 72,
  scoop: 10, scoop_h: 0.3, pour_h: 0.3, thirsty: 18, tree_thirsty: 10,
  dig_h: 1, dig_per_h: 0.4, pond_depth: 1.5,
  plant_h: 1, plant_cooldown_h: 48,
  compost_h: 0.5, compost_humus: 0.15, compost_nutrients: 6,
  chop_h: 1, gather_h: 1, gather_food: 1.5, gather_cooldown_h: 12, gather_when_food_below: 30,
};

const URGENT = ["harvest", "water", "gather"];
export const jobOn =(w, k) => (w.jobs?.[k] ?? true) !== false;
const era = (w) => w.civ?.era ?? 0;
const alive = (e) => !e.removed && !e.dead;
const stageName = (db, e) => db.species[e.sp]?.stages?.[e.stage]?.stage;
const hasPool = (c) => (c.pool ?? 0) > 8;

/** 這一欄被建築、工地佔走了嗎 */
function builtCols(w, db) {
  const s = new Set();
  for (const e of w.entities) {
    if (!alive(e)) continue;
    const a = db.species[e.sp]?.archetype;
    if (a === "building" || db.plans[e.sp] || e.mem?.w && e.state === "construct") for (let i = 0; i < (e.mem?.w || 1); i++) s.add(e.col + i);
  }
  return s;
}
const treeAt = (w, col) => w.entities.find((e) => alive(e) && e.sp === "tree" && e.col === col);
/** 玩家種的花、非草類植物都不碰；只有草和苔蘚可以被翻掉 */
const onlyWeeds = (w, db, col) => !w.entities.some((e) => alive(e) && e.col === col && db.species[e.sp]?.kingdom === "plant" && !["grass", "moss"].includes(e.sp));

export const farmCount = (w) => w.cols.filter((c) => c.farm).length;

// ---------------- 每一步：田裡作物生長 ----------------
export function growFarms(w, db, dt) {
  const day = w.env.light >= 3;
  for (const c of w.cols) {
    const f = c.farm;
    if (!f || f.stage === "tilled") continue;
    if (f.stage === "ripe") continue;
    if (c.water < JOB.moist || hasPool(c)) {
      f.dryH = (f.dryH ?? 0) + dt;
      if (f.dryH >= JOB.dry_lost_h) { c.farm = { stage: "tilled" }; continue; }
      if (f.dryH >= JOB.dry_wilt_h) f.stage = "dry";
      continue;
    }
    f.dryH = 0;
    c.water = Math.max(0, c.water - JOB.crop_drink_per_h * dt);
    if (!day) { if (f.stage === "dry") f.stage = f.g < 0.35 ? "sprout" : "grow"; continue; }
    const rich = 0.6 + 0.4 * Math.min(1, (c.nutrients ?? 0) / 40);
    f.g = Math.min(1, (f.g ?? 0) + dt / JOB.grow_daylight_h * rich);
    f.stage = f.g >= 1 ? "ripe" : f.g >= 0.35 ? "grow" : "sprout";
  }
}

// ---------------- 選工作 ----------------
function taken(w, h, kind) {
  const s = new Set();
  for (const o of livingOf(w, "human")) if (o !== h && o.mem.job?.k === kind) s.add(o.mem.job.col);
  return s;
}
const nearest = (h, cols) => cols.sort((a, b) => Math.abs(a - h.col) - Math.abs(b - h.col))[0];

function pick(w, db, h, urgent) {
  const e = era(w), C = w.civ, n = w.cols.length;
  const cols = w.cols.map((_, i) => i);
  const free = (k, list) => { const t = taken(w, h, k); return list.filter((i) => !t.has(i)); };
  const farming = e >= 1 && jobOn(w, "farm");
  // 1. 收成
  if (farming) {
    const ripe = free("harvest", cols.filter((i) => w.cols[i].farm?.stage === "ripe"));
    if (ripe.length) return { k: "harvest", col: nearest(h, ripe) };
  }
  // 2. 田缺水 → 從水池舀水
  if (farming) {
    const pools = cols.filter((i) => hasPool(w.cols[i]));
    const thirsty = free("water", cols.filter((i) => {
      const c = w.cols[i];
      if (c.farm && c.farm.stage !== "tilled" && c.farm.stage !== "ripe") return c.water < JOB.thirsty;
      const t = treeAt(w, i);
      return t && t.stage >= 1 && t.stage <= 3 && c.water < JOB.tree_thirsty && !hasPool(c);
    }));
    if (pools.length && thirsty.length) { const col = nearest(h, thirsty); return { k: "water", col, from: nearest({ col }, pools), phase: "fetch" }; }
  }
  // 3. 缺糧 → 採集
  if (C.food < JOB.gather_when_food_below) {
    const spots = free("gather", cols.filter((i) => (w.cols[i].picked ?? -1e9) + JOB.gather_cooldown_h * 60 <= w.time &&
      w.entities.some((x) => alive(x) && x.col === i && (["bloom", "seeding"].includes(stageName(db, x)) || x.sp === "tree" && x.stage === 4))));
    if (spots.length) return { k: "gather", col: nearest(h, spots) };
  }
  if (urgent) return null;
  // 4. 播種
  if (farming) {
    const bare = free("sow", cols.filter((i) => w.cols[i].farm?.stage === "tilled"));
    if (bare.length) return { k: "sow", col: nearest(h, bare) };
  }
  // 5. 堆肥：枯掉的草和花推去當肥料
  const dead = w.entities.filter((x) => alive(x) && x.sp !== "tree" && db.species[x.sp]?.kingdom === "plant" && stageName(db, x) === "withered");
  const tc = taken(w, h, "compost");
  const d = dead.filter((x) => !tc.has(x.col)).sort((a, b) => Math.abs(a.col - h.col) - Math.abs(b.col - h.col))[0];
  if (d) return { k: "compost", col: d.col, uid: d.uid };
  // 6. 砍掉枯死的樹
  const dry = livingOf(w, "tree").find((t) => t.stage === 5 && !taken(w, h, "chop").has(t.col));
  if (dry) return { k: "chop", col: dry.col, uid: dry.uid };
  const built = builtCols(w, db);
  // 別人正在開田、種樹的欄位也不算空地
  const claimed = new Set(livingOf(w, "human").filter((o) => o !== h && ["till", "plant", "dig"].includes(o.mem.job?.k)).map((o) => o.mem.job.col));
  const open = (i) => !claimed.has(i) && !built.has(i) && !treeAt(w, i) && !w.cols[i].farm && !hasPool(w.cols[i]) && !w.cols[i].dug && !w.cols[i].digging && onlyWeeds(w, db, i);
  const pop = livingOf(w, "human").length;
  // 7. 開墾新田：大約每兩個人一塊
  if (farming && farmCount(w) + taken(w, h, "till").size < Math.min(Math.ceil(pop / 2), Math.floor(n / 3))) {
    const land = free("till", cols.filter((i) => open(i) && w.cols[i].soil >= 2));
    if (land.length) return { k: "till", col: nearest(h, land) };
  }
  // 挖到一半被放棄的坑（例如已經有水池了）不再算在挖
  if (cols.some((i) => hasPool(w.cols[i]))) for (const k of w.cols) delete k.digging;
  // 8. 挖水池：瓶子裡沒有水池時，在比較低的地方挖一個（每 12 欄最多一個）
  if (e >= 2 && jobOn(w, "pond") && !cols.some((i) => hasPool(w.cols[i])) && cols.filter((i) => w.cols[i].dug).length < Math.max(1, Math.floor(n / 12))) {
    // 一次只挖一個：有人在挖就一起去幫忙
    const digging = cols.find((i) => w.cols[i].digging) ?? livingOf(w, "human").find((o) => o.mem.job?.k === "dig")?.mem.job.col;
    if (digging != null) return { k: "dig", col: digging };
    const level = (i) => w.cols[i].soil;
    const spots = cols.filter((i) => i > 0 && i < n - 1 && open(i) && w.cols[i].soil >= 3).sort((a, b) => level(a) - level(b) || Math.abs(a - h.col) - Math.abs(b - h.col));
    if (spots.length) return { k: "dig", col: spots[0] };
  }
  // 9. 種樹：樹太少時，隔兩天種一棵
  const trees = livingOf(w, "tree").filter((t) => t.stage < 5).length;
  if (e >= 2 && jobOn(w, "tree") && !taken(w, h, "plant").size && trees < Math.max(1, Math.floor(n / 6)) && w.time - (C.plantedAt ?? -1e9) >= JOB.plant_cooldown_h * 60) {
    const spots = free("plant", cols.filter((i) => open(i) && w.cols[i].soil >= 2 && w.cols[i].water >= 8 && (w.cols[i].path ?? 0) < 0.5));
    if (spots.length) return { k: "plant", col: nearest(h, spots) };
  }
  return null;
}

function valid(w, db, job) {
  const c = w.cols[job.col];
  if (!c) return false;
  switch (job.k) {
    case "harvest": return c.farm?.stage === "ripe";
    case "sow": return c.farm?.stage === "tilled";
    case "till": return !c.farm && !hasPool(c) && !c.digging;
    case "water": return hasPool(w.cols[job.from]) || job.phase === "carry" || job.phase === "pour";
    case "compost": return w.entities.some((x) => x.uid === job.uid && alive(x));
    case "chop": return w.entities.some((x) => x.uid === job.uid && alive(x));
    case "dig": return jobOn(w, "pond") && !c.dug && !c.farm;
    case "plant": return !treeAt(w, job.col) && jobOn(w, "tree");
    case "gather": return true;
  }
  return false;
}

/** 讓小小人做一份工作。有事做就回傳 true。urgent 時只做收成、澆水、採集（餓肚子也會去做） */
export function doJob(w, db, h, dt, urgent = false) {
  const m = h.mem;
  if (m.job && !valid(w, db, m.job)) delete m.job;
  if (urgent && m.job && !URGENT.includes(m.job.k)) {
    // 手上是一般工作：有急事才先放下，沒有就交給一般流程繼續做
    const now = pick(w, db, h, true);
    if (!now) return false;
    m.job = now;
  }
  m.job ??= pick(w, db, h, urgent);
  const job = m.job;
  if (!job) return false;
  const go = (col, state) => {
    const spot = workSpot(w, h, col);
    if (h.col === spot) return true;
    h.state = state;
    const from = h.col;
    walkTo(w, h, spot);
    // 被深水擋住過不去：放棄這份工作，換別的
    if (h.col === from && (job.stuck = (job.stuck ?? 0) + 1) > 3) delete m.job;
    return false;
  };
  const effort = (state, hours) => {
    h.state = state;
    job.t = (job.t ?? 0) + dt;
    return job.t + 1e-8 >= hours;
  };
  const c = w.cols[job.col];
  switch (job.k) {
    case "harvest":
      if (!go(job.col, "walk_work")) return true;
      if (!effort("harvest", JOB.harvest_h)) return true;
      w.civ.food = Math.min(120, w.civ.food + JOB.harvest_food * (0.6 + 0.4 * Math.min(1, (c.nutrients ?? 0) / 40)));
      c.nutrients = Math.max(0, (c.nutrients ?? 0) - 8);
      c.farm = { stage: "tilled" };
      (w.civ.harvests = (w.civ.harvests ?? 0) + 1);
      if (w.civ.harvests === 1) w.toasts.push({ text: "小小人第一次收成了！存糧增加。" });
      break;
    case "sow":
      if (!go(job.col, "walk_work")) return true;
      if (!effort("sow", JOB.sow_h)) return true;
      c.farm = { stage: "sprout", g: 0, dryH: 0 };
      break;
    case "till":
      if (!go(job.col, "walk_work")) return true;
      if (!effort("till", JOB.till_h)) return true;
      for (const x of w.entities) if (alive(x) && x.col === job.col && ["grass", "moss"].includes(x.sp)) x.removed = true;
      c.farm = { stage: "tilled" };
      if (farmCount(w) === 1) w.toasts.push({ text: "小小人開墾了第一塊田！" });
      break;
    case "water": {
      const src = w.cols[job.from];
      if (job.phase === "fetch") {
        if (!go(job.from, "fetch_water")) return true;
        if (!effort("scoop", JOB.scoop_h)) return true;
        const n = Math.min(JOB.scoop, Math.max(0, src.water - 1));
        src.water -= n; job.carry = n; job.phase = "carry"; job.t = 0;
        return true;
      }
      if (job.phase === "carry") {
        if (!go(job.col, "carry_water")) return true;
        job.phase = "pour"; job.t = 0;
      }
      if (!effort("pour", JOB.pour_h)) return true;
      c.water += job.carry ?? 0;
      break;
    }
    case "compost": {
      if (!go(job.col, "compost_go")) return true;
      if (!effort("compost", JOB.compost_h)) return true;
      const x = w.entities.find((e) => e.uid === job.uid);
      if (x) x.removed = true;
      // 肥料推到最近的田；沒有田就鋪在原地
      const farms = w.cols.map((k, i) => k.farm ? i : -1).filter((i) => i >= 0);
      const k = w.cols[farms.length ? nearest({ col: job.col }, farms) : job.col];
      k.humus = Math.min(k.soil, (k.humus ?? 0) + JOB.compost_humus);
      k.nutrients = (k.nutrients ?? 0) + JOB.compost_nutrients;
      break;
    }
    case "chop": {
      if (!go(job.col, "walk_work")) return true;
      if (!effort("chop", JOB.chop_h)) return true;
      const t = w.entities.find((e) => e.uid === job.uid);
      w.civ.store.wood = (w.civ.store.wood ?? 0) + 1;
      if (t) { t.chopped = (t.chopped ?? 0) + 1; if (t.chopped >= 3) t.removed = true; }
      if (t && !t.removed) { job.t = 0; return true; }
      break;
    }
    case "gather":
      if (!go(job.col, "walk_work")) return true;
      if (!effort("gather", JOB.gather_h)) return true;
      w.civ.food = Math.min(120, w.civ.food + JOB.gather_food);
      c.picked = w.time;
      break;
    case "dig": {
      if (!go(job.col, "walk_work")) return true;
      c.digging = true;
      if (!effort("dig", JOB.dig_h)) return true;
      job.t = 0;
      for (const x of w.entities) if (alive(x) && x.col === job.col && ["grass", "moss"].includes(x.sp)) x.removed = true;
      const side = [w.cols[job.col - 1], w.cols[job.col + 1]].filter(Boolean);
      const target = Math.max(0.6, Math.min(...side.map((k) => k.soil)) - JOB.pond_depth);
      const d = Math.min(JOB.dig_per_h * JOB.dig_h, c.soil - target);
      if (d > 0) {
        const keep = (c.soil - d) / c.soil;
        c.nutrients = (c.nutrients ?? 0) * keep;
        c.soil -= d;
        c.humus = Math.min(c.humus ?? 0, c.soil);
        w.civ.store.brick = (w.civ.store.brick ?? 0) + 1; // 挖出來的土拿去燒磚
      }
      if (c.soil - target > 1e-6) return true;
      delete c.digging;
      c.dug = w.time;
      w.toasts.push({ text: "小小人挖好了一個水池！下次加水或下雨就會積水。" });
      break;
    }
    case "plant":
      if (!go(job.col, "walk_work")) return true;
      if (!effort("plant_tree", JOB.plant_h)) return true;
      addEntity(w, db, "tree", { col: job.col, stage: "sprout" });
      w.civ.plantedAt = w.time;
      w.toasts.push({ text: "小小人種了一棵小樹。" });
      break;
  }
  delete m.job;
  return true;
}
