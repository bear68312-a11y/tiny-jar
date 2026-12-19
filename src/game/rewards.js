// 自願觀看廣告的小禮物。每種每天有次數上限；不看也完全不影響正常遊玩。
//   timeskip：時光沙漏，瓶子立刻過 6 小時（不開溫和模式，就是正常地快轉）
//   supply：補給包，指定一種生物今天多放 1 次
//   hint：觀察筆記，得到一個還沒發現的生態現象的線索（記在圖鑑）

export const GIFTS = [
  { id: "timeskip", icon: "⏳", name: "時光沙漏", desc: "讓瓶子立刻過 6 小時，看看會發生什麼。", daily: 3, minutes: 360 },
  { id: "supply", icon: "🎒", name: "補給包", desc: "選一種生物，今天可以多放 1 次。", daily: 3 },
  { id: "hint", icon: "🔎", name: "觀察筆記", desc: "得到一個還沒發現的生態現象的線索。", daily: 3 },
];

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

export function createRewardState(saved) {
  const s = saved ?? { day: today(), used: {}, hints: [] };
  s.hints ??= [];
  return s;
}

export function giftsLeft(s, gift) {
  if (s.day !== today()) { s.day = today(); s.used = {}; }
  return gift.daily - (s.used[gift.id] || 0);
}

export function useGift(s, gift) {
  giftsLeft(s, gift);
  s.used[gift.id] = (s.used[gift.id] || 0) + 1;
}

/** 觀察筆記：從還沒發現、也還沒拿過線索的事件裡挑一個；回傳 { id, hint } 或 null */
export function pickHint(s, world, db) {
  const pool = Object.entries(db.events).filter(([k, d]) => d.discover && d.hint && world.discovered.events[k] === undefined && !s.hints.includes(k));
  if (!pool.length) return null;
  const [id, d] = pool[Math.floor(Math.random() * pool.length)];
  s.hints.push(id);
  return { id, hint: d.hint };
}
