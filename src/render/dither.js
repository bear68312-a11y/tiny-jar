// 像素風漸層：顏色分成幾階，階與階之間用 4×4 Bayer 網點過渡（不做平滑混色）。
import { mix } from "../../vendor/pixelfx/src/core/index.js";

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
export const bayer = (x, y) => BAYER[((y & 3) << 2) | (x & 3)];

/** 在 a、b 兩色之間取 steps 階的色階 */
export const steps = (a, b, n) => Array.from({ length: n }, (_, i) => mix(a, b, i / (n - 1)));

/** 依 t（0..1）在色階 ramp 中取色，並在階與階之間網點過渡 */
export function ditherRamp(ramp, t, x, y) {
  const f = Math.max(0, Math.min(0.9999, t)) * (ramp.length - 1);
  const i = Math.floor(f);
  return f - i > bayer(x, y) ? ramp[Math.min(ramp.length - 1, i + 1)] : ramp[i];
}
