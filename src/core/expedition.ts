// Expedition lifecycle: launch, phase resolution, comms choices, extraction, return.
// Every function here mutates the state it is given; callers pass a draft copy.
import type { GameData } from '../data';
import type { SaveState, Expedition, Robot, Hold, LogEntry } from '../state/types';
import { Rng, newId } from './rng';
import { MINUTE } from './clock';
import { newWeapon } from './weapons';
import { blueprintChance, pickBlueprint, acquireBlueprint } from './hangar';
import { addToHold, emptyHold, isEmptyHold, rollTable, mergeHold, describeHold, holdLoad, type HoldLike } from './loot';
import { logLine } from './log';
import { squadStats, lootMultFor, threatGainFor, isAdapted, phaseDifficulty, successChanceFor, depthLootMult, type SquadStats } from './squad';
import { dayKeyFor, incursionFor, rotationForState } from './rotation';
import { checkTraits, grantTrait, startCriticalTimer } from './engineering';
import { shipEffects } from './ship';
import { acquireSignal, advanceSignals, rollSignalDrop } from './signals';
import { robotWeapon } from './squad';
import { recordRunStats } from './stats';
import { checkContracts } from './contracts';
import { inRange, isContested, tryClearNode } from './starMap';
import { encounterSpecials, extractionSpecials } from './factionSpecials';
import { ammoUseFor, byPhase, frameChance, robotMaxHp, rollFrame, setHp, settleHp } from './droids';

/** Did the run end badly (Threat maxed out or the whole squad went down)? */
export function isRough(exp: Pick<Expedition, 'extractReason'>) {
  return exp.extractReason === 'forced' || exp.extractReason === 'wiped';
}

export type CommsChoice = 'push' | 'divert' | 'extract';

export function activeExpeditions(state: SaveState) {
  return state.expeditions.filter((e) => e.status !== 'complete');
}

export function busyUids(state: SaveState): Set<string> {
  const s = new Set<string>();
  for (const e of activeExpeditions(state)) {
    s.add(e.jumpshipUid);
    e.robotUids.forEach((u) => s.add(u));
  }
  // Robots in the Engineering Bay can't fly either.
  for (const j of state.workshop) if (j.kind === 'repair') s.add(j.robotUid);
  return s;
}

export function todaysRotation(data: GameData, state: SaveState, now: number) {
  const dayKey = dayKeyFor(now, data.balance.rotation.resetHourLocal);
  return { dayKey, rotation: rotationForState(data, state, dayKey) };
}

export interface LaunchRequest {
  locationId: string;
  jumpshipUid: string;
  robotUids: string[];
  /** Extra ammo crates (balance.ammo.crate). Each takes cargo space until it's used. */
  crates?: number;
  /** Flight plan: phases to push through on autopilot before the first comms window (default 1). */
  phases?: number;
}

/** Returns a list of reasons the launch is not allowed (empty = OK). */
export function launchProblems(data: GameData, state: SaveState, req: LaunchRequest): string[] {
  const problems: string[] = [];
  const busy = busyUids(state);
  const fx = shipEffects(data, state);
  if (!fx.has('bridge')) problems.push('Build a Bridge to launch expeditions.');
  if (activeExpeditions(state).length >= fx.dockingBays)
    problems.push(fx.dockingBays === 0 ? 'Build a Hangar to dock jumpships.' : `All ${fx.dockingBays} docking bay${fx.dockingBays > 1 ? 's are' : ' is'} in use. Upgrade the Hangar for more.`);
  const ship = state.jumpships.find((j) => j.uid === req.jumpshipUid);
  if (!data.locations.has(req.locationId)) problems.push('Unknown location.');
  else if (!inRange(data, state, req.locationId)) problems.push(`${data.locations.get(req.locationId)!.system} is out of jump range. Jump the mothership there or upgrade the Bridge.`);
  if (!ship) return [...problems, 'Pick a jumpship.'];
  const def = data.jumpships.get(ship.defId)!;
  if (busy.has(ship.uid)) problems.push(`${ship.name} is already on an expedition.`);
  if (ship.durability <= 0) problems.push(`${ship.name} needs repairs (0 durability).`);
  if (req.robotUids.length < 1) problems.push('Assign at least one robot.');
  if (req.robotUids.length > def.seats) problems.push(`${ship.name} only has ${def.seats} seats.`);
  if (new Set(req.robotUids).size !== req.robotUids.length) problems.push('A robot is assigned twice.');
  for (const uid of req.robotUids) {
    const r = state.robots.find((x) => x.uid === uid);
    if (!r) problems.push('Unknown robot.');
    else if (state.workshop.some((j) => j.kind === 'repair' && j.robotUid === uid)) problems.push(`${r.name} is in the Engineering Bay.`);
    else if (busy.has(uid)) problems.push(`${r.name} is already deployed.`);
    else if (r.condition === 'critical' || r.hp <= 0) problems.push(`${r.name} is critically damaged. Repair first.`);
  }
  const crate = data.balance.ammo.crate;
  const crates = req.crates ?? 0;
  if (crates < 0 || crates > crate.max || !Number.isInteger(crates)) problems.push(`Pack 0 to ${crate.max} ammo crates.`);
  const phases = req.phases ?? 1;
  const maxPhases = data.balance.expedition.maxPhases;
  if (phases < 1 || phases > maxPhases || !Number.isInteger(phases)) problems.push(`Plan 1 to ${maxPhases} phases.`);
  return problems;
}

