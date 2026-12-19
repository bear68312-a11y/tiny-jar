// 模型瓶的造景畫法：土層、靜止的水面、乾燥裝飾、可以拉大小的建築。
// 拉寬：把建築圖切成左、中、右三段，中段重複；加樓層：把牆身那一段往上重複。
// 這樣放大不會把像素拉歪（之後 Codex 會補上專門畫的可拼接部件，名稱 <藍圖>.mod.left/mid/right/floor/roof，有就優先用）。
import { hex, mix } from "../../vendor/pixelfx/src/core/index.js";
import { blit, hasSprite, spriteRect } from "./sprites.js";
import { PAL } from "./palette.js";
import { DIO, colW, colX, groundY, hasWater, siteSteps, sizeRules, ensureDiorama } from "../game/diorama.js";
import { drawGround } from "./archetypes/ground.js";
import { drawKit } from "./models.js";

const clay = PAL.soil, turf = ["#dce879", "#abd35e", "#76af55", "#4e8a52"].map(hex);
const water = PAL.water;

function shade(p, x, y, w, h, c, a) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) p.blendPx(x + i, y + j, c, a);
}

function put(p, x, y, c) {
  const a = c >>> 24;
  if (a === 255) p.put(x, y, c);
  else if (a) p.blendPx(x, y, c | 0xff000000, a / 255);
}

/** 依切片規則畫出拉伸後的圖。x 是中心，y 是腳底。 */
export function blitStretch(p, name, x, y, { w: tw, floors = 1, scale = 1, t = 0, alpha = 1, reveal = 1, band = [0.3, 0.7], body = [0.38, 0.86] } = {}) {
  const r = spriteRect(name, { t });
  if (!r) return false;
  const { w, h, sx, sy, stride, pixels } = r;
  const a0 = Math.floor(w * band[0]), a1 = Math.max(a0 + 1, Math.ceil(w * band[1]));
  const b0 = Math.floor(h * body[0]), b1 = Math.max(b0 + 1, Math.ceil(h * body[1]));
  const outW = Math.max(w, Math.round(tw / scale)), extraW = outW - w;
  const extraH = (b1 - b0) * (floors - 1), outH = h + extraH;
  // 輸出像素 (u, v) 對應到原圖的 (i, j)
  const srcX = (u) => (u < a0 ? u : u >= a1 + extraW ? u - extraW : a0 + ((u - a0) % (a1 - a0)));
  const srcY = (v) => (v < b0 ? v : v >= b1 + extraH ? v - extraH : b0 + ((v - b0) % (b1 - b0)));
  const left = Math.round(x - (outW * scale) / 2), top = Math.round(y - outH * scale);
  const cut = Math.round(outH * (1 - reveal)); // 施工中：從下往上慢慢出現
  for (let v = cut; v < outH; v++) {
    const j = srcY(v);
    for (let u = 0; u < outW; u++) {
      let c = pixels[(sy + j) * stride + sx + srcX(u)];
      if (!(c >>> 24)) continue;
      if (alpha < 1) c = (c & 0xffffff) | (Math.round((c >>> 24) * alpha) << 24);
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) put(p, left + u * scale + dx, top + v * scale + dy, c);
    }
  }
  return true;
}

/** 土層：一欄欄內插，上面一層草皮 */
function drawTerrain(p, w) {
  for (let x = DIO.left; x < DIO.right; x++) {
    const top = Math.round(groundY(w, x));
    for (let y = top; y < DIO.base; y++) {
      const d = y - top;
      const c = d === 0 ? turf[0] : d === 1 ? turf[1] : d < 3 ? turf[2] : d < 4 ? turf[3] : clay[Math.max(0, 5 - Math.floor((d / (DIO.base - top + 1)) * 5))];
      p.put(x, y, c);
    }
  }
}

/** 水：每段連通的水面是平的（settleWater 已經把水面高度拉平） */
function drawWater(p, w, t) {
  for (let x = DIO.left; x < DIO.right; x++) {
    const i = Math.max(0, Math.min(DIO.cols - 1, Math.floor((x - DIO.left) / colW)));
    const c = w.cols[i];
    if (c.water < 0.5) continue;
    const surface = Math.round(DIO.base - c.soil * DIO.soilPx - c.water);
    const bottom = Math.round(groundY(w, x));
    for (let y = surface; y < bottom; y++) {
      const d = y - surface;
      if (d === 0) p.blendPx(x, y, Math.sin(x * 0.31 + t * 2) > 0.5 ? PAL.white : water[2], 0.9);
      else p.blendPx(x, y, d < 4 ? water[1] : water[0], Math.min(0.75, 0.42 + d * 0.015));
    }
  }
}

