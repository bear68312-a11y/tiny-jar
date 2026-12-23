// 瓶內工坊只處理玩家排定的工程。物資由共用背包送入各瓶，再由工人送到工地。
import { pastime, walkTo, workSpot } from "./people.js";
import { addEntity, emit, livingOf } from "./world.js";
import { doJob, growFarms, farmCount, jobOn } from "./jobs.js";

export const hasPool = col => (col.pool ?? 0) > 8;

// 「小小人自己蓋」的時代建築（草屋、木屋、磚房、公寓、田、營火、路燈、電線桿）也當成一種藍圖：
// 規格來自 civ.json 的 buildings，材料只有木材和磚。藍圖優先，這些只在空閒、材料夠的時候蓋。
const autoCache = new WeakMap();
export function autoPlans(db) {
  let m = autoCache.get(db);
  if (m) return m;
  m = {};
  for (const [id, b] of Object.entries(db.civ.buildings)) {
    const cost = {};
    if (b.cost.wood) cost.wood = b.cost.wood;
    if (b.cost.brick) cost.brick = b.cost.brick;
    m[id] = { id, name: db.species[id]?.name ?? id, w: b.w, cost, work: b.work, housing: b.housing ?? 0, food_per_h: b.food_per_h ?? 0,
      value: Math.round(8 + b.work * 1.5), theme: b.era >= 3 ? ["town"] : ["village"], era: b.era, max: b.max, auto: true };
  }
  autoCache.set(db, m);
  return m;
}
export const planOf = (db, sp) => db.plans[sp] ?? autoPlans(db)[sp];
export const isAlive = e => !e.removed && !e.dead;
export const isBloom = (e, db) => db.species[e.sp].stages[e.stage].stage === "bloom";

export function treeProblem(world, db, ent) {
  const c = world.cols[ent.col];
  if (c.soil < 2) return "土太淺，樹根伸不下去。請堆到至少兩層。";
  if (c.water < 8 || (!ent.stage && c.humidity < 35)) return "土太乾，請在樹根附近澆水。";
  if (c.light_day < db.config.jar.dark.light_day_below) return "平均光照太弱，請開檯燈或曬太陽。";
  return "";
}

export function siteProblem(world, db, id, col) {
  const b = db.plans[id];
  if (!b || world.kind !== "jar") return "請在新式瓶子裡使用藍圖。";
  const end = col + b.w;
  if (!Number.isInteger(col) || col < 0 || end > world.cols.length) return "右方要留足 " + b.w + " 欄。";
  const need = b.need ?? {}, living = world.entities.filter(isAlive);
  const cells = world.cols.slice(col, end);
  const near = living.filter(e => e.col >= col - 1 && e.col <= end);
  if (living.some(e => db.species[e.sp].archetype === "building" &&
      e.col < end && e.col + (e.mem.w || 1) > col)) return "這裡已有建築或工地。";
  const tree = e => e.sp === "tree" && e.stage === db.species.tree.stageIndex.mature;
  // v0.8：建築可以蓋在樹前面（樹畫在房子後面），不用先挪樹
  if (need.on_pool && !hasPool(cells[0])) return "請點在水池上，水深要超過 8。";
  if (need.pool && ![world.cols[col-1],world.cols[end]].some(c => c && hasPool(c))) return "旁邊需要水池。";
  if (need.soil && cells.some(c => c.soil < need.soil)) return "每欄至少要有 " + need.soil + " 層土。";
  if (need.tree && !near.some(tree)) return "旁邊需要一棵大樹。";
  if (need.pop && livingOf(world,"human").length < need.pop) return "至少需要 " + need.pop + " 位居民。";
  if (need.flowers_near && near.filter(e => isBloom(e,db)).length < need.flowers_near) return "附近要有 " + need.flowers_near + " 朵盛開的花。";
  return "";
}

export function placePlan(game, db, id, col) {
  if (!game.player.plans.includes(id)) return { error: "還沒有這張藍圖。" };
  const error = siteProblem(game.jar, db, id, col);
  if (error) return { error };
  const site = addEntity(game.jar, db, id, {col, state:"construct", origin:"player"});
  site.mem = { w: db.plans[id].w, delivered: {}, work: 0 };
  return { site };
}

export function missing(world, db, site) {
  // 前面工地尚未領走的建材也要預留，才不會把同一批庫存算兩次。
  const stock = {...world.civ.store};
  for (const b of world.entities) {
    if (b.state !== "construct" || !planOf(db,b.sp) || !isAlive(b)) continue;
    const shortage = {};
    for (const [id,n] of Object.entries(planOf(db,b.sp).cost)) {
      const left = (stock[id] ?? 0) + (b.mem.delivered?.[id] ?? 0) - n;
      if (left < 0) shortage[id] = -left;
      stock[id] = Math.max(0,left);
    }
    if (b === site) return shortage;
  }
  return {};
}

