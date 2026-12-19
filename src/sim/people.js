// 居民只在固定步長選活動。玩家輸入則記下遊戲時間，讓短暫反應不必等下一個十分鐘。
import { rngChance, rngInt } from "./rng.js";

const alive = e => !e.dead && !e.removed;
const now = w => w.time + w.pendingMin;
export const bridgeAt = (w,i) => w.entities.find(e => alive(e) && e.sp==="bp_bridge" &&
  e.state==="done" && e.col<=i && i<e.col+(e.mem.w || 2));
const depth = (w,i) => (w.cols[i]?.pool ?? 0) > 0 && !bridgeAt(w,i) ? w.cols[i].pool : 0;
export const DEEP = 20;

// 只涉過單欄淺水，工地與採集點在水中時從岸邊施工。
export function walkTo(w,h,to) {
  const dir=Math.sign(to-h.col);
  if (!dir) return true;
  const i=h.col+dir;
  if (!w.cols[i]) return false;
  const water=depth(w,i);
  if (water>DEEP || (water>0 && (i===to || depth(w,i+dir)>0))) return false;
  h.col=i;
  return i===to;
}
export function workSpot(w,h,to,width=1) {
  if (!depth(w,to)) return to;
  return h.col<to ? to-1 : h.col>=to+width ? to+width : h.col;
}

function fleeDir(w,h,col) {
  const score=d=>{
    const i=h.col+d;
    if (!w.cols[i] || depth(w,i)) return -Infinity;
    return Math.abs(i-col)*100-w.cols[i].water-(w.cols[i+d]?.water ?? 100)*.4;
  };
  return score(-1)>score(1)?-1:1;
}

export function react(w,db,h,event,col=h.col) {
  if (!alive(h) || h.sp!=="human" || (event==="water" && w.kind==="wild")) return;
  const m=h.mem, t=now(w), second=db.config.base_scale/60;
  if (["swim","fleeing_bees"].includes(h.state)) return;
  let state=event, emote="question", duration=2.5;
  if (event==="water") {
    const day=Math.floor(t/1440);
    if (day!==m.wetDay) { m.wetDay=day; m.wetPenalty=0; }
    m.hits=t-m.lastWet<=20*second ? m.hits+1 : 1;
    m.lastWet=t;
    if (m.hits>=3 && m.wetPenalty<5) {
      m.wetPenalty++;
      m.mood=Math.max(0,(m.mood??100)-1);
    }
    state=m.hits>1?"cover_head":"startled";
    emote=m.hits>1?"sweat":"alert";
    duration=m.hits>1?4:1.5;
  } else if (event==="look") {
    if (w.kind!=="model" && ["shy","sleep","walk_home","cover_head"].includes(h.state)) return;
    emote=h.seed%2?"note":"question";
  }
  if (w.kind==="model" && event==="water") {
    state="cover_head"; emote="sweat"; duration=4;
  }
  const events=w.reactions??=[];
  const prior=events.find(r=>r.uid===h.uid);
  const r={uid:h.uid,event,col,at:t,until:t+duration*second,second,previous:prior?.previous??h.state};
  if (prior) events.splice(events.indexOf(prior),1);
  events.push(r);
  if (w.kind==="model") {
    const [x,y]=deskPosition(w,h);
    r.route=prior?prior.route:m.route;
    r.emote=prior?prior.emote:m.emote;
    const dir=x>350?-1:x<80?1:x<col?-1:1;
    m.route={x,y,tx:x+(event==="water"?dir*55:0),ty:y,since:t,arrive:t+second*1.7,flip:event==="water" && dir<0};
  }
  h.state=state;
  m.emote=emote;
  if (w.kind==="model") return;
  if (state==="cover_head") {
    r.dir=fleeDir(w,h,col);
    walkTo(w,h,h.col+r.dir);
  }
}

export function updateReactions(w,t) {
  if (!w.reactions?.length) return;
  w.reactions=w.reactions.filter(r=>{
    const h=(w.crew??w.entities).find(e=>e.uid===r.uid && alive(e));
    if (!h) return false;
    const age=(t-r.at)/r.second;
    if (r.dir && age>=.9 && !r.ran) { walkTo(w,h,h.col+r.dir); r.ran=true; }
    if ((r.dir || w.kind==="model" && r.event==="water") && age>=2) h.state="shake";
    if (t<r.until) return true;
    h.state=r.previous;
    delete h.mem.emote;
    if (w.kind==="model") {
      const [x,y]=deskPosition(w,h,r.until);
      const dest=r.route??{tx:x,ty:y};
      h.mem.route={...dest,x,y,since:r.until,arrive:r.until+2};
      if (r.emote) h.mem.emote=r.emote;
    }
    return false;
  });
}

