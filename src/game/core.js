// 跨瓶共用的收藏、金幣和工具。世界本身仍是可獨立推進的純資料。
import { addEntity, createWorld } from "../sim/world.js";
import { catchEntity, releaseInto } from "../sim/wild.js";
import { advance } from "../sim/step.js";
import { isAlive, surplus, harvestKeys } from "../sim/workshop.js";
import { updateReactions } from "../sim/people.js";
import { makeModel, stepModel, placeInModel, returnResidents, boxUsed, SHELF_LIMIT } from "./models.js";
import { releaseJob } from "./processing.js";
import { appraise } from "./value.js";

export const goals = [
  ["抓 3 種生物","到外面用捕蟲網、玻璃罐或小鏟子採集。"],
  ["種一棵樹","往村莊兩側的大樹下找樹苗，或買橡實，放進兩層以上的濕土。"],
  ["空氣保持良好一天","瓶中有生命時，讓空氣連續 24 小時高於 50%。"],
  ["邀請一位小小人","到商店買邀請信，趁白天去村莊找居民。"],
  ["蓋好第一座建築","先送入 1 木材，再放帳篷藍圖。記得餵食、開燈。"],
  ["估價","點估價看五項明細，不花金幣。"],
  ["賣出第一個瓶子","估價後確認販賣，照片會留在作品集。"],
  ["蓋一艘瓶中船","買帆船藍圖，替水池右側預留兩欄。"],
  ["完成第一個瓶中模型","把小小人和材料放進模型瓶，完成造景後選擇展示。"],
];
export const reward = 10;
export const newPlayer = (legacy=false) => ({ coins:60, modelPlans:[], exhibits:[], plans:legacy?["bp_tent"]:[], bag:{}, caught:[], done:[], portfolio:[], serial:1 });

export function catalog(db) {
  return {
    藍圖:db.blueprints.list,
    材料:Object.entries(db.blueprints.materials).map(([key,m]) => ({
      ...m, id:"mat_"+key, key,
    })),
    ...db.blueprints.shop,
    瓶子:[...db.blueprints.shop.瓶子,db.models.bottle],
  };
}

export function switchJar(game, i) {
  if (!Number.isInteger(i) || !game.jars[i]) return false;
  game.active = i;
  game.jar = game.jars[i];
  return true;
}

export function makeJar(db, seed, cols=12, clock) {
  const jar = createWorld(db,seed,{kind:"jar",cols});
  if (clock) {
    jar.started = jar.time = clock.time;
    jar.pendingMin = clock.pendingMin;
  }
  for (const col of jar.cols) Object.assign(col, { soil:4, nutrients:40, water:24 });
  return jar;
}

function fresh(game,db,cols,kind="jar") {
  const seed=game.wild.seed + ":jar:" + ++game.player.serial;
  return kind==="model" ? makeModel(seed,game.wild) : makeJar(db,seed,cols,game.wild);
}

export { boxUsed };

export function buy(game, db, id, qty=1) {
  const {player:p,wild,box} = game;
  const item = Object.values(catalog(db)).flat().find(x => x.id === id);
  if (!item || !Number.isSafeInteger(qty) || qty < 1 || (!item.key && qty !== 1)) return "商品或數量無效";
  if (item.price * qty > p.coins) return "金幣不足";
  if (db.kits[id]) {
    if (p.modelPlans.includes(id)) return "已擁有這張模型藍圖";
    p.modelPlans.push(id);
  } else if (db.plans[id]) {
    if (p.plans.includes(id)) return "已擁有這張藍圖";
    p.plans.push(id);
  } else if (item.key) {
    p.bag[item.key] = (p.bag[item.key] ?? 0) + qty;
  } else if (item.cols || id==="model") {
    if (game.jars.length >= 4) return "桌上最多放 4 個瓶子";
    game.jars.push(fresh(game,db,item.cols,id==="model"?"model":"jar"));
  } else if (item.sp) {
    if (boxUsed(game) >= db.wild.capture.box_max) return "採集盒已滿";
    const origin = createWorld(db,wild.seed + ":shop:" + ++p.serial);
    const e = addEntity(origin,db,item.sp,{col:0,stage:item.stage,origin:"shop"});
    e.born = wild.time;
    box.push(e);
  } else {
    if (p[id]) return "工具已擁有";
    p[id] = true;
    if (id === "netUpgrade") wild.netUpgrade = true;
  }
  p.coins -= item.price * qty;
  return "";
}

export function deliver(game, id, n=1, col=0) {
  const {jar,player:{bag}} = game;
  if (!["model","jar"].includes(jar.kind) || !Number.isInteger(n) || n <= 0 || !(bag[id] >= n)) return false;
  bag[id] -= n;
  const store=jar.kind==="model"?jar.store:jar.civ.store;
  store[id]=(store[id]??0)+n;
  if (jar.kind==="model") jar.storeCol=col;
  return true;
}

