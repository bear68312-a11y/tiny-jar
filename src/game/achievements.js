// v0.9 成就：和「目標」（新手教學，照順序）分開，不用照順序，達成時跳提示並給金幣。
// 每次檢查都看目前的存檔狀態，所以老玩家開遊戲時，看得出來的成就會直接補發。
import { livingOf } from "../sim/world.js";

const pooled = (c) => (c.pool ?? 0) > 8;
const jarsOf = (g) => g.jars.filter((j) => j.kind === "jar" || j.kind === "classic");
const ev = (g, ids) => g.jars.some((j) => ids.some((id) => j.discovered?.events?.[id] !== undefined));
// 在瓶子裡出生的下一代（野外的不算）
const BIRTHS = ["birth", "snail_born", "worm_born", "pillbug_born", "human_born", "spider_born", "bee_born", "ant_born", "tadpole", "ladybug_larva", "caterpillar", "firefly_larva_eat", "bird_egg", "frog_egg", "beetle_egg", "mosquito_egg"];
const bigSite = (s) => s.done && ((s.factor ?? 1) > 1 || (s.floors ?? 1) > 1 || (s.scale ?? 1) > 1);

export const ACHIEVEMENTS = [
  { id: "first_resident", icon: "🧑", name: "初來乍到", tip: "第一次把小小人放進瓶子", coins: 20,
    test: (g) => g.player.welcomed || g.jars.some((j) => livingOf(j, "human").length > 0) },
  { id: "civ_spark", icon: "🔥", name: "文明的火花", tip: "開著「讓小小人自己發展」，他們第一次自己蓋好建築", coins: 50,
    test: (g) => g.jars.some((j) => j.entities.some((e) => e.origin === "auto" && e.state === "done" && !e.removed)) },
  { id: "new_era", icon: "🌾", name: "新時代", tip: "任一個瓶子的文明進到第 2 個時代", coins: 80,
    test: (g) => g.jars.some((j) => (j.civ?.era ?? 0) >= 1) },
  { id: "pond_frog", icon: "🐸", name: "一池春水", tip: "瓶子裡有積水的水池，而且有青蛙", coins: 40,
    test: (g) => jarsOf(g).some((j) => j.cols.some(pooled) && livingOf(j, "frog").length > 0) },
  { id: "forest", icon: "🌳", name: "小森林", tip: "同一個瓶子裡有 3 棵長大的樹", coins: 50,
    test: (g) => jarsOf(g).some((j) => livingOf(j, "tree").filter((t) => t.stage === 4).length >= 3) },
  { id: "bird_nest", icon: "🪺", name: "有鳥來築巢", tip: "綠繡眼在瓶子裡築巢生蛋", coins: 60, hidden: true,
    test: (g) => ev(g, ["bird_egg"]) },
  { id: "next_gen", icon: "🐣", name: "生生不息", tip: "瓶子裡的生物繁殖出下一代", coins: 40,
    test: (g) => ev(g, BIRTHS) },
  { id: "masterpiece", icon: "🏅", name: "名作", tip: "賣出一個 300 分以上的瓶子", coins: 100, hidden: true,
    test: (g) => g.player.portfolio.some((a) => a.score >= 300) },
  { id: "architect", icon: "🏛", name: "微縮建築師", tip: "模型瓶完成一座拉寬或加高過的建築", coins: 60,
    test: (g) => g.jars.some((j) => j.kind === "model" && (j.sites ?? []).some(bigSite)) ||
      g.player.exhibits.some((e) => (e.scene?.sites ?? []).some(bigSite)) },
  { id: "collector", icon: "📖", name: "圖鑑收藏家", tip: "圖鑑收錄 20 種", coins: 100,
    test: (g) => Object.keys(g.player.codex?.species ?? {}).length >= 20 },
];

/** 檢查成就；新達成的發金幣，回傳要顯示的提示 */
export function checkAchievements(game, db) {
  const got = game.player.achievements ??= {};
  const out = [];
  for (const a of ACHIEVEMENTS) {
    if (got[a.id] !== undefined) continue;
    let ok = false;
    try { ok = a.test(game, db); } catch { ok = false; }
    if (!ok) continue;
    got[a.id] = Date.now();
    game.player.coins += a.coins;
    out.push("🏆 達成成就「" + a.name + "」　+" + a.coins + " 金幣");
  }
  return out;
}

export function renderAchievements(body, game) {
  const got = game.player.achievements ?? {};
  const n = ACHIEVEMENTS.filter((a) => got[a.id] !== undefined).length;
  const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
  body.replaceChildren(el("h2", "成就　" + n + " / " + ACHIEVEMENTS.length), el("p", "不用照順序，達成時自動領到金幣。", "sub"));
  const list = el("div", null, "achList");
  for (const a of ACHIEVEMENTS) {
    const done = got[a.id] !== undefined, secret = a.hidden && !done;
    const row = el("section", null, "ach" + (done ? " done" : ""));
    row.append(el("span", secret ? "❔" : a.icon, "achIcon"));
    const text = el("div");
    text.append(el("strong", secret ? "隱藏成就" : a.name), el("div", secret ? "達成後才會揭曉。" : a.tip, "sub"));
    row.append(text, el("b", done ? "✓ " + new Date(got[a.id]).toLocaleDateString("zh-TW") : "+" + a.coins));
    list.append(row);
  }
  body.append(list);
}
