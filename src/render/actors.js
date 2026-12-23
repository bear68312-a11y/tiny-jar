// 動物在畫面上的位置與動作。模擬只知道「在哪一欄、在做什麼」，這裡把它變成連續、自然的移動：
// 蝴蝶在花朵間飛、停在花心採蜜；螞蟻沿著地面走；蜘蛛在網中央等待；捕捉時播放演出。
import { drawPerson } from "./people.js";
import { bridgeDeck, deliveryActive } from "./civ.js";
import { rand, clamp, ease, lerp, hex } from "../../vendor/pixelfx/src/core/index.js";
import { FLOOR_Y, CX, JAR, innerHalf, INNER_LEFT, INNER_RIGHT } from "./layout.js";
import {
  creatureLook, forgetCreature, drawButterfly, drawMosquito, drawAnt, drawSpider, drawWeb, drawCocoon,
  drawEgg, drawCaterpillar, drawChrysalis, drawAquatic, drawDeadBug, drawQueenAnt, drawWorm,
} from "./archetypes/creatures.js";
import { along, sharedPrefix, dirtFleck } from "./nest.js";
import {
  drawAphid, drawLadybug, drawLadybugLarva, drawLadybugPupa, drawBeetle, drawGrub, drawBeetlePupa,
  drawFrog, drawFrogEggs, drawTadpole, drawSnail, drawFirefly, drawFireflyLarva, drawPillbug, drawBee,
} from "./archetypes/critters2.js";

/** 會飛的成蟲：依外觀選擇畫法 */
function drawFlyerSprite(p, L, x, y, flap, dir, t, glow = 0) {
  switch (L.sprite) {
    case "ladybug": return drawLadybug(p, L, x, y, flap, dir, true);
    case "beetle": return drawBeetle(p, L, x, y, flap, dir, true);
    case "firefly": return drawFirefly(p, L, x, y, flap, dir, glow, t);
    case "bee": return drawBee(p, L, x, y, flap, dir);
    default:
      if (L.wing) return drawButterfly(p, L, x, y, flap, dir);
      return drawMosquito(p, L, x, y, flap, dir);
  }
}
/** 停著的成蟲（不拍翅） */
function drawPerchedSprite(p, L, x, y, flap, dir, t, glow) {
  if (L.sprite === "ladybug") return drawLadybug(p, L, x, y, 0, dir, false);
  if (L.sprite === "beetle") return drawBeetle(p, L, x, y, 0, dir, false);
  return drawFlyerSprite(p, L, x, y, flap, dir, t, glow);
}
const nightGlow = (world, t, L) => (world.env.light < 4 ? 0.55 + 0.45 * Math.max(0, Math.sin(t * 1.7 + L.phase * 3)) : 0);
import { blit, hasSprite, spriteInfo } from "./sprites.js";

const tunnelTint = [2.55,2.05,1.6], queenTint = [3.2,2.2,1.45];
const butterflyColors = ["", ".sky", ".honey"];
const glowColor = hex("#fff38c");
const poses = {
  eating:"eat", feeding:"eat", foraging:"eat", digging:"dig", tunneling:"dig",
  resting:"sleep", sealed:"sleep", sleep:"sleep", in_nest:"sleep", in_hive:"sleep", curled:"roll",
};

// 動作不存在時優先採用同一生命階段的姿勢，整個階段缺圖才交給舊畫筆。
function sprite(p,ent,stage,a,t,action,x=a.x,y=a.y) {
  const state = ent.state;
  if (action !== "dead" && !ent.dead) {
    if (state === "returning" && ent.sp === "ant") action="carry";
    else if (state === "curled" && ent.sp !== "pillbug") action="sleep";
    else if (ent.sp!=="bird" && poses[state] && !(action==="fly" && state==="feeding")) action=poses[state];
  }
  if (ent.sp==="human" && drawPerson(p,ent,action,x,y,t,a.dir<0)) {
    a.name="human."+stage+".v"+ent.seed%6+"."+action;
    a.hitY=action==="swim"?6:ent.stage===0?10:13;
    a.pose=action;
    return true;
  }
  if (a.pose!==action || a.artStage!==stage || a.seed!==ent.seed) {
    const key=ent.sp+"."+stage+".";
    const prefix=ent.sp==="human" ? key+"v"+ent.seed%6+"." : key;
    let name=prefix+action;
    if (!hasSprite(name)) name=prefix+(action==="fly" && hasSprite(prefix+"walk") ? "walk" : "idle");
    if (ent.sp==="butterfly" && stage==="adult") {
      const variant=name+butterflyColors[ent.seed%3];
      if (hasSprite(variant)) name=variant;
    }
    a.pose=action;
    a.artStage=stage;
    a.seed=ent.seed;
    a.name=name;
    a.info=spriteInfo(name);
  }
  const info=a.info;
  if (!info) return false;
  const opts = a.options ??= {};
  opts.t=t+ent.seed%103*.071;
  // 短促眨眼，回頭停半秒，其餘時間輕擺尾羽。
  if (ent.sp==="bird") {
    const phase=opts.t%5;
    opts.frame=action==="idle" && stage==="adult" ?
      (phase<.12 ? 3 : phase>3 && phase<3.5 ? 2 : Math.floor(phase*2)%2) : undefined;
  }
  opts.flip=a.dir<0;
  opts.tint=a.under ? (ent.flags.queen ? queenTint : tunnelTint) : undefined;
  a.hitY = a.y-y + info.ay - info.h/2;
  return blit(p,a.name,x,y,opts);
}

const AIR_TOP = JAR.shoulder1 + 20;
const SILK = hex("#eef2f4");
const PAL_TUNNEL = hex("#392839");
const SCENE_LEN = 3.6;

const h01 = rand; // 0..1 的固定雜湊

// 不為每隻停棲的昆蟲逐幀建立篩選陣列。
function spotInCol(spots, col, fraction) {
  let n=0;
  for (const g of spots) if (g.col===col) n++;
  let i=Math.floor(n*fraction);
  for (const g of spots) if (g.col===col && i--===0) return g;
}