export function collect(game, db, uid, tool) {
  const {player:p,box,wild} = game;
  if (boxUsed(game) >= db.wild.capture.box_max) return {fail:"full"};
  if (tool === "invite" && !p.invite) return {fail:"locked"};
  const result = catchEntity(wild,db,uid,tool);
  const e = result.ent;
  if (!e) return result;
  box.push(e);
  if (e.sp === "human") p.invited = true;
  if (e.sp === "tree" && e.stage === db.species.tree.stageIndex.sapling && !p.dug) {
    p.dug = true;
    result.tip = "把樹苗放進瓶子裡，土要夠深（至少兩層），再澆水、開燈。";
  }
  if (!e.dead && ["animal","plant","fungus"].includes(db.species[e.sp].kingdom) && !p.caught.includes(e.sp)) p.caught.push(e.sp);
  return result;
}

export function placeFromBox(game, db, ent, col, x, dry=false) {
  const {jar,box,player:p} = game;
  const i = box.indexOf(ent);
  if (jar.kind==="model") return placeInModel(game,db,ent,col,x,dry);
  if (i < 0 || (ent.sp === "human" && jar.kind === "classic")) return null;
  // v0.8：樹可以種在建築後面（同一欄），樹冠從屋頂後面露出來
  if (!releaseInto(jar,db,ent,col)) return null;
  box.splice(i,1);
  if (ent.sp === "tree" && !ent.dead) p.planted = true;
  if (ent.sp === "human" && !p.welcomed) {
    p.welcomed = true;
    if (!p.plans.includes("bp_tent")) p.plans.push("bp_tent");
    jar.civ.store.cloth = (jar.civ.store.cloth ?? 0) + 2;
    jar.toasts.push({text:"送你露營帳篷藍圖和 2 塊布！再送入 1 木材就能搭帳篷。"});
  }
  return ent;
}

export function checkGoals(game) {
  const {player:p,jars} = game;
  const built = jars.flatMap(j => j.entities.filter(e => e.sp.startsWith("bp_") && e.state === "done"));
  const done = [p.caught.length >= 3,p.planted,jars.some(j=>j.airDay),p.invited,built.length,p.valued,p.portfolio.length,built.some(b=>b.sp==="bp_ship"),p.madeModel || p.exhibits.length];
  const messages = [];
  done.forEach((ok,i) => {
    if (!ok || p.done.includes(i)) return;
    p.done.push(i);
    p.coins += reward;
    messages.push("✓ " + goals[i][0] + "　+" + reward + " 金幣");
  });
  return messages;
}

/** 圖鑑記在玩家身上：把野外和每個瓶子的發現合併進來（保留最早的發現時間）。賣掉瓶子也不會不見。 */
export function syncCodex(game) {
  const book = game.player.codex ??= { species:{}, events:{} };
  for (const w of [game.wild, ...game.jars]) {
    if (!w?.discovered) continue;
    for (const kind of ["species","events"]) {
      for (const [k,t] of Object.entries(w.discovered[kind] ?? {})) {
        if (book[kind][k] === undefined || t < book[kind][k]) book[kind][k] = t;
      }
    }
  }
  return book;
}

export function quote(game,db) {
  game.player.valued = true;
  return appraise(game.jar,db);
}

// 展示保留整份工程資料，居民另行離瓶。拿回時沿用房間現在的時鐘。
export function displayModel(game,db,{photo,thumbnail,name,date}={}) {
  const {jar:w,player:p}=game;
  if (w.kind!=="model" || !photo || !thumbnail || p.exhibits.length>=SHELF_LIMIT) return false;
  const {score,sellable}=quote(game,db);
  if (!sellable) return false;
  syncCodex(game);
  const next=fresh(game,db,w.cols.length,"model");
  returnResidents(game,db,next);
  const {cols,decor,sites,store,storeCol,dioUid,jobs,rng,time}=w;
  const scene=structuredClone({cols,decor,sites,store,storeCol,dioUid,jobs,rng,time});
  p.exhibits.push({id:++p.serial,name:name?.trim() || "瓶中造景 "+p.serial,date:date??"第 "+(Math.floor(time/1440)+1)+" 天",score,scene,photo,thumbnail});
  p.madeModel=true;
  game.jars[game.active]=next;
  switchJar(game,game.active);
  return true;
}

const emptyModel=w=>w.kind==="model" && !w.entities.length && !w.decor.length && !w.sites.length && !w.jobs.length &&
  !w.cols.some(c=>c.soil || c.water) && !Object.values(w.store).some(Boolean);
export function restoreExhibit(game,db,id) {
  const {jars,player:p}=game;
  const i=p.exhibits.findIndex(e=>e.id===id && e.scene);
  if (i<0) return false;
  let slot=emptyModel(game.jar)?game.active:jars.findIndex(emptyModel);
  if (slot<0 && jars.length>=4) return false;
  if (slot<0) {
    slot=jars.length;
    jars.push(fresh(game,db,12,"model"));
  }
  const {time,...scene}=p.exhibits.splice(i,1)[0].scene;
  const w=jars[slot];
  Object.assign(w,scene);
  for (const s of w.sites) if (s.done) w.discovered.species[s.id]??=time;
  switchJar(game,slot);
  return true;
}

