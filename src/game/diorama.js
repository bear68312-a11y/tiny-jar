// 模型瓶的「造景」：玩家在橫躺的瓶子裡堆土、挖土、倒水，擺上乾燥保存的植物和石頭，
// 再選藍圖、決定位置和大小，讓瓶內居民搬運建材、逐件施工。
// 模型瓶沒有生態：水不會乾、植物不會長，擺好的樣子就是作品的樣子。
import { personName, walkTo, depth, DEEP, react } from "../sim/people.js";

// 瓶內可造景的範圍（內部像素，和 render/models.js 的瓶子圖對齊）
export const DIO = { left: 28, right: 352, base: 578, top: 344, cols: 12, soilPx: 10, maxSoil: 8 };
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
  w.entities ??= [];
  w.store ??= {};
  w.storeCol ??= 0;
  w.jobs ??= [];
  w.dioUid ??= 1;
  // 舊存檔：以前模型瓶蓋好的建築沒有記進圖鑑，這裡補記
  w.discovered ??= { species: {}, events: {} };
  for (const s of w.sites) if (s.done) w.discovered.species[s.id] ??= w.time;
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
export function shapeTerrain(w, id, col, db) {
  ensureDiorama(w);
  const cols = w.cols, near = (fn) => { for (const d of [-1, 0, 1]) { const c = cols[col + d]; if (c) fn(c, d ? 0.5 : 1); } };
  let changed = false;
  if (id === "soil" || id === "humus") {
    const c = cols[col], add = Math.min(1, DIO.maxSoil - c.soil); // 一次只填一格
    if (add > 0) { c.soil += add; changed = true; }
  } else if (id === "dig") {
    near((c, f) => { const sub = Math.min(f, c.soil); if (sub > 0) { c.soil -= sub; changed = true; } });
  } else if (id === "water") {
    cols[col].water += 28; changed = true;
  } else if (id === "scoop") {
    near((c, f) => { const sub = Math.min(c.water, 20 * f); if (sub > 0) { c.water -= sub; changed = true; } });
  } else return false;
  if (changed) {
    settleWater(w);
    for (const c of cols) c.water=Math.min(c.water,DIO.base-DIO.top-c.soil*DIO.soilPx);
    if (id==="water" && db) {
      for (const h of w.entities) if (h.state!=="in_home" && Math.abs(h.col-col)<=1) {
        react(w,db,h,"water",col);
        w.splash={col,at:w.time+w.pendingMin};
      }
    }
    keepOnLand(w);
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
  if (!Number.isInteger(col) || col < 0 || col + spec.w > DIO.cols) return "右邊要留 " + spec.w + " 欄的空間。";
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
  const site = { uid: w.dioUid++, id, col: spec.deluxe ? 0 : col, ...spec, index: 0, done: false, delivered: {}, work: 0, skillSum: 0, skillCount: 0 };
  site.steps = siteSteps(db, site).length;
  w.sites.push(site);
  return { site };
}

// 拆除只計入送達工地的材料。同一種材料合併後取整，尚在搬運的仍留在庫存。
export function refundFor(site) {
  return Object.fromEntries(Object.entries(site.delivered ?? {}).map(([key,n])=>[key,Math.floor(n/2)]).filter(([,n])=>n));
}

export function removeSite(w, uid) {
  const i=w.sites.findIndex(s=>s.uid===uid);
  if (i<0) return false;
  const [s]=w.sites.splice(i,1);
  for (const [k,n] of Object.entries(refundFor(s))) w.store[k]=(w.store[k]??0)+n;
  for (const h of w.entities) {
    if (h.mem.home===uid) {
      delete h.mem.home;
      delete h.mem.indoors;
      h.flags.homeless=true;
      if (h.state==="in_home") h.state="sleep";
    }
    if (h.mem.cargo?.uid===uid) delete h.mem.cargo;
  }
  keepOnLand(w);
  delete w.siteMissing;
  return true;
}

export const nextSite = w => w.sites.find(s=>!s.done);
export const safeCol = (w,i) => !!w.cols[i] && depth(w,i)<=DEEP;
export function reachable(w,from,to) {
  if (!safeCol(w,to)) return false;
  for (let i=from; i!==to; i+=Math.sign(to-from)) if (!safeCol(w,i)) return false;
  return true;
}

// 玩家把腳下挖成水池或拆橋時，居民移往最近的岸。全瓶淹水時原地等待撈水。
export function keepOnLand(w) {
  for (const h of w.entities) {
    if (safeCol(w,h.col)) continue;
    const land=w.cols.map((_,i)=>i).filter(i=>safeCol(w,i)).sort((a,b)=>Math.abs(a-h.col)-Math.abs(b-h.col));
    if (land.length) h.col=land[0];
    delete h.mem.from;
  }
}

// 站在工地範圍內施工，水上建築可從任一岸接手。
export function workColumn(w,h,s) {
  const mid=s.col+(s.w-1)/2;
  const spots=Array.from({length:s.w},(_,i)=>s.col+i).sort((a,b)=>Math.abs(a-mid)-Math.abs(b-mid));
  if (s.id==="bp_bridge" || s.id==="bp_ship") spots.push(s.col-1,s.col+s.w);
  return spots.find(i=>reachable(w,h.col,i));
}

export function siteBase(w,db,s) {
  const cells=w.cols.slice(s.col,s.col+s.w);
  const afloat=db.plans[s.id].need?.on_pool && cells.some(hasWater);
  return Math.round(DIO.base-Math.max(...cells.map(c=>c.soil*DIO.soilPx+(afloat?c.water:0))))+(afloat?3:0);
}

// 每一段只領一件，抵達後才扣庫存。中途收回居民或展示都不會吞掉材料。
export function stepSites(w,db,people) {
  let s=nextSite(w);
  // 前面的工地隔著深水，先把排在後面的橋蓋好，免得整條佇列卡住。
  const accessible=site=>people.some(h=>workColumn(w,h,site)!=null);
  if (s && !accessible(s)) s=w.sites.find(b=>!b.done && b.id==="bp_bridge" && accessible(b))??s;
  w.activeSite=s?.uid;
  delete w.siteMissing;
  if (!s) return false;
  const step=siteSteps(db,s)[s.index];
  if (!step) { finishSite(w,db,s); return true; }
  if (!s.material && step.material==="plant") {
    s.plant=w.decor.find(d=>["moss","wildflower","grass"].includes(d.sp))?.sp ?? null;
    s.material="plant";
  }
  const choices=[step.material,...(step.alternatives??[])];
  if (step.part==="ropes") choices.unshift("silk");
  const key=choices.find(k=>w.store[k]>=1);
  if (!s.material && !key) { w.siteMissing=step.material; return false; }
  let active=false;
  const builders=[];
  for (const h of people) {
    const spot=workColumn(w,h,s);
    if (spot==null) continue;
    active=true;
    const m=h.mem;
    delete m.fun;
    if (!s.material) {
      if (m.cargo?.uid!==s.uid || m.cargo.index!==s.index || m.cargo.key!==key) {
        let depot=w.storeCol;
        // 庫存全瓶共用，領料點被水隔開時，在同一側最近的岸邊領取。
        if (!reachable(w,h.col,depot)) {
          depot=h.col;
          const dir=Math.sign(w.storeCol-h.col);
          while (dir && depot!==w.storeCol && safeCol(w,depot+dir)) depot+=dir;
        }
        h.state="walk";
        if (h.col!==depot) { walkTo(w,h,depot); continue; }
        m.cargo={uid:s.uid,index:s.index,key};
      }
      h.state="carry";
      if (h.col!==spot) { walkTo(w,h,spot); continue; }
      w.store[key]--;
      s.delivered[key]=(s.delivered[key]??0)+1;
      s.material=key;
      if (key==="silk") s.silk=true;
    }
    delete m.cargo;
    if (h.col!==spot) { h.state="walk"; walkTo(w,h,spot); continue; }
    h.state="build";
    builders.push(h);
    (s.contributors??={})[h.uid]=personName(h);
    s.work+=(h.stage===0 ? .5 : 1)*(1+Math.min(1,h.skill*.03))*db.config.step_minutes/60;
  }
  if (!active) { w.siteMissing="blocked"; return false; }
  if (builders.length && s.work+1e-8>=step.hours) {
    for (const h of builders) { s.skillSum+=++h.skill; s.skillCount++; }
    for (const h of w.entities) if (h.mem.cargo?.uid===s.uid) delete h.mem.cargo;
    s.index++;
    s.work=0;
    delete s.material;
    if (s.index>=s.steps) finishSite(w,db,s);
  }
  return true;
}

function finishSite(w, db, site) {
  site.done = true;
  w.discovered ??= { species: {}, events: {} };
  w.discovered.species[site.id] ??= w.time; // 模型瓶蓋好的建築也記進圖鑑
  site.index = site.steps;
  if (w.log.length>=80) w.log.shift();
  const q = siteQuality(site);
  w.log.push({ seq: ++w.logSeq, t: w.time, ev: "model", text: db.plans[site.id].name + "完成！品質 " + q });
  w.toasts.push({ text: db.plans[site.id].name + "完成！品質 " + q });
}

export function siteQuality(site) {
  const avg = site.skillCount ? site.skillSum / site.skillCount : 0;
  return Math.min(100, 55 + Math.min(25, Math.round(avg * 1.5)) + (site.deluxe ? 10 : 0) + (site.plant ? 5 : 0) + (site.silk ? 5 : 0) + (site.pigment ? 5 : 0) - (site.rushed ? 15 : 0));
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
