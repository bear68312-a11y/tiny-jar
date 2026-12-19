// 擴充物種缺圖時才用的備援畫筆：蚜蟲、瓢蟲、獨角仙、青蛙、蝸牛、螢火蟲、鼠婦。
// 和 creatures.js 一樣，每個函式只負責「在 (x, y) 畫出這個姿勢」。
import { hex, mix, clamp } from "../../../vendor/pixelfx/src/core/index.js";

const PALE = hex("#f6efe0");

// ---------------- 蚜蟲 ----------------
export function drawAphid(p, L, x, y, t) {
  const B = L.body;
  p.px(x, y, B[1]); p.px(x + 1, y, B[0]);
  if (Math.sin(t * 2 + L.phase) > 0.7) p.px(x, y - 1, B[2]);
}

// ---------------- 瓢蟲 ----------------
export function drawLadybug(p, L, x, y, flap, dir = 1, flying = false) {
  const S = L.shell, B = L.body;
  if (flying) {
    // 鞘翅打開，後翅快速拍動
    const f = flap > 0.5 ? 1 : 0;
    p.blendPx(x - 2, y - 2 - f, hex("#e8eef2"), 0.7); p.blendPx(x + 2, y - 2 - f, hex("#e8eef2"), 0.7);
  }
  p.ellipse(x, y - 1, 2, 1.5, (d, a) => (Math.cos(a) < -0.2 && Math.sin(a) < 0 ? S[2] : d > 0.85 ? S[0] : S[1]));
  p.px(x - 1, y - 1, B[0]); p.px(x + 1, y - 2, B[0]); // 斑點
  p.px(x + dir * 2, y - 1, B[0]); // 頭
  p.px(x + dir * 2, y - 2, PALE);
}
export function drawLadybugLarva(p, L, x, y, t, dir = 1) {
  const C = L.larva;
  for (let i = 0; i < 4; i++) p.px(x - dir * i, y - (Math.sin(t * 3 + i) > 0.8 ? 1 : 0), i === 1 ? C[2] : i === 0 ? C[0] : C[1]);
}
export function drawLadybugPupa(p, L, x, y) {
  const C = L.pupa;
  p.ellipse(x, y, 1.3, 1.6, (d) => (d > 0.8 ? C[0] : C[1]));
  p.px(x - 1, y - 1, C[2]);
}

// ---------------- 獨角仙 ----------------
export function drawBeetle(p, L, x, y, flap, dir = 1, flying = false) {
  const B = L.body;
  if (flying) {
    const f = flap > 0.5 ? 1 : 0;
    p.blendPx(x - dir * 2, y - 3 - f, hex("#c9b9a6"), 0.65);
    p.blendPx(x - dir * 3, y - 3 - f, hex("#c9b9a6"), 0.5);
    p.blendPx(x, y - 3 - f, hex("#c9b9a6"), 0.5);
  }
  // 身體：深褐色、亮面在左上
  p.ellipse(x - dir * 0.5, y - 1.5, 3, 1.9, (d, a) => (Math.cos(a) < -0.1 && Math.sin(a) < -0.2 ? B[3] : d > 0.82 ? B[0] : B[1]));
  p.line(x - dir * 0.5, y - 3, x - dir * 0.5, y, B[0], 0.5); // 翅縫
  // 頭與角
  p.px(x + dir * 3, y - 1, B[0]); p.px(x + dir * 3, y - 2, B[1]);
  p.line(x + dir * 4, y - 2, x + dir * 5, y - 4, B[2]);
  p.px(x + dir * 6, y - 5, B[2]); p.px(x + dir * 5, y - 5, B[1]);
  // 腳
  if (!flying) for (const k of [-2, 0, 2]) p.px(x + k, y + 1, B[0]);
}
/** 幼蟲：白白胖胖、捲成 C 形，頭是橘褐色 */
export function drawGrub(p, L, x, y, t, dir = 1) {
  const C = L.larva;
  const wig = Math.sin(t * 1.5 + L.phase) * 0.3;
  for (let i = 0; i < 6; i++) {
    const a = -0.6 + i * 0.62 + wig;
    const sx = x + Math.cos(a) * 2.2 * dir, sy = y + Math.sin(a) * 1.8;
    p.circle(sx, sy, 1.1, i % 2 ? C[1] : C[2]);
  }
  const ha = -0.6 + wig;
  p.px(Math.round(x + Math.cos(ha) * 2.6 * dir), Math.round(y + Math.sin(ha) * 2.2), hex("#b8642e"));
}
export function drawBeetlePupa(p, L, x, y) {
  const B = L.body;
  // 蛹室：土裡一個橢圓的空間
  p.ellipse(x, y, 4, 2.6, hex("#24180f"));
  p.ellipse(x, y, 2.6, 1.6, (d, a) => (Math.cos(a) < 0 && Math.sin(a) < 0 ? hex("#e0a86a") : d > 0.8 ? hex("#8a5a32") : hex("#c4844a")));
  p.px(x + 2, y - 1, B[2]);
}