export class Actors {
  constructor(renderer) {
    this.r = renderer;
    this.alive = new Set();
    this.webs = new Map();
    this.a = new Map(); // uid → 動畫狀態
    this.scenes = new Map(); // 獵物 uid → 捕捉演出
    this.lastSeq = null;
  }

  /** 讀新的事件紀錄：捕捉事件 → 開始演出 */
  watchLog(world, t) {
    const seq = world.logSeq || 0;
    if (this.lastSeq === null) { this.lastSeq = seq; return; } // 剛載入時不重播舊事件
    if (seq === this.lastSeq) return;
    for (let i = world.log.length - 1; i >= 0; i--) {
      const e = world.log[i];
      if (e.seq <= this.lastSeq) break;
      if (e.ev === "spider_capture" && e.tuid && this.scenes.size < 3) this.scenes.set(e.tuid, { spider: e.uid, t0: t });
      if (e.ev === "frog_catch" && e.tuid) {
        const prey = this.a.get(e.tuid);
        (this.tongues ??= new Map()).set(e.uid, { t0: t, x: prey?.x ?? 0, y: prey?.y ?? 0 });
      }
    }
    this.lastSeq = seq;
  }

  /** 給蜘蛛網用：某一欄的網中心、半徑與錨點 */
  web(ent, world, geo) {
    const cols = this.r.cols;
    const cx = Math.round(cols.center(ent.col) + (h01(ent.uid, 3) - 0.5) * cols.w * 0.6);
    const ground = this.r.groundAt(cx);
    let cy = Math.round(ground - 48 - h01(ent.uid, 4) * 24);
    const anchors = [];
    // 找附近最高的錨點（植物頂端、石頭）
    let best = null;
    for (const g of geo.anchors) {
      if (Math.abs(g.col - ent.col) > 1) continue;
      if (!best || g.top[1] < best.top[1]) best = g;
    }
    if (best) {
      anchors.push(best.top);
      cy = Math.round(Math.min(cy, ground - 20, Math.max(best.top[1] + 12, AIR_TOP + 20)));
    }
    // 靠瓶壁的欄位：拉一條絲到玻璃上
    const n = world.cols.length;
    if (ent.col === 0 || ent.col === n - 1 || !best) {
      const side = ent.col < n / 2 ? -1 : 1;
      anchors.push([cols.outdoor ? cx + side * 30 : CX + side * (cols.half(cy - 20) - 2), cy - 20]);
    }
    anchors.push([cx + 4, Math.round(ground - 2)]); // 往下拉到地面
    const r = 20 + Math.round(h01(ent.uid, 5) * 6);
    return { cx, cy, r, anchors };
  }

  /** pass：「aquatic」只畫水裡的生物（在積水之前畫）；「rest」畫其他所有動物 */
  draw(p, world, db, dt, t, geo, pass = "rest") {
    if (pass === "aquatic") {
      for (const ent of world.entities) {
        const sp = db.species[ent.sp];
        const st = sp.stages[ent.stage];
        if (ent.dead || (st.archetype ?? sp.archetype) !== "flyer" || !st.tagSet.has("aquatic")) continue;
        let a = this.a.get(ent.uid);
        if (!a) this.a.set(ent.uid, (a = { x: 0, y: 0, vx: 0, vy: 0, next: 0, dir: 1, walk: 0 }));
        this.r.falls.delete(ent.uid);
        this.aquatic(p, ent, st, a, a.look ??= creatureLook(ent, sp), t, this.r.terrain);
      }
      return;
    }
    this.watchLog(world, t);
    this.lastWorld = world;
    const alive = this.alive; alive.clear();
    const cols = this.r.cols;
    const groundAt = this.r.groundAt;
    const webs = this.webs; // 地面層刷新時，重新找蛛絲錨點。

    // 先算所有蜘蛛網（獵物和演出要用）
    for (const ent of world.entities) {
      if (ent.dead || db.species[ent.sp].archetype !== "weaver") continue;
      if (!webs.has(ent.uid) && (ent.flags.web || ent.state === "building" || ent.state === "waiting" || ent.state === "eating")) {
        const web=this.web(ent,world,geo);
        web.ent=ent;
        web.look=creatureLook(ent,db.species[ent.sp]);
        webs.set(ent.uid,web);
      }
    }
    // 網畫在最後面
    for (const w of webs.values()) {
      const ent = w.ent;
      const sp = db.species[ent.sp];
      const prog = ent.state === "building" ? clamp((ent.mem.t || 0) / (sp.behavior?.build_h ?? 2)) : 1;
      drawWeb(p, w.look, w.cx, w.cy, w.r, w.anchors, prog, t);
    }

    for (const ent of world.entities) {
      const sp = db.species[ent.sp];
      const st = sp.stages[ent.stage];
      const arch = st.archetype ?? sp.archetype;
      if (arch !== "flyer" && arch !== "crawler" && arch !== "weaver" && arch !== "burrower" && arch !== "hopper" && arch !== "human" && arch !== "bird") continue;
      alive.add(ent.uid);
      let a = this.a.get(ent.uid);
      if (!a) {
        const x0 = arch==="human" ? cols.center(ent.col) : cols.center(ent.col) + (h01(ent.uid, 1) - 0.5) * cols.w;
        a = { x: x0, y: groundAt(x0) - (st.tagSet.has("flying_insect") ? 60 : 2), vx: 0, vy: 0, tx: x0, ty: 0, next: 0, dir: 1, walk: 0 };
        // 剛被玩家放進來：從上方飛／掉進來
        const drop = this.r.falls.get(ent.uid);
        if (drop) { a.y = drop.y; this.r.falls.delete(ent.uid); }
        this.a.set(ent.uid, a);
      }

      const L = a.look ??= creatureLook(ent,sp);
      a.uid = ent.uid;
      a.stage = st.stage;
      if (ent.dead) { this.drawDead(p, ent, a, webs, t, L, world); continue; }

      if (arch === "flyer" && st.tagSet.has("flying_insect")) this.flyer(p, ent, sp, st, a, L, dt, t, geo, world);
      else if (arch === "flyer" && st.tagSet.has("aquatic")) continue; // 已在 aquatic 階段畫過
      else if (arch === "flyer") this.young(p, ent, st, a, L, t, geo);
      else if (arch === "crawler") this.crawler(p, ent, a, L, dt, t, geo, world);
      else if (arch === "burrower") this.worm(p, ent, a, L, dt, t, world, st);
      else if (arch === "hopper") this.frog(p, ent, a, L, dt, t, world);
      else if (arch === "bird") this.bird(p, ent, st, a, dt, t, geo);
      else if (arch === "human") {
        // 在屋裡睡覺的人看不到（房子的窗戶會亮著）
        if (ent.state === "in_home") continue;
        if (!deliveryActive(world) || world.harvest.courier.uid!==ent.uid) this.person(p,ent,a,dt,t,world);
      }
      else this.spider(p, ent, a, L, dt, t, webs.get(ent.uid), world);
    }
    for (const uid of this.a.keys()) if (!alive.has(uid)) { forgetCreature(this.a.get(uid)); this.a.delete(uid); this.scenes.delete(uid); }
    for (const [uid, s] of this.scenes) if (t - s.t0 > SCENE_LEN + 0.5) this.scenes.delete(uid);
  }

