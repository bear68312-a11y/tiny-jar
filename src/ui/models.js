import { galleryView,paintSwap } from "../render/gallery.js";
import { modelPicture } from "../render/models.js";
import { askConfirm } from "./confirm.js";
import { iconCanvas } from "../render/icons.js";
import { dyeNames,materialName } from "../game/processing.js";
import { exhibitPrice,sellExhibit,SHELF_LIMIT } from "../game/models.js";
import { displayModel,restoreExhibit,quote,sell,deliver } from "../game/core.js";

export function modelPanels({game,db,body,save,refresh,activate,toast,busy,node,button}) {
  const p=game.player;
  const action=(text,fn,disabled)=>button(text,()=>{if (!busy()) return fn();},disabled);
  function picture(scene) {
    const {rgba,thumbnail}=modelPicture(scene,db);
    const canvas=node("canvas");
    canvas.width=432; canvas.height=320;
    const ctx=canvas.getContext("2d");
    ctx.putImageData(new ImageData(rgba,432,320),0,0);
    ctx.globalCompositeOperation="destination-over";
    const bg=ctx.createLinearGradient(0,0,0,320);
    bg.addColorStop(0,"#31304b"); bg.addColorStop(1,"#75454a");
    ctx.fillStyle=bg;ctx.fillRect(0,0,432,320);
    return {canvas,thumbnail};
  }

  // 只有開著的庫存與估價需要跟著固定步更新。輸入作品名稱時不更換焦點。
  let panel;
  function sync() {
    if (!panel || !panel.heading.isConnected || body.closest("[hidden]") || body.querySelector(":active")) return;
    const w=game.jar;
    if (panel.w!==w || panel.time===w.time) return;
    const top=body.scrollTop;
    if (panel.name) {
      if (document.activeElement===panel.name) return;
      const name=panel.name.value;
      value(quote(game,db));
      panel.name.value=name;
    } else inventory();
    body.scrollTop=top;
  }

  function inventory() {
    const w=game.jar;
    body.replaceChildren(node("h2","瓶內庫存 · "+w.entities.length+" 位居民"),
      node("p","可從造景工具逐件拖入，或按下方按鈕一次送入背包裡的同種材料。小小人白天先研究採集物，再搬材料施工。","sub"));
    panel={w,time:w.time,heading:body.firstChild};
    const grid=node("div",null,"inventory");
    for (const key of new Set([...Object.keys(db.blueprints.materials),...Object.keys(w.store),...Object.keys(p.bag)])) {
      const n=p.bag[key]??0;
      grid.append(action(materialName(db,key)+" "+(w.store[key]??0)+"　送入 "+n,()=>{
        if (deliver(game,key,n)) {refresh();save();inventory();}
      },!n));
    }
    body.append(grid);
    for (const job of w.jobs) body.append(node("p",db.species[job.ent.sp].name+" · 研究 "+job.minutes+" / "+db.models.process[job.recipe].minutes+" 分"));
    body.append(node("p","精緻帆船會優先用蜘蛛絲綁繩。精緻大型模型可使用一份花朵顏料。","sub"));
    for (const s of w.sites.filter(s=>s.deluxe && !s.pigment)) {
      for (const [color,label] of Object.entries(dyeNames)) {
        const key="dye_"+color;
        if (w.store[key]) body.append(action(db.plans[s.id].name+"染成"+label,()=>{
          if (s.pigment || !w.store[key]) return;
          s.pigment=color; w.store[key]--; refresh();save();inventory();
        }));
      }
    }
  }

  function value(report) {
    const w=game.jar;
    body.replaceChildren(node("h2","造景估價　"+report.score+" 金幣"));
    const name=node("input");name.maxLength=32;name.placeholder="替作品命名（可留空）";
    panel={w,time:w.time,heading:body.firstChild,name};
    const controls=node("div",null,"sale");
    const capture=()=>{
      const {canvas,thumbnail}=picture(w);
      return {photo:canvas.toDataURL("image/png"),thumbnail,name:name.value,date:new Date().toLocaleDateString("zh-TW")};
    };
    const show=action("展示",()=>{
      if (p.exhibits.length>=SHELF_LIMIT) return toast("展示架已滿，請先拿回或賣出一件作品。");
      if (game.jar===w && displayModel(game,db,capture())) {
        activate();toast("作品已放上展示架，換上了新的空模型瓶。");
      }
    },!report.sellable);
    const sale=action("賣出",async()=>{
      const current=quote(game,db);
      if (!await askConfirm("確定以 "+current.score+" 金幣賣出造景與瓶內庫存？居民會回採集盒，滿了就回村。照片會收入作品集。",{ok:"賣出",danger:true})) return;
      if (busy() || game.jar!==w) return;
      if (quote(game,db).score!==current.score) { value(quote(game,db)); return toast("工程進度有變，請確認新估價。"); }
      if (sell(game,db,{...capture(),confirmed:true})) {
        activate();toast("售出獲得 "+current.score+" 金幣，照片已收入作品集。");
      }
    },!report.sellable);
    sale.classList.add("danger");
    controls.append(name,show,sale);
    body.append(controls,node("p",report.sellable?"展示時保留地形、裝飾、工程與庫存。居民回採集盒，滿了就回村。":"先放入裝飾或完成一棟建築。","sub"));
    for (const section of report.sections) {
      const part=node("section",null,"scorePart");
      part.append(node("strong",section.name+"　"+section.total+" 分"));
      for (const [label,n] of section.lines) {
        const line=node("div",label);
        line.append(node("b",(n>=0?"+":"")+n));part.append(line);
      }
      body.append(part);
    }
  }

  const title=e=>e.name??db.kits[e.model].name;
  function exhibits() {
    body.replaceChildren(node("h2","展示架　"+p.exhibits.length+" / "+SHELF_LIMIT));
    if (!p.exhibits.length) body.append(node("p","到模型瓶的「估價」選擇「展示」，就能把造景留在這裡。"));
    for (const e of [...p.exhibits].reverse()) {
      const card=node("button",null,"exhibit");
      card.onclick=()=>exhibit(e);
      const image=e.scene?picture(e.scene).canvas:iconCanvas(e.thumbnail,{swap:paintSwap(e.model,e.pigment)});
      card.append(image,node("strong",title(e)),node("small",e.date+" · "+exhibitPrice(db,e)+" 金"),node("span","放大欣賞　›"));
      body.append(card);
    }
  }

  function exhibit(e) {
    if (busy() || !p.exhibits.includes(e)) return;
    const root=node("section",null,"gallery"),card=node("section",null,"labelCard");
    root.setAttribute("role","dialog");root.setAttribute("aria-modal","true");root.setAttribute("aria-label",title(e));
    const price=exhibitPrice(db,e),canvas=e.scene?picture(e.scene).canvas:node("canvas");
    card.append(node("small","收藏編號　"+String(e.id).padStart(3,"0")+"　 ·　"+e.date),node("h2",title(e)));
    const controls=node("div",null,"galleryActions");
    if (e.scene) {
      card.append(node("strong","估價　"+price+" 金幣"),node("p","建築與工地 "+e.scene.sites.length+" 處 · 裝飾 "+e.scene.decor.length+" 件"));
      const canRestore=node("p","","problem");
      card.append(canRestore);
      controls.append(action("拿回造景",()=>{
        if (!restoreExhibit(game,db,e.id)) {canRestore.textContent="桌上已有四瓶，請先空出一個模型瓶。";return;}
        root.remove();activate();toast("已拿回作品，可以繼續造景。");
      }));
    } else {
      canvas.width=432;canvas.height=300;
      const context=canvas.getContext("2d"),render=galleryView(),image=context.createImageData(432,300);
      const materials=[e.pigment && dyeNames[e.pigment]+"花朵顏料",e.silk && "蜘蛛絲繩索",db.species[e.plant]?.name].filter(Boolean);
      card.append(node("strong","品質　"+e.quality+" / 100"),node("p","工匠　"+(e.artisans?.join("、")||"未記錄")),node("p","特別材料　"+(materials.join("、")||"無")));
      let last=-100;
      function animate(now) {
        if (!root.isConnected) return;
        if (now-last>=80) {image.data.set(render(e,now/1000));context.putImageData(image,0,0);last=now;}
        requestAnimationFrame(animate);
      }
      requestAnimationFrame(animate);
    }
    const close=button("關閉",()=>root.remove());
    controls.append(action("賣出 · "+price+" 金",async()=>{
      if (!await askConfirm("確定以 "+price+" 金幣賣出「"+title(e)+"」？作品將移出展示架，照片收入作品集。",{ok:"賣出",danger:true})) return;
      if (!busy() && sellExhibit(game,db,e.id,true,e.photo||canvas.toDataURL("image/png"))) {
        root.remove();refresh();save();toast("售出獲得 "+price+" 金幣，照片已收入作品集。");
        if (!body.closest("[hidden]")) exhibits();
      }
    }),close);
    root.append(canvas,card,controls);document.getElementById("stage").append(root);close.focus();
  }
  return {inventory,value,exhibits,exhibit,sync};
}
