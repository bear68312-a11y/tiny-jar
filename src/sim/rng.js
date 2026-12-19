// 確定性亂數（mulberry32）。狀態是一個 32 位元整數，存在 world.rng，所以存檔後可以完整重現。

export function rngNext(world) {
  let a = (world.rng = (world.rng + 0x6d2b79f5) >>> 0);
  a = Math.imul(a ^ (a >>> 15), a | 1);
  a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
  return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
}

export const rngRange = (world, lo, hi) => lo + (hi - lo) * rngNext(world);

/** lo..hi（含兩端）的整數 */
export const rngInt = (world, lo, hi) => lo + Math.floor(rngNext(world) * (hi - lo + 1));

export const rngChance = (world, p) => p >= 1 || (p > 0 && rngNext(world) < p);

/** 用字串或數字當種子，得到一個 32 位元初始狀態 */
export function seedFrom(value) {
  const s = String(value);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}
