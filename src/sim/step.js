// 模擬步驟：環境 → 統計各欄 → 每個個體（飢餓、行為、規則、生命階段）→ 新生個體 → 清理。
// advance() 把任意長度的遊戲時間切成固定步驟執行，前台與離線快轉共用。

import { updateReactions } from "./people.js";
import { selectorMatches } from "./db.js";
import { rngChance, rngInt, rngNext } from "./rng.js";
import { addEntity, emit, killEntity, gameHour } from "./world.js";
import { behave } from "./behaviors.js";
import { updateWorkshop, treeProblem } from "./workshop.js";
import { updateCiv } from "./civ.js";
import { updateWeather, weatherLightMul, respawnWild } from "./wild.js";
import { updateJarNeeds } from "./needs.js";

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// ---------------- 環境 ----------------

function updateEnvironment(world, db, dtH) {
  const c = db.config;
  const env = world.env;
  const cols = world.cols;

  // 陽光加成倒數
  if (env.sunHours > 0) {
    env.sunHours = Math.max(0, env.sunHours - dtH);
    if (env.sunHours === 0) env.sunBoost = 0;
  }

  // 光照：白天依正弦曲線，夜晚保留一點點
  const h = gameHour(world);
  const { day_start_h: s, day_end_h: e, light_night_floor: floor } = c.env;
  const daylight = h >= s && h <= e ? Math.sin((Math.PI * (h - s)) / (e - s)) : 0;
  // 光的來源依瓶子種類不同：舊版瓶子＝房間的自然光；自己照顧的瓶子＝窗邊微光＋陽光；野外＝天空（會被雲雨遮暗）
  const J = c.jar;
  const jar = world.kind === "jar" && J;
  const base = jar
    ? J.room_light
    : (c.env.light_base + env.sunBoost) * (world.kind === "wild" ? weatherLightMul(world, db) : 1);
  // 瓶子放在窗邊：外面白天出太陽，陽光就會照進來（跟外面的天氣連動，晴天最亮、雨天幾乎沒有）。
  // world.outside 由遊戲每一步同步外面的天氣；沒有外面世界時（單獨測試）就沒有日照。
  const sunK = jar && world.outside ? (J.sun.weather[world.outside] ?? 0) * daylight : 0;
  env.sunLight = J ? J.sun.light * sunK : 0;
  // env.light 是「自然光」，用來判斷白天晚上（動物作息、夜光）；
  // 檯燈是人工光，日夜都一樣亮，另外記在 env.lamp，只加在植物和動物實際照到的光上
  env.light = base * Math.max(floor, daylight);
  env.lamp = jar && world.lamp ? J.lamp_light : 0;
  // 「一天的平均亮度」：給植物生長用，不受晝夜跳動影響
  env.light_day += (base + env.lamp + env.sunLight - env.light_day) * Math.min(1, dtH / c.env.light_day_ema_h);

  // 水：瓶子（jar）用「土壤濕氣＋地表積水」：積水依地面高度往低處流，在凹處積成水池；
  // 其他種類維持舊的「水量相鄰擴散」。
  const w = c.water;
  // 修復：舊存檔沒有 pool 欄位時曾算出 NaN，把壞掉的數值歸零
  for (const k of cols) { if (!Number.isFinite(k.water)) k.water = 0; if (!Number.isFinite(k.pool)) k.pool = 0; if (!Number.isFinite(k.humidity)) k.humidity = c.humidity.start; }
  if (!Number.isFinite(env.vapor)) env.vapor = 0;
  if (!Number.isFinite(env.humidity)) env.humidity = c.humidity.start;
  if (jar) flowWater(world, w, dtH);
  else {
    const flux = new Array(cols.length).fill(0);
    for (let i = 0; i < cols.length - 1; i++) {
      const f = (cols[i].water - cols[i + 1].water) * w.spread_per_h * dtH;
      flux[i] -= f;
      flux[i + 1] += f;
    }
    for (let i = 0; i < cols.length; i++) cols[i].water = Math.max(0, cols[i].water + flux[i]);
  }
  // 蒸發 → 瓶內水氣；水氣凝結 → 平均回到各欄（密閉瓶子的水循環）
  // 瓶子：日照越強蒸發越快（照日照強度內插）；其他種類沿用「有陽光加成就乘上倍率」
  const sunFrac = jar ? env.sunLight / J.sun.light : env.sunBoost > 0 ? 1 : 0;
  const sunEvap = 1 + ((jar ? J.sun.evap_mul : w.sun_evap_mul ?? 3) - 1) * sunFrac;
  const sunLeak = 1 + ((jar ? J.sun.leak_mul : w.sun_leak_mul ?? 5) - 1) * sunFrac;
  let evaporated = 0;
  // 池塘（凹下去、兩邊有土擋住的地方）裡的水不蒸發；只有高出池邊、攤在平地上的水會乾。
  // 瓶子玻璃當作很高的牆。rim = 左右兩邊最高的土裡比較低的那一邊。
  const left = [], right = [];
  for (let i = 0, m = -Infinity; i < cols.length; i++) { left[i] = i ? m : Infinity; m = Math.max(m, cols[i].soil); }
  for (let i = cols.length - 1, m = -Infinity; i >= 0; i--) { right[i] = i < cols.length - 1 ? m : Infinity; m = Math.max(m, cols[i].soil); }
  for (let i = 0; i < cols.length; i++) {
    const k = cols[i];
    const hold = k.soil > 0 ? 1 - w.soil_hold : 1;
    // 蒸發量和水量成正比（水面越大蒸發越多），白天較多、夜晚仍有一些；地表積水不受土壤保水影響
    const lightFactor = w.evap_night + (1 - w.evap_night) * Math.min(2, (env.light + env.sunLight) / w.evap_light_ref);
    const pool = jar ? Math.min(k.water, k.pool || 0) : 0;
    // 土裡的水：依水量比例蒸發。地表積水：蒸發量看「水面」而不是水量——
    // 每欄的水面一樣大，所以深的水池（水多）要很久才乾，攤在平地上的薄薄一層水很快就乾。
    // 被水蓋住的土不會直接曬到空氣，只有水面在蒸發
    const covered = pool > 0.5;
    const soilEv = covered ? 0 : (k.water - pool) * hold * Math.min(1, w.evap_frac_per_h * dtH * lightFactor * sunEvap);
    const rim = Math.min(left[i], right[i]);
    const kept = jar && rim > k.soil ? (rim - k.soil) / w.pool_height : 0; // 池邊以下的水
    const poolEv = jar ? Math.min(Math.max(0, pool - kept), w.pool_evap_per_h * dtH * lightFactor * sunEvap) : 0;
    const ev = Math.min(k.water, soilEv + poolEv);
    k.water -= ev;
    evaporated += ev;
  }
  env.vapor += evaporated;
  // 瓶蓋不是完全密封，水氣會慢慢散失；曬太陽時瓶子變熱，水氣散得快很多，多餘的水才真的會離開瓶子
  env.vapor -= env.vapor * Math.min(1, w.vapor_leak_per_h * dtH * sunLeak);
  const condensed = env.vapor * Math.min(1, w.condense_per_h * dtH);
  env.vapor -= condensed;
  for (const k of cols) if (k.water < w.max) k.water = Math.min(w.max, k.water + condensed / cols.length);
  // soaked：根泡在水裡的程度。瓶子看地表積水（超過一點點才算）；其他種類沿用「水量超過 65」
  if (jar) {
    for (const k of cols) { k.pool = Math.max(0, k.water - soakCap(w, k)); k.soaked = Math.max(0, k.pool - 3); }
    syncPuddles(world, db);
  } else for (const k of cols) { k.pool = 0; k.soaked = Math.max(0, k.water - 65); }

  // 濕度：全瓶濕度慢慢接近目標值；各欄濕度 = 全瓶濕度與該欄水量的混合
  const hu = c.humidity;
  const avgWater = cols.reduce((a, k) => a + k.water, 0) / cols.length;
  const target = clamp(hu.base + hu.from_water * avgWater + hu.from_vapor * env.vapor, 0, 100);
  env.humidity += (target - env.humidity) * Math.min(1, hu.relax_per_h * dtH);

  // 遮蔭：有 shade 標籤的個體讓所在欄位變暗
  for (const k of cols) k.shade = 0;
  for (const ent of world.entities) {
    if (ent.dead || ent.removed) continue;
    const st = db.species[ent.sp].stages[ent.stage];
    if (st.tagSet.has("shade")) cols[ent.col].shade += st.shade ?? c.shade.per_entity;
  }
  for (const k of cols) {
    k.shade = Math.min(c.shade.max, k.shade);
    k.humidity = clamp(hu.col_mix_env * env.humidity + hu.col_mix_water * k.water, 0, 100);
    k.light = (env.light + (env.lamp || 0) + (env.sunLight || 0)) * (1 - k.shade);
    k.light_day = env.light_day * (1 - k.shade);
  }
}

