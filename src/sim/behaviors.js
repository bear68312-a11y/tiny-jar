// 動物的簡單狀態機：每個模擬步驟決定「意圖」（往哪一欄移動、目前在做什麼）。
// 吃東西、捕食、產卵等「結果」由規則表決定；這裡只負責讓牠們走到對的地方。
// 參數來自物種 JSON 的 behavior 欄位，所以新物種只要選原型、填參數。

import { rngNext, rngChance } from "./rng.js";
import { emit, addEntity } from "./world.js";
import { findNest, foundNest, digNest, queenOf, nestCapacity, colonySize } from "./nest.js";
import { humanAct } from "./civ.js";

const DEFAULTS = { hungry_at: 30, wander: 0.35, speed: 1, night_rest: true, build_h: 2, eat_h: 2 };

/** 從 from 往兩側找，第一個符合條件的欄位；找不到回傳 -1 */
function nearestCol(world, from, pred) {
  const n = world.cols.length;
  if (pred(world.cols[from], from)) return from;
  for (let d = 1; d < n; d++) {
    const order = rngNext(world) < 0.5 ? [from - d, from + d] : [from + d, from - d];
    for (const i of order) if (i >= 0 && i < n && pred(world.cols[i], i)) return i;
  }
  return -1;
}

const stepToward = (ent, target, speed) => {
  if (target > ent.col) ent.col = Math.min(target, ent.col + speed);
  else if (target < ent.col) ent.col = Math.max(target, ent.col - speed);
};

function wander(world, ent, b) {
  if (rngNext(world) < b.wander) {
    const n = world.cols.length;
    ent.col = Math.max(0, Math.min(n - 1, ent.col + (rngNext(world) < 0.5 ? -1 : 1)));
  }
}

export function behave(world, db, ent, sp, stage, dtH) {
  const b = { ...DEFAULTS, ...sp.behavior, ...stage.behavior };
  switch (stage.archetype ?? sp.archetype) {
    case "flyer":
      if (!stage.tagSet.has("flying_insect")) break;
      if (b.hive) bee(world, db, ent, b);
      else flyer(world, ent, b);
      break;
    case "crawler":
      if (b.burrow) colony(world, db, ent, b, dtH);
      else crawler(world, ent, b);
      break;
    case "burrower":
      burrower(world, db, ent, b, stage);
      break;
    case "hopper":
      hopper(world, ent, b);
      break;
    case "bird":
      if (stage.stage === "adult") bird(world, db, ent, b, dtH);
      else ent.state = "nesting"; // 蛋和雛鳥待在樹上的巢裡
      break;
    case "human":
      if (world.kind !== "jar") humanAct(world, db, ent, b, dtH);
      break;
    case "weaver":
      weaver(world, db, ent, b, dtH);
      break;
  }
}

const isNight = (world) => world.env.light < 3;

// 食物在欄位上的「量」：花蜜看存量，其他看數量（n_xxx）
const seekOk = (c, key) => (c[key] || 0) > (key === "nectar" ? 0.15 : 0);

// 會飛的昆蟲：餓了就找食物（預設是花蜜），休息時間停在植物上（夜行性的白天休息）
function flyer(world, ent, b) {
  const key = b.seek ?? "nectar";
  if (b.night_rest && (b.nocturnal ? !isNight(world) : isNight(world))) {
    const perch = nearestCol(world, ent.col, (c) => c.n_plant > 0);
    if (perch >= 0) stepToward(ent, perch, b.speed);
    ent.state = "resting";
    return;
  }
  if (ent.hunger > b.hungry_at || ent.state === "feeding" && ent.hunger > 5) {
    const target = nearestCol(world, ent.col, (c) => seekOk(c, key));
    if (target === ent.col) { ent.state = "feeding"; return; }
    if (target >= 0) { stepToward(ent, target, b.speed); ent.state = "seeking"; return; }
  }
  wander(world, ent, b);
  ent.state = "wandering";
}

