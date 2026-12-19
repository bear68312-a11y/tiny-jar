import { createFrame,painterFor,clearFrame,hex } from "../../vendor/pixelfx/src/core/index.js";
import { blit } from "./sprites.js";
import { swapRamp } from "./people.js";
import { ink } from "./ink.js";

// 三種尺寸共用染料階。只換對應材質，不會把玻璃、木座和車燈一起染色。
const ramps={rose:"mPp3r",gold:"EWoOy",lilac:"NnBbC",cream:"d9+iw"};
const swaps=new Map();
export function paintSwap(model,color,bench=false) {
  if (!Object.hasOwn(ramps,color)) return;
  const from=model==="model_ship"?(bench?"67-w":"56-I"):"01234";
  const key=from+color;
  if (!swaps.has(key)) swaps.set(key,swapRamp(from,from.length===4?ramps[color].slice(1):ramps[color]));
  return swaps.get(key);
}

function background(p,e) {
  const kind=e.model.slice(6);
  blit(p,"gallery.case",216,300);
  blit(p,"gallery."+kind,216,300,{swap:paintSwap(e.model,e.pigment)});
}

function details(p,e,t) {
  const kind=e.model.slice(6);
  if (kind==="ship") {
    for (const [x,y] of [[86,86],[168,61],[242,80]]) blit(p,"gallery.flag",x,y,{t:t+x*.03});
    for (let i=0;i<13;i++) {
      const x=46+i*21+Math.round(3*Math.sin(t*2+i));
      p.rect(x,205+i%3*5,7,1,hex(ink.w),.45+.4*Math.cos(t*3+i));
    }
  } else {
    if (kind==="house") blit(p,"model.smoke",231,70,{t});
    const lights=kind==="car"?[[307,134],[286,144]]:[[117,156],[183,156],[227,156],[257,156],[146,114]];
    for (const [x,y] of lights) p.glow(x,y,kind==="car"?42:27,hex(ink.y),.5+.06*Math.sin(t*2+x));
  }
  if (e.plant) for (const x of [52,71,295,313]) blit(p,"grass.mature",x,216);
  blit(p,"gallery.front",216,300);
  for (const [x,y] of [[57,58],[130,53],[214,84],[310,82],[87,221],[325,167],[352,100],[390,120],[243,219]]) {
    const k=(t*.32+x*.071)%1;
    blit(p,"model.star",x,y-Math.round(6*k),{alpha:Math.sin(k*Math.PI)**3});
  }
}

export function galleryView() {
  const frame=createFrame(432,300),p=painterFor(frame),bytes=new Uint8ClampedArray(frame.color.buffer);
  const light=new Uint8Array(frame.light.buffer);
  // 靜態瓶身及模型只換色一次，旗幟、煙霧、窗光和玻璃反光仍逐幀更新。
  const base=new Uint32Array(frame.color.length);
  let previous="";
  return (e,t)=>{
    const key=e.model+"/"+(e.pigment??"");
    if (key!==previous) {
      clearFrame(frame);
      background(p,e);
      base.set(frame.color);
      previous=key;
    }
    frame.light.fill(0);
    frame.color.set(base);
    details(p,e,t);
    for (let i=0;i<bytes.length;i+=4) {
      bytes[i]+=light[i];bytes[i+1]+=light[i+1];bytes[i+2]+=light[i+2];
    }
    return bytes;
  };
}
