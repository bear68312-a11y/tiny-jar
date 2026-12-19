import { blit, hasSprite, spriteInfo } from "../sprites.js";

// 植物與地面道具都以底邊中央為準，乾枯時仍保留原來的生長階段。
const colors = ["", ".gold", ".lilac", ".cream"];
export function drawGround(p, ent, sp, o) {
  const { x,y,stage,dead } = o;
  const prop = ent.sp === "stone" || ent.sp === "leaf_litter";
  const fallen = ent.sp === "tree" && dead;
  const base = prop ? "prop." + ent.sp : fallen ? "tree.fallen" : ent.sp + "." + stage;
  const dry = dead || stage === "withered" || o.hp < .45 || o.state === "wilting" || o.state === "drying";
  const suffix = dry ? ".dry" : base === "wildflower.bloom" ? colors[ent.seed % 4] : "";
  const name = suffix && hasSprite(base + suffix) ? base + suffix : base;
  const flip = !!(ent.seed & 4) && ent.sp !== "tree";
  const height = spriteInfo(name)?.h ?? 6;
  if (!blit(p, name, x, y, {flip})) p.rect(x-2, y-3, 5, 3, 0xff559d76);
  return { height, top: [x,y-height+1], leaves: [], flip };
}
