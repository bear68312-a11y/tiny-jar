// 本機存檔只寫 jars，讀檔後再讓 jar 指向使用中的世界，避免重複儲存。
import { seedFrom } from "../sim/rng.js";
import { createWild, advance, SAVE_VERSION } from "../sim/index.js";
import { makeJar, newPlayer, switchJar } from "../game/core.js";

const KEY = "tinyjar.save.v1";

export function migrate(save,db) {
  const first = save?.world ?? save?.jar ?? save?.jars?.[0];
  if (!first || ![1,SAVE_VERSION].includes(first.version)) return null;
  const jars = save.jars ?? [first];
  if (jars.length > 4) return null;
  const old = !!save.world;
  const box = save.box ?? first.held ?? [];
  for (const jar of jars) {
    jar.version = SAVE_VERSION;
    delete jar.gentle;
    delete jar.held;
    // 最早期的空瓶可直接加上照顧系統，已有居民或文明的舊瓶繼續用原規則。
    if (!jar.kind || old && jar.kind === "classic" && !jar.civ) {
      jar.kind = jar.civ || jar.entities.some(e=>!e.dead && ["animal","human"].includes(db.species[e.sp]?.kingdom)) ? "classic" : "jar";
    }
    if (jar.kind === "jar" && jar.civ?.era !== undefined) jar.kind = "classic";
    if (jar.kind === "jar") {
      jar.lamp ??= true;
      jar.civ ??= {food:0,store:{}};
      jar.civ.store ??= {};
    }
    if (jar.kind==="model") {
      jar.desk??=[];
      jar.rng??=seedFrom(jar.seed+":desk");
      continue;
    }
    jar.capMul ??= jar.cols.length/db.config.cols;
    jar.started ??= db.config.start_hour*60;
    jar.pendingMin ??= 0;
  }
  const wild = save.wild ?? createWild(db,first.seed);
  delete wild.gentle;
  wild.caps = {...wild.caps, ...db.wild.caps};
  if (wild.civ) {
    wild.civ.frozen = true;
    if (wild.civ.lost) {
      wild.civ.lost = false;
      for (const e of wild.entities) if (db.civ.buildings[e.sp]) e.state = "done";
    }
  }
  if (jars.some(j=>j.kind==="model")) wild.onContract=jars.reduce((n,w)=>n+(w.crew?.length??0),0);
  const gap = first.time-wild.time;
  if (gap > 0 && gap <= 3*1440) advance(wild,db,gap);
  wild.time = first.time;
  wild.pendingMin = first.pendingMin;
  const meta = old ? {...save.meta,scene:"jar",tutorial:null} : save.meta ?? {};
  const game = { wild, jars, box, meta, player:{...newPlayer(!save.player),...save.player} };
  switchJar(game,save.active) || switchJar(game,0);
  return game;
}

export function loadSave(db) {
  try {
    return migrate(JSON.parse(localStorage.getItem(KEY) || "null"), db);
  } catch (error) {
    console.warn("讀檔失敗",error);
    return null;
  }
}

export function writeSave(save) {
  const data = {...save, meta:{...save.meta,savedAt:Date.now()}};
  if (data.jars) delete data.jar;
  try {
    localStorage.setItem(KEY,JSON.stringify(data));
    return true;
  } catch (error) {
    console.warn("存檔失敗",error);
    return false;
  }
}

export function clearSave() {
  localStorage.removeItem(KEY);
}

export function newGame(db,seed) {
  const jar = makeJar(db,seed,db.config.cols);
  return {wild:createWild(db,seed),jar,jars:[jar],active:0,box:[],player:newPlayer(),meta:{scene:"wild"}};
}
