// Loot rolls and the cargo hold.
import type { GameData } from '../data';
import type { Hold } from '../state/types';
import type { Rng } from './rng';

export function emptyHold(): Hold {
  return { items: {}, weapons: [], blueprints: [], signals: [] };
}

/** Units that count against cargo. Currency (Credits) is weightless. */
export function holdLoad(data: GameData, hold: Hold): number {
  let n = hold.weapons.length;
  for (const [id, qty] of Object.entries(hold.items)) {
    if (data.materials.get(id)?.kind !== 'currency') n += qty;
  }
  return n;
}

/** Adds as much as fits. Returns what was actually added. */
export function addToHold(data: GameData, hold: Hold, add: Hold, cargo: number): Hold {
  const added = emptyHold();
  for (const [id, qty] of Object.entries(add.items)) {
    const weightless = data.materials.get(id)?.kind === 'currency';
    const room = weightless ? qty : Math.max(0, cargo - holdLoad(data, hold));
    const n = Math.min(qty, room);
    if (n > 0) {
      hold.items[id] = (hold.items[id] ?? 0) + n;
      added.items[id] = n;
    }
  }
  for (const b of add.blueprints) {
    hold.blueprints.push(b); // blueprints are data, not cargo
    added.blueprints.push(b);
  }
  for (const sig of add.signals ?? []) {
    hold.signals.push(sig); // signals are data, not cargo
    added.signals.push(sig);
  }
  for (const w of add.weapons) {
    if (holdLoad(data, hold) < cargo) {
      hold.weapons.push(w);
      added.weapons.push(w);
    }
  }
  return added;
}

export function rollTable(data: GameData, tableId: string, phase: number, rolls: number, rng: Rng): Hold {
  const table = data.lootTables.get(tableId)!;
  const out = emptyHold();
  const pi = Math.min(phase, table.entries[0].phaseWeights.length) - 1;
  for (let i = 0; i < rolls; i++) {
    const entry = rng.weighted(table.entries, (e) => e.phaseWeights[pi] ?? 0);
    if (!entry) continue;
    const qty = rng.int(entry.qty[0], entry.qty[1]);
    if (entry.drop.kind === 'material') out.items[entry.drop.id] = (out.items[entry.drop.id] ?? 0) + qty;
    else for (let k = 0; k < qty; k++) out.weapons.push(entry.drop.id);
  }
  return out;
}

export function mergeHold(into: Record<string, number>, items: Record<string, number>) {
  for (const [id, qty] of Object.entries(items)) into[id] = (into[id] ?? 0) + qty;
}

export function describeHold(data: GameData, hold: Hold): string {
  const parts = Object.entries(hold.items)
    .filter(([, q]) => q > 0)
    .map(([id, q]) => `${q} ${data.materials.get(id)?.name ?? id}`);
  for (const w of hold.weapons) parts.push(data.weapons.get(w)?.name ?? w);
  for (const b of hold.blueprints ?? []) parts.push(`${data.jumpships.get(data.blueprints.get(b)?.jumpship ?? '')?.name ?? b} blueprint`);
  if (hold.signals?.length) parts.push(hold.signals.length === 1 ? 'an Exotic Signal' : `${hold.signals.length} Exotic Signals`);
  return parts.join(', ') || 'nothing';
}
