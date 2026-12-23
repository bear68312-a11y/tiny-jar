import { createFrame, painterFor, hex } from "../../vendor/pixelfx/src/core/index.js";
import { rngInt, seedFrom } from "../sim/rng.js";
import { blit, hasSprite } from "./sprites.js";
import { ink } from "./ink.js";

export function appearance(seed,stage=1) {
  const r={rng:seedFrom("小小人/"+seed)},pick=n=>rngInt(r,0,n-1);
  return {face:pick(3),skin:pick(5),hair:pick(8),color:pick(6),shirt:pick(6),
    pants:pick(4),accessory:pick(6),body:pick(3),fabric:pick(9),age:stage};
}

export const swapRamp=(from,to)=>new Map([...from].map((key,i)=>[hex(ink[key])>>>0,hex(ink[to[i]])>>>0]));
const skin=["EXSs","exSz","m5XS","ME5X","MmEW"].map(v=>swapRamp("EXSs",v));
const hair=["Knd8","MmEW","mEWo","EoOy","0Ppr","KDVZ","d9vi"].map(v=>swapRamp("MmEW",v));
const cloth=["NnBbC","TtJjA","M1234","MEWoy","FfGgH","MDVZU","mPprR","KDuUv","nBJjc"].map(v=>swapRamp("NnBbC",v));
const pants=["KDdu","MEWo","NnBb","TtJj"].map(v=>swapRamp("KDdu",v));
const focus=new Set(["saw","plane","paint","sew","hammer","work","cut","pound","spin","study","tweezers","poke_hive","hoe","shovel","axe","bucket","basket","plant"]);
const sit=new Set(["sit","stars","can","basket","play_water","nap","pounce"]);
const TOOLS=new Set(["hoe","shovel","axe","bucket","basket","plant","carry_bucket","carry_basket","cart"]);
const cache=new Map(),scratch=createFrame(48,40);
const aliases={can:"idle",sit:"idle",look:"idle",fear:"startled",sad:"idle",dead:"sleep",arriving:"idle",
  hoe:"work",shovel:"work",axe:"work",bucket:"work",basket:"carry",plant:"work",carry_bucket:"carry",carry_basket:"carry",cart:"carry",
  mining:"hammer",build:"work",chop:"work",farm:"work",brick:"work",gather:"carry",eating:"eat",tag:"run",chase_bug:"run",fleeing_bees:"cover_head"};

// 只快取實際出現過的姿勢。記下有色像素，畫面更新時不必再走訪透明邊框或重疊部件。
function compose(seed,stage,pose,f,blink,gaze) {
  const a=appearance(seed,stage),p=painterFor(scratch);
  scratch.color.fill(0);
  // 有專用手臂（例如拿鋤頭）就用專用的，沒有才退回相近的姿勢
  const action=TOOLS.has(pose)&&hasSprite("doll.arms."+pose)?pose:aliases[pose]??pose, child=stage===0,elder=stage===2, sitting=sit.has(pose);
  const walk=["walk","run","cover_head","carry","delivery","balance","carry_bucket","carry_basket","cart"].includes(action);
  const prone=action==="sleep",swim=action==="swim",k=[0,1,2,1][f];
  const bob=walk?f%2:focus.has(action)?Math.floor(k*.8):f===2?1:0;
  const neck=swim?39:prone?36:40-(child?10:elder?12:[14,11,13][a.body])+(sitting?3:0)+bob;
  const x=24+(prone?5:pose==="pounce"?3:focus.has(action)?k:0);
  const top=cloth[a.fabric],skinMap=skin[a.skin];
  const put=(name,u,v,swap,frame=f)=>blit(p,"doll."+name,u,v,{frame,swap});
  if (!swim) {
    const step=prone?"stand":sitting?"sit":action==="climb"?"climb":walk?action==="run"?"run":"walk":"stand";
    put("legs"+a.pants+"."+step,prone?15:24,40,pants[a.pants]);
    put("top"+a.shirt+"."+a.body,prone?19:x,Math.min(40,neck+8),top,walk?f%2:0);
    if (a.accessory===4) put("acc4",x,neck+8);
    if (a.accessory===3) put("acc3",x,neck+9);
  }
  const hx=x+(pose==="shake"?[0,2,0,-2][f]:pose==="look"?-2:0),hy=neck+1;
  put("face"+a.face,hx,hy,skinMap);
  put("hair"+a.hair,hx-(walk && f===1?1:0),hy,hair[elder?6:a.color],walk?f%2:0);
  const eye=pose==="dead"?"dead":blink||prone||pose==="nap"?"blink":focus.has(action)?"focus":
    pose==="sad"?"sad":action==="startled"||action==="cover_head"?"fear":
    ["stars","stretch","peek"].includes(action)?"up":["chat","chips","play_bug"].includes(action)?"happy":"open";
  put("eyes."+eye,hx+gaze,hy);
  if (elder) { p.rect(hx-6,hy-4,2,1,hex(ink.x));p.rect(hx+2,hy-3,2,1,hex(ink.x)); }
  if ([1,2,5].includes(a.accessory)) put("acc"+a.accessory,hx+(a.accessory===2?gaze:0),hy);
  if (child) p.rect(hx-5,hy-4,3,1,hex(ink.r));
  const arms=hasSprite("doll.arms."+action)?action:"idle";
  put("arms."+arms,25,swim?55:neck+18,new Map([...top,...skinMap]));
  const pixels=[];
  for (let i=0;i<scratch.color.length;i++) if (scratch.color[i]) {
    const u=i%48-24,v=Math.floor(i/48)-40;
    // 小孩保留大眼睛，收窄外輪廓及肩線。
    if (child && (u===-5 || u===5 || v===-15 || v===-20)) continue;
    pixels.push(child?u-Math.sign(u)*Number(Math.abs(u)>5):u,child?v+Number(v<-15)+Number(v<-20):v,scratch.color[i]);
  }
  return new Int32Array(pixels);
}

export function drawPerson(p,h,pose,x,y,t=0,flip=false,scale=1) {
  if (!hasSprite("doll.face0")) return false;
  const seed=h.seed??0,stage=h.stage??1,clock=t+seed%103*.071;
  const f=pose==="dead"?0:Math.floor(Math.max(0,clock)*(pose==="idle"||pose==="sleep"?2:pose==="run"?10:6))%4;
  const blink=pose!=="dead" && clock%3.9>3.76,gaze=pose==="look"?-1:pose==="idle"&&clock%5>3?-1:0;
  const key=[seed,stage,pose,f,+blink,gaze].join("/");
  let pixels=cache.get(key);
  if (!pixels) {
    pixels=compose(seed,stage,pose,f,blink,gaze);
    if (cache.size>=512) cache.delete(cache.keys().next().value);
    cache.set(key,pixels);
  }
  x=Math.round(x); y=Math.round(y);
  for (let i=0;i<pixels.length;i+=3) {
    const u=x+(flip?-pixels[i]:pixels[i])*scale,v=y+pixels[i+1]*scale;
    if (scale===1) p.put(u,v,pixels[i+2]);
    else p.rect(u,v,scale,scale,pixels[i+2]);
  }
  return true;
}
