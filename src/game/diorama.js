// 模型瓶的「造景」：玩家在橫躺的瓶子裡堆土、挖土、倒水，擺上乾燥保存的植物和石頭，
// 再選藍圖、決定位置和大小，交給工匠一件件做好送進瓶子。
// 模型瓶沒有生態：水不會乾、植物不會長，擺好的樣子就是作品的樣子。
import { personName } from "../sim/people.js";

// 瓶內可造景的範圍（內部像素，和 render/models.js 的瓶子圖對齊）
export const DIO = { left: 52, right: 326, base: 399, top: 270, cols: 12, soilPx: 10, maxSoil: 8 };
export const colW = (DIO.right - DIO.left) / DIO.cols;
export const colX = (i) => DIO.left + (i + 0.5) * colW;
export const colAt = (x) => Math.max(0, Math.min(DIO.cols - 1, Math.floor((x - DIO.left) / colW)));
export const inBottle = (x, y) => x >= DIO.left - 4 && x <= DIO.right + 4 && y >= DIO.top - 10 && y <= DIO.base + 6;

/** 舊的模型瓶補上造景資料 */
export function ensureDiorama(w) {
  if (w.kind !== "model") return w;
  if (!Array.isArray(w.cols) || w.cols.length !== DIO.cols) w.cols = Array.from({ length: DIO.cols }, () => ({ soil: 0, water: 0 }));
  for (const c of w.cols) { c.soil = Number.isFinite(c.soil) ? c.soil : 0; c.water = Number.isFinite(c.water) ? c.water : 0; }
  w.decor ??= [];
  w.sites ??= [];
  w.build ??= null;
  w.dioUid ??= 1;
  return w;
}

const level = (c) => c.soil * DIO.soilPx + c.water; // 水面高度（像素，從瓶底往上）

/** 水往低處流，直到每個連通的水面一樣高（造景是靜態的，倒下去馬上就流好） */
export function settleWater(w) {
  const cols = w.cols;
  for (let it = 0; it < 400; it++) {
    let moved = 0;
    for (let i = 0; i < cols.length - 1; i++) {
      const a = cols[i], b = cols[i + 1];
      const d = level(a) - level(b);
      if (Math.abs(d) < 0.25) continue;
      const hi = d > 0 ? a : b, lo = d > 0 ? b : a;
      const amt = Math.min(hi.water, Math.abs(d) / 2);
      if (amt <= 0) continue;
      hi.water -= amt; lo.water += amt; moved += amt;
    }
    if (moved < 0.05) break;
  }
  for (const c of cols) if (c.water < 0.2) c.water = 0;
}

export const hasWater = (c) => (c?.water ?? 0) >= 3;

/** 造景操作：泥土、腐葉土、挖土、積水、撈水。成功回傳 true */
export function shapeTerrain(w, id, col) {
  ensureDiorama(w);
  const cols = w.cols, near = (fn) => { for (const d of [-1, 0, 1]) { const c = cols[col + d]; if (c) fn(c, d ? 0.5 : 1); } };
  let changed = false;
  if (id === "soil" || id === "humus") {
    near((c, f) => { const add = Math.min(f, DIO.maxSoil - c.soil); if (add > 0) { c.soil += add; changed = true; } });
  } else if (id === "dig") {
    near((c, f) => { const sub = Math.min(f, c.soil); if (sub > 0) { c.soil -= sub; changed = true; } });
  } else if (id === "water") {
    cols[col].water += 28; changed = true;
  } else if (id === "scoop") {
    near((c, f) => { const sub = Math.min(c.water, 20 * f); if (sub > 0) { c.water -= sub; changed = true; } });
  } else return false;
  if (changed) {
    settleWater(w);
    // 地形變了，建築和裝飾跟著地面高度走（畫的時候算），這裡只要確保水沒有淹進工地
  }
  return changed;
}

/** 地面在 x 的高度（y 像素），欄與欄之間平滑內插 */
export function groundY(w, x) {
  const f = (x - DIO.left) / colW - 0.5, i = Math.floor(f), t = f - i;
  const s = (k) => w.cols[Math.max(0, Math.min(DIO.cols - 1, k))].soil;
  const e = t * t * (3 - 2 * t);
  return DIO.base - (s(i) + (s(i + 1) - s(i)) * e) * DIO.soilPx;
}