// ---------------- 青蛙 ----------------
/** hop：0 蹲著 … 1 跳到最高 */
export function drawFrog(p, L, x, y, hop, dir = 1) {
  const B = L.body;
  const stretch = hop > 0.05;
  // 後腳
  if (stretch) { p.line(x - dir * 2, y - 1, x - dir * 4, y + 1, B[1]); p.px(x - dir * 5, y + 1, B[0]); }
  else { p.ellipse(x - dir * 2, y - 1, 1.6, 1.2, B[1]); p.px(x - dir * 1, y, B[0]); }
  // 身體
  p.ellipse(x, y - 2, 2.8, 2, (d, a) => (Math.sin(a) > 0.4 ? B[3] : Math.cos(a) < 0 && Math.sin(a) < -0.2 ? B[2] : d > 0.85 ? B[0] : B[1]));
  // 眼睛
  p.px(x + dir * 1, y - 4, B[2]); p.px(x + dir * 2, y - 4, B[0]);
  p.px(x + dir * 2, y - 5, B[2]);
  // 前腳
  p.px(x + dir * 2, y, B[1]);
}
export function drawFrogEggs(p, L, x, y) {
  const [dark, jelly] = L.egg;
  for (const [dx, dy] of [[0, 0], [2, 0], [1, 1], [-1, 1], [3, 1]]) { p.blendPx(x + dx, y + dy, jelly, 0.6); p.px(x + dx, y + dy + (dx % 2 ? 0 : 0), dark); }
}
export function drawTadpole(p, L, x, y, t, dir = 1) {
  const B = L.body;
  p.circle(x, y, 1.2, (d, a) => (Math.sin(a) < 0 && Math.cos(a) < 0 ? B[1] : B[0]));
  const w = Math.sin(t * 8 + L.phase);
  p.px(x - dir * 2, y + (w > 0 ? 0 : 1), B[0]);
  p.px(x - dir * 3, y + (w > 0 ? 1 : 0), mix(B[0], B[1], 0.5));
}

// ---------------- 蝸牛 ----------------
export function drawSnail(p, L, x, y, dir = 1, sealed = false, t = 0) {
  const S = L.shell, B = L.body;
  if (!sealed) {
    // 腳和觸角
    p.line(x - dir * 2, y, x + dir * 3, y, B[1]);
    p.px(x + dir * 3, y - 1, B[1]);
    const e = Math.sin(t * 0.8 + L.phase) > 0 ? 0 : 1;
    p.px(x + dir * 4, y - 2 - e, B[0]); p.px(x + dir * 3, y - 3 + e, B[0]);
  }
  // 殼：一圈一圈的螺旋
  const cx = x - dir * 0.5, cy = y - 3;
  p.circle(cx, cy, 2.7, (d, a) => (d > 0.85 ? S[0] : Math.cos(a) < -0.2 && Math.sin(a) < 0 ? S[3] : d > 0.45 ? S[2] : S[1]));
  p.px(cx, cy, S[0]); p.px(cx + dir, cy - 1, S[0]);
  if (sealed) p.px(cx + dir * 2, cy + 2, hex("#eae2d0"));
}

