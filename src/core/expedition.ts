// Expedition lifecycle: launch, phase resolution, comms choices, extraction, return.
// Every function here mutates the state it is given; callers pass a draft copy.
import type { GameData } from '../data';
import type { SaveState, Expedition, Robot, Hold, LogEntry } from '../state/types';
import { Rng, newId } from './rng';
import { MINUTE } from './clock';
import { newWeapon } from './weapons';
import { blueprintChance, pickBlueprint, acquireBlueprint } from './hangar';
import { addToHold, emptyHold, isEmptyHold, rollTable, mergeHold, describeHold, holdLoad } from './loot';
import { logLine } from './log';
import { squadStats, lootMultFor, threatGainFor, damageChanceFor, isAdapted } from './squad';
import { dayKeyFor, incursionFor, rotationForState } from './rotation';
import { checkTraits, grantTrait, startCriticalTimer } from './engineering';
import { shipEffects } from './ship';
import { acquireSignal, advanceSignals, rollSignalDrop } from './signals';
import { robotWeapon } from './squad';
import { recordRunStats } from './stats';
import { checkContracts } from './contracts';
import { inRange, isContested, tryClearNode } from './starMap';
import { encounterSpecials, extractionSpecials } from './factionSpecials';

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
    else if (r.condition === 'critical') problems.push(`${r.name} is critically damaged. Repair first.`);
  }
  return problems;
}

function phaseDuration(data: GameData, locationId: string, phaseTimeMult: number) {
  return data.locations.get(locationId)!.phaseMinutes * MINUTE * phaseTimeMult;
}

function log(exp: Expedition, at: number, text: string, tone?: 'info' | 'good' | 'bad' | 'event', art?: string, finds?: Hold) {
  if (!text) return;
  const e: LogEntry = { at, text, tone };
  if (art) e.art = art;
  if (finds && !isEmptyHold(finds)) e.finds = finds;
  exp.log.push(e);
}

/** Starts a phase at `at`: sets its end time and splits it into encounters. */
function startPhase(data: GameData, exp: Expedition, at: number, phaseTimeMult: number) {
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
  const stats = squadStats(data, state, req.jumpshipUid, req.robotUids, factionId, { incursion, contested });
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
  };
  if (incursion) exp.incursion = true;
  if (contested) exp.contested = true;
  startPhase(data, exp, now, stats.phaseTimeMult);
  const ship = state.jumpships.find((j) => j.uid === req.jumpshipUid)!;
  const loc = data.locations.get(req.locationId)!;
  const faction = data.factions.get(factionId)!;
  log(exp, now, `${ship.name} launched for ${loc.name}. ${faction.name} hold the sector.`, 'info');
  if (adapted) log(exp, now, `${faction.name} recognise this loadout. Expect faster Threat.`, 'bad');
  if (contested) log(exp, now, `The Static has swallowed ${loc.name}. Reach phase ${data.balance.static.clearMinPhase} and extract cleanly to push it back.`, 'event');
  if (incursion) log(exp, now, `Incursion: ${faction.name} are out in force this week. Tougher fights, richer holds.`, 'event');
  state.expeditions.push(exp);
  return exp;
}

/** Squad stats for a run, with the Incursion modifiers if it launched against the Incursion faction. */
export function expStats(data: GameData, state: SaveState, exp: Expedition) {
  return squadStats(data, state, exp.jumpshipUid, exp.robotUids, exp.factionId, { incursion: !!exp.incursion, contested: !!exp.contested });
}

/** Is this faction this week's Incursion faction (at game time now)? */
export function isIncursion(data: GameData, state: SaveState, factionId: string, now: number) {
  const { dayKey } = todaysRotation(data, state, now);
  return incursionFor(data, state.rotation.seedSalt, dayKey)?.factionId === factionId;
}

function robotsOf(state: SaveState, exp: Expedition): Robot[] {
  return exp.robotUids.map((u) => state.robots.find((r) => r.uid === u)).filter((r): r is Robot => !!r);
}

function damageRobot(r: Robot, toCritical = false) {
  if (toCritical || r.condition === 'damaged') r.condition = 'critical';
  else if (r.condition === 'ok') r.condition = 'damaged';
}

