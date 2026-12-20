import { createFrame, painterFor, hex, clamp } from "../../vendor/pixelfx/src/core/index.js";
import { drawPerson } from "./people.js";
import { paintSwap } from "./gallery.js";
import { drawGround } from "./archetypes/ground.js";
import { blit, spriteRect } from "./sprites.js";
import { skyAt } from "./palette.js";
import { gameHour } from "../sim/world.js";
import { bridgeAt, DEEP, depth } from "../sim/people.js";
import { DIO, colX, colAt, colW, groundY, siteBase } from "../game/diorama.js";
import { drawDiorama } from "./diorama.js";
export { drawKit } from "./gallery.js";

const gold=hex("#ffdb7e"), shadow=hex("#274961");
export function onShelf(model,x,y) {
  return model ? x>=16 && x<416 && y>=202 && y<=272 : x>=0 && x<=60 && y>=185 && y<=376;
}
export function shelfItem(exhibits,model,x,y) {
  return model?exhibits.slice(-8)[Math.floor((x-16)/50)]:exhibits.slice(-3)[Math.round((y-226)/63)];
}

function miniature(p,e,x,y) {
  if (!e.scene) {
    const r=spriteRect(e.thumbnail),swap=paintSwap(e.model,e.pigment);
    if (!r) return;
    for (let j=0;j<30;j++) for (let i=0;i<46;i++) {
      const c=r.pixels[(r.sy+Math.floor(j*r.h/30))*r.stride+r.sx+Math.floor(i*r.w/46)];
      if (c>>>24) p.put(x+i-23,y+j-15,swap?.get(c)??c);
    }
    return;
  }
  for (let j=0;j<34;j++) for (let i=0;i<46;i++) {
    const c=e.thumbnail[j*46+i];
    if (c>>>24) p.put(x+i-23,y+j-17,c);
  }
}

export function drawShelf(p,exhibits=[],model=false,offsetY=0) {
  if (model) blit(p,"model.rack",216,296+offsetY);
  const recent=exhibits.slice(model?-8:-3);
  for (let i=0;i<(model?8:3);i++) {
    const x=model?41+i*50:30,y=offsetY+(model?237:226+i*63);
    if (!model) blit(p,"model.shelf",x,y+21);
    if (recent[i]) miniature(p,recent[i],x,y);
  }
}

// 依橋拱原圖的二次曲線取橋面，走動期間每個像素都重算腳底高度。
export function footY(w,db,x) {
  const col=colAt(x),s=bridgeAt(w,col);
  if (s) {
    const u=(x-DIO.left)/colW-s.col;
    const edge=Math.max(0,1-u,u-s.w+1);
    return siteBase(w,db,s)-17+Math.round(8*edge*edge);
  }
  if (depth(w,col)>DEEP) return DIO.base-w.cols[col].soil*DIO.soilPx-w.cols[col].water;
  return groundY(w,x);
}

function drawJob(p,w,db,job,t) {
  const {ent:e,x,minutes:m}=job;
  const sp=db.species[e.sp],stage=sp.stages[e.stage].stage;
  const y=Math.round(footY(w,db,x)),lift=m===20?10:0;
  if (sp.kingdom==="animal") {
    const rolling=e.sp==="pillbug" && m>30;
    if (!blit(p,e.sp+"."+stage+"."+(rolling?"roll":"idle"),x,y-lift-3,{t}))
      blit(p,"icon."+e.sp,x,y-9);
    if (e.sp==="spider" && m>30) p.line(x,y-5,x-17,y-11,hex("#d5eeec"));
  } else if (job.recipe==="twig") {
    p.line(x-10,y-2,x+8,y-11,hex("#75454a"));
    p.line(x,y-7,x,y-13,hex("#75454a"));
  } else if (e.sp==="human") drawPerson(p,e,"idle",x,y,t);
  else drawGround(p,e,sp,{x,y:y-lift,stage,dead:e.dead,hp:e.hp,state:e.state});
  p.rect(x-14,y-41,29,4,shadow);
  p.rect(x-13,y-40,Math.round(27*m/db.models.process[job.recipe].minutes),2,gold);
}

export function drawModel(p,w,db,t,hits,ghost) {
  if (hits) hits.length=0;
  const night=skyAt(gameHour(w)).night;
  // 背景檯燈的光暈止於玻璃背面，避免蓋過軟木塞。
  if (!p.oy) for (let y=418;y<503;y++) p.L.fill(0,y*p.w+389,y*p.w+430);
  blit(p,night?"model.night":"model.day",216,640);
  drawDiorama(p,w,db,t,ghost);
  const f=clamp((w.pendingMin??0)/db.config.step_minutes);
  for (const [i,h] of (w.entities??[]).entries()) {
    if (h.state==="in_home") continue;
    const from=h.mem.from??h.col,dx=h.col-from;
    const moving=dx!==0 && f<.85;
    const shift=(h.seed%9)-4;
    const x=Math.round(colX(from+dx*clamp(f/.85))+shift);
    const y=Math.round(footY(w,db,x));
    hits?.push({h,x,y});
    const reacting=w.reactions?.some(r=>r.uid===h.uid);
    const pose=moving && !reacting && h.state!=="carry"?"walk":h.state;
    const flip=moving?dx<0:h.mem.faceLeft??!!(i%2);
    p.ellipse(x,y,8,1,shadow);
    drawPerson(p,h,pose,x,y,t,flip);
    if (h.mem.emote) blit(p,"emote."+h.mem.emote,x,y-31+Math.sin(t*4));
    if (pose==="carry" && h.mem.cargo) {
      const k=h.mem.cargo.key;
      blit(p,"model.bundle."+(k==="silk"?"cloth":k),x+(flip?-5:5),y-3);
    }
  }
  for (const job of w.jobs??[]) drawJob(p,w,db,job,t);
  if (w.splash && w.time+w.pendingMin-w.splash.at<3) {
    const x=colX(w.splash.col);
    blit(p,"mood.splash",x,footY(w,db,x)-16,{t});
  }
  blit(p,"model.front",216,640);
  if (night) p.glow(267,387,55,gold,.16);
}

// 大圖與展示架共用實際造景的畫筆，拍照時不含介面、居民或待加工物。
export function modelPicture(scene,db,t=1) {
  const frame=createFrame(432,320,0,320),p=painterFor(frame);
  drawModel(p,{...scene,entities:[],jobs:[],splash:null},db,t);
  const rgba=new Uint8ClampedArray(frame.color.buffer),light=new Uint8Array(frame.light.buffer);
  for (let i=0;i<rgba.length;i++) if (i%4!==3) rgba[i]+=light[i];
  const thumbnail=[];
  for (let y=0;y<34;y++) for (let x=0;x<46;x++) {
    const i=Math.floor((y+.5)*320/34)*432+Math.floor((x+.5)*432/46);
    thumbnail.push((frame.color[i]>>>24)>150?frame.color[i]:0);
  }
  return {rgba,thumbnail};
}
