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
  // The Static's faction lives only in contested space, so it never leads an Incursion.
  const sf = data.balance.static.enabled ? data.balance.static.faction : null;
  const factions = [...data.factions.values()].filter((f) => f.enabled && f.id !== sf).map((f) => f.id);
  if (!factions.length) return null;
  const factionId = rng.pick(factions);
  const pool = [...data.locations.keys()].filter((l) => enabledRoster(data, l).includes(factionId));
  const locations: string[] = [];
  while (locations.length < cfg.locations && pool.length) locations.push(pool.splice(Math.floor(rng.next() * pool.length), 1)[0]);
  return { weekKey, factionId, locations };
}

// ---------- The Static ----------
// Every spreadEveryDays the Static pulses to one node it can reach (a location whose roster has the
// Static faction), seeded by the pulse. A node is contested while one of the last `activePulses`
// pulses landed on it, unless a squad cleared it after that pulse. Pure, so every screen agrees.

/** Locations the Static can contest. */
export function staticPool(data: GameData): string[] {
  const f = data.balance.static.faction;
  return [...data.locations.values()].filter((l) => l.factionRoster.includes(f)).map((l) => l.id);
}

function pulseTarget(data: GameData, salt: string, pulse: number): string {
  const pool = staticPool(data);
  return new Rng(`static:${salt}:${pulse}`).pick(pool);
}

/** Most recent active pulse (as a day index) that landed on loc, at or before day index idx. */
function lastPulseOn(data: GameData, salt: string, loc: string, idx: number): number | undefined {
  const { spreadEveryDays: every, activePulses } = data.balance.static;
  const latest = Math.floor(idx / every);
  for (let p = latest; p > latest - activePulses && p >= 0; p--) if (pulseTarget(data, salt, p) === loc) return p * every;
  return undefined;
}

/** Contested nodes on a day, given when each was last cleared. */
export function contestedNodes(data: GameData, salt: string, clearedAt: Record<string, string>, dayKey: string): string[] {
  if (!data.balance.static.enabled) return [];
  const { epoch } = data.balance.rotation;
  const idx = dayIndex(dayKey, epoch);
  return staticPool(data).filter((loc) => {
    const pulse = lastPulseOn(data, salt, loc, idx);
    if (pulse === undefined) return false;
    const cleared = clearedAt[loc];
    return !cleared || dayIndex(cleared, epoch) < pulse;
  });
}

/** When and where the Static next pulses after dayKey. */
export function nextPulse(data: GameData, salt: string, dayKey: string): { dayKey: string; location: string } {
  const every = data.balance.static.spreadEveryDays;
  const { epoch } = data.balance.rotation;
  const p = Math.floor(dayIndex(dayKey, epoch) / every) + 1;
  return { dayKey: dayKeyFromIndex(p * every, epoch), location: pulseTarget(data, salt, p) };
}

export function rotationFor(
  data: GameData,
  salt: string,
  overrides: Record<string, Record<string, string>>,
  dayKey: string,
  /** When each Static node was last cleared. Without it the Static is not applied (raw rotation). */
  staticCleared?: Record<string, string>,
): Rotation {
  const rot = { ...generatedRotation(data, salt, dayKey) };
  const inc = incursionFor(data, salt, dayKey);
  if (inc) for (const l of inc.locations) rot[l] = inc.factionId;
  // The Static wins over the Incursion: a contested node always belongs to its faction.
  if (staticCleared && data.balance.static.enabled) {
    const sf = data.balance.static.faction;
    const contested = new Set(contestedNodes(data, salt, staticCleared, dayKey));
    for (const loc of Object.keys(rot)) {
      if (contested.has(loc)) rot[loc] = sf;
      else if (rot[loc] === sf) {
        // The Static faction only lives in contested space: someone else holds this site today.
        const others = enabledRoster(data, loc).filter((f) => f !== sf);
        if (others.length) rot[loc] = new Rng(`unstatic:${salt}:${dayKey}:${loc}`).pick(others);
      }
    }
  }
  return { ...rot, ...(overrides[dayKey] ?? {}) };
}

/** The rotation as the player sees it: Incursion, then the Static, then dev overrides. */
export function rotationForState(data: GameData, state: { rotation: { seedSalt: string; overrides: Record<string, Record<string, string>> }; starMap: { clearedAt: Record<string, string> } }, dayKey: string): Rotation {
  return rotationFor(data, state.rotation.seedSalt, state.rotation.overrides, dayKey, state.starMap.clearedAt);
}
