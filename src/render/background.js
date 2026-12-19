import { blit } from "./sprites.js";
import { TABLE_Y } from "./layout.js";
import { PAL } from "./palette.js";

// 房間圖已含窗景與燈串，額外光層補回夜色下的燈芯與反光。
export function drawBackground(p, sky, lamp, sunOn) {
  if (!blit(p, sky.night ? "room.night" : "room.day", 0, 0)) p.C.fill(sky.wallB);
  blit(p, "room.table", 0, TABLE_Y);
  blit(p, lamp ? "room.lamp.on" : "room.lamp.off", 406, 638);
  blit(p, "room.desk", 0, TABLE_Y);
  if (sky.night) {
    p.glow(63, 128, 74, PAL.glass[2], .17);
    for (const [x,y] of [[5,41],[37,58],[69,61],[101,47],[147,32],[179,49],[211,56],[243,52],[275,39],[305,44],[337,64],[369,68],[401,52],[433,21]]) {
      p.glow(x, y, 13, PAL.sun[1], .38);
    }
  } else p.glow(84, 168, 166, PAL.sun[2], sky.ray * .08);
  if (sunOn) p.glow(160, 259, 190, PAL.sun[2], .13);
  if (lamp) {
    p.glow(405, 496, 87, PAL.sun[1], .29);
    p.glow(365, 567, 144, PAL.sun[1], .10);
    // 檯燈在桌板上投下扁長的暖光。
    for (let y=TABLE_Y; y<704; y++) for (let x=245; x<p.w; x++) {
      const k = 1 - ((x-396)/153)**2 - ((y-641)/61)**2;
      if (k>0) p.add(x,y,PAL.sun[1],k*k*.22);
    }
  }
}
