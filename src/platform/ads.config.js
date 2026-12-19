// 廣告設定。包成 App 並申請 AdMob 後，把「獎勵廣告」的廣告單元 ID 填在 rewardedId。
// 留空（null）時一律使用測試用模擬廣告。上架前記得把 testing 改成 false。
export const AD_CONFIG = {
  rewardedId: null, // 例如 "ca-app-pub-xxxxxxxxxxxxxxxx/yyyyyyyyyy"
  testing: true,
  mockSeconds: 3,
};
