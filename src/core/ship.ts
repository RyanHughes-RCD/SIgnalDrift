// The mothership: a grid of room slots (2 columns x 3 rows per hull segment), rooms of 1x1 / 2x1 / 2x2,
// power, adjacency bonuses, hull extensions, and the effects that gate features elsewhere.
import type { GameData } from '../data';
import type { RoomDef } from '../data/schemas';
import type { SaveState, RoomInstance } from '../state/types';
import { newId } from './rng';
import { canAfford, pay } from './maintenance';
import { mergeHold } from './loot';
import { activeExpeditions } from './expedition';

export function starterShip(data: GameData): SaveState['ship'] {
  return {
    segments: data.starter.ship.segments,
    rooms: data.starter.ship.rooms.map((r) => ({ uid: newId('room'), roomId: r.room, x: r.x, y: r.y, level: 1, spent: {} })),
    trophies: [],
  };
}

export function gridSize(data: GameData, state: SaveState) {
  return { cols: data.balance.ship.segmentCols, rows: data.balance.ship.segmentRows * state.ship.segments };
}

export function roomAt(state: SaveState, data: GameData, x: number, y: number): RoomInstance | undefined {
  return state.ship.rooms.find((r) => {
    const [w, h] = data.rooms.get(r.roomId)!.size;
    return x >= r.x && x < r.x + w && y >= r.y && y < r.y + h;
  });
}

/** Can a room of this type sit with its top-left at (x, y)? ignoreUid lets a room "move onto itself". */
export function canPlace(data: GameData, state: SaveState, roomId: string, x: number, y: number, ignoreUid?: string): boolean {
  const def = data.rooms.get(roomId);
  if (!def) return false;
  const { cols, rows } = gridSize(data, state);
  const [w, h] = def.size;
  if (x < 0 || y < 0 || x + w > cols || y + h > rows) return false;
  for (let dx = 0; dx < w; dx++)
    for (let dy = 0; dy < h; dy++) {
      const other = roomAt(state, data, x + dx, y + dy);
      if (other && other.uid !== ignoreUid) return false;
    }
  return true;
}

export function buildableRooms(data: GameData, state: SaveState): RoomDef[] {
  return [...data.rooms.values()].filter((r) => r.enabled && !(r.unique && state.ship.rooms.some((x) => x.roomId === r.id)));
}

export function buildRoom(data: GameData, state: SaveState, roomId: string, x: number, y: number): RoomInstance {
  const def = data.rooms.get(roomId);
  if (!def || !def.enabled) throw new Error('Unknown room.');
  if (def.unique && state.ship.rooms.some((r) => r.roomId === roomId)) throw new Error(`You can only have one ${def.name}.`);
  if (!canPlace(data, state, roomId, x, y)) throw new Error(`${def.name} doesn't fit there.`);
  pay(state, def.costs[0]);
  const room: RoomInstance = { uid: newId('room'), roomId, x, y, level: 1, spent: { ...def.costs[0] } };
  state.ship.rooms.push(room);
  return room;
}

export function upgradeCost(data: GameData, room: RoomInstance) {
  const def = data.rooms.get(room.roomId)!;
  return room.level < def.costs.length ? def.costs[room.level] : null;
}

export function upgradeRoom(data: GameData, state: SaveState, uid: string) {
  const room = state.ship.rooms.find((r) => r.uid === uid);
  if (!room) throw new Error('Unknown room.');
  const cost = upgradeCost(data, room);
  if (!cost) throw new Error('Already at max level.');
  pay(state, cost);
  mergeHold(room.spent, cost);
  room.level++;
}

export function moveRoom(data: GameData, state: SaveState, uid: string, x: number, y: number) {
  const room = state.ship.rooms.find((r) => r.uid === uid);
  if (!room) throw new Error('Unknown room.');
  if (!canPlace(data, state, room.roomId, x, y, uid)) throw new Error("It doesn't fit there.");
  room.x = x;
  room.y = y;
}

export function demolishRefund(data: GameData, room: RoomInstance) {
  const r = data.balance.ship.demolishRefund;
  return Object.fromEntries(Object.entries(room.spent).map(([id, n]) => [id, Math.floor(n * r)]).filter(([, n]) => (n as number) > 0));
}

