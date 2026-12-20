// 文明線：生態夠豐富、夠穩定時，小小人自然誕生；之後靠著瓶中的生態採集、砍柴、種田、燒磚、蓋房子，
// 一步步從部落走到現代都市。人和建築都是個體（建築的 archetype 是 "building"），這裡負責：
//   誕生條件 → 每個小人的工作（behaviors 呼叫 humanAct）→ 糧食與人口 → 建築規劃 → 時代前進或倒退 → 空氣污染。
// 參數全部在 data/civ.json。

import { walkTo, pastime } from "./people.js";
import { addEntity, emit, killEntity, livingOf } from "./world.js";
import { rngNext, rngChance } from "./rng.js";

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const isNight = (world) => world.env.light < 3;

export const humansOf = (world) => world.entities.filter((e) => e.sp === "human" && !e.dead && !e.removed);
export const buildingsOf = (world, db) => world.entities.filter((e) => !e.removed && db.species[e.sp]?.archetype === "building");
const doneOf = (world, db, kind) => buildingsOf(world, db).filter((b) => b.state === "done" && (!kind || b.sp === kind));

/** 生態指標：植物數量、動物種類數 */
function ecoStats(world, db) {
  const animals = new Set();
  for (const e of world.entities) if (!e.dead && !e.removed && db.species[e.sp].kingdom === "animal") animals.add(e.sp);
  return { plants: world.env.n_plant || 0, animals: animals.size };
}

/** 給畫面用：目前時代、人口、資源 */
export function civInfo(world, db) {
  const civ = world.civ;
  if (!civ || civ.lost || !db.civ) return null;
  if (world.kind === "jar") return { name: "瓶中聚落", icon: "⌂", pop: humansOf(world).length,
    food: civ.food, wood: civ.store?.wood ?? 0, housing: doneOf(world,db).reduce((n,b) => n + (db.plans[b.sp]?.housing ?? 0), 0) };
  const era = db.civ.eras[civ.era];
  return { era: civ.era, name: era.name, icon: era.icon, pop: humansOf(world).length, food: civ.food, wood: civ.wood, brick: civ.brick, housing: housingOf(world, db) };
}

function housingOf(world, db) {
  let n = 0;
  for (const b of doneOf(world, db)) n += db.civ.buildings[b.sp]?.housing ?? 0;
  return n;
}

/** 被建築或樹佔住的欄位 */
function occupied(world, db) {
  const occ = new Set();
  for (const b of buildingsOf(world, db)) for (let i = 0; i < (b.mem.w || 1); i++) occ.add(b.col + i);
  for (const e of world.entities) if (!e.dead && !e.removed && e.sp === "tree" && e.stage >= 2) occ.add(e.col);
  return occ;
}

// ---------------- 誕生 ----------------
function checkEmergence(world, db, dtH) {
  const E = db.civ.emerge;
  if (world.civ?.lost && world.time - world.civ.lostAt < E.cooldown_h * 60) return;
  const eco = ecoStats(world, db);
  const avgWater = world.cols.reduce((a, c) => a + c.water, 0) / world.cols.length;
  const tree = world.entities.find((e) => e.sp === "tree" && !e.dead && !e.removed && db.species.tree.stages[e.stage].stage === "mature");
  const ok = eco.plants >= E.min_plants && eco.animals >= E.min_animal_species && (!E.need_mature_tree || tree) && avgWater >= E.min_avg_water;
  world.civReady = ok ? (world.civReady || 0) + dtH : Math.max(0, (world.civReady || 0) - dtH * 2);
  if (world.civReady >= E.ready_h / 2) emit(world, db, "civ_ready", null, { firstOnly: true });
  if (world.civReady < E.ready_h) return;
  world.civReady = 0;
  const col = tree ? tree.col : Math.floor(world.cols.length / 2);
  const first = [];
  for (let i = 0; i < E.start_pop; i++) {
    const h = addEntity(world, db, "human", { col: clamp(col + (i ? 1 : -1), 0, world.cols.length - 1), stage: "adult", origin: "nature" });
    if (h) { h.state = "gather"; first.push(h); }
  }
  world.civ = { era: 0, eraH: 0, hours: 0, food: E.start_food, wood: 0, brick: 0, badH: 0, barrenH: 0, lost: false, born: world.time };
  emit(world, db, "humans_appear", first[0]);
}

