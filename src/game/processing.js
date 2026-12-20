import { detach } from "../sim/wild.js";
import { walkTo } from "../sim/people.js";
import { colX, reachable } from "./diorama.js";

export const pigments=["rose","gold","lilac","cream"];
export const dyeNames={rose:"朱紅",gold:"金黃",lilac:"靛藍",cream:"珍珠白"};
export const flowerColor=e=>pigments[e.seed%4];

export function recipeFor(db,e) {
  const rules=db.models.process,sp=db.species[e.sp];
  if (e.sp==="tree" && (e.dead || e.stage===sp.stageIndex.withered)) return "twig";
  if (e.sp==="leaf_litter" || e.sp==="stone") return e.sp;
  if (e.dead || e.sp==="wildflower" && e.stage!==sp.stageIndex.bloom) return "other";
  if (Object.hasOwn(rules,e.sp)) return e.sp;
  return rules.bug.species.includes(e.sp)?"bug":"other";
}

export function materialName(db,key) {
  return key.startsWith("dye_") ? dyeNames[key.slice(4)]+"顏料" :
    key==="silk" ? "蜘蛛絲" : db.blueprints.materials[key]?.name ?? db.species[key]?.name ?? key;
}

// 賣出時，還沒研究完的活物也要依配方放生或退回，不發放未完成的產物。
export function releaseJob(game,db,job) {
  const {ent:e}=job, {wild}=game,rule=db.models.process[job.recipe];
  let message="";
  if (rule.return) {
    game.box.push(e);
    message+="研究完了，已退回採集盒。";
  }
  if (rule.release) {
    detach(e);
    e.uid=wild.nextUid++;
    e.origin="nature";
    e.col=Math.min(wild.cols.length-1,Math.max(0,e.col));
    if (db.species[e.sp].archetype==="burrower") e.state="exposed";
    wild.entities.push(e);
    message+="已放回野外。";
  }
  return message;
}

function result(game,w,job,rule,db) {
  const {ent:e}=job;
  let message=db.species[e.sp].name+" · "+releaseJob(game,db,job);
  if (rule.mood) {
    for (const h of w.entities) h.mem.mood=Math.min(100,h.mem.mood+rule.mood);
    message+="小小人心情變好了！";
  }
  if (rule.product) {
    const key=rule.product==="pigment"?"dye_"+flowerColor(e):rule.product==="garden"?e.sp:rule.product;
    w.store[key]=(w.store[key]??0)+rule.count;
    w.storeCol=job.col;
    message+=materialName(db,key)+" ×"+rule.count+" 已放入瓶內庫存。";
  }
  if (w.log.length>=80) w.log.shift();
  w.log.push({seq:++w.logSeq,t:w.time,ev:"model",text:message});
  w.toasts.push({text:message});
}

// 一次圍看一樣物件。由最先抵達的人主手加工，其他居民靠近觀察，不重複計時。
export function processJobs(game,db,w,people) {
  for (const job of w.jobs) {
    const group=people.filter(h=>reachable(w,h.col,job.col));
    if (!group.length) continue;
    const rule=db.models.process[job.recipe];
    const lead=group.find(h=>h.uid===job.lead) ?? group.sort((a,b)=>Math.abs(a.col-job.col)-Math.abs(b.col-job.col))[0];
    job.lead=lead.uid;
    const working=lead.col===job.col;
    if (working) job.minutes+=db.config.step_minutes;
    for (const [i,h] of group.entries()) {
      delete h.mem.fun;
      const near=job.col+(i%2?1:-1);
      const to=h!==lead && reachable(w,h.col,near)?near:job.col;
      if (h.col!==to) { h.state="walk"; walkTo(w,h,to); continue; }
      h.state=h===lead && job.minutes>30?rule.action:job.minutes===20?"inspect":"study";
      h.mem.faceLeft=colX(h.col)>job.x;
      if (job.minutes<=30) h.mem.emote=job.minutes===30?"alert":"question";
    }
    if (job.minutes>=rule.minutes) {
      result(game,w,job,rule,db);
      w.jobs.splice(w.jobs.indexOf(job),1);
      lead.mem.emote="note";
    }
    return group;
  }
  return [];
}
