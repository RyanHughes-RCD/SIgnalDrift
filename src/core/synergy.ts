// Synergy pips for the launch screen: the four build layers from the spec.
import type { GameData } from '../data';
import type { SaveState } from '../state/types';
import { matches } from './modifiers';
import { robotWeapon } from './squad';

export interface Pip {
  id: 'element' | 'perks' | 'jumpship' | 'traits';
  label: string;
  lit: boolean;
  detail: string;
}

export function synergyPips(data: GameData, state: SaveState, jumpshipUid: string, robotUids: string[], factionId: string): Pip[] {
  const faction = data.factions.get(factionId)!;
  const ship = state.jumpships.find((j) => j.uid === jumpshipUid);
  const shipDef = ship ? data.jumpships.get(ship.defId) : undefined;
  const robots = robotUids.map((u) => state.robots.find((r) => r.uid === u)!).filter(Boolean);
  const squadSize = robots.length;
  const ctxs = robots.map((r) => {
    const w = robotWeapon(state, data, r);
    const element = w?.def.element;
    return { robot: r, weapon: w, ctx: { element, faction: factionId, squadSize, weakness: element ? (faction.elementMultipliers[element] ?? 1) > 1 : false } };
  });
  const armed = ctxs.filter((c) => c.weapon);

  const elementLit = armed.length > 0 && armed.every((c) => c.ctx.weakness);
  const activeConditional = ctxs.flatMap((c) =>
    (c.weapon?.inst.perks ?? [])
      .map((id) => data.perks.get(id)!)
      .filter((p) => p && p.modifiers.some((m) => m.when && matches(m, c.ctx)))
      .map((p) => p.name),
  );
  const affinity = shipDef?.affinity ?? [];
  const affinityLit = affinity.length > 0 && affinity.some((m) => ctxs.some((c) => matches(m, c.ctx)));

  const weakTo = Object.entries(faction.elementMultipliers).filter(([, m]) => m > 1).map(([e]) => data.elements.get(e)?.name ?? e);
  return [
    { id: 'element', label: 'Weakness', lit: elementLit, detail: elementLit ? `Every weapon hits ${faction.name}' weakness.` : `${faction.name} are weak to ${weakTo.join(', ') || 'nothing'}. Arm every robot with it.` },
    { id: 'perks', label: 'Perks', lit: activeConditional.length > 0, detail: activeConditional.length ? `Active: ${[...new Set(activeConditional)].join(', ')}.` : 'No conditional weapon perk applies to this target.' },
    { id: 'jumpship', label: 'Jumpship', lit: affinityLit, detail: affinityLit ? `${shipDef!.name} affinity applies.` : affinity.length ? `${shipDef!.name}'s affinity doesn't match this squad.` : `${shipDef?.name ?? 'This ship'} has no affinity.` },
    { id: 'traits', label: 'Traits', lit: false, detail: 'Robot traits arrive in Milestone 5.' },
  ];
}