  // ---------- 會飛的成蟲 ----------
  flyer(p, ent, sp, st, a, L, dt, t, geo, world) {
    const cols = this.r.cols, mosq = !L.wing && !L.sprite;
    let perched = false, hasSpot = false;
    // 在蜂巢裡：停在蜂巢旁邊（巢口進進出出）
    if (ent.state === "in_hive" || ent.state === "returning" && geo.hives.some((g) => g.col === ent.col)) {
      const h = geo.hives.find((g) => g.col === ent.col);
      if (h) {
        a.tx = h.top[0] + Math.sin(t * 0.8 + L.phase) * 8; a.ty = h.top[1] + Math.cos(t * 0.6 + L.phase) * 8; hasSpot = true;
        perched = ent.state === "in_hive";
      }
    } else if (ent.state === "feeding" || ent.state === "resting") {
      const perch = sp.behavior?.perch;
      const feedSpots = perch === "leaves" ? geo.leafSpots : perch === "sap" ? geo.sap : perch === "plants" ? geo.perches : geo.flowers;
      const spots = ent.state === "feeding" ? feedSpots : geo.perches;
      const g = spotInCol(spots,ent.col,h01(ent.uid,7));
      if (g) {
        const pt = g.top ?? g.pt;
        a.tx = pt[0]; a.ty = pt[1] - 4;
        hasSpot = true;
        perched = Math.hypot(a.x - a.tx, a.y - a.ty) < 4;
      }
    }
    if (!hasSpot && ent.state === "resting") {
      a.tx=cols.center(ent.col);
      a.ty=this.r.groundAt(a.tx)-8;
      hasSpot=perched=true;
    }
    if (!hasSpot) {
      if (t >= a.next) {
        const k = Math.floor(t / 2.7 + h01(ent.uid, 8) * 9);
        const g = this.r.groundAt(cols.center(ent.col));
        a.tx = clamp(cols.center(ent.col) + (h01(ent.uid, k, 1) - 0.5) * cols.w * 2.2, (cols.left ?? INNER_LEFT) + 12, (cols.right ?? INNER_RIGHT) - 12);
        a.ty = Math.max(AIR_TOP, g - 24 - h01(ent.uid, k, 2) * 160);
        a.next = t + 1.6 + h01(ent.uid, k, 3) * 2;
      }
    }
    // 柔和的轉向：加速度朝目標、速度有阻尼；停下時直接貼齊
    const acc = mosq ? 14 : 7, damp = mosq ? 3.5 : 2.6;
    if (perched) { a.x = lerp(a.x, a.tx, 0.2); a.y = lerp(a.y, a.ty, 0.2); a.vx = a.vy = 0; }
    else {
      a.vx += ((a.tx - a.x) * acc - a.vx * damp * 2) * dt;
      a.vy += ((a.ty - a.y) * acc - a.vy * damp * 2) * dt;
      a.x += a.vx * dt; a.y += a.vy * dt;
    }
    // 不要飛出瓶子
    const hw = (cols.half ?? innerHalf)(Math.round(a.y));
    if (!cols.outdoor && hw > 0) a.x = clamp(a.x, CX - hw + 7, CX + hw - 7);
    a.y = Math.max(AIR_TOP - 20, a.y);
    if (Math.abs(a.vx) > 4) a.dir = a.vx > 0 ? 1 : -1;
    const bob = perched ? 0 : Math.sin(t * (mosq ? 13 : 5) + L.phase) * (mosq ? 1 : 2.2);
    const flap = perched ? 0.15 + 0.25 * (Math.sin(t * 1.6 + L.phase) + 1) / 2 : (Math.sin(t * (mosq ? 40 : 15) + L.phase) + 1) / 2;
    if (this.scenes.has(ent.uid)) return; // 已經在捕捉演出中（還沒死的瞬間）
    const glow = L.sprite === "firefly" ? nightGlow(world, t, L) : 0;
    if (glow) p.glow(a.x-4*a.dir,a.y+bob+4,22,glowColor,glow*.66);
    if (sprite(p,ent,st.stage,a,t,perched ? "idle" : "fly",a.x,a.y+bob)) return;
    if (perched) drawPerchedSprite(p, L, Math.round(a.x), Math.round(a.y + bob), flap, a.dir, t, glow);
    else drawFlyerSprite(p, L, Math.round(a.x), Math.round(a.y + bob), flap, a.dir, t, glow);
  }

