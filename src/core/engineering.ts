// Milestone 5: robots with memories. Earned traits, timed repairs and builds in the Engineering Bay,
// the 24-hour critical-damage countdown, and Memory Cores.
import type { GameData } from '../data';
import type { Modifier, TraitEarn } from '../data/schemas';
import type { MemoryCore, Robot, SaveState, WorkshopJob } from '../state/types';
import { HOUR, MINUTE } from './clock';
import { newId, Rng } from './rng';
import { canAfford, pay, robotRepairCost } from './maintenance';
import { shipEffects } from './ship';
import { assemblable, droidOf, hpNow, newDroidRobot, rarityCfg, robotMaxHp, rollBonusPerks, setHp, settleHp } from './droids';

// ---------- Traits ----------

export function traitMods(data: GameData, robot: Robot): Modifier[] {
  return robot.traits.flatMap((id) => data.traits.get(id)?.modifiers ?? []);
}

/** What happened to one robot on the run that just ended. */
export interface RunFacts {
  factionId: string;
  threat: number;
  fullHold: boolean;
  /** Only robot in a squad of 2+ that did not come home critical. */
  lastStanding: boolean;
  element: string | null;
}

const progressKey = (traitId: string) => `trait_${traitId}`;

/** Progress toward a trait, as [current, needed]. Reads the counters completeReturn keeps. */
export function traitProgress(robot: Robot, traitId: string, earn: TraitEarn): [number, number] {
  const c = robot.counters;
  switch (earn.type) {
    case 'fullHoldExtracts':
      return [c.fullHolds ?? 0, earn.count];
    case 'runsWithElement':
      return [c[`runs_${earn.element}`] ?? 0, earn.count];
    case 'totalRuns':
      return [c.runs ?? 0, earn.count];
    case 'forcedExtractions':
      return [c.forcedExtractions ?? 0, earn.count];
    case 'runsVsFaction':
      return [c[`vs_${earn.faction}`] ?? 0, earn.count];
    case 'levelReached':
      return [robot.level, earn.level];
    default:
      return [c[progressKey(traitId)] ?? 0, earn.count];
  }
}

/** Update trait counters for a finished run, then return the traits this robot just qualified for. */
export function checkTraits(data: GameData, robot: Robot, run: RunFacts): string[] {
  const earned: string[] = [];
  const vs = `vs_${run.factionId}`;
  robot.counters[vs] = (robot.counters[vs] ?? 0) + 1;
  for (const t of data.traits.values()) {
    if (!t.enabled) continue;
    const e = t.earn;
    const k = progressKey(t.id);
    if (e.type === 'survivedThreat' && run.factionId === e.faction && run.threat >= e.threatMin && robot.condition !== 'critical') {
      robot.counters[k] = (robot.counters[k] ?? 0) + 1;
    }
    if (e.type === 'lastStanding' && run.lastStanding) robot.counters[k] = (robot.counters[k] ?? 0) + 1;
    if (robot.traits.includes(t.id) || robot.pendingTraits.includes(t.id)) continue;
    const [have, need] = traitProgress(robot, t.id, e);
    if (have >= need) earned.push(t.id);
  }
  return earned;
}

/** Add a trait, or park it as pending when every slot is taken. Returns where it went. */
export function grantTrait(data: GameData, robot: Robot, traitId: string): 'added' | 'pending' | 'owned' {
  if (robot.traits.includes(traitId) || robot.pendingTraits.includes(traitId)) return 'owned';
  if (robot.traits.length < data.balance.robots.maxTraits) {
    robot.traits.push(traitId);
    return 'added';
  }
  robot.pendingTraits.push(traitId);
  return 'pending';
}

const findRobot = (state: SaveState, uid: string) => {
  const r = state.robots.find((x) => x.uid === uid);
  if (!r) throw new Error('Unknown robot.');
  return r;
};