export const materialText = (db, cost) => Object.entries(cost).map(([id,n]) => db.blueprints.materials[id].name + " ×" + n).join("、");

// 只採集工地缺的材料。每採一份需一小時，來源耗盡時重新選擇。
function gather(w, db, h, shortage, dt) {
  for (const id of ["wood","stone","brick"]) {
    if (!shortage[id]) continue;
    const source = id === "wood" ? livingOf(w,"tree").find(e => e.stage === db.species.tree.stageIndex.mature && e.hp > .32)
      : id === "stone" ? livingOf(w,"stone")[0] : null;
    const col = id === "brick" ? w.cols.findIndex(c => c.soil >= 2.25) : source?.col;
    if (col == null || col < 0) continue;
    h.state = {wood:"chop", stone:"mining", brick:"brick"}[id];
    const spot=workSpot(w,h,col);
    if (h.col !== spot) { walkTo(w,h,spot); return; }
    const m = h.mem;
    m.effort = (m.material === id ? m.effort : 0) + dt;
    m.material = id;
    if (m.effort < 1 - 1e-8) return;
    m.effort = 0;
    if (id === "wood") source.hp -= .12;
    if (id === "stone") source.removed = true;
    if (id === "brick") {
      const c = w.cols[col];
      c.soil -= .25;
      c.humus = Math.min(c.humus, c.soil);
    }
    w.civ.store[id] = (w.civ.store[id] ?? 0) + 1;
    return;
  }
  h.state = "idle";
}

function work(w, db, h, site, dt) {
  const b = planOf(db,site.sp), m = site.mem, store = w.civ.store;
  // 舊規則時期留下的工地沒有這些欄位（v0.7 誤轉回來的瓶子），補上再繼續蓋
  m.delivered ??= {}; m.work ??= 0; m.w ??= b.w;
  const spot=workSpot(w,h,site.col,b.w);
  const todo = Object.keys(b.cost).filter(k => (m.delivered[k] ?? 0) < b.cost[k]);
  if (todo.length) {
    // 一趟搬同種材料，抵達後才扣庫存，離開的工人不會帶走材料。
    const id = todo.find(k => store[k] > 0);
    if (!id) return gather(w,db,h,missing(w,db,site),dt);
    h.state = "carry";
    if (h.col !== spot) { walkTo(w,h,spot); return; }
    const n = Math.min(store[id], b.cost[id] - (m.delivered[id] ?? 0), 4);
    store[id] -= n;
    m.delivered[id] = (m.delivered[id] ?? 0) + n;
    return;
  }
  if (h.col !== spot) { h.state = "carry"; walkTo(w,h,spot); return; }
  h.state = "build";
  m.work += dt * (h.stage === 0 ? .5 : 1);
  site.stock = Math.min(1,m.work / b.work);
  if (m.work + 1e-8 >= b.work) {
    site.stock = 1;
    site.state = "done";
    emit(w,db,"building_done",site);
    w.toasts.push({text:b.name + "完工了！"});
  }
}

const able = (h) => h.stage === 1 && !h.flags.sick && !h.flags.breathless;