  // ---------- 卵、毛毛蟲、蛹（在植物上）----------
  young(p, ent, st, a, L, t, geo) {
    const leaf = spotInCol(geo.leafSpots,ent.col,h01(ent.uid,9));
    let x = this.r.cols.center(ent.col), y = this.r.groundAt(x) - 1;
    if (leaf) [x,y] = leaf.pt;
    a.dir = h01(ent.uid,10)<.5 ? 1 : -1;
    a.x = x + (L.sprite === "aphid" ? (h01(ent.uid,17)-.5)*6 : 0);
    a.y = y + (st.tagSet.has("pupa") ? 6 : 1);
    if (sprite(p,ent,st.stage,a,t,"idle")) return;
    if (L.sprite === "aphid") drawAphid(p, L, Math.round(x + (h01(ent.uid, 17) - 0.5) * 3), Math.round(y - 1), t);
    else if (st.tagSet.has("egg")) drawEgg(p, Math.round(x), Math.round(y - 1));
    else if (L.sprite === "ladybug" && st.tagSet.has("larva")) drawLadybugLarva(p, L, Math.round(x), Math.round(y - 1), t, h01(ent.uid, 10) < 0.5 ? 1 : -1);
    else if (L.sprite === "ladybug") drawLadybugPupa(p, L, Math.round(x), Math.round(y - 1));
    else if (st.tagSet.has("larva")) drawCaterpillar(p, L, Math.round(x + Math.sin(t * 0.4 + L.phase) * 1.5), Math.round(y - 1), t, h01(ent.uid, 10) < 0.5 ? 1 : -1);
    else drawChrysalis(p, L, Math.round(x), Math.round(y + 2), t);
    a.x = x; a.y = y;
  }

  // ---------- 水裡的卵、孑孓、蛹 ----------
  aquatic(p, ent, st, a, L, t, T) {
    const cols = this.r.cols;
    const x = Math.round(cols.center(ent.col) + (h01(ent.uid, 11) - 0.5) * cols.w * 0.7);
    const depth = T ? T.pud[x] : 0;
    const surf = this.r.groundAt(x) - depth;
    const swim = st.tagSet.has("larva"), phase=t*.7+L.phase;
    a.x=x+(swim ? Math.sin(phase)*cols.w*.28 : 0);
    a.y=surf+Math.min(depth,swim ? 6+(.5+.5*Math.sin(phase))*Math.max(0,depth-6) : 3);
    a.dir=Math.cos(phase)>0 ? 1 : -1;
    if (sprite(p,ent,st.stage,a,t,swim ? "walk" : "idle")) return;
    if (L.sprite==="frog") {
      if (swim) drawTadpole(p,L,Math.round(a.x),Math.round(a.y),t,a.dir);
      else drawFrogEggs(p,L,x,Math.round(a.y));
    } else drawAquatic(p,L,st.stage,x,Math.round(a.y),t);
  }

  // ---------- 螞蟻 ----------
  crawler(p, ent, a, L, dt, t, geo, world) {
    const cols = this.r.cols;
    // 有巢的螞蟻：在地底（或正要進出巢）時走通道
    const G = ent.mem?.home != null ? this.r.nests.get(ent.mem.home) : null;
    if (G && (ent.flags.underground || a.under)) { this.underground(p, ent, a, L, dt, t, G); return; }
    if (G && ent.state === "returning" && Math.abs(a.x - G.entrance[0]) < cols.w * 1.5) a.tx = G.entrance[0];
    if (t >= a.next || Math.abs(a.tx - a.x) < 1.2 && ent.state !== "foraging") {
      let tx = cols.center(ent.col) + (h01(ent.uid, Math.floor(t / 3), 1) - 0.5) * cols.w * 1.4;
      if (ent.state === "foraging") {
        const food = spotInCol(geo.food,ent.col,h01(ent.uid,12));
        if (food) tx = food.x + (h01(ent.uid, 13) - 0.5) * 8;
      }
      a.tx = clamp(tx, (cols.left ?? INNER_LEFT) + 6, (cols.right ?? INNER_RIGHT) - 6);
      a.next = t + 1.5 + h01(ent.uid, Math.floor(t), 2) * 2.5;
    }
    const st = this.r.db.species[ent.sp].stages[ent.stage];
    const still = ent.state === "resting" || ent.state === "idle" || ent.state === "sealed" || ent.state === "curled";
    const base = L.sprite === "snail" ? 1.6 : L.sprite === "pillbug" ? 5 : L.sprite === "firefly" ? 4 : 9;
    const speed = still ? 0 : base*2;
    const d = a.tx - a.x;
    const moving = Math.abs(d) > 1 && speed > 0;
    if (moving) { a.x += Math.sign(d) * Math.min(Math.abs(d), speed * dt); a.dir = Math.sign(d); a.walk += dt * 3; }
    const gx = Math.round(a.x);
    const hw = (cols.half ?? innerHalf)(Math.round(this.r.groundAt(gx)) - 1);
    if (!cols.outdoor && hw > 0) a.x = clamp(a.x, CX - hw + 7, CX + hw - 7);
    a.y = this.r.groundAt(Math.round(a.x));
    if (this.scenes.has(ent.uid)) return;
    if (cols.outdoor) a.y += 10 + ent.seed%28;
    if (ent.sp==="firefly" && st.stage==="larva" && world.env.light<4) p.glow(a.x,a.y-3,13,glowColor,.28);
    if (sprite(p,ent,st.stage,a,t,moving ? "walk" : "idle")) return;
    const X = Math.round(a.x), Y = Math.round(a.y) - 1;
    if (L.sprite === "snail") drawSnail(p, L, X, Y + 1, a.dir, ent.state === "sealed", t);
    else if (L.sprite === "pillbug") drawPillbug(p, L, X, Y + 1, moving ? a.walk : 0, a.dir, ent.state === "curled");
    else if (L.sprite === "firefly") {
      if (st.tagSet.has("egg")) { p.px(X, Y + 1, hex("#f3e9a8")); p.px(X + 2, Y + 1, hex("#f3e9a8")); }
      else if (st.tagSet.has("pupa")) p.ellipse(X, Y, 1.2, 1.6, hex("#d8c080"));
      else drawFireflyLarva(p, L, X, Y + 1, moving ? a.walk : 0, a.dir, this.r.db && this.lastWorld?.env.light < 4 ? 0.6 : 0);
    } else drawAnt(p, L, X, Y, moving ? a.walk : 0, a.dir);
  }