// ---------------- 水池 ----------------
// 每欄的土能吸住 soakCap 的水，多出來的是地表積水（pool）。
// 積水的「水面高度」＝土的高度＋積水深度；水從水面高的欄流向低的欄，所以會流進凹處積成水池。
export const soakCap = (w, k) => Math.min(w.soak_max ?? Infinity, w.soak_base + w.soak_per_soil * Math.max(0, k.soil));

// 瓶子裡的「水窪」個體跟著水池走：有積水的欄才有（青蛙產卵、蚊子、喝水都靠它）
function syncPuddles(world, db) {
  const spId = db.config.puddle_species, w = db.config.water;
  if (!spId || !db.species[spId]) return;
  const max = db.species[spId].stages[0].stock_max ?? 1;
  const have = new Map();
  for (const e of world.entities) if (e.sp === spId && !e.dead && !e.removed) have.set(e.col, e);
  world.cols.forEach((k, col) => {
    const e = have.get(col);
    if (e) {
      if (k.pool < w.pool_puddle_off) e.removed = true;
      else e.stock = max;
    } else if (k.pool >= w.pool_puddle_on) {
      const p = addEntity(world, db, spId, { col, origin: "nature", stock: max });
      if (p) emit(world, db, "puddle", p, { firstOnly: true });
    }
  });
}