// ---------------- 每一步 ----------------
export function updateCiv(world, db, dtH) {
  const C = db.civ;
  world.env.pollution ??= 0;
  if (!C) return;
  if (!world.civ || world.civ.lost) {
    checkEmergence(world, db, dtH);
    world.env.pollution = Math.max(0, world.env.pollution - 0.01 * dtH);
    if (!world.civ || world.civ.lost) return;
  }
  const civ = world.civ;
  civ.hours += dtH;
  civ.eraH += dtH;
  const people = humansOf(world);
  if (!people.length) return civ.frozen ? undefined : collapse(world, db);

  const W = C.work;
  const eco = ecoStats(world, db);
  civ.eco = eco;

  // 吃飯
  let eat = 0;
  for (const h of people) eat += (h.stage === 0 ? W.child_eat_per_h : W.eat_per_h) * dtH;
  // 田地自己也會長（有人照顧會更多，在 humanAct 裡加）
  for (const f of doneOf(world, db, "field")) civ.food += C.buildings.field.food_per_h * 0.5 * fieldFactor(world.cols[f.col]) * dtH;
  civ.food -= eat;
  if (civ.food < 0) {
    civ.food = 0;
    civ.starving = true;
    emit(world, db, "civ_starving", people[0], { firstOnly: true });
    for (const h of people) {
      h.hp -= W.starve_hp_per_h * dtH * (world.gentle ? db.config.offline.damage_mul : 1);
      h.flags.starving = true;
    }
  } else {
    civ.starving = false;
    for (const h of people) delete h.flags.starving;
  }

  // 生小孩：存糧夠、有地方住、有兩個大人
  const housing = housingOf(world, db);
  const adults = people.filter((h) => h.stage === 1).length;
  if (civ.food > people.length * 3 && housing > people.length && adults >= 2 && rngChance(world, W.birth_per_h * dtH)) {
    const home = doneOf(world, db).find((b) => C.buildings[b.sp]?.housing);
    const child = addEntity(world, db, "human", { col: home?.col ?? people[0].col, stage: "child", origin: "nature" });
    if (child) { child.state = "play"; civ.food -= 2; emit(world, db, "human_born", child); }
  }

  // 倉庫有上限
  const S = C.storage ?? {};
  civ.food = Math.min(civ.food, Math.max(20, people.length * (S.food_per_pop ?? 25)));
  civ.wood = Math.min(civ.wood, S.wood ?? 60);
  civ.brick = Math.min(civ.brick, S.brick ?? 120);
  // 野外的村莊（frozen）照常過日子，但不會自己擴建或換時代
  if (!civ.frozen) {
    plan(world, db, people.length, housing);
    eras(world, db, people.length, eco, dtH);
  }
  pollution(world, db, eco, dtH);
}

const fieldFactor = (col) => clamp(col.nutrients / 50, 0.2, 1.2) * (col.water > 8 ? 1 : 0.4);

function collapse(world, db) {
  const civ = world.civ;
  for (const b of buildingsOf(world, db)) b.state = "ruin";
  civ.lost = true;
  civ.lostAt = world.time;
  world.civReady = 0;
  emit(world, db, "civ_lost", null);
}

// ---------------- 建築規劃 ----------------
const HOUSING_BY_ERA = ["hut", "hut", "house", "brick_house", "apartment"];

function plan(world, db, pop, housing) {
  const C = db.civ, civ = world.civ;
  const all = buildingsOf(world, db);
  if (all.some((b) => b.state === "construct")) return; // 一次蓋一棟
  const count = (k) => all.filter((b) => b.sp === k && b.state !== "ruin").length + all.filter((b) => b.mem.upgrade === k).length;
  const can = (k) => C.buildings[k].era <= civ.era && count(k) < C.buildings[k].max;
  const wants = [];
  if (can("campfire") && count("campfire") === 0) wants.push(["campfire"]);
  // 升級：舊房子換成這個時代的房子
  for (const [k, d] of Object.entries(C.buildings)) {
    if (!d.replaces || d.era > civ.era || count(k) >= d.max) continue;
    const old = all.find((b) => b.sp === d.replaces && b.state === "done");
    if (old) wants.push([k, old]);
  }
  const homeKind = HOUSING_BY_ERA[civ.era];
  if (housing < pop + 1 && can(homeKind)) wants.push([homeKind]);
  if (can("field") && count("field") < Math.ceil(pop / 3)) wants.push(["field"]);
  if (can("street_lamp")) wants.push(["street_lamp"]);
  if (can("power_pole")) wants.push(["power_pole"]);
  for (const [kind, old] of wants) {
    const d = C.buildings[kind];
    const cost = d.cost;
    if ((cost.wood ?? 0) > civ.wood || (cost.brick ?? 0) > civ.brick) { civ.needs = cost; return; } // 存材料中
    if (old) {
      // 新的比較寬：往右（或往左）擴建，旁邊的草屋和遺跡會併進來
      if (d.w > (old.mem.w || 1)) {
        let col = old.col;
        if (!spanFree(world, db, col, d.w, old, true)) col = old.col - (d.w - (old.mem.w || 1));
        if (col < 0 || !spanFree(world, db, col, d.w, old, true)) continue;
        for (const b of buildingsOf(world, db)) if (b !== old && (b.sp === "hut" || b.state === "ruin") && b.col < col + d.w && b.col + (b.mem.w || 1) > col) b.removed = true;
        old.col = col;
      }
      old.mem.upgrade = kind;
      old.state = "construct";
      old.stock = 0;
    } else {
      const col = findSite(world, db, d.w);
      if (col < 0) continue;
      const site = addEntity(world, db, kind, { col, origin: "nature", state: "construct" });
      if (!site) continue;
      site.mem.w = d.w;
      site.stock = 0;
      clearLand(world, db, col, d.w);
    }
    civ.wood -= cost.wood ?? 0;
    civ.brick -= cost.brick ?? 0;
    civ.needs = null;
    return;
  }
  civ.needs = null;
}

