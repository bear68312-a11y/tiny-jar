import { W,H } from "../render/layout.js";
import { iconCanvas } from "../render/icons.js";

// 以內部像素記錄手勢，兩指縮放時保持指尖中點下的世界位置。
export function bindCamera(canvas, camera, tap) {
  const points = new Map();
  let start, pending;
  const point = e => {
    const r = canvas.getBoundingClientRect();
    return { x:(e.clientX-r.left)*W/r.width, y:(e.clientY-r.top)*H/r.height };
  };
  const span = ([a,b]) => Math.hypot(b.x-a.x,b.y-a.y);
  function cancelTap() {
    clearTimeout(pending?.timer);
    pending = null;
  }
  canvas.addEventListener("pointerdown", e => {
    canvas.setPointerCapture(e.pointerId);
    const pos = point(e);
    points.set(e.pointerId,pos);
    start = points.size === 1 ? pos : null;
    if (!start) cancelTap();
  });
  canvas.addEventListener("pointermove", e => {
    const old = points.get(e.pointerId);
    if (!old) return;
    const before = [...points.values()], pos = point(e);
    points.set(e.pointerId,pos);
    if (start && Math.hypot(pos.x-start.x,pos.y-start.y)<8) return;
    start = null;
    if (points.size===1) camera.pan(old.x-pos.x);
    if (points.size===2) {
      const after = [...points.values()];
      camera.pan((old.x-pos.x)/2);
      camera.zoomAt((after[0].x+after[1].x)/2,camera.zoom*span(after)/Math.max(1,span(before)));
    }
  });
  canvas.addEventListener("pointercancel", e => { points.delete(e.pointerId); start=null; });
  canvas.addEventListener("pointerup", e => {
    if (!points.delete(e.pointerId) || !start) return;
    start=null;
    const {x,y}=point(e);
    if (pending && Math.hypot(x-pending.x,y-pending.y)<32) {
      cancelTap();
      camera.zoomAt(x,camera.zoom>1 ? 1 : 2);
      return;
    }
    // 等候雙擊期間鎖定原本點到的個體，避免飛蟲移動後抓錯。
    const uid=camera.hitTest(x,y);
    cancelTap();
    pending={x,y,timer:setTimeout(()=>{ pending=null; tap(uid,x,y); },245)};
  });
  canvas.addEventListener("wheel",e=>{
    if(e.ctrlKey) return;
    e.preventDefault();
    if(e.shiftKey || Math.abs(e.deltaX)>Math.abs(e.deltaY)) camera.pan((e.deltaX || e.deltaY)*1.1);
    else camera.zoomAt(point(e).x,camera.zoom*Math.exp(-e.deltaY*.002));
  },{passive:false});
  return cancelTap;
}

export function swing(stage, tool, x, y) {
  const icon=iconCanvas(tool);
  icon.className="swing";
  icon.style.left=x/W*100+"%";
  icon.style.top=y/H*100+"%";
  stage.append(icon);
  const from={invite:"translate(-80%,-160%) rotate(-12deg)",net:"translate(-95%,-110%) rotate(-75deg)",jar:"translate(-50%,-150%)",trowel:"translate(0,-110%) rotate(35deg)"};
  const anim=icon.animate([{transform:from[tool]}, {transform:"translate(-50%,-55%)",offset:.65},
    {transform:"translate(-45%,-72%) scale(.8)",opacity:0}],{duration:360,easing:"ease-out"});
  anim.onfinish=()=>icon.remove();
}
