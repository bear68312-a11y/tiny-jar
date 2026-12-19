// 動態蛛網與繭，以及圖集缺圖時才用的小動物畫筆。每個函式只負責「在 (x, y) 畫出這個姿勢」，移動和位置由 actors.js 決定。
import { Rng, hex, mix, clamp, TAU } from "../../../vendor/pixelfx/src/core/index.js";

const ramp = (list) => list.map(hex);
const looks = new Map();
export function creatureLook(ent, sp) {
  const k = ent.uid + ":" + ent.seed;
  let L = looks.get(k);
  if (L) return L;
  const v = sp.visual || {}, R = new Rng(ent.seed);
  let wing = null;
  if (v.wing_variants) {
    const total = v.wing_variants.reduce((a, b) => a + b.weight, 0);
    let pick = R.range(0, total);
    wing = v.wing_variants[0].ramp;
    for (const w of v.wing_variants) if ((pick -= w.weight) < 0) { wing = w.ramp; break; }
    wing = ramp(wing);
  }
  L = {
    phase: R.range(0, TAU), wing,
    body: v.body ? ramp(v.body) : null,
    larva: v.larva ? ramp(v.larva) : null,
    pupa: v.pupa ? ramp(v.pupa) : null,
    mark: v.mark ? hex(v.mark) : null,
    web: v.web ? hex(v.web) : null,
    wingTint: v.wing ? hex(v.wing) : null,
    sprite: v.sprite ?? null,
    shell: v.shell ? ramp(v.shell) : null,
    egg: v.egg ? ramp(v.egg) : null,
    glowC: v.glow ? hex(v.glow) : null,
  };
  looks.set(k, L);
  return L;
}
export const forgetCreature = (ent) => looks.delete(ent.uid + ":" + ent.seed);

const SILK = hex("#f4f6f8"), SILK_D = hex("#b9c2c8"), EGG = hex("#f3e6a8"), EGG_D = hex("#b39a54"), DEAD = hex("#6e6470");

// ---------------- 蝴蝶 ----------------
/** flap：0 收起（側面） … 1 完全張開；dir：1 朝右、-1 朝左 */
export function drawButterfly(p, L, x, y, flap, dir = 1) {
  const W = L.wing, B = L.body;
  const o = clamp(flap);
  // 翅膀：上翅大、下翅小；張開時往兩側，收起時疊在背上
  for (const side of [-1, 1]) {
    // 收起時翅膀仍有一點寬度（側面看得到翅膀的面），張開時往兩側展開
    const sx = side * (1.0 + 2.6 * o);
    const up = { x: x + sx, y: y - 2 + (1 - o) * -0.6, rx: 1.4 + 2.0 * o, ry: 2.7 };
    const lo = { x: x + side * (0.8 + 1.8 * o), y: y + 1.4, rx: 1.1 + 1.3 * o, ry: 1.7 };
    const back = (side === -dir);
    for (const w of [lo, up]) {
      p.ellipse(w.x, w.y, w.rx, w.ry, (d, a) => {
        if (d > 0.78) return back ? W[0] : mix(W[0], W[1], 0.4);
        if (w === up && d < 0.35 && o > 0.4) return W[0]; // 翅膀上的小斑點
        return Math.sin(a) < -0.2 ? (back ? W[1] : W[3]) : back ? W[1] : W[2];
      });
    }
  }
  // 身體與觸角
  p.line(x, y - 2, x, y + 2, B[0]);
  p.px(x, y - 3, B[1]);
  p.px(x + dir, y - 4, B[0]);
  p.px(x - dir * 0 + dir * 2, y - 5, B[0]);
}

// ---------------- 蚊子 ----------------
export function drawMosquito(p, L, x, y, flap, dir = 1) {
  const B = L.body;
  p.line(x - dir * 2, y, x + dir, y - 1, B[0]); // 細長的身體
  p.px(x + dir * 2, y - 1, B[1]);
  // 長腳
  p.px(x - dir, y + 1, B[2]); p.px(x - dir * 2, y + 2, B[2]);
  p.px(x + dir, y + 1, B[2]); p.px(x + dir, y + 2, B[2]);
  // 翅膀（快速振動，半透明）
  const wy = y - 2 - (flap > 0.5 ? 1 : 0);
  p.blendPx(Math.round(x - dir), Math.round(wy), L.wingTint, 0.75);
  p.blendPx(Math.round(x), Math.round(wy), L.wingTint, 0.6);
}

