// Daily contracts and the weekly reward track (data: contracts.json).
// Each rotation day rolls `perDay` contracts from a seed of the day, filled in from that day's map.
// A contract is checked when a squad gets home; finishing one pays its reward and adds points to the week.
import type { GameData } from '../data';
import type { ContractTemplate } from '../data/schemas';
import type { Expedition, SaveState } from '../state/types';
import { Rng } from './rng';
import { dayKeyFor, rotationFor } from './rotation';
import type { SquadStats } from './squad';

export interface Contract {
  id: string;
  template: ContractTemplate;
  text: string;
  faction?: string;
  location?: string;
}

/** The dayKey of the first day of the week that holds dayKey. */
export function weekKeyFor(dayKey: string, weekStartsOn: number): string {
  const d = new Date(dayKey + 'T00:00:00Z');
  const back = (d.getUTCDay() - weekStartsOn + 7) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

function rotationOf(data: GameData, state: SaveState, dayKey: string) {
  return rotationFor(data, state.rotation.seedSalt, state.rotation.overrides, dayKey);
}

export function contractsFor(data: GameData, state: SaveState, dayKey: string): Contract[] {
  const rot = rotationOf(data, state, dayKey);
  const factions = [...new Set(Object.values(rot))];
  const locations = Object.keys(rot);
  const rng = new Rng(`contracts:${state.rotation.seedSalt}:${dayKey}`);
  const pool = [...data.contracts.templates];
  const out: Contract[] = [];
  while (out.length < data.contracts.perDay && pool.length) {
    const t = rng.weighted(pool, (x) => x.weight);
    if (!t) break;
    pool.splice(pool.indexOf(t), 1);
    const location = t.location === 'rotation' ? rng.pick(locations) : undefined;
    const faction = t.faction === 'rotation' ? rng.pick(factions) : undefined;
    const fill: Record<string, string> = {
      faction: faction ? data.factions.get(faction)!.name : '',
      location: location ? data.locations.get(location)!.name : '',
      minPhase: String(t.minPhase ?? ''),
      minTier: String(t.minTier ?? ''),
      minThreat: String(t.minThreat ?? ''),
      minWeakRobots: String(t.minWeakRobots ?? ''),
      minCaches: String(t.minCaches ?? ''),
    };
    out.push({ id: t.id, template: t, faction, location, text: t.text.replace(/\{(\w+)\}/g, (_, k) => fill[k] ?? '') });
  }
  return out;
}

/** Reset the day's done list and the week's points when their keys roll over. */
export function syncContracts(data: GameData, state: SaveState, dayKey: string) {
  const c = state.contracts;
  if (c.dayKey !== dayKey) {
    c.dayKey = dayKey;
    c.done = [];
  }
  const week = weekKeyFor(dayKey, data.contracts.weekStartsOn);
  if (c.weekKey !== week) {
    c.weekKey = week;
    c.points = 0;
    c.claimed = [];
  }
}

/** Does this finished run meet the contract? */
export function contractMet(data: GameData, c: Contract, exp: Expedition, stats: SquadStats): boolean {
  const t = c.template;
  const forced = exp.extractReason === 'forced';
  if (t.noForced && forced) return false;
  if (c.faction && exp.factionId !== c.faction) return false;
  if (c.location && exp.locationId !== c.location) return false;
  if (t.minPhase && exp.phase < t.minPhase) return false;
  if (t.minTier && (data.locations.get(exp.locationId)?.tier ?? 1) < t.minTier) return false;
  if (t.minThreat && exp.threat < t.minThreat) return false;
  if (t.minWeakRobots && stats.robots.filter((r) => r.elementMult > 1).length < t.minWeakRobots) return false;
  if (t.minCaches) {
    const caches = Object.entries(exp.hold.items).filter(([id]) => data.materials.get(id)?.kind === 'cache').reduce((s, [, n]) => s + n, 0);
    if (caches < t.minCaches) return false;
  }
  return true;
}

function cacheOf(data: GameData, factionId: string): string | undefined {
  return [...data.materials.values()].find((m) => m.kind === 'cache' && m.faction === factionId)?.id;
}

/** Turn a reward map into real material ids. */
export function resolveReward(data: GameData, state: SaveState, reward: Record<string, number>, dayKey: string, faction?: string): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (id: string | undefined, n: number) => { if (id) out[id] = (out[id] ?? 0) + n; };
  const today = [...new Set(Object.values(rotationOf(data, state, dayKey)))];
  for (const [k, n] of Object.entries(reward)) {
    if (k === '$factionCache') add(cacheOf(data, faction ?? today[0]), n);
    else if (k === '$anyCache') for (let i = 0; i < n; i++) add(cacheOf(data, today[i % today.length]), 1);
    else add(k, n);
  }
  return out;
}

function grant(state: SaveState, items: Record<string, number>) {
  for (const [id, n] of Object.entries(items)) state.materials[id] = (state.materials[id] ?? 0) + n;
}

/** Called when a squad gets home. Returns the contracts it finished. */
export function checkContracts(data: GameData, state: SaveState, exp: Expedition, stats: SquadStats, at: number): { contract: Contract; reward: Record<string, number> }[] {
  const dayKey = dayKeyFor(at, data.balance.rotation.resetHourLocal);
  syncContracts(data, state, dayKey);
  const done: { contract: Contract; reward: Record<string, number> }[] = [];
  for (const c of contractsFor(data, state, dayKey)) {
    if (state.contracts.done.includes(c.id) || !contractMet(data, c, exp, stats)) continue;
    state.contracts.done.push(c.id);
    state.contracts.points += c.template.points;
    const reward = resolveReward(data, state, c.template.reward, dayKey, c.faction ?? exp.factionId);
    grant(state, reward);
    done.push({ contract: c, reward });
  }
  return done;
}

export interface TrackStep { index: number; points: number; reward: Record<string, number>; reached: boolean; claimed: boolean }

export function weeklyTrack(data: GameData, state: SaveState, now: number): { points: number; steps: TrackStep[]; weekKey: string } {
  const dayKey = dayKeyFor(now, data.balance.rotation.resetHourLocal);
  const week = weekKeyFor(dayKey, data.contracts.weekStartsOn);
  const c = state.contracts;
  const points = c.weekKey === week ? c.points : 0;
  const claimed = c.weekKey === week ? c.claimed : [];
  return {
    points,
    weekKey: week,
    steps: data.contracts.weeklyTrack.map((s, index) => ({ index, points: s.points, reward: s.reward, reached: points >= s.points, claimed: claimed.includes(index) })),
  };
}

export function claimTrackStep(data: GameData, state: SaveState, index: number, now: number): Record<string, number> {
  const dayKey = dayKeyFor(now, data.balance.rotation.resetHourLocal);
  syncContracts(data, state, dayKey);
  const step = data.contracts.weeklyTrack[index];
  if (!step) throw new Error('Unknown reward.');
  if (state.contracts.points < step.points) throw new Error(`Needs ${step.points} contract points this week.`);
  if (state.contracts.claimed.includes(index)) throw new Error('Already claimed.');
  const reward = resolveReward(data, state, step.reward, dayKey);
  grant(state, reward);
  state.contracts.claimed.push(index);
  return reward;
}

/** Today's contracts with their done flags, for the UI. */
export function todaysContracts(data: GameData, state: SaveState, now: number) {
  const dayKey = dayKeyFor(now, data.balance.rotation.resetHourLocal);
  const done = state.contracts.dayKey === dayKey ? state.contracts.done : [];
  return contractsFor(data, state, dayKey).map((c) => ({ ...c, done: done.includes(c.id) }));
}