function spanFree(world, db, col, w, self = null, mergeHuts = false) {
  const occ = new Set();
  for (const b of buildingsOf(world, db)) {
    if (b === self || b.state === "ruin" || mergeHuts && b.sp === "hut" && b.state === "done") continue;
    for (let i = 0; i < (b.mem.w || 1); i++) occ.add(b.col + i);
  }
  for (const e of world.entities) if (!e.dead && !e.removed && e.sp === "tree" && e.stage >= 2) occ.add(e.col);
  for (let i = 0; i < w; i++) {
    const c = col + i;
    if (c >= world.cols.length || occ.has(c) || world.cols[c].soil < 0.8) return false;
  }
  return true;
}

/** 找一塊 w 欄寬、有土、沒被佔用的地；離營火越近越好。遺跡可以拆掉重蓋 */
function findSite(world, db, w) {
  const n = world.cols.length;
  const fire = buildingsOf(world, db).find((b) => b.sp === "campfire" && b.state !== "ruin");
  const center = fire ? fire.col : Math.floor(n / 2);
  let best = -1, bestD = Infinity;
  for (let c = 0; c + w <= n; c++) {
    if (!spanFree(world, db, c, w)) continue;
    const d = Math.abs(c + (w - 1) / 2 - center);
    if (d < bestD) { bestD = d; best = c; }
  }
  if (best >= 0) for (const r of buildingsOf(world, db)) if (r.state === "ruin" && r.col < best + w && r.col + (r.mem.w || 1) > best) r.removed = true;
  return best;
}

/** 蓋房子前清掉地上的小植物 */
function clearLand(world, db, col, w) {
  for (const e of world.entities) {
    if (e.dead || e.removed || e.col < col || e.col >= col + w) continue;
    const sp = db.species[e.sp];
    if (sp.kingdom !== "plant" || e.sp === "tree") continue;
    if (killEntity(world, db, e, "被開墾")) emit(world, db, "land_cleared", e, { firstOnly: true });
  }
}

function finishBuilding(world, db, b) {
  if (b.mem.upgrade) {
    b.sp = b.mem.upgrade;
    b.mem.w = db.civ.buildings[b.sp].w;
    delete b.mem.upgrade;
    if (!world.discovered.species[b.sp]) world.discovered.species[b.sp] = world.time;
  }
  b.state = "done";
  b.stock = 1;
  emit(world, db, "building_done", b);
  if (b.sp === "campfire") emit(world, db, "campfire_lit", b, { firstOnly: true });
  if (b.sp === "hut") emit(world, db, "hut_built", b, { firstOnly: true });
}

