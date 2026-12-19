// 柔和療癒色板，以及依時間變化的天色。
import { hex, mix } from "../../vendor/pixelfx/src/core/index.js";

const H = (list) => list.map(hex);

export const PAL = {
  wood: H(["#5e3f2e", "#7a5139", "#946548", "#ad7c58", "#c7976d", "#ddb58a"]),
  soil: H(["#392839", "#553445", "#75454a", "#975754", "#b86e51", "#da915d", "#e4c796"]),
  humus: H(["#34263b", "#452f42", "#543644", "#694048", "#876055", "#ab794e", "#c89e80"]),
  soilWet: H(["#231814", "#2e1f1a", "#3a2820", "#47322a", "#573e31", "#6a4c3b", "#7f5e48"]),
  pebble: H(["#6d625e", "#8d8079", "#b2a59b", "#d4c8bc"]),
  glass: H(["#7e9aa3", "#a9c6cc", "#d4ecee", "#ffffff"]),
  water: H(["#337677", "#79b7cb", "#a3d9df", "#d5eeec"]),
  cork: H(["#6e4e34", "#8f6a49", "#b08860", "#cfa97c", "#e6c79c"]),
  litter: H(["#4a3426", "#6d4f36", "#8e6b48", "#b08a5e"]),
  sun: H(["#f2b45a", "#ffd88a", "#fff3cf"]),
  white: hex("#ffffff"),
};

// 天色關鍵影格：hour、牆面上/下、窗外天空上/下、環境光倍率 [r,g,b]、窗光強度
const KEYS = [
  { h: 0, wallT: "#22243f", wallB: "#2d2f50", skyT: "#141832", skyB: "#232a4c", amb: [0.56, 0.6, 0.84], ray: 0.0 },
  { h: 5, wallT: "#2a2b4b", wallB: "#38375a", skyT: "#252a52", skyB: "#4b3f6a", amb: [0.6, 0.62, 0.84], ray: 0.0 },
  { h: 6.5, wallT: "#e9c4b7", wallB: "#f2d7c3", skyT: "#f3b9a0", skyB: "#fde0b8", amb: [1.0, 0.9, 0.86], ray: 0.5 },
  { h: 9, wallT: "#f3e5d2", wallB: "#eedac2", skyT: "#a9d4ea", skyB: "#d9eef3", amb: [1, 0.98, 0.95], ray: 0.9 },
  { h: 15, wallT: "#f4e6d3", wallB: "#efdbc3", skyT: "#a3cfe8", skyB: "#d6ecf3", amb: [1, 1, 0.97], ray: 1.0 },
  { h: 17.5, wallT: "#f0c4a8", wallB: "#f3d3b5", skyT: "#f0a07e", skyB: "#fbd39d", amb: [1.0, 0.88, 0.8], ray: 0.6 },
  { h: 19, wallT: "#3d3762", wallB: "#4b426a", skyT: "#2c2b58", skyB: "#5a4772", amb: [0.66, 0.63, 0.86], ray: 0.0 },
  { h: 24, wallT: "#22243f", wallB: "#2d2f50", skyT: "#141832", skyB: "#232a4c", amb: [0.56, 0.6, 0.84], ray: 0.0 },
];
for (const k of KEYS) for (const f of ["wallT", "wallB", "skyT", "skyB"]) k[f] = hex(k[f]);

/** 某個小時（0–24，可有小數）的天色 */
export function skyAt(hour) {
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].h <= hour) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = (hour - a.h) / (b.h - a.h);
  return {
    wallT: mix(a.wallT, b.wallT, t), wallB: mix(a.wallB, b.wallB, t),
    skyT: mix(a.skyT, b.skyT, t), skyB: mix(a.skyB, b.skyB, t),
    amb: a.amb.map((v, j) => v + (b.amb[j] - v) * t),
    ray: a.ray + (b.ray - a.ray) * t,
    night: hour < 5.5 || hour > 19.5,
  };
}
