import { blit } from "./sprites.js";
import { resting } from "../game/models.js";
import { hex, lerp, clamp } from "../../vendor/pixelfx/src/core/index.js";

const gold=hex("#ffdb7e"),rope=hex("#75454a");
const LEFT=48, BASE=399, MOUTH=326;
export function onShelf(model,x,y) {
  return model ? x>=120 && x<=314 && y>=177 && y<=232 : x>=0 && x<=60 && y>=185 && y<=376;
}
export function drawShelf(p,exhibits=[],model=false,offsetY=0) {
  const recent=exhibits.slice(-3);
  for (let i=0;i<3;i++) {
    const x=model?156+60*i:30, y=offsetY+(model?212:226+i*63);
    blit(p,"model.shelf",x,y+21);
    if (recent[i]) blit(p,recent[i].thumbnail,x,y);
  }
}

function worker(p,h,action,x,y,t,flip=false) {
  blit(p,"craft."+h.seed%3+"."+action,x+ (flip?-13:13),y,{t:t+h.uid*.29,flip});
}

// 零件按清單順序疊合，起桅幀、燈光與煙囪依完工階段播放。
export function drawKit(p,kit,count,x,y,t,finish=0,plant=false) {
  const frame=Math.round(5*clamp((finish-.08)*2.6));
  for (const part of kit.parts.slice(0,count)) {
    const name=kit.id+"."+part.id;
    blit(p,name,x+part.x,y-part.y,{frame});
    if (part.id==="garden" && plant) blit(p,kit.id+".plants",x+part.x,y-part.y);
  }
  if (finish>.3 && kit.id!=="model_ship") {
    const car=kit.id==="model_car",u=x+(car?218:130),v=y-(car?43:21);
    blit(p,kit.id+".lit",u,v);
    if (!car) blit(p,"model.smoke",x+172,y-115,{t});
    for (const dx of car?[-6,7]:[-54,-2,35,53]) p.glow(u+dx,v-13,car?29:20,gold,.48+.05*Math.sin(t*4));
  }
  if (finish>.45) for (let i=0;i<12;i++) {
    const k=(i/12+t*.42)%1;
    blit(p,"model.star",x+16+(i*89)%226,y-18-k*112,{alpha:Math.sin(k*Math.PI)});
  }
}

export function drawModel(p,w,db,t) {
  const a=w.project, kit=db.kits[a?.id], part=kit?.parts[a.index];
  const f=clamp(w.pendingMin/db.config.step_minutes);
  const sleep=resting(w), crew=w.crew;
  const active=crew.length && !sleep && !w.unpaid && a;
  const insert=active && a.phase==="insert", basket=active && a.phase==="basket";
  const finish=a?.phase==="finish"?f:0;
  const pulling=finish && kit.id==="model_ship" && f<.6;
  blit(p,"model.bench",216,768);
  blit(p,"model.glass",216,420);
  if (kit) drawKit(p,kit,a.index,LEFT,BASE,t,finish,a.plant);
  if (pulling) {
    const u=178+Math.round(63*(1-clamp(f*2.2)));
    p.line(u,Math.round(352-91*clamp(f*2.2)),391,MOUTH,rope);
    p.line(391,MOUTH,397,Math.round(329+24*f),rope);
  }
  // 鑷子先從瓶口伸入，吊籃接手沿索滑到定位點。單人施工時兩次進場。
  if (insert || basket) {
    const x=LEFT+part.x,y=BASE-part.y;
    const k=insert?clamp(f*1.5):1;
    const tip=Math.round(lerp(417,x,k));
    const drop=basket?clamp(f*1.7):0;
    const py=Math.round(lerp(MOUTH,y,drop));
    if (insert) blit(p,"model.tongs",tip+142,MOUTH+6);
    if (drop>.87) blit(p,kit.id+"."+part.id,x,y);
    else blit(p,"model.bundle."+(a.material??part.material),tip,py+5);
    if (basket) {
      const u=Math.round(lerp(410,x+15,Math.min(1,f*2.3,(1-f)*3.4)));
      const v=Math.round(lerp(MOUTH+20,y-3,Math.min(1,f*1.7,(1-f)*3.4)));
      p.line(406,MOUTH-24,u,v-43,rope);
      worker(p,crew[1]??crew[0],"basket",u,v,t,true);
    }
  }
  blit(p,"model.front",216,420);
  if (insert || basket || pulling) blit(p,"model.step",411,421);
  blit(p,"model.cork",379,478);
  for (const [i,h] of crew.entries()) {
    if (basket && i===(crew.length>1?1:0)) continue;
    if (!i && (insert || pulling)) {
      worker(p,h,"tweezers",411,352,t,true);
      continue;
    }
    const x=[101,214,335][i],y=[551,566,543][i];
    const task=i===0?part?.action:part?.action==="saw"?"plane":part?.action==="sew"?"sew":"paint";
    const action=sleep?"sleep":!active || a.missing || !part?"idle":task;
    worker(p,h,action,x,y,t,i===2);
  }
  p.glow(109,490,168,gold,.09);
}
