// 本機存檔只寫 jars，讀檔後再讓 jar 指向使用中的世界，避免重複儲存。
import { migrateModel } from "../game/migrateModel.js";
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
    // 最早期的舊瓶子有文明時代（civ.era）、沒有材料庫存（civ.store）：照舊規則。
    // 新式瓶子（有 civ.store）就算因為「小小人自己蓋」記了時代，也還是新式瓶子。
    if (jar.kind === "jar" && jar.civ?.era !== undefined && !jar.civ.store) jar.kind = "classic";
    // 修復：v0.7 的錯誤曾把「有時代的新式瓶子」誤轉成舊規則，造成外面全黑、藍圖頁空白。有 civ.store 的就轉回新式瓶子
    if (jar.kind === "classic" && jar.civ?.store) jar.kind = "jar";
    if (jar.kind === "jar") {
      jar.lamp ??= true;
      jar.civ ??= {food:0,store:{}};
      jar.civ.store ??= {};
    }
    if (jar.kind==="model") {
      jar.pendingMin??=0;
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
  delete wild.onContract;
  const gap = first.time-wild.time;
  if (gap > 0 && gap <= 3*1440) advance(wild,db,gap);
  wild.time = first.time;
  wild.pendingMin = first.pendingMin;
  const meta = old ? {...save.meta,scene:"jar",tutorial:null} : save.meta ?? {};
  const game = { wild, jars, box, meta, player:{...newPlayer(!save.player),...save.player} };
  // v0.8：商店的「模型」分頁拿掉了（有藍圖就能做精緻大型版），買過模型藍圖的人原價退回金幣
  const kits = game.player.modelPlans ?? [];
  if (kits.length && !game.player.modelRefunded) {
    const back = kits.reduce((sum, id) => sum + (db.kits?.[id]?.price ?? 0), 0);
    game.player.coins += back;
    game.player.modelRefunded = back;
    (meta.notices ??= []).push("商店的「模型」分頁已經拿掉：有小木屋、老爺車、帆船的藍圖就能做精緻大型版。之前買的模型藍圖退回 " + back + " 金幣。");
  }
  for (const w of jars) if (w.kind==="model") migrateModel(game,db,w);
  switchJar(game,save.active) || switchJar(game,0);
  return game;
}