  // ---------- 地底的螞蟻 ----------
  underground(p, ent, a, L, dt, t, G) {
    const [ex, ey] = G.entrance;
    const under = !!ent.flags.underground;
    const queen = !!ent.flags.queen;
    const speed = queen ? 8 : 16;
    // 要去哪個房間
    let idx = -1;
    if (under) {
      const open = G.openRooms;
      if (queen) idx = G.rooms.findIndex((r) => r.kind === "queen" && r.open);
      else if (ent.state === "digging" && G.frontier) idx = G.frontier.idx;
      if (idx < 0 && open.length) idx = open[Math.floor(h01(ent.uid, Math.floor(t / 9 + h01(ent.uid, 2) * 5)) * open.length)];
      if (idx < 0 && G.frontier) idx = G.frontier.idx;
    }
    // 還在地面：先走到入口
    if (!a.under) {
      if (!under) { a.under = false; return; }
      if (Math.abs(a.x - ex) > 2) {
        const d = ex - a.x;
        a.x += Math.sign(d) * Math.min(Math.abs(d), 18 * dt); a.dir = Math.sign(d); a.walk += dt * 3;
        a.y = this.r.groundAt(Math.round(a.x));
        if (!this.scenes.has(ent.uid) && !sprite(p,ent,a.stage,a,t,"walk")) drawAnt(p, L, Math.round(a.x), Math.round(a.y) - 1, a.walk, a.dir);
        return;
      }
      a.under = true; a.s = 0; a.path = [[ex, ey]];
    }
    let path = a.path;
    if (under) {
      const target = G.pathTo(idx);
      if (target !== a.path) { a.s = Math.min(a.s, Math.max(0, sharedPrefix(a.path, target) - 1)); a.path = path = target; }
      a.s = Math.min(path.length - 1, a.s + speed * dt);
    } else {
      // 要出門：沿原路走回入口
      a.s -= speed * dt;
      if (a.s <= 0) { a.under = false; a.x = ex; a.y = ey; a.tx = ex; if (!sprite(p,ent,a.stage,a,t,"walk")) drawAnt(p, L, ex, ey - 1, 0, a.dir); return; }
    }
    const pt = a.point ??= [0,0];
    let [x, y] = along(path, a.s, pt);
    const [nx] = along(path, a.s + (under ? 1 : -1), pt);
    if (Math.abs(nx - x) > 0.05) a.dir = nx > x ? 1 : -1;
    const arrived = under && a.s >= path.length - 1;
    const room = arrived && idx >= 0 ? G.rooms[idx] : null;
    if (room && room.scale >= 1 && ent.state !== "digging") {
      // 在房間裡慢慢走動（蟻后幾乎不動）
      const sway = Math.sin(t * (queen ? 0.3 : 0.7) + L.phase) * (room.rx - (queen ? 9 : 6));
      x = room.x + sway; y = room.y + room.ry - 3;
      a.dir = Math.cos(t * (queen ? 0.3 : 0.7) + L.phase) > 0 ? 1 : -1;
    }
    a.x = x; a.y = y + (arrived ? 1 : 4); a.walk += arrived && !room ? dt * 6 : dt * 3;
    if (arrived && ent.state === "digging") dirtFleck(p, x + a.dir * 6, y, t, ent.uid);
    if (sprite(p,ent,a.stage,a,t,arrived ? "idle" : "walk")) return;
    if (queen) drawQueenAnt(p, L, Math.round(x), Math.round(y), a.walk * 0.4, a.dir);
    else drawAnt(p, L, Math.round(x), Math.round(y), a.walk, a.dir);
  }

  // ---------- 蚯蚓 ----------
  worm(p, ent, a, L, dt, t, world, st) {
    const grub = L.sprite === "beetle";
    const resting = st && (st.tagSet.has("egg") || st.tagSet.has("pupa"));
    const cols = this.r.cols;
    const under = !!ent.flags.underground;
    const ground = (x) => this.r.groundAt(Math.round(x));
    if (!a.seg) {
      const g = ground(a.x);
      a.y = under ? g + 12 : g - 2;
      a.seg = Array.from({ length: 7 }, () => [a.x, a.y]);
      a.trail = [];
    }
    if (t >= a.next || Math.hypot(a.tx - a.x, a.ty - a.y) < 1.6) {
      const k = Math.floor(t / 4);
      a.tx = clamp(cols.center(ent.col) + (h01(ent.uid, k, 1) - 0.5) * cols.w * 1.6, (cols.left ?? INNER_LEFT) + 8, (cols.right ?? INNER_RIGHT) - 8);
      const g = ground(a.tx), depth = Math.max(0, FLOOR_Y - 4 - g);
      a.ty = under ? g + 6 + h01(ent.uid, k, 2) * Math.max(0, depth - 10) : g - 2;
      a.next = t + 3 + h01(ent.uid, k, 3) * 4;
    }
    const curled = ent.state === "curled" || ent.state === "eating";
    const speed = curled || resting ? 0 : grub ? 2.4 : under ? 4.4 : 6;
    const d = Math.hypot(a.tx - a.x, a.ty - a.y);
    if (d > 0.5 && speed > 0) {
      // 蠕動：一下快一下慢
      const pulse = 0.4 + 0.6 * Math.max(0, Math.sin(t * 4 + L.phase));
      const s = Math.min(d, speed * pulse * dt * 1.6);
      a.x += ((a.tx - a.x) / d) * s; a.y += ((a.ty - a.y) / d) * s;
    }
    // 不要鑽出土外或瓶外
    const g = ground(a.x);
    a.y = under ? clamp(a.y, g + 6, FLOOR_Y - 4) : g - 2;
    const hw = (cols.half ?? innerHalf)(Math.round(a.y));
    if (!cols.outdoor && hw > 0) a.x = clamp(a.x, CX - hw + 7, CX + hw - 7);
    a.dir=a.tx>=a.x ? 1 : -1;
    if (sprite(p,ent,st.stage,a,t,under && !resting ? "dig" : speed ? "walk" : "idle")) return;
    // 缺圖才用舊的分節畫法。
    const head = a.seg[0];
    if (Math.hypot(a.x - head[0], a.y - head[1]) >= 1) {
      a.seg.unshift([a.x, a.y]); a.seg.pop();
      if (under) { a.trail.push([Math.round(a.x), Math.round(a.y)]); if (a.trail.length > 60) a.trail.shift(); }
    }
    // 鑽過的地方留下淡淡的通道
    for (let i = 0; i < a.trail.length; i++) {
      const [x, y] = a.trail[i];
      if (y > this.r.groundAt(x) + 1) p.blendPx(x, y, PAL_TUNNEL, 0.18 + (i / a.trail.length) * 0.25);
    }
    if (grub) {
      const X = Math.round(a.x), Y = Math.round(a.y);
      if (st.tagSet.has("egg")) { p.px(X, Y, hex("#f6efe0")); p.px(X + 1, Y, hex("#d9cdb6")); }
      else if (st.tagSet.has("pupa")) drawBeetlePupa(p, L, X, Y);
      else drawGrub(p, L, X, Y, t, a.tx >= a.x ? 1 : -1);
      return;
    }
    let pts = a.seg;
    if (curled) pts = a.seg.map((_, i) => [a.x + Math.cos(i * 0.95 + t * 0.4) * 1.6, a.y + Math.sin(i * 0.95 + t * 0.4) * 1.2]);
    drawWorm(p, L, pts, t);
  }

