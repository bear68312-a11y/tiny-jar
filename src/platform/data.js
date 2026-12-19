// 瀏覽器端讀取 data/（和 tools/lib/load.mjs 產生相同結構）。
import { buildDb } from "../sim/index.js";

async function getJson(rel) {
  const res = await fetch(`data/${rel}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`讀取 data/${rel} 失敗（${res.status}）`);
  return res.json();
}

export async function loadDb() {
  const idx = await getJson("index.json");
  const [world, tags, elements, events, labels, tutorial, civ, wild, blueprints, models, species, rules] = await Promise.all([
    getJson(idx.world), getJson(idx.tags), getJson(idx.elements), getJson(idx.events),
    idx.labels ? getJson(idx.labels) : null, idx.tutorial ? getJson(idx.tutorial) : null,
    idx.civ ? getJson(idx.civ) : null,
    idx.wild ? getJson(idx.wild) : null,
    getJson(idx.blueprints), getJson(idx.models),
    Promise.all(idx.species.map(getJson)), Promise.all(idx.rules.map(getJson)),
  ]);
  const { db, problems } = buildDb({ world, tags, elements, events, labels, tutorial, civ, wild, blueprints, models, species, rules });
  if (problems.length) throw new Error("資料檔有錯誤：\n" + problems.join("\n"));
  return db;
}
