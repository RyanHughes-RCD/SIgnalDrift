// Exotic Signals: breadcrumb quests. A signal is decoded in the Signal Decoder, then each step is an
// expedition condition (location + faction + minimum phase, sometimes an element) checked when a squad gets home.
import type { GameData } from '../data';
import type { SignalChain, SignalStep } from '../data/schemas';
import type { Expedition, ExoticSignal, SaveState } from '../state/types';
import { HOUR } from './clock';
import { newId, type Rng } from './rng';
import { decoderBusy } from './hangar';
import { shipEffects } from './ship';
import { unlockSignal } from './gacha';
import { rotationForState, dayKeyFor, dayIndex, dayKeyFromIndex } from './rotation';

export function chainFor(data: GameData, weaponDefId: string): SignalChain {
  return data.signalChains.get(weaponDefId) ?? data.signalChains.get('*')!;
}

export function currentStep(data: GameData, sig: ExoticSignal): SignalStep | null {
  if (sig.status !== 'active') return null;
  return chainFor(data, sig.weaponDefId).steps[sig.step] ?? null;
}

/** "Reach Phase 3+ at Titan Foundry against The Concord with an Arc weapon aboard, without forced extraction." */
export function describeStep(data: GameData, st: SignalStep): string {
  const where = st.location === 'any' ? 'any location' : data.locations.get(st.location)!.name;
  const who = st.faction === 'any' ? '' : ` against ${data.factions.get(st.faction)!.name}`;
  const el = st.element ? ` with an ${data.elements.get(st.element)!.name} weapon aboard` : '';
  const safe = st.noForced ? ', and come home without a forced extraction' : '';
  return `Reach Phase ${st.minPhase}+ at ${where}${who}${el}${safe}.`;
}

/** Which locations satisfy a step's location + faction on a given day. */
export function stepLocationsOn(data: GameData, state: SaveState, st: SignalStep, dayKey: string): string[] {
  const rot = rotationForState(data, state, dayKey);
  return Object.entries(rot)
    .filter(([loc, fac]) => (st.location === 'any' || st.location === loc) && (st.faction === 'any' || st.faction === fac))
    .map(([loc]) => loc);
}

export function stepAvailableToday(data: GameData, state: SaveState, st: SignalStep, now: number): string[] {
  return stepLocationsOn(data, state, st, dayKeyFor(now, data.balance.rotation.resetHourLocal));
}

/** Upcoming days (within the Bridge's forecast range) where the step can be attempted. Day 0 = today. */
export function stepForecast(data: GameData, state: SaveState, st: SignalStep, now: number): { day: number; dayKey: string; locations: string[] }[] {
  const epoch = data.balance.rotation.epoch;
  const today = dayIndex(dayKeyFor(now, data.balance.rotation.resetHourLocal), epoch);
  const days = shipEffects(data, state).previewDays;
  const out = [];
  for (let d = 0; d <= days; d++) {
    const dayKey = dayKeyFromIndex(today + d, epoch);
    const locations = stepLocationsOn(data, state, st, dayKey);
    if (locations.length) out.push({ day: d, dayKey, locations });
  }
  return out;
}

/** Did this finished run satisfy the step? */
export function stepMet(data: GameData, state: SaveState, st: SignalStep, exp: Expedition): boolean {
  if (st.location !== 'any' && st.location !== exp.locationId) return false;
  if (st.faction !== 'any' && st.faction !== exp.factionId) return false;
  if (exp.phase < st.minPhase) return false;
  if (st.noForced && (exp.extractReason === 'forced' || exp.extractReason === 'wiped')) return false;
  if (st.element) {
    const carried = exp.robotUids.some((u) => {
      const r = state.robots.find((x) => x.uid === u);
      const w = r?.weaponUid ? state.weapons.find((x) => x.uid === r.weaponUid) : undefined;
      return w && data.weapons.get(w.defId)?.element === st.element;
    });
    if (!carried) return false;
  }
  return true;
}

export function signalDecodeHours(data: GameData, state: SaveState): number | null {
  return shipEffects(data, state).signalDecodeHours;
}

export function startSignalDecode(data: GameData, state: SaveState, uid: string, now: number) {
  const hours = signalDecodeHours(data, state);
  if (hours === null) throw new Error('Build a Signal Decoder to decode Exotic Signals.');
  if (decoderBusy(state)) throw new Error('The Signal Decoder is already busy.');
  const sig = state.signals.find((s) => s.uid === uid);
  if (!sig || sig.status !== 'encrypted') throw new Error('Nothing to decode.');
  sig.status = 'decoding';
  sig.decodeEndsAt = now + hours * HOUR;
}

export function finishSignalDecode(sig: ExoticSignal) {
  sig.status = 'active';
  sig.step = 0;
  sig.decodeEndsAt = undefined;
}

/** Exotic weapons the player has no copy and no signal of: the pool for signal drops. */
export function signalCandidates(data: GameData, state: SaveState, extra: string[] = []): string[] {
  const owned = new Set([...state.weapons.map((w) => w.defId), ...state.signals.map((s) => s.weaponDefId), ...extra]);
  for (const e of state.expeditions) e.hold.signals.forEach((id) => owned.add(id));
  return [...data.weapons.values()].filter((w) => w.rarity === 'exotic' && !owned.has(w.id)).map((w) => w.id);
}

/** Roll a deep-run signal drop for a phase. Returns the exotic weapon id or null. */
export function rollSignalDrop(data: GameData, state: SaveState, phase: number, rng: Rng, chance?: number): string | null {
  const p = chance ?? data.balance.signals.dropChanceByPhase[phase - 1] ?? 0;
  if (p <= 0 || !rng.chance(p)) return null;
  const pool = signalCandidates(data, state);
  return pool.length ? rng.pick(pool) : null;
}

/** A signal arrives home. A duplicate (already owned or tracked) is salvaged. */
export function acquireSignal(data: GameData, state: SaveState, weaponDefId: string, now: number): 'new' | 'duplicate' {
  const dup = state.weapons.some((w) => w.defId === weaponDefId) || state.signals.some((s) => s.weaponDefId === weaponDefId);
  if (dup) {
    for (const [id, n] of Object.entries(data.balance.signals.duplicateSalvage)) state.materials[id] = (state.materials[id] ?? 0) + n;
    return 'duplicate';
  }
  state.signals.push({ uid: newId('sig'), weaponDefId, obtainedAt: now, status: 'encrypted', step: 0 });
  return 'new';
}

export interface SignalProgress {
  signalUid: string;
  weaponDefId: string;
  fragment: string;
  unlocked: boolean;
}

/** Advance every active signal whose current step this run satisfied. Called when the squad gets home. */
export function advanceSignals(data: GameData, state: SaveState, exp: Expedition): SignalProgress[] {
  const out: SignalProgress[] = [];
  for (const sig of [...state.signals]) {
    const st = currentStep(data, sig);
    if (!st || !stepMet(data, state, st, exp)) continue;
    sig.step++;
    const chain = chainFor(data, sig.weaponDefId);
    const unlocked = sig.step >= chain.steps.length;
    if (unlocked) unlockSignal(data, state, sig.uid);
    out.push({ signalUid: sig.uid, weaponDefId: sig.weaponDefId, fragment: st.fragment, unlocked });
  }
  return out;
}