function phaseDuration(data: GameData, locationId: string, phaseTimeMult: number) {
  return data.locations.get(locationId)!.phaseMinutes * MINUTE * phaseTimeMult;
}

function log(exp: Expedition, at: number, text: string, tone?: 'info' | 'good' | 'bad' | 'event', art?: string, finds?: HoldLike) {
  if (!text) return;
  const e: LogEntry = { at, text, tone };
  if (art) e.art = art;
  if (finds && !isEmptyHold(finds)) e.finds = finds;
  exp.log.push(e);
}

/** Starts a phase at `at`: sets its end time and splits it into encounters. */
export function startPhase(data: GameData, exp: Expedition, at: number, phaseTimeMult: number) {
  const dur = phaseDuration(data, exp.locationId, phaseTimeMult);
  exp.phaseStartedAt = at;
  exp.phaseEndsAt = at + dur;
  exp.encountersInPhase = Math.max(1, Math.round(dur / (data.balance.expedition.encounterMinutes * MINUTE)));
  exp.encounter = 0;
}

/** When the next encounter of the current phase happens (the last one lands on the phase end). */
export function nextEncounterAt(exp: Expedition): number | undefined {
  if (exp.status !== 'inPhase' || exp.phaseStartedAt === undefined || exp.phaseEndsAt === undefined || exp.encountersInPhase === undefined) return undefined;
  const done = exp.encounter ?? 0;
  if (done >= exp.encountersInPhase) return undefined;
  return exp.phaseStartedAt + ((exp.phaseEndsAt - exp.phaseStartedAt) * (done + 1)) / exp.encountersInPhase;
}

/** Per-encounter chance that gives the same chance over a whole phase of n encounters. */
function perEncounter(p: number, n: number) {
  return p <= 0 ? 0 : p >= 1 ? 1 : 1 - Math.pow(1 - p, 1 / n);
}

export function launch(data: GameData, state: SaveState, req: LaunchRequest, now: number, id = newId('exp')): Expedition {
  const problems = launchProblems(data, state, req);
  if (problems.length) throw new Error(problems.join(' '));
  const { rotation } = todaysRotation(data, state, now);
  const factionId = rotation[req.locationId];
  const incursion = isIncursion(data, state, factionId, now);
  const contested = isContested(data, state, req.locationId, now);
  for (const uid of req.robotUids) {
    const r = state.robots.find((x) => x.uid === uid)!;
    settleHp(data, r, now);
    r.hpAt = undefined;
  }
  const stats = squadStats(data, state, req.jumpshipUid, req.robotUids, factionId, { incursion, contested, locationId: req.locationId });
  const adapted = isAdapted(data, state, factionId, stats.loadoutKey);

  // Remember this loadout for factions that adapt.
  const tb = data.factions.get(factionId)!.threatBehaviour;
  if (tb.type === 'adaptive') {
    const list = [...(state.recentLoadouts[factionId] ?? []), stats.loadoutKey];
    state.recentLoadouts[factionId] = list.slice(-tb.lookbackRuns);
  }

  const exp: Expedition = {
    id,
    locationId: req.locationId,
    factionId,
    jumpshipUid: req.jumpshipUid,
    robotUids: [...req.robotUids],
    loadoutKey: stats.loadoutKey,
    launchedAt: now,
    phase: 1,
    status: 'inPhase',
    threat: 0,
    hold: emptyHold(),
    log: [],
    divertsThisWindow: 0,
    adapted,
    ammo: Object.fromEntries(stats.robots.map((p) => [p.uid, Math.round(p.ammoCap)])),
    crates: req.crates ?? 0,
    downed: [],
    wins: 0,
    fails: 0,
  };
  if ((req.phases ?? 1) > 1) exp.plannedPhases = req.phases;
  if (incursion) exp.incursion = true;
  if (contested) exp.contested = true;
  startPhase(data, exp, now, stats.phaseTimeMult);
  const ship = state.jumpships.find((j) => j.uid === req.jumpshipUid)!;
  const loc = data.locations.get(req.locationId)!;
  const faction = data.factions.get(factionId)!;
  const type = data.expeditionTypes.get(loc.type);
  log(exp, now, `${ship.name} launched for ${loc.name}${type ? ` (${type.name})` : ''}. ${faction.name} hold the sector.`, 'info');
  if (exp.plannedPhases) log(exp, now, `Flight plan: ${exp.plannedPhases} phases before the first comms window.`, 'info');
  if (exp.crates) log(exp, now, `${exp.crates} spare ammo crate${exp.crates > 1 ? 's' : ''} packed.`, 'info');
  if (adapted) log(exp, now, `${faction.name} recognise this loadout. Expect faster Threat.`, 'bad');
  if (contested) log(exp, now, `The Static has swallowed ${loc.name}. Reach phase ${data.balance.static.clearMinPhase} and extract cleanly to push it back.`, 'event');
  if (incursion) log(exp, now, `Incursion: ${faction.name} are out in force this week. Tougher fights, richer holds.`, 'event');
  state.expeditions.push(exp);
  return exp;
}

