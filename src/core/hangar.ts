// Blueprints (drops, decoding) and hangar construction (partial deposits, one build per docking bay).
import type { GameData } from '../data';
import type { SaveState, BlueprintEntry, Construction } from '../state/types';
import type { Rng } from './rng';
import { newId } from './rng';
import { HOUR } from './clock';
import { mergeHold } from './loot';
import { shipEffects } from './ship';
import { pay } from './maintenance';

export function starterBlueprints(data: GameData, now: number): BlueprintEntry[] {
  return data.starter.blueprints.map((id) => ({ uid: newId('bp'), blueprintId: id, status: 'known' as const, obtainedAt: now }));
}

/** Chance that a phase drops a blueprint. */
export function blueprintChance(data: GameData, phase: number, threat: number): number {
  const l = data.balance.loot;
  return (l.blueprintChanceByPhase[Math.min(phase, l.blueprintChanceByPhase.length) - 1] ?? 0) + Math.max(0, threat - 50) * l.blueprintBonusPerThreatAbove50;
}

/** Rolls a blueprint drop for a phase. Returns the blueprint id or null. */
export function rollBlueprint(data: GameData, phase: number, threat: number, rng: Rng, force = false): string | null {
  if (!force && !rng.chance(blueprintChance(data, phase, threat))) return null;
  const pool = [...data.blueprints.values()].filter((b) => b.dropWeight > 0 && (force || b.minPhase <= phase));
  return rng.weighted(pool, (b) => b.dropWeight)?.id ?? null;
}

/** Picks which blueprint drops at a phase (only ones allowed at that depth). */
export function pickBlueprint(data: GameData, phase: number, rng: Rng): string | null {
  const pool = [...data.blueprints.values()].filter((b) => b.dropWeight > 0 && b.minPhase <= phase);
  return rng.weighted(pool, (b) => b.dropWeight)?.id ?? null;
}

/** A blueprint arrives home. Already owned = salvage. Exotic = encrypted until decoded. */
export function acquireBlueprint(data: GameData, state: SaveState, blueprintId: string, now: number): 'new' | 'encrypted' | 'duplicate' {
  const def = data.blueprints.get(blueprintId);
  if (!def) return 'duplicate';
  if (state.blueprints.some((b) => b.blueprintId === blueprintId)) {
    mergeHold(state.materials, data.balance.blueprints.duplicateSalvage);
    return 'duplicate';
  }
  state.blueprints.push({ uid: newId('bp'), blueprintId, status: def.requiresDecode ? 'encrypted' : 'known', obtainedAt: now });
  return def.requiresDecode ? 'encrypted' : 'new';
}

export function decodeHours(data: GameData, state: SaveState): number | null {
  return shipEffects(data, state).decodeHours;
}

export function startDecode(data: GameData, state: SaveState, uid: string, now: number) {
  const hours = decodeHours(data, state);
  if (hours === null) throw new Error('Build a Signal Decoder to decode exotic blueprints.');
  if (decoderBusy(state)) throw new Error('The Signal Decoder is already busy.');
  const bp = state.blueprints.find((b) => b.uid === uid);
  if (!bp || bp.status !== 'encrypted') throw new Error('Nothing to decode.');
  bp.status = 'decoding';
  bp.decodeEndsAt = now + hours * HOUR;
}

/** One decode at a time, shared by exotic blueprints and Exotic Signals. */
export function decoderBusy(state: SaveState): boolean {
  return state.blueprints.some((b) => b.status === 'decoding') || state.signals.some((s) => s.status === 'decoding');
}

export function finishDecode(bp: BlueprintEntry) {
  bp.status = 'known';
  bp.decodeEndsAt = undefined;
}

export function knownBlueprints(state: SaveState) {
  return state.blueprints.filter((b) => b.status === 'known');
}

export function constructionSlots(data: GameData, state: SaveState) {
  return shipEffects(data, state).dockingBays;
}

export function startConstruction(data: GameData, state: SaveState, blueprintId: string, now: number): Construction {
  const fx = shipEffects(data, state);
  if (!fx.has('hangar')) throw new Error('Build a Hangar to construct jumpships.');
  if (!knownBlueprints(state).some((b) => b.blueprintId === blueprintId)) throw new Error("You don't have that blueprint decoded.");
  if (state.constructions.length >= fx.dockingBays) throw new Error(`All ${fx.dockingBays} hangar bay(s) are busy. Upgrade the Hangar for more.`);
  const c: Construction = { uid: newId('build'), blueprintId, deposited: {}, startedAt: now };
  state.constructions.push(c);
  return c;
}

export function remaining(data: GameData, c: Construction): Record<string, number> {
  const cost = data.blueprints.get(c.blueprintId)!.cost;
  return Object.fromEntries(Object.entries(cost).map(([id, n]) => [id, Math.max(0, n - (c.deposited[id] ?? 0))]).filter(([, n]) => (n as number) > 0));
}

export function progress(data: GameData, c: Construction): number {
  const cost = data.blueprints.get(c.blueprintId)!.cost;
  const total = Object.values(cost).reduce((a, b) => a + b, 0);
  const done = Object.entries(cost).reduce((a, [id, n]) => a + Math.min(n, c.deposited[id] ?? 0), 0);
  return total ? done / total : 1;
}

/** Deposit as much as you have of the given material (or of everything when materialId is omitted). */
export function deposit(data: GameData, state: SaveState, uid: string, materialId?: string) {
  const c = state.constructions.find((x) => x.uid === uid);
  if (!c) throw new Error('Unknown construction.');
  const need = remaining(data, c);
  let any = false;
  for (const [id, n] of Object.entries(need)) {
    if (materialId && id !== materialId) continue;
    const give = Math.min(n, state.materials[id] ?? 0);
    if (give > 0) {
      pay(state, { [id]: give });
      c.deposited[id] = (c.deposited[id] ?? 0) + give;
      any = true;
    }
  }
  if (!any) throw new Error('You have none of the materials still needed.');
}

export function commission(data: GameData, state: SaveState, uid: string) {
  const c = state.constructions.find((x) => x.uid === uid);
  if (!c) throw new Error('Unknown construction.');
  if (Object.keys(remaining(data, c)).length) throw new Error('Not finished yet.');
  const def = data.jumpships.get(data.blueprints.get(c.blueprintId)!.jumpship)!;
  const sameClass = state.jumpships.filter((j) => j.defId === def.id).length;
  state.jumpships.push({ uid: newId('ship'), defId: def.id, name: sameClass ? `${def.name} ${sameClass + 1}` : def.name, durability: def.maxDurability });
  state.constructions = state.constructions.filter((x) => x.uid !== uid);
}

/** Cancel a construction; all deposited materials come back. */
export function cancelConstruction(state: SaveState, uid: string) {
  const c = state.constructions.find((x) => x.uid === uid);
  if (!c) return;
  mergeHold(state.materials, c.deposited);
  state.constructions = state.constructions.filter((x) => x.uid !== uid);
}