function forcedThreshold(data: GameData, state: SaveState, exp: Expedition) {
  const stats = expStats(data, state, exp);
  return data.balance.expedition.threatMax + stats.threatTolerance;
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
  const ship = state.jumpships.find((j) => j.uid === exp.jumpshipUid)!;
  const robots = robotsOf(state, exp);
  const stats = expStats(data, state, exp);
  const ratio = stats.power / loc.phaseDifficulty[exp.phase - 1];
  exp.encounter = k;

  // Loot: this encounter's share of the phase's rolls.
  const table = data.lootTables.get(faction.lootTable)!;
  const meanRolls = (table.rolls[0] + table.rolls[1]) / 2;
  const drops = rollTable(data, faction.lootTable, exp.phase, rng.stochasticRound((meanRolls * lootMultFor(data, ratio, stats)) / n), rng);

  // Threat: the phase's noise is rolled once per phase (same seed for every encounter), so a phase
  // is as swingy as before; each encounter adds its share.
  const [nLo, nHi] = balance.expedition.threatNoise;
  const noise = new Rng(`${exp.id}:phase${exp.phase}:noise`).range(nLo, nHi);
  exp.threat = Math.min(exp.threat + (threatGainFor(data, exp.locationId, exp.factionId, exp.phase, ratio, stats, exp.adapted) * noise) / n, 999);

  // Rare finds, spread over the phase's encounters.
  const rc = balance.loot.rareComponent;
  if (faction.rareComponent && exp.phase >= rc.minPhase && exp.threat >= rc.minThreat && rng.chance(perEncounter(rc.chance, n))) {
    drops.items[faction.rareComponent] = (drops.items[faction.rareComponent] ?? 0) + 1;
  }
  if (rng.chance(perEncounter(blueprintChance(data, exp.phase, exp.threat), n))) {
    const bp = pickBlueprint(data, exp.phase, rng);
    if (bp) drops.blueprints.push(bp);
  }
  const sigDrop = rollSignalDrop(data, state, exp.phase, rng, perEncounter(balance.signals.dropChanceByPhase[exp.phase - 1] ?? 0, n));
  if (sigDrop) drops.signals.push(sigDrop);
  const wasFull = holdLoad(data, exp.hold) >= stats.cargo;
  const added = addToHold(data, exp.hold, drops, stats.cargo);

  const outcome = outcomeFor(data, ratio);
  const robot = robots.length ? rng.pick(robots) : undefined;
  const weapon = robot ? robotWeapon(state, data, robot)?.def.name : undefined;
  const text = logLine(data, rng, outcome, exp.factionId, { robot: robot?.name ?? 'The squad', ship: ship.name, location: loc.name, faction: faction.name, weapon: weapon ?? 'bare manipulators', phase: String(exp.phase) }, exp);
  log(exp, at, text, outcome === 'struggling' ? 'bad' : undefined, undefined, added);
  if (!wasFull && holdLoad(data, exp.hold) >= stats.cargo) log(exp, at, 'The hold is full.', 'info');
  for (const l of encounterSpecials(data, state, exp, rng, n)) log(exp, at, l.text, l.tone);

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
  const rng = new Rng(`${exp.id}:phase${exp.phase}`);
  const loc = data.locations.get(exp.locationId)!;
  const ship = state.jumpships.find((j) => j.uid === exp.jumpshipUid)!;
  const robots = robotsOf(state, exp);
  const stats = expStats(data, state, exp);
  const ratio = stats.power / loc.phaseDifficulty[exp.phase - 1];
  const outcome = outcomeFor(data, ratio);
  ship.durability = Math.max(0, ship.durability - (outcome === 'struggling' ? balance.expedition.durabilityLossStrugglingPhase : balance.expedition.durabilityLossPerPhase));
  const dmgChance = damageChanceFor(data, ratio, stats);
  const lines: string[] = [];
  for (const robot of robots) {
    robot.xp += balance.robots.xpPerPhase;
    while (robot.xp >= balance.robots.xpPerLevel && robot.level < balance.robots.maxLevel) {
      robot.xp -= balance.robots.xpPerLevel;
      robot.level++;
      lines.push(`${robot.name} reached level ${robot.level}.`);
    }
    if (dmgChance > 0 && rng.chance(dmgChance)) {
      damageRobot(robot);
      lines.push(`${robot.name} was ${robot.condition === 'critical' ? 'critically damaged' : 'damaged'}.`);
    }
  }
  log(exp, at, `Phase ${exp.phase} complete. Power ratio ${ratio.toFixed(2)}, Threat ${Math.round(exp.threat)}.`, outcome === 'struggling' ? 'bad' : outcome === 'dominant' ? 'good' : 'info');
  lines.forEach((l) => log(exp, at, l, l.includes('damaged') ? 'bad' : 'good'));
  exp.phaseStartedAt = undefined;
  exp.encountersInPhase = undefined;
  exp.encounter = undefined;

  if (exp.threat >= forcedThreshold(data, state, exp)) {
    forceExtract(data, state, exp, at);
  } else if (exp.phase >= balance.expedition.maxPhases) {
    beginReturn(data, state, exp, at, 'final');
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

export function beginReturn(data: GameData, state: SaveState, exp: Expedition, at: number, reason: 'player' | 'timeout' | 'forced' | 'final') {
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
  for (const l of extractionSpecials(data, exp, rng)) log(exp, at, l.text, l.tone);
  if (reason !== 'forced') {
    const outcome = reason === 'timeout' ? 'timeout' : 'extract';
    log(exp, at, logLine(data, rng, outcome, exp.factionId, { ship: ship?.name ?? 'The jumpship', location: loc.name, robot: 'The squad', weapon: 'its weapons', phase: String(exp.phase) }, exp), 'info');
  }
}

export function forceExtract(data: GameData, state: SaveState, exp: Expedition, at: number) {
  const fe = data.balance.expedition.forcedExtraction;
  const rng = new Rng(`${exp.id}:forced`);
  const ship = state.jumpships.find((j) => j.uid === exp.jumpshipUid)!;
  const loc = data.locations.get(exp.locationId)!;
  const lost = emptyHold();
  for (const [id, qty] of Object.entries(exp.hold.items)) {
    const l = Math.round(qty * fe.holdLossPct);
    if (l > 0) {
      lost.items[id] = l;
      exp.hold.items[id] = qty - l;
    }
  }
  const nLostWeapons = Math.round(exp.hold.weapons.length * fe.holdLossPct);
  for (let i = 0; i < nLostWeapons; i++) {
    const idx = rng.int(0, exp.hold.weapons.length - 1);
    lost.weapons.push(...exp.hold.weapons.splice(idx, 1));
  }
  exp.lostOnForced = lost;
  ship.durability = Math.max(0, ship.durability - fe.durabilityLoss);
  log(exp, at, `THREAT CRITICAL. ${logLine(data, rng, 'forced', exp.factionId, { ship: ship.name, location: loc.name, robot: 'The squad', weapon: 'its weapons', phase: String(exp.phase) }, exp)}`, 'bad');
  log(exp, at, `Lost from the hold: ${describeHold(data, lost)}. ${ship.name} took heavy damage.`, 'bad');
  for (const robot of robotsOf(state, exp)) {
    if (rng.chance(fe.robotCriticalChance)) {
      damageRobot(robot, true);
      log(exp, at, `${robot.name} is critically damaged.`, 'bad');
    }
  }
  beginReturn(data, state, exp, at, 'forced');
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
    const added = addToHold(data, exp.hold, rollTable(data, tableId, exp.phase, outcome.loot.rolls, rng), stats.cargo);
    log(exp, at, isEmptyHold(added) ? 'Nothing fit in the hold.' : 'Recovered:', 'good', undefined, added);
  }
  if (outcome.robotDamageChance) {
    for (const robot of robotsOf(state, exp)) {
      if (rng.chance(outcome.robotDamageChance)) {
        damageRobot(robot);
        log(exp, at, `${robot.name} was ${robot.condition === 'critical' ? 'critically damaged' : 'damaged'}.`, 'bad');
      }
    }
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
      log(exp, at, 'Something structured in the static. The squad saved it.', 'event', undefined, { items: {}, weapons: [], blueprints: [], signals: [sig] });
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
  if (Object.keys(overflow).length) log(exp, at, `Storage full (cap ${cap}). Lost: ${describeHold(data, { items: overflow, weapons: [], blueprints: [], signals: [] })}. Build Cargo Holds.`, 'bad');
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
  for (const p of advanceSignals(data, state, exp)) {
    log(exp, at, p.fragment, 'event');
    if (p.unlocked) log(exp, at, `${data.weapons.get(p.weaponDefId)?.name} unlocked! It is in your armoury.`, 'event');
  }

  const stats = expStats(data, state, exp);
  const clear = tryClearNode(data, state, exp, at);
  if (clear) log(exp, at, `The Static recedes from ${data.locations.get(exp.locationId)!.name}! Permanent upgrade: ${clear.label}.`, 'event');
  for (const done of checkContracts(data, state, exp, stats, at)) {
    log(exp, at, `Contract complete: ${done.contract.text} +${done.contract.template.points} pts.`, 'event', undefined, { items: done.reward, weapons: [], blueprints: [], signals: [] });
  }
  const fullHold = holdLoad(data, exp.hold) >= stats.cargo;
  const squad = robotsOf(state, exp);
  const intact = squad.filter((r) => r.condition !== 'critical');
  for (const robot of squad) {
    const c = robot.counters;
    const element = stats.robots.find((p) => p.uid === robot.uid)?.element ?? null;
    c.runs = (c.runs ?? 0) + 1;
    if (element) c[`runs_${element}`] = (c[`runs_${element}`] ?? 0) + 1;
    if (fullHold) c.fullHolds = (c.fullHolds ?? 0) + 1;
    if (exp.extractReason === 'forced') c.forcedExtractions = (c.forcedExtractions ?? 0) + 1;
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
  if (exp.status === 'returning') return exp.returnAt;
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
  } else if (exp.status === 'returning') completeReturn(data, state, exp, at);
}
