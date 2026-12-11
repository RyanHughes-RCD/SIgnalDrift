// Unique droids: roster (droids.json), rarities, rolled bonus perks, Resonance, health, frames,
// duplicates and recalibration. Also droid ↔ weapon ↔ expedition-type Fit.
import type { GameData } from '../data';
import type { Droid, DroidPerkTag, Modifier, Rarity } from '../data/schemas';
import type { Robot, SaveState } from '../state/types';
import { applyMods, type ModContext } from './modifiers';
import { HOUR } from './clock';
import { Rng, newId } from './rng';
import { canAfford, pay } from './maintenance';

export const RARITIES: readonly Rarity[] = ['common', 'rare', 'legendary', 'exotic'];

/** arr[phase - 1], with the last entry repeating for deeper phases. */
export function byPhase<T>(arr: readonly T[], phase: number): T {
  return arr[Math.max(0, Math.min(arr.length, phase) - 1)];
}

export function droidOf(data: GameData, robot: Robot): Droid {
  const d = data.droids.get(robot.droidId);
  if (!d) throw new Error(`Unknown droid ${robot.droidId}`);
  return d;
}

export function rarityCfg(data: GameData, rarity: Rarity) {
  return data.balance.droids.rarities[rarity];
}

/** Signature first, then bonus perks. */
export function allPerkIds(data: GameData, robot: Robot): string[] {
  return [droidOf(data, robot).signaturePerk, ...robot.perks];
}

export interface ResonanceState {
  tag: DroidPerkTag;
  name: string;
  color: string;
  count: number;
  /** 1-based tier reached (0 = not active). */
  tier: number;
  /** Perks needed for the next tier, if any. */
  next?: number;
  modifiers: Modifier[];
}