export function demolishRoom(data: GameData, state: SaveState, uid: string) {
  const room = state.ship.rooms.find((r) => r.uid === uid);
  if (!room) throw new Error('Unknown room.');
  const def = data.rooms.get(room.roomId)!;
  const after = { ...state, ship: { ...state.ship, rooms: state.ship.rooms.filter((r) => r.uid !== uid) } };
  if (activeExpeditions(state).length > shipEffects(data, after).dockingBays)
    throw new Error(`Squads are still docked to the ${def.name}. Wait for them to return.`);
  state.ship.rooms = after.ship.rooms;
  mergeHold(state.materials, demolishRefund(data, room));
}

export function extensionCost(data: GameData, state: SaveState): Record<string, number> | null {
  const s = data.balance.ship;
  if (state.ship.segments >= s.maxSegments) return null;
  // The first extension past the starting hull uses the first cost in the list.
  const i = Math.max(0, state.ship.segments - data.starter.ship.segments);
  if (i < s.extensionCosts.length) return s.extensionCosts[i];
  const last = s.extensionCosts[s.extensionCosts.length - 1];
  const f = Math.pow(s.extensionCostGrowth, i - s.extensionCosts.length + 1);
  return Object.fromEntries(Object.entries(last).map(([id, n]) => [id, Math.ceil(n * f)]));
}

export function extendHull(data: GameData, state: SaveState) {
  const cost = extensionCost(data, state);
  if (!cost) throw new Error('The hull is at its maximum length.');
  pay(state, cost);
  state.ship.segments++;
}

function neighbours(data: GameData, state: SaveState, room: RoomInstance): RoomInstance[] {
  const [w, h] = data.rooms.get(room.roomId)!.size;
  const found = new Map<string, RoomInstance>();
  const probe = (x: number, y: number) => {
    const r = roomAt(state, data, x, y);
    if (r && r.uid !== room.uid) found.set(r.uid, r);
  };
  for (let dx = 0; dx < w; dx++) {
    probe(room.x + dx, room.y - 1);
    probe(room.x + dx, room.y + h);
  }
  for (let dy = 0; dy < h; dy++) {
    probe(room.x - 1, room.y + dy);
    probe(room.x + w, room.y + dy);
  }
  return [...found.values()];
}

export interface RoomStatus {
  room: RoomInstance;
  def: RoomDef;
  efficiency: number;
  bonuses: string[];
  decodeTimeMult: number;
  repairCostMult: number;
}

export interface ShipEffects {
  supply: number;
  draw: number;
  powerEfficiency: number;
  rooms: RoomStatus[];
  has: (roomId: string) => boolean;
  dockingBays: number;
  previewDays: number;
  /** Caches per pull on the standard banner, or null when there's no Decryption Bay. */
  standardCachesPerPull: number | null;
  robotRepairMult: number | null;
  /** Parallel Engineering Bay jobs (0 without the room). */
  workshopSlots: number;
  /** Multiplier on Engineering job time, or null without the room. */
  workshopTimeMult: number | null;
  shipRepairMult: number | null;
  storageCap: number;
  /** Star-map links squads can launch across (Bridge). */
  jumpRange: number;
  /** Loot multiplier on Static-contested runs (Sensor Array), 1 without it. */
  contestedLoot: number;
  /** Exotics the Trophy Deck can display (0 without the room). */
  trophySlots: number;
  decodeHours: number | null;
  /** Hours to decode an Exotic Signal, or null without a Signal Decoder. */
  signalDecodeHours: number | null;
}

const lvl = (arr: number[] | undefined, level: number, dflt = 0) => (arr ? arr[Math.min(level, arr.length) - 1] : dflt);

