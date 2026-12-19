// 瓶內工坊只處理玩家排定的工程。物資由共用背包送入各瓶，再由工人送到工地。
import { pastime, walkTo, workSpot } from "./people.js";
import { addEntity, emit, livingOf } from "./world.js";

export const hasPool = col => (col.pool ?? 0) > 8;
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
  if (near.some(e => e.col >= col && e.col < end && e.sp === "tree" && !(need.tree && tree(e)))) return "這裡有樹，請另選空地。";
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
    if (b.state !== "construct" || !db.plans[b.sp] || !isAlive(b)) continue;
    const shortage = {};
    for (const [id,n] of Object.entries(db.plans[b.sp].cost)) {
      const left = (stock[id] ?? 0) + (b.mem.delivered[id] ?? 0) - n;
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
  const b = db.plans[site.sp], m = site.mem, store = w.civ.store;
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

export function updateWorkshop(w, db, dt) {
  const c = w.civ, people = livingOf(w,"human");
  const good = w.env.oxygen > 50 && w.entities.some(e => isAlive(e) && ["animal","human","plant","fungus"].includes(db.species[e.sp].kingdom));
  w.airMinutes = good ? (w.airMinutes ?? 0) + db.config.step_minutes : 0;
  if (w.airMinutes >= 1440) w.airDay = true;
  const homes = [];
  let site, production = 0;
  for (const e of w.entities) {
    const b = db.plans[e.sp];
    if (!b || !isAlive(e)) continue;
    if (e.state === "construct") site ??= e;
    if (e.state !== "done") continue;
    production += b.food_per_h ?? 0;
    for (let i=0; i<b.housing; i++) homes.push(e);
  }
  c.food = Math.min(120,c.food + production * dt);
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
    if (!hungry && !home && db.plans[site?.sp]?.housing && !h.flags.sick && !h.flags.breathless)
      m.mood = Math.min(100,m.mood + 5 * dt);
    m.badHours = m.mood < 25 ? (m.badHours ?? 0)+dt : 0;
    if (m.badHours >= 24) {
      h.removed = true;
      (w.departures ??= []).push(h);
      emit(w,db,"resident_left",h);
      w.toasts.push({text:db.events.resident_left.log});
      continue;
    }
    if (pastime(w,db,h,!hungry && (w.env.light<3 || site?.state!=="construct"))) continue;
    if (m.mood < 35) { h.state = "unhappy"; continue; }
    if (w.env.light < 3) {
      h.state = "sleep";
      if (home && !walkTo(w,h,home.col)) h.state="walk_home";
    } else if (site?.state === "construct") work(w, db, h, site, dt);
    else {
      const ready=home && !hungry && h.stage===1 && m.mood>=60 && !h.flags.sick && !h.flags.breathless;
      if (!ready || !prepareStock(w,db,h,dt)) h.state = h.stage === 0 ? "play" : "idle";
    }
  }
}


export const harvestKeys=["wood","stone","brick"];
export function surplus(w,db) {
  const free={};
  for (const k of harvestKeys) free[k]=Math.floor(w.civ.store[k]??0);
  for (const b of w.entities) {
    if (!isAlive(b) || b.state!=="construct" || !db.plans[b.sp]) continue;
    for (const k of harvestKeys)
      free[k]-=Math.max(0,(db.plans[b.sp].cost[k]??0)-(b.mem.delivered?.[k]??0));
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
  const id=harvestKeys.filter(k=>dest[k]>=0 && (stock[k]??0)<2)
    .sort((a,b)=>(stock[a]??0)-(stock[b]??0))[0];
  if (!id) return false;
  h.state={wood:"chop",stone:"mining",brick:"brick"}[id];
  if (!walkTo(w,h,workSpot(w,h,dest[id]))) return true;
  const m=h.mem;
  m.reserve=(m.reserveType===id?m.reserve:0)+dt;
  m.reserveType=id;
  if (m.reserve>=2-1e-8) {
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