  // ---------- 青蛙：一跳一跳地移動，捕到蟲時伸舌頭 ----------
  frog(p, ent, a, L, dt, t, world) {
    const cols = this.r.cols;
    if (a.hopT === undefined) { a.hopT = 0; a.rest = 0; a.dir = 1; }
    if (t >= a.next) {
      a.tx = clamp(cols.center(ent.col) + (h01(ent.uid, Math.floor(t / 4), 1) - 0.5) * cols.w * 1.3, (cols.left ?? INNER_LEFT) + 10, (cols.right ?? INNER_RIGHT) - 10);
      a.next = t + 2 + h01(ent.uid, Math.floor(t), 2) * 3;
    }
    let hop = 0;
    if (a.hopT > 0) {
      a.hopT -= dt;
      const k = 1 - Math.max(0, a.hopT) / 0.45;
      a.x = lerp(a.hx0, a.hx1, k);
      hop = Math.sin(Math.PI * k);
    } else if (ent.state !== "resting" && Math.abs(a.tx - a.x) > 4 && t > a.rest) {
      a.hx0 = a.x; a.hx1 = a.x + Math.sign(a.tx - a.x) * Math.min(18, Math.abs(a.tx - a.x));
      a.dir = Math.sign(a.tx - a.x); a.hopT = 0.45; a.rest = t + 0.45 + 0.6 + h01(ent.uid, Math.floor(t * 3)) * 1.2;
    }
    const hw = (cols.half ?? innerHalf)(Math.round(this.r.groundAt(a.x)) - 1);
    if (!cols.outdoor && hw > 0) a.x = clamp(a.x, CX - hw + 9, CX + hw - 9);
    a.y = this.r.groundAt(Math.round(a.x)) - hop * 14 + (cols.outdoor ? 95 : 0);
    // 舌頭：最近一次捕食的演出
    const tg = this.tongues?.get(ent.uid);
    if (tg && t - tg.t0 < 0.35) {
      const k = Math.sin(Math.PI * (t - tg.t0) / 0.35);
      const hx = a.x + a.dir * 5, hy = a.y - 7;
      p.line(hx, hy, lerp(hx, tg.x, k), lerp(hy, tg.y, k), hex("#e07a8a"));
    }
    if (sprite(p,ent,a.stage,a,t,tg && t-tg.t0<.35 ? "eat" : hop ? "walk" : "idle")) return;
    drawFrog(p, L, Math.round(a.x), Math.round(a.y), hop, a.dir);
  }

  // 綠繡眼只停在樹冠；花梗上的停棲點留給昆蟲。
  bird(p, ent, st, a, dt, t, geo) {
    const cols = this.r.cols, groundAt = this.r.groundAt;
    const cx = cols.center(ent.col), young = st.stage !== "adult";
    const perches = geo.perches.filter(s => s.branch && (young || Math.abs(s.col - ent.col) <= 1))
      .sort((u,v) => Math.abs(u.col-ent.col) - Math.abs(v.col-ent.col) || u.top[1]-v.top[1]);
    const perch = perches[ent.seed % Math.min(3, perches.length || 1)]?.branch;
    // 蛋和雛鳥固定在巢心。無樹時讓巢落在地表，避免在空中漂移。
    if (young) {
      a.x = perch ? perch[0]+2 : cx;
      a.y = perch ? perch[1]+1 : groundAt(cx);
      blit(p,"prop.nest",a.x,a.y);
      sprite(p,ent,st.stage,a,t,"idle",a.x,a.y-4);
      return;
    }
    const still = perch && (ent.state === "perched" || ent.state === "resting");
    let tx, ty;
    if (still) { tx = perch[0]; ty = perch[1]+1; }
    else if (ent.state === "hunting") {
      tx = cx + Math.sin(t*.7+ent.uid)*cols.w*.25;
      ty = groundAt(Math.round(tx));
    } else {
      tx = cx + Math.sin(t*.9+ent.uid)*cols.w*.6;
      ty = groundAt(Math.round(cx))-70 + Math.sin(t*1.7+ent.uid)*10;
    }
    const k = Math.min(1, dt * (still ? 4 : 2.2)), ox = a.x;
    a.x += (tx-a.x)*k; a.y += (ty-a.y)*k;
    if (Math.abs(a.x-ox) > .05) a.dir = a.x > ox ? 1 : -1;
    const moving = Math.hypot(tx-a.x,ty-a.y) > 3;
    const action = moving || ent.state === "flying" ? "fly" : ent.state === "hunting" ? "eat" : ent.state === "resting" ? "sleep" : "idle";
    sprite(p,ent,st.stage,a,t,action);
  }