/** Swap a pending trait in. `replace` names the trait it overwrites when slots are full. */
export function acceptPendingTrait(data: GameData, state: SaveState, robotUid: string, traitId: string, replace?: string) {
  const r = findRobot(state, robotUid);
  if (!r.pendingTraits.includes(traitId)) throw new Error('That trait is not on offer.');
  if (r.traits.length >= data.balance.robots.maxTraits) {
    if (!replace || !r.traits.includes(replace)) throw new Error('Pick a trait to replace.');
    r.traits = r.traits.filter((t) => t !== replace);
  }
  r.traits.push(traitId);
  r.pendingTraits = r.pendingTraits.filter((t) => t !== traitId);
}

export function dismissPendingTrait(state: SaveState, robotUid: string, traitId: string) {
  const r = findRobot(state, robotUid);
  r.pendingTraits = r.pendingTraits.filter((t) => t !== traitId);
}

/** Permanently remove a trait to free a slot. */
export function forgetTrait(state: SaveState, robotUid: string, traitId: string) {
  const r = findRobot(state, robotUid);
  r.traits = r.traits.filter((t) => t !== traitId);
}

// ---------- Critical damage ----------

/** Start the countdown for a critical robot that just got home. */
export function startCriticalTimer(data: GameData, robot: Robot, at: number) {
  if (robot.condition === 'critical' && robot.destroyAt === undefined) robot.destroyAt = at + data.balance.robots.criticalDestroyHours * HOUR;
}

/** The robot is lost. Its weapon goes back to the armoury and a Memory Core is left behind. */
export function destroyRobot(state: SaveState, robotUid: string, at: number): MemoryCore {
  const r = findRobot(state, robotUid);
  const core: MemoryCore = {
    uid: newId('core'),
    robotName: r.name,
    droidId: r.droidId,
    chassisId: r.chassisId,
    level: r.level,
    traits: [...r.traits],
    history: r.history,
    lineage: r.lineage,
    destroyedAt: at,
  };
  state.robots = state.robots.filter((x) => x.uid !== robotUid);
  state.memoryCores.push(core);
  return core;
}

// ---------- Engineering Bay jobs ----------

function deployedUids(state: SaveState): Set<string> {
  return new Set(state.expeditions.filter((e) => e.status !== 'complete').flatMap((e) => e.robotUids));
}

export function repairingUids(state: SaveState): Set<string> {
  return new Set(state.workshop.flatMap((j) => (j.kind === 'repair' ? [j.robotUid] : [])));
}

function needsBay(data: GameData, state: SaveState) {
  const fx = shipEffects(data, state);
  if (!fx.has('engineering_bay') || fx.workshopTimeMult === null) throw new Error('Build an Engineering Bay first.');
  if (state.workshop.length >= fx.workshopSlots) throw new Error(`Every workshop slot is busy (${fx.workshopSlots}). Upgrade the Engineering Bay for more.`);
  return fx;
}

/** Share of max health missing at `now` (1 = downed). */
export function missingHp(data: GameData, robot: Robot, now: number): number {
  const max = robotMaxHp(data, robot);
  return Math.max(0, (max - hpNow(data, robot, now)) / max);
}

/** Workshop minutes to restore a droid to full: critical takes the full critical time, otherwise scaled by health missing. */
export function repairMinutes(data: GameData, state: SaveState, robot: Robot, now: number): number | null {
  const missing = missingHp(data, robot, now);
  if (missing <= 0.001) return null;
  const mult = shipEffects(data, state).workshopTimeMult ?? 1;
  const m = data.balance.robots.repairMinutes;
  return (robot.hp <= 0 ? m.critical : Math.max(1, m.damaged * missing * 2)) * mult;
}

export function buildMinutes(data: GameData, state: SaveState): number {
  return data.balance.robots.buildMinutes * (shipEffects(data, state).workshopTimeMult ?? 1);
}

export function reactivateMinutes(data: GameData, state: SaveState, droidId: string): number {
  const d = data.droids.get(droidId)!;
  return rarityCfg(data, d.rarity).reactivateMinutes * (shipEffects(data, state).workshopTimeMult ?? 1);
}

