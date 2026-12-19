// 規則條件的小型語言。只接受「路徑 比較符號 數值或路徑」，例如 "col.humidity >= 35"。
// 不使用 eval：先解析成函式，之後每一步重複使用。

const OPS = {
  ">": (a, b) => a > b,
  "<": (a, b) => a < b,
  ">=": (a, b) => a >= b,
  "<=": (a, b) => a <= b,
  "==": (a, b) => a === b,
  "!=": (a, b) => a !== b,
};

const ROOTS = new Set(["env", "col", "self", "time", "target"]);
const PATTERN = /^\s*([a-z_][a-z0-9_.]*)\s*(>=|<=|==|!=|>|<)\s*(-?\d+(?:\.\d+)?|[a-z_][a-z0-9_.]*)\s*$/i;

function compilePath(path, where) {
  const parts = path.split(".");
  if (!ROOTS.has(parts[0]) || parts.length !== 2) {
    throw new Error(`${where}：不認得的路徑「${path}」（可用 env.x、col.x、self.x、target.x、time.x）`);
  }
  const [root, key] = parts;
  // 計數欄位（n_xxx）沒有出現代表 0
  const dflt = key.startsWith("n_") || key === "hunger" || key === "stock" || key === "humus" ? 0 : undefined;
  return (ctx) => {
    const o = ctx[root];
    if (!o) return undefined;
    const v = o[key];
    return v === undefined ? dflt : v;
  };
}

/** 把一條條件字串編譯成 (ctx) => boolean */
export function compileCondition(text, where = "條件") {
  const m = PATTERN.exec(text);
  if (!m) throw new Error(`${where}：無法解析「${text}」`);
  const left = compilePath(m[1], where);
  const op = OPS[m[2]];
  const right = /^-?\d/.test(m[3]) ? (() => { const n = Number(m[3]); return () => n; })() : compilePath(m[3], where);
  return (ctx) => {
    const a = left(ctx), b = right(ctx);
    if (a === undefined || b === undefined) return false;
    return op(a, b);
  };
}

/** 編譯 "by" 用的路徑（例如 growth_mul 的 by: "col.nutrients"） */
export function compileValue(path, where = "數值") {
  return compilePath(path, where);
}