  // ---------- 小小人 ----------
  person(p, ent, a, dt, t, world) {
    const cols = this.r.cols;
    a.human = true; // 點選時小小人優先
    const home=this.r.buildings.get(ent.mem?.home);
    if (ent.state==="sleep" && home && home.state!=="ruin" && home.sp!=="campfire") {
      const slot=ent.uid%3;
      a.x=home.cx+(slot-1)*11;
      a.y=home.base-(home.sp==="apartment" ? 18+22*(ent.uid%5) : 0);
      if (!sprite(p,ent,a.stage,a,t,"sleep")) p.rect(a.x-5,a.y-4,10,4,SILK);
      return;
    }
    const state=ent.state, fun=ent.mem.fun, center=cols.center(ent.col);
    const running=["shy","tag","chase_bug","fleeing_bees","cover_head"].includes(state);
    const tree=state==="climb" && world.entities.find(e=>e.uid===fun?.target);
    const hive=state==="poke_hive" && this.r.geo.hives.find(g=>g.col===ent.col);
    const pond=x=>cols.outdoor && world.weather.pools?.includes(Math.floor(x/cols.w)) ?
      this.r.poolY(x)-3 : Math.round(this.r.groundAt(x)-(this.r.terrain.pud[x]||0));
    const climbing=tree && fun.arrived!=null;
    const playing=state==="play_water" && fun?.ready;
    if (a.column!==ent.col || a.activity!==state || t>=a.next) {
      const k=Math.floor(t/3.5+h01(ent.uid,3)*7);
      a.tx=center+(h01(ent.uid,k,1)-.5)*cols.w*.55;
      a.next=t+2+h01(ent.uid,k,2)*3;
      a.column=ent.col; a.activity=state;
    }
    const climbTime=climbing?clamp((world.time+world.pendingMin-fun.arrived)/(fun.until-fun.arrived)):0;
    const up=Math.min(1,climbTime*4,(1-climbTime)*4), treeScale=tree?.stage===4?1:.65;
    if (climbing) a.tx=this.r.entityX(tree,.3)+Math.round(Math.max(0,up-.85)*60*treeScale);
    if (hive) a.tx=hive.top[0]-9;
    if (playing || state==="swim" || state==="sit" || state==="stars") a.tx=center;
    const d=a.tx-a.x, moving=Math.abs(d)>1 && state!=="sleep";
    if (moving) {
      a.dir=Math.sign(d);
      a.x+=a.dir*Math.min(Math.abs(d),(running?48:20)*dt);
    }
    const x=Math.round(a.x), deck=bridgeDeck(this.r.buildings,x);
    const land=Math.round(this.r.groundAt(x));
    a.y=deck??(land+(cols.outdoor?16+ent.seed%15:1));
    const work=["chop","build","farm","brick","gather","mining"].includes(state);
    // v0.9 農活：每種工作拿不同工具；提著水桶、推著推車走路時也拿著工具
    const TOOL={till:"hoe",dig:"shovel",chop:"axe",scoop:"bucket",pour:"bucket",harvest:"basket",gather:"basket",sow:"basket",plant_tree:"plant",compost:"cart"};
    const CARRY={carry_water:"carry_bucket",fetch_water:"carry_bucket",compost_go:"cart"};
    let pose=state==="carry"?"carry":moving?(running?"run":CARRY[state]??"walk"):TOOL[state]??(work?"work":"idle");
    if (!moving && CARRY[state]) pose=CARRY[state]==="cart"?"cart":"idle";
    const clock=world.time+world.pendingMin;
    if (["startled","look","stretch","cover_head","shake","dripping","sleep","sit"].includes(state)) pose=state;
    if (state==="arriving" || state==="shake") {
      a.dir=Math.floor(t*(state==="shake"?7:2))%2?1:-1;
      pose=state==="shake"?"shake":"look";
    }
    if (state==="stars") pose="stars";
    if (state==="tag" && fun?.hiding) pose="sit";
    if (state==="chase_bug" && fun?.pounce && !moving) pose="pounce";
    if (climbing && Math.abs(d)<12) {
      a.y=land-Math.round(up*54*treeScale);
      pose=up===1?"sit":"climb";
    }
    if (hive && fun?.touched) {
      a.dir=1; pose="poke_hive";
      a.y=Math.round(lerp(a.y,hive.top[1]+22,clamp((clock-fun.arrived)/3)));
    }
    if (state==="fleeing_bees") {
      pose="cover_head";
      for(let i=0;i<7;i++) blit(p,"mood.bee",x-a.dir*11+Math.sin(t*5+i*2)*12,a.y-22+Math.cos(t*7+i*3)*9,{flip:a.dir<0});
    }
    if (state==="swim") {
      const k=clamp((clock-(fun?.since??world.time))/1.8);
      a.y=pond(x)+2-Math.round(18*Math.sin(k*Math.PI));
      pose=k<.7?"pounce":"swim";
      const age=clock-(fun?.since??world.time);
      if (k>.65 && age<4) blit(p,"mood.splash",x,pond(x)+2,{t});
      // 蜂群在水面上打轉再散去，離岸時身體跟著水面浮起。
      if (age<8) for(let i=0;i<6;i++) blit(p,"mood.bee",x+Math.sin(t*5+i*2)*(11+age*3),
        pond(x)-18-age*2+Math.cos(t*7+i*3)*6,{alpha:1-age/8});
    }
    if (state==="dripping" && moving && fun?.pool!=null) {
      const k=clamp(Math.abs(x-cols.center(fun.pool))/cols.w);
      a.y=Math.round(lerp(pond(Math.round(cols.center(fun.pool))),a.y,k)-Math.sin(k*Math.PI)*9);
    }
    if (playing && !moving) {
      pose="play_water"; a.dir=Math.sign(fun.pool-ent.col);
      const u=Math.round(cols.center(fun.pool)),k=(t*1.5)%1;
      if (k<.72) {
        const f=k/.72;
        p.rect(Math.round(x+(u-x)*f),Math.round(lerp(a.y-11,pond(u),f)-11*Math.sin(f*Math.PI)),3,2,PAL_TUNNEL);
      } else blit(p,"mood.splash",u,pond(u)+2,{frame:Math.floor((k-.72)*14)});
    }
    if (pose==="cart") blit(p,"tool.cart",x+a.dir*10,a.y,{flip:a.dir<0,frame:moving?Math.floor(t*6)%2:0});
    if (!sprite(p,ent,a.stage,a,t,pose)) p.rect(x-3,a.y-14,7,14,SILK);
    if (deck===null && state!=="swim" && !cols.outdoor && land>pond(x) && moving)
      blit(p,"mood.splash",x,pond(x)+2,{t});
    if (ent.mem.emote) blit(p,"emote."+ent.mem.emote,a.x,a.y-(pose==="swim"?16:ent.stage===0?25:32)+Math.sin(t*4));
  }

