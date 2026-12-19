// 地底的蟻巢：把模擬裡的房間規劃（欄位偏移、地表下幾單位）換成畫面座標，畫出通道、房間、入口和挖出來的土堆。
// 螞蟻在地底的移動也用這裡算出的路徑（從入口一路走到某個房間）。
import { hex, mix, clamp } from "../../vendor/pixelfx/src/core/index.js";
import { INNER_LEFT, INNER_RIGHT, FLOOR_Y } from "./layout.js";
import { blit } from "./sprites.js";
import { PAL } from "./palette.js";
import { SOIL_PX_PER_UNIT } from "./terrain.js";

const HOLE=hex("#202039"), WALL=hex("#392839"), BED=hex("#31304b"), RIM=hex("#be8166");
const EGG=hex("#ffe6bf"), FOOD=[hex("#f3b76b"),hex("#abd35e"),hex("#da915d")];

/** 二次曲線取樣成間隔約 1 px 的點（通道先往下、再往側邊彎） */
function curve(a, b, wob) {
  const c = [a[0] + (b[0] - a[0]) * 0.1, b[1] - (b[1] - a[1]) * 0.15];
  const len = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 1.2));
  const pts = [];
  for (let i = 0; i <= len; i++) {
    const t = i / len, u = 1 - t;
    const x = u * u * a[0] + 2 * u * t * c[0] + t * t * b[0] + Math.sin(t * Math.PI * 2 + wob) * 1.6 * Math.sin(t * Math.PI);
    const y = u * u * a[1] + 2 * u * t * c[1] + t * t * b[1];
    const pt = [Math.round(x), Math.round(y)];
    const last = pts[pts.length - 1];
    if (!last || last[0] !== pt[0] || last[1] !== pt[1]) pts.push(pt);
  }
  return pts;
}

/**
 * 蟻巢在畫面上的樣子。
 * @returns { entrance:[x,y], rooms:[{x,y,rx,ry,kind,open,scale}], tunnels:[pts], pathTo(i), frontier, openRooms }
 */
export function nestGeometry(nest, cols, groundAt) {
  const m = nest.mem;
  const baseX = cols.center(nest.col);
  const ex = Math.round(baseX + (((nest.seed % 97) / 97) - 0.5) * cols.w * 0.4);
  const ey = Math.round(groundAt(ex));
  const open = m.open || 0;
  const prev = open > 0 ? m.rooms[open - 1].at : 0;
  const cur = m.rooms[open];
  const fprog = cur ? Math.max(0, Math.min(1, (m.dug - prev) / (cur.at - prev))) : 0;

  const rooms = m.rooms.map((r, i) => {
    let x = clamp(Math.round(baseX + r.dx * cols.w), INNER_LEFT+19, INNER_RIGHT-19);
    const rx = Math.round(10 * r.r + 3), ry = Math.max(4, Math.round(6.5 * r.r));
    // 陡坡邊緣的整間巢室都要埋在土下，必要時沿同一層往入口靠攏。
    const y = Math.round(Math.min(FLOOR_Y - 5 - ry, ey + r.d * SOIL_PX_PER_UNIT));
    while (x!==ex && Math.max(groundAt(x-rx-2),groundAt(x+rx+2))>y-ry-3) x+=Math.sign(ex-x);
    const surf = groundAt(x);
    const scale = i < open ? 1 : i === open ? Math.max(0, (fprog - 0.55) / 0.45) : 0;
    return { x, y, rx, ry, kind: r.kind, parent: r.parent, open: i < open, scale, deep: y - surf };
  });
  const tunnels = rooms.map((r, i) => {
    const from = r.parent < 0 ? [ex, ey + 2] : [rooms[r.parent].x, rooms[r.parent].y + rooms[r.parent].ry - 3];
    return curve(from, [r.x, r.y + r.ry - 3], (nest.seed % 13) + i * 1.7);
  });
  const cache = new Map();
  const pathTo = (i) => {
    if (i < 0) return [[ex, ey]];
    if (cache.has(i)) return cache.get(i);
    const r = rooms[i];
    let t = tunnels[i];
    if (i === open) t = t.slice(0, Math.max(1, Math.round(t.length * Math.min(1, fprog / 0.55))));
    const path = [...(r.parent < 0 ? [[ex, ey]] : pathTo(r.parent)), ...t];
    cache.set(i, path);
    return path;
  };
  return {
    entrance: [ex, ey], rooms, tunnels, pathTo, open,
    frontier: cur ? { idx: open, prog: fprog } : null,
    openRooms: rooms.flatMap((r,i) => r.open ? [i] : []),
  };
}

