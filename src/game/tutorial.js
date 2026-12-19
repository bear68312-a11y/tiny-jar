// 新手甜蜜期：跟著指引放素材，期間時間大幅加速，大約 2～3 分鐘看到發芽、開花、蝴蝶採蜜。
// 教學用的是同一套模擬規則，只是加快時間、開啟溫和模式（不會意外死光）。
// 這個檔案不碰畫面，狀態可以直接存進存檔。

/**
 * @param def data/tutorial.json
 * @param saved 存檔中的 { step, doneAt, skipped }；null 代表全新的瓶子
 * @param isNew 是否是剛建立的新瓶子（舊存檔沒有教學紀錄時視為已完成）
 */
export function createTutorial(def, saved, isNew) {
  const st = saved ?? (isNew ? { step: 0, doneAt: null, skipped: false } : { step: def.steps.length, doneAt: null, skipped: true });

  const t = {
    get active() { return st.step < def.steps.length; },
    get step() { return def.steps[st.step] ?? null; },
    get index() { return st.step; },

    /** 目前的額外時間倍率（教學中 boost；結束後指數遞減回 1） */
    boost(nowMs) {
      if (t.active) return t.step.boost === true ? def.boost : t.step.boost || 1;
      if (st.doneAt === null || st.doneAt === undefined) return 1;
      const k = (nowMs - st.doneAt) / (def.decay_min * 60000);
      if (k >= 1 || k < 0) return 1;
      return Math.pow(def.boost, 1 - k);
    },

    /** 教學中放素材前檢查位置；回傳提示文字代表不接受（不扣次數），null 代表可以 */
    validate(elementId, col, world, db) {
      const s = t.step;
      if (!t.active || !s.until?.placed) return null;
      if (s.until.placed !== elementId) return null; // 放別的東西不限制
      if (s.require_soil && !(world.cols[col].soil > 0)) return "種子要放在泥土上喔";
      if (s.near) {
        const near = world.entities.some((e) => e.sp === s.near && !e.dead && Math.abs(e.col - col) <= 1);
        if (!near) return "倒在種子的正上方或旁邊比較好";
      }
      return null;
    },

    // 採集教學只在動作成功後前進，已經開燈時直接完成。
    action(id, jar) {
      if (!t.active || t.step.id !== id) return false;
      st.step++;
      if (t.step?.id === "lamp" && jar.lamp) st.step++;
      if (!t.active) t.finish(Date.now());
      return true;
    },

    /** 玩家放了某個元素 */
    onPlaced(elementId) {
      const s = t.step;
      if (t.active && s.until?.placed === elementId) { st.step++; return true; }
      return false;
    },

    /** 每幀檢查事件條件；回傳步驟有沒有改變 */
    update(world) {
      const s = t.step;
      if (!t.active || !s.until?.event) return false;
      if (world.discovered.events[s.until.event] === undefined) return false;
      st.step++;
      return true;
    },

    /** 最後一步按下「開始」 */
    finish(nowMs) {
      st.step = def.steps.length;
      st.doneAt = nowMs;
    },

    skip() {
      st.step = def.steps.length;
      st.skipped = true;
      st.doneAt = null;
    },

    toJSON() { return { ...st }; },
  };
  return t;
}
