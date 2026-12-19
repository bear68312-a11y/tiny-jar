import { createFrame, painterFor, hex } from "../../vendor/pixelfx/src/core/index.js";
import { drawPerson } from "./people.js";
import { blit, hasSprite, spriteInfo } from "./sprites.js";

const aliases = {
  acorn:"tree.seed", human:"human.adult.v0.idle", netUpgrade:"icon.net",
  small:"icon.jar", medium:"icon.jar", large:"icon.jar", mat_stone:"icon.stone",
  leaves:"icon.leaf_litter", trowel:"icon.shovel", dig:"icon.shovel", scoop:"icon.jar", seed:"wildflower.seed",
  flower:"wildflower.bloom", wildflower:"wildflower.bloom", mushroom:"mushroom.cap",
  grass:"grass.mature", moss:"moss.patch", tree:"tree.young", sapling:"tree.sapling",
  aphid:"aphid.nymph.idle", beetle_grub:"beetle.larva.idle", tadpole:"frog.tadpole.idle",
};

// 用原圖的錨點置中，圖鑑未發現的物種僅保留剪影。
export function iconCanvas(id, opts = {}) {
  const name = aliases[id] ?? ["icon."+id, "prop."+id, id+".adult.idle", id+".done", id, id+".idle"].find(hasSprite);
  const info = spriteInfo(name);
  const size = opts.person ? 34 : info ? Math.max(16, info.w, info.h) + 2 : 18;
  const f = createFrame(size, size), p = painterFor(f);
  if (opts.person) drawPerson(p,opts.person,"idle",16,32);
  else if (info) blit(p, name, (size-info.w)/2+info.ax, (size-info.h)/2+info.ay,{swap:opts.swap});
  else p.text("?", 6, 6, hex("#655678"));
  if (opts.silhouette) {
    const ink = hex("#5a5266");
    for (let i=0; i<f.color.length; i++) if (f.color[i]) f.color[i] = ink;
  }
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  cv.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(f.color.buffer), size, size), 0, 0);
  return cv;
}