// 綠繡眼：需要成熟的樹才會留下（沒有樹一段時間就飛走）；晚上停在樹上睡；餓了飛去有小蟲的地方啄食
function bird(world, db, ent, b, dtH) {
  const trees = world.entities.filter((e) => e.sp === "tree" && !e.dead && !e.removed && e.stage >= (db.species.tree.stageIndex.young ?? 2));
  if (!trees.length) {
    ent.mem.noTreeH = (ent.mem.noTreeH ?? 0) + dtH;
    if (ent.mem.noTreeH >= (b.leave_after_h ?? 12)) { ent.removed = true; emit(world, db, "bird_left", ent); world.toasts?.push({ text: db.events.bird_left.text }); return; }
  } else ent.mem.noTreeH = 0;
  // 瓶子裡找不到東西吃、餓太久：飛出瓶口去別的地方找（不會餓死在瓶子裡）
  if (ent.hunger > 85 && world.kind !== "wild") { ent.removed = true; emit(world, db, "bird_left", ent); world.toasts?.push({ text: "綠繡眼在瓶子裡找不到小蟲吃，飛走了。" }); return; }
  const home = trees.reduce((best, t) => (!best || Math.abs(t.col - ent.col) < Math.abs(best.col - ent.col) ? t : best), null);
  if (isNight(world)) {
    if (home && home.col !== ent.col) stepToward(ent, home.col, b.speed);
    ent.state = "resting";
    return;
  }
  if (ent.hunger > b.hungry_at || ent.state === "hunting" && ent.hunger > 10) {
    const t = nearestCol(world, ent.col, (c) => (c.n_aphid || 0) + (c.n_mosquito || 0) + (c.n_snail || 0) + (c.n_larva || 0) > 0);
    if (t === ent.col) { ent.state = "hunting"; return; }
    if (t >= 0) { stepToward(ent, t, b.speed); ent.state = "flying"; return; }
  }
  // 吃飽了：多半停在樹上，偶爾飛一圈
  if (home && rngNext(world) < 0.7) {
    if (home.col !== ent.col) stepToward(ent, home.col, b.speed);
    ent.state = "perched";
    return;
  }
  wander(world, ent, b);
  ent.state = "flying";
}

// 青蛙：餓了跳到有飛蟲的地方等著；太乾就回水邊；晚上休息
function hopper(world, ent, b) {
  if (isNight(world)) { ent.state = "resting"; return; }
  const here = world.cols[ent.col];
  if (here.humidity < b.dry_at) {
    const t = nearestCol(world, ent.col, (c) => c.n_puddle > 0 || c.water > 40);
    if (t >= 0 && t !== ent.col) { stepToward(ent, t, b.speed); ent.state = "seeking_water"; return; }
  }
  if (ent.hunger > b.hungry_at) {
    const t = nearestCol(world, ent.col, (c) => c.n_flying_insect > 0);
    if (t === ent.col || t >= 0 && Math.abs(t - ent.col) <= 1) { ent.state = "hunting"; return; }
    if (t >= 0) { stepToward(ent, t, b.speed); ent.state = "seeking"; return; }
  }
  wander(world, ent, b);
  ent.state = "wandering";
}

// 爬行的昆蟲：餓了就找食物（遺體、種子、花蜜），否則四處走
const CRAWLER_FOOD = ["n_dead", "n_seed", "nectar", "n_aphid"];
function crawler(world, ent, b) {
  delete ent.flags.underground;
  if (b.still) { ent.state = "idle"; return; } // 卵、蛹：不會動
  if (b.night_rest && (b.nocturnal ? !isNight(world) : isNight(world))) { ent.state = "resting"; return; }
  const keys = b.seek ?? CRAWLER_FOOD;
  const slow = (b.move_chance ?? 1) < 1 && rngNext(world) > b.move_chance; // 蝸牛：很久才移動一格
  if (ent.hunger > b.hungry_at || ent.state === "foraging" && ent.hunger > 5) {
    const target = nearestCol(world, ent.col, (c) => keys.some((k) => seekOk(c, k)));
    if (target === ent.col) { ent.state = "foraging"; return; }
    if (target >= 0) { if (!slow) stepToward(ent, target, b.speed); ent.state = "seeking"; return; }
  }
  if (!slow) wander(world, ent, b);
  ent.state = "wandering";
}