function ponds(w) {
  const pools=new Set(w.weather?.pools);
  if (w.kind!=="jar") for (const e of w.entities) if (e.sp==="puddle" && alive(e)) pools.add(e.col);
  w.cols.forEach((_,i)=>{ if (depth(w,i)>6) pools.add(i); });
  return [...pools];
}
const nearest = (h,items) => items.sort((a,b)=>Math.abs(a.col-h.col)-Math.abs(b.col-h.col))[0];
function start(w,h,state,minutes,params={}) {
  h.state=state;
  h.mem.fun={state,since:w.time,until:w.time+minutes,...params};
}

function choose(w,db,h,night) {
  const duration=rngInt(w,2,9)*10;
  if (night) {
    if (w.time%1440<18*60 || w.time%1440>=22*60 || !rngChance(w,.09)) return;
    return start(w,h,"stars",duration);
  }
  if (w.env.sunLight>db.config.jar.sun.light*.45 && rngChance(w,.14))
    return start(w,h,"stretch",20);
  const near=w.entities.filter(e=>alive(e) && Math.abs(e.col-h.col)<=5);
  const hive=nearest(h,near.filter(e=>e.sp==="beehive"));
  const tree=nearest(h,near.filter(e=>e.sp==="tree" && ["young","mature"].includes(db.species.tree.stages[e.stage].stage)));
  const bug=nearest(h,near.filter(e=>["ladybug","firefly","butterfly"].includes(e.sp) && e.stage===db.species[e.sp].stageIndex.adult));
  const other=nearest(h,near.filter(e=>e!==h && e.sp==="human" && !e.flags.starving && !e.mem.fun &&
    !e.mem.traveler && (e.mem.mood??100)>=55 && !w.reactions?.some(r=>r.uid===e.uid) &&
    ["idle","play","wander","sit","tag"].includes(e.state)));
  const pools=ponds(w);
  const shore=nearest(h,pools.flatMap(pool=>[pool-1,pool+1].filter(i=>w.cols[i] && !pools.includes(i) && !depth(w,i) && Math.abs(i-h.col)<=4)
    .map(col=>({col,pool}))));
  if (hive && rngChance(w,.075)) return start(w,h,"poke_hive",Math.max(20,10*Math.abs(hive.col-h.col)+20),{target:hive.uid});
  const options=[["sit",{}]];
  if (tree) options.push(["climb",{target:tree.uid}]);
  if (bug) options.push(["chase_bug",{target:bug.uid}]);
  if (shore) options.push(["play_water",shore]);
  if (other) options.push(["tag",{target:other.uid}]);
  const [state,params]=options[rngInt(w,0,options.length-1)];
  if (state==="tag") start(w,other,state,duration,{target:h.uid});
  const destination=state==="climb"?tree.col:state==="play_water"?shore.col:h.col;
  const travel=10*Math.abs(destination-h.col);
  start(w,h,state,Math.min(90,Math.max(duration,travel+20)),params);
}

// 工作、睡眠可打斷一般遊戲，遭蜂群追趕時先逃到安全處。
export function pastime(w,db,h,free) {
  const m=h.mem;
  if (w.reactions?.some(r=>r.uid===h.uid)) return true;
  delete m.emote;
  let a=m.fun;
  const night=w.env.light<3;
  if (a?.state==="poke_hive" && a.touched && w.time>=a.until) {
    const pool=ponds(w).filter(i=>Math.abs(i-h.col)<=5).sort((x,y)=>Math.abs(x-h.col)-Math.abs(y-h.col))[0];
    const dir=fleeDir(w,h,h.col);
    start(w,h,"fleeing_bees",60,{pool,dir});
    if (pool==null) walkTo(w,h,h.col+dir);
    else if (Math.abs(pool-h.col)>1) walkTo(w,h,pool);
    m.mood=Math.max(0,(m.mood??100)-2);
    return true;
  }
  if (a?.state==="fleeing_bees" && w.time<a.until) {
    if (a.pool!=null && ponds(w).includes(a.pool)) {
      if (Math.abs(a.pool-h.col)<=1) {
        const bank=h.col;
        h.col=a.pool;
        start(w,h,"swim",30,{bank});
      } else walkTo(w,h,a.pool);
    } else walkTo(w,h,h.col+a.dir);
    return true;
  }
  if (a?.state==="swim") {
    if (w.time<a.until && ponds(w).includes(h.col)) return true;
    const pool=h.col;
    h.col=a.bank;
    start(w,h,"dripping",30,{pool});
    a=m.fun;
  }
  if (a?.state==="dripping" && w.time<a.until) {
    m.emote=w.time-a.since>=20?"note":"sweat";
    return true;
  }
  if (!free || h.flags.starving || (m.mood??100)<55 || h.flags.sick || h.flags.breathless) {
    delete m.fun;
    return false;
  }
  if (a && (w.time>=a.until || night!==(a.state==="stars"))) {
    delete m.fun;
    return false;
  }
  if (!a) {
    if (!rngChance(w,night?1:.38)) return false;
    choose(w,db,h,night);
    a=m.fun;
    if (!a) return false;
  }
  const target=a.target && w.entities.find(e=>e.uid===a.target && alive(e));
  if (a.target && !target) { delete m.fun; return false; }
  h.state=a.state;
  switch (a.state) {
    case "stars": m.emote="star"; break;
    case "climb":
    case "poke_hive":
      if (walkTo(w,h,target.col)) {
        a.arrived??=w.time;
        if (a.state==="poke_hive") a.touched=true;
      }
      break;
    case "play_water":
      if (!ponds(w).includes(a.pool)) {delete m.fun;return false}
      a.ready=walkTo(w,h,a.col); break;
    case "chase_bug":
      a.pounce=walkTo(w,h,target.col);
      if (a.pounce && rngChance(w,.35)) m.emote="note";
      break;
    case "tag": {
      const it=(h.uid<target.uid)!==!!(Math.floor((w.time-a.since)/20)%2);
      const dir=Math.sign(h.col-target.col)||1;
      const hiding=!it && w.entities.some(e=>e.col===h.col && alive(e) && (e.sp==="tree" || e.state==="done"));
      a.hiding=hiding && (w.time-a.since)%20===0;
      if (!a.hiding) walkTo(w,h,it?target.col:h.col+dir);
      m.emote="note";
      break;
    }
  }
  return true;
}

