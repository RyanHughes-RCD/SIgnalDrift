// One effect system for every bonus in the game: chassis, jumpship class, jumpship affinity,
// and later perks and traits. Adds are summed first, then multipliers are applied.
import type { Modifier, ModifierStat } from '../data/schemas';

export interface ModContext {
  element?: string;
  faction?: string;
  squadSize?: number;
  /** The target faction is weak to this robot's weapon element. */
  weakness?: boolean;
  /** Tags of the target faction. */
  factionTags?: readonly string[];
  /** This droid's weapon family. */
  family?: string;
  /** The run's expedition type. */
  expeditionType?: string;
  /** This droid's health as a share of max (undefined = treat as healthy). */
  hpFrac?: number;
}

export function matches(m: Modifier, ctx: ModContext): boolean {
  const w = m.when;
  if (!w) return true;
  if (w.element !== undefined && w.element !== ctx.element) return false;
  if (w.faction !== undefined && w.faction !== ctx.faction) return false;
  if (w.solo !== undefined && w.solo !== (ctx.squadSize === 1)) return false;
  if (w.squadSizeMin !== undefined && (ctx.squadSize ?? 0) < w.squadSizeMin) return false;
  if (w.weakness !== undefined && w.weakness !== !!ctx.weakness) return false;
  if (w.factionTag !== undefined && !(ctx.factionTags ?? []).includes(w.factionTag)) return false;
  if (w.family !== undefined && w.family !== ctx.family) return false;
  if (w.expeditionType !== undefined && w.expeditionType !== ctx.expeditionType) return false;
  if (w.hpBelow !== undefined && !((ctx.hpFrac ?? 1) < w.hpBelow)) return false;
  if (w.hpAbove !== undefined && !((ctx.hpFrac ?? 1) >= w.hpAbove)) return false;
  return true;
}

export function applyMods(base: number, mods: readonly Modifier[], stat: ModifierStat, ctx: ModContext = {}): number {
  let add = 0;
  let mult = 1;
  for (const m of mods) {
    if (m.stat !== stat || !matches(m, ctx)) continue;
    if (m.op === 'add') add += m.value;
    else mult *= m.value;
  }
  return (base + add) * mult;
}