/** 賣瓶子時換大小：換大的補差價，一樣大或換小的免費（不退錢） */
export const jarSizes = (db) => db.blueprints.shop.瓶子.filter((b) => b.cols);
export function resizeCost(db, from, to) {
  const price = (n) => jarSizes(db).find((b) => b.cols === n)?.price ?? 0;
  return Math.max(0, price(to) - price(from));
}

export function sell(game,db,{confirmed,keepSoil=false,photo,name,date,kind="jar",cols}) {
  const {jar,player:p} = game;
  const {score,sellable} = appraise(jar,db);
  if (!confirmed || !sellable || !photo) return false;
  const size = jar.kind==="model" || kind==="model" ? jar.cols.length : cols ?? jar.cols.length;
  if (size !== jar.cols.length && !jarSizes(db).some((b) => b.cols === size)) return false;
  const cost = resizeCost(db, jar.cols.length, size);
  if (p.coins + score < cost) return false;
  syncCodex(game); // 賣掉前先把這個瓶子的發現存進圖鑑
  const model=jar.kind==="model";
  const next = fresh(game,db,size,model?"model":kind);
  if (model) {
    returnResidents(game,db,next);
    for (const job of jar.jobs) releaseJob(game,db,job);
    p.madeModel=true;
  }
  if (!model) for (const [i,c] of (next.cols??[]).entries()) {
    const old = jar.cols[i]; // 換成比較大的瓶子時，多出來的欄位沒有舊土
    c.soil = keepSoil && old ? old.soil : 0;
    c.humus = keepSoil && old ? old.humus : 0;
    c.nutrients = keepSoil && old ? old.nutrients : 0;
    c.water = 0;
  }
  p.portfolio.push({name:name?.trim() || "瓶中小世界 " + (p.portfolio.length+1), score, date, photo});
  p.coins += score - cost;
  game.jars[game.active] = next;
  switchJar(game,game.active);
  return true;
}

// 同一步先跑野外再跑各瓶，離開的居民在步尾回村，不受畫面幀率或離線批次長度影響。
export function advanceGame(game,db,min) {
  const {wild,jars} = game;
  const step = db.config.step_minutes;
  while (min > 0) {
    const part = Math.min(min,step-wild.pendingMin);
    min -= part;
    const stepped = advance(wild,db,part);
    for (const jar of jars) {
      if (jar.kind==="model") {
        jar.time=wild.time; jar.pendingMin=wild.pendingMin;
        updateReactions(jar,jar.time+jar.pendingMin);
        if (stepped) stepModel(game,db,jar);
        continue;
      }
      jar.outside = wild.weather?.state; // 瓶子放在窗邊：窗外的天氣決定有沒有陽光照進來
      advance(jar,db,part);
      if (!stepped || !jar.departures?.length) continue;
      for (const h of jar.departures.splice(0)) {
        delete h.removed;
        h.uid = wild.nextUid++;
        h.col = h.seed % 2 ? 0 : wild.cols.length-1;
        h.state = "traveler";
        h.mem = {traveler:true};
        h.flags = {};
        h.origin = "nature";
        wild.entities.push(h);
      }
    }
    wild.toasts.length = 0;
  }
  syncCodex(game);
}

export async function catchUpGame(game,db,min,{gentle=true,onProgress,yieldFn,batchMin=720}={}) {
  const jar = game.jar, worlds = [game.wild,...game.jars];
  const before = jar.time, fromSeq = jar.logSeq;
  const discoveredBefore = {events:new Set(Object.keys(jar.discovered.events)),species:new Set(Object.keys(jar.discovered.species))};
  if (gentle) for (const w of worlds) w.gentle = true;
  try {
    for (let left=min; left>0; left-=batchMin) {
      advanceGame(game,db,Math.min(left,batchMin));
      onProgress?.(1-Math.max(0,left-batchMin)/min);
      await yieldFn?.();
    }
  } finally {
    for (const w of worlds) delete w.gentle;
  }
  return {fromSeq,toSeq:jar.logSeq,discoveredBefore,gameMin:jar.time-before};
}

export const dailyLimit=6;
export function harvestLeft(w) {
  return dailyLimit-(w.harvest?.day===Math.floor(w.time/1440)?w.harvest.count:0);
}

export function harvest(game,db) {
  const {jar:w,player:{bag}}=game;
  if (w.kind!=="jar") return {};
  const free=surplus(w,db),taken={};
  let left=harvestLeft(w);
  for (const k of harvestKeys) {
    const n=Math.min(left,free[k]);
    if (!n) continue;
    w.civ.store[k]-=n;
    bag[k]=(bag[k]??0)+n;
    taken[k]=n;
    left-=n;
  }
  if (Object.keys(taken).length) {
    const h=w.entities.find(e=>e.sp==="human" && isAlive(e));
    w.harvest={day:Math.floor(w.time/1440),count:dailyLimit-left,at:w.time+w.pendingMin,
      courier:h && {uid:h.uid,seed:h.seed,stage:h.stage,col:h.col},taken};
  }
  return taken;
}
