import { hex, clamp, lerp } from "../../vendor/pixelfx/src/core/index.js";
import { CX, FLOOR_Y, INNER_LEFT, INNER_RIGHT, innerHalf, JAR } from "./layout.js";
import { drawPerson } from "./people.js";
import { blit, spriteInfo } from "./sprites.js";
import { PAL } from "./palette.js";

const stone = hex("#655678"), ledge = hex("#9e7165"), wire = hex("#31304b");
const warm = PAL.sun[1];

// 以建築左端和佔用欄數算出中心，地基補足坡面。
export function buildingBox(b, cols, groundAt) {
  const kind = b.mem.upgrade ?? b.sp;
  const name = kind + "." + b.state;
  const info = spriteInfo(name) ?? {w:24,h:32};
  const span=b.mem.w || (b.sp==="bp_bridge"?2:1);
  const cx = Math.round((cols.left ?? INNER_LEFT) + (b.col + span/2) * cols.w);
  const x0 = cx - (info.w >> 1), x1 = x0 + info.w - 1;
  let base = FLOOR_Y;
  for (let x=x0; x<=x1; x++) base = Math.min(base, Math.round(groundAt(x)));
  const height = Math.round(info.h * (b.state === "ruin" ? .42 : b.state === "construct" ? .77 : 1));
  return { x0,x1,cx,base:base+2,height,name,sp:b.sp,state:b.state };
}

// 對應藍圖的拱形木板頂緣。魚缸沿用建圖時的最近鄰採樣。
export function bridgeDeck(boxes,x) {
  for (const b of boxes.values()) {
    if (b.sp!=="bp_bridge" || b.state!=="done" || x<b.x0-1 || x>b.x1+1) continue;
    const width=b.x1-b.x0+1;
    const u=Math.max(0,Math.min(49,Math.floor((x-b.x0+.5)*50/width)));
    const row=10+Math.round(((u-25)/25)**2*9);
    return b.base-b.height+Math.ceil(row*b.height/24-.5);
  }
  return null;
}

export function drawBuildings(p, world, db, cols, groundAt, t, boxes, terrain) {
  boxes.clear();
  let pole = false;
  for (const b of world.entities) {
    if (b.removed || db.species[b.sp].archetype !== "building") continue;
    const B = buildingBox(b,cols,groundAt);
    const bp = db.plans[b.sp];
    if (bp) {
      const water = bp.need?.on_pool;
      const scale = cols.n === 16 ? .76 : 1;
      const width = Math.floor(bp.w * 25 * scale);
      B.x0 = B.cx - (width >> 1);
      B.x1 = B.x0 + width - 1;
      B.height = Math.round((spriteInfo(B.name)?.h ?? B.height)*scale);
      B.scale = scale;
      B.blueprint = true;
      B.name = b.sp+"."+(b.state === "done" && world.env.light < 3 ? "night" : b.state);
      if (scale < 1) B.name += ".compact";
      B.base = Math.round(groundAt(B.cx))+1;
      if (water && terrain) {
        // 依實際填盆後的水面落錨，較窄的池子從點選欄找水。
        let x = B.cx;
        if (!terrain.pud[x]) x = Math.round(cols.center(b.col));
        B.afloat = terrain.pud[x] > 0;
        B.base = Math.round(groundAt(x) - terrain.pud[x]) + (b.sp === "bp_ship" && B.afloat ? 3 : 0);
      } else {
        for (let x=B.x0+2;x<B.x1-1;x++) B.base=Math.min(B.base,Math.round(groundAt(x))+1);
      }
    }
    const {x0,x1,cx,base,height,name} = B;
    boxes.set(b.uid,B);
    if (!bp?.need?.on_pool) for (let x=x0+1; x<x1; x++) {
      const bottom = Math.round(groundAt(x));
      for (let y=base; y<=bottom; y++) p.put(x,y,(y-base)%5===0 ? ledge : stone);
    }
    if (bp && b.state === "done") continue;
    if (b.mem.upgrade && b.state === "construct") blit(p,b.sp+".done",cx,base);
    if (name!=="campfire.done" && !blit(p,name,cx,base,{t})) p.rect(x0,base-8,x1-x0,8,ledge);
    if (b.state === "construct") {
      const y = base-height-8, w = Math.max(18,x1-x0-4);
      p.rect(cx-(w>>1)-1,y-1,w+2,5,wire);
      p.rect(cx-(w>>1),y,Math.round(w*clamp(b.stock)),3,warm);
    }
    if (b.sp === "power_pole" && b.state === "done") pole = true;
  }
  if (!pole) return;
  const roofs = [...boxes.values()].filter(b => b.state === "done" &&
    ["house","apartment","brick_house","power_pole"].includes(b.sp)).sort((a,b)=>a.cx-b.cx);
  for (let i=1; i<roofs.length; i++) {
    const a=roofs[i-1], b=roofs[i], span=b.cx-a.cx;
    if (span>80) continue;
    for (let x=0; x<=span; x++) {
      const k=x/span;
      p.px(a.cx+x,lerp(a.base-a.height,b.base-b.height,k)+4+6*Math.sin(Math.PI*k),wire);
    }
  }
}

// 時針與分針直接使用遊戲分鐘，快轉和切瓶後仍然準時。
export function clockHands(p,x,y,time,scale=1) {
  for (const [period,r] of [[720,4],[60,7]]) {
    const angle = time * Math.PI * 2 / period;
    p.line(x,y,x+Math.round(Math.sin(angle)*r*scale),y-Math.round(Math.cos(angle)*r*scale),wire);
  }
  p.put(x,y,ledge);
}

