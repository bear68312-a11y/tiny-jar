// 生物補給：每種生物每個現實日 organism_daily 次（看廣告 +ad_bonus，階段 4 接上）。
// 材料和環境調節不受限制。

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

export function createSupply() {
  return { day: today(), used: {}, bonus: {} };
}

function refresh(s) {
  if (s.day !== today()) {
    s.day = today();
    s.used = {};
    s.bonus = {};
  }
}

/** 還剩幾次；不受限制的元素回傳 Infinity */
export function remaining(s, db, elementId, unlimited = false) {
  const el = db.elements[elementId];
  if (el.kind !== "organism" || unlimited) return Infinity;
  refresh(s);
  return db.supply.organism_daily + (s.bonus[elementId] || 0) - (s.used[elementId] || 0);
}

export function consume(s, db, elementId, unlimited = false) {
  if (remaining(s, db, elementId, unlimited) <= 0) return false;
  if (db.elements[elementId].kind === "organism" && !unlimited) s.used[elementId] = (s.used[elementId] || 0) + 1;
  return true;
}
