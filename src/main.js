// 遊戲進入點：載入資料 → 讀檔或建立新瓶子 → 每幀推進模擬並繪製。
import { react } from "./sim/people.js";
import { onShelf, shelfItem } from "./render/models.js";
import { dyeNames, flowerColor, materialName } from "./game/processing.js";
import { hitSite, siteHeight } from "./render/diorama.js";
import { modelReport, recallPerson } from "./game/models.js";
import { checkAchievements, renderAchievements } from "./game/achievements.js";
import { harvest, harvestLeft, boxUsed, goals, advanceGame, catchUpGame, catalog, checkGoals, collect, deliver, placeFromBox, syncCodex } from "./game/core.js";
import { placePlan, materialText } from "./sim/workshop.js";
import { createWorkshop } from "./ui/workshop.js";
import { pickUp, releaseInto, settleWater, weatherInfo, surfaceVisible, catchChance, civInfo, applyElement, effectiveScale, realMsToGameMin, gameDay, gameHour, offlineGameMinutes, summarize } from "./sim/index.js";
import { renderInfoCard, renderCodex, renderJournal, renderSummary, renderGifts, awayText, spanText } from "./ui/panels.js";
import { createAds } from "./platform/ads.js";
import { scheduleAwayNotifications, cancelAwayNotifications } from "./platform/notify.js";
import { GIFTS, createRewardState, giftsLeft, useGift, pickHint } from "./game/rewards.js";
import { loadDb } from "./platform/data.js";
import { newGame, loadSave, preloadSave, saveHealth, writeSave, writeSaveNow, clearSave, migrate } from "./platform/save.js";
import { createSupply, remaining, consume } from "./platform/supply.js";
import { loadSprites, hasSprite } from "./render/sprites.js";
import { Renderer } from "./render/renderer.js";
import { W, H, TABLE_Y, makeCols } from "./render/layout.js";
import { askConfirm } from "./ui/confirm.js";
import { renderBackup, storageWorks } from "./ui/backup.js";
import { DIO, siteBase, siteSteps, refundFor, shapeTerrain, colAt as dioCol, inBottle, placeSite, siteProblem, siteSpec, sizeRules, removeSite, ensureDiorama } from "./game/diorama.js";
import { createTray } from "./ui/tray.js";
import { WildRenderer } from "./render/wild/index.js";
import { bindCamera, swing } from "./ui/wild.js";
import { iconCanvas } from "./render/icons.js";
import { createCloseup } from "./render/closeup/index.js";
import { createTutorial } from "./game/tutorial.js";
import { createZoom } from "./ui/zoom.js";
import { shareSnapshot } from "./ui/share.js";

const $ = (id) => document.getElementById(id);
const DEV_SPEEDS = [
  { k: 1, label: "1×（1 小時 = 1 天）" },
  { k: 10, label: "×10" },
  { k: 60, label: "×60（1 分鐘 = 1 天）" },
  { k: 600, label: "×600" },
];
const AUTOSAVE_MS = 10000;

