import { drawPerson } from "./people.js";
import { paintSwap } from "./gallery.js";
import { deskPosition } from "../sim/people.js";
import { drawGround } from "./archetypes/ground.js";
import { blit } from "./sprites.js";
import { resting } from "../game/models.js";
import { hex, lerp, clamp } from "../../vendor/pixelfx/src/core/index.js";
import { drawDiorama, siteTarget } from "./diorama.js";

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
    if (recent[i]) blit(p,recent[i].thumbnail,x,y,{swap:paintSwap(recent[i].model,recent[i].pigment)});
  }
}

export function shelfItem(exhibits,model,x,y) {
  const i=Math.round(model?(x-156)/60:(y-226)/63);
  return exhibits.slice(-3)[i];
}

function worker(p,h,action,x,y,t,flip,hits) {
  hits?.push({h,x,y});
  drawPerson(p,h,["look","cover_head","shake"].includes(h.state)?h.state:action,x,y,t,flip);
  if (h.mem.emote) blit(p,"emote."+h.mem.emote,x,y-32+Math.sin(t*4));
}

function deskItem(p,w,db,job,t) {
  const {ent:e,minutes:m,x,y,recipe}=job,rule=db.models.process[recipe];
  const stage=db.species[e.sp].stages[e.stage].stage;
  const lead=w.crew.find(h=>h.uid===job.lead);
  const active=lead && !resting(w) && !w.unpaid;
  const lift=active && m===20?Math.round(9+3*Math.sin((t+(lead.seed%103)*.071)*Math.PI*3)):0;
  const play=active && m>30;
  p.ellipse(x,y,12,2,hex("#173e43"));
  if (recipe==="twig") {
    p.line(x-9,y-3-lift,x+9,y-10-lift,rope);p.line(x-9,y-4-lift,x+9,y-11-lift,gold);
    p.line(x,y-7-lift,x+2,y-14-lift,rope);
  } else if (db.species[e.sp].kingdom==="animal" || e.sp==="human") {
    const rolling=play && e.sp==="pillbug",flying=play && e.sp==="ladybug" && stage==="adult";
    const k=clamp((m+w.pendingMin-rule.minutes+10)/10);
    const u=x+Math.round(rolling?10*Math.sin(t*4):flying?31*k:0);
    const v=y-lift-Math.round(flying?72*k+6:0);
    if (e.sp==="human") drawPerson(p,e,"idle",u,v,t);
    else if (!blit(p,e.sp+"."+stage+"."+(rolling?"roll":flying?"fly":"idle"),u,v,{t}))
      blit(p,e.sp+"."+stage+".idle",u,v,{t});
    if (recipe==="spider" && play) {
      const dir=x>300?1:-1;
      for(let j=0;j<3;j++)p.line(x,y-4,x-dir*14,y-9-j+Math.round(Math.sin(t*4)),hex("#d5eeec"));
    }
  } else drawGround(p,e,db.species[e.sp],{x,y:y-lift,stage,dead:e.dead,hp:e.hp,state:e.state});
  if (play && recipe==="stone") {
    for(let i=0;i<4;i++)p.rect(x+4+i*2,y-Math.round(Math.abs(Math.sin(t*5))*i*3)-2,2,2,hex("#bdd0c8"));
  }
  p.rect(x-14,y+5,29,4,hex("#1b3348"));p.rect(x-13,y+6,Math.round(27*m/rule.minutes),2,gold);
}

