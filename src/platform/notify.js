// 本機通知（包成 App 後使用 @capacitor/local-notifications；網頁版不做任何事）。
// 玩家離開 App 時，預估「下一朵花什麼時候開」，到時候提醒一次。

const BLOOM_ID = 101;

function plugin() {
  return globalThis.Capacitor?.Plugins?.LocalNotifications ?? null;
}

/** 預估下一次開花還要多少遊戲分鐘；沒有快開花的植物回傳 null */
export function minutesToNextBloom(world, db) {
  let best = null;
  for (const e of world.entities) {
    if (e.dead) continue;
    const sp = db.species[e.sp];
    const bloomIdx = sp.stageIndex?.bloom;
    if (bloomIdx === undefined || e.stage >= bloomIdx || e.stage === 0) continue; // 種子還沒醒不算
    let h = sp.stages[e.stage].duration_h - e.stageH;
    for (let i = e.stage + 1; i < bloomIdx; i++) h += sp.stages[i].duration_h;
    if (best === null || h < best) best = h;
  }
  return best === null ? null : best * 60;
}

/** 離開 App 時呼叫：安排「花開了」通知（現實時間 = 遊戲分鐘 / 倍率） */
export async function scheduleAwayNotifications(world, db, scale) {
  const LN = plugin();
  if (!LN) return;
  try {
    const perm = await LN.checkPermissions();
    if (perm.display !== "granted") {
      const req = await LN.requestPermissions();
      if (req.display !== "granted") return;
    }
    await LN.cancel({ notifications: [{ id: BLOOM_ID }] });
    const gameMin = minutesToNextBloom(world, db);
    if (gameMin === null) return;
    const ms = (gameMin / scale) * 60000;
    if (ms < 5 * 60000 || ms > 24 * 3.6e6) return; // 太快或太久都不提醒
    await LN.schedule({
      notifications: [{ id: BLOOM_ID, title: "瓶中小生態", body: "你的瓶子裡，有一朵花快要開了 🌸", schedule: { at: new Date(Date.now() + ms) } }],
    });
  } catch (e) {
    console.warn("通知安排失敗", e);
  }
}

/** 回到 App 時取消（玩家已經在看了） */
export async function cancelAwayNotifications() {
  const LN = plugin();
  if (LN) await LN.cancel({ notifications: [{ id: BLOOM_ID }] }).catch(() => {});
}
