// Squad power and stats, plus the projection shown on the launch screen.
import type { GameData } from '../data';
import type { Modifier } from '../data/schemas';
import type { SaveState, Robot } from '../state/types';
import { applyMods, matches, type ModContext } from './modifiers';
import { weaponPowerMult } from './weapons';
import { rankPowerMult } from './engineering';
import { droidMods, droidOf, fitFor, hpNow, hpPowerMult, robotMaxHp, type Fit } from './droids';
import { contestedMods, staticRewardMods } from './starMap';
import { trophyMods } from './trophies';

export interface RobotPower {
  uid: string;
  name: string;
  element: string | null;
  elementMult: number;
  power: number;
  family?: string;
  fit: Fit;
  hp: number;
  maxHp: number;
  downed: boolean;
  /** Out of ammo on this run. */
  dry: boolean;
  /** Ammo this droid starts a run with. */
  ammoCap: number;
  ammoUseMult: number;
  /** Multiplier on damage this droid takes (its own and squad-wide sources). */
  damageTakenMult: number;
  /** Share of incoming fire it draws. */
  aggro: number;
}

export interface SquadStats {
  robots: RobotPower[];
  power: number;
  threatGainMult: number;
  lootMult: number;
  cargo: number;
  phaseTimeMult: number;
  threatTolerance: number;
  /** Added to the per-encounter success chance. */
  successAdd: number;
  frameOddsMult: number;
  /** Extra diverts per comms window. */
  commsWindows: number;
  loadoutKey: string;
  expeditionType?: string;
}

const UNARMED_DAMAGE = 3;

export function robotWeapon(state: SaveState, data: GameData, robot: Robot) {
  if (!robot.weaponUid) return null;
  const inst = state.weapons.find((w) => w.uid === robot.weaponUid);
  return inst ? { inst, def: data.weapons.get(inst.defId)! } : null;
}

/** Where and how the squad is fighting. `run` carries live health/ammo state during an expedition. */
export interface SquadOpts {
  incursion?: boolean;
  contested?: boolean;
  /** The location, for its expedition type. */
  locationId?: string;
  run?: { ammo: Record<string, number>; downed: readonly string[] };
  /** Game time, for health regenerated while docked (launch screen). */
  now?: number;
}

const ROBOT_ONLY = new Set(['power', 'damageTaken', 'maxHp', 'ammoUse', 'ammoCapacity']);