/** Squad stats for a run, with the Incursion modifiers if it launched against the Incursion faction. */
export function expStats(data: GameData, state: SaveState, exp: Expedition) {
  return squadStats(data, state, exp.jumpshipUid, exp.robotUids, exp.factionId, { incursion: !!exp.incursion, contested: !!exp.contested, locationId: exp.locationId, run: { ammo: exp.ammo, downed: exp.downed } });
}

/** Cargo space left for loot: packed ammo crates take room until they're used. */
export function cargoFor(data: GameData, exp: Expedition, stats: SquadStats) {
  return Math.max(0, stats.cargo - exp.crates * data.balance.ammo.crate.cargo);
}

/** Is this faction this week's Incursion faction (at game time now)? */
export function isIncursion(data: GameData, state: SaveState, factionId: string, now: number) {
  const { dayKey } = todaysRotation(data, state, now);
  return incursionFor(data, state.rotation.seedSalt, dayKey)?.factionId === factionId;
}

function robotsOf(state: SaveState, exp: Expedition): Robot[] {
  return exp.robotUids.map((u) => state.robots.find((r) => r.uid === u)).filter((r): r is Robot => !!r);
}

/** Take `amount` health off a deployed droid. Returns true if this knocked it down. */
function hurt(data: GameData, exp: Expedition, r: Robot, amount: number, at: number): boolean {
  if (exp.downed.includes(r.uid) || amount <= 0) return false;
  setHp(data, r, r.hp - amount);
  if (r.hp > 0) return false;
  exp.downed.push(r.uid);
  log(exp, at, `${r.name} is down! It stops fighting and rides home in the hold.`, 'bad');
  return true;
}

/** Everyone down? Pull out with what's left. */
function checkWipe(data: GameData, state: SaveState, exp: Expedition, at: number): boolean {
  if (exp.robotUids.length === 0 || !exp.robotUids.every((u) => exp.downed.includes(u))) return false;
  wipe(data, state, exp, at);
  return true;
}

/** Lose a share of every stack, weapon and frame in the hold. */
function loseHold(exp: Expedition, pct: number, rng: Rng): Hold {
  const lost = emptyHold();
  for (const [id, qty] of Object.entries(exp.hold.items)) {
    const l = Math.round(qty * pct);
    if (l > 0) {
      lost.items[id] = l;
      exp.hold.items[id] = qty - l;
    }
  }
  for (const key of ['weapons', 'frames'] as const) {
    const n = Math.round(exp.hold[key].length * pct);
    for (let i = 0; i < n; i++) lost[key].push(...exp.hold[key].splice(rng.int(0, exp.hold[key].length - 1), 1));
  }
  return lost;
}

function mergeLost(exp: Expedition, lost: Hold) {
  if (!exp.lostOnForced) { exp.lostOnForced = lost; return; }
  mergeHold(exp.lostOnForced.items, lost.items);
  exp.lostOnForced.weapons.push(...lost.weapons);
  exp.lostOnForced.frames.push(...lost.frames);
}

/** The whole squad is down: the jumpship pulls them out and part of the hold is lost. */
export function wipe(data: GameData, state: SaveState, exp: Expedition, at: number, onTheWayHome = false) {
  const w = data.balance.expedition.wipe;
  const rng = new Rng(`${exp.id}:wipe:${exp.phase}`);
  const ship = state.jumpships.find((j) => j.uid === exp.jumpshipUid)!;
  const lost = loseHold(exp, w.holdLossPct, rng);
  mergeLost(exp, lost);
  ship.durability = Math.max(0, ship.durability - w.durabilityLoss);
  log(exp, at, `SQUAD DOWN. ${ship.name} drags every droid aboard and burns for home.`, 'bad');
  log(exp, at, `Lost from the hold in the scramble: ${describeHold(data, lost)}.`, 'bad');
  if (onTheWayHome) exp.extractReason = 'wiped';
  else beginReturn(data, state, exp, at, 'wiped');
}

function forcedThreshold(data: GameData, state: SaveState, exp: Expedition) {
  const stats = expStats(data, state, exp);
  return data.balance.expedition.threatMax + stats.threatTolerance;
}

/** Damage a failed (or, as a graze, a won) encounter deals, split across standing droids by how much fire each draws. */
function encounterDamage(data: GameData, state: SaveState, exp: Expedition, stats: SquadStats, won: boolean, rng: Rng, at: number) {
  const dmg = data.balance.expedition.damage;
  const type = data.expeditionTypes.get(data.locations.get(exp.locationId)!.type);
  const standing = stats.robots.filter((p) => !p.downed);
  if (!standing.length) return;
  const base = byPhase(dmg.failByPhase, exp.phase) * (type?.damageMult ?? 1) * rng.range(dmg.noise[0], dmg.noise[1]) * (won ? rng.range(0, dmg.grazePct) : 1);
  const total = base * standing.length;
  const aggro = standing.reduce((s, p) => s + p.aggro, 0);
  for (const p of standing) {
    const r = state.robots.find((x) => x.uid === p.uid);
    if (r) hurt(data, exp, r, (total * p.aggro / aggro) * p.damageTakenMult, at);
  }
}