// 結網的蜘蛛：找錨點（瓶壁、石頭、長大的植物）→ 結網 → 守網 → 捕到獵物後進食
function weaver(world, db, ent, b, dtH) {
  const n = world.cols.length;
  const anchorOk = (c, i) => i === 0 || i === n - 1 || c.n_web_anchor > 0;
  // 狀態被規則改掉時（例如捕到獵物 → eating），計時重來
  if (ent.mem.st !== ent.state) { ent.mem.t = 0; ent.mem.st = ent.state; }
  switch (ent.state) {
    case "building":
      ent.mem.t = (ent.mem.t || 0) + dtH;
      if (ent.mem.t >= b.build_h) {
        ent.state = "waiting";
        ent.flags.web = true;
        emit(world, db, "web_built", ent);
      }
      return;
    case "eating":
      ent.mem.t = (ent.mem.t || 0) + dtH;
      if (ent.mem.t >= b.eat_h) ent.state = "waiting";
      return;
    case "waiting":
      // 錨點不見了（植物枯死）就得重新找地方
      if (!anchorOk(world.cols[ent.col], ent.col)) { ent.state = "wandering"; delete ent.flags.web; }
      return;
    default: {
      const target = nearestCol(world, ent.col, anchorOk);
      if (target === ent.col) { ent.state = "building"; ent.mem.t = 0; ent.mem.st = "building"; return; }
      if (target >= 0) stepToward(ent, target, b.speed);
      ent.state = "wandering";
    }
  }
}

// ---------------- 蟻群 ----------------
// 沒有巢：找土夠厚的地方築巢（第一隻到的成為蟻后）；土太薄就只能在地面流浪，也不會繁殖。
// 有巢：蟻后住在巢裡吃儲糧、產卵；工蟻白天輪流挖巢或出去覓食，吃飽後把食物搬回巢，晚上回巢休息。
const UNDERGROUND = new Set(["in_nest", "digging", "queen"]);

function colony(world, db, ent, b, dtH) {
  const nest = findNest(world, b.burrow);
  if (!nest) return homeless(world, db, ent, b);

  // 新來的螞蟻（玩家放的）加入既有的巢；巢沒有蟻后時，第一隻成為蟻后
  if (ent.mem.home !== nest.uid) {
    ent.mem.home = nest.uid;
    if (!queenOf(world, nest)) becomeQueen(world, db, ent, nest);
  }
  if (ent.flags.queen) return queen(world, db, ent, b, dtH, nest);

  const home = nest.col;
  const atHome = ent.col === home;
  const setUnder = () => { if (UNDERGROUND.has(ent.state) && atHome) ent.flags.underground = true; else delete ent.flags.underground; };
  const eatStore = () => {
    if (atHome && ent.hunger > b.hungry_at && nest.stock >= 0.2) { nest.stock -= 0.2; ent.hunger = Math.max(0, ent.hunger - 35); }
  };

  // 晚上回巢
  if (isNight(world)) {
    if (!atHome) { stepToward(ent, home, b.speed); ent.state = "returning"; }
    else { ent.state = "in_nest"; eatStore(); }
    return setUnder();
  }
  // 吃飽的覓食蟻把食物搬回家
  if (ent.state === "foraging" && ent.hunger < 8) ent.state = "returning";
  if (ent.state === "returning") {
    if (!atHome) { stepToward(ent, home, b.speed); return setUnder(); }
    nest.stock = Math.min(b.store_max, nest.stock + b.carry);
    emit(world, db, "ant_store", ent, { firstOnly: true });
    ent.state = "in_nest";
    return setUnder();
  }
  // 肚子餓：先吃儲糧，沒有就出去找
  if (ent.hunger > b.hungry_at || ent.state === "foraging" || ent.state === "seeking") {
    eatStore();
    if (ent.hunger > b.hungry_at || ent.state === "foraging" && ent.hunger > 5) {
      const target = nearestCol(world, ent.col, (c) => CRAWLER_FOOD.some((k) => seekOk(c, k)));
      if (target === ent.col) { ent.state = "foraging"; return setUnder(); }
      if (target >= 0) { stepToward(ent, target, b.speed); ent.state = "seeking"; return setUnder(); }
    }
  }
  // 沒事的時候：偶爾換一件事做（挖巢、在巢裡休息、出去走走）
  if (!["digging", "in_nest", "wandering"].includes(ent.state) || rngNext(world) < b.switch_per_h * dtH) {
    const canDig = nest.state === "digging";
    const r = rngNext(world);
    ent.state = canDig && r < b.dig_share ? "digging" : r < b.dig_share + 0.3 ? "in_nest" : "wandering";
  }
  if (ent.state === "wandering") wander(world, ent, b);
  else if (!atHome) stepToward(ent, home, b.speed);
  else if (ent.state === "digging") {
    if (nest.state !== "digging") ent.state = "in_nest";
    else digNest(world, db, nest, b.dig_per_h * dtH, ent);
  }
  setUnder();
}

