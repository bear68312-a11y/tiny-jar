// 瓶內與野外共用生物、地面與點選座標。靜態地景只在狀態改變時重畫。
import { createFrame, clearFrame, painterFor } from "../../vendor/pixelfx/src/core/index.js";
import { siteProblem } from "../sim/workshop.js";
import { gameHour } from "../sim/index.js";
import { W, H, JAR, TABLE_Y, makeCols, innerHalf, CX, FLOOR_Y, INNER_LEFT, INNER_RIGHT } from "./layout.js";
import { skyAt, PAL } from "./palette.js";
import { drawBackground } from "./background.js";
import { drawModel, drawShelf } from "./models.js";
import { drawJarBack, drawJarFront } from "./jar.js";
import { buildTerrain, drawSoil, drawWater } from "./terrain.js";
import { drawPlant } from "./archetypes/plant.js";
import { drawGround } from "./archetypes/ground.js";
import { Actors } from "./actors.js";
import { drawTree } from "./archetypes/flora.js";
import { DropFx } from "./drops.js";
import { nestGeometry, drawNest } from "./nest.js";
import { drawCourier, drawBuildings, lightBuildings, drawCar, drawSmog } from "./civ.js";
import { blit } from "./sprites.js";

// 地面層的原型與繪製順序（數字小的先畫）
const GROUND = {
  tree: { draw: drawTree, order: -1 },
  litter: { draw: drawGround, order: 0 },
  grass: { draw: drawGround, order: 2.5 },
  moss: { draw: drawGround, order: 1 },
  stone: { draw: drawGround, order: 2 },
  plant: { draw: drawPlant, order: 3 },
  fungus: { draw: drawGround, order: 4 },
};
const FALL_G = 440;

