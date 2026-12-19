// 放大觀察：雙擊（或雙指以外的單指操作）放大到指定點，放大後單指拖曳可以移動視野，再雙擊或按「縮小」還原。
// 電腦上也可以用滑鼠滾輪縮放。放大只改變畫布的 CSS transform，像素依然清楚，點選和放素材都照常運作。

const ZOOM_IN = 2.5;
const TAP_MOVE = 8;
const DOUBLE_MS = 320;

export function createZoom(canvas, stage, { onTap, onChange }) {
  let z = 1, ox = 0, oy = 0;
  let down = null, lastTap = null;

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
    const now = performance.now();
    if (lastTap && now - lastTap.t < DOUBLE_MS && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) {
      const [sx, sy] = stagePoint(e);
      zoomAt(sx, sy, z > 1 ? 1 : ZOOM_IN);
      lastTap = null;
      return;
    }
    lastTap = { t: now, x: e.clientX, y: e.clientY };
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
    reset() { lastTap = down = null; z = 1; ox = oy = 0; apply(); },
  };
}