const NAMES = ["小米", "阿土", "小葉", "阿石", "小禾", "阿木", "小露", "阿岩", "小苗", "阿谷", "小溪", "阿樹", "小晴", "阿風", "小穗", "阿林"];
export const personName = (ent) => NAMES[ent.seed % NAMES.length] + (ent.uid % 7 ? "" : "二");

// 工匠的路徑與村莊欄位分開保存，換工作時從上一段路徑接續。
export function deskPosition(w,h,at=now(w)) {
  const route=h.mem.route;
  if (!route) return [101+112*w.crew.indexOf(h),551];
  const {x,y,tx,ty,since,arrive}=route;
  const f=Math.min(1,Math.max(0,(at-since)/Math.max(.01,arrive-since)));
  return [Math.round(x+(tx-x)*f),Math.round(y+(ty-y)*f)];
}

export function assignDesk(w,h,state,tx,ty,flip=false,emote) {
  const m=h.mem, old=m.route;
  if (w.reactions?.some(r=>r.uid===h.uid)) return;
  if (!old || old.tx!==tx || old.ty!==ty) {
    const [x,y]=deskPosition(w,h,w.time);
    m.route={x,y,tx,ty,since:w.time,arrive:w.time+Math.min(9,Math.hypot(tx-x,ty-y)/34)};
  }
  m.route.flip=flip;
  h.state=state;
  if (emote) m.emote=emote;
  else delete m.emote;
}

// 兩人的活動共用起訖時間；任一人被叫去工作，另一人也重新選擇。
export function deskPastime(w,free,night) {
  const spots={can:[267,468],nap:[385,541],balance:[132,589],peek:[194,448]};
  const ready=free.filter(h=>!w.reactions?.some(r=>r.uid===h.uid));
  for (const h of ready) {
    const a=h.mem.fun;
    if (a && (a.until<=w.time || !!a.night!==night || a.partner && !ready.some(k=>k.uid===a.partner && k.mem.fun?.partner===h.uid)))
      delete h.mem.fun;
  }
  for (const h of ready) {
    const i=w.crew.indexOf(h);
    if (!h.mem.fun) {
      let duration=rngInt(w,3,8)*10;
      if (night) {
        const stars=w.time%1440>=1080 && w.time%1440<1320 && (i+Math.floor(w.time/1440))%2===0;
        if (stars) duration=Math.min(duration,1320-w.time);
        start(w,h,stars?"stars":"sleep",duration,{night,spot:[95+116*i,560]});
      } else {
        const friend=ready.find(k=>k!==h && !k.mem.fun);
        const options=Object.keys(spots).filter(s=>!ready.some(k=>k.mem.fun?.state===s));
        if (friend) options.push("chat","chips");
        const state=options[rngInt(w,0,options.length-1)];
        if (spots[state]) start(w,h,state,duration,{spot:spots[state]});
        else {
          const gap=state==="chips"?64:32;
          start(w,h,state,duration,{partner:friend.uid,spot:[191-gap/2,476]});
          start(w,friend,state,duration,{partner:h.uid,spot:[191+gap/2,476],flip:true});
        }
      }
    }
    const {state,spot,flip,since}=h.mem.fun;
    const x=state==="balance"?spot[0]+Math.round(130*(1-Math.cos((w.time-since)*Math.PI/30))/2):spot[0];
    assignDesk(w,h,state,x,spot[1],flip || state==="nap",({stars:"star",chat:"note",peek:"question"})[state]);
  }
}
