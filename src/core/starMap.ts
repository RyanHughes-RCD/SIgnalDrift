// Star map: the mothership sits in one system and can launch to systems within the Bridge's jump
// range. The Static (contested nodes) is computed in rotation.ts; this file handles jumping, launch
// range, Static modifiers and clearing nodes for permanent fleet upgrades.
import type { GameData } from '../data';
import type { Modifier } from '../data/schemas';
import type { Expedition, SaveState } from '../state/types';
import { shipEffects } from './ship';
import { canAfford, pay } from './maintenance';
import { contestedNodes, dayKeyFor } from './rotation';

export function currentSystem(data: GameData, state: SaveState): string {
  return state.starMap.system ?? data.balance.starMap.startSystem;
}

export function allSystems(data: GameData): string[] {
  return [...new Set([...data.locations.values()].map((l) => l.system))];
}

/** Systems squads can launch to: the current one plus everything within jumpRange links. */
export function systemsInRange(data: GameData, state: SaveState): Set<string> {
  const range = shipEffects(data, state).jumpRange;
  const links = data.balance.starMap.links;
  const seen = new Set([currentSystem(data, state)]);
  let frontier = [...seen];
  for (let i = 0; i < range; i++) {
    const next: string[] = [];
    for (const s of frontier) for (const n of links[s] ?? []) if (!seen.has(n)) { seen.add(n); next.push(n); }
    frontier = next;
  }
  return seen;
}

export function inRange(data: GameData, state: SaveState, locationId: string): boolean {
  const loc = data.locations.get(locationId);
  return !!loc && systemsInRange(data, state).has(loc.system);
}

/** Move the mothership to a linked system. */
export function jumpTo(data: GameData, state: SaveState, system: string) {
  const from = currentSystem(data, state);
  if (system === from) throw new Error(`Already in ${system}.`);
  if (!(data.balance.starMap.links[from] ?? []).includes(system)) throw new Error(`${system} is not linked to ${from}.`);
  const cost = data.balance.starMap.jumpCost;
  if (!canAfford(state, cost)) throw new Error('Not enough materials to jump.');
  pay(state, cost);
  state.starMap.system = system;
}

export function isContested(data: GameData, state: SaveState, locationId: string, now: number): boolean {
  const dayKey = dayKeyFor(now, data.balance.rotation.resetHourLocal);
  return contestedNodes(data, state.rotation.seedSalt, state.starMap.clearedAt, dayKey).includes(locationId);
}

/** Permanent upgrades earned by clearing Static nodes. */
export function staticRewardMods(data: GameData, state: SaveState): Modifier[] {
  return data.balance.static.rewards.slice(0, state.starMap.cleared).flatMap((r) => r.modifiers);
}

/** Modifiers for a run at a contested node: the Static's own, plus the Sensor Array's loot bonus. */
export function contestedMods(data: GameData, state: SaveState): Modifier[] {
  const loot = shipEffects(data, state).contestedLoot;
  return [...data.balance.static.modifiers, ...(loot > 1 ? [{ stat: 'loot' as const, op: 'mult' as const, value: loot }] : [])];
}

/** On return: a deep enough, unforced run at a still-contested node clears it. Returns the reward label. */
export function tryClearNode(data: GameData, state: SaveState, exp: Expedition, at: number): { label: string } | null {
  const S = data.balance.static;
  if (!exp.contested || exp.extractReason === 'forced' || exp.extractReason === 'wiped' || exp.phase < S.clearMinPhase) return null;
  if (!isContested(data, state, exp.locationId, at)) return null;
  state.starMap.clearedAt[exp.locationId] = dayKeyFor(at, data.balance.rotation.resetHourLocal);
  state.starMap.cleared++;
  const r = S.rewards[state.starMap.cleared - 1];
  return { label: r ? r.label : 'The Static recedes (no further upgrades)' };
}