/**
 * 玩家加水、撈水、堆土、挖土之後立刻把地表積水流好（不用等遊戲時間），
 * 畫面上再用約半秒的動畫看到水流過去。只處理瓶子（jar）。
 */
export function settleWater(world, db) {
  if (world.kind !== "jar") return;
  const w = db.config.water, cols = world.cols, n = cols.length;
  for (let it = 0; it < 80; it++) {
    const pool = cols.map((k) => Math.max(0, k.water - soakCap(w, k)));
    const level = (i) => cols[i].soil + pool[i] * w.pool_height;
    let moved = 0;
    for (let i = 0; i < n - 1; i++) {
      const d = level(i) - level(i + 1);
      if (Math.abs(d) < 1e-3) continue;
      const hi = d > 0 ? i : i + 1, lo = d > 0 ? i + 1 : i;
      const amt = Math.min(pool[hi], (Math.abs(d) / w.pool_height) * 0.5) * 0.9;
      if (amt <= 0) continue;
      pool[hi] -= amt; pool[lo] += amt;
      cols[hi].water -= amt; cols[lo].water += amt; moved += amt;
    }
    if (moved < 0.05) break;
  }
  for (const k of cols) { k.water = Math.max(0, k.water); k.pool = Math.max(0, k.water - soakCap(w, k)); k.soaked = Math.max(0, k.pool - 3); }
  syncPuddles(world, db);
}

