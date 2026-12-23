import { modelPanels } from "./models.js";
import { askConfirm } from "./confirm.js";
import { buy, catalog, goals, reward, quote, sell, deliver, switchJar, jarSizes, resizeCost } from "../game/core.js";
import { materialText, missing } from "../sim/workshop.js";
import { jobOn } from "../sim/jobs.js";
import { iconCanvas } from "../render/icons.js";
import { Renderer } from "../render/renderer.js";
import { civInfo } from "../sim/index.js";

const $ = id => document.getElementById(id);
const node = (tag,text,cls) => {
  const el=document.createElement(tag);
  if (text!=null) el.textContent=text;
  if (cls) el.className=cls;
  return el;
};
function button(text,click,disabled=false) {
  const b=node("button",text,"chip");
  b.disabled=disabled;
  b.onclick=click;
  return b;
}
function description(db,b) {
  const n=b.need ?? {};
  return [b.w+" 欄",materialText(db,b.cost),b.work+" 工時",b.value+" 分",
    b.theme.map(k=>db.blueprints.themes[k]).join("／"),
    b.housing && "住 "+b.housing+" 人",b.food_per_h && "每小時產糧 "+b.food_per_h,
    n.on_pool && "水池上",n.pool && "水池旁",n.tree && "大樹旁",n.pop && "至少 "+n.pop+" 人",
    n.flowers_near && "附近開花 "+n.flowers_near+" 朵",n.soil && "土深 "+n.soil+" 層"].filter(Boolean).join(" · ");
}
function row(body,item,action,info) {
  const card=node("div",null,"shopRow");
  const detail=node("div");
  detail.append(node("b",item.name),node("p",item.desc));
  if (info) detail.append(node("small",info));
  card.append(iconCanvas(item.id,{person:item.person}),detail,action);
  body.append(card);
}

// 照片先留原尺寸，作品集較大時再縮小舊照。永遠保留每件作品的照片與資料。
function photo(canvas,width=432) {
  const dst=node("canvas");
  dst.width=width;
  dst.height=width*16/9;
  dst.getContext("2d").drawImage(canvas,0,0,dst.width,dst.height);
  return dst.toDataURL("image/webp",.83);
}
async function compact(album,force=false) {
  let size=album.reduce((s,a)=>s+a.photo.length,0);
  if (!force && size<2300000) return;
  for (const a of album) {
    if (!a.photo || a.photo.startsWith("data:image/png")) continue;
    const img=new Image();
    img.src=a.photo;
    await img.decode();
    if(img.width<=54) continue;
    const key=photo(img,img.width>108?108:54);
    if(key.length<a.photo.length) {
      size-=a.photo.length-key.length;
      a.photo=key;
    }
    if (!force && size<1800000) break;
  }
}