/** Pay for a repair and start its timer. Starting a repair stops the destruction countdown. */
export function startRepair(data: GameData, state: SaveState, robotUid: string, now: number) {
  const r = findRobot(state, robotUid);
  const cost = robotRepairCost(data, state, robotUid, now);
  if (!cost) throw new Error('Nothing to repair.');
  if (deployedUids(state).has(robotUid)) throw new Error(`${r.name} is deployed.`);
  if (repairingUids(state).has(robotUid)) throw new Error(`${r.name} is already in the workshop.`);
  needsBay(data, state);
  pay(state, cost);
  const minutes = repairMinutes(data, state, r, now)!;
  settleHp(data, r, now);
  state.workshop.push({ uid: newId('job'), kind: 'repair', robotUid, startedAt: now, endsAt: now + minutes * MINUTE });
  r.destroyAt = undefined;
}

export function withCoreCost(data: GameData, cost: Record<string, number>, withCore: boolean): Record<string, number> {
  const base = { ...cost };
  if (withCore) for (const [id, n] of Object.entries(data.balance.robots.memoryCoreInstallCost)) base[id] = (base[id] ?? 0) + n;
  return base;
}

function takeCore(state: SaveState, coreUid?: string, coreTrait?: string) {
  const core = coreUid ? state.memoryCores.find((c) => c.uid === coreUid) : undefined;
  if (coreUid && !core) throw new Error('Unknown Memory Core.');
  if (coreTrait && !core?.traits.includes(coreTrait)) throw new Error('That trait is not on this core.');
  return core;
}

function queueBuild(state: SaveState, job: WorkshopJob & { kind: 'build' }, cost: Record<string, number>, core?: MemoryCore, coreTrait?: string) {
  if (!canAfford(state, cost)) throw new Error('Not enough materials.');
  pay(state, cost);
  if (core) {
    state.memoryCores = state.memoryCores.filter((c) => c.uid !== core.uid);
    job.core = core;
    if (coreTrait) job.coreTrait = coreTrait;
  }
  state.workshop.push(job);
}

/** Build a random Common droid you don't own yet from scrap. Optionally install a Memory Core. */
export function startAssemble(data: GameData, state: SaveState, now: number, coreUid?: string, coreTrait?: string, seed = newId('asm')) {
  needsBay(data, state);
  const pool = assemblable(data, state);
  if (!pool.length) throw new Error('Every Common droid is already on your roster. Find frames on deep runs.');
  const core = takeCore(state, coreUid, coreTrait);
  const droidId = new Rng(seed).pick(pool).id;
  const job: WorkshopJob & { kind: 'build' } = { uid: newId('job'), kind: 'build', droidId, startedAt: now, endsAt: now + buildMinutes(data, state) * MINUTE };
  queueBuild(state, job, withCoreCost(data, data.balance.droids.assembleCost, !!core), core, coreTrait);
  return droidId;
}

export function reactivateCost(data: GameData, droidId: string, withCore: boolean) {
  return withCoreCost(data, rarityCfg(data, data.droids.get(droidId)!.rarity).reactivateCost, withCore);
}