function flowWater(world, w, dtH) {
  const cols = world.cols, n = cols.length;
  const pool = cols.map((k) => Math.max(0, k.water - soakCap(w, k)));
  const level = (i) => cols[i].soil + pool[i] * w.pool_height;
  // 地表積水：分幾小步依水面高低流動（快速，像真的水）
  const steps = Math.max(1, Math.ceil(dtH * 6));
  const frac = Math.min(0.45, w.pool_flow_per_h * dtH / steps);
  for (let s = 0; s < steps; s++) {
    for (let i = 0; i < n - 1; i++) {
      const d = level(i) - level(i + 1);
      if (Math.abs(d) < 1e-4) continue;
      const hi = d > 0 ? i : i + 1, lo = d > 0 ? i + 1 : i;
      // 要讓兩邊水面一樣高所需的水量（水面差 ÷ 每單位水的高度 ÷ 2），而且不能超過高的那邊有的積水
      const amt = Math.min(pool[hi], (Math.abs(d) / w.pool_height) * 0.5) * frac * 2;
      if (amt <= 0) continue;
      pool[hi] -= amt; pool[lo] += amt;
      cols[hi].water -= amt; cols[lo].water += amt;
    }
  }
  // 土壤濕氣：只在土裡慢慢滲（不含積水）
  const moist = cols.map((k, i) => k.water - pool[i]);
  for (let i = 0; i < n - 1; i++) {
    let f = (moist[i] - moist[i + 1]) * w.spread_per_h * dtH;
    // 有積水的欄位底下是飽和的泥，水不會再往旁邊的土滲（池塘不會從底下漏光）
    if (f > 0 && pool[i] > 0.5 || f < 0 && pool[i + 1] > 0.5) f = 0;
    cols[i].water -= f; cols[i + 1].water += f;
  }
  for (const k of cols) k.water = Math.max(0, k.water);
}

/** 各欄與全瓶的統計（n_標籤、遺體量、花蜜量），給規則條件和行為使用 */
function countEntities(world, db) {
  const env = world.env;
  for (const target of [env, ...world.cols]) {
    for (const t of db.countTags) target["n_" + t] = 0;
    target.n_dead = 0;
    target.mass_dead = 0;
    target.nectar = 0;
  }
  for (const e of world.entities) {
    if (e.removed) continue;
    const col = world.cols[e.col];
    if (e.dead) {
      col.n_dead++; env.n_dead++;
      col.mass_dead += e.mass; env.mass_dead += e.mass;
      continue;
    }
    const tags = db.species[e.sp].stages[e.stage].tagSet;
    for (const t of db.countTags) if (tags.has(t)) { col["n_" + t]++; env["n_" + t]++; }
    if (tags.has("nectar")) { col.nectar += e.stock; env.nectar += e.stock; }
  }
}

// ---------------- 規則效果 ----------------

function applyEffects(world, db, rule, actor, target, ctx, dtH, scratch, spawns, byTag) {
  const c = db.config;
  for (const ef of rule.effects) {
    const e = ef.who === "target" ? target : actor;
    const col = world.cols[e.col];
    // tick 規則的 per_h 依步驟長度換算；stage_enter 規則用 add（一次性）
    const amount = (ef.per_h !== undefined ? ef.per_h * dtH : ef.add ?? 0) * (ef.scale === "growth" ? scratch.growth : 1);
    switch (ef.op) {
      case "growth_mul":
        if (ef.byFn) {
          const v = ef.byFn(ctx);
          const [a, b] = ef.range, [lo, hi] = ef.out;
          scratch.growth *= lo + (hi - lo) * clamp((v - a) / (b - a), 0, 1);
        } else scratch.growth *= ef.value;
        break;
      case "set_state": e.state = ef.state; break;
      case "hp": e.hp = clamp(e.hp + (amount < 0 && world.gentle ? amount * c.offline.damage_mul : amount), -1, 1); break;
      case "mass": e.mass += amount; break;
      case "hunger": e.hunger = clamp(e.hunger + amount, 0, 150); break;
      case "stock": e.stock = clamp(e.stock + amount, 0, 10); break;
      case "col": {
        const max = ef.stat === "water" ? c.water.max : ef.stat === "nutrients" ? c.nutrients.max : ef.stat === "humus" ? col.soil : Infinity;
        col[ef.stat] = clamp((col[ef.stat] || 0) + amount, 0, max);
        break;
      }
      case "env": world.env[ef.stat] = Math.max(0, world.env[ef.stat] + amount); break;
      case "flag":
        if (ef.value === false) delete e.flags[ef.flag];
        else e.flags[ef.flag] = ef.value ?? true;
        break;
      case "emit": emit(world, db, ef.event, actor, { target, firstOnly: ef.first_only }); break;
      case "kill":
        // 溫和模式保住了最後一隻：這條規則後面的效果（例如捕食者吃飽）都不發生
        if (!killEntity(world, db, e, ef.cause ?? "衰弱")) return;
        break;
      case "remove": e.removed = true; break;
      case "move": {
        const near = ef.near ?? 1;
        e.col = clamp(e.col + rngInt(world, -near, near), 0, world.cols.length - 1);
        break;
      }
      case "spawn": {
        const [lo, hi] = ef.count || [1, 1];
        const n = rngInt(world, lo, hi);
        for (let i = 0; i < n; i++) {
          let at = e.col;
          if (ef.at_tag) {
            const list = byTag(ef.at_tag);
            if (!list.length) break;
            at = list[Math.floor(rngNext(world) * list.length)].col;
          }
          const near = ef.near ?? 0;
          spawns.push({ sp: ef.species === "self" ? e.sp : ef.species, stage: ef.stage ?? 0, col: at + rngInt(world, -near, near), parent: e.uid, dead: ef.dead, mass: ef.mass });
        }
        break;
      }
    }
  }
}