// ---------------- 裝飾（乾燥保存） ----------------
const DECOR = ["moss", "grass", "wildflower", "mushroom", "stone", "leaf_litter", "tree"];
export const decorable = (e, db) => DECOR.includes(e.sp) && !(e.sp === "tree" && db.species.tree.stages[e.stage].stage === "seed");

export function placeDecor(game, db, ent, x) {
  const w = ensureDiorama(game.jar);
  const i = game.box.indexOf(ent);
  if (i < 0 || !decorable(ent, db)) return null;
  if (w.decor.length >= 40) return null;
  const col = colAt(x);
  if (hasWater(w.cols[col]) && ent.sp !== "stone") return null; // 植物不能泡在水裡
  game.box.splice(i, 1);
  const d = { uid: w.dioUid++, sp: ent.sp, stage: ent.stage, col, x: Math.round(Math.max(DIO.left + 6, Math.min(DIO.right - 6, x))), seed: ent.seed ?? ent.uid };
  w.decor.push(d);
  return d;
}

// ---------------- 建築：共用藍圖，可以拉大小 ----------------
// stretch：可以往旁邊加寬（最多 maxW 欄）、往上加樓層（最多 maxFloors 層）。
// 沒有 stretch 的藍圖只能整數倍放大（1 倍、2 倍）。kit：有精緻大型版（用模型零件一件件組裝）。
export function sizeRules(db, id) {
  const b = db.plans[id];
  const s = b.stretch ?? {};
  return {
    baseW: b.w,
    maxW: s.maxW ?? b.w,
    maxFloors: s.maxFloors ?? 1,
    scales: s.maxW || s.maxFloors ? [1] : [1, 2],
    kit: b.kit && db.kits?.[b.kit] ? b.kit : null,
  };
}

/** 依大小算出這棟要的寬度（欄）、材料倍率 */
export function siteSpec(db, id, size = {}) {
  const r = sizeRules(db, id), b = db.plans[id];
  if (size.deluxe && r.kit) return { w: DIO.cols - 1, floors: 1, scale: 1, deluxe: true, factor: 1 };
  const scale = r.scales.includes(size.scale) ? size.scale : 1;
  const w = Math.max(r.baseW, Math.min(r.maxW, size.w ?? r.baseW)) * scale;
  const floors = Math.max(1, Math.min(r.maxFloors, size.floors ?? 1));
  const factor = (w / scale / r.baseW) * floors * scale * scale;
  return { w, floors, scale, deluxe: false, factor };
}

export function siteSteps(db, site) {
  const b = db.plans[site.id];
  if (site.deluxe) return db.kits[sizeRules(db, site.id).kit].parts.map((p) => ({ material: p.material, alternatives: p.alternatives, hours: p.hours, part: p.id, name: p.name }));
  const units = [];
  for (const [m, n] of Object.entries(b.cost)) for (let i = 0; i < Math.max(1, Math.round(n * site.factor / 2)); i++) units.push(m);
  const hours = Math.max(1, b.work * site.factor / 4);
  return units.map((m, i) => ({ material: m, hours: hours / units.length, name: db.blueprints.materials[m].name + " " + (i + 1) }));
}

export function siteProblem(game, db, id, col, size = {}) {
  const w = ensureDiorama(game.jar), b = db.plans[id];
  if (w.kind !== "model") return "請在模型瓶裡使用。";
  if (!b) return "沒有這張藍圖。";
  if (!game.player.plans.includes(id)) return "請先在商店買這張藍圖。";
  const spec = siteSpec(db, id, size);
  if (spec.deluxe) col = 0;
  if (col < 0 || col + spec.w > DIO.cols) return "右邊要留 " + spec.w + " 欄的空間。";
  for (const s of w.sites) if (col < s.col + s.w && s.col < col + spec.w) return "這裡已經有別的建築了。";
  const cells = w.cols.slice(col, col + spec.w);
  const need = b.need ?? {};
  if (need.on_pool && !cells.some(hasWater)) return b.name + "要蓋在水上，請先倒水做出水池。";
  if (!need.on_pool && cells.some(hasWater)) return "這裡有水，換個位置，或先撈水、堆土。";
  if (need.pool && ![w.cols[col - 1], w.cols[col + spec.w], ...cells].some(hasWater)) return b.name + "旁邊要有水池。";
  if (need.tree && !w.decor.some((d) => d.sp === "tree" && d.col >= col - 1 && d.col <= col + spec.w)) return b.name + "旁邊要有一棵樹（從採集盒放進來）。";
  if (need.flowers_near && w.decor.filter((d) => d.sp === "wildflower" && d.col >= col - 1 && d.col <= col + spec.w).length < need.flowers_near) return b.name + "旁邊要有 " + need.flowers_near + " 朵花。";
  return "";
}

