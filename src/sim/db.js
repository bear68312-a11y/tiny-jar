// 把 data/ 的原始 JSON 編譯成模擬用的資料庫：建立標籤集合、編譯規則條件，並檢查資料錯誤。
// 遊戲（瀏覽器 fetch）和工具（Node 讀檔）都先取得原始 JSON，再交給 buildDb。

import { compileCondition, compileValue } from "./conditions.js";

const EFFECT_OPS = new Set(["growth_mul", "set_state", "hp", "col", "env", "mass", "spawn", "emit", "flag", "hunger", "stock", "kill", "remove", "move"]);
const COL_STATS = new Set(["soil", "nutrients", "water", "humus"]);
const ENV_STATS = new Set(["vapor"]);
const MATCH_KEYS = new Set(["tags_all", "tags_any", "tags_none", "stage_in", "stage_not", "dead", "state", "state_not", "flag", "flag_not", "origin"]);
const ARCHETYPES = new Set(["plant", "flyer", "crawler", "weaver", "moss", "fungus", "stone", "litter", "puddle", "nest", "burrower", "hopper", "grass", "tree", "human", "building", "hive", "bird"]);

/**
 * @param raw { world, tags, elements, events, species: [], rules: [{rules: []}] }
 * @returns { db, problems } problems 是錯誤訊息陣列；有錯誤時 db 仍會盡量建立，但不應拿來執行。
 */