export function createWorkshop({game,db,body,save,refresh,selectPlan,activate,toast,busy}) {
  const p=game.player, goods=catalog(db);
  const model=modelPanels({game,db,body,save,refresh,toast,busy,node,button,activate});
  let tab="藍圖";
  function shop(reset=false,category=tab) {
    tab=category;
    const top=reset?0:body.scrollTop;
    body.replaceChildren(node("h2","商店　● "+p.coins+" 金幣"));
    const tabs=node("div",null,"shopTabs");
    for (const key of Object.keys(goods)) {
      const b=button(key,()=>{tab=key;shop(true)});
      b.classList.toggle("current",key===tab);
      tabs.append(b);
    }
    body.append(tabs,node("p",{
      藍圖:"買一次就能重複使用。打開「藍圖」選擇工地。",
      材料:"在素材列或造景工具中，將建材拖進瓶內庫存。",
      模型:"模型瓶專用的精緻大型版。另需對應的小木屋、老爺車或帆船藍圖，在藍圖造景中切換版本。",
      植物:"購入後在採集盒選取，再點想種的位置。",
      生物:"購入後先住在採集盒。請準備好棲地再放入。",
      瓶子:"前三款是養殖瓶，模型瓶可造景、展示。桌上有 "+game.jars.length+" / 4 個瓶子。所有瓶子都會繼續過日子。",
      工具:"購買後永久生效。到外面選擇工具。",
    }[tab],"sub"));
    for (const item of goods[tab]) {
      const owned = db.kits[item.id] ? p.modelPlans.includes(item.id) : db.plans[item.id] ? p.plans.includes(item.id) : tab==="工具" && p[item.id];
      const controls=node("div",null,"rowActions");
      const purchase=qty=>{
        if(busy())return;
        const error=buy(game,db,item.id,qty);
        if(error){toast(error);return}
        refresh();save();shop();
        if (item.sp) toast(item.name+"已放進採集盒");
        if (item.cols || item.id==="model") toast("回到房間，點桌上縮圖切換瓶子。");
      };
      const gift=item.id==="bp_tent" && !owned && game.jar.kind!=="model";
      controls.append(button(owned?"已擁有":gift?"入住贈禮":item.price+" 金",()=>purchase(1),gift||owned||item.price>p.coins||(item.cols||item.id==="model")&&game.jars.length>=4));
      if(item.key) controls.append(button("5 件 "+item.price*5+" 金",()=>purchase(5),item.price*5>p.coins));
      row(body,item,controls,db.kits[item.id]?item.parts.length+" 件 · 基本價 "+item.value+" 金":db.plans[item.id] ? description(db,item) : item.key ? "背包 "+(p.bag[item.key]??0)+" 件" : "");
    }
    body.scrollTop=top;
  }

  function plans() {
    if (game.jar.kind==="model") return model.inventory();
    const w=game.jar, ci=civInfo(w,db);
    body.replaceChildren(node("h2","藍圖與庫存"));
    if(w.kind!=="jar") {
      body.append(node("p","這是保留舊文明規則的瓶子。請在商店添購新瓶子使用藍圖。"));
      return;
    }
    body.append(node("p","居民 "+ci.pop+" 人　床位 "+ci.housing+"　存糧 "+ci.food.toFixed(1)),
      node("p","田 "+w.cols.filter(c=>c.farm).length+" 塊　收成 "+(w.civ.harvests??0)+" 次","sub"),node("p","居民白天依序施工。缺材料時會砍成熟的樹、敲小石頭或用厚土燒磚。缺糧時從素材列拖入食物。安居的成人閒時會備料。每日可收取多餘木材、石材和磚共 6 件。","sub"));
    // 讓小小人自己蓋：沒有藍圖要施工、材料夠的時候，依人數和時代蓋草屋、木屋、田、磚房……
    const auto=w.autoBuild!==false;
    const era=db.civ.eras[w.civ.era??0]?.name??"部落";
    // v0.9：讓小小人自己發展 —— 蓋房子、耕地、挖水池、種樹各自一個開關（砍枯樹、採集、堆肥一直都會做）
    const eraN=w.civ.era??0;
    body.append(node("h4","讓小小人自己發展　目前時代："+era));
    const dev=node("div",null,"inventory");
    const opts=[
      ["蓋房子",auto,0,()=>{w.autoBuild=!auto;}],
      ["耕地、澆水",jobOn(w,"farm"),1,()=>{(w.jobs??={}).farm=!jobOn(w,"farm");}],
      ["挖水池",jobOn(w,"pond"),2,()=>{(w.jobs??={}).pond=!jobOn(w,"pond");}],
      ["種樹",jobOn(w,"tree"),2,()=>{(w.jobs??={}).tree=!jobOn(w,"tree");}],
    ];
    for(const [label,on,need,flip] of opts){
      const lock=eraN<need?"（"+db.civ.eras[need].name+"時代解鎖）":"";
      const t=button((on?"✓ ":"")+label+"："+(on?"開":"關")+lock,()=>{if(!busy()){flip();refresh();save();plans();}});
      t.classList.toggle("on",on);
      dev.append(t);
    }
    body.append(dev,node("p","藍圖優先；沒有藍圖工程時，小小人會自己蓋時代建築、開田種作物、從水池提水澆田、在低處挖水池、種小樹。砍枯樹、採果子、把枯草推去堆肥一直都會做。有建築、樹或花的欄位不會被翻掉。","sub"));
    const stock=node("div",null,"inventory");
    for(const m of goods.材料){
      const n=p.bag[m.key]??0;
      const b=button(m.name+" "+(w.civ.store[m.key]??0)+"　送入 "+n,()=>{
        if(!busy() && deliver(game,m.key,n)) {refresh();save();plans()}
      },!n);
      b.title=m.desc;
      stock.append(b);
    }
    body.append(stock);
    const sites=w.entities.filter(e=>db.plans[e.sp] && e.state==="construct");
    if(sites.length) {
      body.append(node("h4","施工順序"));
      for(const [i,e] of sites.entries()) {
        const lack=materialText(db,missing(w,db,e));
        body.append(node("p",(i+1)+". "+db.plans[e.sp].name+"　"+Math.floor(e.stock*100)+"%　"+(lack?"缺 "+lack:"材料齊全")));
      }
    }
    body.append(node("h4","已收藏 · "+p.plans.length+" / 20"));
    if(!p.welcomed)body.append(node("p","第一位小小人入住會送露營帳篷藍圖與 2 塊布。可在商店購買邀請信。"));
    for(const id of p.plans) {
      const b=db.plans[id];
      row(body,b,button("放置",()=>selectPlan(b)),description(db,b));
    }
  }

  function value() {
    const report=quote(game,db);
    refresh();save();
    if (game.jar.kind==="model") return model.value(report);
    body.replaceChildren(node("h2","估價　"+report.score+" 金幣"));
    for(const s of report.sections) {
      const part=node("section",null,"scorePart");
      part.append(node("strong",s.name+"　"+s.total+" 分"));
      for(const [k,v] of s.lines){
        const line=node("div",k);
        line.append(node("b",(v>=0?"+":"")+v));
        part.append(line);
      }
      if (!s.lines.length) part.append(node("div","還沒有藍圖建築"));
      body.append(part);
    }
    if (!report.sellable) {body.append(node("p","放入生物或蓋一棟建築後就能出售。"));return}
    const name=node("input");name.placeholder="替作品命名（可留空）";name.maxLength=32;
    const keep=node("input");keep.type="checkbox";
    const label=node("label");label.append(keep," 保留土層與養分");
    const kind=node("select");
    for (const [v,title] of [["jar","養殖瓶"],["model","模型瓶"]]) {
      const opt=node("option",title);opt.value=v;kind.append(opt);
    }
    // 換成養殖瓶時可以重選大小：換大的補差價，一樣大或換小的免費
    const now=game.jar.cols.length;
    const size=node("select");
    for (const b of jarSizes(db)) {
      const cost=resizeCost(db,now,b.cols);
      const opt=node("option",b.name+"（"+b.cols+" 欄）"+(b.cols===now?"　一樣大":cost?"　補 "+cost+" 金幣":"　免費"));
      opt.value=b.cols; opt.selected=b.cols===now; size.append(opt);
    }
    const sizeLabel=node("label");sizeLabel.append("大小 ",size);
    const sizeOk=()=>{sizeLabel.hidden=kind.value==="model"||game.jar.kind==="model"};
    sizeOk();
    kind.onchange=()=>{label.hidden=kind.value==="model";keep.checked=false;sizeOk()};
    const swap=node("label");swap.append("換成 ",kind);
    const submit=button("賣出這一瓶",async()=>{
      if(busy())return;
      const now=quote(game,db);
      if(!now.sellable){value();toast("空瓶無法出售。");return}
      const cols=sizeLabel.hidden?undefined:Number(size.value), cost=cols?resizeCost(db,game.jar.cols.length,cols):0;
      if(p.coins+now.score<cost){toast("金幣不夠換這個大小。");return}
      const sizeText=cols&&cols!==game.jar.cols.length?"新瓶子是 "+jarSizes(db).find(b=>b.cols===cols).name+"（"+cols+" 欄）"+(cost?"，補 "+cost+" 金幣":"")+"。":"";
      if(!(await askConfirm("確定以 "+now.score+" 金幣賣出這一瓶？瓶內居民、建築和庫存都會移走，"+(kind.value==="model"?"換成模型瓶。":keep.checked?"只保留土。":"換成空養殖瓶。")+sizeText+"照片會存入作品集。",{ok:"賣出",danger:true})))return;
      const image=photo($("view"));
      if(!sell(game,db,{confirmed:true,kind:kind.value,cols,keepSoil:keep.checked,photo:image,name:name.value,date:new Date().toLocaleDateString("zh-TW")}))return;
      activate(game.active);
      toast("售出獲得 "+now.score+" 金幣"+(cost?"，換瓶補了 "+cost+" 金幣":"")+"，照片已收進作品集。");
      try {
        await compact(p.portfolio);
        if(!save()){await compact(p.portfolio,true);save()}
      } catch {toast("無法縮小照片，請檢查儲存空間。")}
    });
    submit.classList.add("danger");
    const sale=node("div",null,"sale");sale.append(name,swap,sizeLabel,label,submit);
    body.append(sale);
  }

  function album() {
    body.replaceChildren(node("h2","作品集　"+p.portfolio.length+" 件"));
    body.append(button("展示品 · "+p.exhibits.length,model.exhibits));
    if(!p.portfolio.length)body.append(node("p","賣出第一瓶後，這裡會留下它的照片、名稱與成交紀錄。"));
    const grid=node("div",null,"album");
    for(const a of [...p.portfolio].reverse()) {
      let img;
      if(a.photo){img=node("img");img.src=a.photo;img.alt=a.name;img.loading="lazy";img.onerror=()=>img.replaceWith(node("div","照片遺失","noPhoto"));}
      else img=node("div","照片遺失","noPhoto");
      const fig=node("figure");fig.append(img,node("b",a.name),node("small",a.score+" 分 · "+a.date));
      grid.append(fig);
    }
    body.append(grid);
  }

  function listGoals() {
    const next=goals.findIndex((_,i)=>!p.done.includes(i));
    body.replaceChildren(node("h2","目標　"+p.done.length+" / "+goals.length),node("p","每項完成時自動獲得 "+reward+" 金幣。"));
    for(const [i,[title,tip]] of goals.entries()){
      const done=p.done.includes(i),li=node("section",null,"scorePart"+(i===next?" next":""));
      const status=done?"✓ ":i===next?"下一步　":(i+1)+". ";
      const progress=i===0?" ("+Math.min(3,p.caught.length)+"/3)":i===2&&!done?" ("+Math.floor(Math.max(...game.jars.map(j=>j.airMinutes??0))/60)+"/24 小時)":"";
      li.append(node("strong",status+title+progress),node("div",tip));
      body.append(li);
    }
  }

  // 每瓶共用一個離屏繪圖器，縮圖只在內容或遊戲時間變動時重拍。
  let key="",preview;
  function shelf() {
    model.sync();
    const root=$("shelf");
    if(root.hidden)return;
    const next=game.active+"|"+game.jars.map(w=>[w.seed,Math.floor(w.time/60),w.dioUid,w.sites?.map(s=>s.index).join(","),w.entities.length,w.lamp,w.logSeq].join("/")).join("|");
    if(next===key)return;
    key=next;
    root.replaceChildren();
    preview??=new Renderer(null,db);
    const source=node("canvas");source.width=432;source.height=768;
    for (const [i,w] of game.jars.entries()){
      const b=button("",()=>{if(!busy()&&switchJar(game,i))activate(i)});
      b.classList.toggle("on",i===game.active);
      b.title=w.kind==="model"?(i+1)+" · 模型瓶":(i+1)+" · "+goods.瓶子.find(x=>x.cols===w.cols.length)?.name+"（"+w.cols.length+" 欄）";
      b.setAttribute("aria-label",b.title);
      const pic=node("canvas");pic.width=52;pic.height=62;
      preview.draw(w,0,1);
      source.getContext("2d").putImageData(preview.img,0,0);
      pic.getContext("2d").drawImage(source,38,82,356,555,0,0,52,62);
      b.append(pic,document.createTextNode(String(i+1)));
      root.append(b);
    }
  }
  return {shop,plans,value,album,goals:listGoals,shelf,inventory:model.inventory,exhibits:model.exhibits,exhibit:model.exhibit};
}