function drawDecor(p, w, db, t) {
  for (const d of w.decor) {
    const sp = db.species[d.sp];
    const st = sp.stages[d.stage] ?? sp.stages[0];
    const y = Math.round(groundY(w, d.x));
    // 乾燥保存：圖照原本的階段畫，不會長也不會枯
    if (!blit(p, d.sp + "." + st.stage, d.x, y) && !blit(p, d.sp + "." + st.stage + ".idle", d.x, y, { t: 0 }))
      drawGround(p, { ...d, state: "idle", hp: 1, dead: false }, sp, { x: d.x, y, stage: st.stage, dead: false, hp: 1, state: "idle" });
  }
}

/** 建築：完成的照拉伸後的大小畫；施工中的從下往上出現，加上施工架 */
export function drawSite(p, w, db, s, t, { ghost = false, bad = false } = {}) {
  const b = db.plans[s.id];
  const x0 = DIO.left + s.col * colW, x1 = x0 + s.w * colW, cx = (x0 + x1) / 2;
  const cells = w.cols.slice(s.col, s.col + s.w);
  const onWater = b.need?.on_pool && cells.some(hasWater);
  // 地基：取這幾欄裡最高的地面（蓋在水上的取水面）
  let base = Math.min(...cells.map((c, k) => Math.round(groundY(w, DIO.left + (s.col + k + 0.5) * colW))));
  if (onWater) base = Math.min(...cells.map((c) => Math.round(DIO.base - c.soil * DIO.soilPx - c.water))) + 3;
  const steps = s.steps || siteSteps(db, s).length;
  const reveal = ghost ? 1 : s.done ? 1 : Math.max(0.08, s.index / steps);
  if (s.deluxe) {
    const kit = db.kits[sizeRules(db, s.id).kit];
    if (ghost) { shade(p, Math.round(x0), DIO.top, Math.round(x1 - x0), DIO.base - DIO.top, hex(bad ? "#e06050" : "#ffffff"), bad ? 0.3 : 0.16); return base; }
    drawKit(p, kit, s.done ? kit.parts.length : s.index, DIO.left - 4, base, t, s.done ? 1 : 0, !!s.plant, s.pigment);
    return base;
  }
  const mods = b.id + ".mod";
  const name = hasSprite(mods + ".mid") ? null : (s.done || ghost ? b.id + ".done" : b.id + ".construct");
  if (name) blitStretch(p, name, cx, base, { w: s.w * colW, floors: s.floors, scale: s.scale, t, reveal, alpha: ghost ? 0.55 : 1, band: b.stretch?.band, body: b.stretch?.body });
  if (ghost) {
    p.rect(Math.round(x0), base + 1, Math.round(x1 - x0), 2, bad ? hex("#e06050") : hex("#ffffff"));
  } else if (!s.done) {
    // 施工架
    const scaffold = hex("#a8713f");
    const top = base - Math.round(38 * s.floors * s.scale);
    for (const xx of [x0 + 2, x1 - 3]) p.rect(Math.round(xx), top, 1, base - top, scaffold);
    for (let y = base - 8; y > top; y -= 10) p.rect(Math.round(x0 + 2), y, Math.round(x1 - x0 - 4), 1, scaffold);
  }
  return base;
}

/** 整個造景：土 → 裝飾 → 建築 → 水（水畫在最上面，蓋在橋腳和船身下半） */
export function drawDiorama(p, w, db, t, ghost) {
  ensureDiorama(w);
  drawTerrain(p, w);
  drawDecor(p, w, db, t);
  for (const s of w.sites) drawSite(p, w, db, s, t);
  drawWater(p, w, t);
  if (ghost) drawSite(p, w, db, ghost.site, t, { ghost: true, bad: !!ghost.error });
}

/** 工匠送零件時的目標點（建築的中間偏上） */
export function siteTarget(w, db, s) {
  const x = DIO.left + (s.col + s.w / 2) * colW;
  const cells = w.cols.slice(s.col, s.col + s.w);
  const base = Math.min(...cells.map((c, k) => Math.round(groundY(w, DIO.left + (s.col + k + 0.5) * colW))));
  return [Math.round(x), base - 14];
}

export { colX, mix };
