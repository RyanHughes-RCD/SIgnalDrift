// Squad power and stats, plus the projection shown on the launch screen.
import type { GameData } from '../data';
import type { Modifier } from '../data/schemas';
import type { SaveState, Robot } from '../state/types';
import { applyMods, matches, type ModContext } from './modifiers';
import { weaponPowerMult } from './weapons';
import { rankPowerMult, traitMods } from './engineering';
import { contestedMods, staticRewardMods } from './starMap';
import { trophyMods } from './trophies';

export interface RobotPower {
  uid: string;
  name: string;
  element: string | null;
  elementMult: number;
  power: number;
}

export interface SquadStats {
  robots: RobotPower[];
  power: number;
  threatGainMult: number;
  lootMult: number;
  cargo: number;
  phaseTimeMult: number;
  threatTolerance: number;
  damageChanceMult: number;
  /** Extra diverts per comms window. */
  commsWindows: number;
  loadoutKey: string;
}

const UNARMED_DAMAGE = 3;

export function robotWeapon(state: SaveState, data: GameData, robot: Robot) {
  if (!robot.weaponUid) return null;
  const inst = state.weapons.find((w) => w.uid === robot.weaponUid);
  return inst ? { inst, def: data.weapons.get(inst.defId)! } : null;
}

export function squadStats(
  data: GameData,
  state: SaveState,
  jumpshipUid: string,
  robotUids: string[],
  factionId: string,
  /** The squad is fighting this week's Incursion faction: apply balance.incursion.modifiers. */
  opts: { incursion?: boolean; contested?: boolean } = {},
): SquadStats {
  const ship = state.jumpships.find((j) => j.uid === jumpshipUid);
  if (!ship) throw new Error(`Unknown jumpship ${jumpshipUid}`);
  const shipDef = data.jumpships.get(ship.defId)!;
  const cls = data.jumpshipClasses.get(shipDef.class)!;
  const faction = data.factions.get(factionId)!;
  const robots = robotUids.map((uid) => state.robots.find((r) => r.uid === uid)!).filter(Boolean);
  const squadSize = robots.length;
  const { balance } = data;

  // Fleet-wide: Trophy Deck bonuses and Static-clearing upgrades. Per run: Incursion and contested-node modifiers.
  const shipMods: Modifier[] = [
    ...cls.modifiers,
    ...shipDef.affinity,
    ...trophyMods(data, state),
    ...staticRewardMods(data, state),
    ...(opts.incursion ? data.balance.incursion.modifiers : []),
    ...(opts.contested ? contestedMods(data, state) : []),
  ];
  // Squad-wide (non-power) modifiers. Robot-sourced ones are resolved against that robot's context first.
  const allMods: Modifier[] = [...shipMods];
  let cargoBase = shipDef.cargo;

  const powers: RobotPower[] = robots.map((r) => {
    const chassis = data.chassis.get(r.chassisId)!;
    cargoBase += chassis.cargo;
    const weapon = robotWeapon(state, data, r);
    const element = weapon?.def.element ?? null;
    const elementMult = element ? (faction.elementMultipliers[element] ?? 1) : 1;
    const perkMods = (weapon?.inst.perks ?? []).flatMap((id) => data.perks.get(id)?.modifiers ?? []);
    const ctx: ModContext = { element: element ?? undefined, faction: factionId, factionTags: faction.tags, squadSize, weakness: elementMult > 1 };
    const robotMods = [...chassis.modifiers, ...perkMods, ...traitMods(data, r)];
    for (const m of robotMods) {
      if (m.stat !== 'power' && matches(m, ctx)) allMods.push({ ...m, when: undefined });
    }
    const levelMult = (1 + balance.robots.powerPerLevel * (r.level - 1)) * rankPowerMult(data, r);
    const conditionMult = r.condition === 'ok' ? 1 : balance.robots.damagedPowerMult;
    const masterworkMult = weapon ? weaponPowerMult(data, weapon.inst) : 1;
    const raw = chassis.basePower * levelMult * (weapon?.def.baseDamage ?? UNARMED_DAMAGE) * masterworkMult * elementMult * conditionMult;
    const power = applyMods(raw, [...robotMods, ...shipMods], 'power', ctx);
    return { uid: r.uid, name: r.name, element, elementMult, power };
  });

  const ctx: ModContext = { faction: factionId, factionTags: faction.tags, squadSize };
  const loadoutKey = [
    ship.defId,
    ...robots.map((r) => `${r.chassisId}:${robotWeapon(state, data, r)?.def.id ?? 'none'}`).sort(),
  ].join('|');

  return {
    robots: powers,
    power: powers.reduce((s, p) => s + p.power, 0),
    threatGainMult: applyMods(1, allMods, 'threatGain', ctx),
    lootMult: applyMods(1, allMods, 'loot', ctx),
    cargo: Math.floor(applyMods(cargoBase, allMods, 'cargo', ctx)),
    phaseTimeMult: applyMods(1, allMods, 'phaseTime', ctx),
    threatTolerance: applyMods(0, allMods, 'threatTolerance', ctx),
    damageChanceMult: applyMods(1, allMods, 'damageChance', ctx),
    commsWindows: applyMods(0, allMods, 'commsWindows', ctx),
    loadoutKey,
  };
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export function lootMultFor(data: GameData, ratio: number, stats: SquadStats) {
  const r = data.balance.expedition.ratio;
  return clamp(ratio, r.lootMultMin, r.lootMultMax) * stats.lootMult;
}

/** Threat gained in a phase before random noise. */
export function threatGainFor(
  data: GameData,
  locationId: string,
  factionId: string,
  phase: number,
  ratio: number,
  stats: SquadStats,
  adapted: boolean,
): number {
  const r = data.balance.expedition.ratio;
  const loc = data.locations.get(locationId)!;
  const tb = data.factions.get(factionId)!.threatBehaviour;
  let behaviour = 1;
  if (tb.type === 'escalating') behaviour = 1 + tb.perPhaseIncrease * (phase - 1);
  if (tb.type === 'adaptive' && adapted) behaviour = tb.sameLoadoutMult;
  const ratioMult = clamp(1 / Math.max(ratio, 0.01), r.threatMultMin, r.threatMultMax);
  return loc.baseThreatPerPhase * ratioMult * behaviour * stats.threatGainMult;
}

export function damageChanceFor(data: GameData, ratio: number, stats: SquadStats) {
  const r = data.balance.expedition.ratio;
  if (ratio >= 1) return 0;
  return Math.min(r.damageChanceCap, r.damageChanceBelowRatio1 * 2 * (1 - ratio)) * stats.damageChanceMult;
}

export function isAdapted(data: GameData, state: SaveState, factionId: string, loadoutKey: string) {
  const tb = data.factions.get(factionId)!.threatBehaviour;
  if (tb.type !== 'adaptive') return false;
  return (state.recentLoadouts[factionId] ?? []).slice(-tb.lookbackRuns).includes(loadoutKey);
}

export interface PhaseProjection {
  phase: number;
  ratio: number;
  lootMult: number;
  threatGain: number;
  threatTotal: number;
  damageChance: number;
}

export interface Projection {
  phases: PhaseProjection[];
  forcedAt: number;
  phaseMinutes: number;
  adapted: boolean;
}

/** Expected values (no randomness) for pushing all the way. */
export function projectRun(
  data: GameData,
  state: SaveState,
  locationId: string,
  factionId: string,
  stats: SquadStats,
): Projection {
  const loc = data.locations.get(locationId)!;
  const adapted = isAdapted(data, state, factionId, stats.loadoutKey);
  const [nLo, nHi] = data.balance.expedition.threatNoise;
  const noiseMean = (nLo + nHi) / 2;
  let total = 0;
  const phases: PhaseProjection[] = [];
  for (let p = 1; p <= data.balance.expedition.maxPhases; p++) {
    const ratio = stats.power / loc.phaseDifficulty[p - 1];
    const threatGain = threatGainFor(data, locationId, factionId, p, ratio, stats, adapted) * noiseMean;
    total += threatGain;
    phases.push({ phase: p, ratio, lootMult: lootMultFor(data, ratio, stats), threatGain, threatTotal: total, damageChance: damageChanceFor(data, ratio, stats) });
  }
  return {
    phases,
    forcedAt: data.balance.expedition.threatMax + stats.threatTolerance,
    phaseMinutes: loc.phaseMinutes * stats.phaseTimeMult,
    adapted,
  };
}
