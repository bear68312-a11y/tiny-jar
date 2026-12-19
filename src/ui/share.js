// 截圖分享：把目前的畫面放大 2 倍（像素保持清楚），底部加上「瓶中小生態．第 N 天」，
// 手機用系統分享選單，不支援時改成下載 PNG。

const SCALE = 2;

export async function shareSnapshot(renderer, dayNumber) {
  const img = renderer.img; // 最近一幀（已套用環境光）
  const W = img.width, H = img.height;
  const src = document.createElement("canvas");
  src.width = W; src.height = H;
  src.getContext("2d").putImageData(img, 0, 0);

  const out = document.createElement("canvas");
  out.width = W * SCALE; out.height = H * SCALE;
  const g = out.getContext("2d");
  g.imageSmoothingEnabled = false;
  g.drawImage(src, 0, 0, out.width, out.height);

  // 底部的小標籤（蓋在桌面上）
  const text = `瓶中小生態．第 ${dayNumber} 天`;
  g.font = `600 ${22 * SCALE}px "Noto Sans TC", "Microsoft JhengHei", "PingFang TC", sans-serif`;
  const tw = g.measureText(text).width, padX = 16 * SCALE, bh = 40 * SCALE;
  const bx = (out.width - tw) / 2 - padX, by = out.height - bh - 28 * SCALE;
  g.fillStyle = "rgba(251, 244, 234, 0.9)";
  g.beginPath();
  g.roundRect(bx, by, tw + padX * 2, bh, bh / 2);
  g.fill();
  g.fillStyle = "#3b3346";
  g.textBaseline = "middle";
  g.fillText(text, bx + padX, by + bh / 2 + 2 * SCALE);

  const blob = await new Promise((res) => out.toBlob(res, "image/png"));
  const file = new File([blob], `瓶中小生態-第${dayNumber}天.png`, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "我的瓶中小生態" });
      return "shared";
    } catch (e) {
      if (e.name === "AbortError") return "cancelled";
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return "downloaded";
}