export function lightBuildings(p, boxes, night, t, time=0) {
  for (const b of boxes.values()) {
    if (b.state !== "done") continue;
    const x=b.cx, y=b.base;
    if (b.blueprint) {
      const s=b.scale, hull=b.sp==="bp_ship" && b.afloat;
      const bob=hull ? Math.round(Math.sin(t*1.7)*1.3) : 0;
      blit(p,b.name,x,y+bob,{t:b.sp==="bp_ship" && !hull ? 0 : t});
      if (b.sp==="bp_clock_tower") clockHands(p,x,y-Math.round(36*s),time,s);
      if (b.sp==="bp_train") {
        for (let i=0;i<4;i++) {
          const k=(t*.52+i/4)%1;
          p.ellipse(Math.round(x+(26-16*k)*s),Math.round(y-(32+22*k)*s),2+Math.floor(k*4),2+Math.floor(k*3),PAL.white,.78*(1-k));
        }
      }
      if (b.sp==="bp_lighthouse" && night) {
        const a=t*1.6, ly=y-Math.round(54*s);
        for(let u=0;u<82;u++){
          const dx=Math.round(u*Math.cos(a)),dy=Math.round(3*Math.sin(a)*u/40);
          for(let j=-2-(u>>3);j<=2+(u>>3);j++) p.blendPx(x+dx,ly+dy+j,warm,.22*(1-u/82)*Math.abs(Math.cos(a)));
        }
        p.glow(x,ly,30,warm,.55);
      } else if (night) p.glow(x,y-Math.round(10*s),15,warm,.19);
    } else if (b.sp === "campfire") {
      blit(p,b.name,x,y,{t});
      p.glow(x,y-10,night?41:18,warm,(night ? .42 : .16)+Math.sin(t*13)*.04);
    } else if (night) {
      if (b.sp === "street_lamp") p.glow(x,y-33,42,warm,.55);
      if (b.sp === "hut") p.glow(x,y-9,15,warm,.25);
      if (b.sp === "house" || b.sp === "brick_house") {
        p.glow(x+11,y-13,21,warm,.44);
        p.glow(x-8,y-b.height+26,14,warm,.45);
        if (b.sp === "brick_house") p.glow(x-10,y-33,16,warm,.39);
      }
      if (b.sp === "apartment") {
        for (let row=14;row<=122;row+=22) for (const dx of [8,21,35]) {
          if ((dx+row)%3) p.glow(b.x0+dx+4,y-150+row+11,13,warm,.42);
        }
        p.glow(x-14,y-14,18,warm,.38);
      }
    }
  }
}

export function drawCar(p, world, groundAt, t) {
  const span = INNER_RIGHT - INNER_LEFT - 40;
  const ph = (t * 24) % (span * 2), dir = ph < span ? 1 : -1;
  const x = Math.round(INNER_LEFT + 20 + (ph < span ? ph : span*2-ph));
  const y = Math.round(groundAt(x));
  blit(p,"prop.car",x,y,{flip:dir<0});
  if (world.env.light < 6) p.glow(x+dir*10,y-5,14,warm,.4);
}

export function drawSmog(p, k, groundAt) {
  if (k < .05) return;
  const smog = hex("#9081a0");
  for (let y=JAR.shoulder0; y<FLOOR_Y; y++) {
    const h = innerHalf(y);
    const a = k*.22*(1-(y-JAR.shoulder0)/(FLOOR_Y-JAR.shoulder0)*.5);
    for (let x=Math.ceil(CX-h); x<CX+h; x++) if (y<=groundAt(x)) p.blendPx(x,y,smog,a);
  }
}


// 送貨只借用居民的外貌與位置，施工、飢餓和人口仍由模擬管理。
export function deliveryActive(w) {
  return w.harvest?.courier && w.time+w.pendingMin-w.harvest.at<7;
}
export function drawCourier(p,w,cols,groundAt,t) {
  if (!deliveryActive(w)) return;
  const {courier:h,at,taken}=w.harvest,k=clamp((w.time+w.pendingMin-at)/7);
  const x0=cols.center(h.col),lip=cols.n===8?124:cols.n===16?185:89;
  const points=[[0,x0,groundAt(Math.round(x0))],[.26,212,lip+4],[.4,291,lip-4],[.51,389,226],[.81,385,616],[1,273,637]];
  const i=points.findIndex(([u])=>u>k);
  if (i<=0) return;
  const [a,x1,y1]=points[i-1],[b,x2,y2]=points[i],f=(k-a)/(b-a);
  const x=Math.round(lerp(x1,x2,f)),y=Math.round(lerp(y1,y2,f));
  if (k<.81) {
    const anchor=k<.4?213:291;
    const bend=k>.51?389:anchor;
    for (const [offset,color] of [[0,"#ffdb7e"],[1,"#75454a"]]) {
      if (k>.51) p.line(anchor+offset,lip,bend+offset,226,hex(color));
      p.line(bend+offset,k>.51?226:lip,x+offset,y-12,hex(color));
    }
  }
  p.glow(x,y-12,32,warm,.35);
  if (k>.76) for (const [j,key] of Object.keys(taken).entries())
    blit(p,"model.bundle."+key,284+34*j,637);
  drawPerson(p,h,k<.26?"climb":"delivery",x,y,t,k>.6);
  if (k<.26) blit(p,"doll.pack",x-7,y-6);
  if (k>.24) blit(p,"emote.note",x,y-32);
}
