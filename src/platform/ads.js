// 獎勵廣告。遊戲只呼叫 showRewarded(placement)，不知道背後是哪一種廣告：
//   - 包成 App 且填了廣告 ID：使用 AdMob（@capacitor-community/admob 外掛）
//   - 其他情況（網頁、開發中）：使用「測試用模擬廣告」
// 看廣告永遠是自願的；不看廣告也能正常玩。

import { AD_CONFIG } from "./ads.config.js";

/** @returns {{ kind: string, showRewarded(placement: string): Promise<{ rewarded: boolean }> }} */
export function createAds() {
  const AdMob = globalThis.Capacitor?.Plugins?.AdMob;
  if (AdMob && AD_CONFIG.rewardedId) return admobAds(AdMob);
  return mockAds();
}

// ---------------- 測試用模擬廣告 ----------------
function mockAds() {
  return {
    kind: "mock",
    showRewarded(placement) {
      return new Promise((resolve) => {
        const el = document.createElement("div");
        el.className = "mock-ad";
        el.innerHTML = `<div class="box"><p class="tag">測試用模擬廣告</p><p class="msg">這裡之後會播放真正的獎勵廣告</p><p class="count"></p><button class="chip">關閉</button></div>`;
        document.getElementById("stage").append(el);
        const count = el.querySelector(".count"), btn = el.querySelector("button");
        let left = AD_CONFIG.mockSeconds;
        const tick = () => {
          count.textContent = left > 0 ? `${left} 秒後可以領取獎勵` : "可以領取獎勵了！";
          btn.textContent = left > 0 ? "關閉（不領獎勵）" : "領取獎勵";
          btn.classList.toggle("primary", left <= 0);
        };
        tick();
        const timer = setInterval(() => { left--; tick(); if (left <= 0) clearInterval(timer); }, 1000);
        btn.onclick = () => {
          clearInterval(timer);
          el.remove();
          resolve({ rewarded: left <= 0, placement });
        };
      });
    },
  };
}

// ---------------- AdMob（包成 App 後使用）----------------
// 依 @capacitor-community/admob 的 API 撰寫；需在 App 專案中安裝外掛並填好 ads.config.js 才會啟用。
function admobAds(AdMob) {
  let ready = null;
  const init = () => (ready ??= AdMob.initialize({ initializeForTesting: AD_CONFIG.testing }));
  return {
    kind: "admob",
    async showRewarded(placement) {
      try {
        await init();
        await AdMob.prepareRewardVideoAd({ adId: AD_CONFIG.rewardedId, isTesting: AD_CONFIG.testing });
        const reward = await AdMob.showRewardVideoAd();
        return { rewarded: !!reward, placement };
      } catch (e) {
        console.warn("廣告無法播放", e);
        return { rewarded: false, placement, error: String(e?.message ?? e) };
      }
    },
  };
}
