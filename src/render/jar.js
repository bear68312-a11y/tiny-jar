import { blit } from "./sprites.js";
import { CX, JAR, makeCols, W } from "./layout.js";

/** tint：瓶內背景的明暗（晚上就算開著檯燈，瓶子裡的景色也要跟著窗外變暗變藍） */
export function drawJarBack(p, tint, n=12) {
  const before=n===12?null:p.C.slice();
  blit(p, "room.jar.back", CX, JAR.bottom + 1, { tint });
  blit(p, "room.jar.garden", CX, JAR.bottom + 1, { tint });
  if (before) {
    const cols=makeCols(n);
    for (let y=88;y<=JAR.bottom;y++) {
      const h=Math.max(0,Math.floor(cols.half(y))), i=y*W;
      p.C.set(before.subarray(i,i+CX-h),i);
      p.C.set(before.subarray(i+CX+h,i+W),i+CX+h);
    }
  } else blit(p, "room.cork", CX, JAR.lipTop + 6);
}

export function drawJarFront(p,n=12) {
  if (n===8 || n===16) return blit(p,"room.jar.frame"+n,CX,JAR.bottom+1);
  blit(p, "room.jar.front", CX, JAR.bottom + 1);
  blit(p, "room.ribbon", CX - 88, 105);
}
