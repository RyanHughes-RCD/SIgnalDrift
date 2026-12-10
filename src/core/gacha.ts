// Decryption (gacha): banners from today's rotation, rarity rolls with pity, Exotic Signals.
// Duplicates are kept as extra copies; the player can shard any weapon manually (see weapons.ts).
import type { GameData } from '../data';
import type { Rarity } from '../data/schemas';
import type { SaveState, PityState } from '../state/types';
import { Rng, newId } from './rng';
import { newWeapon } from './weapons';
import { todaysRotation } from './expedition';
import { shipEffects } from './ship';
import { incursionFor } from './rotation';

export const RARITIES: Rarity[] = ['common', 'rare', 'legendary', 'exotic'];

export interface Banner {
  id: string; // 'standard' or the faction id
  name: string;
  factionId: string | null;
  /** May be fractional on the standard banner; a batch costs ceil(pulls x cachesPerPull). */
  cachesPerPull: number;
  /** Cache material ids this banner accepts. */
  accepts: string[];
  /** Premium banners (the Incursion) can raise the featured share and lower legendary pity. */
  featuredShare?: number;
  legendaryHard?: number;
}

function cacheIdFor(data: GameData, factionId: string) {
  return [...data.materials.values()].find((m) => m.kind === 'cache' && m.faction === factionId)?.id;
}

export function activeBanners(data: GameData, state: SaveState, now: number): Banner[] {
  const g = data.balance.gacha;
  const { rotation } = todaysRotation(data, state, now);
  const factions = [...new Set(Object.values(rotation))];
  const banners: Banner[] = [];
  for (const fid of factions) {
    const f = data.factions.get(fid)!;
    const cache = cacheIdFor(data, fid);
    if (!cache) continue;
    banners.push({ id: fid, name: g.factionBannerName.replace('{faction}', f.name.replace(/^The /, '')), factionId: fid, cachesPerPull: g.cachesPerPull.factionBanner, accepts: [cache] });
  }
  // The week's Incursion gets a premium banner on its faction's caches.
  const { dayKey } = todaysRotation(data, state, now);
  const inc = incursionFor(data, state.rotation.seedSalt, dayKey);
  const incCache = inc && cacheIdFor(data, inc.factionId);
  if (inc && incCache && factions.includes(inc.factionId)) {
    const b = data.balance.incursion.banner;
    const f = data.factions.get(inc.factionId)!;
    banners.unshift({ id: 'incursion', name: b.name.replace('{faction}', f.name.replace(/^The /, '')), factionId: inc.factionId, cachesPerPull: b.cachesPerPull, accepts: [incCache], featuredShare: b.featuredShare, legendaryHard: b.legendaryHard });
  }
  banners.push({
    id: 'standard',
    name: g.standardBannerName,
    factionId: null,
    // The Decryption Bay's level (and power) lowers the off-banner penalty.
    cachesPerPull: shipEffects(data, state).standardCachesPerPull ?? g.cachesPerPull.standardBanner,
    accepts: [...data.materials.values()].filter((m) => m.kind === 'cache').map((m) => m.id),
  });
  return banners;
}

export function emptyPity(): PityState {
  return { sinceLegendary: 0, sinceExotic: 0, pulls: 0 };
}

/** Exotic chance for the next pull given pity (soft pity raises it). */
export function exoticChance(data: GameData, pity: PityState): number {
  const { rates, pity: p } = data.balance.gacha;
  const next = pity.sinceExotic + 1;
  if (next >= p.exoticHard) return 1;
  const soft = next >= p.exoticSoftStart ? (next - p.exoticSoftStart + 1) * p.exoticSoftStep : 0;
  return Math.min(1, rates.exotic + soft);
}

