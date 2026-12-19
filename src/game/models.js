// 模型瓶只有時鐘、合約和工程。借來的居民保留原本的編號、外觀、年齡與熟練度。
import { seedFrom } from "../sim/rng.js";
import { assignDesk, deskPastime, personName } from "../sim/people.js";
import { stepDesk } from "./desk.js";
import { SAVE_VERSION } from "../sim/world.js";
import { ensureDiorama, stepSites, nextSite, siteSteps } from "./diorama.js";

export function makeModel(seed,clock) {
  return ensureDiorama({version:SAVE_VERSION,kind:"model",seed:String(seed),desk:[],rng:seedFrom(seed+":desk"),started:clock.time,
    time:clock.time,pendingMin:clock.pendingMin,crew:[],project:null,
    entities:[],log:[],logSeq:0,toasts:[],discovered:{species:{},events:{}}});
}

export const available = w => w.entities.filter(e=>e.sp==="human" && e.stage===1 &&
  !e.removed && !e.dead && !e.mem.traveler && !e.flags.sick);
export const resting = w => w.time%1440<360 || w.time%1440>=1080;
export const speed = h => 1+Math.min(1,(h.skill??0)*.03);
export const priceOf = (kit,quality) => Math.round(kit.value*(.5+quality/100));
export const plantable = e => !e.dead && !e.removed && ["moss","wildflower"].includes(e.sp);

function record(w,text) {
  w.log.push({seq:++w.logSeq,t:w.time,ev:"model",text});
  if (w.log.length>80) w.log.shift();
  w.toasts.push({text});
}

export function hire(game,db,uid) {
  const {wild,jar:w,player:p}=game;
  if (w.kind!=="model" || w.crew.length>=3) return "每個模型瓶最多雇用 3 人。";
  if (p.coins<db.models.contract) return "簽約金不足。";
  const h=available(wild).find(e=>e.uid===uid);
  if (!h) return "這位居民目前無法接案。";
  wild.entities.splice(wild.entities.indexOf(h),1);
  if (wild.reactions) wild.reactions=wild.reactions.filter(r=>r.uid!==uid);
  wild.onContract=(wild.onContract??0)+1;
  p.coins-=db.models.contract;
  delete h.mem.fun;
  delete h.mem.emote;
  h.skill??=0;
  h.mem.mood??=90;
  h.state="idle";
  h.payAt=w.time+1440;
  w.crew.push(h);
  return "";
}

export function dismiss(game,uid,w=game.jar) {
  const i=w.crew?.findIndex(h=>h.uid===uid);
  if (!(i>=0)) return false;
  const [h]=w.crew.splice(i,1);
  delete h.payAt;
  delete h.mem.route;
  delete h.mem.fun;
  delete h.mem.emote;
  if (w.reactions) w.reactions=w.reactions.filter(r=>r.uid!==uid);
  h.state="idle";
  game.wild.entities.push(h);
  game.wild.onContract--;
  w.unpaid=w.crew.some(e=>w.time>=e.payAt);
  return true;
}

export function beginModel(game,db,id,fine=false) {
  const {jar:w,player:p}=game;
  if (w.kind!=="model" || w.project || !db.kits[id] || !p.modelPlans.includes(id)) return false;
  w.project={id,fine,index:0,work:0,phase:"craft",rush:false,rushed:false,skillSum:0,skillCount:0};
  return true;
}

export function addGarden(game,e) {
  const a=game.jar.project,i=game.box.indexOf(e);
  if (a?.id!=="model_house" || a.plant || a.phase==="finish" || i<0 || !plantable(e)) return false;
  a.plant=e.sp;
  game.box.splice(i,1);
  return true;
}

export function materialFor(part,bag,fine) {
  const n=fine?2:1;
  return [part.material,...(part.alternatives??[])].find(k=>bag[k]>=n);
}

