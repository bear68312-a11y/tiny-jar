import { pigments, dyeNames, useSpecial } from "../game/desk.js";
import { galleryView,paintSwap } from "../render/gallery.js";
import { askConfirm } from "./confirm.js";
import { personName } from "./panels.js";
import { iconCanvas } from "../render/icons.js";
import { materialText } from "../sim/workshop.js";
import { available,hire,dismiss,beginModel,addGarden,plantable,priceOf,sellExhibit,modelReport,speed,materialFor } from "../game/models.js";
import { buy } from "../game/core.js";

export function modelPanels({game,db,body,save,refresh,toast,busy,node,button,row,shop}) {
  const p=game.player;
  let activeTitle,render,stamp;
  const key=()=>[game.jar.time,game.jar.logSeq,p.coins,p.exhibits.length].join("/");
  function header(title,view) {
    render=view;stamp=key();
    activeTitle=node("h2",title);
    body.replaceChildren(activeTitle);
  }
  function sync() {
    if (activeTitle?.isConnected && !body.closest("[hidden]") && stamp!==key() && !body.querySelector(":active")) {
      const top=body.scrollTop;
      render();
      body.scrollTop=top;
    }
  }
  function commit(view) {
    const top=body.scrollTop;
    refresh();save();view();body.scrollTop=top;
  }
  function action(label,fn,disabled=false) {
    return button(label,()=>{if(!busy()) fn()},disabled);
  }
  function crew() {
    const w=game.jar;
    header("雇用工匠　"+w.crew.length+" / 3",crew);
    body.append(node("p","簽約 "+db.models.contract+" 金，每人每滿一天 "+db.models.wage+" 金。每天 6 點至 18 點工作，完工或解約就回村。"));
    body.append(node("p","熟練度每裝一件增加 1，換瓶後仍保留。缺工資時全組停工，補足後自動復工。","sub"));
    const residents=available(game.wild);
    for (const [title,list,working] of [["工作桌",w.crew,true],["村莊",residents,false]]) {
      body.append(node("h4",title+" · "+list.length+" 人"));
      for (const h of list) {
        const due=working?" · "+(w.time>=h.payAt?"等待付薪":"距發薪 "+((h.payAt-w.time)/60).toFixed(1)+" 小時"):"";
        const label=personName(h);
        const btn=working?action("解約",async()=>{
          if (await askConfirm("讓"+label+"回村？已付的簽約金和工資不退還。",{ok:"解約"}) && !busy()) {
            dismiss(game,h.uid);commit(crew);
          }
        }):action("雇用",()=>{
          const error=hire(game,db,h.uid);
          if (error) toast(error);
          commit(crew);
        },w.crew.length>=3 || p.coins<db.models.contract);
        row(body,{id:"human",person:h,name:label,desc:"熟練度 "+(h.skill??0)+" · 效率 "+Math.round(speed(h)*100)+"%"+due},btn);
      }
    }
    body.append(action("工作桌",plans));
  }

  function supplies(a,kit) {
    const missing={},bag={...p.bag},n=a.fine?2:1;
    for (const part of kit.parts.slice(a.index+Number(a.work>0))) {
      if (part.material==="plant" || part.id==="ropes" && bag.silk>0) continue;
      const k=materialFor(part,bag,a.fine)??part.material;
      const left=(bag[k]??0)-n;
      if (left<0) missing[k]=(missing[k]??0)-left;
      bag[k]=Math.max(0,left);
    }
    const cost=Object.entries(missing).reduce((s,[k,v])=>s+v*db.blueprints.materials[k].price,0);
    return {missing,cost};
  }
  function plans() {
    const w=game.jar,a=w.project;
    header("模型工作桌　● "+p.coins,plans);
    body.append(action("雇用工匠 · "+w.crew.length+" / 3",crew),action("展示品 · "+p.exhibits.length,exhibits));
    body.append(node("h4","桌上加工　"+w.desk.length+" / 3"),
      node("p","從採集盒選一樣，再點桌面。工匠會先加工，夜間休息。顏料與植物優先用於製作中的模型，多餘的留在背包。","sub"));
    for (const job of w.desk) body.append(node("p",db.species[job.ent.sp].name+" · "+job.minutes+" / "+db.models.process[job.recipe].minutes+" 分"));
    body.append(node("p","蜘蛛絲 ×"+(p.bag.silk??0)+" · 裝帆船繩索時自動代替布，品質加 5 分。"));
    if (a?.pigment) body.append(node("p",dyeNames[a.pigment]+"花朵顏料 · 品質加 5 分"));
    if (a?.silk) body.append(node("p","已用蜘蛛絲製作繩索 · 品質加 5 分"));
    if (a?.plant && a.id!=="model_house") body.append(node("p","已鋪上草地 · 品質加 10 分"));
    for (const key of [...pigments.map(c=>"dye_"+c),"moss","grass"]) {
      if (!p.bag[key]) continue;
      const dye=key.startsWith("dye_"),label=dye?dyeNames[key.slice(4)]+"顏料":db.species[key].name;
      body.append(action("使用"+label+" ×"+p.bag[key],()=>{useSpecial(game,key);commit(plans)},
        !a || a.phase==="finish" || !!(dye?a.pigment:a.plant)));
    }
    if (!a) {
      body.append(node("p","選一張永久藍圖。開工時逐件從背包扣材料，精選用量加倍，品質加 15 分。","sub"));
      for (const kit of db.models.list) {
        const controls=node("div",null,"rowActions");
        if (p.modelPlans.includes(kit.id)) for (const fine of [false,true]) {
          controls.append(action(fine?"精選開工":"一般開工",()=>{
            if (beginModel(game,db,kit.id,fine)) commit(plans);
          }));
        } else controls.append(action("買藍圖",()=>shop(true,"模型")));
        const needs={};
        for(const part of kit.parts) if(part.material!=="plant") needs[part.material]=(needs[part.material]??0)+1;
        row(body,kit,controls,materialText(db,needs)+(kit.id==="model_house"?" · 可加花或苔蘚":kit.id==="model_ship"?" · 玻璃可換石材":""));
      }
      return;
    }
    const {part,kit,status}=modelReport(w,db);
    body.append(node("h3",kit.name+" · 已裝 "+a.index+" / "+kit.parts.length),
      node("p",status+"　"+(part?part.name+" "+Math.floor(a.work/part.hours*100)+"%":"完成！")));
    const {cost,missing}=supplies(a,kit);
    if(cost) {
      body.append(node("p","尚缺 "+materialText(db,missing),"problem"),action("商店補齊 · "+cost+" 金",()=>{
        if(w.project!==a)return plans();
        const order=supplies(a,kit);
        if(order.cost>p.coins)return toast("金幣不足");
        for(const [k,n] of Object.entries(order.missing))buy(game,db,"mat_"+k,n);
        commit(plans);
      },cost>p.coins));
    }
    body.append(node("p",(a.fine?"精選 · 每件用兩份":"一般 · 每件用一份")+"，每次開工自動從背包領取。"));
    if (a.id==="model_house") {
      body.append(node("p",a.plant?"已種下"+db.species[a.plant].name+"，品質加 10 分。":"可從採集盒放一株花或苔蘚，品質加 10 分。沒有植物會保留空庭院。"));
      if (!a.plant) for (const e of game.box.filter(plantable))
        body.append(action("種下"+db.species[e.sp].name,()=>{addGarden(game,e);commit(plans)}));
    }
    body.append(action(a.rush?"恢復原速":"加快至 1.6 倍",()=>{a.rush=!a.rush;commit(plans)},a.phase==="finish"),
      node("p",a.rushed?"本件已趕工，品質減 15 分。":"一旦趕工，這件作品的品質會減 15 分。","sub"));
    for (const [i,item] of kit.parts.entries()) {
      const b=node("div",null,"scorePart");
      const materials=item.material==="plant"?"花或苔蘚（選配）":[item.material,...item.alternatives??[]].map(k=>db.blueprints.materials[k].name).join("或");
      b.append(node("strong",(i<a.index?"✓ ":i===a.index?"▶ ":"")+item.name),node("div",materials+(item.id==="ropes"?"或蜘蛛絲":"")+" · "+item.hours+" 工時"));
      body.append(b);
    }
  }
  function value(report) {
    const {kit,status,part,lines,score,quality}=report;
    header("模型估價",()=>value(modelReport(game.jar,db)));
    if (!kit) {body.append(node("p",status),action("工作桌",plans));return}
    body.append(node("h3",kit.name+" · 預估 "+score+" 金"),node("p",status+" · "+(part?.name??"完成")+" · 已裝 "+game.jar.project.index+" / "+kit.parts.length));
    for(const [name,n] of lines)body.append(node("div",name+"　"+(n>0?"+":"")+n,"scorePart"));
    body.append(node("p","預估品質 "+quality+" / 100　基本價 "+kit.value+" × "+(.5+quality/100).toFixed(2)),
      node("p","熟練度會隨組裝增加。完工後到展示品清單出售。","sub"),action("展示品",exhibits));
  }
  function exhibits() {
    header("展示品　"+p.exhibits.length+" 件",exhibits);
    if(!p.exhibits.length)body.append(node("p","模型完成後會自動收藏，最近三件會放在房間牆上。"));
    for(const e of [...p.exhibits].reverse()) {
      const kit=db.kits[e.model];
      const card=node("button",null,"exhibit");
      card.onclick=()=>exhibit(e);
      card.append(iconCanvas(e.thumbnail,{swap:paintSwap(e.model,e.pigment)}),node("strong",kit.name),
        node("small",e.date+" · 品質 "+e.quality),node("span","放大欣賞　›"));
      body.append(card);
    }
  }

  function exhibit(e) {
    if (busy() || !p.exhibits.includes(e)) return;
    const kit=db.kits[e.model],price=priceOf(kit,e.quality);
    const root=node("section",null,"gallery"),canvas=node("canvas"),card=node("section",null,"labelCard");
    root.setAttribute("role","dialog");root.setAttribute("aria-modal","true");
    root.setAttribute("aria-label",kit.name);
    canvas.width=432;canvas.height=300;
    const context=canvas.getContext("2d"),render=galleryView(),image=context.createImageData(432,300);
    const materials=[e.pigment && dyeNames[e.pigment]+"花朵顏料",e.silk && "蜘蛛絲繩索",db.species[e.plant]?.name].filter(Boolean);
    card.append(node("small","收藏編號　"+String(e.id).padStart(3,"0")+"　 ·　"+e.date+" 完成"),
      node("h2",kit.name),node("strong","品質　"+e.quality+" / 100"),
      node("p","工匠　"+(e.artisans?.join("、")||"未記錄")),
      node("p","特別材料　"+(materials.join("、")||"無")));
    const controls=node("div",null,"galleryActions");
    const close=button("關閉",()=>root.remove());
    const sell=action("賣出 · "+price+" 金",async()=>{
      if (!await askConfirm("確定以 "+price+" 金幣賣出"+kit.name+"？這件展示品會從收藏和陳列架移除。",{ok:"賣出",danger:true})) return;
      if (!busy() && sellExhibit(game,db,e.id,true)) {
        root.remove();toast("售出獲得 "+price+" 金幣");
        refresh();save();
        if (!body.closest("[hidden]")) exhibits();
      }
    });
    controls.append(sell,close);
    root.append(canvas,card,controls);
    document.getElementById("stage").append(root);
    close.focus();
    let last=-100;
    function animate(now) {
      if (!root.isConnected) return;
      if (now-last>=80) {
        image.data.set(render(e,now/1000));context.putImageData(image,0,0);last=now;
      }
      requestAnimationFrame(animate);
    }
    animate(performance.now());
  }
  return {plans,crew,value,exhibits,exhibit,sync};
}