// ---------------- 時代 ----------------
function eras(world, db, pop, eco, dtH) {
  const C = db.civ, civ = world.civ;
  const next = C.eras[civ.era + 1];
  if (next) {
    const n = next.need;
    const built = Object.entries(n.built ?? {}).every(([k, v]) => doneOf(world, db, k).length >= v);
    if (pop >= (n.pop ?? 0) && civ.food >= (n.food ?? 0) && civ.wood >= (n.wood ?? 0) && eco.animals >= (n.eco ?? 0) && built && civ.eraH >= (n.hours ?? 0)) {
      civ.era += 1;
      civ.eraH = 0;
      civ.badH = 0;
      emit(world, db, `era_${civ.era}`, humansOf(world)[0]);
      return;
    }
  }
  // 倒退：人太少，或植物太少太久
  if (civ.era === 0) return;
  const D = C.decline;
  const need = C.eras[civ.era].need?.pop ?? 0;
  civ.badH = pop < need * D.pop_ratio ? civ.badH + dtH : Math.max(0, civ.badH - dtH);
  civ.barrenH = eco.plants < D.min_plants ? civ.barrenH + dtH : Math.max(0, civ.barrenH - dtH);
  if (civ.badH > D.hours || civ.barrenH > D.barren_hours) {
    const lostEra = civ.era;
    civ.era -= 1;
    civ.eraH = 0; civ.badH = 0; civ.barrenH = 0;
    // 這個時代的建築變成遺跡
    for (const b of buildingsOf(world, db)) if ((C.buildings[b.sp]?.era ?? 0) >= lostEra) b.state = "ruin";
    emit(world, db, "civ_decline", humansOf(world)[0]);
  }
}

function pollution(world, db, eco, dtH) {
  const P = db.civ.pollution;
  const apts = doneOf(world, db, "apartment").length, poles = doneOf(world, db, "power_pole").length;
  const trees = world.entities.filter((e) => e.sp === "tree" && !e.dead && e.stage >= 3).length;
  const env = world.env;
  env.pollution = clamp(env.pollution + (apts * P.apartment_per_h + poles * P.pole_per_h - trees * P.tree_clean_per_h - eco.plants * P.plant_clean_per_h) * dtH, 0, 1);
  if (env.pollution > 0.5) emit(world, db, "smog", null, { firstOnly: true });
}

// ---------------- 每個小人的工作 ----------------
export function humanAct(world, db, ent, b, dtH) {
  const civ = world.civ;
  if (!civ || civ.lost || !db.civ) { ent.state = "play"; return; }
  const C = db.civ, W = C.work;
  const n = world.cols.length;
  const move = to => walkTo(world,ent,to);
  const home = homeOf(world, db, ent);

  const shy = ent.mem.shyUntil > world.time || (ent.state === "shy" && home && home.col !== ent.col);
  if (shy || ent.mem.traveler) {
    const target = home?.col ?? db.wild.village.buildings[0].col;
    ent.state = shy ? "shy" : "traveler";
    if (move(target)) delete ent.mem.traveler;
    return;
  }

  if (world.kind!=="wild" && world.reactions?.some(r=>r.uid===ent.uid)) return;
  if (world.kind==="wild" && pastime(world,db,ent,!!ent.mem.fun || ent.stage===0 || isNight(world) || !(ent.mem.jobT>dtH))) return;
  // 晚上回家睡覺
  if (isNight(world)) {
    const hc = home ? home.col : ent.col;
    ent.state = move(hc) ? "sleep" : "walk_home";
    ent.mem.jobT = 0;
    return;
  }
  if (ent.stage === 0) { // 小孩在家附近玩
    ent.state = "play";
    if (rngNext(world) < 0.3) move(clamp(ent.col + (rngNext(world) < 0.5 ? -1 : 1), 0, n - 1));
    return;
  }

  ent.mem.jobT = (ent.mem.jobT || 0) - dtH;
  if (ent.mem.jobT <= 0 || !ent.mem.job) pickJob(world, db, ent);
  const job = ent.mem.job;
  const target = targetOf(world, db, ent, job);
  if (target < 0) { ent.mem.jobT = 0; ent.state = "wander"; return; }
  if (!move(target)) { ent.state = job; return; }
  ent.state = job;
  const col = world.cols[ent.col];
  switch (job) {
    case "gather": {
      const eco = civ.eco ?? { plants: 0, animals: 0 };
      const f = clamp(eco.plants / 8, 0, 1) * 0.6 + clamp(eco.animals / 5, 0, 1) * 0.4;
      civ.food += W.gather_per_h * f * dtH;
      break;
    }
    case "farm": {
      civ.food += C.buildings.field.food_per_h * 0.5 * fieldFactor(col) * dtH;
      col.nutrients = Math.max(0, col.nutrients - 0.12 * dtH);
      break;
    }
    case "chop": {
      const tree = world.entities.find((e) => e.sp === "tree" && !e.dead && !e.removed && e.col === ent.col && e.stage >= 3);
      if (tree) {
        civ.wood += W.chop_per_h * dtH;
        tree.hp -= W.chop_tree_hp_per_h * dtH;
        // 早期的人只修剪；村莊時代以後會整棵砍倒
        if ((civ.era < 2 || civ.frozen) && tree.hp < 0.45) ent.mem.jobT = 0;
        if (tree.hp <= 0.05 && killEntity(world, db, tree, "被砍伐")) emit(world, db, "tree_cut", tree);
      } else {
        civ.wood += W.scrap_wood_per_h * dtH;
        const scrap = world.entities.find((e) => e.dead && !e.removed && e.col === ent.col && e.mass > 0);
        if (scrap) scrap.mass -= 0.03 * dtH;
      }
      break;
    }
    case "brick": {
      if (col.soil > 1.5) {
        civ.brick += W.brick_per_h * dtH;
        col.soil = Math.max(1.2, col.soil - W.brick_soil_per_h * dtH);
        emit(world, db, "brick_dig", ent, { firstOnly: true });
      } else ent.mem.jobT = 0;
      break;
    }
    case "build": {
      const site = buildingsOf(world, db).find((x) => x.state === "construct");
      if (!site) { ent.mem.jobT = 0; break; }
      const kind = site.mem.upgrade ?? site.sp;
      // 舊規則的村莊只會蓋時代建築；遇到不認得的工地（例如藍圖建築）就不要動它，免得整個模擬出錯
      if (!C.buildings[kind]) { ent.mem.jobT = 0; break; }
      site.stock += dtH / C.buildings[kind].work;
      if (site.stock >= 1) finishBuilding(world, db, site);
      break;
    }
  }
}