export function shipEffects(data: GameData, state: SaveState): ShipEffects {
  const S = data.balance.ship;
  let supply = 0;
  let draw = 0;
  for (const r of state.ship.rooms) {
    const p = lvl(data.rooms.get(r.roomId)!.power, r.level);
    if (p < 0) supply += -p;
    else draw += p;
  }
  const powerEfficiency = draw <= supply ? 1 : Math.max(S.unpoweredMinEfficiency, supply / draw);

  const rooms: RoomStatus[] = state.ship.rooms.map((room) => {
    const def = data.rooms.get(room.roomId)!;
    const near = neighbours(data, state, room);
    let eff = powerEfficiency;
    let decodeTimeMult = 1;
    let repairCostMult = 1;
    const bonuses: string[] = [];
    for (const a of S.adjacency) {
      if (a.room !== '*' && a.room !== room.roomId) continue;
      if (a.room === '*' && room.roomId === a.neighbour) continue;
      if (!near.some((n) => n.roomId === a.neighbour)) continue;
      if (a.stat === 'efficiency') eff *= a.mult;
      if (a.stat === 'decodeTime') decodeTimeMult *= a.mult;
      if (a.stat === 'repairCost') repairCostMult *= a.mult;
      bonuses.push(`${data.rooms.get(a.neighbour)!.name}: ${a.label}`);
    }
    return { room, def, efficiency: eff, bonuses, decodeTimeMult, repairCostMult };
  });

  const best = (id: string) => rooms.filter((r) => r.room.roomId === id).sort((a, b) => b.room.level - a.room.level)[0];
  const has = (id: string) => rooms.some((r) => r.room.roomId === id);

  const bridge = best('bridge');
  const hangar = best('hangar');
  const decrypt = best('decryption_bay');
  const eng = best('engineering_bay');
  const decoder = best('signal_decoder');
  const sensor = best('sensor_array');
  const trophy = best('trophy_deck');

  // A bonus that improves on a baseline is scaled by the room's efficiency.
  const scaleDown = (base: number, target: number, eff: number) => base - (base - target) * Math.min(eff, 1.5);

  let standardCachesPerPull: number | null = null;
  if (decrypt) {
    const arr = decrypt.def.effects.standardCachesPerPull ?? [data.balance.gacha.cachesPerPull.standardBanner];
    standardCachesPerPull = Math.max(1, scaleDown(arr[0], lvl(arr, decrypt.room.level), decrypt.efficiency));
  }
  const engMult = eng ? scaleDown(1, lvl(eng.def.effects.repairCostMult, eng.room.level, 1), eng.efficiency) * eng.repairCostMult : null;

  let storageCap = S.baseStorageCap;
  for (const r of rooms) if (r.def.effects.storageBonus) storageCap += Math.round(lvl(r.def.effects.storageBonus, r.room.level) * Math.min(r.efficiency, 1.5));

  return {
    supply,
    draw,
    powerEfficiency,
    rooms,
    has,
    dockingBays: hangar ? lvl(hangar.def.effects.dockingBays, hangar.room.level) : 0,
    previewDays: bridge ? lvl(bridge.def.effects.previewDays, bridge.room.level) : 0,
    standardCachesPerPull,
    robotRepairMult: engMult,
    // Engineering Bay jobs: parallel slots, and time scales with the room's power efficiency.
    workshopSlots: eng ? lvl(eng.def.effects.workshopSlots ?? [1], eng.room.level) : 0,
    workshopTimeMult: eng ? 1 / Math.max(Math.min(eng.efficiency, 1.5), 0.01) : null,
    // Ship repairs need a Hangar; an adjacent Engineering Bay discounts them too.
    shipRepairMult: hangar ? (eng && eng.repairCostMult < 1 ? eng.repairCostMult : 1) : null,
    storageCap,
    jumpRange: bridge ? lvl(bridge.def.effects.jumpRange ?? [0], bridge.room.level) : 0,
    contestedLoot: sensor ? lvl(sensor.def.effects.contestedLoot ?? [1], sensor.room.level, 1) : 1,
    trophySlots: trophy ? lvl(trophy.def.effects.trophySlots ?? [0], trophy.room.level) : 0,
    decodeHours: decoder ? (lvl(decoder.def.effects.decodeHours, decoder.room.level) * decoder.decodeTimeMult) / Math.max(decoder.efficiency, 0.01) : null,
    signalDecodeHours: decoder ? (lvl(decoder.def.effects.signalDecodeHours ?? decoder.def.effects.decodeHours, decoder.room.level) * decoder.decodeTimeMult) / Math.max(decoder.efficiency, 0.01) : null,
  };
}

export function roomUpgradeAffordable(data: GameData, state: SaveState, room: RoomInstance) {
  const c = upgradeCost(data, room);
  return !!c && canAfford(state, c);
}
