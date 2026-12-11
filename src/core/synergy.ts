// Synergy pips for the launch screen: the four build layers from the spec.
import type { GameData } from '../data';
import type { SaveState } from '../state/types';
import { matches } from './modifiers';
import { robotWeapon } from './squad';
import type { Modifier } from '../data/schemas';
import { droidOf, fitFor } from './droids';

/** Does this modifier help the squad? Used to light the Traits pip only for traits that pay off here. */
export function helps(m: Modifier): boolean {
  const bad = m.stat === 'threatGain' || m.stat === 'damageTaken' || m.stat === 'squadDamageTaken' || m.stat === 'phaseTime' || m.stat === 'ammoUse';
  const up = m.op === 'mult' ? m.value > 1 : m.value > 0;
  return bad ? !up : up;
}

export interface Pip {
  id: 'element' | 'perks' | 'jumpship' | 'traits' | 'fit';
  label: string;
  lit: boolean;
  detail: string;
}

export function synergyPips(data: GameData, state: SaveState, jumpshipUid: string, robotUids: string[], factionId: string, locationId?: string): Pip[] {
  const faction = data.factions.get(factionId)!;
  const ship = state.jumpships.find((j) => j.uid === jumpshipUid);
  const shipDef = ship ? data.jumpships.get(ship.defId) : undefined;
  const robots = robotUids.map((u) => state.robots.find((r) => r.uid === u)!).filter(Boolean);
  const squadSize = robots.length;
  const typeId = locationId ? data.locations.get(locationId)?.type : undefined;
  const type = typeId ? data.expeditionTypes.get(typeId) : undefined;
  const ctxs = robots.map((r) => {
    const w = robotWeapon(state, data, r);
    const element = w?.def.element;
    return { robot: r, weapon: w, ctx: { element, faction: factionId, factionTags: faction.tags, squadSize, weakness: element ? (faction.elementMultipliers[element] ?? 1) > 1 : false, family: w?.def.family, expeditionType: typeId } };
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

  const activeTraits = ctxs.flatMap((c) =>
    c.robot.traits
      .map((id) => data.traits.get(id)!)
      .filter((t) => t && t.modifiers.some((m) => m.when && matches(m, c.ctx) && helps(m)))
      .map((t) => `${c.robot.name}: ${t.name}`),
  );
  const anyTraits = robots.some((r) => r.traits.length > 0);

  const fits = ctxs.map((c) => ({ name: c.robot.name, fit: fitFor(data, droidOf(data, c.robot), c.weapon?.def.family, typeId) }));
  const perfect = fits.filter((f) => f.fit.perfect).map((f) => f.name);

  const weakTo = Object.entries(faction.elementMultipliers).filter(([, m]) => m > 1).map(([e]) => data.elements.get(e)?.name ?? e);
  return [
    {
      id: 'fit',
      label: 'Fit',
      lit: perfect.length > 0,
      detail: perfect.length
        ? `Perfect Fit: ${perfect.join(', ')}.`
        : type
          ? `${type.name} favours ${type.favoredFamilies.join(', ')}. Match a droid built for it with a weapon it trusts.`
          : 'No expedition type.',
    },
    { id: 'element', label: 'Weakness', lit: elementLit, detail: elementLit ? `Every weapon hits ${faction.name}' weakness.` : `${faction.name} are weak to ${weakTo.join(', ') || 'nothing'}. Arm every robot with it.` },
    { id: 'perks', label: 'Perks', lit: activeConditional.length > 0, detail: activeConditional.length ? `Active: ${[...new Set(activeConditional)].join(', ')}.` : 'No conditional weapon perk applies to this target.' },
    { id: 'jumpship', label: 'Jumpship', lit: affinityLit, detail: affinityLit ? `${shipDef!.name} affinity applies.` : affinity.length ? `${shipDef!.name}'s affinity doesn't match this squad.` : `${shipDef?.name ?? 'This ship'} has no affinity.` },
    {
      id: 'traits',
      label: 'Traits',
      lit: activeTraits.length > 0,
      detail: activeTraits.length ? `Active: ${activeTraits.join(', ')}.` : anyTraits ? "No robot's traits are tuned for this target or squad size." : 'No traits yet. Robots earn them from what happens on runs.',
    },
  ];
}
