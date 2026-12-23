// 欄位數值先內插再平滑，土、水與腐葉土共用相同的地表。
import { clamp, hex, mix } from "../../vendor/pixelfx/src/core/index.js";
import { W, CX, FLOOR_Y, innerHalf, INNER_LEFT, INNER_RIGHT } from "./layout.js";
import { PAL } from "./palette.js";
import { blit, spriteRect } from "./sprites.js";

export const SOIL_PX_PER_UNIT = 24;
const SOIL_MAX_PX = 220;
const field = () => new Float32Array(W);
function sample(cols, arr, x) {
  const f = (x+.5-cols.center(0))/cols.w, i = Math.floor(f), t = f-i;
  const a=arr[clamp(i,0,cols.n-1)], b=arr[clamp(i+1,0,cols.n-1)];
  return a+(b-a)*t*t*(3-2*t);
}

function smooth(src,out,r) {
  let sum=0;
  for (let x=0;x<W;x++) {
    if (!x) for (let i=0;i<r;i++) sum+=src[i];
    if (x+r<W) sum+=src[x+r];
    if (x>r) sum-=src[x-r-1];
    out[x]=sum/(Math.min(W-1,x+r)-Math.max(0,x-r)+1);
  }
}

export function buildTerrain(cols,soil,water,humus=null,T=null,pool=null) {
  T ??= {surf:field(),wet:field(),pud:field(),hum:field(),hasSoil:new Uint8Array(W),raw:field(),temp:field()};
  const {surf,wet,pud,hum,hasSoil,raw,temp}=T;
  for (let x=0;x<W;x++) raw[x]=Math.min(SOIL_MAX_PX,sample(cols,soil,x)*SOIL_PX_PER_UNIT);
  smooth(raw,temp,10);
  smooth(temp,surf,8);
  for (let x=0;x<W;x++) raw[x]=humus ? sample(cols,humus,x)*SOIL_PX_PER_UNIT : 0;
  smooth(raw,hum,8);
  for (let x=0;x<W;x++) {
    const w=sample(cols,water,x), depth=surf[x];
    const ridge=depth>8 ? Math.round(1.3*Math.sin(x/12)+.7*Math.cos(x/4)) : 0;
    hum[x]=Math.min(hum[x],depth);
    surf[x]=FLOOR_Y+1-depth-ridge;
    hasSoil[x]=depth>1.6;
    wet[x]=clamp(w/70);
    pud[x]=pool ? 0 : hasSoil[x] ? Math.max(0,(w-42)/58)*14 : Math.min(18,w*.2);
  }
  if (pool) fillPools(cols,pool,T);
  return T;
}

// 每單位積水的高度（像素）＝模擬的 pool_height（土的單位）× 每單位土的像素
export const POOL_PX_PER_UNIT = 0.025 * SOIL_PX_PER_UNIT;
// 把每欄的積水「倒」進地形：從這段積水最低的地方開始往兩邊淹，水面是平的，水會填滿凹處。
function fillPools(cols,pool,T) {
  const {surf,pud}=T;
  const lo=INNER_LEFT, hi=INNER_RIGHT-1;
  for (let i=0;i<cols.n;) {
    if (pool[i]<.5) { i++; continue; }
    let j=i, vol=0;
    while (j<cols.n && pool[j]>=.5) vol+=pool[j++]*POOL_PX_PER_UNIT*cols.w;
    // 這段積水範圍裡最低（y 最大）的點
    const x0=Math.max(lo,Math.floor(cols.center(i)-cols.w/2)), x1=Math.min(hi,Math.ceil(cols.center(j-1)+cols.w/2));
    let xm=x0;
    for (let x=x0;x<=x1;x++) if (surf[x]>surf[xm]) xm=x;
    // 二分搜尋水面高度：淹到這個高度時，連通區域裡的水量剛好等於 vol
    const flood=(level,write)=>{
      let v=0;
      for (const d of [-1,1]) for (let x=d<0?xm:xm+1;x>=lo&&x<=hi&&surf[x]>level;x+=d) {
        v+=surf[x]-level;
        if (write) pud[x]=Math.max(pud[x],surf[x]-level);
      }
      return v;
    };
    let top=surf[xm]-260, bot=surf[xm];
    for (let k=0;k<22;k++) { const mid=(top+bot)/2; if (flood(mid)>vol) top=mid; else bot=mid; }
    if (surf[xm]-bot>=.6) flood(bot,true);
    i=j;
  }
}

