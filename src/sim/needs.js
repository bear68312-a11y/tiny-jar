// 瓶子的人工照顧：空氣（氧氣）和光。只在 kind === "jar" 的瓶子裡運作。
// 植物在有光的時候產生氧氣，動物一直消耗；瓶蓋有縫，空氣會慢慢和外面交換一點點。
// 太久沒有光，動物會生病（生命值慢慢下降），有光之後會慢慢好起來。

import { emit } from "./world.js";

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function airStats(world, db) {
  const J = db.config.jar;
  let make = 0, use = 0;
  const lightK = Math.min(1.5, (world.env.light + (world.env.lamp || 0) + (world.env.sunLight || 0)) / (db.config.env.light_base || 45));
  for (const e of world.entities) {
    if (e.dead || e.removed) continue;
    const sp = db.species[e.sp];
    const st = sp.stages[e.stage];
    const mass = st.biomass ?? sp.biomass ?? 0;
    if (sp.kingdom === "plant") {
      if (st.tagSet?.has("seed")) continue;
      make += clamp(mass, J.oxygen.plant_min, J.oxygen.plant_max) * lightK;
    } else if (sp.kingdom === "animal" || sp.kingdom === "human" || sp.archetype === "human") {
      use += J.oxygen.animal_base + clamp(mass, 0, 2) * J.oxygen.animal_mass;
    } else if (sp.kingdom === "fungus") {
      use += J.oxygen.fungus;
    }
  }
  return { make: make * J.oxygen.make_k, use: use * J.oxygen.use_k };
}

export function updateJarNeeds(world, db, dtH) {
  const J = db.config.jar;
  if (world.kind !== "jar" || !J) return;
  const env = world.env;
  env.oxygen ??= J.oxygen.start;
  const { make, use } = airStats(world, db);
  env.oxygen += (make - use) * dtH;
  env.oxygen += (J.oxygen.leak_to - env.oxygen) * Math.min(1, J.oxygen.leak_per_h * dtH);
  env.oxygen = clamp(env.oxygen, 0, 100);
  env.air_make = make; env.air_use = use;

  const bad = env.oxygen < J.oxygen.bad_at;
  const dmgMul = world.gentle ? db.config.offline.damage_mul : 1;
  for (const e of world.entities) {
    if (e.dead || e.removed) continue;
    const sp = db.species[e.sp];
    if (sp.kingdom !== "animal" && sp.archetype !== "human") continue;
    // 空氣不好：喘不過氣
    if (bad) {
      e.flags.breathless = true;
      e.hp -= ((J.oxygen.bad_at - env.oxygen) / J.oxygen.bad_at) * J.oxygen.hp_per_h * dtH * dmgMul;
    } else delete e.flags.breathless;
    // 太暗：一天的平均亮度不夠，就會慢慢生病
    const col = world.cols[e.col];
    if (col.light_day < J.dark.light_day_below) e.mem.darkH = (e.mem.darkH || 0) + dtH;
    else e.mem.darkH = Math.max(0, (e.mem.darkH || 0) - dtH * J.dark.recover_mul);
    if (e.mem.darkH >= J.dark.sick_after_h) {
      if (!e.flags.sick) emit(world, db, "jar_dark_sick", e, { firstOnly: true });
      e.flags.sick = true;
      e.hp -= J.dark.hp_per_h * dtH * dmgMul;
    } else if (e.mem.darkH < J.dark.sick_after_h * 0.5) delete e.flags.sick;
  }
  if (bad) emit(world, db, "jar_air_bad", null, { firstOnly: true });
}