export class Renderer {
  constructor(canvas, db) {
    this.db = db;
    this.ctx = canvas ? canvas.getContext("2d") : null; // 沒有 canvas：在 Node 裡輸出圖片用
    this.frame = createFrame(W, H);
    this.bg = createFrame(W, H);
    this.layer = createFrame(W, H); // 地面層
    this.layerAt = -1;
    this.bgKey = null;
    this.img = typeof ImageData !== "undefined" ? new ImageData(W, H) : { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
    this.cols = makeCols(db.config.cols);
    this.dispSoil = null;
    this.dispWater = null;
    this.dispHumus = null;
    this.nests = new Map(); // 巢 uid → 畫面上的通道與房間（螞蟻在地底走路用）
    this.nestHits = [];
    this.buildHits = [];
    this.modelHits = [];
    this.buildings = new Map(); // 建築 uid → 畫面上的位置
    this.groundList = [];
    this.falls = new Map(); // uid → { y, vy }：剛放入、還在掉落的個體
    this.fx = new DropFx();
    this.actors = new Actors(this);
    this.hoverX = null;
    this.terrain = null;
    this.geo = { flowers: [], perches: [], leafSpots: [], anchors: [], food: [], sap: [], hangs: [], hives: [] };
    this.ambient = [1, 1, 1];
    this.groundHits = []; // 地面層個體的點選範圍（隨地面層更新）
    this.plan = null;
    this.selected = null; // 玩家點選中的個體 uid
  }

  /** 點選：回傳 (x, y) 附近最接近的個體 uid；動物優先 */
  hitTest(x, y) {
    let best = null, bestScore = Infinity;
    const animals = [];
    for (const [uid, a] of this.actors.a) { const [px, py] = a.pin ?? [a.x, a.y - (a.hitY ?? 4)]; animals.push({ uid, x: px, y: py, r: 12, pri: a.human ? 0.4 : 0.6 }); }
    for (const h of [...animals, ...this.groundHits, ...this.nestHits, ...this.buildHits]) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d > h.r + 8) continue;
      const score = (d / (h.r + 8)) * (h.pri ?? 1);
      if (score < bestScore) { bestScore = score; best = h.uid; }
    }
    return best;
  }

  /** 某個個體目前在畫面上的位置（給選取標記用） */
  positionOf(uid) {
    const a = this.actors.a.get(uid);
    if (a) return a.pin ?? [a.x, a.y - (a.hitY ?? 4)];
    const h = this.groundHits.find((g) => g.uid === uid) ?? this.nestHits.find((g) => g.uid === uid) ?? this.buildHits.find((g) => g.uid === uid);
    return h ? [h.x, h.y] : null;
  }

  /** 某個 x 目前的地表高度 */
  groundAt = (x) => (this.terrain ? this.terrain.surf[Math.max(0, Math.min(W - 1, Math.floor(x)))] : FLOOR_Y);

  /** 剛被放入：從放下的高度掉下來（地面物件）或飛進來（動物） */
  noteDrop(uid, y) {
    this.falls.set(uid, { y, vy: 0 });
    this.layerAt = -1;
  }

  /** 個體在畫面上的 x：欄位中心 + 依 seed 的固定偏移 */
  entityX(ent, spread = 0.8) {
    const off = ((ent.seed % 1000) / 1000 - 0.5) * this.cols.w * spread;
    return Math.round(this.cols.center(ent.col) + off);
  }

  draw(world, dt, t) {
    if (this.world && this.world !== world) {
      this.actors = new Actors(this);
      this.fx = new DropFx();
      this.falls.clear();
      this.bgKey = this.dispSoil = this.terrain = null;
      this.layerAt = -1;
      this.selected = null;
    }
    this.world = world;
    if (world.kind==="model") {
      const sky=skyAt(gameHour(world));
      if (this.bgKey!==sky.night) {
        this.bgKey=sky.night;
        drawBackground(painterFor(clearFrame(this.bg)),sky,true,false);
        this.ambient=sky.night?[.85,.81,.9]:[1,1,1];
        this.edgeColors=["#67495b","#75454a"];
      }
      this.frame.color.set(this.bg.color);
      this.frame.light.set(this.bg.light);
      const p=painterFor(this.frame);
      drawShelf(p,this.exhibits,true);
      drawModel(p,world,this.db,t,this.modelHits,this.dioGhost);
      this.present();
      return;
    }
    if (this.cols.n !== world.cols.length) this.cols = makeCols(world.cols.length);
    const db = this.db;
    const hour = gameHour(world);
    const sunOn = world.env.sunBoost > 0 || world.env.sunLight > 8;
    // 開關立即生效，舊存檔若沒有開關則讀環境中的人工光。
    const lamp = world.lamp ?? (world.env.lamp > 0);
    const key = Math.floor(world.time/10)*4 + 2*Number(lamp) + Number(sunOn);
    if (this.bgKey !== key) {
      const sky = skyAt(hour);
      this.ambient = sky.amb.map((v,i) => {
        const natural = v * (world.kind === "jar" ? [.88,.91,.97][i] : 1);
        return Math.min(1.04, Math.max(natural, lamp ? [.95,.90,.88][i] : 0) + (sunOn ? (world.kind === "jar" ? [.3,.22,.08][i] : .12) : 0));
      });
      const bp = painterFor(clearFrame(this.bg));
      drawBackground(bp, sky, lamp, sunOn);
      // 瓶內背景只跟自然光走：檯燈照亮房間和瓶裡的生物，但瓶子裡的「天色」晚上還是暗的
      const lampK = lamp ? .9 : 1;
      const jarTint = sky.amb.map((v, i) => Math.min(1, Math.max([.32, .36, .5][i], v * [1, 1, 1.08][i]) / Math.max(.5, this.ambient[i] * lampK)));
      drawJarBack(bp, jarTint, this.cols.n);
      this.bgKey = key;
      const css = c => `rgb(${(c&255)*this.ambient[0]|0},${((c>>>8)&255)*this.ambient[1]|0},${((c>>>16)&255)*this.ambient[2]|0})`;
      this.edgeColors = [css(this.bg.color[0]), css(this.bg.color[W*TABLE_Y])];
    }
    const f = this.frame;
    f.color.set(this.bg.color);
    f.light.set(this.bg.light);
    const p = painterFor(f);

    // 土量、水量平滑變化（剛倒下去的土慢慢堆起來）
    // 土慢慢堆起來；水比較快（約半秒流到位），玩家剛加水或撈水時更快
    const n = world.cols.length, k = 1 - Math.exp(-dt * 2.5), kw = 1 - Math.exp(-dt * (this.waterKick ? 7 : 4));
    if (this.waterKick) this.waterKick = Math.max(0, this.waterKick - dt);
    if (!this.dispSoil || this.dispSoil.length !== n) {
      this.dispSoil = world.cols.map((c) => c.soil);
      this.dispWater = world.cols.map((c) => c.water);
      this.dispHumus = world.cols.map((c) => c.humus || 0);
      this.dispPool = world.cols.map((c) => c.pool || 0);
    }
    let changed = !this.terrain;
    for (let i=0; i<n; i++) {
      const c = world.cols[i];
      changed = approach(this.dispSoil,i,c.soil,k) || changed;
      changed = approach(this.dispWater,i,c.water,kw) || changed;
      changed = approach(this.dispHumus,i,c.humus || 0,k) || changed;
      changed = approach(this.dispPool,i,c.pool || 0,kw) || changed;
    }
    // 土層與蟻道共用快取。土量、房間進度或糧食改變才重建路徑。
    if (changed || this.soilTime !== world.time || this.soilCount !== world.entities.length) {
      this.terrain = buildTerrain(this.cols,this.dispSoil,this.dispWater,this.dispHumus,this.terrain,world.kind === "jar" ? this.dispPool : null);
      // 最高的土坡上方仍需留出路燈的高度。
      this.soil ??= createFrame(W, H-380, 0, 380);
      const soil = painterFor(clearFrame(this.soil));
      drawSoil(soil, this.terrain, world.entities, this.cols, world);
      this.nests.clear();
      this.nestHits.length = 0;
      for (const ent of world.entities) {
        if (ent.removed || db.species[ent.sp].archetype !== "nest" || !ent.mem?.rooms) continue;
        const G = nestGeometry(ent,this.cols,this.groundAt);
        this.nests.set(ent.uid,G);
        drawNest(soil,G,ent,t);
        const q = G.rooms.find(r => r.kind === "queen" && r.open) ?? G.rooms[0];
        const [x,y] = q?.scale > 0 ? [q.x,q.y] : G.entrance;
        this.nestHits.push({uid:ent.uid,x,y,r:14,pri:1.5});
        this.nestHits.push({uid:ent.uid,x:G.entrance[0],y:G.entrance[1],r:12,pri:1.5});
      }
      this.soilTime = world.time;
      this.soilCount = world.entities.length;
      this.layerAt = -1;
    }
    overlay(f,this.soil);
    this.drawLife(p, f, world, dt, t);
    if (world.civ && !world.civ.lost && world.civ.era >= 4) drawCar(p, world, this.groundAt, t);
    drawSmog(p, world.env.pollution || 0, this.groundAt);

    this.fx.update(dt);
    this.fx.draw(p);

    // 點選中的個體：一圈輕輕呼吸的光點
    if (this.selected !== null) {
      const pos = this.positionOf(this.selected);
      if (pos) {
        const r = 14 + Math.sin(t * 3) * 1.6;
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2 + t * 0.6;
          p.rect(Math.round(pos[0] + Math.cos(a) * r), Math.round(pos[1] + Math.sin(a) * r), 2, 2, PAL.white);
        }
        p.glow(pos[0], pos[1], 24, PAL.sun[2], 0.12);
      } else this.selected = null;
    }

    // 放置藍圖時，每個標記代表建築左端可選的欄位。
    if (this.plan) {
      for(let i=0;i<this.cols.n;i++){
        const x=Math.round(this.cols.center(i)), y=Math.min(594,Math.round(this.groundAt(x))-9);
        const ok=!siteProblem(world,db,this.plan,i);
        p.rect(x-5,y-2,11,5,ok?PAL.white:PAL.soil[2],.92);
        if (ok) p.rect(x-1,y-5,3,11,PAL.white);
        for(let j=235;j<y-7;j+=9) p.rect(x,j,1,3,PAL.white,ok ? .6 : .15);
      }
    }

    // 拖曳素材時，標示會落下的位置
    if (this.hoverX !== null) {
      const hx = Math.round(this.hoverX), gy = Math.round(this.groundAt(hx));
      for (let y = 140; y < gy - 6; y += 8) if (this.cols.inside(hx,y)) p.rect(hx, y, 2, 3, PAL.white, .65);
      p.glow(hx, gy - 2, 20, PAL.sun[2], 0.4);
    }

    // 樹冠或落物靠近玻璃弧面時，還原瓶外的房間。
    for (let y=0; y<H; y++) {
      const h = Math.max(0,Math.floor(this.cols.half(y)));
      const row = y*W;
      for (let i=row; i<row+CX-h; i++) { f.color[i]=this.bg.color[i]; f.light[i]=this.bg.light[i]; }
      for (let i=row+CX+h; i<row+W; i++) { f.color[i]=this.bg.color[i]; f.light[i]=this.bg.light[i]; }
    }
    drawShelf(p,this.exhibits);
    drawJarFront(p,this.cols.n);
    drawCourier(p,world,this.cols,this.groundAt,t);
    this.present();
  }

  // 兩個場景共用建築、植被、蜂巢與動物的繪製順序。
  drawLife(p, frame, world, dt, t) {
    const db = this.db;
    if (this.layerAt !== world.time || this.layerCount !== world.entities.length || this.falls.size ||
        this.layer.ox !== frame.ox) {
      this.layer.ox = frame.ox;
      this.drawGroundLayer(world, dt, t);
      this.layerAt = world.time;
      this.layerCount = world.entities.length;
    }
    overlay(frame,this.layer);
    lightBuildings(p,this.buildings,world.env.light < (world.kind === "jar" ? 3 : 6),t,world.time);

    // 水裡的生物畫在水面下，再蓋上積水
    this.actors.draw(p, world, db, dt, t, this.geo, "aquatic");
    if (!this.cols.outdoor) drawWater(p, this.terrain, t);
    else for (const g of this.groundHits) {
      if (g.pool) blit(p,"prop.puddle",g.x,g.y+6,{alpha:.28});
    }
    this.actors.draw(p, world, db, dt, t, this.geo, "rest");
    // 窗外出太陽時，光束跟日照強度一起變亮變暗
    if (world.kind === "jar" && world.env.sunLight > 2) drawSunbeams(p, this.terrain, t, Math.min(1, world.env.sunLight / db.config.jar.sun.light));
  }

  /** 植物、苔蘚、石頭、蘑菇、落葉、遺體；同時收集「位置資訊」給動物使用 */
  drawGroundLayer(world, dt, t) {
    const db = this.db;
    clearFrame(this.layer);
    const p = painterFor(this.layer);
    const geo = this.geo;
    this.actors.webs.clear();
    for (const group of Object.values(geo)) group.length = 0;
    this.groundHits.length = this.buildHits.length = 0;
    const hits = this.groundHits;
    for (const uid of this.falls.keys()) {
      if (!world.entities.some(e=>e.uid===uid && !e.removed)) this.falls.delete(uid);
    }
    const list = this.groundList;
    list.length = 0;
    // 樹冠在屋頂後面，低矮植被在建築前方。
    list.push([-.25, null]);
    for (const ent of world.entities) {
      const sp = db.species[ent.sp];
      const g = GROUND[sp.archetype];
      if (ent.removed) continue;
      if (sp.archetype === "puddle" && !ent.dead) {
        const x = Math.round(this.cols.center(ent.col)), y = this.groundAt(x);
        hits.push({uid:ent.uid,x,y:y-4,r:12,pri:1.3,pool:true});
        // 瓶子（jar）的水池由地形填水畫出來，不另外貼水窪圖
        if (world.kind !== "jar") blit(p,"prop.puddle",x,y+2);
      }
      if (!g) {
        if (sp.archetype === "puddle" || sp.archetype === "hive" || sp.archetype === "nest") this.falls.delete(ent.uid);
        continue;
      }
      list.push([g.order + (ent.dead ? -0.5 : 0), ent, sp, g]);
    }
    list.sort((a, b) => a[0] - b[0] || a[1].uid - b[1].uid);
    for (const [, ent, sp, g] of list) {
      if (!ent) {
        drawBuildings(p,world,db,this.cols,this.groundAt,t,this.buildings,this.terrain);
        for (const [uid,B] of this.buildings) {
          for (let dy=0;dy<B.height;dy+=30) this.buildHits.push({
            uid,x:B.cx,y:B.base-Math.min(B.height-2,dy+15),r:Math.max(12,Math.min(24,(B.x1-B.x0)/2)),pri:1.6
          });
        }
        continue;
      }
      const stage = sp.stages[ent.stage];
      const x = this.entityX(ent, sp.archetype === "moss" ? 0.2 : sp.archetype === "tree" ? 0.3 : 0.8);
      let y = Math.round(this.groundAt(x)) + (this.cols.outdoor && ent.sp !== "tree" ? 4 + ent.seed % 9 : 0);
      const fall = this.falls.get(ent.uid);
      if (fall) {
        fall.vy += FALL_G * dt;
        fall.y += fall.vy * dt;
        if (fall.y >= y) this.falls.delete(ent.uid);
        else y = Math.round(fall.y);
      }
      const out = g.draw(p, ent, sp, {
        x, y, stage: stage.stage, hp: ent.hp, state: ent.state, t, dead: ent.dead, mass: ent.mass,
        colW: this.cols.w, groundAt: this.groundAt,
      });
      // 點選範圍
      if (out?.height > 6) hits.push({ uid: ent.uid, x: (x + out.top[0]) / 2, y: y - Math.min(out.height / 2, 28), r: Math.min(28, Math.max(10, out.height / 2)), pri: 1 });
      else hits.push({ uid: ent.uid, x, y: y - 6, r: 10, pri: ent.dead ? 1.4 : 1.1 });
      if (out.height > 44) {
        hits.push({uid:ent.uid,x:out.top[0],y:out.top[1],r:18});
        for (const [px,py] of out.perches ?? []) hits.push({uid:ent.uid,x:px,y:py,r:23,pri:1.3});
      }
      // 位置資訊
      const tags = stage.tagSet;
      if (ent.dead) {
        if (!tags.has("material")) geo.food.push({ col: ent.col, x });
        continue;
      }
      if (tags.has("seed")) geo.food.push({ col: ent.col, x });
      if (tags.has("nectar")) { geo.flowers.push({ col: ent.col, top: out.top }); geo.food.push({ col: ent.col, x }); }
      if (sp.archetype === "plant" && out.height > 16) geo.perches.push({ col: ent.col, top: out.leaves[out.leaves.length - 1] ?? out.top });
      if (out.perches) for (const pt of out.perches.slice(0, 6)) {
        // 昆蟲落在葉片中央，鳥足與巢底則對齊葉簇上緣。
        const branch = sp.archetype==="tree" ? [pt[0],pt[1]-Math.round(out.height*.05)] : null;
        geo.perches.push({col:ent.col,top:pt,branch});
      }
      if (tags.has("sap") && out.sap) geo.sap.push({ col: ent.col, top: out.sap });
      if (out.hang && stage.stage === "mature") geo.hangs.push({ col: ent.col, top: out.hang });
      if (tags.has("food_leaf")) for (const pt of out.leaves) geo.leafSpots.push({ col: ent.col, pt });
      if (tags.has("web_anchor")) geo.anchors.push({ col: ent.col, top: out.top });
    }
    for (const ent of world.entities) {
      if (ent.removed || db.species[ent.sp].archetype !== "hive") continue;
      const h=geo.hangs.find(g=>g.col===ent.col);
      if (!h) continue;
      const [x,y]=h.top;
      blit(p,"prop.beehive",x,y+13);
      geo.hives.push({col:ent.col,top:[x,y+7]});
      this.buildHits.push({uid:ent.uid,x,y:y+7,r:12,pri:1.4});
    }
  }

  /** 顏色 × 環境光 + 光的圖層 → 畫布 */
  present() {
    const C = this.frame.color, L = this.frame.light, out = this.img.data;
    const [ar, ag, ab] = this.ambient;
    for (let i = 0, j = 0; i < C.length; i++, j += 4) {
      const c = C[i], l = L[i];
      out[j] = (c & 255) * ar + (l & 255);
      out[j + 1] = ((c >>> 8) & 255) * ag + ((l >>> 8) & 255);
      out[j + 2] = ((c >>> 16) & 255) * ab + ((l >>> 16) & 255);
      out[j + 3] = 255;
    }
    this.ctx?.putImageData(this.img, 0, 0);
  }
}