// 每次先畫整張網的外緣再畫內部，交會處不會出現封住通道的亮線。
export function drawNest(p,G,nest) {
  for (const [radius,dy,color] of [[5,1,RIM],[5,0,WALL],[3,0,HOLE]]) {
    for (let i=0;i<G.tunnels.length && i<=G.open;i++) {
      const pts=G.tunnels[i];
      const n=i<G.open ? pts.length : Math.round(pts.length*Math.min(1,G.frontier.prog/.55));
      for (let j=0;j<n;j++) {
        const [x,y]=pts[j];
        for (let k=-radius;k<=radius;k++) {
          const half=Math.floor(Math.sqrt(radius*radius-k*k));
          for (let dx=-half;dx<=half;dx++) p.put(x+dx,y+k+dy,color);
        }
      }
    }
  }
  for (const r of G.rooms) {
    if (r.scale<=0) continue;
    const rx=Math.max(2,Math.round(r.rx*r.scale)), ry=Math.max(2,Math.round(r.ry*r.scale));
    const {x,y}=r;
    p.ellipse(x,y+1,rx+2,ry+2,RIM);
    p.ellipse(x,y,rx+2,ry+2,WALL);
    p.ellipse(x,y,rx,ry+1,HOLE);
    p.ellipse(x,y+1,rx-1,ry-1,BED);
    p.rect(x-(rx>>1),y+ry-1,rx,1,hex("#655678"));
    if (!r.open) continue;
    if (r.kind==="food" || r.kind==="brood") {
      const brood=r.kind==="brood";
      const n=Math.min(10,Math.ceil(brood ? nest.mem.brood : nest.stock*1.3));
      for (let i=0;i<n;i++) {
        const sx=x-8+(i%5)*4+Math.floor(i/5), sy=y+ry-3-Math.floor(i/5)*3;
        p.ellipse(sx,sy,1.7,1.3,brood?EGG:FOOD[i%3]);
        p.put(sx-1,sy-1,EGG);
      }
    }
  }
  blit(p,"prop.ant_nest",G.entrance[0],G.entrance[1]+2);
}

/** 某段路徑上第 s 個點（可以是小數） */
export function along(path, s, out = [0,0]) {
  const i = Math.max(0, Math.min(path.length - 1, Math.floor(s)));
  const j = Math.min(path.length - 1, i + 1), f = Math.max(0, Math.min(1, s - i));
  out[0]=path[i][0] + (path[j][0] - path[i][0]) * f;
  out[1]=path[i][1] + (path[j][1] - path[i][1]) * f;
  return out;
}

/** 兩條路徑共同的開頭有幾個點 */
export function sharedPrefix(a, b) {
  let n = 0;
  while (n < a.length && n < b.length && a[n][0] === b[n][0] && a[n][1] === b[n][1]) n++;
  return n;
}

export const dirtFleck = (p, x, y, t, seed) => {
  if (Math.sin(t * 9 + seed) > 0.6) p.rect(Math.round(x + Math.sin(t * 5 + seed) * 3), Math.round(y - 2), 2, 2, mix(PAL.soil[5], PAL.soil[6], 0.5));
};
