// 畫面尺寸與玻璃瓶的形狀。所有座標都是內部像素（432 × 768，直式 9:16）。
import { ease, clamp } from "../../vendor/pixelfx/src/core/index.js";

export const W = 432;
export const H = 768;
export const CX = 216;

export const JAR = {
  lipTop: 88,     // 瓶口上緣
  neckTop: 96,    // 瓶頸開始
  neckHalf: 62,
  shoulder0: 116,  // 瓶肩開始變寬
  shoulder1: 176,
  bodyHalf: 156,
  bottom: 628,    // 瓶底外緣
  corner: 44,
  glass: 4,
};
export const TABLE_Y = 630;
export const FLOOR_Y = JAR.bottom - JAR.glass; // 瓶內底部（第一列可放東西的 y）

/** 瓶子外緣在 y 的半寬；不在瓶身範圍回傳 -1 */
export function outerHalf(y) {
  const j = JAR;
  if (y < j.neckTop || y > j.bottom) return -1;
  if (y < j.shoulder0) return j.neckHalf;
  if (y < j.shoulder1) return j.neckHalf + (j.bodyHalf - j.neckHalf) * ease.inOutSine((y - j.shoulder0) / (j.shoulder1 - j.shoulder0));
  const yc = j.bottom - j.corner;
  if (y > yc) {
    const dy = y - yc;
    return j.bodyHalf - j.corner + Math.sqrt(Math.max(0, j.corner * j.corner - dy * dy));
  }
  return j.bodyHalf;
}

/** 瓶子內部在 y 的半寬（扣掉玻璃厚度） */
export function innerHalf(y) {
  const h = outerHalf(y);
  return h < 0 || y > FLOOR_Y ? -1 : h - JAR.glass;
}

export const insideJar = (x, y) => {
  const h = innerHalf(Math.floor(y));
  return h >= 0 && Math.abs(x + 0.5 - CX) <= h;
};

// 欄位：瓶內水平切成 cols 欄
export const INNER_LEFT = CX - JAR.bodyHalf + JAR.glass;
export const INNER_RIGHT = CX + JAR.bodyHalf - JAR.glass;

export function makeCols(n) {
  const left = n === 8 ? CX-108 : INNER_LEFT, right = W-left;
  const w = (right-left) / n;
  const half = y => {
    if (n === 16 && y < 183) return -1;
    if (n !== 8) return innerHalf(y);
    if (y < 121 || y > FLOOR_Y) return -1;
    if (y < 214) return 35 + 73 * ease.inOutSine(Math.max(0,y-147)/67);
    return y <= 592 ? 108 : 76 + Math.sqrt(Math.max(0,32**2-(y-592)**2));
  };
  return {
    n, w, left, right, half,
    inside: (x,y) => Math.abs(x+.5-CX) <= half(Math.floor(y)),
    center: (i) => left + (i + 0.5) * w,
    at: (x) => clamp(Math.floor((x - left) / w), 0, n - 1),
  };
}
