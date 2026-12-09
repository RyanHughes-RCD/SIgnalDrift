// Repairs and simple equipment changes.
import type { GameData } from '../data';
import type { SaveState } from '../state/types';
import { busyUids } from './expedition';
import { shipEffects } from './ship';

const scaleCost = (cost: Record<string, number>, mult: number) =>
  Object.fromEntries(Object.entries(cost).map(([id, n]) => [id, Math.ceil(n * mult)]));

export function canAfford(state: SaveState, cost: Record<string, number>) {
  return Object.entries(cost).every(([id, n]) => (state.materials[id] ?? 0) >= n);
}

export function pay(state: SaveState, cost: Record<string, number>) {
  if (!canAfford(state, cost)) throw new Error('Not enough materials.');
  for (const [id, n] of Object.entries(cost)) state.materials[id] = (state.materials[id] ?? 0) - n;
}

export function robotRepairCost(data: GameData, state: SaveState, robotUid: string) {
  const r = state.robots.find((x) => x.uid === robotUid);
  if (!r || r.condition === 'ok') return null;
  const mult = shipEffects(data, state).robotRepairMult;
  return scaleCost(data.balance.robots.repairCost[r.condition], mult ?? 1);
}

export function repairRobot(data: GameData, state: SaveState, robotUid: string) {
  const cost = robotRepairCost(data, state, robotUid);
  if (!cost) return;
  if (!shipEffects(data, state).has('engineering_bay')) throw new Error('Build an Engineering Bay to repair robots.');
  if (busyUids(state).has(robotUid)) throw new Error('Robot is deployed.');
  pay(state, cost);
  state.robots.find((x) => x.uid === robotUid)!.condition = 'ok';
}

export function shipRepairCost(data: GameData, state: SaveState, shipUid: string) {
  const s = state.jumpships.find((x) => x.uid === shipUid);
  if (!s) return null;
  const missing = Math.ceil(data.jumpships.get(s.defId)!.maxDurability - s.durability);
  if (missing <= 0) return null;
  const per = data.balance.jumpships.repairCostPerPoint;
  const mult = shipEffects(data, state).shipRepairMult ?? 1;
  return Object.fromEntries(Object.entries(per).map(([id, n]) => [id, Math.ceil(n * missing * mult)]));
}

export function repairShip(data: GameData, state: SaveState, shipUid: string) {
  const cost = shipRepairCost(data, state, shipUid);
  if (!cost) return;
  if (!shipEffects(data, state).has('hangar')) throw new Error('Build a Hangar to repair jumpships.');
  if (busyUids(state).has(shipUid)) throw new Error('Jumpship is deployed.');
  pay(state, cost);
  const s = state.jumpships.find((x) => x.uid === shipUid)!;
  s.durability = data.jumpships.get(s.defId)!.maxDurability;
}

/** Equip a weapon; if another idle robot holds it, that robot is unarmed. */
export function equipWeapon(state: SaveState, robotUid: string, weaponUid: string | null) {
  const busy = busyUids(state);
  if (busy.has(robotUid)) throw new Error('Robot is deployed.');
  if (weaponUid) {
    const holder = state.robots.find((r) => r.weaponUid === weaponUid);
    if (holder && busy.has(holder.uid)) throw new Error('That weapon is out on an expedition.');
    if (holder) holder.weaponUid = null;
  }
  state.robots.find((r) => r.uid === robotUid)!.weaponUid = weaponUid;
}

export function renameRobot(state: SaveState, robotUid: string, name: string) {
  const r = state.robots.find((x) => x.uid === robotUid);
  if (r && name.trim()) r.name = name.trim().slice(0, 24);
}