export function updateWorkshop(w, db, dt) {
  const c = w.civ, people = livingOf(w,"human");
  const good = w.env.oxygen > 50 && w.entities.some(e => isAlive(e) && ["animal","human","plant","fungus"].includes(db.species[e.sp].kingdom));
  w.airMinutes = good ? (w.airMinutes ?? 0) + db.config.step_minutes : 0;
  if (w.airMinutes >= 1440) w.airDay = true;
  const homes = [];
  let site, production = 0;
  let autoSite = null;
  for (const e of w.entities) {
    const b = planOf(db,e.sp);
    if (!b || !isAlive(e)) continue;
    // 玩家放的藍圖工地優先，自己蓋的等藍圖都蓋完才動工
    if (e.state === "construct") { if (b.auto) autoSite ??= e; else site ??= e; }
    if (e.state !== "done") continue;
    production += b.food_per_h ?? 0;
    for (let i=0; i<b.housing; i++) homes.push(e);
  }
  site ??= autoSite;
  // 道路：小小人常走、常站的地方，草地慢慢被踩成小路；很久沒人走會長回草
  for (const k of w.cols) if (k.path) k.path = Math.max(0, k.path - dt * 0.004);
  for (const h of people) if (h.state !== "in_home") { const k = w.cols[h.col]; if (k) k.path = Math.min(1, (k.path ?? 0) + dt * 0.03); }
  if (!site && people.length) site = autoBuild(w, db, people.length, homes.length, dt);
  c.food = Math.min(120,c.food + production * dt);
  growFarms(w, db, dt);
  for (const [i,h] of people.entries()) {
    const m = h.mem, home = homes[i];
    m.home = home?.uid;
    const ration = dt * (h.stage === 0 ? db.civ.work.child_eat_per_h : db.civ.work.eat_per_h);
    const hungry = c.food + 1e-8 < ration;
    if (!hungry) c.food = Math.max(0,c.food-ration);
    h.flags.starving = hungry;
    h.flags.homeless = !home;
    // 搬入時有安頓期。補給後可恢復工作，沒有住所也能先搭帳篷。
    const stress = (hungry ? 3 : 0) + (!home ? 1.3 : 0) + (h.flags.sick || h.flags.breathless ? 2 : 0);
    m.mood = Math.max(0,Math.min(100,(m.mood ?? 100) + dt * (stress ? -stress : 6)));
    if (!hungry && !home && planOf(db,site?.sp)?.housing && !h.flags.sick && !h.flags.breathless)
      m.mood = Math.min(100,m.mood + 5 * dt);
    m.badHours = m.mood < 25 ? (m.badHours ?? 0)+dt : 0;
    if (m.badHours >= 24) {
      h.removed = true;
      (w.departures ??= []).push(h);
      emit(w,db,"resident_left",h);
      w.toasts.push({text:db.events.resident_left.log});
      continue;
    }
    // 早上出門：不在屋裡睡了就清掉「在屋裡」
    if (h.state !== "in_home") delete h.mem.indoors;
    if (h.state === "in_home" && w.env.light < 3 && home?.uid === h.mem.indoors) continue; // 睡到天亮
    delete h.mem.indoors;
    // 開著「自己蓋」、還沒有家的大人：白天先備料、蓋房子，不先去玩
    if (!home && w.autoBuild !== false && !hungry && h.stage === 1 && w.env.light >= 3 && !h.flags.sick) {
      if (site?.state === "construct") { work(w, db, h, site, dt); continue; }
      if (prepareStock(w, db, h, dt)) continue;
    }
    if (pastime(w,db,h,!hungry && (w.env.light<3 || site?.state!=="construct"))) continue;
    if (m.mood < 35) { h.state = "unhappy"; continue; }
    if (w.env.light < 3) {
      // 晚上：有床位的人走回自己的房子，走到了就進屋睡覺（畫面上看不到人、窗戶亮燈）；沒有床位的在外面睡
      // 傍晚（21 點前）先在家門口坐著、看看星星，21 點後才進屋
      h.state = "sleep";
      const evening = w.time % 1440 >= 12 * 60 && w.time % 1440 < 21 * 60;
      if (home && !walkTo(w,h,home.col)) h.state="walk_home";
      else if (home && evening) h.state = "sit";
      else if (home) { h.state = "in_home"; h.mem.indoors = home.uid; }
    } else if (able(h) && doJob(w, db, h, dt, true)) { /* 收成、澆水、缺糧採集最優先，餓肚子也會去做 */ }
    else if (site?.state === "construct") work(w, db, h, site, dt);
    else {
      // 有家的大人閒時做農活、備料；開著「自己蓋」時，還沒有家的人也會先備料蓋房子
      const ready=(home || w.autoBuild!==false) && !hungry && h.stage===1 && m.mood>=40 && !h.flags.sick && !h.flags.breathless;
      if (!ready || !(doJob(w,db,h,dt) || prepareStock(w,db,h,dt))) h.state = h.stage === 0 ? "play" : "idle";
    }
  }
}