const clay=PAL.soil;
const leaf=PAL.humus;
const rim=["#efcf92","#ce915f","#ab614e"].map(hex);
const root=hex("#d7917b"), gravel=hex("#9e7165");
const floor = new Int16Array(W);
for (let x=INNER_LEFT;x<INNER_RIGHT;x++) {
  let y=FLOOR_Y;
  while (Math.abs(x+.5-CX)>innerHalf(y)) y--;
  floor[x]=y;
}

// 長短不同的沉積帶沿著坡度起伏。深色腐葉土、較濕的土與玻璃接縫各自著色。
const turf = ["#dce879","#abd35e","#76af55","#4e8a52","#35674b"].map(hex);
const rootWidths = {tree:29,grass:17,moss:15,wildflower:13};
// 每條垂直切片都從同一個地面座標取樣，換欄或跨越坡頂時不重置接縫和標線。
const PATHS = ["dirt","dirt","gravel","stone","asphalt"];
const wornGrass = ["#c3ba60","#91944c","#9e7165"].map(hex);
function drawPaths(p,T,world,cols) {
  if (!world?.cols?.some(c=>c.path>0)) return;
  const era = world.civ?.era ?? 0;
  const tile = spriteRect("path."+PATHS[Math.min(4,era)]);
  if (!tile) return;
  const tracks = world.cols.map(c=>c.path ?? 0);
  for (let x=cols.left;x<cols.right;x++) {
    if (!T.hasSoil[x]) continue;
    const v=sample(cols,tracks,x);
    if (v<=0) continue;
    const top=Math.round(T.surf[x]), col=tile.sx+(x-cols.left)%tile.w;
    // 稀疏的足跡先壓黃草尖，踩實後才逐漸露出完整的路基。
    const wear=clamp(v*3), paved=clamp((v-.15)/.7);
    for (let d=0;d<tile.h && top+d<=floor[x];d++) {
      const c=tile.pixels[(tile.sy+d)*tile.stride+col];
      if (!c) continue;
      const edge=((x*13+d*7)%17)/17;
      if (d<3) p.blendPx(x,top+d,wornGrass[d],wear*(1-paved)*(.8-.17*d-.25*edge));
      p.blendPx(x,top+d,c,paved*clamp(1.55+v-d*.24-edge*(1-paved)));
    }
  }
  // 只在踩實、未淹水的路段放置裝飾，不占用建築欄位。
  if (era>=3) for (let i=1;i<cols.n;i+=3) {
    const x=Math.round(cols.center(i));
    if (tracks[i]>=.55 && T.hasSoil[x] && T.pud[x]<1 && T.surf[x]<=floor[x])
      blit(p,"prop.path_lamp",x,T.surf[x]+1);
  }
}

export function drawSoil(p,T,entities=[],cols,world=null) {
  // 只有活植物附近的土表有草甸層，根系隨同植株移動。
  const cover = T.cover ??= new Uint8Array(W);
  cover.fill(0);
  const roots = [];
  for (const ent of entities) {
    const radius=rootWidths[ent.sp];
    if (!radius || ent.dead || ent.removed || (!ent.stage && ent.sp!=="moss")) continue;
    const x=Math.round(cols.center(ent.col));
    for (let j=-radius;j<=radius;j++) {
      const d=Math.round((1-(j/radius)**2)*Math.min(12,radius*.52));
      if (d>cover[x+j]) cover[x+j]=d;
    }
    if (ent.sp==="tree" || ent.sp==="wildflower") roots.push([x,ent.sp==="tree"?48:23,ent.seed%2?1:-1]);
  }
  for (let x=INNER_LEFT;x<INNER_RIGHT;x++) {
    if (!T.hasSoil[x]) continue;
    const top=Math.round(T.surf[x]), depth=FLOOR_Y+1-top;
    const wave=Math.round(3*Math.sin(x/14)+2*Math.cos(x/31));
    const band=T.hum[x]>.8 ? Math.max(1,T.hum[x]+Math.sin(x/5)*1.6) : 0;
    const wet=T.wet[x]*.39;
    for (let y=top;y<=floor[x];y++) {
      const d=y-top, u=(d+wave)/depth, isHum=d<band;
      const ramp=isHum ? leaf : clay;
      const level=d<3 ? 6-d : u<.19 ? 4 : u<.38 ? 3 : u<.61 ? 2 : u<.81 ? 1 : 0;
      const cap=cover[x];
      const color=d<cap ? turf[Math.floor(d*5/cap)] : !isHum && d<3 ? rim[d] : ramp[level];
      p.put(x,y,mix(color,clay[0],wet+(y===floor[x] ? .25 : 0)));
    }
  }
  // 細根依地表高度長出，分岔處留向光邊；礫石沿沉積界面成組露出。
  for (const [x,len,side] of roots) {
    const top=Math.round(T.surf[x])+Math.max(0,cover[x]-2);
    if (top+12>=floor[x]) continue;
    let dx=0;
    for (let i=1;i<=len;i++) {
      const y=top+i;
      dx=Math.round(side*(i<10 ? -.52*i : i<18 ? -5+(i-10)*.9 : 2-(i-18)*.24));
      const a=x+dx;
      if (y<T.surf[a] || y>=floor[a]) break;
      p.put(a,y,root); p.put(a+1,y,clay[1]);
      if (i===10 || i===18) {
        const sign=i===10 ? -side : side;
        for (let j=1;j<14;j++) {
          const sx=a+sign*Math.min(j,10+((j-10)>>1)), sy=y+Math.floor(.65*j)+Math.max(0,j-9);
          if (sy>floor[sx] || sy<T.surf[sx]) break;
          p.put(sx,sy,root);
        }
      }
    }
  }
  for (const [x,k] of stones) {
    const y=Math.round(T.surf[x]+(FLOOR_Y-T.surf[x])*k);
    if (y<T.surf[x]+6 || y+5>floor[x+6]) continue;
    p.ellipse(x,y,4,2,clay[0]);
    p.ellipse(x-1,y-1,3,1.5,gravel);
    p.put(x-2,y-2,clay[6]); p.rect(x+5,y+1,3,1,gravel);
  }
  drawPaths(p,T,world,cols);
  drawFarms(p,T,world,cols);
}

