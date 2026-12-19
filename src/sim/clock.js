// 時間倍率：實際倍率 = 基礎倍率 × 各種加成（新手期、廣告、開發測試）。
// base_scale 72 代表 1 現實小時 = 3 遊戲天（約 20 分鐘一天）。

/** @param mods 例如 { tutorial: 80, ad: 1, dev: 1 } */
export function effectiveScale(db, mods = {}) {
  let s = db.config.base_scale;
  for (const v of Object.values(mods)) if (typeof v === "number" && v > 0) s *= v;
  return s;
}

/** 現實毫秒 → 遊戲分鐘 */
export const realMsToGameMin = (ms, scale) => (ms / 60000) * scale;