export function squadStats(
  data: GameData,
  state: SaveState,
  jumpshipUid: string,
  robotUids: string[],
  factionId: string,
  opts: SquadOpts = {},
): SquadStats {
  const ship = state.jumpships.find((j) => j.uid === jumpshipUid);
  if (!ship) throw new Error(`Unknown jumpship ${jumpshipUid}`);
  const shipDef = data.jumpships.get(ship.defId)!;
  const cls = data.jumpshipClasses.get(shipDef.class)!;
  const faction = data.factions.get(factionId)!;
  const robots = robotUids.map((uid) => state.robots.find((r) => r.uid === uid)!).filter(Boolean);
  const downedSet = new Set(opts.run?.downed ?? []);
  const squadSize = robots.filter((r) => !downedSet.has(r.uid)).length;
  const { balance } = data;
  const typeId = opts.locationId ? data.locations.get(opts.locationId)?.type : undefined;
  const type = typeId ? data.expeditionTypes.get(typeId) : undefined;

  // Fleet-wide: Trophy Deck bonuses and Static-clearing upgrades. Per run: expedition type, Incursion and contested-node modifiers.
  const shipMods: Modifier[] = [
    ...cls.modifiers,
    ...shipDef.affinity,
    ...trophyMods(data, state),
    ...staticRewardMods(data, state),
    ...(type?.modifiers ?? []),
    ...(opts.incursion ? data.balance.incursion.modifiers : []),
    ...(opts.contested ? contestedMods(data, state) : []),
  ];
  // Squad-wide (non-power) modifiers. Robot-sourced ones are resolved against that robot's context first.
  const allMods: Modifier[] = [...shipMods];
  let cargoBase = shipDef.cargo;

  const partial = robots.map((r) => {
    const chassis = data.chassis.get(r.chassisId)!;
    const droid = droidOf(data, r);
    cargoBase += chassis.cargo;
    const weapon = robotWeapon(state, data, r);
    const element = weapon?.def.element ?? null;
    const family = weapon?.def.family;
    const elementMult = element ? (faction.elementMultipliers[element] ?? 1) : 1;
    const maxHp = robotMaxHp(data, r);
    const hp = opts.now !== undefined ? hpNow(data, r, opts.now) : Math.min(r.hp, maxHp);
    const downed = downedSet.has(r.uid) || hp <= 0;
    const perkMods = (weapon?.inst.perks ?? []).flatMap((id) => data.perks.get(id)?.modifiers ?? []);
    const ctx: ModContext = { element: element ?? undefined, faction: factionId, factionTags: faction.tags, squadSize, weakness: elementMult > 1, family, expeditionType: typeId, hpFrac: hp / maxHp };
    const robotMods = [...droidMods(data, r), ...perkMods];
    for (const m of robotMods) {
      if (!ROBOT_ONLY.has(m.stat) && matches(m, ctx)) allMods.push({ ...m, when: undefined });
    }
    const fit = fitFor(data, droid, family, typeId);
    const ammoCap = family ? applyMods(balance.ammo.capacity, robotMods, 'ammoCapacity', ctx) : 0;
    const ammoLeft = opts.run ? (opts.run.ammo[r.uid] ?? ammoCap) : ammoCap;
    const dry = !!family && ammoLeft <= 0;
    const levelMult = (1 + balance.robots.powerPerLevel * (r.level - 1)) * rankPowerMult(data, r);
    const masterworkMult = weapon ? weaponPowerMult(data, weapon.inst) : 1;
    const raw = chassis.basePower * levelMult * (weapon?.def.baseDamage ?? UNARMED_DAMAGE) * masterworkMult * elementMult * fit.mult * hpPowerMult(data, hp / maxHp) * (dry ? balance.expedition.dryPowerMult : 1);
    const power = downed ? 0 : applyMods(raw, [...robotMods, ...shipMods], 'power', ctx);
    return {
      robot: { uid: r.uid, name: r.name, element, elementMult, power, family, fit, hp, maxHp, downed, dry, ammoCap, aggro: chassis.aggro, ammoUseMult: applyMods(1, robotMods, 'ammoUse', ctx), damageTakenMult: applyMods(1, [...robotMods, ...shipMods], 'damageTaken', ctx) },
    };
  });

  const ctx: ModContext = { faction: factionId, factionTags: faction.tags, squadSize, expeditionType: typeId };
  const squadDamage = applyMods(1, allMods.filter((m) => m.stat === 'squadDamageTaken'), 'squadDamageTaken', ctx);
  const powers: RobotPower[] = partial.map((p) => ({ ...p.robot, damageTakenMult: p.robot.damageTakenMult * squadDamage }));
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
    successAdd: applyMods(0, allMods, 'successChance', ctx),
    frameOddsMult: applyMods(1, allMods, 'frameOdds', ctx),
    commsWindows: applyMods(0, allMods, 'commsWindows', ctx),
    loadoutKey,
    expeditionType: typeId,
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

/** A location's difficulty at a phase; phases past its list grow by deepDifficultyGrowth each. */
export function phaseDifficulty(data: GameData, locationId: string, phase: number): number {
  const list = data.locations.get(locationId)!.phaseDifficulty;
  if (phase <= list.length) return list[phase - 1];
  return list[list.length - 1] * Math.pow(data.balance.expedition.deepDifficultyGrowth, phase - list.length);
}

/** Loot multiplier for depth: growth^(phase - 1). */
export function depthLootMult(data: GameData, phase: number): number {
  return Math.pow(data.balance.expedition.depthLootGrowth, phase - 1);
}

/** Per-encounter success chance from the power ratio, minus a penalty as Threat climbs. */
export function successChanceFor(data: GameData, ratio: number, threat: number, stats: Pick<SquadStats, 'successAdd'>): number {
  const sc = data.balance.expedition.success;
  const pts = sc.curve;
  let base: number;
  if (ratio <= pts[0][0]) base = pts[0][1];
  else if (ratio >= pts[pts.length - 1][0]) base = pts[pts.length - 1][1];
  else {
    let i = 0;
    while (ratio > pts[i + 1][0]) i++;
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    base = y0 + ((y1 - y0) * (ratio - x0)) / (x1 - x0);
  }
  const penalty = sc.threatPenaltyAtMax * Math.min(1.5, Math.max(0, threat) / data.balance.expedition.threatMax);
  return clamp(base - penalty + stats.successAdd, sc.min, sc.max);
}

export function isAdapted(data: GameData, state: SaveState, factionId: string, loadoutKey: string) {
  const tb = data.factions.get(factionId)!.threatBehaviour;
  if (tb.type !== 'adaptive') return false;
  return (state.recentLoadouts[factionId] ?? []).slice(-tb.lookbackRuns).includes(loadoutKey);
}
