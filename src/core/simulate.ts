// Advances the game to "now", processing every due timer in time order.
// The same function runs on every tick and once on load for offline progress.
import type { GameData } from '../data';
import type { SaveState } from '../state/types';
import { activeExpeditions, nextEventAt, processEvent } from './expedition';

const MAX_EVENTS = 10_000;

export function advance(data: GameData, state: SaveState, now: number): number {
  let processed = 0;
  while (processed < MAX_EVENTS) {
    let next: { at: number; id: string } | undefined;
    for (const e of activeExpeditions(state)) {
      const at = nextEventAt(e);
      if (at !== undefined && at <= now && (!next || at < next.at)) next = { at, id: e.id };
    }
    if (!next) break;
    const exp = state.expeditions.find((e) => e.id === next!.id)!;
    processEvent(data, state, exp);
    processed++;
  }
  state.lastSimulatedAt = Math.max(state.lastSimulatedAt, now);
  return processed;
}

/** Earliest timer that does not need the player (phase ends and returns). */
export function nextAutoTimer(state: SaveState): number | undefined {
  let t: number | undefined;
  for (const e of activeExpeditions(state)) {
    const at = e.status === 'inPhase' ? e.phaseEndsAt : e.status === 'returning' ? e.returnAt : undefined;
    if (at !== undefined && (t === undefined || at < t)) t = at;
  }
  return t;
}

/** Earliest phase end (= next comms window). */
export function nextCommsWindow(state: SaveState): number | undefined {
  let t: number | undefined;
  for (const e of activeExpeditions(state)) {
    if (e.status === 'inPhase' && e.phaseEndsAt !== undefined && (t === undefined || e.phaseEndsAt < t)) t = e.phaseEndsAt;
  }
  return t;
}
