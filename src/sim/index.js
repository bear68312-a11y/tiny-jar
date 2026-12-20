// 模擬核心的對外介面。這個資料夾不碰 DOM／Canvas，瀏覽器和 Node 都能用。
export { buildDb } from "./db.js";
export { createWorld, applyElement, addEntity, gameDay, gameHour, SAVE_VERSION, pickUp, putBack, canPickUp, HOLD_MAX } from "./world.js";
export { stepWorld, advance, settleWater } from "./step.js";
export { effectiveScale, realMsToGameMin } from "./clock.js";
export { offlineGameMinutes, catchUp, catchUpSync, summarize } from "./offline.js";
export { civInfo, humansOf, buildingsOf } from "./civ.js";
export { createWild, weatherInfo, surfaceVisible, catchChance, catchEntity, releaseInto, detach } from "./wild.js";
export { airStats } from "./needs.js";