// ---------------- 螢火蟲 ----------------
export function drawFirefly(p, L, x, y, flap, dir = 1, glow = 0, t = 0) {
  const B = L.body;
  p.px(x, y, B[0]); p.px(x + dir, y, B[2]); // 身體、紅色前胸
  p.px(x - dir, y, glow > 0.05 ? L.glowC : B[1]); // 尾巴
  const f = flap > 0.5 ? 1 : 0;
  p.blendPx(x, y - 1 - f, hex("#c8c6d0"), 0.55);
  if (glow > 0.05) {
    p.glow(x - dir, y, 11, L.glowC, 0.85 * glow);
    p.light(x - dir, y, L.glowC, 1.3 * glow); p.light(x - dir + 1, y, L.glowC, 0.6 * glow);
  }
}
export function drawFireflyLarva(p, L, x, y, walk, dir = 1, glow = 0) {
  const B = L.body;
  const step = Math.floor(walk * 3) % 2;
  for (let i = 0; i < 4; i++) p.px(x - dir * i, y - (i === 1 && step ? 1 : 0), i === 0 ? B[2] : B[0]);
  if (glow > 0.05) { p.px(x - dir * 3, y, L.glowC); p.glow(x - dir * 3, y, 6, L.glowC, 0.6 * glow); p.light(x - dir * 3, y, L.glowC, 0.7 * glow); }
}

// ---------------- 鼠婦 ----------------
export function drawPillbug(p, L, x, y, walk, dir = 1, curled = false) {
  const B = L.body;
  if (curled) {
    p.circle(x, y - 1, 1.6, (d, a) => (Math.cos(a) < 0 && Math.sin(a) < 0 ? B[3] : d > 0.8 ? B[0] : B[1]));
    p.px(x, y - 1, B[0]);
    return;
  }
  const step = Math.floor(walk * 5) % 2;
  p.ellipse(x, y - 1, 2.6, 1.3, (d, a) => (Math.sin(a) < -0.3 ? B[2] : d > 0.85 ? B[0] : B[1]));
  for (let k = -1; k <= 1; k++) p.px(x + k, y - 2, B[3 - (k + 2) % 2]); // 節
  p.px(x + dir * 3, y - 1, B[0]);
  p.px(x + dir * 3 + dir, y - 2, B[0]); // 觸角
  for (let k = -2; k <= 2; k += 2) p.px(x + k + (step ? 1 : 0), y, B[0]);
}

export const clamp01 = clamp;

// ---------------- 蜜蜂與蜂巢 ----------------
export function drawBee(p, L, x, y, flap, dir = 1) {
  const B = L.body;
  p.px(x - dir, y, B[1]); p.px(x, y, B[0]); p.px(x + dir, y, B[1]); p.px(x - dir * 2, y, B[0]);
  p.px(x - dir, y + 1, B[2]); p.px(x, y + 1, B[1]);
  p.px(x + dir * 2, y, B[0]); // 頭
  const f = flap > 0.5 ? 1 : 0;
  p.blendPx(x, y - 1 - f, L.wingTint ?? hex("#f4f8ff"), 0.8);
  p.blendPx(x - dir, y - 1 - f, L.wingTint ?? hex("#f4f8ff"), 0.6);
}

const WAX = [hex("#8a5a20"), hex("#c8963c"), hex("#e8b860"), hex("#f6dc96")];
const HONEY = [hex("#c06a10"), hex("#e8941e"), hex("#f6be4a")];
/** 掛在樹枝下的蜂巢（切開一半，看得到六角形巢室、蜂蜜和白白的幼蟲）；fill：蜂蜜存量 0..1 */
export function drawHive(p, x, y, fill, t, seed) {
  p.line(x, y - 3, x, y, WAX[0]);
  const cx = x, cy = y + 7, rx = 5, ry = 7;
  for (let yy = Math.floor(cy - ry); yy <= cy + ry; yy++) {
    for (let xx = Math.floor(cx - rx); xx <= cx + rx; xx++) {
      const d = Math.hypot((xx - cx) / rx, (yy - cy) / ry);
      if (d > 1) continue;
      if (d > 0.78) { p.put(xx, yy, (xx + yy) % 3 ? WAX[1] : WAX[0]); continue; } // 外殼
      // 巢室：每 2 px 一格，錯開排列
      const wall = (yy % 3 === 0) || ((xx + (Math.floor(yy / 3) % 2)) % 3 === 0);
      if (wall) { p.put(xx, yy, WAX[3]); continue; }
      const level = (cy + ry - yy) / (ry * 2); // 由下往上裝滿
      if (level < fill) p.put(xx, yy, HONEY[(xx + yy) % 2 ? 1 : 2]);
      else if ((xx * 7 + yy * 13 + seed) % 11 === 0) p.put(xx, yy, hex("#fbf4e6")); // 幼蟲
      else p.put(xx, yy, WAX[2]);
    }
  }
  if (fill > 0.3) p.glow(cx, cy + 2, 6, HONEY[2], 0.12);
}