  // ---------- 蜘蛛 ----------
  spider(p, ent, a, L, dt, t, web, world) {
    // 正在演出捕捉：位置由演出決定
    for (const [, s] of this.scenes) if (s.spider === ent.uid && s.pos) { if (!sprite(p,ent,a.stage,a,t,"walk",s.pos[0],s.pos[1]+6)) drawSpider(p, L, Math.round(s.pos[0]), Math.round(s.pos[1]), t * 2, true); a.x = s.pos[0]; a.y = s.pos[1]; return; }
    if (web) {
      let tx = web.cx, ty = web.cy;
      if (ent.state === "building") {
        // 結網時繞著網走
        const ang = t * 2.2 + L.phase, rr = web.r * 0.8;
        tx = web.cx + Math.cos(ang) * rr; ty = web.cy + Math.sin(ang) * rr;
      }
      a.dir = tx<a.x ? -1 : 1;
      a.x = lerp(a.x, tx, Math.min(1, dt * 4));
      a.y = lerp(a.y, ty, Math.min(1, dt * 4));
      if (sprite(p,ent,a.stage,a,t,ent.state==="building" ? "walk" : "idle",a.x,a.y+6)) return;
      drawSpider(p, L, Math.round(a.x), Math.round(a.y), ent.state === "building" ? t * 3 : 0, true);
      return;
    }
    // 在地上找地方
    const cols = this.r.cols;
    if (t >= a.next) { a.tx = cols.center(ent.col) + (h01(ent.uid, Math.floor(t / 3)) - 0.5) * cols.w; a.next = t + 2.5; }
    const d = a.tx - a.x;
    if (Math.abs(d) > 1) { a.x += Math.sign(d) * Math.min(Math.abs(d), 14 * dt); a.dir=Math.sign(d); a.walk += dt * 3; }
    a.y = lerp(a.y, this.r.groundAt(Math.round(a.x)) - 6, Math.min(1, dt * 5));
    if (sprite(p,ent,a.stage,a,t,Math.abs(d)>1 ? "walk" : "idle",a.x,a.y+3)) return;
    drawSpider(p, L, Math.round(a.x), Math.round(a.y), a.walk, false);
  }

  // ---------- 遺體與捕捉演出 ----------
  drawDead(p, ent, a, webs, t, L, world) {
    const s = this.scenes.get(ent.uid);
    if (!ent.flags.captured) { a.y=this.r.groundAt(a.x); if (!sprite(p,ent,a.stage,a,t,"dead")) drawDeadBug(p, Math.round(a.x), Math.round(this.r.groundAt(Math.round(a.x))), ent.mass); return; }
    // 第一次看到這個繭：決定它掛在哪張網上
    if (!a.pin) {
      let best = null, bd = Infinity;
      for (const w of webs.values()) { const d = Math.hypot(w.cx - a.x, w.cy - a.y); if (d < bd) { bd = d; best = w; } }
      // 繭掛在網的一側，不要被守在中央的蜘蛛擋住
      const side = h01(ent.uid, 14) < 0.5 ? -1 : 1;
      a.pin = best ? [best.cx + side * (10 + h01(ent.uid, 16) * 6), best.cy + 6 + h01(ent.uid, 15) * 6] : [a.x, a.y];
      a.start = [a.x, a.y];
      a.webCenter = best ? [best.cx, best.cy] : a.pin;
    }
    if (!s) { drawCocoon(p, Math.round(a.pin[0]), Math.round(a.pin[1]), 1, Math.min(1, ent.mass * 20 + 0.3)); return; }

    // 演出時間軸（現實秒）：撞網 → 蜘蛛衝過去 → 纏繞 → 掛好
    const e = t - s.t0;
    const sp = world.entities.find((x) => x.uid === s.spider);
    const flying = !!L.wing || !!L.wingTint || ["ladybug", "beetle", "firefly"].includes(L.sprite);
    const preyPos = flying
      ? [lerp(a.start[0], a.pin[0], ease.outCubic(clamp(e / 0.6))), lerp(a.start[1], a.pin[1], ease.outCubic(clamp(e / 0.6)))]
      : [a.start[0], a.start[1] - 1];
    const shake = e < 2.0 ? Math.sin(e * 40) * (e < 0.6 ? 0 : 1.6) : 0;
    // 蜘蛛從網中心過去
    const go = ease.inOutQuad(clamp((e - 0.6) / 0.8));
    const target = [preyPos[0] - 4, preyPos[1] - 4];
    s.pos = sp && !sp.dead ? [lerp(a.webCenter[0], target[0], go), lerp(a.webCenter[1], target[1], go)] : null;
    if (!flying && s.pos) p.line(a.webCenter[0], a.webCenter[1], s.pos[0], s.pos[1], SILK, 0.6); // 垂下的蛛絲
    const wrap = clamp((e - 1.5) / 1.4);
    // 纏好之後（爬行的獵物）被拉回網上
    const lift = flying ? 0 : ease.inOutQuad(clamp((e - 2.9) / 0.7));
    const px = lerp(preyPos[0], a.pin[0], lift), py = lerp(preyPos[1], a.pin[1], lift);
    if (wrap < 0.7 && !sprite(p,ent,a.stage,a,e,flying ? "fly" : "walk",px+shake,py)) {
      const pseudo = { ...L };
      if (L.wing) drawButterfly(p, pseudo, Math.round(px + shake), Math.round(py), (Math.sin(e * 30) + 1) / 2 * (1 - wrap), 1);
      else if (L.wingTint) drawMosquito(p, pseudo, Math.round(px + shake), Math.round(py), 0.5, 1);
      else if (flying) drawFlyerSprite(p, pseudo, Math.round(px + shake), Math.round(py), 0.5, 1, e, 0);
      else drawAnt(p, pseudo, Math.round(px + shake), Math.round(py), e * 4, 1);
    }
    drawCocoon(p, Math.round(px), Math.round(py), wrap);
    if (e > 1.5 && e < 2.9) p.glow(px, py, 12, SILK, 0.25 * Math.sin(Math.PI * (e - 1.5) / 1.4));
    if (lift >= 1 || flying && e > 2.9) a.pin = [px, py];
    if (e > SCENE_LEN) { this.scenes.delete(ent.uid); s.pos = null; }
  }

  forget(ent) {
    forgetCreature(ent);
  }
}