// 逐步靠近目標並在小於可見差異時收斂，避免無限重建地形。
// 曬太陽：從左上窗戶斜射進瓶子的暖色光束，水池上方冒出淡淡的熱氣
function drawSunbeams(p, T, t, fade) {
  for (let y = JAR.neckTop; y < FLOOR_Y; y++) {
    const h = innerHalf(y);
    if (h < 0) continue;
    for (let x = Math.ceil(CX - h); x < CX + h; x++) {
      const u = x + y * .62 - t * 6;
      const band = Math.sin(u / 23) * .6 + Math.sin(u / 9.5) * .4;
      if (band > .35) p.add(x, y, PAL.sun[2], (band - .35) * .2 * fade);
    }
  }
  if (!T) return;
  for (let x = INNER_LEFT; x < INNER_RIGHT; x += 7) {
    if (T.pud[x] < 2) continue;
    const top = T.surf[x] - T.pud[x];
    for (let k = 0; k < 3; k++) {
      const ph = (t * .5 + x * .37 + k / 3) % 1;
      const y = Math.round(top - 2 - ph * 26), dx = Math.round(Math.sin(ph * 6 + x) * 2);
      p.blendPx(x + dx, y, PAL.white, (1 - ph) * .45 * fade);
    }
  }
}

function approach(a,i,v,k) {
  if (a[i] === v) return false;
  a[i] = Math.abs(v-a[i]) < .005 ? v : a[i]+(v-a[i])*k;
  return true;
}

// 地面、植物圖集皆為實色，動態光另畫在主畫布。
function overlay(dst,src) {
  const c=dst.color, s=src.color, offset=(src.oy-dst.oy)*dst.w;
  for (let i=0; i<s.length; i++) if (s[i]) c[offset+i]=s[i];
}