// ---------------- 存檔位置 ----------------
// 主要存在 IndexedDB（空間大，通常幾百 MB）；localStorage（約 5MB）只留一份「精簡備份」：
// 拿掉作品集照片和展示品縮圖，避免被照片塞滿而整份存不進去（以前關掉再開會回到舊進度就是這個原因）。
// 讀檔時兩邊都讀，用存檔時間比較新的那份。
const IDB_NAME = "tinyjar", IDB_STORE = "saves";
let cached = null;          // preloadSave() 讀到的字串
let health = { ok: true, error: null, at: 0 };

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("沒有 IndexedDB"));
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
let dbPromise = null;
const idb = () => (dbPromise ??= openDb().catch((e) => { dbPromise = null; throw e; }));
async function idbGet(key) {
  const d = await idb();
  return new Promise((resolve, reject) => {
    const req = d.transaction(IDB_STORE, "readonly").objectStore(IDB_STORE).get(key);
    req.onsuccess = () => resolve(req.result ?? null);
    req.onerror = () => reject(req.error);
  });
}
async function idbPut(key, value) {
  const d = await idb();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(IDB_STORE, "readwrite");
    tx.objectStore(IDB_STORE).put(value, key);
    tx.oncomplete = () => resolve(true);
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("寫入失敗"));
  });
}
async function idbDelete(key) {
  try {
    const d = await idb();
    await new Promise((resolve, reject) => {
      const tx = d.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = resolve;
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } catch { /* 沒有 IndexedDB 就算了 */ }
}
const savedAt = (text) => { try { return JSON.parse(text)?.meta?.savedAt ?? 0; } catch { return -1; } };

/** localStorage 的精簡備份比較新時（關頁面前 IndexedDB 還沒寫完），把照片從 IndexedDB 那份補回來 */
export function withPhotos(lsText, idbText) {
  try {
    const ls = JSON.parse(lsText), idb = JSON.parse(idbText);
    const photos = new Map();
    for (const a of idb?.player?.portfolio ?? []) if (a.photo) photos.set(a.name + "|" + a.date + "|" + a.score, a.photo);
    for (const a of ls?.player?.portfolio ?? []) if (!a.photo) a.photo = photos.get(a.name + "|" + a.date + "|" + a.score) ?? "";
    const shots = new Map((idb?.player?.exhibits ?? []).filter((e) => e.photo).map((e) => [e.id, e.photo]));
    for (const e of ls?.player?.exhibits ?? []) if (!e.photo && shots.has(e.id)) e.photo = shots.get(e.id);
    return JSON.stringify(ls);
  } catch { return lsText; }
}

/** 開始遊戲前先讀好存檔（IndexedDB 是非同步的） */
export async function preloadSave() {
  let fromIdb = null, fromLs = null;
  try { fromIdb = await idbGet(KEY); } catch (e) { console.warn("IndexedDB 讀不到", e); }
  try { fromLs = localStorage.getItem(KEY); } catch { /* 封鎖網站資料時會丟錯 */ }
  cached = !fromIdb ? fromLs : !fromLs ? fromIdb : savedAt(fromLs) > savedAt(fromIdb) ? withPhotos(fromLs, fromIdb) : fromIdb;
  return cached;
}

export function loadSave(db) {
  try {
    const text = cached ?? localStorage.getItem(KEY);
    return migrate(JSON.parse(text || "null"), db);
  } catch (error) {
    console.warn("讀檔失敗",error);
    return null;
  }
}

/** 拿掉大張照片的精簡版（給 localStorage 當備份） */
function slim(data) {
  const p = data.player;
  if (!p) return data;
  return { ...data, player: { ...p, portfolio: (p.portfolio ?? []).map((a) => ({ ...a, photo: "" })), exhibits: (p.exhibits ?? []).map((e) => ({ ...e, photo: undefined })) } };
}

/** 最近一次存檔的狀態：{ ok, error, at } */
export const saveHealth = () => health;

export function writeSave(save) {
  const data = {...save, meta:{...save.meta,savedAt:Date.now()}};
  if (data.jars) delete data.jar;
  const text = JSON.stringify(data);
  let lsOk = false;
  try { localStorage.setItem(KEY, JSON.stringify(slim(data))); lsOk = true; } catch (error) { console.warn("精簡備份存不進 localStorage", error); }
  cached = text;
  idbPut(KEY, text).then(
    () => { health = { ok: true, error: null, at: Date.now() }; },
    (error) => { console.warn("IndexedDB 存檔失敗", error); health = { ok: lsOk, error: lsOk ? "照片沒存到" : "存檔失敗", at: Date.now() }; },
  );
  if (!lsOk && typeof indexedDB === "undefined") { health = { ok: false, error: "存檔失敗", at: Date.now() }; return false; }
  return true;
}

/** 等 IndexedDB 真的寫完（還原存檔後要重新整理頁面時用） */
export async function writeSaveNow(save) {
  const data = {...save, meta:{...save.meta,savedAt:Date.now()}};
  if (data.jars) delete data.jar;
  const text = JSON.stringify(data);
  let ok = false;
  try { localStorage.setItem(KEY, JSON.stringify(slim(data))); ok = true; } catch { /* 交給 IndexedDB */ }
  try { await idbPut(KEY, text); ok = true; } catch (e) { console.warn("IndexedDB 存檔失敗", e); }
  cached = text;
  return ok;
}

export async function clearSave() {
  try { localStorage.removeItem(KEY); } catch { /* 沒關係 */ }
  cached = null;
  await idbDelete(KEY);
}

export function newGame(db,seed) {
  const jar = makeJar(db,seed,db.config.cols);
  return {wild:createWild(db,seed),jar,jars:[jar],active:0,box:[],player:newPlayer(),meta:{scene:"wild"}};
}
