// 模型瓶只推進居民和工程，不跑生態、耗氧、飢餓與老化。
import { seedFrom, rngInt } from "../sim/rng.js";
import { walkTo,bridgeAt } from "../sim/people.js";
import { SAVE_VERSION } from "../sim/world.js";
import { ensureDiorama, stepSites, nextSite, siteSteps, colX, placeDecor, decorable, safeCol, reachable, workColumn } from "./diorama.js";
import { processJobs, recipeFor, materialName, releaseJob } from "./processing.js";

export function makeModel(seed,clock) {
  return ensureDiorama({version:SAVE_VERSION,kind:"model",seed:String(seed),rng:seedFrom(seed+":model"),started:clock.time,
    time:clock.time,pendingMin:clock.pendingMin,entities:[],log:[],logSeq:0,toasts:[],discovered:{species:{},events:{}}});
}

export const resting = w => w.time%1440<360 || w.time%1440>=1080;
export const priceOf = (kit,quality) => Math.round(kit.value*(.5+quality/100));
export const exhibitPrice = (db,e) => e.scene ? e.score : priceOf(db.kits[e.model],e.quality);
export const SHELF_LIMIT=8;

// 研究後要退回的物件仍佔採集盒一格。
const reservations=w=>w?.jobs?.filter(j=>j.recipe==="other").length??0;
export const boxUsed=game=>game.box.length+game.jars.reduce((n,w)=>n+reservations(w),0)
  +game.player.exhibits.reduce((n,e)=>n+reservations(e.scene),0);

export function placeInModel(game,db,ent,col,x=colX(col),dry=false) {
  const {jar:w,box}=game, i=box.indexOf(ent);
  if (i<0 || !w.cols[col] || w.kind!=="model") return null;
  if (ent.sp==="human") {
    if (ent.dead || !safeCol(w,col)) return null;
    ent.mem={mood:65,invitedDay:ent.mem.invitedDay};
    ent.flags={};
    ent.skill??=0;
    ent.state="idle";
    ent.origin="player";
    ent.col=col;
    if (w.entities.some(h=>h.uid===ent.uid)) ent.uid=game.wild.nextUid++;
    w.entities.push(ent);
    w.discovered.species.human??=w.time;
  } else {
    const recipe=recipeFor(db,ent);
    if (decorable(ent,db) && (dry || ["moss","grass","other"].includes(recipe))) return placeDecor(game,db,ent,x);
    if (!safeCol(w,col)) return null;
    w.jobs.push({ent,recipe,col,x:Math.round(x),minutes:0});
  }
  box.splice(i,1);
  return ent;
}

function leave(w,h) {
  w.entities.splice(w.entities.indexOf(h),1);
  w.reactions=w.reactions?.filter(r=>r.uid!==h.uid)??[];
  h.state="idle";
  h.mem={invitedDay:h.mem.invitedDay};
  h.flags={};
  delete h.payAt;
}

export function recallPerson(game,db,uid) {
  const w=game.jar;
  const h=w.entities.find(h=>h.sp==="human" && h.uid===uid);
  if (w.kind!=="model" || !h || boxUsed(game)>=db.wild.capture.box_max) return false;
  leave(w,h);
  game.box.push(h);
  return true;
}

export function returnToVillage(game,db,h) {
  const {wild}=game;
  if (wild.entities.some(e=>e.uid===h.uid)) h.uid=wild.nextUid++;
  wild.nextUid=Math.max(wild.nextUid,h.uid+1);
  h.col=db.wild.village.buildings.find(b=>db.civ.buildings[b.sp]?.housing)?.col ?? 0;
  h.origin="nature";
  wild.entities.push(h);
}

export function returnResidents(game,db,next) {
  let count=0;
  for (const h of [...game.jar.entities]) {
    if (recallPerson(game,db,h.uid)) continue;
    leave(game.jar,h);
    returnToVillage(game,db,h);
    count++;
  }
  if (count) next.toasts.push({text:"採集盒已滿，"+count+" 位小小人已回到野外村莊。"});
}