/** Every standing, armed droid uses ammo; a dry one cracks a spare crate if there is one. */
function useAmmo(data: GameData, state: SaveState, exp: Expedition, stats: SquadStats, won: boolean, at: number) {
  const a = data.balance.ammo;
  const type = data.expeditionTypes.get(data.locations.get(exp.locationId)!.type);
  for (const p of stats.robots) {
    if (p.downed || !p.family) continue;
    const before = exp.ammo[p.uid] ?? p.ammoCap;
    let left = before - ammoUseFor(data, p.family) * (type?.ammoMult ?? 1) * p.ammoUseMult * (won ? 1 : a.failUseMult);
    if (left <= 0 && exp.crates > 0) {
      exp.crates--;
      left += a.crate.units;
      log(exp, at, `${p.name} cracks open a spare ammo crate.`, 'info');
    }
    exp.ammo[p.uid] = Math.max(0, Math.round(left * 10) / 10);
    if (before > 0 && exp.ammo[p.uid] <= 0) {
      const r = state.robots.find((x) => x.uid === p.uid);
      log(exp, at, `${r?.name ?? p.name} is out of ammo and fighting with its manipulators.`, 'bad');
    }
  }
}

function outcomeFor(data: GameData, ratio: number) {
  const r = data.balance.expedition.ratio;
  return ratio >= r.dominantAt ? 'dominant' : ratio < r.strugglingBelow ? 'struggling' : 'even';
}

/**
 * One encounter inside a phase: a log line, a share of the phase's loot and Threat, and a chance at
 * rare finds. Totals over a phase match the old single phase roll on average.
 */
export function resolveEncounter(data: GameData, state: SaveState, exp: Expedition, at: number) {
  const { balance } = data;
  const n = exp.encountersInPhase ?? 1;
  const k = (exp.encounter ?? 0) + 1;
  const rng = new Rng(`${exp.id}:phase${exp.phase}:enc${k}`);
  const loc = data.locations.get(exp.locationId)!;
  const faction = data.factions.get(exp.factionId)!;
  const type = data.expeditionTypes.get(loc.type);
  const ship = state.jumpships.find((j) => j.uid === exp.jumpshipUid)!;
  const robots = robotsOf(state, exp).filter((r) => !exp.downed.includes(r.uid));
  const stats = expStats(data, state, exp);
  const ratio = stats.power / phaseDifficulty(data, exp.locationId, exp.phase);
  exp.encounter = k;

  // Win or lose this encounter.
  const won = rng.chance(successChanceFor(data, ratio, exp.threat, stats));
  if (won) exp.wins++;
  else exp.fails++;
  const fail = balance.expedition.fail;

  // Loot: this encounter's share of the phase's rolls, richer the deeper the squad is.
  const table = data.lootTables.get(faction.lootTable)!;
  const meanRolls = (table.rolls[0] + table.rolls[1]) / 2;
  const rolls = (meanRolls * lootMultFor(data, ratio, stats) * depthLootMult(data, exp.phase) * (won ? 1 : fail.lootMult)) / n;
  const drops = rollTable(data, faction.lootTable, exp.phase, rng.stochasticRound(rolls), rng);

  // Threat: the phase's noise is rolled once per phase (same seed for every encounter); a lost fight draws more.
  const [nLo, nHi] = balance.expedition.threatNoise;
  const noise = new Rng(`${exp.id}:phase${exp.phase}:noise`).range(nLo, nHi);
  const threatMult = won ? fail.successThreatMult : fail.threatMult * (type?.failThreatMult ?? 1);
  exp.threat = Math.min(exp.threat + (threatGainFor(data, exp.locationId, exp.factionId, exp.phase, ratio, stats, exp.adapted) * noise * threatMult) / n, 999);

  // Rare finds, spread over the phase's encounters.
  const rc = balance.loot.rareComponent;
  if (faction.rareComponent && exp.phase >= rc.minPhase && exp.threat >= rc.minThreat && rng.chance(perEncounter(rc.chance, n))) {
    drops.items[faction.rareComponent] = (drops.items[faction.rareComponent] ?? 0) + 1;
  }
  if (rng.chance(perEncounter(blueprintChance(data, exp.phase, exp.threat), n))) {
    const bp = pickBlueprint(data, exp.phase, rng);
    if (bp) drops.blueprints.push(bp);
  }
  const sigDrop = rollSignalDrop(data, state, exp.phase, rng, perEncounter(byPhase(balance.signals.dropChanceByPhase, exp.phase), n));
  if (sigDrop) drops.signals.push(sigDrop);
  if (rng.chance(perEncounter(frameChance(data, exp.phase, exp.threat, stats.frameOddsMult * (type?.frameOddsMult ?? 1)), n))) {
    const fr = rollFrame(data, exp.phase, rng);
    if (fr) drops.frames.push(fr);
  }
  const cargo = cargoFor(data, exp, stats);
  const wasFull = holdLoad(data, exp.hold) >= cargo;
  const added = addToHold(data, exp.hold, drops, cargo);

  const outcome = !won ? 'struggling' : ratio >= balance.expedition.ratio.dominantAt ? 'dominant' : 'even';
  const robot = robots.length ? rng.pick(robots) : undefined;
  const weapon = robot ? robotWeapon(state, data, robot)?.def.name : undefined;
  const text = logLine(data, rng, outcome, exp.factionId, { robot: robot?.name ?? 'The squad', ship: ship.name, location: loc.name, faction: faction.name, weapon: weapon ?? 'bare manipulators', phase: String(exp.phase) }, exp);
  log(exp, at, text, won ? undefined : 'bad', undefined, added);
  if (!wasFull && holdLoad(data, exp.hold) >= cargo) log(exp, at, 'The hold is full.', 'info');
  for (const l of encounterSpecials(data, state, exp, rng, n)) log(exp, at, l.text, l.tone);

  useAmmo(data, state, exp, stats, won, at);
  encounterDamage(data, state, exp, stats, won, rng, at);
  if (checkWipe(data, state, exp, at)) return;
  if (exp.threat >= forcedThreshold(data, state, exp)) forceExtract(data, state, exp, at);
}