/** Bring a dormant frame online. A droid you already own rolls a second set of perks to compare. */
export function startReactivate(data: GameData, state: SaveState, frameUid: string, now: number, coreUid?: string, coreTrait?: string) {
  needsBay(data, state);
  const frame = state.frames.find((f) => f.uid === frameUid);
  if (!frame) throw new Error('Unknown frame.');
  const owned = state.robots.some((r) => r.droidId === frame.droidId);
  const core = owned ? undefined : takeCore(state, coreUid, coreTrait);
  const job: WorkshopJob & { kind: 'build' } = { uid: newId('job'), kind: 'build', droidId: frame.droidId, frame: true, startedAt: now, endsAt: now + reactivateMinutes(data, state, frame.droidId) * MINUTE };
  queueBuild(state, job, reactivateCost(data, frame.droidId, !!core), core, core ? coreTrait : undefined);
  state.frames = state.frames.filter((f) => f.uid !== frameUid);
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

/** "Rook-12" -> "Rook-12 II" -> "Rook-12 III". */
export function successorName(name: string): string {
  const m = name.match(/^(.*) (II|III|IV|V|VI|VII|VIII|IX|X)$/);
  if (!m) return `${name} II`;
  const n = ROMAN.indexOf(m[2]);
  return n > 0 && n < 10 ? `${m[1]} ${ROMAN[n + 1]}` : `${name} II`;
}

export function finishJob(data: GameData, state: SaveState, job: WorkshopJob): Robot | null {
  state.workshop = state.workshop.filter((j) => j.uid !== job.uid);
  if (job.kind === 'repair') {
    const r = state.robots.find((x) => x.uid === job.robotUid);
    if (r) {
      setHp(data, r, robotMaxHp(data, r));
      r.hpAt = job.endsAt;
      r.destroyAt = undefined;
    }
    return null;
  }
  const rng = new Rng(job.uid);
  // A frame for a droid already on the roster: offer its new roll next to the current one.
  const existing = state.robots.find((r) => r.droidId === job.droidId);
  if (existing && job.frame) {
    existing.pendingRoll = rollBonusPerks(data, droidOf(data, existing), rng);
    return null;
  }
  const core = job.core;
  const robot = newDroidRobot(data, job.droidId, rng, job.endsAt);
  if (core) {
    robot.history = core.history.slice(0, data.balance.robots.maxHistory);
    robot.lineage = [...core.lineage, core.robotName];
    if (job.coreTrait) robot.traits = [job.coreTrait];
    setHp(data, robot, robotMaxHp(data, robot));
  }
  state.robots.push(robot);
  return robot;
}

/** The earliest Engineering timer: a job finishing or a critical robot running out of time. */
export function nextEngineeringEvent(state: SaveState, deployed: Set<string>): { at: number; kind: 'job' | 'destroy'; id: string } | undefined {
  let next: { at: number; kind: 'job' | 'destroy'; id: string } | undefined;
  for (const j of state.workshop) if (!next || j.endsAt < next.at) next = { at: j.endsAt, kind: 'job', id: j.uid };
  const repairing = repairingUids(state);
  for (const r of state.robots) {
    if (r.destroyAt === undefined || repairing.has(r.uid) || deployed.has(r.uid)) continue;
    if (!next || r.destroyAt < next.at) next = { at: r.destroyAt, kind: 'destroy', id: r.uid };
  }
  return next;
}

export function processEngineeringEvent(data: GameData, state: SaveState, ev: { at: number; kind: 'job' | 'destroy'; id: string }) {
  if (ev.kind === 'job') {
    const job = state.workshop.find((j) => j.uid === ev.id);
    if (job) finishJob(data, state, job);
  } else {
    destroyRobot(state, ev.id, ev.at);
  }
}

// ---------- Ascension ----------

/** Cost to ascend this robot, or null when it can't (not max level, or max rank). */
export function ascendCost(data: GameData, robot: Robot): Record<string, number> | null {
  const a = data.balance.robots.ascension;
  if (robot.level < data.balance.robots.maxLevel || robot.rank >= a.maxRank) return null;
  return a.cost[Math.min(robot.rank, a.cost.length - 1)];
}

/** Power multiplier from rank. */
export function rankPowerMult(data: GameData, robot: Robot): number {
  return 1 + data.balance.robots.ascension.powerPerRank * robot.rank;
}

/** Reset a max-level robot to level 1 for a permanent rank. Traits, history and weapon stay. */
export function ascendRobot(data: GameData, state: SaveState, robotUid: string, deployed: Set<string>) {
  const r = state.robots.find((x) => x.uid === robotUid);
  if (!r) throw new Error('Unknown robot.');
  if (deployed.has(r.uid)) throw new Error(`${r.name} is out on a run.`);
  const cost = ascendCost(data, r);
  if (!cost) throw new Error(r.rank >= data.balance.robots.ascension.maxRank ? `${r.name} is already at max rank.` : `${r.name} must reach level ${data.balance.robots.maxLevel} first.`);
  if (!canAfford(state, cost)) throw new Error('Not enough materials.');
  pay(state, cost);
  r.rank++;
  r.level = 1;
  r.xp = 0;
}