export function rollRarity(data: GameData, pity: PityState, rng: Rng, legendaryHard = data.balance.gacha.pity.legendaryHard): Rarity {
  const { rates } = data.balance.gacha;
  const ex = exoticChance(data, pity);
  const r = rng.next();
  if (r < ex) return 'exotic';
  if (pity.sinceLegendary + 1 >= legendaryHard) return 'legendary';
  // Remaining probability is shared by the other rarities in their base proportions.
  const scale = (1 - ex) / (1 - rates.exotic);
  if (r < ex + rates.legendary * scale) return 'legendary';
  if (r < ex + (rates.legendary + rates.rare) * scale) return 'rare';
  return 'common';
}

export function advancePity(pity: PityState, rarity: Rarity): PityState {
  return {
    pulls: pity.pulls + 1,
    sinceLegendary: rarity === 'legendary' || rarity === 'exotic' ? 0 : pity.sinceLegendary + 1,
    sinceExotic: rarity === 'exotic' ? 0 : pity.sinceExotic + 1,
  };
}

export function pickWeapon(data: GameData, banner: Pick<Banner, 'factionId' | 'featuredShare'>, rarity: Rarity, rng: Rng): { defId: string; featured: boolean } {
  const all = [...data.weapons.values()].filter((w) => w.rarity === rarity);
  const featured = banner.factionId ? all.filter((w) => w.faction === banner.factionId) : [];
  const rest = all.filter((w) => !featured.includes(w));
  if (featured.length && (!rest.length || rng.chance(banner.featuredShare ?? data.balance.gacha.featuredShare))) return { defId: rng.pick(featured).id, featured: true };
  return { defId: rng.pick(rest).id, featured: false };
}

export interface PullResult {
  rarity: Rarity;
  weaponDefId: string;
  featured: boolean;
  outcome: 'new' | 'signal';
  /** How many copies of this weapon the player owns after this pull (2+ = duplicate). */
  copies: number;
}

/** How many pulls the player can afford on this banner. */
export function batchCost(banner: Banner, count: number) {
  return Math.ceil(count * banner.cachesPerPull - 1e-9);
}

export function affordablePulls(state: SaveState, banner: Banner): number {
  const total = banner.accepts.reduce((n, id) => n + (state.materials[id] ?? 0), 0);
  return Math.floor(total / banner.cachesPerPull + 1e-9);
}

function payForBatch(state: SaveState, banner: Banner, count: number) {
  let owed = batchCost(banner, count);
  // Spend from the largest piles first.
  for (const id of [...banner.accepts].sort((a, b) => (state.materials[b] ?? 0) - (state.materials[a] ?? 0))) {
    const take = Math.min(owed, state.materials[id] ?? 0);
    state.materials[id] = (state.materials[id] ?? 0) - take;
    owed -= take;
  }
  if (owed > 0) throw new Error('Not enough caches for this banner.');
}

export function ownsWeaponOrSignal(state: SaveState, defId: string) {
  return state.weapons.some((w) => w.defId === defId) || state.signals.some((s) => s.weaponDefId === defId);
}