function makeCtx(world, ent, col) {
  const h = gameHour(world);
  return {
    env: world.env,
    col,
    self: ent,
    target: null,
    time: { hour: h, day: Math.floor(world.time / 1440), is_day: world.env.light > 1 ? 1 : 0 },
  };
}

function runRules(world, db, rules, ent, dtH, scratch, spawns, perStepChance, byCol, byTag) {
  const sp = db.species[ent.sp];
  for (const rule of rules) {
    if (ent.removed) return;
    const stage = sp.stages[ent.stage];
    if (!selectorMatches(rule.sel, ent, stage)) continue;
    const ctx = makeCtx(world, ent, world.cols[ent.col]);
    let chance = rule.chance;
    if (rule.crowd) {
      const n = world.env["n_" + rule.crowd.tag] ?? 0, half = rule.crowd.half * (world.capMul ?? 1);
      chance *= 1 / (1 + (n / half) ** 2);
    }
    const p = perStepChance && chance < 1 ? 1 - Math.pow(1 - chance, dtH) : chance;
    let target = null;
    if (rule.scope === "pair") {
      if (!rngChance(world, p)) continue;
      // 在附近欄位找符合條件的對象
      const cands = [];
      for (let d = -rule.range; d <= rule.range; d++) {
        for (const t of byCol[ent.col + d] || []) {
          if (t === ent || t.removed) continue;
          if (!selectorMatches(rule.tsel, t, db.species[t.sp].stages[t.stage])) continue;
          ctx.target = t;
          if (rule.when.every((f) => f(ctx))) cands.push(t);
        }
      }
      if (!cands.length) continue;
      target = cands[Math.floor(rngNext(world) * cands.length)];
      ctx.target = target;
    } else {
      if (!rule.when.every((f) => f(ctx))) continue;
      if (!rngChance(world, p)) continue;
    }
    applyEffects(world, db, rule, ent, target, ctx, dtH, scratch, spawns, byTag);
    if (ent.dead && !rule.sel.dead) break; // 規則讓它死了就不再處理活體規則
  }
}

// ---------------- 單一步驟 ----------------

