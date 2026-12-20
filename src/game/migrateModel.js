import { seedFrom } from "../sim/rng.js";
import { DIO, colAt, colX, ensureDiorama, siteSteps } from "./diorama.js";
import { returnToVillage } from "./models.js";
import { recipeFor } from "./processing.js";

// 舊工程只記了當前零件的實際用料，已組裝的替代料按配方主材料折回。
function refundProject(p,a,db) {
  const kit=db.kits[a.id];
  if (!kit) return;
  const add=(k,n)=>{ p.bag[k]=(p.bag[k]??0)+n; };
  for (const [i,part] of kit.parts.entries()) {
    if (part.material==="plant" || i>a.index || i===a.index && !a.material && !a.work) continue;
    const key=part.id==="ropes" && a.silk?"silk":i===a.index && a.material || part.material;
    add(key,a.fine && key!=="silk"?2:1);
  }
  if (a.pigment) add("dye_"+a.pigment,1);
  if (a.plant) add(a.plant,1);
}

export function migrateModel(game,db,w) {
  const old="crew" in w || "desk" in w || "project" in w || "build" in w;
  ensureDiorama(w);
  w.rng??=seedFrom(w.seed+":model");
  w.pendingMin??=0;
  w.log??=[]; w.logSeq??=0; w.toasts??=[];
  if (old) {
    w.reactions=[];
    for (const h of w.crew??[]) {
      delete h.payAt;
      h.state="idle";
      h.mem={invitedDay:h.mem?.invitedDay};
      h.flags={};
      returnToVillage(game,db,h);
    }
    if (w.project) {
      refundProject(game.player,w.project,db);
      w.toasts.push({text:"舊模型工程已結算，使用過的材料已退回背包。"});
    }
    for (const d of w.decor) d.x=Math.round(Number.isFinite(d.x)?DIO.left+((d.x-52)/274)*(DIO.right-DIO.left):colX(d.col));
    for (const job of w.desk??[]) {
      const col=colAt(job.x??colX(5));
      w.jobs.push({ent:job.ent,col,x:Math.round(colX(col)),minutes:job.minutes??0,recipe:job.recipe??recipeFor(db,job.ent)});
    }
  }
  for (const d of w.decor) w.dioUid=Math.max(w.dioUid,(d.uid??0)+1);
  for (const s of w.sites) {
    const build=w.build?.site===s.uid?w.build:null;
    s.work??=build?.work??0;
    s.skillSum??=0; s.skillCount??=0;
    if (!s.delivered) {
      s.delivered={};
      const add=k=>{ if (k && k!=="plant") s.delivered[k]=(s.delivered[k]??0)+1; };
      for (const step of siteSteps(db,s).slice(0,s.index)) add(step.material);
      if (build?.material) { s.material=build.material; add(s.material); }
    }
    w.dioUid=Math.max(w.dioUid,s.uid+1);
  }
  for (const key of ["crew","project","desk","build","unpaid","rush"]) delete w[key];
}
