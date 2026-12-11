// Lifetime stats for the Logbook. Counters live in state.stats (defaulted, so older saves start at zero).
import type { GameData } from '../data';
import type { Expedition, SaveState } from '../state/types';

const bump = (c: Record<string, number>, k: string, n = 1) => { c[k] = (c[k] ?? 0) + n; };
const best = (c: Record<string, number>, k: string, v: number) => { c[k] = Math.max(c[k] ?? 0, v); };

/** Called once when a squad gets home. */
export function recordRunStats(data: GameData, state: SaveState, exp: Expedition) {
  const c = state.stats;
  bump(c, 'runs');
  bump(c, `loc_${exp.locationId}`);
  bump(c, `vs_${exp.factionId}`);
  if (exp.extractReason === 'forced') bump(c, 'forced');
  if (exp.extractReason === 'wiped') bump(c, 'wiped');
  best(c, 'deepestPhase', exp.phase);
  best(c, 'maxThreat', Math.round(exp.threat));
  for (const [id, n] of Object.entries(exp.hold.items)) {
    const kind = data.materials.get(id)?.kind;
    if (id === 'credits') bump(c, 'credits', n);
    else if (kind === 'cache') bump(c, 'caches', n);
    else if (kind === 'component') bump(c, 'components', n);
  }
  bump(c, 'blueprints', exp.hold.blueprints.length);
  bump(c, 'signals', exp.hold.signals.length);
}

export interface StatLine { label: string; value: string }

export function statLines(data: GameData, state: SaveState): StatLine[] {
  const c = state.stats;
  const n = (k: string) => c[k] ?? 0;
  const owned = new Set(state.weapons.map((w) => w.defId));
  const exotics = [...data.weapons.values()].filter((w) => w.rarity === 'exotic');
  const favourite = [...data.locations.values()].sort((a, b) => n(`loc_${b.id}`) - n(`loc_${a.id}`))[0];
  return [
    { label: 'Runs home', value: String(n('runs')) },
    { label: 'Forced extractions', value: String(n('forced')) },
    { label: 'Squads wiped', value: String(n('wiped')) },
    { label: 'Deepest phase', value: n('deepestPhase') ? String(n('deepestPhase')) : '—' },
    { label: 'Highest Threat survived', value: String(n('maxThreat')) },
    { label: 'Credits brought home', value: n('credits').toLocaleString() },
    { label: 'Caches recovered', value: String(n('caches')) },
    { label: 'Rare components', value: String(n('components')) },
    { label: 'Blueprints found', value: String(n('blueprints')) },
    { label: 'Exotic Signals found', value: String(n('signals')) },
    { label: 'Decryptions', value: String(state.gachaPulls) },
    { label: 'Exotics owned', value: `${exotics.filter((w) => owned.has(w.id)).length}/${exotics.length}` },
    { label: 'Robots in service', value: String(state.robots.length) },
    { label: 'Memory Cores kept', value: String(state.memoryCores.length) },
    { label: 'Most-visited location', value: favourite && n(`loc_${favourite.id}`) ? favourite.name : '—' },
  ];
}

/** Days since the last save export (or since the game started, if never). */
export function daysSinceBackup(state: SaveState, realNow = Date.now()): number {
  return (realNow - Math.max(state.settings.lastExportAt, state.createdAt)) / 86_400_000;
}