/** Resolve the phase that just ended at time `at`: wear and tear, XP, then comms (or the trip home). */
export function resolvePhase(data: GameData, state: SaveState, exp: Expedition, at: number) {
  // A run from before encounters existed: play the whole phase as one encounter.
  if (exp.encountersInPhase === undefined) {
    exp.encountersInPhase = 1;
    exp.encounter = 0;
    resolveEncounter(data, state, exp, at);
    if (exp.status !== 'inPhase') return;
  }
  const { balance } = data;
  const ship = state.jumpships.find((j) => j.uid === exp.jumpshipUid)!;
  const robots = robotsOf(state, exp);
  const stats = expStats(data, state, exp);
  const ratio = stats.power / phaseDifficulty(data, exp.locationId, exp.phase);
  const outcome = outcomeFor(data, ratio);
  ship.durability = Math.max(0, ship.durability - (outcome === 'struggling' ? balance.expedition.durabilityLossStrugglingPhase : balance.expedition.durabilityLossPerPhase));
  const lines: string[] = [];
  for (const robot of robots) {
    robot.xp += balance.robots.xpPerPhase;
    while (robot.xp >= balance.robots.xpPerLevel && robot.level < balance.robots.maxLevel) {
      robot.xp -= balance.robots.xpPerLevel;
      robot.level++;
      lines.push(`${robot.name} reached level ${robot.level}.`);
    }
  }
  log(exp, at, `Phase ${exp.phase} complete. Power ratio ${ratio.toFixed(2)}, Threat ${Math.round(exp.threat)}.`, outcome === 'struggling' ? 'bad' : outcome === 'dominant' ? 'good' : 'info');
  lines.forEach((l) => log(exp, at, l, 'good'));
  exp.phaseStartedAt = undefined;
  exp.encountersInPhase = undefined;
  exp.encounter = undefined;

  if (exp.threat >= forcedThreshold(data, state, exp)) {
    forceExtract(data, state, exp, at);
  } else if (exp.phase >= balance.expedition.maxPhases) {
    beginReturn(data, state, exp, at, 'final');
  } else if (exp.plannedPhases && exp.phase < exp.plannedPhases) {
    // Still inside the flight plan: push on without waiting for orders.
    exp.phase++;
    startPhase(data, exp, at, stats.phaseTimeMult);
    log(exp, at, `Flight plan: pushing on. Phase ${exp.phase} of ${exp.plannedPhases} begins.`, 'event');
  } else {
    openComms(data, exp, at);
  }
}

function openComms(data: GameData, exp: Expedition, at: number) {
  exp.status = 'awaitingComms';
  exp.phaseEndsAt = undefined;
  exp.divertsThisWindow = 0;
  exp.commsDeadline = at + data.balance.expedition.commsTimeoutMinutes * MINUTE;
  log(exp, at, 'Comms window open. Awaiting orders.', 'event');
}

/** Bonus cache for landing after a deep run, growing exponentially with the deepest phase. Nothing after a forced extraction or a wipe. */
export function deepHaulFor(data: GameData, factionId: string, phase: number): { credits: number; caches: number; cacheId?: string; frameChance: number } {
  const dh = data.balance.expedition.deepHaul;
  if (phase < dh.minPhase) return { credits: 0, caches: 0, frameChance: 0 };
  const cacheId = [...data.materials.values()].find((m) => m.kind === 'cache' && m.faction === factionId)?.id;
  return {
    credits: Math.round(dh.credits * Math.pow(dh.creditsGrowth, phase - 1)),
    caches: phase >= dh.cache.fromPhase && cacheId ? Math.round(dh.cache.base * Math.pow(dh.cache.growth, phase - dh.cache.fromPhase)) : 0,
    cacheId,
    frameChance: phase >= dh.frame.fromPhase ? Math.min(1, dh.frame.chance * Math.pow(dh.frame.growth, phase - dh.frame.fromPhase)) : 0,
  };
}

function payDeepHaul(data: GameData, state: SaveState, exp: Expedition, at: number) {
  if (isRough(exp)) return;
  const dh = deepHaulFor(data, exp.factionId, exp.phase);
  if (!dh.credits && !dh.caches && !dh.frameChance) return;
  const paid: Record<string, number> = {};
  if (dh.credits) paid.credits = dh.credits;
  if (dh.caches && dh.cacheId) paid[dh.cacheId] = dh.caches;
  mergeHold(state.materials, paid);
  exp.deepHaul = paid;
  const frames: string[] = [];
  const rng = new Rng(`${exp.id}:deepHaul`);
  if (rng.chance(dh.frameChance)) {
    const f = rollFrame(data, exp.phase, rng);
    if (f) {
      frames.push(f);
      state.frames.push({ uid: newId('frame'), droidId: f, obtainedAt: at });
    }
  }
  log(exp, at, `Deep Haul bonus for reaching phase ${exp.phase}:`, 'good', undefined, { items: paid, weapons: [], blueprints: [], signals: [], frames });
}