// 零件按清單順序疊合，起桅幀、燈光與煙囪依完工階段播放。
export function drawKit(p,kit,count,x,y,t,finish=0,plant=false,pigment) {
  const frame=Math.round(5*clamp((finish-.08)*2.6));
  for (const part of kit.parts.slice(0,count)) {
    const name=kit.id+"."+part.id;
    const swap=["sails","body","roof"].includes(part.id)?paintSwap(kit.id,pigment,true):undefined;
    blit(p,name,x+part.x,y-part.y,{frame,swap});
    if (part.id==="garden" && plant) blit(p,kit.id+".plants",x+part.x,y-part.y);
  }
  if (plant && count && kit.id!=="model_house") for (const dx of [21,235]) blit(p,"grass.mature",x+dx,y-3);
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

export function drawModel(p,w,db,t,hits,ghost) {
  if (hits) hits.length=0;
  const a=w.project, kit=db.kits[a?.id], part=kit?.parts[a.index];
  const f=clamp(w.pendingMin/db.config.step_minutes);
  const sleep=resting(w), crew=w.crew;
  // 造景裡施工中的建築（沒有舊式模型工程時）
  const site=!a && w.build ? w.sites?.find(s=>s.uid===w.build.site) : null;
  const job=a ?? (site ? w.build : null);
  const active=crew.length && !sleep && !w.unpaid && !w.desk?.length && job;
  const insert=active && job.phase==="insert", basket=active && job.phase==="basket";
  const finish=a?.phase==="finish"?f:0;
  const pulling=finish && kit.id==="model_ship" && f<.6;
  blit(p,"model.bench",216,768);
  blit(p,"model.glass",216,420);
  if (!a || w.sites?.length || w.decor?.length || w.cols?.some(c=>c.soil||c.water)) drawDiorama(p,w,db,t,ghost);
  if (kit) drawKit(p,kit,a.index,LEFT,BASE,t,finish,a.plant,a.pigment);
  if (pulling) {
    const u=178+Math.round(63*(1-clamp(f*2.2)));
    p.line(u,Math.round(352-91*clamp(f*2.2)),391,MOUTH,rope);
    p.line(391,MOUTH,397,Math.round(329+24*f),rope);
  }
  // 鑷子先從瓶口伸入，吊籃接手沿索滑到定位點。單人施工時兩次進場。
  if (insert || basket) {
    const [x,y]=site?siteTarget(w,db,site):[LEFT+part.x,BASE-part.y];
    const k=insert?clamp(f*1.5):1;
    const tip=Math.round(lerp(417,x,k));
    const drop=basket?clamp(f*1.7):0;
    const py=Math.round(lerp(MOUTH,y,drop));
    if (insert) blit(p,"model.tongs",tip+142,MOUTH+6);
    if (drop>.87 && !site) blit(p,kit.id+"."+part.id,x,y,{swap:["sails","body","roof"].includes(part.id)?paintSwap(kit.id,a.pigment,true):undefined});
    else if (drop<=.87) blit(p,"model.bundle."+(job.material==="silk"?"cloth":job.material??part?.material??"wood"),tip,py+5);
    if (basket) {
      const u=Math.round(lerp(410,x+15,Math.min(1,f*2.3,(1-f)*3.4)));
      const v=Math.round(lerp(MOUTH+20,y-3,Math.min(1,f*1.7,(1-f)*3.4)));
      p.line(406,MOUTH-24,u,v-27,rope);
      worker(p,crew[1]??crew[0],"basket",u,v,t,true,hits);
    }
  }
  blit(p,"model.front",216,420);
  if (insert || basket || pulling) blit(p,"model.step",411,421);
  blit(p,"model.cork",379,478);
  for (const job of w.desk??[]) deskItem(p,w,db,job,t);
  const now=w.time+w.pendingMin;
  if (w.splash && now-w.splash.at<3) blit(p,"mood.splash",w.splash.x,w.splash.y,{t});
  for (const [i,h] of crew.entries()) {
    if (basket && i===(crew.length>1?1:0)) continue;
    if (!i && (insert || pulling)) {
      worker(p,h,"tweezers",411,352,t,true,hits);
      continue;
    }
    const [x,y]=deskPosition(w,h),route=h.mem.route;
    const moving=now<route?.arrive && (route.x!==route.tx || route.y!==route.ty);
    const reacting=w.reactions?.some(r=>r.uid===h.uid);
    const pose=reacting?h.state:moving && (h.state!=="balance" || route.y!==589)?(h.state==="peek"?"run":"walk"):h.state;
    const flip=moving?route.x>route.tx:route?.flip;
    if (!["can","balance"].includes(pose)) p.ellipse(x,y,9,1,hex(y>=496?"#173e43":"#975754"));
    worker(p,h,pose,x,y,t,flip,hits);
    if (pose==="chips" && !flip) {
      const k=(Math.sin(t*3)+1)/2;
      p.rect(x+Math.round(64*k),y-18-Math.round(60*k*(1-k)),4,3,gold);
    }
  }
  p.glow(109,490,168,gold,.09);
}