export function buildDb(raw) {
  const problems = [];
  const knownTags = new Set(Object.values(raw.tags).filter(Array.isArray).flat());
  const checkTags = (list, where) => {
    for (const t of list || []) if (!knownTags.has(t)) problems.push(`${where}：未登記的標籤「${t}」（請加到 data/tags.json）`);
  };

  // ---- 物種 ----
  const species = {};
  const allStages = new Set();
  // 藍圖沿用建築個體，圖集、資訊卡與存檔都以藍圖 id 查找。
  const plans = {};
  const bp = raw.blueprints;
  if (bp?.list?.length !== 20 || Object.keys(bp?.materials ?? {}).length !== 6) problems.push("需要 20 張藍圖和 6 種建材");
  for (const [id, m] of Object.entries(bp?.materials ?? {})) {
    if (!m.name || !m.desc || !(m.price > 0)) problems.push("建材資料錯誤：" + id);
  }
  for (const b of bp?.list ?? []) {
    if (!b.id?.startsWith("bp_") || plans[b.id] || !b.desc || !b.name || !(b.price >= 0) ||
        !Number.isInteger(b.w) || b.w < 1 || b.w > 8 || !(b.work > 0 && b.value > 0) ||
        !b.theme?.length || b.theme.some(t => !bp.themes[t])) problems.push("藍圖資料錯誤：" + b.id);
    for (const [m, n] of Object.entries(b.cost ?? {})) {
      if (!bp.materials[m] || !(n > 0 && Number.isInteger(n))) problems.push(b.id + " 建材錯誤：" + m);
    }
    for (const key of Object.keys(b.need ?? {})) {
      if (!["tree","pool","on_pool","soil","flowers_near","pop"].includes(key)) problems.push(b.id + " 未知條件：" + key);
    }
    plans[b.id] = b;
  }
  const models = Object.values(plans).map(({id,name,desc}) => ({
    id, name, desc, kingdom: "structure", archetype: "building", tags: ["structure","building"],
    lifecycle: [{stage: "built", label: "", duration_h: 1e9}], codex: { group: "文明", hint: "依商店的藍圖建造。" },
  }));
  for (const sp of [...raw.species, ...models]) {
    const where = `物種 ${sp.id}`;
    if (!sp.id) { problems.push("有物種缺少 id"); continue; }
    if (species[sp.id]) problems.push(`${where}：id 重複`);
    if (!ARCHETYPES.has(sp.archetype)) problems.push(`${where}：不認得的原型「${sp.archetype}」`);
    for (const st of sp.lifecycle || []) if (st.archetype && !ARCHETYPES.has(st.archetype)) problems.push(`${where} 階段 ${st.stage}：不認得的原型「${st.archetype}」`);
    if (!Array.isArray(sp.lifecycle) || sp.lifecycle.length === 0) problems.push(`${where}：缺少 lifecycle`);
    checkTags(sp.tags, where);
    const stages = (sp.lifecycle || []).map((st, i) => {
      checkTags(st.tags_add, `${where} 階段 ${st.stage}`);
      if (!(st.duration_h > 0)) problems.push(`${where} 階段 ${st.stage}：duration_h 必須大於 0`);
      allStages.add(st.stage);
      return { ...st, index: i, tagSet: new Set([...(sp.tags || []), ...(st.tags_add || [])]) };
    });
    species[sp.id] = { ...sp, stages, stageIndex: Object.fromEntries(stages.map((s) => [s.stage, s.index])) };
  }

  for (const [key,tool] of Object.entries(raw.wild?.capture?.tools ?? {})) {
    if (!tool.name || !tool.desc) problems.push("缺少工具說明：" + key);
  }
  for (const [id,bonus] of Object.entries(bp?.rarity ?? {})) {
    if (!species[id] || !Number.isFinite(bonus) || bonus < 0) problems.push("稀有度錯誤：" + id);
  }
  const goods = new Set();
  const kits = {};
  const model = raw.models;
  if (!Array.isArray(model?.list) || model.list.length!==3 ||
      model.bottle?.id!=="model" || !model.bottle.desc || !(model.bottle.price>0)) problems.push("模型瓶設定有誤");
  for (const key of ["stone","leaf_litter","twig","wildflower","moss","grass","spider","bug","other"]) {
    const r=model?.process?.[key];
    if (!r || !Number.isInteger(r.minutes) || r.minutes<60 || r.minutes>180 || r.minutes%raw.world.step_minutes ||
        !r.action || r.product && (!["wood","stone","pigment","silk","garden"].includes(r.product) || !(r.count>0)) ||
        key==="bug" && (!Array.isArray(r.species) || r.species.some(k=>species[k]?.kingdom!=="animal")))
      problems.push("瓶內加工設定有誤："+key);
  }
  for (const kit of Array.isArray(model?.list)?model.list:[]) {
    if (!kit.id?.startsWith("model_") || kits[kit.id] || !kit.name || !kit.desc ||
        !(kit.price>0 && kit.value>0) || !Array.isArray(kit.parts) || !kit.parts.length) problems.push("模型藍圖有誤："+kit.id);
    kits[kit.id]=kit;
    const ids=new Set();
    for (const part of Array.isArray(kit.parts)?kit.parts:[]) {
      const plant=part.material==="plant";
      if (!part.id || ids.has(part.id) || !part.name || !(part.hours>0) ||
          !["plane","saw","paint","sew"].includes(part.action) ||
          !Number.isInteger(part.x) || part.x<0 || part.x>260 || !Number.isInteger(part.y) || part.y<0 || part.y>144 ||
          (!plant && !bp.materials[part.material]) || (plant && !part.alternatives?.length) ||
          (part.alternatives??[]).some(k=>plant?species[k]?.kingdom!=="plant":!bp.materials[k]))
        problems.push(kit.id+" 模型零件有誤："+part.id);
      ids.add(part.id);
    }
  }
  for (const item of Object.values(bp?.shop ?? {}).flat()) {
    if (!item.desc || !item.name || !(item.price > 0) || goods.has(item.id) ||
        (item.sp && !species[item.sp]?.stages[species[item.sp].stageIndex[item.stage] ?? (item.stage ? -1 : 0)]) ||
        (item.cols && ![8,12,16].includes(item.cols))) problems.push("商店資料錯誤：" + item.id);
    goods.add(item.id);
  }

  // ---- 選擇器（規則的 match 與 pair 規則的 target）----
  const compileSelector = (m, where) => {
    for (const k of Object.keys(m)) if (!MATCH_KEYS.has(k)) problems.push(`${where}：match 不認得「${k}」`);
    checkTags(m.tags_all, where); checkTags(m.tags_any, where); checkTags(m.tags_none, where);
    for (const st of [...(m.stage_in || []), ...(m.stage_not || [])]) {
      if (!allStages.has(st)) problems.push(`${where}：沒有任何物種有「${st}」階段`);
    }
    return {
      m, tagsAll: m.tags_all || [], tagsAny: m.tags_any || [], tagsNone: m.tags_none || [],
      stageIn: m.stage_in ? new Set(m.stage_in) : null,
      stageNot: m.stage_not ? new Set(m.stage_not) : null,
      dead: m.dead === true,
    };
  };

  // ---- 規則 ----
  const tickRules = [];
  const enterRules = [];
  const ruleIds = new Set();
  for (const file of raw.rules) {
    for (const r of file.rules || []) {
      const where = `規則 ${r.id}`;
      if (!r.id) { problems.push("有規則缺少 id"); continue; }
      if (ruleIds.has(r.id)) problems.push(`${where}：id 重複`);
      ruleIds.add(r.id);
      const scope = r.scope || "each";
      if (scope !== "each" && scope !== "pair") problems.push(`${where}：不認得的 scope「${scope}」`);
      if (scope === "pair" && !r.target) problems.push(`${where}：pair 規則需要 target`);
      let when = [];
      try { when = (r.when || []).map((c) => compileCondition(c, where)); } catch (e) { problems.push(e.message); }
      const effects = [];
      for (const ef of r.effects || []) {
        if (!EFFECT_OPS.has(ef.op)) { problems.push(`${where}：不認得的效果「${ef.op}」`); continue; }
        if (ef.who && ef.who !== "self" && ef.who !== "target") problems.push(`${where}：who 只能是 self 或 target`);
        if (ef.who === "target" && scope !== "pair") problems.push(`${where}：只有 pair 規則可以對 target 產生效果`);
        if (ef.op === "col" && !COL_STATS.has(ef.stat)) problems.push(`${where}：col 不能修改「${ef.stat}」`);
        if (ef.op === "env" && !ENV_STATS.has(ef.stat)) problems.push(`${where}：env 不能修改「${ef.stat}」`);
        if (ef.op === "emit" && !raw.events.events[ef.event]) problems.push(`${where}：events.json 沒有事件「${ef.event}」`);
        if (ef.op === "spawn" && ef.species !== "self" && !species[ef.species]) problems.push(`${where}：沒有物種「${ef.species}」`);
        if (ef.op === "spawn" && ef.at_tag) checkTags([ef.at_tag], where);
        const compiled = { ...ef };
        if (ef.op === "growth_mul" && ef.by) {
          try { compiled.byFn = compileValue(ef.by, where); } catch (e) { problems.push(e.message); }
        }
        effects.push(compiled);
      }
      const rule = {
        id: r.id, desc: r.desc || "", scope, effects, when,
        trigger: r.trigger || "tick",
        chance: r.trigger === "stage_enter" ? (r.chance ?? 1) : (r.chance_per_h ?? 1),
        sel: compileSelector(r.match || {}, where),
        tsel: scope === "pair" ? compileSelector(r.target || {}, `${where} target`) : null,
        range: r.range ?? 0,
        // 越擠越難生：crowd = { tag, half }，同類數量到 half（依瓶子寬度放大）時機率剩一半
        crowd: r.crowd ?? null,
      };
      if (rule.trigger === "tick") tickRules.push(rule);
      else if (rule.trigger === "stage_enter") enterRules.push(rule);
      else problems.push(`${where}：不認得的 trigger「${rule.trigger}」`);
    }
  }

  // ---- 元素 ----
  const elements = {};
  for (const el of raw.elements.elements) {
    const desc = el.desc ?? raw.elements.descriptions?.[el.id] ?? species[el.effect?.species]?.desc;
    if (!desc) problems.push("缺少素材說明：" + el.id);
    elements[el.id] = {...el,desc};
    if (el.effect?.op === "spawn" && !species[el.effect.species]) problems.push(`元素 ${el.id}：沒有物種「${el.effect.species}」`);
  }

  const countTags = raw.world.count_tags || [];
  checkTags(countTags, "world.json count_tags");

  const db = {
    blueprints: bp, plans, models: model, kits,
    config: raw.world, tags: knownTags, species, tickRules, enterRules, countTags,
    elements, supply: raw.elements.supply, events: raw.events.events,
    labels: raw.labels ?? { stages: {}, states: {}, groups: [] },
    tutorial: raw.tutorial ?? null,
    civ: raw.civ ?? null,
    wild: raw.wild ?? null,
  };
  return { db, problems };
}

/** 選擇器是否符合這個個體 */
export function selectorMatches(sel, ent, stage) {
  if (sel.dead !== !!ent.dead) return false;
  const tags = stage.tagSet;
  for (const t of sel.tagsAll) if (!tags.has(t)) return false;
  if (sel.tagsAny.length && !sel.tagsAny.some((t) => tags.has(t))) return false;
  for (const t of sel.tagsNone) if (tags.has(t)) return false;
  if (sel.stageIn && !sel.stageIn.has(stage.stage)) return false;
  if (sel.stageNot && sel.stageNot.has(stage.stage)) return false;
  const m = sel.m;
  if (m.state && ent.state !== m.state) return false;
  if (m.state_not && ent.state === m.state_not) return false;
  if (m.flag && !ent.flags[m.flag]) return false;
  if (m.flag_not && ent.flags[m.flag_not]) return false;
  if (m.origin && ent.origin !== m.origin) return false;
  return true;
}

/** 規則是否套用在這個個體上（只檢查 match，不檢查 when） */
export const ruleMatches = (rule, ent, stage) => selectorMatches(rule.sel, ent, stage);
