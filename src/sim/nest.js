// 地底巢穴：蟻巢是一個個體（archetype "nest"），房間規劃、挖掘進度和儲糧都放在 ent.mem / ent.stock。
// 房間位置用「欄位偏移」和「地表以下幾單位土」表示，所以畫面和模擬都能用同一份資料。
// 越深的房間需要越厚的土：玩家放的土越多，巢就能挖得越大，蟻群也能越大。

import { addEntity, emit, livingOf } from "./world.js";

const KINDS = ["rest", "queen", "brood", "food", "brood", "food", "rest", "brood", "food", "brood"];
const ROOM_SIZE = { queen: 1.25, food: 1.1, brood: 1.0, rest: 0.9 };

/** 巢在這個種子下的固定規劃（不使用世界亂數，讀檔、重播都一樣） */
export function planNest(seed, n = KINDS.length) {
  let s = seed >>> 0;
  const R = () => {
    let a = (s = (s + 0x6d2b79f5) >>> 0);
    a = Math.imul(a ^ (a >>> 15), a | 1);
    a ^= a + Math.imul(a ^ (a >>> 7), a | 61);
    return ((a ^ (a >>> 14)) >>> 0) / 4294967296;
  };
  const rooms = [];
  let side = R() < 0.5 ? -1 : 1;
  let at = 0;
  for (let i = 0; i < n; i++) {
    const kind = KINDS[i];
    const d = 1.0 + i * 0.62 + (R() - 0.5) * 0.3;
    const dx = i === 0 ? (R() - 0.5) * 0.3 : side * (0.4 + R() * 1.5);
    side = -side;
    // 通道從「比較淺、水平距離最近」的房間接過來；第一間直接接入口
    let parent = -1, best = Infinity;
    for (let j = 0; j < i; j++) {
      if (rooms[j].d >= d - 0.3) continue;
      const cost = Math.abs(rooms[j].dx - dx) + (d - rooms[j].d) * 0.5;
      if (cost < best) { best = cost; parent = j; }
    }
    at += 0.6 + d * 0.35;
    rooms.push({ kind, dx: Math.round(dx * 100) / 100, d: Math.round(d * 100) / 100, r: ROOM_SIZE[kind], parent, at: Math.round(at * 100) / 100 });
  }
  return rooms;
}

export const findNest = (world, spId) => world.entities.find((e) => e.sp === spId && !e.dead && !e.removed);

/** 房間所在的欄位 */
export const roomCol = (world, nest, room) => Math.max(0, Math.min(world.cols.length - 1, Math.round(nest.col + room.dx)));

/** 這間房間的土夠不夠厚（房間底下至少還要留一點土） */
export const roomFits = (world, nest, room) => world.cols[roomCol(world, nest, room)].soil >= room.d + 0.7;

/** 已經挖好的房間數 */
export const openRooms = (nest) => nest.mem.open || 0;

/** 蟻群上限：每挖好一間房間多 2 隻 */
export const nestCapacity = (nest) => 3 + openRooms(nest) * 2;

export function foundNest(world, db, spId, col, founder) {
  const nest = addEntity(world, db, spId, { col, origin: "nature" });
  if (!nest) return null;
  nest.state = "digging";
  nest.stock = 0;
  nest.mem = { rooms: planNest(nest.seed), dug: 0, open: 0, blocked: false, queen: founder?.uid ?? null, brood: 0 };
  emit(world, db, "nest_founded", founder ?? nest);
  return nest;
}

/** 工蟻挖了 amount 的土。回傳實際挖了多少（土不夠厚就挖不下去） */
export function digNest(world, db, nest, amount, digger) {
  const m = nest.mem;
  const room = m.rooms[m.open];
  if (!room) { nest.state = "complete"; return 0; }
  if (!roomFits(world, nest, room)) {
    if (!m.blocked) emit(world, db, "nest_needs_soil", digger ?? nest, { firstOnly: true });
    m.blocked = true;
    nest.state = "blocked";
    return 0;
  }
  m.blocked = false;
  nest.state = "digging";
  m.dug += amount;
  if (m.dug >= room.at) {
    m.dug = room.at;
    m.open += 1;
    emit(world, db, "nest_room", digger ?? nest, { firstOnly: true });
    if (room.kind === "queen") emit(world, db, "nest_queen_room", digger ?? nest, { firstOnly: true });
    if (m.open >= m.rooms.length) {
      nest.state = "complete";
      emit(world, db, "nest_complete", digger ?? nest, { firstOnly: true });
    }
  }
  return amount;
}

/** 正在挖的那間房間的進度（0..1）；沒有在挖回傳 null */
export function frontier(nest) {
  const m = nest.mem;
  const room = m.rooms[m.open];
  if (!room) return null;
  const prev = m.open > 0 ? m.rooms[m.open - 1].at : 0;
  return { idx: m.open, prog: Math.max(0, Math.min(1, (m.dug - prev) / (room.at - prev))) };
}

/** 蟻后在不在 */
export function queenOf(world, nest) {
  const q = nest.mem.queen;
  if (q == null) return null;
  return world.entities.find((e) => e.uid === q && !e.dead && !e.removed) ?? null;
}

export const colonySize = (world, nest, spId) => livingOf(world, spId).filter((e) => e.mem.home === nest.uid).length;