function becomeQueen(world, db, ent, nest) {
  ent.flags.queen = true;
  ent.state = "queen";
  nest.mem.queen = ent.uid;
  emit(world, db, "ant_queen", ent, { firstOnly: true });
}

function queen(world, db, ent, b, dtH, nest) {
  ent.col = nest.col;
  ent.state = "queen";
  ent.flags.underground = true;
  ent.stageH -= dtH * (1 - b.queen_age_rate); // 蟻后活得比工蟻久很多
  if (ent.hunger > 15 && nest.stock >= 0.2) { nest.stock -= 0.2; ent.hunger = Math.max(0, ent.hunger - 40); }
  nest.mem.brood = Math.max(0, (nest.mem.brood || 0) - dtH / 24);
  // 吃飽、有儲糧、巢裡還有空間：產下新的工蟻
  if (ent.hunger < 50 && nest.stock >= 1 && colonySize(world, nest, ent.sp) < nestCapacity(nest) && rngChance(world, b.lay_per_h * dtH)) {
    const child = addEntity(world, db, ent.sp, { col: nest.col, origin: "nature", state: "in_nest" });
    if (!child) return;
    nest.stock -= 1;
    child.mem.home = nest.uid;
    child.flags.underground = true;
    nest.mem.brood = Math.min(6, nest.mem.brood + 1);
    emit(world, db, "ant_born", child);
  }
}

function homeless(world, db, ent, b) {
  delete ent.flags.underground;
  if (ent.flags.queen) { delete ent.flags.queen; ent.state = "wandering"; }
  if (isNight(world)) { ent.state = "resting"; return; }
  // 肚子餓時先吃東西
  if (ent.hunger > b.hungry_at || ent.state === "foraging" && ent.hunger > 5) return crawler(world, ent, b);
  const site = nearestCol(world, ent.col, (c) => c.soil >= b.nest_min_soil);
  if (site < 0) {
    if (world.cols.some((c) => c.soil > 0)) emit(world, db, "ant_homeless", ent, { firstOnly: true });
    return crawler(world, ent, b);
  }
  if (site !== ent.col) { stepToward(ent, site, b.speed); ent.state = "seeking_home"; return; }
  const nest = foundNest(world, db, b.burrow, site, ent);
  if (!nest) return crawler(world, ent, b);
  ent.mem.home = nest.uid;
  becomeQueen(world, db, ent, nest);
}

