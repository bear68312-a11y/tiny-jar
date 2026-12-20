// 介面面板：資訊卡（點生物）、圖鑑、事件紀錄、離線摘要。全部只讀取世界狀態。
import { missing, materialText, treeProblem } from "../sim/workshop.js";
import { iconCanvas } from "../render/icons.js";
import { GIFTS, giftsLeft } from "../game/rewards.js";
import { civInfo, canPickUp } from "../sim/index.js";

export { personName } from "../sim/people.js";
import { personName } from "../sim/people.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const dayOf = (t) => Math.floor(t / 1440) + 1;
const clock = (t) => `${String(Math.floor((t % 1440) / 60)).padStart(2, "0")}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

export function stageLabel(db, sp, ent) {
  const st = sp.stages[ent.stage];
  return st.label ?? db.labels.stages[st.stage] ?? st.stage;
}

function bar(label, v, cls = "") {
  const pct = Math.round(Math.max(0, Math.min(1, v)) * 100);
  return `<div class="bar ${cls}"><span>${label}</span><i><b style="width:${pct}%"></b></i></div>`;
}

// ---------------- 資訊卡 ----------------
export function renderInfoCard(el, world, db, uid, { portrait, detail = "", snapshot } = {}) {
  const ent = snapshot ?? world.entities.find((e) => e.uid === uid);
  if (!ent) { el.hidden = true; return false; }
  const sp = db.species[ent.sp];
  const st = sp.stages[ent.stage];
  const stage = stageLabel(db, sp, ent);
  const state = ent.dead ? (ent.flags.captured ? "被蛛絲纏住了" : "遺體，慢慢分解中") : db.labels.states[ent.state] ?? "";
  const lines = [];
  const lifeless = sp.archetype === "stone" || sp.archetype === "puddle" || sp.archetype === "litter" || sp.archetype === "nest" || sp.archetype === "building";
  if (ent.sp === "tree" && !ent.dead && ent.stage < sp.stageIndex.mature && world.kind === "jar") {
    const problem = treeProblem(world,db,ent);
    if (problem) lines.push('<p class="problem">'+esc(problem)+'</p>');
  }
  if (sp.archetype === "building") {
    if (db.plans[ent.sp] && ent.state === "construct") {
      const lack = materialText(db,missing(world,db,ent));
      lines.push('<p class="problem">'+Math.floor(100*ent.stock)+'%　'+(lack ? "還缺 "+lack : "材料齊全")+'</p>');
    }
    if (ent.state === "construct") lines.push(bar(ent.mem.upgrade ? `改建成${db.species[ent.mem.upgrade].name}` : "施工進度", ent.stock, "prog"));
    const ci = civInfo(world, db);
    if (ci) lines.push(`<p class="state">${ci.icon} ${ci.name}・${ci.pop} 人・可住 ${ci.housing} 人</p>`);
  }
  if (sp.archetype === "human") {
    const ci = civInfo(world, db);
    if (world.kind === "jar") {
      const mood = Math.round(ent.mem.mood ?? 100);
      lines.push(bar("心情 "+mood,mood/100,mood<35?"low":"prog"));
      lines.push('<p class="state">'+[ent.flags.starving?"肚子餓，請放入食物":"存糧 "+world.civ.food.toFixed(1),
        ent.mem.home?"已有住所":"需要帳篷或小屋",mood<35?"心情低落，暫停工作":"",mood<25?"再不改善就要離開了":""].filter(Boolean).join("・")+'</p>');
    } else if (world.kind==="model") {
      const mood=Math.round(ent.mem.mood??65);
      lines.push(bar("心情 "+mood,mood/100,"prog"));
      lines.push('<p class="state">'+(ent.mem.home?"已有住所":"還沒有住處")+"・裝飾 "+world.decor.length+" 件・熟練度 "+ent.skill+"</p>");
    } else if (ci) lines.push(`<p class="state">${ci.icon} ${ci.name}時代・人口 ${ci.pop}・存糧 ${Math.floor(ci.food)}・木材 ${Math.floor(ci.wood)}${ci.era >= 3 ? `・磚 ${Math.floor(ci.brick)}` : ""}</p>`);
  }
  if (world.kind !== "wild" && sp.archetype === "nest" && ent.mem?.rooms) {
    const m = ent.mem, total = m.rooms.length;
    const ants = world.entities.filter((e) => !e.dead && e.mem?.home === ent.uid).length;
    lines.push(bar(`房間 ${m.open} / ${total}`, m.open / total, "prog"));
    lines.push(bar("儲糧", (ent.stock || 0) / 12, "nectar"));
    lines.push(`<p class="state">${ants ? `住著 ${ants} 隻螞蟻${world.entities.some((e) => e.uid === m.queen && !e.dead) ? "（有蟻后）" : "（沒有蟻后，不會再增加）"}` : "已經沒有螞蟻住在這裡了"}</p>`);
  }
  if (!ent.dead && !lifeless) lines.push(bar("生命", ent.hp, ent.hp < 0.4 ? "low" : ""));
  if (world.kind!=="model" && !ent.dead && st.hunger_per_h) lines.push(bar("飽足", 1 - ent.hunger / 100, ent.hunger > 70 ? "low" : ""));
  if (!ent.dead && st.tagSet.has("nectar")) lines.push(bar("花蜜", ent.stock / (st.stock_max || 1), "nectar"));
  if (sp.archetype === "puddle") lines.push(bar("水量", ent.stock / (st.stock_max || 1), "water"));
  if (ent.dead || sp.archetype === "litter") lines.push(bar("剩下", Math.min(1, ent.mass / (sp.biomass || 1)), "mass"));
  if (!lifeless && !ent.dead && st.duration_h < 1e5) lines.push(bar(`${stage}的進度`, ent.stageH / st.duration_h, "prog"));
  const origin = world.kind === "wild" ? "野外" : ent.origin === "player" ? "你放進來的" : "在瓶子裡自然出現的";
  const age = ent.age_h >= 24 ? `${(ent.age_h / 24).toFixed(1)} 天` : `${Math.max(1, Math.round(ent.age_h))} 小時`;
  el.innerHTML = `
    <button class="close" aria-label="關閉">✕</button>
    <div class="head"><div class="ico"></div><div><h3>${esc(sp.archetype === "human" ? personName(ent) : sp.name)}${stage ? `<small>${esc(sp.archetype === "human" ? `${sp.name}・${stage}` : stage)}</small>` : ""}</h3><p class="state">${esc(state)}</p></div></div>
    <p class="state">${esc(detail)}${ent.flags.sick ? " ・缺光生病" : ""}${ent.flags.breathless ? " ・缺氧" : ""}</p>
    ${lines.join("")}
    <p class="desc">${esc(world.kind==="model" && ent.sp==="human" ? "住在模型瓶裡不用餵食、供氧或開燈。增添裝飾與住處能改善心情。" : sp.desc)}</p>
    <p class="meta">${origin}・第 ${dayOf(ent.born)} 天出現${lifeless || ent.dead ? "" : `・已經 ${age}`}</p>
    ${world.kind==="model" && ent.sp==="human" ? '<button class="pick">收回採集盒</button>' : ""}
    ${world.kind === "jar" && canPickUp(world, db, ent) ? '<button class="pick">移到採集盒</button>' : ""}`;
  el.querySelector(".ico").append(portrait ?? iconCanvas(ent.sp));
  el.hidden = false;
  return true;
}

// ---------------- 圖鑑 ----------------
export function renderCodex(el, world, db, hints = []) {
  const groups = db.labels.groups.length ? db.labels.groups : [...new Set(Object.values(db.species).map((s) => s.codex?.group ?? "其他"))];
  const all = Object.values(db.species);
  const found = all.filter((s) => world.discovered.species[s.id] !== undefined).length;
  const evs = Object.entries(db.events).filter(([, d]) => d.discover && d.text);
  const evFound = evs.filter(([k]) => world.discovered.events[k] !== undefined).length;
  let html = `<h2>圖鑑</h2><p class="sub">物種 ${found} / ${all.length}　・　生態現象 ${evFound} / ${evs.length}</p>`;
  for (const g of groups) {
    const list = all.filter((s) => (s.codex?.group ?? "其他") === g);
    if (!list.length) continue;
    html += `<h4>${esc(g)}</h4><div class="grid">`;
    for (const s of list) {
      const t = world.discovered.species[s.id];
      html += t !== undefined
        ? `<div class="card found" data-sp="${s.id}"><div class="ico"></div><b>${esc(s.name)}</b><p>${esc(s.desc)}</p><small>第 ${dayOf(t)} 天發現</small></div>`
        : `<div class="card" data-sp="${s.id}" data-sil="1"><div class="ico"></div><b>？？？</b><p>${esc(s.codex?.hint || "還沒有發現。")}</p></div>`;
    }
    html += `</div>`;
  }
  html += `<h4>生態現象</h4><ul class="events">`;
  for (const [k, d] of evs) {
    const t = world.discovered.events[k];
    html += t !== undefined ? `<li class="found">${esc(d.text)}<small>第 ${dayOf(t)} 天</small></li>`
      : hints.includes(k) ? `<li class="clue">🔎 線索：${esc(d.hint)}</li>` : `<li>？？？</li>`;
  }
  html += `</ul>`;
  el.querySelector(".body").innerHTML = html;
  for (const c of el.querySelectorAll(".card")) c.querySelector(".ico").append(iconCanvas(c.dataset.sp, { silhouette: !!c.dataset.sil }));
}

// ---------------- 事件紀錄 ----------------
const HIDDEN_LOG = new Set(["birth"]);
export function renderJournal(el, world, db) {
  const list = world.log.filter((e) => !HIDDEN_LOG.has(e.ev)).slice(-300).reverse();
  let html = `<h2>生態紀錄</h2><p class="sub">最近 ${list.length} 筆（最新的在上面）</p>`;
  let day = null;
  for (const e of list) {
    const d = dayOf(e.t);
    if (d !== day) { html += `${day === null ? "" : "</ul>"}<h4>第 ${d} 天</h4><ul class="log">`; day = d; }
    const cls = e.ev === "placed" ? "you" : db.events[e.ev]?.discover ? "" : "dim";
    html += `<li class="${cls}"><time>${clock(e.t)}</time>${esc(e.text)}</li>`;
  }
  if (day !== null) html += "</ul>";
  else html += `<p class="empty">還沒有任何紀錄。放點東西進瓶子吧！</p>`;
  el.querySelector(".body").innerHTML = html;
}

// ---------------- 離線摘要 ----------------
/** 離開多久的文字 */
export function awayText(ms) {
  const h = Math.floor(ms / 3.6e6), m = Math.round((ms % 3.6e6) / 60000);
  return h > 0 ? `${h} 小時${m ? ` ${m} 分` : ""}` : `${m} 分鐘`;
}
export const spanText = (days) => (days >= 1 ? `${days.toFixed(1)} 天` : `${Math.round(days * 24)} 小時`);

/** head：{ title, sub }，例如「歡迎回來」「你離開了 8 小時，瓶子裡過了 8.0 天。」 */
export function renderSummary(el, summary, head) {
  const lines = summary.lines.slice(0, 12).map((l) => `<li><span>${esc(l.icon)}</span>${esc(l.text)}</li>`).join("");
  const more = summary.lines.length > 12 ? `<li class="dim">……還有 ${summary.lines.length - 12} 件事，記在生態紀錄裡</li>` : "";
  const disc = summary.discoveries.length ? `<h4>新發現</h4><ul class="disc">${summary.discoveries.map((d) => `<li>✦ ${esc(d)}</li>`).join("")}</ul>` : "";
  el.querySelector(".body").innerHTML = `
    <h2>${esc(head.title)}</h2>
    <p class="sub">${esc(head.sub)}</p>
    ${lines || more ? `<ul class="sum">${lines}${more}</ul>` : `<p class="empty">瓶子裡很安靜，沒什麼大變化。</p>`}
    ${disc}`;
  el.hidden = false;
}

// ---------------- 小禮物（自願看廣告）----------------
export function renderGifts(el, rewards, supply, db, adsKind) {

  let html = `<h2>小禮物</h2><p class="sub">看一段短廣告換一份小禮物。完全自願，不看也能正常玩。${adsKind === "mock" ? "（目前是測試用模擬廣告）" : ""}</p>`;
  for (const g of GIFTS) {
    if (g.id === "supply") continue; // 生物只從野外採集
    const left = giftsLeft(rewards, g);
    html += `<div class="gift ${left <= 0 ? "used" : ""}"><div class="gi">${g.icon}</div><div class="gt"><b>${esc(g.name)}</b><p>${esc(g.desc)}</p><small>今天還可以 ${Math.max(0, left)} 次</small>`;
    html += `<div class="choices"><button class="chip primary" data-gift="${g.id}" ${left <= 0 ? "disabled" : ""}>▶ 看廣告</button></div>`;
    html += `</div></div>`;
  }
  el.querySelector(".body").innerHTML = html;
}
