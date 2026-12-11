// Loot rolls and the cargo hold.
import type { GameData } from '../data';
import type { Hold } from '../state/types';
import type { Rng } from './rng';

export function emptyHold(): Hold {
  return { items: {}, weapons: [], blueprints: [], signals: [], frames: [] };
}

/** A hold or a log line's finds (older finds have no frames). */
export type HoldLike = Omit<Hold, 'frames'> & { frames?: string[] };

/** Units that count against cargo. Currency (Credits) is weightless. */
export function holdLoad(data: GameData, hold: Hold): number {
  let n = hold.weapons.length;
  for (const [id, qty] of Object.entries(hold.items)) {
    if (data.materials.get(id)?.kind !== 'currency') n += qty;
  }
  return n;
}

/** Adds as much as fits. Returns what was actually added. */
export function addToHold(data: GameData, hold: Hold, add: HoldLike, cargo: number): Hold {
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
  for (const f of add.frames ?? []) {
    hold.frames.push(f); // frames ride in the jumpship's rack, not the hold
    added.frames.push(f);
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

export function isEmptyHold(h: HoldLike): boolean {
  return Object.values(h.items).every((q) => q <= 0) && h.weapons.length === 0 && h.blueprints.length === 0 && (h.signals?.length ?? 0) === 0 && (h.frames?.length ?? 0) === 0;
}

const RANK = { common: 0, rare: 1, legendary: 2, exotic: 3 } as const;

/** One line of a find for display. `hidden` finds show as "?" until the squad is home. */
export interface FindChip {
  label: string;
  hidden: boolean;
  color?: string;
}

/** Splits a find into display chips; rarer finds (balance.expedition.revealOnReturnFrom) are hidden while `revealed` is false. */
export function findChips(data: GameData, h: HoldLike, revealed: boolean): FindChip[] {
  const from = RANK[data.balance.expedition.revealOnReturnFrom];
  const hide = (rarity: keyof typeof RANK) => !revealed && RANK[rarity] >= from;
  const out: FindChip[] = [];
  for (const [id, q] of Object.entries(h.items)) {
    if (q <= 0) continue;
    const m = data.materials.get(id);
    out.push({ label: `${q} ${m?.name ?? id}`, hidden: hide(m?.rarity ?? 'common'), color: m?.color });
  }
  for (const w of h.weapons) {
    const d = data.weapons.get(w);
    out.push({ label: d?.name ?? w, hidden: hide(d?.rarity ?? 'common') });
  }
  for (const b of h.blueprints) out.push({ label: `${data.jumpships.get(data.blueprints.get(b)?.jumpship ?? '')?.name ?? b} blueprint`, hidden: !revealed, color: 'var(--exotic)' });
  for (const _ of h.signals ?? []) out.push({ label: 'Exotic Signal', hidden: !revealed, color: 'var(--exotic)' });
  for (const f of h.frames ?? []) {
    const d = data.droids.get(f);
    out.push({ label: `${d?.name ?? f} frame`, hidden: hide(d?.rarity ?? 'common'), color: `var(--${d?.rarity ?? 'common'})` });
  }
  return out;
}

/** describeHold, but with rarer finds as "?" until the squad is home. */
export function describeHoldMasked(data: GameData, h: HoldLike, revealed: boolean): string {
  const chips = findChips(data, h, revealed);
  const shown = chips.filter((c) => !c.hidden).map((c) => c.label);
  const hidden = chips.length - shown.length;
  if (hidden) shown.push(hidden === 1 ? '1 unknown find (?)' : `${hidden} unknown finds (?)`);
  return shown.join(', ') || 'nothing';
}

export function mergeHold(into: Record<string, number>, items: Record<string, number>) {
  for (const [id, qty] of Object.entries(items)) into[id] = (into[id] ?? 0) + qty;
}

export function describeHold(data: GameData, hold: HoldLike): string {
  const parts = Object.entries(hold.items)
    .filter(([, q]) => q > 0)
    .map(([id, q]) => `${q} ${data.materials.get(id)?.name ?? id}`);
  for (const w of hold.weapons) parts.push(data.weapons.get(w)?.name ?? w);
  for (const b of hold.blueprints ?? []) parts.push(`${data.jumpships.get(data.blueprints.get(b)?.jumpship ?? '')?.name ?? b} blueprint`);
  if (hold.signals?.length) parts.push(hold.signals.length === 1 ? 'an Exotic Signal' : `${hold.signals.length} Exotic Signals`);
  for (const f of hold.frames ?? []) parts.push(`${data.droids.get(f)?.name ?? f} frame`);
  return parts.join(', ') || 'nothing';
}