export function beginReturn(data: GameData, state: SaveState, exp: Expedition, at: number, reason: 'player' | 'timeout' | 'forced' | 'final' | 'wiped') {
  const rng = new Rng(`${exp.id}:return:${exp.phase}`);
  const ship = state.jumpships.find((j) => j.uid === exp.jumpshipUid);
  const loc = data.locations.get(exp.locationId)!;
  exp.status = 'returning';
  exp.extractReason = reason;
  exp.phaseEndsAt = undefined;
  exp.phaseStartedAt = undefined;
  exp.encountersInPhase = undefined;
  exp.encounter = undefined;
  exp.commsDeadline = undefined;
  exp.returnAt = at + data.balance.expedition.returnMinutes * MINUTE;
  // One last fight on the way out, unless the squad is already being dragged home.
  const ex = data.balance.expedition.exfil;
  if (ex.enabled && reason !== 'forced' && reason !== 'wiped') exp.exfilAt = at + data.balance.expedition.returnMinutes * MINUTE * ex.atFraction;
  for (const l of extractionSpecials(data, exp, rng)) log(exp, at, l.text, l.tone);
  if (reason !== 'forced' && reason !== 'wiped') {
    const outcome = reason === 'timeout' ? 'timeout' : 'extract';
    log(exp, at, logLine(data, rng, outcome, exp.factionId, { ship: ship?.name ?? 'The jumpship', location: loc.name, robot: 'The squad', weapon: 'its weapons', phase: String(exp.phase) }, exp), 'info');
  }
}

export function forceExtract(data: GameData, state: SaveState, exp: Expedition, at: number) {
  const fe = data.balance.expedition.forcedExtraction;
  const rng = new Rng(`${exp.id}:forced`);
  const ship = state.jumpships.find((j) => j.uid === exp.jumpshipUid)!;
  const loc = data.locations.get(exp.locationId)!;
  const lost = loseHold(exp, fe.holdLossPct, rng);
  mergeLost(exp, lost);
  ship.durability = Math.max(0, ship.durability - fe.durabilityLoss);
  log(exp, at, `THREAT CRITICAL. ${logLine(data, rng, 'forced', exp.factionId, { ship: ship.name, location: loc.name, robot: 'The squad', weapon: 'its weapons', phase: String(exp.phase) }, exp)}`, 'bad');
  log(exp, at, `Lost from the hold: ${describeHold(data, lost)}. ${ship.name} took heavy damage.`, 'bad');
  for (const robot of robotsOf(state, exp)) hurt(data, exp, robot, robotMaxHp(data, robot) * fe.robotDamagePct, at);
  beginReturn(data, state, exp, at, 'forced');
}

/** The exfil encounter on the way home: no loot, just a chance to get hurt. */
export function resolveExfil(data: GameData, state: SaveState, exp: Expedition, at: number) {
  exp.exfilAt = undefined;
  const rng = new Rng(`${exp.id}:exfil`);
  const stats = expStats(data, state, exp);
  if (stats.robots.every((p) => p.downed)) return;
  const ratio = stats.power / phaseDifficulty(data, exp.locationId, exp.phase);
  const won = rng.chance(successChanceFor(data, ratio, exp.threat, stats));
  log(exp, at, won ? 'Exfil: a pursuit craft closes in, and the squad drives it off.' : 'Exfil: a pursuit craft catches the jumpship. The squad fights it off, barely.', won ? 'good' : 'bad');
  encounterDamage(data, state, exp, stats, won, rng, at);
  if (exp.robotUids.every((u) => exp.downed.includes(u))) wipe(data, state, exp, at, true);
}

/** Player's comms window choice. */
export function chooseComms(data: GameData, state: SaveState, expId: string, choice: CommsChoice, at: number) {
  const exp = state.expeditions.find((e) => e.id === expId);
  if (!exp || exp.status !== 'awaitingComms') throw new Error('No comms window is open for this expedition.');
  if (choice === 'extract') {
    log(exp, at, 'Orders received: extract.', 'event');
    beginReturn(data, state, exp, at, 'player');
    return;
  }
  if (choice === 'push') {
    if (exp.phase >= data.balance.expedition.maxPhases) throw new Error('Already at the deepest phase.');
    const stats = expStats(data, state, exp);
    exp.phase++;
    exp.status = 'inPhase';
    exp.commsDeadline = undefined;
    startPhase(data, exp, at, stats.phaseTimeMult);
    log(exp, at, `Orders received: push deeper. Phase ${exp.phase} begins.`, 'event');
    return;
  }
  divert(data, state, exp, at);
}

export function canDivert(data: GameData, exp: Expedition, state?: SaveState) {
  // Affinities like "+1 comms window" add extra diverts per window.
  const extra = state ? Math.round(expStats(data, state, exp).commsWindows) : 0;
  return exp.status === 'awaitingComms' && exp.divertsThisWindow < data.balance.expedition.maxDivertsPerWindow + extra;
}

