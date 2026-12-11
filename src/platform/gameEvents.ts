// Watches state changes and turns them into player-facing moments: sounds, haptics and local notifications.
// Diffing old vs new state keeps this out of the pure game logic, and it works the same after offline catch-up.
import type { GameData } from '../data';
import type { SaveState } from '../state/types';
import type { SoundId } from '../data/schemas';
import { HOUR } from '../core/clock';

export interface GameMoment {
  sound: SoundId;
  /** Notification title + body; omitted for moments that don't deserve one. */
  title?: string;
  body?: string;
  /** Collapse key, so repeated notifications replace each other. */
  tag?: string;
}

/** Pure: what happened between two states. `warned` remembers critical warnings already sent. */
export function diffMoments(data: GameData, prev: SaveState, next: SaveState, now: number, warned: Set<string>): GameMoment[] {
  const out: GameMoment[] = [];
  const loc = (id: string) => data.locations.get(id)?.name ?? id;

  for (const e of next.expeditions) {
    const before = prev.expeditions.find((x) => x.id === e.id);
    if (e.status === 'awaitingComms' && before && before.status !== 'awaitingComms') {
      out.push({ sound: 'commsOpen', title: 'Comms window open', body: `Squad at ${loc(e.locationId)} is waiting for orders (Threat ${Math.round(e.threat)}).`, tag: `comms-${e.id}` });
    }
  }
  const prevReports = new Set(prev.reports.map((r) => r.id));
  for (const r of next.reports) {
    if (prevReports.has(r.id)) continue;
    const forced = r.extractReason === 'forced' || r.extractReason === 'wiped';
    const why = r.extractReason === 'wiped' ? 'The whole squad went down: part of the hold was lost.' : 'Forced extraction: part of the hold was lost.';
    out.push({ sound: forced ? 'forced' : 'returnHome', title: forced ? 'Squad home, battered' : 'Squad home', body: `Back from ${loc(r.locationId)}. ${forced ? why : 'The hold has been unloaded.'}`, tag: `return-${r.id}` });
  }
  const nextRobots = new Map(next.robots.map((r) => [r.uid, r]));
  for (const r of prev.robots) {
    const n = nextRobots.get(r.uid);
    if (!n && next.memoryCores.length > prev.memoryCores.length) {
      out.push({ sound: 'robotDestroyed', title: `${r.name} was destroyed`, body: 'It left a Memory Core in Engineering.', tag: `lost-${r.uid}` });
      continue;
    }
    if (n && (n.traits.length > r.traits.length || n.pendingTraits.length > r.pendingTraits.length)) out.push({ sound: 'traitEarned' });
  }
  for (const r of next.robots) {
    if (r.destroyAt === undefined || warned.has(r.uid)) continue;
    const left = r.destroyAt - now;
    if (left > 0 && left <= data.balance.notifications.criticalWarningHours * HOUR) {
      warned.add(r.uid);
      out.push({ sound: 'error', title: `${r.name} is running out of time`, body: 'Start a repair in Engineering or it will be destroyed.', tag: `crit-${r.uid}` });
    }
  }
  const nextSignals = new Map(next.signals.map((s) => [s.uid, s]));
  for (const s of prev.signals) {
    const n = nextSignals.get(s.uid);
    const name = data.weapons.get(s.weaponDefId)?.name ?? 'Exotic';
    if (!n && next.weapons.some((w) => w.defId === s.weaponDefId)) out.push({ sound: 'signalUnlocked', title: `${name} unlocked`, body: 'The signal resolved. The weapon is in your armoury.', tag: `sig-${s.uid}` });
    else if (n && n.step > s.step) out.push({ sound: 'signalStep', title: 'Signal fragment recovered', body: `${name}: step ${n.step} complete.`, tag: `sig-${s.uid}` });
    else if (n && s.status === 'decoding' && n.status === 'active') out.push({ sound: 'jobDone', title: 'Signal decoded', body: `The first step of the ${name} signal is ready.`, tag: `sig-${s.uid}` });
  }
  for (const b of prev.blueprints) {
    if (b.status === 'decoding' && next.blueprints.find((x) => x.uid === b.uid)?.status === 'known') out.push({ sound: 'jobDone', title: 'Blueprint decoded', body: 'Start construction in the Hangar.', tag: `bp-${b.uid}` });
  }
  const nextJobs = new Set(next.workshop.map((j) => j.uid));
  for (const j of prev.workshop) {
    if (nextJobs.has(j.uid)) continue;
    // Gone because it finished (not because the save was replaced).
    if (j.endsAt <= now) out.push({ sound: 'jobDone', title: j.kind === 'repair' ? 'Repair finished' : 'New robot ready', body: 'Engineering Bay job complete.', tag: `job-${j.uid}` });
  }
  return out;
}