export function placeSite(game, db, id, col, size = {}) {
  const err = siteProblem(game, db, id, col, size);
  if (err) return { error: err };
  const w = game.jar, spec = siteSpec(db, id, size);
  const site = { uid: w.dioUid++, id, col: spec.deluxe ? 0 : col, ...spec, index: 0, done: false, skillSum: 0, skillCount: 0 };
  site.steps = siteSteps(db, site).length;
  w.sites.push(site);
  return { site };
}

export function removeSite(w, uid) {
  const i = w.sites.findIndex((s) => s.uid === uid && !s.done && s.index === 0);
  if (i < 0) return false;
  w.sites.splice(i, 1);
  if (w.build?.site === uid) w.build = null;
  return true;
}

export const nextSite = (w) => w.sites.find((s) => !s.done);

function materialFor(step, bag) {
  if (step.material === "plant") return null;
  return [step.material, ...(step.alternatives ?? [])].find((k) => (bag[k] ?? 0) >= 1);
}

/**
 * 工匠蓋造景裡的建築：做一件 → 長鑷子送進去 → 吊籃定位。由 stepModel 在白天、沒有桌上加工時呼叫。
 * 回傳 true 表示這一步有在施工。
 */
export function stepSites(game, db, w, crew, assignDesk) {
  const site = nextSite(w);
  if (!site) return false;
  const steps = siteSteps(db, site);
  const b = w.build?.site === site.uid ? w.build : (w.build = { site: site.uid, phase: "craft", work: 0, material: null });
  const step = steps[site.index];
  if (!step) { finishSite(w, db, site); return true; }
  if (b.phase === "insert") { b.phase = "basket"; return true; }
  if (b.phase === "basket") {
    for (const h of crew) { site.skillSum += ++h.skill; site.skillCount++; }
    site.contributors ??= {};
    for (const h of crew) site.contributors[h.uid] = personName(h);
    site.index++;
    b.phase = "craft"; b.work = 0; b.material = null;
    if (site.index >= steps.length) finishSite(w, db, site);
    return true;
  }
  if (!b.work && !b.material) {
    if (step.material === "plant") {
      // 精緻小屋的花園：瓶子裡有乾燥的花或苔蘚就用上，沒有就略過
      site.plant = w.decor.find((d) => ["moss", "wildflower", "grass"].includes(d.sp))?.sp ?? null;
      b.material = "plant";
    } else {
      const m = materialFor(step, game.player.bag);
      w.siteMissing = m ? null : step.material;
      if (!m) return false;
      game.player.bag[m] -= 1;
      b.material = m;
    }
  }
  for (const [i, h] of crew.entries()) {
    delete h.mem.fun;
    assignDesk(w, h, i === 0 ? "saw" : i === 1 ? "plane" : "paint", [101, 214, 335][i], [551, 566, 543][i], i === 2);
  }
  if (w.rush) site.rushed = true;
  b.work += crew.reduce((s, h) => s + 1 + Math.min(1, (h.skill ?? 0) * 0.03), 0) * db.config.step_minutes / 60 * (w.rush ? 1.6 : 1);
  if (b.work >= step.hours - 1e-8) { b.work = step.hours; b.phase = "insert"; }
  return true;
}

function finishSite(w, db, site) {
  site.done = true;
  site.index = site.steps;
  w.build = null;
  const q = siteQuality(site);
  w.log.push({ seq: ++w.logSeq, t: w.time, ev: "model", text: db.plans[site.id].name + "完成！品質 " + q });
  w.toasts.push({ text: db.plans[site.id].name + "完成！品質 " + q });
}

