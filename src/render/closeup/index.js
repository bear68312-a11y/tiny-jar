import { createFrame, painterFor, clearFrame, rgb, red, green, blue } from "../../../vendor/pixelfx/src/core/index.js";
import { blit, hasSprite } from "../sprites.js";
import { clockHands } from "../civ.js";
import { brushes, mood, mix } from "./common.js";
import { animal } from "./animals.js";
import { drawPerson } from "../people.js";
import { person } from "./people.js";
import { flora } from "./flora.js";
import { structure } from "./structures.js";

export const CLOSEUP_W = 96, CLOSEUP_H = 96;

function backdrop(soil) {
  const bg=new Uint32Array(96*96);
  const ramp=Array.from({length:32},(_,i)=>soil?mix("#f3d3a2","#98705e",i/31):mix("#fff5c8","#91c5ae",i/31));
  for(let i=0;i<bg.length;i++) {
    const x=i%96-44,y=Math.floor(i/96)-43;
    bg[i]=ramp[Math.min(31,Math.floor((x*x+y*y)/145))];
  }
  return bg;
}

function poseFor(a,living) {
  if(a.dead) return "idle";
  if(!living) return a.ent.hp<.45 || ["wilting","drying"].includes(a.ent.state) ? "dry" : "idle";
  if(a.fear) return "fear";
  if(a.ent.flags?.sick||a.ent.flags?.breathless) return "sad";
  if(a.eat) return "eat";
  if(a.sad) return "sad";
  if(a.sleep) return "sleep";
  if(a.arch==="human") {
    if(a.carry||a.ent.state==="gather") return "carry";
    if(a.work||["farm","brick"].includes(a.ent.state)) return "work";
  }
  return "idle";
}

function drawSprite(p,a,living) {
  if (a.arch==="human") {
    const action=poseFor(a,living);
    const pose=a.dead?"dead":action==="idle"?a.ent.state:action;
    if (drawPerson(p,a.ent,pose,44,92,a.dead?0:a.time,false,3)) return true;
  }
  const prefix="closeup."+a.sp+"."+a.stage+".";
  const queen=a.sp==="ant"&&(a.ent.flags?.queen||a.ent.state==="queen");
  const variant=queen?".queen":a.arch==="human"&&a.seed%3?".v"+a.seed%3:"";
  const pose=a.sp.startsWith("bp_") ? (a.ent.state==="construct" ? "construct" : a.night ? "night" : "idle") : poseFor(a,living);
  for(const action of pose==="idle"?["idle"]:[pose,"idle"]) {
    const base=prefix+action;
    const name=variant&&hasSprite(base+variant)?base+variant:base;
    // 呼吸來回使用前三幀，末幀只在眨眼的短時間播放。死亡也沿用閉眼幀。
    let frame;
    if(living&&action==="idle") frame=a.dead||a.blink?3:[0,1,2,1][Math.floor(a.time*2)%4];
    if(blit(p,name,0,0,{t:a.time,frame})) return true;
  }
  return false;
}

function fallback(p,a,living) {
  Object.assign(a,brushes(p));
  if(a.arch==="human") person(a);
  else if(living) animal(a);
  else if(["plant","grass","tree","moss","fungus","litter"].includes(a.arch)) flora(a);
  else structure(a);
}

// 遺體只轉動前景。以實色輪廓定位，透明翼膜和光暈不能把身體撐離地面。
function remains(p,layer,side) {
  let right=0,left=95,top=95,bottom=0;
  if(side) for(let i=0;i<layer.color.length;i++) if((layer.color[i]>>>24)>=200) {
    right=Math.max(right,i%96);
    left=Math.min(left,i%96);
    top=Math.min(top,Math.floor(i/96));
    bottom=Math.max(bottom,Math.floor(i/96));
  }
  const shift=Math.max(80-right,2-left),center=48+Math.floor((top+bottom)/2);
  for(let i=0;i<layer.color.length;i++) {
    const c=layer.color[i];
    if(!c) continue;
    const x=i%96,y=Math.floor(i/96);
    const gray=Math.round(.3*red(c)+.59*green(c)+.11*blue(c));
    p.blendPx(side?center-y:x,side?shift+x:y,rgb(gray,gray,gray),(c>>>24)/255);
  }
}

export function createCloseup(db) {
  const frame=createFrame(96,96),layer=createFrame(96,96);
  const sky=backdrop(false),soil=backdrop(true);
  const bytes=new Uint8ClampedArray(frame.color.buffer);
  let img;
  function draw(target,ent,world,tSec=0) {
    const s=db.species[ent.sp]||{},arch=s.archetype,st=s.stages?.[ent.stage];
    const living=s.kingdom==="animal"||arch==="human";
    const buried=(st?.archetype??arch)==="burrower"&&!["exposed","surfacing"].includes(ent.state);
    const underground=ent.flags?.underground||arch==="nest"||buried||
      ["digging","tunneling","in_nest","queen"].includes(ent.state);
    const bg=underground?"soil":world?.env?.light<3?"night":"day";
    const p=painterFor(frame);
    if(!blit(p,"closeup.bg."+bg,0,0)) {
      frame.color.set(underground?soil:sky);
      brushes(p).e(48,80,32,4,underground?"#ac8062":"#a8bf8e");
    }
    const a={...mood(ent,s,world,tSec),sp:ent.sp,v:s.visual||{},arch,night:bg==="night",stage:st?.stage};
    // 陪襯的葉片、水波、枝條和蛛網固定在原位。
    if(living) blit(p,"closeup."+ent.sp+"."+st?.stage+".perch",0,0);
    const actor=a.dead?painterFor(clearFrame(layer)):p;
    if(!drawSprite(actor,a,living)) fallback(actor,a,living);
    if(ent.sp==="bp_clock_tower" && ent.state==="done") clockHands(p,48,55,world?.time ?? 0);
    if(a.dead) remains(p,layer,living);
    if(target.getContext) {
      const ctx=target.getContext("2d");
      img??=ctx.createImageData(96,96);
      img.data.set(bytes); ctx.putImageData(img,0,0);
    } else target.data.set(bytes);
  }
  return {draw};
}