export function pull(data: GameData, state: SaveState, bannerId: string, count: number, now: number): PullResult[] {
  if (!shipEffects(data, state).has('decryption_bay')) throw new Error('Build a Weapon Decryption Bay to decrypt caches.');
  const banner = activeBanners(data, state, now).find((b) => b.id === bannerId);
  if (!banner) throw new Error('That banner is not active today.');
  if (affordablePulls(state, banner) < count) throw new Error(`Need ${batchCost(banner, count)} caches for ${count} pull${count > 1 ? 's' : ''}.`);
  payForBatch(state, banner, count);
  const g = data.balance.gacha;
  const rolls: { rarity: Rarity; defId: string; featured: boolean }[] = [];
  let pity = state.pity[banner.id] ?? emptyPity();
  for (let i = 0; i < count; i++) {
    const rng = new Rng(`gacha:${state.createdAt}:${state.gachaPulls++}`);
    let rarity = rollRarity(data, pity, rng, banner.legendaryHard);
    if (i === count - 1 && count >= g.multiPull.count && g.multiPull.guaranteeRareOrBetter && rarity === 'common' && rolls.every((r) => r.rarity === 'common')) {
      rarity = 'rare';
    }
    pity = advancePity(pity, rarity);
    const w = pickWeapon(data, banner, rarity, rng);
    rolls.push({ rarity, defId: w.defId, featured: w.featured });
  }
  state.pity[banner.id] = pity;

  const results: PullResult[] = [];
  for (const r of rolls) {
    const owned = state.weapons.some((w) => w.defId === r.defId);
    if (r.rarity === 'exotic' && !owned) {
      // An exotic you don't own yet arrives as a signal to decode.
      state.signals.push({ uid: newId('sig'), weaponDefId: r.defId, obtainedAt: now, status: 'encrypted', step: 0 });
      results.push({ rarity: r.rarity, weaponDefId: r.defId, featured: r.featured, outcome: 'signal', copies: 0 });
    } else {
      state.weapons.push(newWeapon(data, r.defId, new Rng(`perks:${state.createdAt}:${state.gachaPulls}:${results.length}`)));
      const copies = state.weapons.filter((w) => w.defId === r.defId).length;
      results.push({ rarity: r.rarity, weaponDefId: r.defId, featured: r.featured, outcome: 'new', copies });
    }
  }
  return results;
}

/** Grant a signal's weapon and retire the signal. The quest chain calls this after its last step; the dev panel calls it directly. */
export function unlockSignal(data: GameData, state: SaveState, signalUid: string) {
  const sig = state.signals.find((s) => s.uid === signalUid);
  if (!sig) return;
  state.signals = state.signals.filter((s) => s.uid !== signalUid);
  state.weapons.push(newWeapon(data, sig.weaponDefId, new Rng(`signal:${sig.uid}`)));
}

export interface GachaSimReport {
  pulls: number;
  counts: Record<Rarity, number>;
  pct: Record<Rarity, number>;
  avgPullsToLegendary: number;
  avgPullsToExotic: number;
  maxPullsToLegendary: number;
  maxPullsToExotic: number;
  featuredPctOfLegendaryPlus: number;
}

/** Pity-aware simulation of N pulls on one banner. Doesn't touch any save. */
export function simulateGacha(data: GameData, factionId: string | null, pulls: number, seed = 'sim'): GachaSimReport {
  const rng = new Rng(`gachasim:${seed}`);
  const counts: Record<Rarity, number> = { common: 0, rare: 0, legendary: 0, exotic: 0 };
  let pity = emptyPity();
  const toLeg: number[] = [], toEx: number[] = [];
  let sinceLeg = 0, sinceEx = 0, featuredHi = 0, hi = 0;
  for (let i = 0; i < pulls; i++) {
    const rarity = rollRarity(data, pity, rng);
    pity = advancePity(pity, rarity);
    counts[rarity]++;
    sinceLeg++;
    sinceEx++;
    if (rarity === 'legendary' || rarity === 'exotic') {
      toLeg.push(sinceLeg);
      sinceLeg = 0;
      hi++;
      if (pickWeapon(data, { factionId }, rarity, rng).featured) featuredHi++;
    }
    if (rarity === 'exotic') {
      toEx.push(sinceEx);
      sinceEx = 0;
    }
  }
  const avg = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
  const pct = Object.fromEntries(RARITIES.map((r) => [r, (counts[r] / pulls) * 100])) as Record<Rarity, number>;
  return {
    pulls,
    counts,
    pct,
    avgPullsToLegendary: avg(toLeg),
    avgPullsToExotic: avg(toEx),
    maxPullsToLegendary: Math.max(0, ...toLeg),
    maxPullsToExotic: Math.max(0, ...toEx),
    featuredPctOfLegendaryPlus: hi ? (featuredHi / hi) * 100 : 0,
  };
}
