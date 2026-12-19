// 放入素材時的小動畫：泥土顆粒、水滴落下，陽光的閃光。純畫面效果，不影響模擬。
import { Rng, hex, mix } from "../../vendor/pixelfx/src/core/index.js";
import { PAL } from "./palette.js";

const GRAVITY = 520;

export class DropFx {
  constructor() {
    this.list = [];
    this.flashes = [];
    this.R = new Rng(7);
  }

  /** kind: soil | water | seed | sun；x、y 是放下的位置；landY(x) 回傳該 x 的地表 */
  spawn(kind, x, y, landY) {
    const R = this.R;
    if (kind === "soil" || kind === "humus") {
      for (let i = 0; i < 46; i++) {
        const gx = x + R.range(-32, 32) * R.range(0.4, 1);
        this.list.push({ x: gx, y: y + R.range(-12, 8), vx: R.range(-16, 16), vy: R.range(0, 60), c: (kind === "humus" ? PAL.humus : PAL.soil)[R.int(2, 6)], size: R.chance(0.25) ? 2 : 1, landY, delay: R.range(0, 0.25), kind });
      }
    } else if (kind === "water") {
      for (let i = 0; i < 22; i++) {
        this.list.push({ x: x + R.range(-12, 12), y: y + R.range(-20, 4), vx: R.range(-8, 8), vy: R.range(40, 120), c: PAL.water[R.int(1, 3)], size: 1, landY, delay: R.range(0, 0.35), kind, tail: true });
      }
    } else if (kind === "sun") {
      this.flashes.push({ x, y, t: 0, life: 1.2 });
    }
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const d = this.list[i];
      if (d.delay > 0) { d.delay -= dt; continue; }
      d.vy += GRAVITY * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      const ground = d.landY(d.x);
      if (d.y >= ground - 2) {
        if (d.kind === "water") {
          // 小水花
          for (const s of [-1, 1]) this.list.push({ x: d.x, y: ground - 4, vx: s * this.R.range(20, 50), vy: -this.R.range(50, 90), c: PAL.water[3], size: 1, landY: d.landY, delay: 0, kind: "splash" });
        }
        this.list.splice(i, 1);
      }
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) if ((this.flashes[i].t += dt) > this.flashes[i].life) this.flashes.splice(i, 1);
  }

  draw(p) {
    for (const d of this.list) {
      if (d.delay > 0) continue;
      if (d.tail) p.rect(Math.round(d.x), Math.round(d.y) - 3, 2, 3, mix(d.c, PAL.water[0], 0.3));
      p.rect(Math.round(d.x), Math.round(d.y), d.size * 2, d.size * 2, d.c);
    }
    for (const f of this.flashes) {
      const k = 1 - f.t / f.life;
      p.glow(f.x, f.y, 80 + 60 * (1 - k), PAL.sun[1], 0.5 * k);
      p.glow(f.x, f.y, 24, PAL.sun[2], 0.6 * k);
    }
  }

  get busy() {
    return this.list.length > 0;
  }
}

export const SEED_FALL_COLOR = hex("#8a6544");