// ---------------- 螞蟻 ----------------
export function drawAnt(p, L, x, y, walk, dir = 1) {
  const B = L.body;
  const step = Math.floor(walk * 4) % 2;
  // 腳（左右交替）
  for (let i = -1; i <= 1; i++) {
    const lx = x + i * 1.2;
    p.px(lx + (step ? 0.6 : -0.6) * (i === 0 ? -1 : 1), y, B[0]);
  }
  // 腹、胸、頭
  p.ellipse(x - dir * 2.2, y - 1.6, 1.6, 1.3, (d, a) => (Math.sin(a) < -0.3 && d < 0.8 ? B[2] : B[0]));
  p.px(x, y - 1.5, B[1]);
  p.circle(x + dir * 2, y - 2, 1.1, (d, a) => (Math.sin(a) < -0.2 ? B[1] : B[0]));
  // 觸角
  p.px(x + dir * 3, y - 3.5, B[0]);
  p.px(x + dir * 4, y - 4, B[1]);
}

/** 蟻后：比工蟻大一圈，腹部又圓又長 */
export function drawQueenAnt(p, L, x, y, walk, dir = 1) {
  const B = L.body;
  p.ellipse(x - dir * 3.6, y - 1.8, 2.6, 1.8, (d, a) => (Math.sin(a) < -0.3 && d < 0.8 ? B[2] : B[0]));
  p.px(x - dir * 4, y - 2.6, hex("#8e7a86"));
  drawAnt(p, L, x, y, walk, dir);
}

// ---------------- 蚯蚓 ----------------
/** pts：從頭到尾的身體節點（畫面座標）；curl：縮成一團 */
export function drawWorm(p, L, pts, t) {
  const B = L.body;
  for (let i = pts.length - 1; i >= 0; i--) {
    const [x, y] = pts[i];
    const band = i === 2 || i === 3; // 環帶
    const c = i === 0 ? B[3] : band ? B[1] : (i % 2 ? B[2] : B[1]);
    p.px(Math.round(x), Math.round(y), c);
  }
  // 身體下緣一點陰影，讓蟲比較立體
  for (let i = 1; i < pts.length; i += 2) p.blendPx(Math.round(pts[i][0]), Math.round(pts[i][1]) + 1, B[0], 0.6);
}

// ---------------- 蜘蛛 ----------------
export function drawSpider(p, L, x, y, walk, hanging = false) {
  const B = L.body;
  const wig = Math.sin(walk * TAU) * 0.6;
  // 8 隻腳：每側 4 隻，有關節
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const ang = (hanging ? -1.2 + i * 0.75 : -0.9 + i * 0.55) + (i % 2 ? wig : -wig) * 0.3;
      const kx = x + side * Math.cos(ang) * 2.6, ky = y + Math.sin(ang) * 2.2 - 1;
      const tx = kx + side * Math.cos(ang + 0.9) * 2.2, ty = ky + Math.abs(Math.sin(ang + 0.9)) * 2.4;
      p.line(x + side, y, kx, ky, B[0]);
      p.line(kx, ky, tx, ty, B[0]);
    }
  }
  // 頭胸部與腹部
  p.circle(x, y - 0.5, 1.4, (d, a) => (Math.sin(a) < -0.3 && d < 0.7 ? B[2] : B[1]));
  p.ellipse(x, y + 2.4, 2.4, 2.1, (d, a) => (d > 0.8 ? B[0] : Math.sin(a) < -0.2 && Math.cos(a) < 0.3 ? B[2] : B[1]));
  if (L.mark) { p.px(x, y + 2, L.mark); p.px(x - 1, y + 3, L.mark); p.px(x + 1, y + 3, L.mark); }
}

