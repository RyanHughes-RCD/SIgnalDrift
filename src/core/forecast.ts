// Monte Carlo forecast for the push-or-return decision: plays the real encounter rules many times
// on throwaway copies of the squad, so the odds shown stay honest whatever the numbers are tuned to.
import type { GameData } from '../data';
import type { Expedition, SaveState } from '../state/types';
import { expStats, launch, nextEncounterAt, resolveEncounter, startPhase, type LaunchRequest } from './expedition';
import { depthLootMult } from './squad';
import { robotMaxHp } from './droids';
import { holdLoad } from './loot';

export interface DroidForecast {
  uid: string;
  name: string;
  /** Chance it's down by the end of this phase. */
  downPct: number;
  /** Average health share at the end of this phase (0 if down). */
  hpFrac: number;
  /** Chance it has run out of ammo by the end of this phase. */
  dryPct: number;
  /** Average share of its ammo left at the end of this phase (null if unarmed). */
  ammoFrac: number | null;
}

export interface PhaseForecast {
  phase: number;
  /** Average per-encounter success in this phase. */
  success: number;
  /** Average failed encounters in this phase (for runs that start it). */
  avgFails: number;
  /** Chance the squad is still in the field at the end of this phase. */
  reachPct: number;
  /** Chance the whole squad has gone down by the end of this phase (cumulative). */
  wipePct: number;
  /** Chance Threat has forced an extraction by the end of this phase (cumulative). */
  forcedPct: number;
  /** Loot multiplier for depth. */
  lootMult: number;
  /** Average cargo units in the hold at the end of this phase. */
  avgHold: number;
  droids: DroidForecast[];
}

/** Light copy for one simulated run: only what an encounter writes is copied. */
function sampleState(state: SaveState, exp: Expedition, i: number): { s: SaveState; e: Expedition } {
  const squad = new Set(exp.robotUids);
  const e: Expedition = {
    ...exp,
    id: `${exp.id}~f${i}`,
    hold: structuredClone(exp.hold),
    log: [],
    ammo: { ...exp.ammo },
    downed: [...exp.downed],
    usedTemplates: [...(exp.usedTemplates ?? [])],
    lostOnForced: undefined,
  };
  const s: SaveState = {
    ...state,
    robots: state.robots.map((r) => (squad.has(r.uid) ? { ...r } : r)),
    jumpships: state.jumpships.map((j) => (j.uid === exp.jumpshipUid ? { ...j } : j)),
    lore: [...state.lore],
    expeditions: [e],
    reports: [],
  };
  return { s, e };
}

/**
 * Simulate the next `phases` phases of an expedition `samples` times. From a comms window it starts the
 * next phase; mid-phase it plays out the rest of the current one first.
 */
export function forecastExpedition(data: GameData, state: SaveState, exp: Expedition, phases: number, samples = data.balance.expedition.forecastSamples): PhaseForecast[] {
  const max = data.balance.expedition.maxPhases;
  const first = exp.status === 'awaitingComms' ? exp.phase + 1 : exp.phase;
  const count = Math.max(0, Math.min(phases, max - first + 1));
  const acc = Array.from({ length: count }, (_, k) => ({
    phase: first + k, started: 0, completed: 0, wins: 0, fails: 0, wiped: 0, forced: 0, hold: 0,
    droids: new Map(exp.robotUids.map((u) => [u, { down: 0, hp: 0, dry: 0, ammo: 0 }])),
  }));
  if (!count || (exp.status !== 'awaitingComms' && exp.status !== 'inPhase')) return [];
  const ammoCaps = new Map(expStats(data, state, exp).robots.map((p) => [p.uid, p.ammoCap]));

  for (let i = 0; i < samples; i++) {
    const { s, e } = sampleState(state, exp, i);
    if (e.status === 'awaitingComms') {
      e.phase++;
      e.status = 'inPhase';
      startPhase(data, e, 0, expStats(data, s, e).phaseTimeMult);
    }
    let ended = false;
    for (let k = 0; k < count; k++) {
      const a = acc[k];
      if (!ended) {
        a.started++;
        const w0 = e.wins, f0 = e.fails;
        while (e.status === 'inPhase' && nextEncounterAt(e) !== undefined) resolveEncounter(data, s, e, 0);
        a.wins += e.wins - w0;
        a.fails += e.fails - f0;
        if (e.status !== 'inPhase') ended = true;
        else {
          a.completed++;
          if (k < count - 1) {
            e.phase++;
            startPhase(data, e, 0, expStats(data, s, e).phaseTimeMult);
          }
        }
      }
      // Cumulative outcomes: a run that ended earlier keeps its end state for later phases.
      if (e.extractReason === 'wiped') a.wiped++;
      if (e.extractReason === 'forced') a.forced++;
      a.hold += holdLoad(data, e.hold);
      for (const uid of exp.robotUids) {
        const r = s.robots.find((x) => x.uid === uid);
        const d = a.droids.get(uid)!;
        if (!r) continue;
        if (e.downed.includes(uid)) d.down++;
        d.hp += e.downed.includes(uid) ? 0 : r.hp / robotMaxHp(data, r);
        if (e.ammo[uid] !== undefined && e.ammo[uid] <= 0) d.dry++;
        const cap = ammoCaps.get(uid) ?? 0;
        if (cap > 0) d.ammo += Math.max(0, Math.min(1, (e.ammo[uid] ?? cap) / cap));
      }
    }
  }
  return acc.map((a) => ({
    phase: a.phase,
    success: a.wins + a.fails ? a.wins / (a.wins + a.fails) : 0,
    avgFails: a.started ? a.fails / a.started : 0,
    reachPct: a.completed / samples,
    wipePct: a.wiped / samples,
    forcedPct: a.forced / samples,
    lootMult: depthLootMult(data, a.phase),
    avgHold: a.hold / samples,
    droids: exp.robotUids.map((uid) => {
      const d = a.droids.get(uid)!;
      const r = state.robots.find((x) => x.uid === uid);
      const cap = ammoCaps.get(uid) ?? 0;
      return { uid, name: r?.name ?? uid, downPct: d.down / samples, hpFrac: d.hp / samples, dryPct: d.dry / samples, ammoFrac: cap > 0 ? d.ammo / samples : null };
    }),
  }));
}

/** Forecast a whole run before launch, pushing all the way. */
export function forecastLaunch(data: GameData, state: SaveState, req: LaunchRequest, now: number, samples = Math.round(data.balance.expedition.forecastSamples / 2)): PhaseForecast[] {
  const s: SaveState = { ...state, robots: state.robots.map((r) => (req.robotUids.includes(r.uid) ? { ...r } : r)), expeditions: [...state.expeditions], recentLoadouts: { ...state.recentLoadouts } };
  const exp = launch(data, s, req, now, 'forecast');
  return forecastExpedition(data, s, exp, data.balance.expedition.maxPhases, samples);
}
