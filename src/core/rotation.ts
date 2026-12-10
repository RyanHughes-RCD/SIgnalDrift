// Daily faction rotation. Each day is generated from a seed of the date + a salt, chained forward
// from a fixed epoch so the consecutive-day and weekly-coverage rules can see earlier days.
import type { GameData } from '../data';
import { Rng } from './rng';
import { HOUR } from './clock';

export type Rotation = Record<string /* locationId */, string /* factionId */>;

const DAY_MS = 24 * HOUR;

function pad(n: number) {
  return n.toString().padStart(2, '0');
}

/** The rotation day for a game time: local date of (time - reset hour). */
export function dayKeyFor(gameMs: number, resetHourLocal: number): string {
  const d = new Date(gameMs - resetHourLocal * HOUR);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Game time of the next rotation reset after gameMs. */
export function nextResetAt(gameMs: number, resetHourLocal: number): number {
  const d = new Date(gameMs);
  const reset = new Date(d.getFullYear(), d.getMonth(), d.getDate(), resetHourLocal, 0, 0, 0);
  if (reset.getTime() <= gameMs) reset.setDate(reset.getDate() + 1);
  return reset.getTime();
}

export function dayIndex(dayKey: string, epoch: string): number {
  return Math.round((Date.parse(dayKey + 'T00:00:00Z') - Date.parse(epoch + 'T00:00:00Z')) / DAY_MS);
}

export function dayKeyFromIndex(index: number, epoch: string): string {
  return new Date(Date.parse(epoch + 'T00:00:00Z') + index * DAY_MS).toISOString().slice(0, 10);
}

interface Chain {
  start: number;
  days: Rotation[];
}
const cache = new WeakMap<GameData, Map<string, Chain>>();

function enabledRoster(data: GameData, locationId: string): string[] {
  const loc = data.locations.get(locationId)!;
  return loc.factionRoster.filter((f) => data.factions.get(f)?.enabled);
}

function generateDay(data: GameData, salt: string, index: number, prev: (i: number) => Rotation | undefined): Rotation {
  const { maxConsecutiveDays, coverageWindowDays, epoch } = data.balance.rotation;
  const dayKey = dayKeyFromIndex(index, epoch);
  const locations = [...data.locations.keys()];
  const rot: Rotation = {};

  const heldStreak = (loc: string, faction: string) => {
    let n = 0;
    for (let k = 1; k <= maxConsecutiveDays; k++) {
      if (prev(index - k)?.[loc] === faction) n++;
      else break;
    }
    return n;
  };
  const allowed = (loc: string, faction: string) => heldStreak(loc, faction) < maxConsecutiveDays;

  for (const loc of locations) {
    const roster = enabledRoster(data, loc);
    const ok = roster.filter((f) => allowed(loc, f));
    const rng = new Rng(`rotation:${salt}:${dayKey}:${loc}`);
    rot[loc] = rng.pick(ok.length ? ok : roster);
  }

  // Weekly coverage: on the last day of each window, make sure every enabled faction appeared.
  const windowStart = index - (((index % coverageWindowDays) + coverageWindowDays) % coverageWindowDays);
  if (index - windowStart === coverageWindowDays - 1) {
    const seen = new Set<string>(Object.values(rot));
    for (let i = windowStart; i < index; i++) {
      const r = prev(i);
      if (r) Object.values(r).forEach((f) => seen.add(f));
    }
    const rng = new Rng(`coverage:${salt}:${dayKey}`);
    for (const f of data.factions.values()) {
      if (!f.enabled || seen.has(f.id)) continue;
      const counts = new Map<string, number>();
      Object.values(rot).forEach((x) => counts.set(x, (counts.get(x) ?? 0) + 1));
      // Only replace a faction that appears more than once today, so we don't uncover another one.
      const spots = locations.filter(
        (loc) => enabledRoster(data, loc).includes(f.id) && allowed(loc, f.id) && (counts.get(rot[loc]) ?? 0) > 1,
      );
      const fallback = locations.filter((loc) => enabledRoster(data, loc).includes(f.id));
      const target = spots.length ? rng.pick(spots) : fallback.length ? rng.pick(fallback) : undefined;
      if (target) {
        rot[target] = f.id;
        seen.add(f.id);
      }
    }
  }
  return rot;
}

/** The generated rotation for a day (without dev overrides). */
export function generatedRotation(data: GameData, salt: string, dayKey: string): Rotation {
  const idx = dayIndex(dayKey, data.balance.rotation.epoch);
  let bySalt = cache.get(data);
  if (!bySalt) cache.set(data, (bySalt = new Map()));
  let chain = bySalt.get(salt);
  const start = Math.min(0, idx);
  if (!chain || chain.start > start) {
    chain = { start, days: [] };
    bySalt.set(salt, chain);
  }
  const c = chain;
  const get = (i: number) => (i >= c.start ? c.days[i - c.start] : undefined);
  while (c.start + c.days.length <= idx) {
    const i = c.start + c.days.length;
    c.days.push(generateDay(data, salt, i, get));
  }
  return c.days[idx - c.start];
}

/** The dayKey of the first day of the week that holds dayKey. */
export function weekKeyFor(dayKey: string, weekStartsOn: number): string {
  const d = new Date(dayKey + 'T00:00:00Z');
  const back = (d.getUTCDay() - weekStartsOn + 7) % 7;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}

export interface Incursion {
  weekKey: string;
  factionId: string;
  /** Locations the Incursion faction is forced onto this week. */
  locations: string[];
}

/** This week's Incursion: a faction picked from the week's seed, plus the locations it takes over. */
export function incursionFor(data: GameData, salt: string, dayKey: string): Incursion | null {
  const cfg = data.balance.incursion;
  if (!cfg.enabled) return null;
  const weekKey = weekKeyFor(dayKey, cfg.weekStartsOn);
  const rng = new Rng(`incursion:${salt}:${weekKey}`);
  const factions = [...data.factions.values()].filter((f) => f.enabled).map((f) => f.id);
  if (!factions.length) return null;
  const factionId = rng.pick(factions);
  const pool = [...data.locations.keys()].filter((l) => enabledRoster(data, l).includes(factionId));
  const locations: string[] = [];
  while (locations.length < cfg.locations && pool.length) locations.push(pool.splice(Math.floor(rng.next() * pool.length), 1)[0]);
  return { weekKey, factionId, locations };
}

export function rotationFor(
  data: GameData,
  salt: string,
  overrides: Record<string, Record<string, string>>,
  dayKey: string,
): Rotation {
  const rot = { ...generatedRotation(data, salt, dayKey) };
  const inc = incursionFor(data, salt, dayKey);
  if (inc) for (const l of inc.locations) rot[l] = inc.factionId;
  return { ...rot, ...(overrides[dayKey] ?? {}) };
}
