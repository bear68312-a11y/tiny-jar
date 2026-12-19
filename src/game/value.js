import { appraiseDiorama } from "./diorama.js";
import { modelReport } from "./models.js";
import { hasPool, isAlive, isBloom } from "../sim/workshop.js";

// 只計入現存的食物鏈，缺少中間一層就從下一個物種重新計算。
function chainLength(life, db) {
  const tags = new Set(life.flatMap(e => [...db.species[e.sp].stages[e.stage].tagSet]));
  const adult = id => life.some(e => e.sp === id && db.species[id].stages[e.stage].stage === "adult");
  const has = id => life.some(e => e.sp === id);
  const leaf = tags.has("food_leaf"), nectar = tags.has("nectar");
  const aphid = has("aphid") ? 1 + Number(leaf) : 0;
  const lady = has("ladybug") ? aphid + 1 : 0;
  const pollinator = adult("bee") || adult("butterfly") ? 1 + Number(nectar) : 0;
  const flyer = Math.max(pollinator, adult("ladybug") ? lady : 0, Number(tags.has("flying_insect")));
  return Math.max(0,lady-1,aphid-1,flyer-1,has("spider") || adult("frog") ? flyer : 0, Number(leaf && has("snail")));
}

export function appraise(w,db) {
  // 模型瓶：舊式整組模型施工中時看工程進度；其他時候照造景估價（工藝、細節、建築、風格、美感）
  if (w.kind==="model") return w.project ? modelReport(w,db) : appraiseDiorama(w,db);
  const all = w.entities.filter(isAlive);
  const life = all.filter(e => ["plant","animal","fungus","human"].includes(db.species[e.sp].kingdom));
  const kinds = [...new Set(life.map(e => e.sp))];
  const plants = life.filter(e => db.species[e.sp].kingdom === "plant" && !db.species[e.sp].stages[e.stage].tagSet.has("seed"));
  const buildings = all.filter(e => db.plans[e.sp]);
  const pool = w.cols.some(hasPool);
  const sections = [];
  function section(name,lines) {
    const total = lines.reduce((sum,[,v])=>sum+v,0);
    sections.push({name,lines,total});
    return total;
  }
  const health = life.reduce((s,e)=>s+Math.max(0,Math.min(1,e.hp)),0) / (life.length || 1);
  const rare = kinds.filter(id => db.blueprints.rarity[id]);
  const base = kinds.length * 12, bonus = rare.reduce((s,id)=>s+db.blueprints.rarity[id],0);
  const days = Math.max(0,Math.floor((w.time-(w.started ?? db.config.start_hour*60))/1440));
  section("生命",[
    [kinds.length+" 種 × 12",base],
    ["稀有度 " + rare.map(id=>db.species[id].name+" +"+db.blueprints.rarity[id]).join("、"),bonus],
    ["平均健康 "+Math.round(100*health)+"% 折算",Math.round((base+bonus)*health)-base-bonus],
    ["存活 "+days+" 天（上限 60）",life.length ? Math.min(60,days*2) : 0],
  ]);
  const air = w.env.oxygen ?? db.config.jar.oxygen.start;
  const water = w.cols.reduce((s,c)=>s+c.water,0)/w.cols.length;
  const links = chainLength(life,db);
  section("生態平衡",[
    ["空氣 "+Math.round(air)+"%（高於 50%）",air>50?20:0],
    ["平均水分 "+water.toFixed(1)+"（20～80）",water>=20 && water<=80?20:0],
    ["沒有生病",life.length && !life.some(e=>e.flags.sick)?20:0],
    ["食物鏈 "+links+" 個連結",links*10],
  ]);
  const value = section("建築",buildings.map(e=>{
    const b=db.plans[e.sp], built=e.state==="done";
    return [b.name+(built?"":"（施工中，半價）"),b.value*(built?1:.5)];
  }));
  const themes = {};
  for (const e of buildings) for (const tag of db.plans[e.sp].theme) themes[tag]=(themes[tag]??0)+1;
  // 主題搭配：看 blueprints.json 的 theme_match，配到幾樣就加幾次分（每樣 +10，最多 +30）
  const want = db.blueprints.theme_match ?? {};
  const has = (k) => k === "pool" ? pool : k === "bloom" ? plants.some(e => isBloom(e,db)) : kinds.includes(k);
  const nameOf = (k) => k === "pool" ? "水池" : k === "bloom" ? "開花" : db.species[k]?.name ?? k;
  const matched = (tag) => (want[tag] ?? []).filter(has);
  const [tag,n] = Object.entries(themes).sort(([a,x],[b,y]) => y-x || matched(b).length-matched(a).length)[0] ?? ["",0];
  const percent = 15*Math.max(0,n-1);
  const got = matched(tag), missingKinds = (want[tag] ?? []).filter(k => !has(k));
  section("風格",[
    [(db.blueprints.themes[tag] ?? "尚無主題")+" · "+n+" 棟，建築加成 "+percent+"%",Math.round(value*percent/100)],
    [tag ? (got.length ? "主題搭配："+got.map(nameOf).join("、") : "主題搭配（可以加："+missingKinds.map(nameOf).join("、")+"）") : "主題搭配（先蓋一棟藍圖建築）", Math.min(30, got.length*10)],
  ]);
  const cover = new Set(plants.map(e=>e.col)).size / w.cols.length;
  const flowers = plants.filter(e=>isBloom(e,db)).length;
  const heights = w.cols.map(c=>c.soil);
  section("美感",[
    ["植物覆蓋 "+Math.round(100*cover)+"%",Math.round(cover*30)],
    ["開花 "+flowers+" 朵",flowers*4],
    ["地形起伏",Math.min(20,Math.round((Math.max(...heights)-Math.min(...heights))*4))],
    ["有水池",pool?15:0],
  ]);
  const sellable = !!(life.length || buildings.length || all.some(e=>db.species[e.sp].archetype==="building"));
  return {score:Math.round(sections.reduce((s,q)=>s+q.total,0)),sections,sellable};
}