function divert(data: GameData, state: SaveState, exp: Expedition, at: number) {
  if (!canDivert(data, exp, state)) throw new Error('No more diverts available in this comms window.');
  const rng = new Rng(`${exp.id}:divert:${exp.phase}:${exp.divertsThisWindow}`);
  exp.divertsThisWindow++;
  const eligible = data.events.filter((e) => (!e.factions || e.factions.includes(exp.factionId)) && (!e.minPhase || exp.phase >= e.minPhase));
  const event = rng.weighted(eligible, (e) => e.weight);
  if (!event) return;
  const outcome = rng.weighted(event.outcomes, (o) => o.chance)!;
  log(exp, at, `Divert: ${event.name}. ${event.text}`, 'event', event.art);
  log(exp, at, outcome.text, outcome.threat && outcome.threat >= 12 ? 'bad' : 'info');
  if (outcome.loot) {
    const tableId = outcome.loot.table === '@faction' ? data.factions.get(exp.factionId)!.lootTable : outcome.loot.table;
    const stats = expStats(data, state, exp);
    const added = addToHold(data, exp.hold, rollTable(data, tableId, exp.phase, outcome.loot.rolls, rng), cargoFor(data, exp, stats));
    log(exp, at, isEmptyHold(added) ? 'Nothing fit in the hold.' : 'Recovered:', 'good', undefined, added);
  }
  if (outcome.robotDamageChance) {
    for (const robot of robotsOf(state, exp)) {
      if (exp.downed.includes(robot.uid) || !rng.chance(outcome.robotDamageChance)) continue;
      const amount = robotMaxHp(data, robot) * (outcome.robotDamagePct ?? 0.25);
      log(exp, at, `${robot.name} took ${Math.round(amount)} damage.`, 'bad');
      hurt(data, exp, robot, amount, at);
    }
    if (checkWipe(data, state, exp, at)) return;
  }
  if (outcome.ammo) {
    const stats = expStats(data, state, exp);
    for (const p of stats.robots) if (!p.downed && p.family) exp.ammo[p.uid] = Math.min(p.ammoCap, (exp.ammo[p.uid] ?? 0) + outcome.ammo);
    log(exp, at, `Ammo +${outcome.ammo} for every armed droid.`, 'good');
  }
  if (outcome.repair) {
    for (const robot of robotsOf(state, exp)) {
      if (exp.downed.includes(robot.uid)) continue;
      setHp(data, robot, robot.hp + robotMaxHp(data, robot) * outcome.repair);
    }
    log(exp, at, `Field repairs: every standing droid +${Math.round(outcome.repair * 100)}% health.`, 'good');
  }
  if (outcome.durability) {
    const ship = state.jumpships.find((j) => j.uid === exp.jumpshipUid)!;
    const max = data.jumpships.get(ship.defId)!.maxDurability;
    ship.durability = Math.max(0, Math.min(max, ship.durability - outcome.durability));
    log(exp, at, outcome.durability > 0 ? `${ship.name} took ${outcome.durability} hull damage.` : `${ship.name} repaired ${-outcome.durability} hull.`, outcome.durability > 0 ? 'bad' : 'good');
  }
  if (outcome.signalChance) {
    const sig = rollSignalDrop(data, state, exp.phase, rng, outcome.signalChance);
    if (sig) {
      exp.hold.signals.push(sig);
      log(exp, at, 'Something structured in the static. The squad saved it.', 'event', undefined, { items: {}, weapons: [], blueprints: [], signals: [sig], frames: [] });
    }
  }
  if (outcome.threat) {
    exp.threat = Math.max(0, exp.threat + outcome.threat);
    log(exp, at, outcome.threat > 0 ? `Threat +${outcome.threat}.` : `Threat ${outcome.threat}.`, outcome.threat > 0 ? 'bad' : 'good');
    if (exp.threat >= forcedThreshold(data, state, exp)) forceExtract(data, state, exp, at);
  }
}

const MAX_REPORTS = 20;