/** 圓形蛛網：progress 0..1（結網中）；k 透明度 */
export function drawWeb(p, L, cx, cy, r, anchors, progress = 1, t = 0) {
  const c = L.web || SILK;
  const spokes = 8;
  // 錨線：從網連到植物、石頭或瓶壁（很細很淡）
  for (const [ax, ay] of anchors) p.line(ax, ay, cx, cy, c, 0.32 * Math.min(1, progress * 3));
  // 放射絲：從中心留一點空，往外畫
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * TAU + 0.2;
    if (i / spokes > progress * 1.4) break;
    p.line(cx + Math.cos(a) * 3, cy + Math.sin(a) * 3, cx + Math.cos(a) * r, cy + Math.sin(a) * r, c, 0.42);
  }
  // 同心的多邊形絲（像真的圓網一樣在每條放射絲之間拉直）
  const rings = [0.38, 0.6, 0.82, 1.0];
  const shown = Math.floor(rings.length * clamp((progress - 0.3) / 0.7) + 1e-6);
  for (let k = 0; k < shown; k++) {
    const rr = r * rings[k];
    for (let i = 0; i < spokes; i++) {
      const a0 = (i / spokes) * TAU + 0.2, a1 = ((i + 1) / spokes) * TAU + 0.2;
      p.line(cx + Math.cos(a0) * rr, cy + Math.sin(a0) * rr, cx + Math.cos(a1) * rr, cy + Math.sin(a1) * rr, c, 0.3);
    }
  }
  // 露珠在光線下閃一下
  const g = (Math.sin(t * 0.7) + 1) / 2;
  if (progress >= 1 && g > 0.9) p.light(cx + r * 0.5, cy - r * 0.3, SILK, 0.5 * (g - 0.9) * 10);
}

/** 被蛛絲纏住的繭；wrap 0..1 纏繞進度 */
export function drawCocoon(p, x, y, wrap = 1, a = 1) {
  if (wrap <= 0) return;
  p.ellipse(x, y, 3.2 * wrap + 1, 4.8 * wrap + 1, (d, ang) => (d > 0.8 ? SILK_D : (Math.floor((y + Math.sin(ang) * 3) * 1.2) % 2 ? SILK : mix(SILK, SILK_D, 0.4))), a);
  p.line(x, y - 6, x, y - 10, SILK_D, 0.7 * a);
}

// ---------------- 幼年期 ----------------
export function drawEgg(p, x, y) {
  p.px(x, y, EGG);
  p.px(x + 1, y, EGG_D);
}

export function drawCaterpillar(p, L, x, y, t, dir = 1) {
  const C = L.larva;
  const wave = Math.sin(t * 3 + L.phase);
  for (let i = 0; i < 5; i++) {
    const sx = x - dir * i * 1.4, sy = y - Math.max(0, Math.sin(wave + i * 0.9)) * 1.2;
    p.circle(sx, sy, 1.0, i === 0 ? C[0] : (i % 2 ? C[1] : C[2]));
  }
  p.px(x + dir, y - 1, C[0]);
}

export function drawChrysalis(p, L, x, y, t) {
  const C = L.pupa;
  const sway = Math.sin(t * 0.8 + L.phase) * 0.4;
  p.line(x, y - 3, x + sway, y - 1, SILK_D, 0.8);
  p.ellipse(x + sway, y + 1.5, 1.4, 2.6, (d, a) => (d > 0.8 ? C[0] : Math.cos(a) < 0 ? C[2] : C[1]));
}

/** 水裡的蚊子幼期：卵（水面的小點）、孑孓（扭動）、蛹（逗號形） */
export function drawAquatic(p, L, stage, x, y, t) {
  const B = L.body;
  if (stage === "egg") {
    p.px(x, y, B[0]); p.px(x + 1, y, B[1]); p.px(x + 2, y, B[0]);
  } else if (stage === "larva") {
    const w = Math.sin(t * 6 + L.phase);
    p.px(x, y, B[0]);
    p.px(x + (w > 0 ? 1 : -1), y + 1, B[0]);
    p.px(x, y + 2, B[1]);
    p.px(x + (w > 0 ? -1 : 1), y + 3, B[1]);
  } else {
    p.circle(x, y, 1.1, B[0]);
    p.px(x + 1, y + 1, B[1]);
  }
}

/** 一般的小昆蟲遺體 */
export function drawDeadBug(p, x, y, mass) {
  if (mass <= 0.005) return;
  p.px(x, y - 1, DEAD);
  p.px(x + 1, y - 1, mix(DEAD, hex("#3a3340"), 0.5));
}
