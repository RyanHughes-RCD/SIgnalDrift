// Advances the game to "now", processing every due timer in time order.
// The same function runs on every tick and once on load for offline progress.
import type { GameData } from '../data';
import type { SaveState } from '../state/types';
import { activeExpeditions, nextEventAt, processEvent } from './expedition';
import { nextEngineeringEvent, processEngineeringEvent } from './engineering';
import { finishDecode } from './hangar';
import { finishSignalDecode } from './signals';

const MAX_EVENTS = 10_000;

export function advance(data: GameData, state: SaveState, now: number): number {
  let processed = 0;
  while (processed < MAX_EVENTS) {
    let next: { at: number; id: string } | undefined;
    for (const e of activeExpeditions(state)) {
      const at = nextEventAt(e);
      if (at !== undefined && at <= now && (!next || at < next.at)) next = { at, id: e.id };
    }
    for (const b of [...state.blueprints, ...state.signals]) {
      if (b.status === 'decoding' && b.decodeEndsAt !== undefined && b.decodeEndsAt <= now && (!next || b.decodeEndsAt < next.at)) next = { at: b.decodeEndsAt, id: b.uid };
    }
    const deployed = new Set(activeExpeditions(state).flatMap((e) => e.robotUids));
    const eng = nextEngineeringEvent(state, deployed);
    if (eng && eng.at <= now && (!next || eng.at < next.at)) {
      processEngineeringEvent(data, state, eng);
      processed++;
      continue;
    }
    if (!next) break;
    const exp = state.expeditions.find((e) => e.id === next!.id);
    if (exp) processEvent(data, state, exp);
    else {
      const bp = state.blueprints.find((b) => b.uid === next!.id);
      if (bp) finishDecode(bp);
      else finishSignalDecode(state.signals.find((x) => x.uid === next!.id)!);
    }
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
  for (const b of [...state.blueprints, ...state.signals]) if (b.status === 'decoding' && b.decodeEndsAt !== undefined && (t === undefined || b.decodeEndsAt < t)) t = b.decodeEndsAt;
  // Workshop jobs count; a critical robot's destruction deliberately doesn't, so "finish all timers" never kills a robot.
  for (const j of state.workshop) if (t === undefined || j.endsAt < t) t = j.endsAt;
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

/** Earliest timer of any kind, including comms timeouts and critical-robot countdowns. The store ticks when it passes. */
export function nextDueAt(state: SaveState): number | undefined {
  let t = nextAutoTimer(state);
  const min = (x: number | undefined) => { if (x !== undefined && (t === undefined || x < t)) t = x; };
  for (const e of activeExpeditions(state)) min(nextEventAt(e));
  min(nextEngineeringEvent(state, new Set(activeExpeditions(state).flatMap((e) => e.robotUids)))?.at);
  return t;
}