// ---------------- 住在土裡的動物（蚯蚓）----------------
// 只在有土的欄位活動；水太多會爬到地面透氣，土太乾會縮起來，沒有土就到處找土。
function burrower(world, db, ent, b, stage) {
  const n = world.cols.length;
  const here = world.cols[ent.col];
  const soilOk = (c) => c.soil >= b.min_soil;
  // 卵和蛹待在土裡不動
  if (stage.tagSet.has("egg") || stage.tagSet.has("pupa")) {
    if (soilOk(here)) { ent.flags.underground = true; ent.state = stage.tagSet.has("pupa") ? "pupating" : "idle"; }
    else { delete ent.flags.underground; ent.state = "exposed"; }
    return;
  }
  if (!soilOk(here)) {
    delete ent.flags.underground;
    ent.state = "exposed";
    const t = nearestCol(world, ent.col, soilOk);
    if (t >= 0) stepToward(ent, t, 1);
    return;
  }
  if (here.water > b.flood_at) {
    // 爬到地面，往比較乾的地方移動
    delete ent.flags.underground;
    if (ent.state !== "surfacing" && stage.tagSet.has("worm")) emit(world, db, "worm_surface", ent, { firstOnly: true });
    ent.state = "surfacing";
    const t = nearestCol(world, ent.col, (c) => soilOk(c) && c.water < b.flood_at * 0.8);
    if (t >= 0 && rngNext(world) < 0.3) stepToward(ent, t, 1);
    return;
  }
  ent.flags.underground = true;
  if (here.water < b.dry_at) { ent.state = "curled"; return; }
  if (ent.hunger > b.hungry_at) {
    const food = (c) => b.eats === "humus" ? (c.humus || 0) > 0.1 : c.mass_dead > 0 || (c.humus || 0) > 0.1;
    const t = nearestCol(world, ent.col, (c, i) => soilOk(c) && food(c) && Math.abs(i - ent.col) <= 3);
    if (t === ent.col) { ent.state = "eating"; return; }
    if (t >= 0 && rngNext(world) < 0.5) { stepToward(ent, t, 1); ent.state = "tunneling"; return; }
  }
  ent.state = "tunneling";
  if (rngNext(world) < b.wander) {
    const to = Math.max(0, Math.min(n - 1, ent.col + (rngNext(world) < 0.5 ? -1 : 1)));
    if (soilOk(world.cols[to])) ent.col = to;
  }
}

// ---------------- 蜜蜂 ----------------
// 有大樹：在樹枝下築蜂巢，採完蜜把花蜜帶回去釀成蜂蜜（蜂巢的 stock），晚上回巢；蜂蜜夠多蜂群會變大（規則 hive_new_bee）。
// 沒有大樹：只能四處採蜜，不會變多。樹倒了蜂巢就會掉下來。
const matureTree = (world, db, col) => world.entities.find((e) => e.sp === "tree" && !e.dead && !e.removed && db.species.tree.stages[e.stage].stage === "mature" && (col === undefined || e.col === col));

function bee(world, db, ent, b) {
  let hive = findNest(world, b.hive);
  if (hive && !matureTree(world, db, hive.col)) { hive.removed = true; emit(world, db, "hive_fell", ent); hive = null; }
  if (!hive) {
    delete ent.mem.home;
    const tree = matureTree(world, db);
    if (!tree) {
      if (world.entities.some((e) => e.sp === "wildflower" && !e.dead)) emit(world, db, "bee_homeless", ent, { firstOnly: true });
      return flyer(world, ent, b);
    }
    if (isNight(world) || ent.hunger > b.hungry_at) return flyer(world, ent, b);
    if (ent.col !== tree.col) { stepToward(ent, tree.col, b.speed); ent.state = "seeking_home"; return; }
    hive = addEntity(world, db, b.hive, { col: tree.col, origin: "nature" });
    if (!hive) return flyer(world, ent, b);
    hive.stock = 0;
    emit(world, db, "hive_built", ent);
  }
  ent.mem.home = hive.uid;
  const atHive = ent.col === hive.col;
  // 晚上回巢，在巢裡吃蜂蜜
  if (isNight(world)) {
    if (!atHive) { stepToward(ent, hive.col, b.speed); ent.state = "returning"; return; }
    ent.state = "in_hive";
    if (ent.hunger > b.hungry_at && hive.stock >= 0.2) { hive.stock -= 0.2; ent.hunger = Math.max(0, ent.hunger - 35); }
    return;
  }
  // 吃飽的蜜蜂把花蜜帶回家
  if (ent.state === "feeding" && ent.hunger < 8) ent.state = "returning";
  if (ent.state === "returning") {
    if (!atHive) { stepToward(ent, hive.col, b.speed); return; }
    hive.stock = Math.min(b.honey_max, hive.stock + b.carry);
    emit(world, db, "bee_honey", ent, { firstOnly: true });
    ent.state = "in_hive";
    return;
  }
  if (ent.state === "in_hive" && rngNext(world) < 0.5) return;
  flyer(world, ent, b);
}