/** The squad is home: unload the hold, write histories, file the report. */
export function completeReturn(data: GameData, state: SaveState, exp: Expedition, at: number) {
  exp.status = 'complete';
  exp.completedAt = at;
  exp.returnAt = undefined;
  // Materials above the storage cap are lost (Cargo Holds raise it).
  const cap = shipEffects(data, state).storageCap;
  const overflow: Record<string, number> = {};
  for (const [id, qty] of Object.entries(exp.hold.items)) {
    if (data.materials.get(id)?.kind !== 'material') continue;
    const room = Math.max(0, cap - (state.materials[id] ?? 0));
    if (qty > room) {
      overflow[id] = qty - room;
      exp.hold.items[id] = room;
    }
  }
  mergeHold(state.materials, exp.hold.items);
  if (Object.keys(overflow).length) log(exp, at, `Storage full (cap ${cap}). Lost: ${describeHold(data, { items: overflow, weapons: [], blueprints: [], signals: [], frames: [] })}. Build Cargo Holds.`, 'bad');
  for (const f of exp.hold.frames) {
    state.frames.push({ uid: newId('frame'), droidId: f, obtainedAt: at });
    const d = data.droids.get(f);
    log(exp, at, `Dormant frame recovered: ${d?.name ?? f} (${d?.rarity ?? '?'}). Reactivate it in Engineering.`, 'event');
  }
  exp.hold.weapons.forEach((w, i) => state.weapons.push(newWeapon(data, w, new Rng(`${exp.id}:weapon${i}`))));
  for (const b of exp.hold.blueprints) {
    const r = acquireBlueprint(data, state, b, at);
    const name = data.jumpships.get(data.blueprints.get(b)?.jumpship ?? '')?.name ?? b;
    if (r === 'duplicate') log(exp, at, `${name} blueprint already known; salvaged for materials.`, 'info');
    if (r === 'encrypted') log(exp, at, `${name} blueprint is encrypted. Decode it in the Signal Decoder.`, 'event');
  }
  for (const sg of exp.hold.signals) {
    const r = acquireSignal(data, state, sg, at);
    log(exp, at, r === 'new' ? 'Exotic Signal logged. Decode it in the Signal Decoder.' : 'Exotic Signal matched one you already have; salvaged.', r === 'new' ? 'event' : 'info');
  }
  log(exp, at, `Squad home. Unloaded: ${describeHold(data, exp.hold)}.`, 'good');
  payDeepHaul(data, state, exp, at);
  for (const p of advanceSignals(data, state, exp)) {
    log(exp, at, p.fragment, 'event');
    if (p.unlocked) log(exp, at, `${data.weapons.get(p.weaponDefId)?.name} unlocked! It is in your armoury.`, 'event');
  }

  const stats = expStats(data, state, exp);
  const clear = tryClearNode(data, state, exp, at);
  if (clear) log(exp, at, `The Static recedes from ${data.locations.get(exp.locationId)!.name}! Permanent upgrade: ${clear.label}.`, 'event');
  for (const done of checkContracts(data, state, exp, stats, at)) {
    log(exp, at, `Contract complete: ${done.contract.text} +${done.contract.template.points} pts.`, 'event', undefined, { items: done.reward, weapons: [], blueprints: [], signals: [], frames: [] });
  }
  const fullHold = holdLoad(data, exp.hold) >= cargoFor(data, exp, stats);
  const squad = robotsOf(state, exp);
  // Docked: health starts regenerating from now.
  for (const r of squad) {
    setHp(data, r, r.hp);
    r.hpAt = at;
  }
  const intact = squad.filter((r) => r.condition !== 'critical');
  for (const robot of squad) {
    const c = robot.counters;
    const element = stats.robots.find((p) => p.uid === robot.uid)?.element ?? null;
    c.runs = (c.runs ?? 0) + 1;
    if (element) c[`runs_${element}`] = (c[`runs_${element}`] ?? 0) + 1;
    if (fullHold) c.fullHolds = (c.fullHolds ?? 0) + 1;
    if (isRough(exp)) c.forcedExtractions = (c.forcedExtractions ?? 0) + 1;
    c[`maxThreat_${exp.factionId}`] = Math.max(c[`maxThreat_${exp.factionId}`] ?? 0, Math.round(exp.threat));
    const facts = { factionId: exp.factionId, threat: exp.threat, fullHold, element, lastStanding: squad.length >= 2 && intact.length === 1 && intact[0] === robot };
    for (const t of checkTraits(data, robot, facts)) {
      const name = data.traits.get(t)!.name;
      const where = grantTrait(data, robot, t);
      if (where === 'added') log(exp, at, `${robot.name} earned a trait: ${name}.`, 'event');
      if (where === 'pending') log(exp, at, `${robot.name} earned ${name}, but every trait slot is full. Choose in Engineering.`, 'event');
    }
    if (robot.condition === 'critical') {
      startCriticalTimer(data, robot, at);
      log(exp, at, `${robot.name} is critical. Repair within ${data.balance.robots.criticalDestroyHours}h or lose it.`, 'bad');
    }
  }
  const lines = exp.log.map((l) => (l.finds ? `${l.text} [${describeHold(data, l.finds)}]` : l.text));
  for (const robot of squad) {
    robot.history.unshift({ expeditionId: exp.id, at, locationId: exp.locationId, factionId: exp.factionId, lines });
    robot.history = robot.history.slice(0, data.balance.robots.maxHistory);
  }
  recordRunStats(data, state, exp);
  state.expeditions = state.expeditions.filter((e) => e.id !== exp.id);
  state.reports.unshift(exp);
  state.reports = state.reports.slice(0, MAX_REPORTS);
}

/** Next timed event for an expedition, or undefined if it's waiting on nothing. */
export function nextEventAt(exp: Expedition): number | undefined {
  if (exp.status === 'inPhase') return nextEncounterAt(exp) ?? exp.phaseEndsAt;
  if (exp.status === 'awaitingComms') return exp.commsDeadline;
  if (exp.status === 'returning') return exp.exfilAt ?? exp.returnAt;
  return undefined;
}

/** Process one due event for this expedition. */
export function processEvent(data: GameData, state: SaveState, exp: Expedition) {
  const at = nextEventAt(exp)!;
  if (exp.status === 'inPhase') {
    if (nextEncounterAt(exp) !== undefined) resolveEncounter(data, state, exp, at);
    else resolvePhase(data, state, exp, at);
  }
  else if (exp.status === 'awaitingComms') {
    log(exp, at, 'No response within the comms window. Auto-extracting.', 'bad');
    beginReturn(data, state, exp, at, 'timeout');
  } else if (exp.status === 'returning') {
    if (exp.exfilAt !== undefined) resolveExfil(data, state, exp, at);
    else completeReturn(data, state, exp, at);
  }
}
