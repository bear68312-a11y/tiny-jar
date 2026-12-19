// 素材選單：拖曳到瓶子裡放入；也可以先點一下選取，再點瓶子裡的位置。
import { iconCanvas } from "../render/icons.js";
import { W, H, insideJar } from "../render/layout.js";

const DRAG_START_PX = 8;

/**
 * @param opts { tray, ghost, canvas, elements: [{id,name}], onDrop(id, x, y) → bool, onHover(x|null), countOf(id) }
 */
export function createTray(opts) {
  const { tray, ghost, canvas } = opts;
  const items = new Map();
  let selected = null;

  for (const el of opts.elements) {
    const div = document.createElement("div");
    div.className = "item";
    div.dataset.id = el.id;
    div.title = el.desc;
    div.setAttribute("aria-label", el.name + "，" + el.desc);
    div.append(iconCanvas(el.id));
    const label = document.createElement("span");
    label.textContent = el.name;
    div.append(label);
    const count = document.createElement("b");
    count.className = "count";
    div.append(count);
    tray.append(div);
    items.set(el.id, { div, count });
    bindDrag(div, el.id);
  }

  /** 螢幕座標 → 畫面內部像素；不在瓶子可放的範圍回傳 null */
  function toJar(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * W, y = ((clientY - r.top) / r.height) * H;
    if (!(opts.inside ?? insideJar)(x, y)) return null;
    return { x, y };
  }

  function bindDrag(div, id) {
    let start = null;
    div.addEventListener("pointerdown", (e) => {
      if (opts.countOf(id) <= 0) return opts.describe?.(id);
      opts.onSelect?.();
      try { div.setPointerCapture(e.pointerId); } catch { /* 同上 */ }
      start = { x: e.clientX, y: e.clientY, moved: false };
    });
    div.addEventListener("pointermove", (e) => {
      if (!start) return;
      if (!start.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) > DRAG_START_PX) {
        start.moved = true;
        ghost.replaceChildren(iconCanvas(id));
        ghost.hidden = false;
      }
      if (start.moved) {
        ghost.style.left = e.clientX + "px";
        ghost.style.top = e.clientY - 30 + "px"; // 圖示在手指上方，才不會被手指擋住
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
        if (pos) opts.onDrop(id, pos.x, pos.y);
      } else {
        select(selected === id ? null : id);
        if (selected) opts.describe?.(selected);
      }
    };
    div.addEventListener("pointerup", (e) => end(e, false));
    div.addEventListener("pointercancel", (e) => end(e, true));
  }

  function select(id) {
    selected = id;
    for (const [k, v] of items) v.div.classList.toggle("selected", k === id);
  }

  // 點選模式：選了素材之後點瓶子
  canvas.addEventListener("pointerdown", (e) => {
    if (!selected) return;
    const pos = toJar(e.clientX, e.clientY);
    if (pos && opts.onDrop(selected, pos.x, pos.y) && opts.countOf(selected) <= 0) select(null);
  });

  // 素材比一排放得下的多：右邊淡出，提示可以往右滑。
  // 電腦沒辦法用手指滑：滑鼠滾輪會變成左右捲動，兩側也有箭頭按鈕。
  const left = document.getElementById("trayL"), right = document.getElementById("trayR");
  const edge = () => {
    if (tray.hidden) { left.hidden = right.hidden = true; return; }
    const more = tray.scrollLeft + tray.clientWidth < tray.scrollWidth - 4;
    tray.classList.toggle("more", more);
    if (right) right.hidden = !more;
    if (left) left.hidden = tray.scrollLeft < 4;
  };
  const page = (dir) => tray.scrollBy({ left: dir * tray.clientWidth * 0.8, behavior: "smooth" });
  left?.addEventListener("click", () => page(-1));
  right?.addEventListener("click", () => page(1));
  tray.addEventListener("wheel", (e) => {
    if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return; // Ctrl+滾輪留給瀏覽器縮放
    e.preventDefault();
    tray.scrollLeft += e.deltaY;
  }, { passive: false });
  tray.addEventListener("scroll", edge, { passive: true });
  addEventListener("resize", edge);
  requestAnimationFrame(edge);

  return {
    clear: () => select(null),
    get selected() { return selected; },
    refresh() {
      edge();
      for (const [id, v] of items) {
        const n = opts.countOf(id);
        v.count.textContent = n === Infinity ? "" : String(n);
        v.count.hidden = n === Infinity;
        v.div.classList.toggle("empty", n <= 0);
      }
    },
  };
}
