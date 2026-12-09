// Advances the game to "now", processing every due timer in time order.
// The same function runs on every tick and once on load for offline progress.
import type { GameData } from '../data';
import type { SaveState } from '../state/types';
import { activeExpeditions, nextEventAt, processEvent } from './expedition';
import { finishDecode } from './hangar';

const MAX_EVENTS = 10_000;

export function advance(data: GameData, state: SaveState, now: number): number {
  let processed = 0;
  while (processed < MAX_EVENTS) {
    let next: { at: number; id: string } | undefined;
    for (const e of activeExpeditions(state)) {
      const at = nextEventAt(e);
      if (at !== undefined && at <= now && (!next || at < next.at)) next = { at, id: e.id };
    }
    for (const b of state.blueprints) {
      if (b.status === 'decoding' && b.decodeEndsAt !== undefined && b.decodeEndsAt <= now && (!next || b.decodeEndsAt < next.at)) next = { at: b.decodeEndsAt, id: b.uid };
    }
    if (!next) break;
    const exp = state.expeditions.find((e) => e.id === next!.id);
    if (exp) processEvent(data, state, exp);
    else finishDecode(state.blueprints.find((b) => b.uid === next!.id)!);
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
  for (const b of state.blueprints) if (b.status === 'decoding' && b.decodeEndsAt !== undefined && (t === undefined || b.decodeEndsAt < t)) t = b.decodeEndsAt;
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