export function stepWorld(world, db) {
  if (world.kind==="model") { world.time+=db.config.step_minutes; return; }
  const dtH = db.config.step_minutes / 60;
  const starve = db.config.animals ?? { starve_at: 100, starve_hp_per_h: 0.06 };
  world.time += db.config.step_minutes;
  updateReactions(world,world.time);
  world.env.pollution ??= 0;
  if (world.kind === "wild") updateWeather(world, db, dtH);
  updateEnvironment(world, db, dtH);
  countEntities(world, db);
  if (world.kind === "jar") updateJarNeeds(world, db, dtH);
  if (world.kind === "wild" && world.time % 60 === 0) respawnWild(world, db, 1, world.env.light > 1);

  const list = world.entities.slice(); // 這一步新生的個體下一步才開始處理
  // 依欄位索引，pair 規則只找附近的對象
  const byCol = world.cols.map(() => []);
  for (const e of list) if (!e.removed) byCol[e.col].push(e);
  const tagCache = {};
  const byTag = (tag) =>
    (tagCache[tag] ??= list.filter((e) => !e.dead && !e.removed && db.species[e.sp].stages[e.stage].tagSet.has(tag)));

  const spawns = [];
  for (const ent of list) {
    if (ent.removed) continue;
    const sp = db.species[ent.sp];
    const scratch = { growth: 1 };

    if (!ent.dead) {
      const st = sp.stages[ent.stage];
      // 飢餓：吃東西的階段才會餓；餓太久會損失生命
      if (st.hunger_per_h) {
        ent.hunger = Math.min(150, (ent.hunger || 0) + st.hunger_per_h * dtH);
        if (ent.hunger >= starve.starve_at) {
          ent.flags.starving = true;
          ent.hp -= starve.starve_hp_per_h * dtH * (world.gentle ? db.config.offline.damage_mul : 1);
        } else delete ent.flags.starving;
      }
      // 花蜜之類的存量會慢慢補回
      if (st.stock_regen_per_h) ent.stock = Math.min(st.stock_max ?? 1, ent.stock + st.stock_regen_per_h * dtH);
      // 動物依原型決定這一步的意圖（移動、覓食、結網…）
      behave(world, db, ent, sp, st, dtH);
    }

    // 「泡水」「乾枯」是每一步重新判斷的狀態：條件消失就回到平常，規則若仍成立會再設回去
    if (!ent.dead && (ent.state === "rotting" || ent.state === "wilting") && sp.kingdom === "plant") ent.state = "idle";
    runRules(world, db, db.tickRules, ent, dtH, scratch, spawns, true, byCol, byTag);
    if (ent.removed) continue;

    if (ent.dead) {
      if (ent.mass <= 0) {
        ent.removed = true;
        emit(world, db, "decayed", ent);
      }
      continue;
    }

    ent.age_h += dtH;
    if (world.kind === "jar" && ent.sp === "tree" && ent.stage < sp.stageIndex.mature &&
        treeProblem(world, db, ent)) scratch.growth = 0;
    // 枯萎是「走向死亡」的階段，不需要好的生長條件也會繼續，免得枯掉的花永遠留在原地
    ent.stageH += dtH * (sp.stages[ent.stage].stage === "withered" ? 1 : scratch.growth);
    // 生命階段前進（一步內最多前進一個階段，避免離線快轉時跳過事件）
    const st = sp.stages[ent.stage];
    if (ent.stageH >= st.duration_h) {
      // 林下長滿樹時，過密的幼株在抽高前自然淘汰，留空地讓下一批橡實萌芽。
      if (world.kind === "wild" && ent.sp === "tree" && st.stage === "sapling" &&
          world.entities.filter(e => e.sp === "tree" && !e.dead && e.stage > ent.stage).length >= db.wild.canopy_max) {
        ent.removed = true;
        continue;
      }
      if (ent.stage + 1 < sp.stages.length) {
        ent.stage += 1;
        ent.stageH -= st.duration_h;
        ent.stock = sp.stages[ent.stage].stock_max ?? 0;
        runRules(world, db, db.enterRules, ent, dtH, scratch, spawns, false, byCol, byTag);
      } else {
        killEntity(world, db, ent, "壽終");
      }
    }
    if (!ent.dead && ent.hp <= 0) killEntity(world, db, ent, ent.flags.starving ? "餓死" : causeOf(ent.state));
  }

  for (const s of spawns) {
    const child = addEntity(world, db, s.sp, { col: s.col, stage: s.stage, origin: "nature", dead: s.dead, mass: s.mass });
    if (child && !s.dead) emit(world, db, "birth", child);
  }
  if (world.kind === "jar") updateWorkshop(world, db, dtH);
  else updateCiv(world, db, dtH);
  // 過世的小人不留遺體（離開了瓶子）
  for (const e of world.entities) if (e.dead && db.species[e.sp].archetype === "human") e.removed = true;
  world.entities = world.entities.filter((e) => !e.removed);
}

function causeOf(state) {
  return { rotting: "泡水爛根", wilting: "缺水乾枯", dormant: "休眠太久", drying: "太乾" }[state] || "衰弱";
}

/** 推進遊戲時間（分鐘）。不足一步的時間累積到下次。回傳執行了幾步。 */
export function advance(world, db, gameMinutes) {
  world.pendingMin += gameMinutes;
  const stepMin = db.config.step_minutes;
  let steps = 0;
  while (world.pendingMin >= stepMin) {
    world.pendingMin -= stepMin;
    stepWorld(world, db);
    steps++;
  }
  updateReactions(world,world.time+world.pendingMin);
  return steps;
}
