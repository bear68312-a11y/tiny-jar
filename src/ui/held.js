// 「旁邊」的小托盤：從瓶子裡拿出來的東西放在這裡（時間停住），可以再拖回瓶子，或先點一下再點瓶子的位置。
// 這裡的東西不會回到素材列。
import { iconCanvas } from "../render/icons.js";
import { W, H, insideJar } from "../render/layout.js";

const DRAG_START_PX = 8;

/** opts: { el, ghost, canvas, held() → 個體陣列, names(ent) → 名稱, onPlace(i, x, y) → bool, onHover(x|null) } */
export function createHeld(opts) {
  const { el, ghost, canvas } = opts;
  let selected = null;

  const toJar = (clientX, clientY) => {
    const r = canvas.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * W, y = ((clientY - r.top) / r.height) * H;
    if (!insideJar(x, y)) return null;
    return { x, y };
  };

  function refresh() {
    const list = opts.held();
    el.hidden = list.length === 0;
    if (selected !== null && selected >= list.length) selected = null;
    el.replaceChildren();
    const label = document.createElement("span");
    label.className = "label";
    label.textContent = "旁邊";
    el.append(label);
    list.forEach((ent, i) => {
      const d = document.createElement("div");
      d.className = "slot" + (selected === i ? " selected" : "");
      d.title = opts.names(ent);
      d.append(iconCanvas(ent.sp));
      bind(d, i, ent);
      el.append(d);
    });
  }

  function bind(d, i, ent) {
    let start = null;
    d.addEventListener("pointerdown", (e) => {
      try { d.setPointerCapture(e.pointerId); } catch { /* 合成事件 */ }
      start = { x: e.clientX, y: e.clientY, moved: false };
    });
    d.addEventListener("pointermove", (e) => {
      if (!start) return;
      if (!start.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) > DRAG_START_PX) {
        start.moved = true;
        ghost.replaceChildren(iconCanvas(ent.sp));
        ghost.hidden = false;
      }
      if (start.moved) {
        ghost.style.left = e.clientX + "px";
        ghost.style.top = e.clientY - 30 + "px";
        const pos = toJar(e.clientX, e.clientY - 30);
        opts.onHover(pos ? pos.x : null);
      }
    });
    const end = (e, cancel) => {
      if (!start) return;
      const s = start;
      start = null;
      ghost.hidden = true;
      opts.onHover(null);
      if (cancel) return;
      if (s.moved) {
        const pos = toJar(e.clientX, e.clientY - 30);
        if (pos && opts.onPlace(i, pos.x, pos.y)) { selected = null; refresh(); }
      } else { selected = selected === i ? null : i; refresh(); }
    };
    d.addEventListener("pointerup", (e) => end(e, false));
    d.addEventListener("pointercancel", (e) => end(e, true));
  }

  // 點選模式：選了之後點瓶子
  canvas.addEventListener("pointerdown", (e) => {
    if (selected === null) return;
    const pos = toJar(e.clientX, e.clientY);
    if (pos && opts.onPlace(selected, pos.x, pos.y)) { selected = null; refresh(); }
  });

  return { refresh, get selected() { return selected; }, clear() { selected = null; refresh(); } };
}
