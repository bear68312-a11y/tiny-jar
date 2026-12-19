import { assignDesk, deskPastime, deskPosition, react } from "../sim/people.js";
import { detach } from "../sim/wild.js";

export const pigments=["rose","gold","lilac","cream"];
export const dyeNames={rose:"朱紅",gold:"金黃",lilac:"靛藍",cream:"珍珠白"};
export const flowerColor=e=>pigments[e.seed%4];
export const onDesk=(x,y)=>x>=0 && x<432 && y>=422 && y<=625;

export function recipeFor(db,e) {
  const rules=db.models.process,sp=db.species[e.sp];
  if (e.sp==="tree" && (e.dead || e.stage===sp.stageIndex.withered)) return "twig";
  if (e.sp==="leaf_litter" || e.sp==="stone") return e.sp;
  if (e.dead || e.sp==="wildflower" && e.stage!==sp.stageIndex.bloom) return "other";
  if (Object.hasOwn(rules,e.sp)) return e.sp;
  return rules.bug.species.includes(e.sp)?"bug":"other";
}

export function placeOnDesk(game,db,ent,x,y) {
  const {jar:w,box}=game,i=box.indexOf(ent);
  if (w.kind!=="model" || i<0 || !onDesk(x,y) || w.desk.length>=3) return false;
  // 切割墊上保留手臂與工具的空間。兩次點在同一處時移到最近的空位。
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,Math.round(v)));
  const u=clamp(x,77,350),v=clamp(y,514,579);
  const slots=[[u,v],...[77,214,351].flatMap(a=>[516,575].map(b=>[a,b]))];
  const dist=([a,b])=>Math.hypot(a-u,b-v);
  const [px,py]=slots.sort((a,b)=>dist(a)-dist(b)).find(([a,b])=>w.desk.every(j=>Math.abs(a-j.x)>=68 || Math.abs(b-j.y)>=54));
  w.desk.push({ent,x:px,y:py,recipe:recipeFor(db,ent),minutes:0});
  box.splice(i,1);
  return true;
}

export function waterDesk(w,db,x,y) {
  if (w.kind!=="model" || !onDesk(x,y)) return false;
  w.splash={x:Math.round(x),y:Math.round(y),at:w.time+w.pendingMin};
  for (const h of w.crew) react(w,db,h,"water",x);
  return true;
}

export function useSpecial(game,key) {
  const {jar:{project:a},player:{bag}}=game;
  if (!a || a.phase==="finish" || !(bag[key]>0)) return false;
  const color=key.slice(4);
  if (key.startsWith("dye_") && pigments.includes(color) && !a.pigment) a.pigment=color;
  else if (["grass","moss"].includes(key) && !a.plant) a.plant=key;
  else return false;
  bag[key]--;
  return true;
}

function result(game,w,job,rule,db,record) {
  const {ent:e}=job,{wild,player:{bag}}=game;
  let message=db.species[e.sp].name+" · ";
  if (rule.return) {
    game.box.push(e);
    message+="研究完了，已退回採集盒。";
  }
  if (rule.release) {
    // 放生原個體。野外可能已補滿族群，不能套用瓶子放置上限而弄丟牠。
    detach(e);
    e.uid=wild.nextUid++;
    e.origin="nature";
    e.col=Math.min(wild.cols.length-1,Math.max(0,e.col));
    if (db.species[e.sp].archetype==="burrower") e.state="exposed";
    wild.entities.push(e);
    message+="已放回野外。";
  }
  if (rule.mood) {
    for (const h of w.crew) h.mem.mood=Math.min(100,(h.mem.mood??100-rule.mood)+rule.mood);
    message+="工匠心情變好了！";
  }
  if (rule.product) {
    const key=rule.product==="pigment"?"dye_"+flowerColor(e):rule.product==="garden"?e.sp:rule.product;
    bag[key]=(bag[key]??0)+rule.count;
    const applied=useSpecial({...game,jar:w},key);
    const label=key.startsWith("dye_")?dyeNames[flowerColor(e)]+"花朵顏料":
      key==="silk"?"蜘蛛絲繩索":db.blueprints.materials[key]?.name??"花園植物";
    message+=label+" ×"+rule.count+(applied?" 已用於模型！":" 已放入背包。");
  }
  record(w,message);
}

// 依距離分派主手，研究時其他人也會圍過來。加工優先於模型，避免同一人重複計工。
export function stepDesk(game,db,w,record) {
  const free=[...w.crew],done=[];
  let gathering;
  for (const job of w.desk) {
    if (!free.length) break;
    const rule=db.models.process[job.recipe];
    const distance=h=>{
      const [x,y]=deskPosition(w,h,w.time);
      return Math.hypot(job.x-x,job.y-y);
    };
    const h=free.find(k=>k.uid===job.lead)??free.sort((a,b)=>distance(a)-distance(b))[0];
    free.splice(free.indexOf(h),1);
    job.lead=h.uid;
    job.minutes+=db.config.step_minutes;
    const m=job.minutes,flip=job.x>300;
    delete h.mem.fun;
    assignDesk(w,h,m===20?"inspect":m<=30?"study":rule.action,job.x+(flip?17:-17),job.y,flip,m===10?"question":m===30?"alert":null);
    if (m<=30) gathering??=job;
    if (m>=rule.minutes) {
      result(game,w,job,rule,db,record);
      done.push(job);
      assignDesk(w,h,"idle",h.mem.route.tx,h.mem.route.ty,flip,"note");
    }
  }
  if (gathering) for (const [i,h] of free.entries()) {
    delete h.mem.fun;
    const {x,y,minutes}=gathering;
    assignDesk(w,h,"study",i?x:x+(x>300?-20:20),y-(i?22:4),x<=300,minutes===30?"alert":"question");
  }
  w.desk=w.desk.filter(j=>!done.includes(j));
  if (!gathering) deskPastime(w,free,false);
}