export function modelReport(w,db) {
  const a=w.project,kit=db.kits[a?.id];
  if (!kit) {
    // 造景：顯示目前施工中的建築
    const s=w.kind==="model"?nextSite(ensureDiorama(w)):null;
    if (!s) return {score:0,sellable:false,status:w.sites?.length?"造景完成，可以估價或再蓋":"堆土、倒水、放裝飾，再選藍圖決定位置和大小",quality:0};
    const steps=siteSteps(db,s),b=w.build?.site===s.uid?w.build:null;
    const status=w.unpaid?"工資不足，暫停施工":!w.crew.length?"等待雇用工匠":resting(w)?"夜間休息":w.desk?.length?"桌上加工":
      b?.phase==="insert"?"長鑷子送入":b?.phase==="basket"?"吊籃定位":w.siteMissing?"缺少"+(db.blueprints.materials[w.siteMissing]?.name??"材料"):"製作中";
    return {score:0,sellable:false,status,quality:0,site:s,siteName:db.plans[s.id].name,progress:(s.index+(b?.work&&steps[s.index]?b.work/steps[s.index].hours:0))/steps.length,stepText:s.index+"/"+steps.length};
  }
  const part=kit.parts[a.index];
  const avg=a.skillCount?a.skillSum/a.skillCount:w.crew.reduce((s,h)=>s+h.skill,0)/Math.max(1,w.crew.length);
  const skill=Math.min(25,Math.round(avg*1.5)), grade=a.fine?15:0, garden=a.plant?10:0, rush=a.rushed?-15:0;
  const pigment=a.pigment?5:0,silk=a.silk?5:0;
  const quality=Math.min(100,55+skill+grade+garden+rush+pigment+silk);
  const status=a.phase==="finish"?"最後調整":w.unpaid?"工資不足，暫停施工":!w.crew.length?"等待雇用工匠":
    resting(w)?"夜間休息":w.desk?.length?"桌上加工":a.phase==="insert"?"長鑷子送入":a.phase==="basket"?"吊籃定位":a.missing?"等待材料":"製作中";
  return {score:priceOf(kit,quality),quality,sellable:false,status,kit,part,
    lines:[["基本品質",55],["熟練度",skill],["精選材料",grade],["花園植物",garden],["花朵顏料",pigment],["蜘蛛絲",silk],["趕工",rush]]};
}

export function sellExhibit(game,db,id,confirmed=false) {
  const p=game.player,i=p.exhibits.findIndex(e=>e.id===id);
  if (!confirmed || i<0) return false;
  const [e]=p.exhibits.splice(i,1);
  p.coins+=priceOf(db.kits[e.model],e.quality);
  return true;
}

function complete(game,db,w) {
  const {kit,quality}=modelReport(w,db),p=game.player;
  const day=Math.floor(w.time/1440)+1;
  p.exhibits.push({id:++p.serial,model:kit.id,quality,date:"第 "+day+" 天",thumbnail:"icon."+kit.id,plant:w.project.plant??null,
    pigment:w.project.pigment??null,silk:!!w.project.silk,artisans:w.project.contributors?Object.values(w.project.contributors):w.crew.map(personName)});
  p.madeModel=true;
  record(w,kit.name+"完成！品質 "+quality+"，工匠已回村。");
  for (const h of [...w.crew]) dismiss(game,h.uid,w);
  w.project=null;
}

// 與野外同一步結算。停工時只補收當期工資，避免離線期間累積無法償還的欠薪。
export function stepModel(game,db,w) {
  ensureDiorama(w);
  const {player:p}=game, a=w.project, crew=w.crew;
  if (a?.phase==="finish") return complete(game,db,w);
  const due=crew.filter(h=>w.time>=h.payAt);
  const wages=due.length*db.models.wage;
  if (wages>p.coins) {
    if (!w.unpaid) record(w,"工資不足，補足 "+wages+" 金幣後自動復工。");
    w.unpaid=true;
    deskPastime(w,crew,resting(w));
    return;
  }
  w.unpaid=false;
  p.coins-=wages;
  for (const h of due) h.payAt=w.time+1440;
  if (!crew.length) return;
  if (resting(w)) return deskPastime(w,crew,true);
  if (w.desk.length) return stepDesk(game,db,w,record);
  if (!a) {
    if (stepSites(game,db,w,crew,assignDesk)) return; // 造景裡排隊的建築
    return deskPastime(w,crew,false);
  }
  const kit=db.kits[a.id],part=kit.parts[a.index];
  if (a.phase==="insert") { a.phase="basket"; return; }
  if (a.phase==="basket") {
    for (const h of crew) {
      a.skillSum+=++h.skill;
      a.skillCount++;
    }
    a.index++;
    a.work=0;
    delete a.material;
    a.phase=a.index===kit.parts.length?"finish":"craft";
    return;
  }
  if (!a.work && part.material!=="plant") {
    const id=part.id==="ropes" && p.bag.silk>0?"silk":materialFor(part,p.bag,a.fine);
    a.missing=!id;
    if (!id) return deskPastime(w,crew,false);
    a.material=id;
    if (id==="silk") a.silk=true;
    p.bag[id]-=a.fine && id!=="silk"?2:1;
  }
  // 只有實際加工過零件才署名，解約後仍保留原貢獻者。
  a.contributors??={};
  for (const [i,h] of crew.entries()) {
    a.contributors[h.uid]=personName(h);
    delete h.mem.fun;
    const task=i===0?part.action:part.action==="saw"?"plane":part.action==="sew"?"sew":"paint";
    assignDesk(w,h,task,[101,214,335][i],[551,566,543][i],i===2);
  }
  if (a.rush) a.rushed=true;
  a.work+=crew.reduce((s,h)=>s+speed(h),0)*db.config.step_minutes/60*(a.rush?1.6:1);
  if (a.work>=part.hours-1e-8) {
    a.work=part.hours;
    a.phase="insert";
  }
}