async function boot() {
  const bar = $("boot").querySelector("b");
  bar.style.width = "8%";
  const db = await loadDb();
  await loadSprites(undefined, k => { bar.style.width = (20 + 80 * k) + "%"; });
  const lampLabel = document.createTextNode("");
  $("lamp").append(iconCanvas("lamp"), lampLabel);
  await preloadSave(); // 先讀 IndexedDB 和 localStorage，用比較新的那份
  const saved = loadSave(db);
  const game = saved ?? newGame(db, Date.now() % 1e9);
  const {wild,box,meta,player} = game;
  let jar = game.jar;
  const { tools, box_max: limit } = db.wild.capture;
  let outside = meta.scene === "wild", tool = "net", placing = null, dryDecor = false;
  const state = {
    world: jar, jar, wild, box, game,
    supply: saved?.meta?.supply ?? createSupply(),
    dev: { speed: saved?.meta?.devSpeed ?? 1, unlimited: saved?.meta?.unlimited ?? false },
    playSpeed: [1, 2, 4].includes(saved?.meta?.playSpeed) ? saved.meta.playSpeed : 1,
  };
  state.tutorial = createTutorial(db.tutorial.capture, saved?.meta?.tutorial ?? null, !saved);
  state.rewards = createRewardState(saved?.meta?.rewards);
  const ads = createAds();

  const canvas = $("view");
  for (const view of [canvas, $("outdoors")]) { view.width = W; view.height = H; }
  const renderer = new Renderer(canvas, db);
  renderer.exhibits=player.exhibits;
  if (jar.cols) renderer.cols = makeCols(jar.cols.length);
  const camera = new WildRenderer($("outdoors"), db);
  const current = () => outside ? wild : jar;
  const tick = min => advanceGame(game,db,min);
  window.__jar = { state, db, renderer, camera, advance: tick }; // 開發除錯用
  let warned = 0;
  const snapshot = () => ({
    ...game,
    meta: { scene: current().kind, supply: state.supply, devSpeed: state.dev.speed, playSpeed: state.playSpeed, unlimited: state.dev.unlimited, tutorial: state.tutorial.toJSON(), rewards: state.rewards },
  });
  const save = () => {
    if (state.resetting || state.busy) return false;
    const ok = writeSave(snapshot()) && saveHealth().ok;
    // 存檔失敗要讓玩家看得到：每分鐘最多提醒一次，不只提醒一次就算了
    if (!ok && Date.now() - warned > 60000) {
      toast("⚠ 進度沒有存到！請點右上角 💾 複製存檔碼保存，或清出一些瀏覽器空間。");
      warned = Date.now();
    }
    return ok;
  };
  const scaleNow = () => effectiveScale(db, { dev: state.dev.speed, play: state.playSpeed, tutorial: state.tutorial.boost(Date.now()) });

  // ---- 畫面大小：整數倍放大，像素才會清楚 ----
  const stage = $("stage");
  function fit() {
    const dpr = window.devicePixelRatio || 1;
    // 高解析度手機（dpr ≥ 2）直接填滿，像素些微不等寬也看不出來；一般螢幕用整數倍保持清晰
    const exact = Math.min(innerWidth, (innerHeight * W) / H);
    const s = Math.floor(Math.min((innerWidth * dpr) / W, (innerHeight * dpr) / H));
    const cssW = dpr >= 2 || s < 1 ? exact : (W * s) / dpr;
    stage.style.width = cssW + "px";
    stage.style.height = (cssW * H) / W + "px";
    stage.style.fontSize = cssW / 24 + "px";
  }
  addEventListener("resize", fit);
  fit();

  // ---- 素材選單 ----
  const elements = Object.values(db.elements).filter(e => e.kind !== "organism" && e.id !== "sun") /* 陽光改成跟外面天氣自動連動，不再手動放 */
    .concat(catalog(db).材料);
  const trayOpts = {
    tray: $("tray"), ghost: $("ghost"), canvas, elements,
    onSelect: () => { cancelPlacement(); closeCard(); },
    inside: (x,y) => jar.kind==="model" ? inBottle(x,y) : renderer.cols.inside(x,y),
    describe: id => {
      const item = elements.find(e=>e.id===id);
      toast(item.name+" · "+item.desc+(item.key && !player.bag[item.key]?"（商店可購買）":""));
    },
    countOf: (id) => id.startsWith("mat_") ? player.bag[id.slice(4)]??0 : remaining(state.supply, db, id, state.dev.unlimited),
    onHover: (x) => (renderer.hoverX = x),
    onDrop(id, x, y) {
      if (!outside && jar.kind==="model" && !state.busy) return dropOnDiorama(id,x,y);
      if (outside || jar.kind==="model" || state.busy || !elements.some(e => e.id === id)) return false;
      if (id.startsWith("mat_")) {
        const key=id.slice(4);
        if (!deliver(game,key)) {toast("請先備妥建材，並選擇新式瓶子。");return false;}
        toast(db.blueprints.materials[key].name+"已送入，瓶內共 "+jar.civ.store[key]+" 件");
        tray.refresh();save();return true;
      }
      if (remaining(state.supply, db, id, state.dev.unlimited) <= 0) return false;
      const col = renderer.cols.at(x);
      const hint = state.tutorial.validate(id, col, state.world, db);
      if (hint) { toast(hint); return false; }
      const added = applyElement(state.world, db, id, col);
      if (!added) {
        toast({ scoop: "這裡沒有積水可以撈", dig: "這裡沒有土可以挖" }[id] ?? "這裡已經太擠了");
        return false;
      }
      consume(state.supply, db, id, state.dev.unlimited);
      // 水、撈水、堆土、挖土：馬上把積水流好，畫面立刻看得到
      if (["water","scoop","soil","humus","dig"].includes(id)) { settleWater(state.world, db); renderer.waterKick = 1; }
      // 放進來的生物和物件從放下的位置掉落／飛入；泥土、水、陽光播放顆粒動畫
      for (const e of added) renderer.noteDrop(e.uid, Math.min(y, 600));
      if (id === "food") toast("存糧 "+jar.civ.food.toFixed(1)+" 份");
      else if (!added.length || id === "water") renderer.fx.spawn(id, x, Math.max(y, 140), renderer.groundAt);
      tray.refresh();
      save();
      return true;
    },
  };
  const tray = createTray(trayOpts);
  window.__jar.drop = trayOpts.onDrop; // 開發除錯用：__jar.drop("water", x, y)
  tray.refresh();
  window.__jar.tray = tray;

  // ---- 提示：排隊顯示，同時最多兩則；一次湧入太多（快轉、離線回來）就合併 ----
  const toastQueue = [];
  let toastShown = 0;
  function toast(text) {
    if (toastQueue.includes(text)) return; // 同樣的提示已經在排隊，就不要重複疊兩個
    toastQueue.push(text);
    if (toastQueue.length > 4) {
      const extra = toastQueue.splice(3);
      toastQueue.push(`還有 ${extra.length} 個新發現，記錄在圖鑑裡`);
    }
    pumpToasts();
  }
  function pumpToasts() {
    while (toastShown < 2 && toastQueue.length) {
      const div = document.createElement("div");
      div.className = "toast";
      div.textContent = toastQueue.shift();
      $("toasts").append(div);
      toastShown++;
      setTimeout(() => { div.remove(); toastShown--; pumpToasts(); }, 4300);
    }
  }

  // ---- 新手教學的指引泡泡 ----
  const guide = $("guide");
  function showGuide() {
    const s = state.tutorial.step;
    for (const el of $("tray").children) el.classList.toggle("hint", !!s && el.dataset.id === s.highlight);
    if (!s) { guide.hidden = true; return; }
    guide.querySelector(".text").textContent = s.text;
    const btn = guide.querySelector(".go");
    btn.hidden = !s.button;
    btn.textContent = s.button ?? "";
    guide.querySelector(".skip").hidden = !!s.final;
    guide.classList.toggle("final", !!s.final);
    guide.hidden = false;
  }
  guide.querySelector(".go").onclick = () => { state.tutorial.finish(Date.now()); showGuide(); save(); };
  guide.querySelector(".skip").onclick = async () => {
    if (!(await askConfirm("要跳過新手教學嗎？", { ok: "跳過" }))) return;
    state.tutorial.skip(); showGuide(); save();
  };
  showGuide();

  // ---- 點生物看資訊 ----
  const card = $("card");
  const portrait = document.createElement("canvas");
  portrait.width = portrait.height = 96;
  const closeup = createCloseup(db);
  let observed = null;
  function closeCard() {
    card.hidden = true;
    observed = null;
    renderer.selected = null;
  }
  function refreshCard() {
    if (!observed) return;
    if (observed.site) {
      const s=observed.site;
      if (!jar.sites?.includes(s)) return closeCard();
      const key=[s.index,s.material,s.done].join("/");
      if (observed.key!==key) showSite(s);
      return;
    }
    const { ent, caught, detail } = observed;
    if (!caught && (!current().entities.includes(ent) || (outside && !surfaceVisible(wild,db,ent)))) return closeCard();
    renderInfoCard(card,current(),db,ent.uid,{portrait,detail,snapshot:ent});
  }
  function observe(ent, detail = "", caught = false) {
    if (!caught && ent.sp==="human") react(current(),db,ent,"look");
    observed = {ent,detail,caught};
    if (!outside) renderer.selected = ent.uid;
    card.scrollTop = 0;
    refreshCard();
  }
  function showSite(s) {
    closeCard();
    const w=jar;
    observed={site:s,key:[s.index,s.material,s.done].join("/")};
    const title=document.createElement("h3"),desc=document.createElement("p");
    const close=document.createElement("button"),remove=document.createElement("button");
    close.className="close"; close.textContent="✕";
    title.textContent=db.plans[s.id].name+" · "+(s.done?"已完工":"施工 "+s.index+" / "+s.steps);
    const list=amounts=>Object.entries(amounts).map(([key,n])=>materialName(db,key)+" ×"+n).join("、")||"無";
    desc.textContent="已送達 "+list(s.delivered)+"。拆除退回 "+list(refundFor(s))+"。";
    remove.className="chip danger";remove.textContent="拆除";
    remove.onclick=async()=>{
      if (!await askConfirm("確定拆除"+db.plans[s.id].name+"？已送達的每種材料退回一半至瓶內庫存，不足一件捨去。",{ok:"拆除",danger:true})) return;
      if (state.busy || jar!==w || !w.sites.includes(s)) return;
      const refund=list(refundFor(s));
      removeSite(w,s.uid);closeCard();updateHud();save();toast("已拆除，退回材料 "+refund);
    };
    card.replaceChildren(close,title,desc,remove);
    card.hidden=false;
  }
  function guideAction(id) {
    if (state.tutorial.action(id, jar)) showGuide();
  }
  function cancelPlacement() {
    dryDecor=false;
    placing = renderer.plan = renderer.dioGhost = null;
    $("placing").hidden = true;
    $("sizeBar").hidden = true;
    if (!outside && jar.kind==="model" && $("dioDone").hidden) $("modelBar").hidden = false; // 選完位置，回到模型瓶工具列
  }
  // ---- 模型瓶造景：泥土、水、石頭、落葉直接放進橫躺的瓶子 ----
  function dropOnDiorama(id,x,y) {
    if (!inBottle(x,y)) { toast("請放進橫躺的瓶子裡"); return false; }
    const col=dioCol(x);
    if (id.startsWith("mat_")) {
      const key=id.slice(4);
      if (!deliver(game,key,1,col)) return false;
      toast(materialName(db,key)+"已送入，瓶內共 "+jar.store[key]+" 件");
      tray.refresh();save();return true;
    }
    if (["soil","humus","dig","water","scoop"].includes(id)) {
      if (!shapeTerrain(jar,id,col,db)) { toast({dig:"這裡沒有土可以挖",scoop:"這裡沒有水可以撈"}[id]??"這裡已經堆滿了"); return false; }
      save(); return true;
    }
    if (id==="stone" || id==="leaves") {
      if (jar.decor.length>=40) { toast("裝飾最多 40 件。"); return false; }
      ensureDiorama(jar).decor.push({uid:jar.dioUid++,sp:id==="stone"?"stone":"leaf_litter",stage:0,col,x:Math.round(x),seed:jar.dioUid*7});
      save(); return true;
    }
    toast("模型瓶裡可以用：泥土、腐葉土、挖土、積水、撈水、小石頭、落葉。植物和其他東西從採集盒放進來。");
    return false;
  }
  // ---- 選藍圖後調整大小、選位置 ----
  function paintSizeBar() {
    const id=placing.plan, r=sizeRules(db,id), s=placing.size, b=db.plans[id];
    const spec=siteSpec(db,id,s);
    const col=spec.deluxe?0:placing.col;
    let err=col==null?"點瓶子裡選位置":siteProblem(game,db,id,col,s);
    const draft={id,col,...spec};
    if (!err && siteBase(jar,db,draft)-siteHeight(db,draft)<DIO.top)
      err="太高了，會頂到瓶子。挖低一點、少一層，或換小一點的尺寸。";
    renderer.dioGhost=col==null?null:{site:{id,col,...spec,index:0,steps:1,done:false},error:err};
    const bar=$("sizeBar"); bar.hidden=false; bar.replaceChildren();
    $("modelBar").hidden=true;
    const info=document.createElement("span");
    info.textContent=b.name+(spec.deluxe?" · 精緻大型":" · "+spec.w+" 欄"+(spec.floors>1?" · "+spec.floors+" 層":""))+(spec.scale>1?" · 2 倍":"")+" · 材料 ×"+(spec.deluxe?"組件":Math.round(spec.factor*10)/10);
    const cost={};
    for (const step of siteSteps(db,draft)) if (step.material!=="plant") cost[step.material]=(cost[step.material]??0)+1;
    info.textContent+=" · "+materialText(db,cost);
    const btn=(label,fn,on=true)=>{const e=document.createElement("button");e.className="chip";e.textContent=label;e.disabled=!on;e.onclick=()=>{fn();paintSizeBar();};bar.append(e);};
    bar.append(info);
    if (!spec.deluxe) {
      if (r.maxW>r.baseW) { btn("寬－",()=>s.w=Math.max(r.baseW,(s.w??r.baseW)-1),(s.w??r.baseW)>r.baseW); btn("寬＋",()=>s.w=Math.min(r.maxW,(s.w??r.baseW)+1),(s.w??r.baseW)<r.maxW); }
      if (r.maxFloors>1) { btn("樓－",()=>s.floors=Math.max(1,(s.floors??1)-1),(s.floors??1)>1); btn("樓＋",()=>s.floors=Math.min(r.maxFloors,(s.floors??1)+1),(s.floors??1)<r.maxFloors); }
      if (r.scales.length>1) btn(s.scale===2?"小一點":"放大 2 倍",()=>s.scale=s.scale===2?1:2);
    }
    // 有這張藍圖就能選精緻大型版（不用另外買模型藍圖；大型版要多一些材料和工時）
    if (r.kit) btn(spec.deluxe?"一般版":"精緻大型版",()=>s.deluxe=!s.deluxe);
    const ok=document.createElement("button"); ok.className="chip primary"; ok.textContent="蓋在這裡"; ok.disabled=!!err;
    ok.onclick=()=>{ const res=placeSite(game,db,id,col,s); if(res.error) return toast(res.error); toast(b.name+"已排入施工，小小人白天會從瓶內庫存搬材料。"); cancelPlacement(); updateHud(); save(); };
    const no=document.createElement("button"); no.className="chip"; no.textContent="✕"; no.onclick=cancelPlacement;
    bar.append(ok,no);
    const tip=document.createElement("small"); tip.textContent=err||"可以再點別的位置移動"; bar.append(tip);
  }
  function openDioPlans() {
    sheetMode=null;
    closeCard();tray.clear();
    if (!$("dioDone").hidden) $("dioDone").click();
    ensureDiorama(jar);
    const body=sheet.querySelector(".body");
    body.replaceChildren();
    const h=document.createElement("h2"); h.textContent="藍圖造景"; body.append(h);
    const p0=document.createElement("p"); p0.textContent="和養殖瓶共用藍圖。選一張，調整寬度、樓層或大小，再點瓶子裡的位置。從採集盒放入小小人，再把材料送入瓶內庫存。"; body.append(p0);
    const owned=player.plans.filter(id=>db.plans[id]);
    if (!owned.length) { const e=document.createElement("p"); e.textContent="還沒有藍圖，先到商店買一張。"; body.append(e); }
    for (const id of owned) {
      const b=db.plans[id], r=sizeRules(db,id);
      const row=document.createElement("div"); row.className="dioRow";
      row.append(iconCanvas(id));
      const t=document.createElement("div");
      t.innerHTML=`<b></b><small></small>`;
      t.querySelector("b").textContent=b.name;
      t.querySelector("small").textContent=[r.maxW>r.baseW?"可拉寬到 "+r.maxW+" 欄":"",r.maxFloors>1?"最多 "+r.maxFloors+" 層":"",r.scales.length>1?"可放大 2 倍":"",r.kit?"有精緻大型版":""].filter(Boolean).join("・")||"固定大小";
      const go=document.createElement("button"); go.className="chip"; go.textContent="選這張";
      go.onclick=()=>{ sheet.hidden=true; sheetMode=null; placing={plan:id,size:{w:r.baseW,floors:1,scale:1,deluxe:false},col:null}; $("placing").hidden=true; paintSizeBar(); };
      row.append(t,go); body.append(row);
    }
    const queued=jar.sites.filter(s=>!s.done);
    if (queued.length) {
      const h4=document.createElement("h4"); h4.textContent="施工佇列"; body.append(h4);
      for (const s of queued) {
        const row=document.createElement("div"); row.className="dioRow";
        const t=document.createElement("div"); t.textContent=db.plans[s.id].name+"　"+s.index+"/"+s.steps+(s.index?"（施工中）":"");
        row.append(t);
        const x=document.createElement("button"); x.className="chip"; x.textContent="查看"; x.onclick=()=>{sheet.hidden=true;showSite(s);}; row.append(x);
        body.append(row);
      }
    }
    sheet.hidden=false;
  }
  $("placing").onclick = cancelPlacement;
  function place(x,y) {
    if (jar.kind==="model" && placing.plan) {
      if (!inBottle(x,y)) return toast("請點橫躺的瓶子裡，選建築的位置");
      const spec=siteSpec(db,placing.plan,placing.size);
      placing.col=Math.max(0,Math.min(ensureDiorama(jar).cols.length-spec.w,dioCol(x)-Math.floor((spec.w-1)/2)));
      return paintSizeBar();
    }
    if (jar.kind==="model") {
      if (!inBottle(x,y)) return toast("請點橫躺的瓶子裡");
      const ent=placing,placed=placeFromBox(game,db,ent,dioCol(x),x,dryDecor);
      if (!placed) return toast("請選岸上或完工的橋面。乾燥植物不能泡水，裝飾最多 40 件。");
      toast(ent.sp==="human"?"小小人入住了！":placed!==ent?"已放入乾燥裝飾。":"已放入瓶內，居民白天會圍過來研究。");
      cancelPlacement();updateHud();save();return;
    }
    if (!renderer.cols.inside(x,y)) return toast("請點玻璃瓶裡面");
    const col=renderer.cols.at(x);
    if (placing.plan) {
      const result=placePlan(game,db,placing.plan,col);
      if (result.error) return toast(result.error);
      cancelPlacement();
      observe(result.site);
      updateHud();save();return;
    }
    const ent = placeFromBox(game,db,placing,col);
    if (!ent) return toast(placing.sp==="human" ? "請選養殖瓶的岸上或完工的橋面。" : "這裡太擠或已達容量，請換位置或瓶子。");
    renderer.noteDrop(ent.uid,Math.min(600,y));
    cancelPlacement();
    guideAction("release");
    toast(`已把${db.species[ent.sp].name}放進瓶子`);
    updateHud();
    save();
  }
  function capture(uid,x,y) {
    if (!outside || state.busy) return;
    const ent = wild.entities.find(e=>e.uid===uid);
    if (!surfaceVisible(wild,db,ent)) return closeCard();
    const chance = id => catchChance(wild,db,ent,id);
    const best = Object.keys(tools).filter(chance).sort((a,b)=>chance(b)-chance(a))[0];
    const name = ent.sp === "tree" ? db.species.tree.stages[ent.stage].label ?? "新芽" : db.species[ent.sp].name;
    if (db.species[ent.sp].archetype === "nest") {
      closeCard();
      return toast("蟻丘入口・等螞蟻出來再用玻璃罐");
    }
    if (ent.sp==="human") {
      if (!player.invite) return observe(ent,"到商店的工具頁買邀請信，就能邀請小小人。");
      if (ent.mem.invitedDay===gameDay(wild)) return observe(ent,"今天已邀請過，請明天再來。");
      if (!best) return observe(ent,"請等小小人醒來、走到戶外再邀請。");
    }
    if (!best) return observe(ent,ent.sp==="tree"?"大樹挖不動，請找橡實、新芽或樹苗。":"只能觀察");
    const use = chance(tool) ? tool : best;
    const detail = `${tools[use].name}・成功率 ${Math.round(chance(use)*100)}%`;
    if (!chance(tool) || boxUsed(game)>=limit) {
      observe(ent, detail);
      return toast(boxUsed(game)>=limit ? "採集盒滿了，先放一些進瓶子吧" : `試試用${tools[best].name}採集${name}`);
    }
    swing(stage,tool,x,y);
    const result = collect(game,db,uid,tool);
    if (!result.fail) {
      if (result.tip) toast(result.tip);
      guideAction("catch");
    }
    observe(ent,detail,!result.fail);
    setTimeout(()=>toast(ent.sp==="human" ? (result.fail?"小小人害羞地跑回家了。":"小小人接受了邀請！") :
      result.fail ? name+"溜走了" : name+"已放進採集盒！"),300);
    updateHud();
    save();
  }
  const cancelTap = bindCamera($("outdoors"),camera,capture);
  for (const [id,def] of Object.entries(tools)) {
    const btn = document.createElement("button");
    btn.dataset.tool=id;
    btn.title=def.desc;
    btn.append(iconCanvas(id),def.name);
    btn.classList.toggle("on",id===tool);
    btn.onclick = () => {
      cancelTap();
      if (id==="invite" && !player.invite) { openSheet("shop"); workshop.shop(true,"工具"); return; }
      toast(def.desc);
      tool = id;
      for (const b of $("tools").children) b.classList.toggle("on",b===btn);
      closeCard();
    };
    $("tools").append(btn);
  }
  $("west").onclick = () => camera.pan(-W*.68);
  $("east").onclick = () => camera.pan(W*.68);
  $("lamp").onclick = () => {
    if (state.busy) return;
    jar.lamp = !jar.lamp;
    if (jar.lamp) guideAction("lamp");
    toast($("lamp").title);
    updateHud();
    save();
  };
  // 點一下：看資訊；雙擊：放大／還原；放大後拖曳：移動視野
  const zoom = createZoom(canvas, stage, {
    onTap(clientX, clientY) {
      if (outside || tray.selected || state.busy) return; // 正在放素材
      const r = canvas.getBoundingClientRect();
      const x = (clientX-r.left)*W/r.width, y = (clientY-r.top)*H/r.height;
      if (placing) return place(x,y);
      const model=jar.kind==="model";
      if (onShelf(model,x,y)) {
        const e=shelfItem(player.exhibits,model,x,y);
        if (!e) return openSheet("exhibits");
        closeCard();return workshop.exhibit(e);
      }
      if (model) {
        const hit=renderer.modelHits.find(b=>Math.abs(b.x-x)<14 && y>b.y-30 && y<b.y+5);
        if (hit) return observe(hit.h);
        const site=hitSite(jar,db,x,y);
        if (site) return showSite(site);
        closeCard();return;
      }
      const uid = renderer.hitTest(x,y);
      const ent = jar.entities.find(e => e.uid === uid);
      if (ent) observe(ent);
      else closeCard();
    },
    onChange: () => paintZoom(),
  });
  // 畫面右側的拉近／拉遠按鈕：瓶子用 CSS 放大，外面用鏡頭放大
  let zoomShown = "";
  const paintZoom = () => {
    const z = outside ? camera.zoom : zoom.level;
    const key = outside + ":" + z.toFixed(3);
    if (key === zoomShown) return;
    zoomShown = key;
    $("zoomPlus").disabled = z >= (outside ? 3.2 : 4) - 1e-3;
    $("zoomMinus").disabled = z <= 1 + 1e-3;
  };
  const zoomStep = (f) => {
    if (outside) camera.zoomAt(W / 2, camera.zoom * f);
    else zoom.zoomBy(f);
    paintZoom();
  };
  $("zoomPlus").onclick = () => zoomStep(1.5);
  $("zoomMinus").onclick = () => zoomStep(1 / 1.5);

  // ---- 截圖分享 ----
  $("shotBtn").onclick = async () => {
    const r = await shareSnapshot(outside ? camera : renderer, gameDay(current()) + 1);
    if (r === "downloaded") toast("截圖已存成圖片檔");
  };
  // 按著資訊卡上的按鈕時不要重畫卡片，不然按鈕會被換掉、按不到
  let cardPressed = false;
  card.addEventListener("pointerdown", () => (cardPressed = true));
  addEventListener("pointerup", () => setTimeout(() => (cardPressed = false), 0));
  card.addEventListener("click", (e) => {
    if (e.target.closest(".close")) closeCard();
    if (e.target.closest(".pick") && renderer.selected !== null) {
      if (state.busy) return;
      if (boxUsed(game)>=limit) return toast("採集盒滿了");
      if (jar.kind==="model") {
        if (recallPerson(game,db,renderer.selected)) { closeCard();updateHud();save();toast("已收回採集盒"); }
        return;
      }
      if (pickUp(jar,db,renderer.selected)) {
        box.push(jar.held.pop());
        toast("已移到採集盒");
        closeCard();
        updateHud();
        save();
      }
    }
  });

  // ---- 圖鑑與紀錄 ----
  const sheet = $("sheet");
  let sheetMode = null;
  const workshop = createWorkshop({
    game,db,body:sheet.querySelector(".body"),save,toast,busy:()=>state.busy,
    refresh(){tray.refresh();updateHud()},
    activate(){
      state.world=state.jar=jar=game.jar;
      if (jar.cols) renderer.cols=makeCols(jar.cols.length);
      switchScene(false);
      renderer.draw(jar,0,performance.now()/1000);
    },
    selectPlan(b){
      switchScene(false);
      placing={plan:b.id};
      renderer.plan=b.id;
      $("placing").textContent="點白色＋放置"+b.name+"（"+b.w+" 欄）　✕";
      $("placing").hidden=false;
    },
  });
  const openSheet = (mode) => {
    if (state.busy) return;
    if (sheetMode === mode && !sheet.hidden) { sheet.hidden = true; sheetMode = null; return; }
    sheetMode = mode;
    cancelTap();
    closeCard();
    cancelPlacement();
    tray.clear();
    if (["goals","shop","value","plans","album","inventory","exhibits"].includes(mode)) workshop[mode]();
    else if (mode === "codex") renderCodex(sheet, { discovered: syncCodex(game) }, db, state.rewards.hints);
    else if (mode === "achievements") renderAchievements(sheet.querySelector(".body"), game);
    else if (mode === "gift") renderGifts(sheet, state.rewards, state.supply, db, ads.kind);
    else if (mode === "backup") {
      renderBackup(sheet.querySelector(".body"), {
        getData: () => ({ ...snapshot(), meta: { ...snapshot().meta, savedAt: Date.now() } }),
        getError: () => window.__jar.lastError,
        storageOk: storageWorks(),
        toast,
        restore: async (data) => {
          let okData = null;
          try { okData = migrate(structuredClone(data), db); } catch (e) { toast("存檔碼內容有問題：" + (e.message || e)); return; }
          if (!okData) { toast("存檔碼的版本不對，讀不出來"); return; }
          if (!(await askConfirm("用存檔碼還原？現在這個瀏覽器裡的進度會被蓋掉。", { ok: "還原", danger: true }))) return;
          if (!(await writeSaveNow(data))) { toast("這個瀏覽器不能存檔，沒辦法還原"); return; }
          state.resetting = true; // 重新整理前不要把目前的進度寫回去
          location.reload();
        },
      });
    }
    else if (mode === "box") {
      const body = sheet.querySelector(".body");
      body.innerHTML = `<h2>採集盒　${boxUsed(game)}/${limit}</h2><p>${box.length ? jar.kind==="model"?"選一樣，再點瓶內。小小人可入住，石頭、落葉、蜘蛛、盛開的花和小蟲會交給居民研究。苔蘚、樹苗與蘑菇作乾燥裝飾。":"盒內時間暫停。選一個，再點瓶內的位置。" : "還是空的，到外面採集吧！"}</p><div class="collection"></div>`;
      for (const ent of box) {
        const b = document.createElement("button");
        const sp=db.species[ent.sp], st=sp.stages[ent.stage];
        const label=st.label||db.labels.stages[st.stage];
        const title=ent.sp==="tree" && label ? label : sp.name+(label?" · "+label:"");
        b.title=sp.desc;
        // 圖示照實際的階段畫（枯萎的花就是枯萎的樣子）
        const flower=ent.sp==="wildflower" && st.stage==="bloom";
        const color=flower?flowerColor(ent):null;
        const stageIcon = [flower && color!=="rose"?"wildflower.bloom."+color:"",`${ent.sp}.${st.stage}`, `${ent.sp}.${st.stage}.idle`].find(hasSprite);
        b.append(iconCanvas(ent.sp==="tree" && st.stage==="seed"?"acorn":stageIcon ?? ent.sp,{person:ent.sp==="human"?ent:null}),title+(flower && jar.kind==="model"?" · "+dyeNames[color]:""));
        b.onclick = () => {
          switchScene(false);
          placing = ent;
          $("placing").textContent = `點瓶內放入${title}　✕`;
          $("placing").hidden = false;
        };
        // 丟掉：活的生物放回外面（隨機的位置），其他的直接丟掉
        const toss = document.createElement("button");
        toss.className = "chip toss";
        toss.textContent = "丟掉";
        toss.title = "放回外面的世界";
        toss.onclick = async (e) => {
          e.stopPropagation();
          if (!(await askConfirm(`把「${title}」丟掉嗎？活的生物會放回外面。`, { ok: "丟掉" }))) return;
          const i = box.indexOf(ent);
          if (i < 0) return;
          box.splice(i, 1);
          if (placing === ent) { placing = null; $("placing").hidden = true; }
          if (!ent.dead && ent.sp !== "human") releaseInto(wild, db, ent, (ent.uid * 7) % wild.cols.length);
          else if (ent.sp === "human") releaseInto(wild, db, ent, ent.seed % 2 ? 0 : wild.cols.length - 1);
          toast(`已丟掉${title}`);
          save();
          // 留在採集盒頁面，方便一個接一個丟（重畫列表，捲動位置不變）
          const scroll = sheet.querySelector(".body").scrollTop;
          sheetMode = null;
          openSheet("box");
          sheet.querySelector(".body").scrollTop = scroll;
        };
        const row = document.createElement("div");
        row.className = "boxRow";
        row.append(b, toss);
        if (jar.kind==="model" && flower) {
          const dry=document.createElement("button");
          dry.className="chip";dry.textContent="乾燥裝飾";
          dry.onclick=()=>{ b.click();dryDecor=true; };
          row.append(dry);
        }
        body.querySelector(".collection").append(row);
      }
    } else renderJournal(sheet, jar, db);
    sheet.querySelector(".body").scrollTop = 0;
    sheet.hidden = false;
  };
  for (const mode of ["goals","shop","plans","album","value"]) $(mode+"Btn").onclick=()=>openSheet(mode);
  $("plansBtn").onclick=()=>jar.kind==="model"?(cancelPlacement(),openDioPlans()):openSheet("plans");
  // 造景工具：在模型瓶裡打開下方的素材列（泥土、水、挖土、撈水…），按「完成」回到模型瓶工具列
  $("dioBtn").onclick=()=>{ $("modelBar").hidden=true; $("tray").hidden=false; $("dioDone").hidden=false; tray.refresh(); };
  $("dioDone").onclick=()=>{ $("modelBar").hidden=false; $("tray").hidden=true; $("dioDone").hidden=true; tray.clear(); tray.refresh(); };
  $("stockBtn").onclick=()=>openSheet("inventory");
  $("exhibitsBtn").onclick=()=>openSheet("exhibits");
  $("codexBtn").onclick = () => openSheet("codex");
  $("journalBtn").onclick = () => openSheet("journal");
  sheet.querySelector(".close").onclick = () => { sheet.hidden = true; sheetMode = null; };
  $("giftBtn").onclick = () => openSheet("gift");

  $("harvest").onclick=()=>{
    if (state.busy || jar.kind!=="jar") return;
    const taken=harvest(game,db);
    if (!Object.keys(taken).length) return toast(harvestLeft(jar)?"目前沒有多餘的木材、石材或磚，已替所有工地預留建材。":"這瓶今天已收滿 6 件，明天再來。");
    toast("收到 "+materialText(db,taken)+"，今日還能收 "+harvestLeft(jar)+" 件。");
    tray.refresh();updateHud();save();
  };
  $("boxBtn").onclick = () => openSheet("box");
  $("backupBtn").onclick = () => openSheet("backup");
  $("achBtn").onclick = () => openSheet("achievements");
  // 瀏覽器不能存檔時（無痕、封鎖網站資料、放在別的網站框框裡）先提醒，並請瀏覽器盡量不要清掉存檔
  if (!storageWorks()) setTimeout(() => toast("⚠ 這個瀏覽器不能存檔，關掉就會重來。點右上角 💾 可以複製存檔碼保存進度。"), 1500);
  else navigator.storage?.persist?.().catch(() => {});
  function switchScene(isWild, persist = true) {
    outside = isWild;
    sheet.hidden = true;
    sheetMode = null;
    cancelTap();
    cancelPlacement();
    closeCard();
    tray.clear();
    zoom.reset();
    for (const id of ["outdoors","tools","west","east","weather"]) $(id).hidden = !outside;
    for (const id of ["view","care","tray","shelf","plansBtn","valueBtn"]) $(id).hidden = outside;
    const model=!outside && jar.kind==="model";
    stage.classList.toggle("model",model);
    $("modelBar").hidden=!model;
    $("harvest").hidden=outside || jar.kind!=="jar";
    $("plansBtn").textContent=model?"藍圖造景":"藍圖";
    $("dioDone").hidden=true;
    $("tray").hidden=outside || model;
    $("care").hidden=outside || jar.kind!=="jar";
    $("workbar").classList.toggle("wild",outside);
    tray.refresh();
    $("outside").classList.toggle("on",outside);
    $("inside").classList.toggle("on",!outside);
    updateHud();
    if (persist) save();
  }
  $("outside").onclick = () => switchScene(true);
  $("inside").onclick = () => switchScene(false);

  // ---- 小禮物：自願看廣告 ----
  sheet.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-gift]");
    if (!btn || btn.disabled || state.busy) return;
    const gift = GIFTS.find((g) => g.id === btn.dataset.gift);
    if (giftsLeft(state.rewards, gift) <= 0) return;
    if (gift.id === "hint" && !Object.entries(db.events).some(([k, d]) => d.hint && d.discover && state.world.discovered.events[k] === undefined && !state.rewards.hints.includes(k))) {
      toast("所有現象都已經發現或拿到線索了！");
      return;
    }
    const res = await ads.showRewarded(gift.id);
    if (!res.rewarded) { toast("沒有看完，這次沒有禮物"); return; }
    useGift(state.rewards, gift);
    if (gift.id === "timeskip") {
      sheet.hidden = true; sheetMode = null;
      await runCatchUp(gift.minutes, { gentle: false, title: "時光沙漏", sub: `瓶子裡一下子過了 ${spanText(gift.minutes / 1440)}。` });
    } else if (gift.id === "hint") {
      const h = pickHint(state.rewards, state.world, db);
      toast(`🔎 線索：${h.hint}`);
      renderGifts(sheet, state.rewards, state.supply, db, ads.kind);
    }
    save();
  });

  // ---- 離線進度：離開期間的時間，依上限補算，回來時顯示摘要 ----
  const summaryEl = $("summary");
  summaryEl.querySelector(".ok").onclick = () => (summaryEl.hidden = true);
  async function runOffline(elapsedMs) {
    if (!(elapsedMs > 0) || state.busy) return; // 時間倒退（調過系統時間）就忽略

    const gameMin = offlineGameMinutes(db, elapsedMs, effectiveScale(db, { dev: state.dev.speed }));
    if (gameMin < db.config.step_minutes) return;
    await runCatchUp(gameMin, { gentle: true, title: "歡迎回來", sub: `你離開了 ${awayText(elapsedMs)}，瓶子裡過了 ${spanText(gameMin / 1440)}。` });
  }

  /** 快轉一段遊戲時間並顯示摘要（離線補算、時光沙漏共用） */
  async function runCatchUp(gameMin, { gentle, title, sub }) {
    if (state.busy) return;
    closeCard();
    cancelTap();
    state.busy = true;
    const overlay = $("catchup"), bar = overlay.querySelector("b");
    overlay.hidden = gameMin < 1440; // 補算超過一天才顯示進度
    try {
      const info = await catchUpGame(game,db,gameMin,{
        onProgress: k => { bar.style.width = k*100+"%"; },
        yieldFn: () => new Promise((r) => setTimeout(r, 0)),
        gentle,
      });
      wild.toasts.length = 0;
      camera.actors.lastSeq = wild.logSeq;
      if (state.world.kind!=="model") state.world.toasts.length = 0; // 摘要會列出新發現，不再一個個跳提示
      renderer.actors.lastSeq = state.world.logSeq; // 不重播離線期間的捕食演出
      if (info.gameMin >= db.config.offline.min_summary_min) renderSummary(summaryEl, summarize(state.world, db, info), { title, sub });
      tray.refresh();
    } finally {
      overlay.hidden = true;
      state.busy = false;
    }
    save();
  }

  // ---- 開發面板 ----
  $("awayTest").onclick = () => runOffline(8 * 3.6e6);
  $("devToggle").onclick = () => ($("dev").hidden = !$("dev").hidden);
  // 開發面板只在本機開發（localhost，且不是包好的 App）或網址加上 ?dev=1 時出現
  const isApp = !!globalThis.Capacitor?.isNativePlatform?.();
  $("devToggle").hidden = !((["localhost", "127.0.0.1"].includes(location.hostname) && !isApp) || location.search.includes("dev=1"));
  // 玩家的時間快轉：×1 → ×2 → ×4
  const speedBtn = $("speedBtn");
  const paintPlaySpeed = () => { speedBtn.textContent = `⏩ ×${state.playSpeed}`; speedBtn.classList.toggle("on", state.playSpeed > 1); };
  speedBtn.onclick = () => { state.playSpeed = state.playSpeed === 1 ? 2 : state.playSpeed === 2 ? 4 : 1; paintPlaySpeed(); save(); };
  paintPlaySpeed();
  const speedBox = $("speeds");
  for (const sp of DEV_SPEEDS) {
    const b = document.createElement("button");
    b.className = "chip";
    b.textContent = sp.label;
    b.onclick = () => { state.dev.speed = sp.k; paintSpeeds(); save(); };
    b.dataset.k = sp.k;
    speedBox.append(b);
  }
  const paintSpeeds = () => { for (const b of speedBox.children) b.classList.toggle("on", Number(b.dataset.k) === state.dev.speed); };
  paintSpeeds();
  $("reset").onclick = async () => {
    if (!(await askConfirm("確定要清空所有瓶子、作品集、金幣與採集紀錄，重新開始嗎？", { ok: "全部清空", danger: true }))) return;
    state.resetting = true; // 重新整理前的自動存檔不要把舊瓶子寫回去
    await clearSave();
    location.reload();
  };

  function updateHud() {
    const w = current(), h = gameHour(w);
    if (!state.busy) {
      for (const message of checkGoals(game)) toast(message);
      for (const message of checkAchievements(game, db)) toast(message);
      workshop.shelf();
    }
    $("coins").textContent="● "+player.coins;
    $("goalsBtn").textContent="📋 "+player.done.length+"/"+goals.length; $("goalsBtn").title="目標";
    const invite=$("tools").querySelector('[data-tool="invite"]');
    invite.classList.toggle("locked",!player.invite);
    invite.lastChild.textContent=player.invite?"邀請信":"購買邀請信";
    $("tools").querySelector('[data-tool="net"]').lastChild.textContent=player.netUpgrade?"精織網":"捕蟲網";
    $("boxBtn").textContent = `採集盒 ${boxUsed(game)}/${limit}`;
    const wx = weatherInfo(wild,db);
    const icon = { clear: h<6 || h>=19 ? "☾" : "☀", cloudy:"☁", rain:"☂" };
    $("weather").textContent = `${icon[wx.state]} ${wx.name}`;
    const hh = String(Math.floor(h)).padStart(2, "0"), mm = String(Math.floor((h % 1) * 60)).padStart(2, "0");
    const ci = civInfo(w, db);
    $("clock").textContent = `第 ${gameDay(w) + 1} 天　${hh}:${mm}${ci ? `　${ci.icon}${ci.pop}` : ""}`;
    $("clock").title = ci ? `${ci.name}・${ci.pop} 人` : "";
    if (jar.kind==="model") {
      const {status,siteName,stepText,progress}=modelReport(jar,db);
      $("modelState").textContent=[siteName,stepText,status].filter(Boolean).join(" · ");
      $("modelProgress").value=progress??0;
      $("exhibitsBtn").textContent="展示架 "+player.exhibits.length+"/8";
      if (!cardPressed) refreshCard();
      $("envInfo").textContent="模型瓶 · "+status;
      $("log").textContent=jar.log.slice(-5).map(l=>l.text).join("　");
      return;
    }
    if (jar.kind==="jar") $("harvest").textContent="收取材料 · "+harvestLeft(jar)+"/6";
    const cfg = db.config.jar;
    const air = jar.env.oxygen ?? cfg.oxygen.start;
    const water = jar.cols.reduce((sum,c)=>sum+c.water,0)/jar.cols.length;
    const lampLight = jar.lamp ? cfg.lamp_light : 0;
    const sunLight = jar.env.sunLight || 0;
    // 模擬每十分鐘更新一次，切換燈光時先顯示此時的入射光。
    const { day_start_h: dawn, day_end_h: dusk, light_night_floor: floor } = db.config.env;
    const hour = gameHour(jar);
    const daylight = hour >= dawn && hour <= dusk ? Math.sin(Math.PI*(hour-dawn)/(dusk-dawn)) : 0;
    // 檯燈日夜都一樣亮；窗邊的光和陽光跟著白天黑夜變化
    // 窗邊日照跟外面天氣連動（模擬每十分鐘更新一次）；檯燈切換要立刻反映
    const light = cfg.room_light * Math.max(floor, daylight) + lampLight + sunLight;
    // 舊版存檔的瓶子（classic）照舊規則養，不顯示燈和空氣
    $("care").hidden = outside || jar.kind !== "jar";
    $("lamp").classList.toggle("on",jar.lamp);
    lampLabel.data = jar.lamp ? "檯燈 開" : "檯燈 關";
    $("air").low = cfg.oxygen.bad_at;
    $("air").optimum = 100;
    $("air").value = air;
    $("oxygen").textContent = Math.round(air)+"%";
    const pond = jar.cols.reduce((sum,c)=>sum+(c.pool||0),0);
    $("waterLight").textContent = `水分 ${Math.round(water)}${pond > 5 ? "・水池" : ""}　光照 ${Math.round(light)}${sunLight > 4 ? " ☀" : ""}`;
    $("warning").textContent = [air<cfg.oxygen.bad_at && "缺氧，請種植物", (jar.env.light_day ?? 99)<cfg.dark.light_day_below && "太暗，請開檯燈", water<15 && "太乾，請澆水"].filter(Boolean).join("・");
    if (!$("dev").hidden) {
      const e = w.env, avg = (k) => (w.cols.reduce((a, c) => a + c[k], 0) / w.cols.length).toFixed(0);
      $("envInfo").textContent = `濕度 ${e.humidity.toFixed(0)}　光照 ${e.light.toFixed(0)}　平均水 ${avg("water")}　平均養分 ${avg("nutrients")}　個體 ${w.entities.length}`;
      $("log").innerHTML = w.log.slice(-12).reverse().map((l) => {
        const d = Math.floor(l.t / 1440) + 1, hr = String(Math.floor((l.t % 1440) / 60)).padStart(2, "0");
        return `<div>第${d}天 ${hr}時　${l.text}</div>`;
      }).join("");
    }
    // 開著的資訊卡跟著即時更新
    if (!cardPressed) refreshCard();
  }

  // ---- 主迴圈 ----
  let last = performance.now(), hudAt = 0, saveAt = performance.now(), edgeShown = null;
  addEventListener("resize", () => (edgeShown = null)); // 視窗大小改變時重算背景分界
  function frame(now) {
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    paintZoom(); // 滾輪或兩指縮放後同步＋／－按鈕
    if (!state.busy && !document.hidden) {
      // 新手第一次採集和入瓶時降低瓶內傷害。
      if (state.tutorial.active) state.world.gentle = true;
      try { tick(realMsToGameMin(dt * 1000, scaleNow())); }
      catch (error) { reportError("模擬", error); }
      delete state.world.gentle;

    }
    for (const w of game.jars) if(w===jar || w.kind==="model")
      for (const t of w.toasts.splice(0)) toast((w===jar?"":"模型瓶 "+(game.jars.indexOf(w)+1)+" · ")+t.text);
    const active = outside ? camera : renderer;
    // 畫面出錯時不要讓整個遊戲停住：記下錯誤、提醒一次，下一幀繼續
    try {
      active.draw(current(), dt, now / 1000);
      if (observed?.ent && portrait.isConnected) closeup.draw(portrait,observed.ent,current(),now/1000);
    } catch (error) {
      reportError(outside ? "外面畫面" : "瓶子畫面", error);
    }
    // 畫面外的空白用牆面和桌面的顏色補滿（手機比 9:16 更長時）
    if (outside && edgeShown !== "wild") {
      edgeShown = "wild";
      document.body.style.background = "#243c42";
    } else if (!outside && renderer.edgeColors !== edgeShown) {
      edgeShown = renderer.edgeColors;
      // 牆和桌面的分界對齊遊戲裡的桌面高度（不是畫面正中間）
      const r = $("stage").getBoundingClientRect();
      const cut = ((r.top + (r.height * TABLE_Y) / H) / innerHeight) * 100;
      document.body.style.background = `linear-gradient(${edgeShown[0]} ${cut}%, ${edgeShown[1]} ${cut}%)`;
    }
    if (now - hudAt > 250) { updateHud(); hudAt = now; }
    if (now - saveAt > AUTOSAVE_MS && !state.busy && !document.hidden) { save(); saveAt = now; }
    requestAnimationFrame(frame);
  }
  let drawErrors = 0;
  // 出錯時記下第一個錯誤（給玩家在 💾 裡複製回報），連續出錯才提醒一次，遊戲照常繼續
  function reportError(where, error) {
    console.error(where + "出錯", error);
    window.__jar.lastError ??= { where, at: new Date().toISOString(), scene: outside ? "wild" : jar.kind, message: String(error?.message ?? error), stack: String(error?.stack ?? "").split(String.fromCharCode(10)).slice(0, 8).join(" | ") };
    if (++drawErrors === 30) toast("⚠ " + where + "出了點問題（" + String(error?.message ?? error).slice(0, 60) + "）。請到右上角 💾 按「複製錯誤訊息」回報。");
  }
  window.__jar.save = save; // 新版本接手、重新載入前先存檔
  // 切到別的 App 再回來：補算背景期間的時間
  let hiddenAt = null;
  addEventListener("visibilitychange", () => {
    if (document.hidden) { save(); hiddenAt = Date.now(); scheduleAwayNotifications(state.world, db, scaleNow()); return; }
    cancelAwayNotifications();
    if (hiddenAt !== null && Date.now() - hiddenAt > 5000) runOffline(Date.now() - hiddenAt);
    hiddenAt = null;
    last = performance.now();
  });
  addEventListener("pagehide", () => { if (hiddenAt === null) save(); });
  switchScene(outside, !saved);
  $("boot").remove();
  requestAnimationFrame(frame);
  // 重新打開遊戲：補算上次存檔之後的時間
  if (saved?.meta?.savedAt) runOffline(Date.now() - saved.meta.savedAt);
  // 改版通知（例如退回金幣），顯示一次
  for (const text of meta.notices ?? []) setTimeout(() => toast(text), 2500);
  delete meta.notices;
}

// 離線快取：正式網址（或網址加上 ?sw=1）才啟用；開發時不啟用，免得改了檔案卻看到舊版
if ("serviceWorker" in navigator && (!["localhost", "127.0.0.1"].includes(location.hostname) || location.search.includes("sw=1"))) {
  navigator.serviceWorker.register("sw.js").catch((e) => console.warn("離線快取註冊失敗", e));
  // 新版本的離線快取接手時，整頁重新載入一次，免得新舊版本的檔案混在一起
  let reloading = false;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloading) return; // 第一次安裝不用重新載入
    reloading = true;
    try { window.__jar?.save?.(); } catch { /* 存不了就算了，自動存檔每 10 秒一次 */ }
    location.reload();
  });
}

boot().catch((e) => {
  console.error(e);
  const el = $("boot");
  el.classList.add("error");
  el.textContent = "載入失敗：\n" + (e.message || e);
});
