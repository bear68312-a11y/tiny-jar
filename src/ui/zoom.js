// 放大觀察：用畫面旁邊的「＋／－」按鈕（或電腦的滑鼠滾輪）縮放，放大後單指拖曳可以移動視野。
// 點一下就是選取，不再用雙擊放大（雙擊容易誤觸，也會讓點選變慢）。放大只改變畫布的 CSS transform，像素依然清楚，點選和放素材都照常運作。

const TAP_MOVE = 8;

export function createZoom(canvas, stage, { onTap, onChange }) {
  let z = 1, ox = 0, oy = 0;
  let down = null;

  canvas.style.transformOrigin = "0 0";
  const apply = () => {
    const w = stage.clientWidth, h = stage.clientHeight;
    ox = Math.min(0, Math.max(w - w * z, ox));
    oy = Math.min(0, Math.max(h - h * z, oy));
    canvas.style.transform = z === 1 ? "" : `translate(${ox}px, ${oy}px) scale(${z})`;
    onChange?.(z);
  };

  /** 以舞台上的點 (sx, sy) 為中心縮放到 nz 倍 */
  const zoomAt = (sx, sy, nz) => {
    const cx = (sx - ox) / z, cy = (sy - oy) / z;
    z = Math.max(1, Math.min(4, nz));
    ox = sx - cx * z;
    oy = sy - cy * z;
    if (z === 1) ox = oy = 0;
    apply();
  };
  const stagePoint = (e) => {
    const r = stage.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  canvas.addEventListener("pointerdown", (e) => {
    try { canvas.setPointerCapture(e.pointerId); } catch { /* 合成事件或指標已離開時無法鎖定，不影響操作 */ }
    down = { x: e.clientX, y: e.clientY, ox, oy, moved: false, id: e.pointerId };
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!down || e.pointerId !== down.id) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (!down.moved && Math.hypot(dx, dy) > TAP_MOVE) down.moved = true;
    if (down.moved && z > 1) {
      ox = down.ox + dx;
      oy = down.oy + dy;
      apply();
    }
  });
  canvas.addEventListener("pointerup", (e) => {
    if (!down || e.pointerId !== down.id) return;
    const d = down;
    down = null;
    if (d.moved) return;
    onTap?.(e.clientX, e.clientY);
  });
  canvas.addEventListener("pointercancel", () => (down = null));
  canvas.addEventListener("wheel", (e) => {
    if (e.ctrlKey) return; // Ctrl+滾輪留給瀏覽器縮放，不然放大後會縮不回來
    e.preventDefault();
    const [sx, sy] = stagePoint(e);
    zoomAt(sx, sy, z * (e.deltaY < 0 ? 1.25 : 0.8));
  }, { passive: false });
  addEventListener("resize", apply);

  return {
    get zoomed() { return z > 1; },
    get level() { return z; },
    /** 以畫面中央為準放大（f > 1）或縮小（f < 1） */
    zoomBy(f) { zoomAt(stage.clientWidth / 2, stage.clientHeight / 2, z * f); },
    reset() { down = null; z = 1; ox = oy = 0; apply(); },
  };
}