export function sellExhibit(game,db,id,confirmed=false,photo) {
  const p=game.player,i=p.exhibits.findIndex(e=>e.id===id);
  if (!confirmed || i<0) return false;
  const e=p.exhibits[i],score=exhibitPrice(db,e);
  const image=e.photo || photo;
  if (!image) return false;
  for (const job of e.scene?.jobs??[]) releaseJob(game,db,job);
  p.exhibits.splice(i,1);
  p.coins+=score;
  p.portfolio.push({name:e.name??db.kits[e.model].name,score,date:e.date,photo:image});
  return true;
}

function leisure(w,h) {
  let a=h.mem.fun;
  if (!a || a.until<=w.time) {
    const activity=["sit","stretch","walk","walk","chat","nap","peek"][rngInt(w,0,6)];
    a=h.mem.fun={activity,until:w.time+rngInt(w,2,7)*10,to:rngInt(w,0,w.cols.length-1)};
  }
  h.state=a.activity;
  if (h.state==="walk") {
    if (!reachable(w,h.col,a.to) || walkTo(w,h,a.to)) delete h.mem.fun;
  } else if (h.state==="chat") {
    const friend=w.entities.find(k=>k!==h && reachable(w,h.col,k.col));
    if (friend && Math.abs(h.col-friend.col)>1) { h.state="walk"; walkTo(w,h,friend.col); }
    else h.mem.emote="note";
  } else if (h.state==="peek") h.mem.emote="question";
}

export function stepModel(game,db,w) {
  if (!w.entities.length) return;
  const beds=w.sites.filter(s=>s.done).flatMap(s=>Array(db.plans[s.id].housing??0).fill(s));
  const outdoors=new Set();
  const free=[],night=resting(w),evening=w.time%1440>=1080 && w.time%1440<1260;
  for (const [i,h] of w.entities.entries()) {
    const m=h.mem,bed=beds.findIndex(s=>workColumn(w,h,s)!=null);
    const home=bed<0?null:beds.splice(bed,1)[0];
    m.home=home?.uid;
    h.flags.homeless=!home;
    const target=Math.min(100,55+Math.min(20,w.decor.length*4)+(home?25:0));
    m.mood+=Math.max(-1,Math.min(1,target-m.mood));
    m.from=h.col;
    if (w.reactions?.some(r=>r.uid===h.uid)) continue;
    delete m.emote;
    delete m.indoors;
    h.state="idle";
    if (!night) { free.push(h); continue; }
    delete m.fun;
    delete m.cargo;
    // 沒有床位就找最近的乾地休息，避免睡在橋中央。
    let dest=home?workColumn(w,h,home):h.col;
    if (!home) {
      dest=w.cols.map((_,j)=>j).filter(j=>!outdoors.has(j) && !w.cols[j].water && !bridgeAt(w,j) && reachable(w,h.col,j))
        .sort((a,b)=>Math.abs(a-h.col)-Math.abs(b-h.col))[0]??h.col;
      outdoors.add(dest);
    }
    if (!walkTo(w,h,dest)) h.state="walk_home";
    else if (evening && i%2===0) { h.state="stars"; m.emote="star"; }
    else if (home && !evening) { h.state="in_home"; m.indoors=home.uid; }
    else h.state=home?"sit":"sleep";
  }
  if (!free.length) return;
  const group=processJobs(game,db,w,free);
  const workers=free.filter(h=>!group.includes(h));
  if (workers.length) stepSites(w,db,workers);
  for (const h of workers) if (h.state==="idle") leisure(w,h);
}

export function modelReport(w,db) {
  const s=w.sites.find(s=>s.uid===w.activeSite && !s.done)??nextSite(w),job=w.jobs.find(j=>j.lead && w.entities.some(h=>h.uid===j.lead && reachable(w,h.col,j.col)))??w.jobs[0];
  const status=!w.entities.length?"從採集盒放入小小人":resting(w)?"夜間休息":job?"研究加工":
    !s?"可造景、選藍圖或估價":w.siteMissing==="blocked"?"請先鋪路或架橋":w.siteMissing?"缺少"+materialName(db,w.siteMissing):"施工中";
  if (job) return {status,siteName:db.species[job.ent.sp].name,progress:job.minutes/db.models.process[job.recipe].minutes};
  if (!s) return {status};
  const hours=siteSteps(db,s)[s.index]?.hours??1;
  return {status,siteName:db.plans[s.id].name,stepText:s.index+"/"+s.steps,progress:(s.index+s.work/hours)/s.steps};
}