export function siteQuality(site) {
  const avg = site.skillCount ? site.skillSum / site.skillCount : 0;
  return Math.min(100, 55 + Math.min(25, Math.round(avg * 1.5)) + (site.deluxe ? 10 : 0) + (site.plant ? 5 : 0) - (site.rushed ? 15 : 0));
}

// ---------------- 估價（和養殖瓶一樣五項，生命／生態換成工藝／細節） ----------------
export function appraiseDiorama(w, db) {
  ensureDiorama(w);
  const sections = [];
  const section = (name, lines) => { const total = lines.reduce((s, [, v]) => s + v, 0); sections.push({ name, lines, total }); return total; };
  const built = w.sites.filter((s) => s.done), building = w.sites.filter((s) => !s.done && s.index > 0);
  const qs = built.map(siteQuality);
  const avgQ = qs.length ? qs.reduce((a, b) => a + b, 0) / qs.length : 0;
  section("工藝", [
    ["完成 " + built.length + " 棟，平均品質 " + Math.round(avgQ), Math.round(avgQ * 1.2)],
    ["精緻大型模型", built.filter((s) => s.deluxe).length * 30],
    ["趕工", -built.filter((s) => s.rushed).length * 10],
  ]);
  const kinds = new Set(w.decor.map((d) => d.sp));
  section("細節", [
    ["乾燥裝飾 " + w.decor.length + " 件", Math.min(60, w.decor.length * 4)],
    ["裝飾種類 " + kinds.size + " 種", kinds.size * 6],
    ["小屋花園", built.filter((s) => s.plant).length * 10],
  ]);
  const sizeOf = (s) => (s.deluxe ? db.kits[db.plans[s.id].kit]?.value ?? db.plans[s.id].value * 3 : db.plans[s.id].value * s.factor);
  const value = section("建築", [...built, ...building].map((s) => {
    const b = db.plans[s.id];
    const label = b.name + (s.deluxe ? "（精緻大型）" : s.factor > 1 ? "（" + (s.floors > 1 ? s.floors + " 層、" : "") + s.w + " 欄）" : "");
    return [label + (s.done ? "" : "（施工中，半價）"), Math.round(sizeOf(s) * (s.done ? 1 : 0.5))];
  }));
  const themes = {};
  for (const s of built) for (const tag of db.plans[s.id].theme) themes[tag] = (themes[tag] ?? 0) + 1;
  const pool = w.cols.some(hasWater);
  const want = db.blueprints.theme_match ?? {};
  const has = (k) => (k === "pool" ? pool : k === "bloom" ? kinds.has("wildflower") : kinds.has(k));
  const nameOf = (k) => (k === "pool" ? "水池" : k === "bloom" ? "花" : db.species[k]?.name ?? k);
  const [tag, n] = Object.entries(themes).sort(([, x], [, y]) => y - x)[0] ?? ["", 0];
  const got = (want[tag] ?? []).filter(has);
  const percent = 15 * Math.max(0, n - 1);
  section("風格", [
    [(db.blueprints.themes[tag] ?? "尚無主題") + " · " + n + " 棟，建築加成 " + percent + "%", Math.round(value * percent / 100)],
    [tag ? (got.length ? "主題搭配：" + got.map(nameOf).join("、") : "主題搭配（可以加：" + (want[tag] ?? []).filter((k) => !has(k)).map(nameOf).join("、") + "）") : "主題搭配（先蓋一棟建築）", Math.min(30, got.length * 10)],
  ]);
  const covered = new Set(w.decor.map((d) => d.col)).size / DIO.cols;
  const heights = w.cols.map((c) => c.soil);
  section("美感", [
    ["裝飾覆蓋 " + Math.round(100 * covered) + "%", Math.round(covered * 30)],
    ["花 " + w.decor.filter((d) => d.sp === "wildflower").length + " 朵", w.decor.filter((d) => d.sp === "wildflower").length * 4],
    ["地形起伏", Math.min(20, Math.round((Math.max(...heights) - Math.min(...heights)) * 4))],
    ["有水池", pool ? 15 : 0],
  ]);
  const sellable = built.length > 0 || w.decor.length > 0;
  return { score: Math.max(0, Math.round(sections.reduce((s, q) => s + q.total, 0))), sections, sellable };
}
