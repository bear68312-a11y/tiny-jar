import { drawGround } from "./ground.js";

// 花心與葉片的實際位置也供蝴蝶、幼蟲及蜘蛛使用。
export function drawPlant(p, ent, sp, o) {
  const g = drawGround(p, ent, sp, o);
  const dir = g.flip ? -1 : 1;
  if (o.stage === "bloom") g.top = [o.x + dir, o.y - 36];
  for (const [dx,dy] of [[-5,8],[5,11],[-5,18],[5,23],[-5,28]]) {
    if (dy+3 < g.height) g.leaves.push([o.x + dx*dir, o.y-dy]);
  }
  return g;
}