// v0.9：小小人開墾的田。有美術就貼 farm.* 圖；沒有的話用簡單的犁溝和作物點代替
const CROP = { sprout:["#7fbf4d",2], grow:["#5e9e3c",5], ripe:["#e3b84a",7], dry:["#b39a5a",3] };
const furrow = hex("#5a3d26"), furrowHi = hex("#7a5636");
function drawFarms(p,T,world,cols) {
  if (!world?.cols?.some(c=>c.farm || c.dug)) return;
  for (const [i,c] of world.cols.entries()) {
    const cx=Math.round(cols.center(i));
    if (c.dug && world.time-c.dug<48*60 && T.hasSoil[cx]) {
      const side=i+1<cols.n && !world.cols[i+1].farm ? 1 : -1, x=Math.round(cx+side*cols.w*.6);
      blit(p,"prop.dug",x,Math.round(T.surf[x]));
    }
    if (!c.farm || !T.hasSoil[cx]) continue;
    const f=c.farm, top=Math.round(T.surf[cx]);
    if (blit(p,"farm."+f.stage,cx,top+4)!==false) continue; // 田壟在地表下 0~3 像素
    const half=Math.floor(cols.w/2)-2;
    for (let x=cx-half;x<=cx+half;x++) {
      const y=Math.round(T.surf[x]);
      p.put(x,y,(x-cx)%4===0?furrowHi:furrow); p.put(x,y+1,furrow);
      const crop=CROP[f.stage];
      if (crop && (x-cx+half)%3===1) {
        const h=f.stage==="grow"?Math.round(2+3*clamp(((f.g??0)-.35)/.65)):crop[1];
        for (let d=1;d<=h;d++) p.put(x,y-d,hex(d===h&&f.stage==="ripe"?"#f3d46a":crop[0]));
      }
    }
  }
}

const stones=[[80,.43],[95,.21],[106,.73],[115,.43],[130,.88],[153,.69],[179,.27],[187,.81],[205,.46],[240,.75],[256,.29],[271,.54],[288,.84],[311,.43],[321,.19],[338,.68],[349,.32]];

export function drawWater(p,T,t) {
  const water=PAL.water;
  for (let x=INNER_LEFT;x<INNER_RIGHT;x++) {
    const depth=T.pud[x];
    if (depth<1) continue;
    const bottom=Math.round(T.surf[x]),top=Math.round(T.surf[x]-depth);
    // 水面是平的：亮線隨時間慢慢移動；越深越藍，靠近岸邊（淺）比較透
    const shine=Math.sin(.29*x+2.2*t)>.55, ripple=Math.sin(.11*x-1.3*t)>.82;
    for (let y=top;y<bottom && y<=floor[x];y++) {
      const d=y-top;
      if (d===0) p.blendPx(x,y,shine ? PAL.white : water[2],.92);
      else if (d===1) p.blendPx(x,y,ripple ? PAL.white : water[2],ripple ? .5 : .35);
      else p.blendPx(x,y,d<5 ? water[1] : water[0],Math.min(.72,.4+d*.012));
    }
  }
}