// ---------------- 小小人自己蓋（開關：world.autoBuild，預設開） ----------------
const HOUSING_BY_ERA = ["hut", "hut", "house", "brick_house", "apartment"];
function autoBuild(w, db, pop, beds, dt) {
  if (w.autoBuild === false) return null;
  const c = w.civ, C = db.civ, A = autoPlans(db);
  c.era ??= 0; c.eraH ??= 0;
  const all = w.entities.filter((e) => isAlive(e) && planOf(db, e.sp));
  const done = (k) => all.filter((e) => e.sp === k && e.state === "done").length + (k === "field" ? farmCount(w) : 0);
  const count = (k) => all.filter((e) => e.sp === k).length;
  // 時代：人數、存糧、已蓋好的房子都達標，再過一段時間就進入下一個時代
  const next = C.eras[c.era + 1];
  if (next) {
    const n = next.need;
    const ok = pop >= (n.pop ?? 0) && c.food >= (n.food ?? 0) && (c.store.wood ?? 0) >= (n.wood ?? 0) &&
      Object.entries(n.built ?? {}).every(([k, v]) => done(k) >= v);
    c.eraH = ok ? c.eraH + dt : 0;
    if (ok && c.eraH >= (n.hours ?? 0)) {
      c.era += 1; c.eraH = 0;
      w.toasts.push({ text: "小小人進入「" + next.name + "」時代！" });
      emit(w, db, `era_${c.era}`, livingOf(w, "human")[0]);
    }
  }
  const can = (k) => A[k] && A[k].era <= c.era && count(k) < A[k].max;
  const wants = [];
  if (can("campfire") && !count("campfire")) wants.push("campfire");
  const home = HOUSING_BY_ERA[c.era];
  if (beds < pop + 1 && can(home)) wants.push(home);
  if (!jobOn(w, "farm") && can("field") && count("field") < Math.ceil(pop / 3)) wants.push("field");
  if (can("street_lamp")) wants.push("street_lamp");
  if (can("power_pole")) wants.push("power_pole");
  for (const k of wants) {
    const b = A[k];
    // 材料夠才動工（自己蓋的不去搶藍圖要用的材料，也不會蓋到一半卡住）
    if (Object.entries(b.cost).some(([m, n]) => (c.store[m] ?? 0) < n)) continue;
    const col = freeSpan(w, db, b.w);
    if (col < 0) continue;
    const site = addEntity(w, db, k, { col, state: "construct", origin: "auto" });
    if (!site) continue;
    site.mem = { w: b.w, delivered: {}, work: 0 };
    return site;
  }
  return null;
}

function freeSpan(w, db, width) {
  const n = w.cols.length, taken = new Set();
  for (const e of w.entities) {
    if (!isAlive(e)) continue;
    if (planOf(db, e.sp) || db.species[e.sp].archetype === "building") for (let i = 0; i < (e.mem?.w || 1); i++) taken.add(e.col + i);
    if (e.sp === "tree" && e.stage >= 2) taken.add(e.col);
  }
  const ok = (c) => !taken.has(c) && w.cols[c].soil >= 0.8 && !hasPool(w.cols[c]);
  const mid = Math.floor(n / 2);
  const order = [...Array(n).keys()].sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
  for (const c of order) if (c + width <= n && [...Array(width).keys()].every((i) => ok(c + i))) return c;
  return -1;
}

export const harvestKeys=["wood","stone","brick"];
export function surplus(w,db) {
  const free={};
  for (const k of harvestKeys) free[k]=Math.floor(w.civ.store[k]??0);
  for (const b of w.entities) {
    if (!isAlive(b) || b.state!=="construct" || !planOf(db,b.sp)) continue;
    for (const k of harvestKeys)
      free[k]-=Math.max(0,(planOf(db,b.sp).cost[k]??0)-(b.mem.delivered?.[k]??0));
  }
  for (const k of harvestKeys) free[k]=Math.max(0,free[k]);
  return free;
}

// 空閒時只修枝、取石屑或取厚土。保留原石與至少四層土，避免破壞既有造景。
function prepareStock(w,db,h,dt) {
  const stock=w.civ.store;
  const tree=livingOf(w,"tree").find(e=>e.stage===db.species.tree.stageIndex.mature && e.hp>.8);
  const stone=livingOf(w,"stone")[0],soil=w.cols.findIndex(c=>c.soil>=4.25);
  const dest={wood:tree?.col,stone:stone?.col,brick:soil};
  // 開著「自己蓋」時多備一些料（草屋要 6 木材），關掉時只備一點點
  // 磚要挖土，時代還用不到磚時只備一點點，免得把土挖光
  const auto=w.autoBuild!==false, era=w.civ.era??0;
  const cap={wood:auto?8:2,stone:auto?4:2,brick:auto && era>=3?8:2};
  const id=harvestKeys.filter(k=>dest[k]>=0 && (stock[k]??0)<cap[k])
    .sort((a,b)=>(stock[a]??0)-(stock[b]??0))[0];
  if (!id) return false;
  h.state={wood:"chop",stone:"mining",brick:"brick"}[id];
  if (!walkTo(w,h,workSpot(w,h,dest[id]))) return true;
  const m=h.mem;
  m.reserve=(m.reserveType===id?m.reserve:0)+dt;
  m.reserveType=id;
  if (m.reserve>=(w.autoBuild===false?2:1)-1e-8) {
    m.reserve=0;
    if (id==="wood") tree.hp-=.04;
    if (id==="brick") {
      const c=w.cols[soil];
      c.soil-=.25;
      c.humus=Math.min(c.humus,c.soil);
    }
    stock[id]=(stock[id]??0)+1;
  }
  return true;
}
