// 離線進度：玩家離開期間的時間，依上限換算成遊戲時間，用溫和模式分批推進，最後整理成摘要。
// 和前台使用完全相同的模擬步驟，所以「關掉再開」與「一直開著」的生態規則一致（只多了溫和模式）。

import { advance } from "./step.js";

/** 離開 elapsedMs 現實毫秒，換算成要補算的遊戲分鐘（已套用上限與遞減） */
export function offlineGameMinutes(db, elapsedMs, scale) {
  const o = db.config.offline;
  const h = Math.max(0, elapsedMs / 3.6e6);
  const effH = Math.min(h, o.full_h) + Math.max(0, Math.min(h, o.until_h) - o.full_h) * o.half_rate;
  return effH * 60 * scale;
}

/**
 * 推進離線時間。分批執行（每批 batchMin 遊戲分鐘），批與批之間呼叫 onProgress，讓畫面可以顯示進度。
 * 回傳 { fromSeq, toSeq, discoveredBefore }，交給 summarize() 整理。
 */
export async function catchUp(world, db, gameMin, { batchMin = 720, onProgress = null, yieldFn = null, gentle = true } = {}) {
  const fromSeq = world.logSeq || 0;
  const discoveredBefore = {
    events: new Set(Object.keys(world.discovered.events)),
    species: new Set(Object.keys(world.discovered.species)),
  };
  const startTime = world.time;
  if (gentle) world.gentle = true; // 玩家在場的快轉（時光沙漏）不用溫和模式
  try {
    let left = gameMin;
    while (left > 0) {
      const m = Math.min(batchMin, left);
      advance(world, db, m);
      left -= m;
      onProgress?.(1 - left / gameMin);
      if (yieldFn) await yieldFn();
    }
  } finally {
    delete world.gentle;
  }
  return { fromSeq, toSeq: world.logSeq || 0, discoveredBefore, gameMin: world.time - startTime };
}

/** 同步版本（測試與工具用） */
export function catchUpSync(world, db, gameMin) {
  const fromSeq = world.logSeq || 0;
  const discoveredBefore = {
    events: new Set(Object.keys(world.discovered.events)),
    species: new Set(Object.keys(world.discovered.species)),
  };
  const startTime = world.time;
  world.gentle = true;
  try { advance(world, db, gameMin); } finally { delete world.gentle; }
  return { fromSeq, toSeq: world.logSeq || 0, discoveredBefore, gameMin: world.time - startTime };
}

/**
 * 把離線期間的事件紀錄整理成摘要：
 * { lines: [{ icon, text, col }], discoveries: [文字], days }
 * 規則：events.json 裡有 summary 樣板的事件會計數；出生、死亡依物種分組；新發現另外列出。
 */
export function summarize(world, db, info) {
  const entries = world.log.filter((e) => e.seq > info.fromSeq && e.seq <= info.toSeq);
  const lines = [];
  const name = (sp) => db.species[sp]?.name ?? sp;

  // 有 summary 樣板的事件
  const byEv = new Map();
  for (const e of entries) {
    const def = db.events[e.ev];
    if (!def?.summary) continue;
    const g = byEv.get(e.ev) || { n: 0, col: e.col };
    g.n++;
    byEv.set(e.ev, g);
  }
  for (const [ev, g] of byEv) {
    const def = db.events[ev];
    lines.push({ icon: def.icon ?? "✦", text: def.summary.replace("{n}", g.n), col: g.col, order: def.order ?? 50 });
  }

  // 出生（依物種）
  const births = new Map();
  for (const e of entries) if (e.ev === "birth" && e.sp && db.species[e.sp]?.archetype !== "puddle") births.set(e.sp, (births.get(e.sp) || 0) + 1);
  const unit = (sp) => db.species[sp]?.unit ?? "個";
  for (const [sp, n] of births) lines.push({ icon: "＋", text: `多了 ${n} ${unit(sp)}${name(sp)}`, col: null, order: 60 });

  // 死亡（依物種與原因）
  const deaths = new Map();
  for (const e of entries) {
    if (e.ev !== "death" || !e.sp) continue;
    const k = e.sp + "|" + (e.cause || "");
    deaths.set(k, (deaths.get(k) || 0) + 1);
  }
  for (const [k, n] of deaths) {
    const [sp, cause] = k.split("|");
    const why = { 壽終: "走完了一生", 被蜘蛛捕食: "被蜘蛛吃掉了" }[cause] ?? (cause || "死亡");
    lines.push({ icon: "－", text: `${n} ${unit(sp)}${name(sp)}${why}`, col: null, order: 70 });
  }
  lines.sort((a, b) => a.order - b.order);

  // 新發現
  const discoveries = [];
  for (const [ev, t] of Object.entries(world.discovered.events)) {
    if (info.discoveredBefore.events.has(ev)) continue;
    if (db.events[ev]?.text) discoveries.push(db.events[ev].text);
  }
  for (const sp of Object.keys(world.discovered.species)) {
    if (!info.discoveredBefore.species.has(sp) && db.species[sp]?.codex?.group !== "素材") discoveries.push(`圖鑑新增：${name(sp)}`);
  }

  return { lines, discoveries, days: info.gameMin / 1440 };
}
