// Weapon perks, masterwork and perk rerolls.
import type { GameData } from '../data';
import type { Perk } from '../data/schemas';
import type { SaveState, WeaponInstance } from '../state/types';
import { Rng, newId } from './rng';
import { pay, canAfford } from './maintenance';
import { busyUids } from './expedition';
import { mergeHold } from './loot';

function perkPool(data: GameData, defId: string): Perk[] {
  const def = data.weapons.get(defId)!;
  return [...data.perks.values()].filter((p) => !p.intrinsic && (p.families.includes('any') || p.families.includes(def.family)));
}

/** Rolls a weapon's perks: exotic intrinsic first, then distinct random perks for the remaining slots. */
export function rollPerks(data: GameData, defId: string, rng: Rng): string[] {
  const def = data.weapons.get(defId)!;
  const slots = data.balance.weapons.perkSlots[def.rarity];
  const perks: string[] = def.intrinsicPerk ? [def.intrinsicPerk] : [];
  const pool = perkPool(data, defId);
  while (perks.length < slots + (def.intrinsicPerk ? 1 : 0)) {
    const left = pool.filter((p) => !perks.includes(p.id));
    if (!left.length) break;
    perks.push(rng.pick(left).id);
  }
  return perks;
}

export function newWeapon(data: GameData, defId: string, rng: Rng): WeaponInstance {
  return { uid: newId('wpn'), defId, level: 1, perks: rollPerks(data, defId, rng) };
}

export function weaponPowerMult(data: GameData, w: WeaponInstance) {
  return 1 + data.balance.weapons.masterwork.powerPerLevel * (w.level - 1);
}

export function masterworkCost(data: GameData, w: WeaponInstance): Record<string, number> | null {
  const mw = data.balance.weapons.masterwork;
  if (w.level >= mw.maxLevel) return null;
  return { masterwork_shard: mw.shardCostPerLevel[w.level - 1] };
}

export function masterwork(data: GameData, state: SaveState, weaponUid: string) {
  const w = state.weapons.find((x) => x.uid === weaponUid);
  if (!w) throw new Error('Unknown weapon.');
  const cost = masterworkCost(data, w);
  if (!cost) throw new Error('Already at max masterwork level.');
  pay(state, cost);
  w.level++;
}

/** Rerolls one perk slot. Intrinsic exotic perks can't be rerolled. */
export function rerollPerk(data: GameData, state: SaveState, weaponUid: string, slot: number) {
  const w = state.weapons.find((x) => x.uid === weaponUid);
  if (!w) throw new Error('Unknown weapon.');
  const current = w.perks[slot];
  if (!current) throw new Error('No perk in that slot.');
  if (data.perks.get(current)?.intrinsic) throw new Error('Intrinsic perks cannot be rerolled.');
  const cost = data.balance.weapons.rerollCost;
  if (!canAfford(state, cost)) throw new Error('Not enough Reroll Tokens.');
  const left = perkPool(data, w.defId).filter((p) => !w.perks.includes(p.id));
  if (!left.length) throw new Error('No other perks available for this weapon.');
  pay(state, cost);
  const rng = new Rng(`reroll:${w.uid}:${state.gachaPulls}:${slot}:${w.perks.join(',')}:${Date.now()}`);
  w.perks[slot] = rng.pick(left).id;
}

export function shardYield(data: GameData, defId: string): Record<string, number> {
  return { ...data.balance.gacha.shardYield[data.weapons.get(defId)!.rarity] };
}

/** Break a weapon down into Masterwork Shards / Reroll Tokens. An idle holder is left unarmed. */
export function shardWeapon(data: GameData, state: SaveState, weaponUid: string) {
  const w = state.weapons.find((x) => x.uid === weaponUid);
  if (!w) throw new Error('Unknown weapon.');
  const holder = state.robots.find((r) => r.weaponUid === w.uid);
  if (holder && busyUids(state).has(holder.uid)) throw new Error('That weapon is out on an expedition.');
  if (holder) holder.weaponUid = null;
  state.weapons = state.weapons.filter((x) => x.uid !== weaponUid);
  mergeHold(state.materials, shardYield(data, w.defId));
}