function homeOf(world, db, ent) {
  const homes = doneOf(world, db).filter((b) => db.civ.buildings[b.sp]?.housing);
  if (!homes.length) return null;
  let h = homes.find((x) => x.uid === ent.mem.home);
  if (!h) {
    // 分配到還有空位的房子
    const C = db.civ.buildings;
    const people = humansOf(world);
    h = homes.find((x) => people.filter((p) => p.mem.home === x.uid).length < (C[x.sp].housing ?? 0)) ?? homes[0];
    ent.mem.home = h.uid;
  }
  return h;
}

function pickJob(world, db, ent) {
  const civ = world.civ, C = db.civ;
  const pop = humansOf(world).length;
  const site = buildingsOf(world, db).some((x) => x.state === "construct");
  const fields = doneOf(world, db, "field").length;
  const hasTree = world.entities.some((e) => e.sp === "tree" && !e.dead && !e.removed && e.stage >= 3 && (civ.era >= 2 || e.hp > 0.45));
  const needs = civ.needs ?? {};
  const w = {
    build: site ? 3 : 0,
    gather: civ.food < pop * 4 ? 3 : 0.6,
    farm: fields ? (civ.food < pop * 6 ? 2.5 : 0.8) : 0,
    chop: civ.era < 3 || needs.wood ? (civ.wood < (needs.wood ?? 12) ? 2.2 : 0.4) * (hasTree ? 1 : 0.5) : 0.2,
    brick: civ.era >= 3 ? (civ.brick < (needs.brick ?? 20) ? 2.4 : 0.4) : 0,
  };
  const total = Object.values(w).reduce((a, b) => a + b, 0);
  let r = rngNext(world) * total;
  let job = "gather";
  for (const [k, v] of Object.entries(w)) if ((r -= v) < 0) { job = k; break; }
  ent.mem.job = job;
  ent.mem.jobT = C.work.job_h;
}

function targetOf(world, db, ent, job) {
  const n = world.cols.length;
  const nearest = (pred) => {
    for (let d = 0; d < n; d++) for (const i of [ent.col - d, ent.col + d]) if (i >= 0 && i < n && pred(i)) return i;
    return -1;
  };
  switch (job) {
    case "build": { const s = buildingsOf(world, db).find((x) => x.state === "construct"); return s ? s.col : -1; }
    case "farm": { const f = doneOf(world, db, "field"); return f.length ? f[ent.uid % f.length].col : -1; }
    case "gather": return nearest((i) => world.cols[i].n_plant > 0 || world.cols[i].n_seed > 0);
    case "chop": {
      const ok = (e) => e.sp === "tree" && !e.dead && !e.removed && e.stage >= 3 && (world.civ.era >= 2 || e.hp > 0.45);
      const t = world.entities.find(ok);
      return t ? t.col : nearest((i) => world.cols[i].n_dead > 0);
    }
    case "brick": {
      let best = -1, bs = 1.5;
      for (let i = 0; i < n; i++) if (world.cols[i].soil > bs) { bs = world.cols[i].soil; best = i; }
      return best;
    }
  }
  return -1;
}

export const civLiving = (world) => livingOf(world, "human").length;