export function tagCounts(data: GameData, perkIds: readonly string[]): Map<DroidPerkTag, number> {
  const counts = new Map<DroidPerkTag, number>();
  for (const id of perkIds) for (const t of data.droidPerks.get(id)?.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  return counts;
}

/** Every tag with 2+ perks, highest first. */
export function resonanceFor(data: GameData, perkIds: readonly string[]): ResonanceState[] {
  const out: ResonanceState[] = [];
  for (const [tag, count] of tagCounts(data, perkIds)) {
    const r = data.resonance.get(tag);
    if (!r) continue;
    let tier = 0;
    r.tiers.forEach((t, i) => { if (count >= t.at) tier = i + 1; });
    const next = r.tiers[tier]?.at;
    if (count < 2 && tier === 0) continue;
    out.push({ tag, name: r.name, color: r.color, count, tier, next, modifiers: tier ? r.tiers[tier - 1].modifiers : [] });
  }
  return out.sort((a, b) => b.tier - a.tier || b.count - a.count);
}

/** How focused a roll is: the most perks sharing one tag, out of all perks. */
export function rollQuality(data: GameData, perkIds: readonly string[]): { tag?: DroidPerkTag; count: number; total: number } {
  let best: { tag?: DroidPerkTag; count: number } = { count: 0 };
  for (const [tag, count] of tagCounts(data, perkIds)) if (count > best.count) best = { tag, count };
  return { ...best, total: perkIds.length };
}

/** Every modifier the droid itself brings: chassis, signature, bonus perks, Resonance, earned traits. */
export function droidMods(data: GameData, robot: Robot): Modifier[] {
  const perkIds = allPerkIds(data, robot);
  return [
    ...(data.chassis.get(robot.chassisId)?.modifiers ?? []),
    ...perkIds.flatMap((id) => data.droidPerks.get(id)?.modifiers ?? []),
    ...resonanceFor(data, perkIds).flatMap((r) => r.modifiers),
    ...robot.traits.flatMap((id) => data.traits.get(id)?.modifiers ?? []),
  ];
}

// ---------- Health ----------

export function robotMaxHp(data: GameData, robot: Robot, ctx: ModContext = {}): number {
  const chassis = data.chassis.get(robot.chassisId)!;
  const base = chassis.maxHp * rarityCfg(data, droidOf(data, robot).rarity).hpMult * (1 + data.balance.robots.hpPerLevel * (robot.level - 1));
  return Math.max(1, Math.round(applyMods(base, droidMods(data, robot), 'maxHp', ctx)));
}

/** Health at game time `now`: docked droids regenerate; downed ones need a repair. */
export function hpNow(data: GameData, robot: Robot, now: number): number {
  const max = robotMaxHp(data, robot);
  if (robot.hpAt === undefined || robot.hp <= 0) return Math.min(robot.hp, max);
  const regen = max * data.balance.robots.regenPctPerHour * Math.max(0, now - robot.hpAt) / HOUR;
  return Math.min(max, robot.hp + regen);
}

export function conditionFor(data: GameData, hp: number, max: number): Robot['condition'] {
  if (hp <= 0) return 'critical';
  return hp < max * data.balance.robots.lowHpBelow ? 'damaged' : 'ok';
}

/** Write `hp` and keep `condition` in step. */
export function setHp(data: GameData, robot: Robot, hp: number) {
  const max = robotMaxHp(data, robot);
  robot.hp = Math.max(0, Math.min(max, Math.round(hp * 10) / 10));
  robot.condition = conditionFor(data, robot.hp, max);
}

/** Bake regenerated health in at `now` (before launch, repair or any change). */
export function settleHp(data: GameData, robot: Robot, now: number) {
  setHp(data, robot, hpNow(data, robot, now));
  if (robot.hpAt !== undefined) robot.hpAt = now;
}

/** Power multiplier from low health. */
export function hpPowerMult(data: GameData, hpFrac: number): number {
  const { lowHpBelow, lowHpPowerMin } = data.balance.robots;
  if (hpFrac <= 0) return 0;
  if (hpFrac >= lowHpBelow) return 1;
  return lowHpPowerMin + (1 - lowHpPowerMin) * (hpFrac / lowHpBelow);
}

// ---------- Fit ----------

export interface Fit {
  /** The weapon's family is in the droid's doctrine. */
  droidWeapon: boolean;
  /** How this expedition type treats the weapon's family. */
  weaponType: 'favored' | 'neutral' | 'punished' | 'unarmed';
  /** The expedition type is in the droid's doctrine. */
  droidType: boolean;
  perfect: boolean;
  mult: number;
}

export function fitFor(data: GameData, droid: Droid, family: string | undefined, typeId: string | undefined): Fit {
  const f = data.balance.fit;
  const type = typeId ? data.expeditionTypes.get(typeId) : undefined;
  const droidWeapon = !!family && droid.doctrine.families.includes(family);
  const weaponType = !family ? 'unarmed' : !type ? 'neutral' : type.favoredFamilies.includes(family) ? 'favored' : type.punishedFamilies.includes(family) ? 'punished' : 'neutral';
  const droidType = !!type && droid.doctrine.expeditionTypes.includes(type.id);
  const perfect = droidWeapon && weaponType === 'favored' && droidType;
  let mult = 1;
  if (droidWeapon) mult *= f.linkPowerMult;
  if (weaponType === 'favored') mult *= f.linkPowerMult;
  if (weaponType === 'punished') mult *= f.punishedMult;
  if (droidType) mult *= f.linkPowerMult;
  if (perfect) mult *= f.perfectMult;
  return { droidWeapon, weaponType, droidType, perfect, mult };
}

// ---------- Rolling and acquiring droids ----------

/** Roll `count` bonus perks for a droid: pick a tag by the droid's weights, then a perk with that tag. */
export function rollBonusPerks(data: GameData, droid: Droid, rng: Rng, count = rarityCfg(data, droid.rarity).bonusPerks, keep: readonly string[] = []): string[] {
  const chosen = [...keep];
  const out: string[] = [];
  const rollable = [...data.droidPerks.values()].filter((p) => !p.signature);
  for (let i = 0; i < count; i++) {
    const free = rollable.filter((p) => !chosen.includes(p.id));
    const tags = (Object.entries(droid.perkWeights) as [DroidPerkTag, number][]).filter(([t, w]) => w > 0 && free.some((p) => p.tags.includes(t)));
    const tag = rng.weighted(tags, ([, w]) => w)?.[0];
    const options = tag ? free.filter((p) => p.tags.includes(tag)) : free;
    if (!options.length) break;
    const p = rng.pick(options);
    chosen.push(p.id);
    out.push(p.id);
  }
  return out;
}

export function ownedDroidIds(state: SaveState): Set<string> {
  const s = new Set(state.robots.map((r) => r.droidId));
  for (const j of state.workshop) if (j.kind === 'build') s.add(j.droidId);
  return s;
}

export function newDroidRobot(data: GameData, droidId: string, rng: Rng, now: number): Robot {
  const droid = data.droids.get(droidId)!;
  const robot: Robot = {
    uid: newId('bot'),
    name: droid.name,
    droidId,
    chassisId: droid.chassisId,
    perks: rollBonusPerks(data, droid, rng),
    hp: 1,
    hpAt: now,
    level: 1,
    xp: 0,
    weaponUid: null,
    condition: 'ok',
    history: [],
    counters: {},
    traits: [],
    pendingTraits: [],
    lineage: [],
    rank: 0,
  };
  setHp(data, robot, robotMaxHp(data, robot));
  return robot;
}

/** Common droids that Assemble can still produce. */
export function assemblable(data: GameData, state: SaveState): Droid[] {
  const owned = ownedDroidIds(state);
  return [...data.droids.values()].filter((d) => d.rarity === 'common' && !owned.has(d.id));
}

/** Chance (before spreading over a phase's encounters) that a phase turns up a dormant frame. */
export function frameChance(data: GameData, phase: number, threat: number, oddsMult: number): number {
  const f = data.balance.droids.frames;
  return Math.min(1, (byPhase(f.chanceByPhase, phase) + Math.max(0, threat - 50) * f.perThreatAbove50) * oddsMult);
}

/** Which droid a frame found at this phase belongs to. */
export function rollFrame(data: GameData, phase: number, rng: Rng): string | undefined {
  const w = byPhase(data.balance.droids.frames.rarityWeightsByPhase, phase);
  const rarity = rng.weighted([0, 1, 2, 3], (i) => w[i]);
  if (rarity === undefined) return undefined;
  const pool = [...data.droids.values()].filter((d) => d.rarity === RARITIES[rarity]);
  return pool.length ? rng.pick(pool).id : undefined;
}

/** A duplicate's roll is waiting: keep one, the other becomes Recalibration Cores. */
export function resolveDuplicate(data: GameData, state: SaveState, robotUid: string, keep: 'new' | 'current') {
  const r = state.robots.find((x) => x.uid === robotUid);
  if (!r?.pendingRoll) throw new Error('No new roll to compare.');
  if (keep === 'new') r.perks = r.pendingRoll;
  r.pendingRoll = undefined;
  const cores = rarityCfg(data, droidOf(data, r).rarity).dupeCores;
  state.materials.recalibration_core = (state.materials.recalibration_core ?? 0) + cores;
  return cores;
}

/** Reroll one bonus perk; the others stay. */
export function recalibrate(data: GameData, state: SaveState, robotUid: string, index: number, seed: string): string {
  const r = state.robots.find((x) => x.uid === robotUid);
  if (!r) throw new Error('Unknown droid.');
  if (index < 0 || index >= r.perks.length) throw new Error('Pick a bonus perk to recalibrate.');
  const droid = droidOf(data, r);
  const cost = rarityCfg(data, droid.rarity).recalibrateCost;
  if (!canAfford(state, cost)) throw new Error('Not enough materials.');
  const keep = r.perks.filter((_, i) => i !== index);
  const [next] = rollBonusPerks(data, droid, new Rng(seed), 1, [...keep, r.perks[index]]);
  if (!next) throw new Error('No other perk can roll here.');
  pay(state, cost);
  r.perks = r.perks.map((p, i) => (i === index ? next : p));
  return next;
}

/** Ammo a droid uses per encounter, before success/fail. */
export function ammoUseFor(data: GameData, family: string | undefined): number {
  return family ? data.balance.ammo.useByFamily[family] ?? 0 : 0;
}
