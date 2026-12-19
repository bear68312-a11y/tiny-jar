import { drawGround } from "./ground.js";
import { blit } from "../sprites.js";

export function drawTree(p, ent, sp, o) {
  const g = drawGround(p, ent, sp, o);
  if (o.dead || g.height < 50) return g;
  const {x,y} = o;
  // 樹冠的分枝對應 art/trees.px.js 的枝幹與葉簇。
  const k = g.height / 170;
  g.perches = [[-33,75],[28,79],[-20,122],[38,107],[1,154]].map(
    ([dx,dy]) => [x+Math.round(dx*k),y-Math.round(dy*k)]);
  g.leaves = g.perches;
  g.hang = [x+29,y-68];
  if (sp.stages[ent.stage].tagSet.has("sap")) {
    g.sap = [x-1,y-Math.round(29*k)];
    blit(p, "prop.sap", g.sap[0], g.sap[1]+3);
  }
  return g;
}
