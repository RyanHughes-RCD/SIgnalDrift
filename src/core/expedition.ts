// Expedition lifecycle: launch, phase resolution, comms choices, extraction, return.
// Every function here mutates the state it is given; callers pass a draft copy.
import type { GameData } from '../data';
import type { SaveState, Expedition, Robot } from '../state/types';
import { Rng, newId } from './rng';
import { MINUTE } from './clock';
import { newWeapon } from './weapons';
import { rollBlueprint, acquireBlueprint } from './hangar';
import { addToHold, emptyHold, rollTable, mergeHold, describeHold, holdLoad } from './loot';
import { logLine } from './log';
import { squadStats, lootMultFor, threatGainFor, damageChanceFor, isAdapted } from './squad';
import { dayKeyFor, rotationFor } from './rotation';
import { checkTraits, grantTrait, startCriticalTimer } from './engineering';
import { shipEffects } from './ship';
import { acquireSignal, advanceSignals, rollSignalDrop } from './signals';
import { robotWeapon } from './squad';
import { recordRunStats } from './stats';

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
  return { dayKey, rotation: rotationFor(data, state.rotation.seedSalt, state.rotation.overrides, dayKey) };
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

function log(exp: Expedition, at: number, text: string, tone?: 'info' | 'good' | 'bad' | 'event', art?: string) {
  if (text) exp.log.push(art ? { at, text, tone, art } : { at, text, tone });
}

export function launch(data: GameData, state: SaveState, req: LaunchRequest, now: number, id = newId('exp')): Expedition {
  const problems = launchProblems(data, state, req);
  if (problems.length) throw new Error(problems.join(' '));
  const { rotation } = todaysRotation(data, state, now);
  const factionId = rotation[req.locationId];
  const stats = squadStats(data, state, req.jumpshipUid, req.robotUids, factionId);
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
    phaseEndsAt: now + phaseDuration(data, req.locationId, stats.phaseTimeMult),
    threat: 0,
    hold: emptyHold(),
    log: [],
    divertsThisWindow: 0,
    adapted,
  };
  const ship = state.jumpships.find((j) => j.uid === req.jumpshipUid)!;
  const loc = data.locations.get(req.locationId)!;
  const faction = data.factions.get(factionId)!;
  log(exp, now, `${ship.name} launched for ${loc.name}. ${faction.name} hold the sector.`, 'info');
  if (adapted) log(exp, now, `${faction.name} recognise this loadout. Expect faster Threat.`, 'bad');
  state.expeditions.push(exp);
  return exp;
}

function robotsOf(state: SaveState, exp: Expedition): Robot[] {
  return exp.robotUids.map((u) => state.robots.find((r) => r.uid === u)).filter((r): r is Robot => !!r);
}

function damageRobot(r: Robot, toCritical = false) {
  if (toCritical || r.condition === 'damaged') r.condition = 'critical';
  else if (r.condition === 'ok') r.condition = 'damaged';
}

function forcedThreshold(data: GameData, state: SaveState, exp: Expedition) {
  const stats = squadStats(data, state, exp.jumpshipUid, exp.robotUids, exp.factionId);
  return data.balance.expedition.threatMax + stats.threatTolerance;
}

/** Resolve the phase that just ended at time `at`. */
export function resolvePhase(data: GameData, state: SaveState, exp: Expedition, at: number) {
  const { balance } = data;
  const rng = new Rng(`${exp.id}:phase${exp.phase}`);
  const loc = data.locations.get(exp.locationId)!;
  const faction = data.factions.get(exp.factionId)!;
  const ship = state.jumpships.find((j) => j.uid === exp.jumpshipUid)!;
  const robots = robotsOf(state, exp);
  const stats = squadStats(data, state, exp.jumpshipUid, exp.robotUids, exp.factionId);
  const ratio = stats.power / loc.phaseDifficulty[exp.phase - 1];
  const r = balance.expedition.ratio;

  // Loot
  const table = data.lootTables.get(faction.lootTable)!;
  const rolls = rng.stochasticRound(rng.int(table.rolls[0], table.rolls[1]) * lootMultFor(data, ratio, stats));
  const drops = rollTable(data, faction.lootTable, exp.phase, rolls, rng);

  // Threat
  const [nLo, nHi] = balance.expedition.threatNoise;
  const gain = threatGainFor(data, exp.locationId, exp.factionId, exp.phase, ratio, stats, exp.adapted) * rng.range(nLo, nHi);
  exp.threat = Math.min(exp.threat + gain, 999);

  // Rare component (deep and dangerous only)
  const rc = balance.loot.rareComponent;
  if (faction.rareComponent && exp.phase >= rc.minPhase && exp.threat >= rc.minThreat && rng.chance(rc.chance)) {
    drops.items[faction.rareComponent] = (drops.items[faction.rareComponent] ?? 0) + 1;
  }
  const bp = rollBlueprint(data, exp.phase, exp.threat, rng);
  if (bp) drops.blueprints.push(bp);
  const sigDrop = rollSignalDrop(data, state, exp.phase, rng);
  if (sigDrop) drops.signals.push(sigDrop);
  const added = addToHold(data, exp.hold, drops, stats.cargo);

  // Outcome flavour + damage
  const outcome = ratio >= r.dominantAt ? 'dominant' : ratio < r.strugglingBelow ? 'struggling' : 'even';
  ship.durability = Math.max(0, ship.durability - (outcome === 'struggling' ? balance.expedition.durabilityLossStrugglingPhase : balance.expedition.durabilityLossPerPhase));
  const dmgChance = damageChanceFor(data, ratio, stats);
  const lines: string[] = [];
  const nLines = rng.int(balance.loot.logLinesPerPhase[0], balance.loot.logLinesPerPhase[1]);
  for (let i = 0; i < nLines; i++) {
    const robot = rng.pick(robots);
    const weapon = robot ? robotWeapon(state, data, robot)?.def.name : undefined;
    lines.push(logLine(data, rng, outcome, exp.factionId, { robot: robot?.name ?? 'The squad', ship: ship.name, location: loc.name, faction: faction.name, weapon: weapon ?? 'bare manipulators', phase: String(exp.phase) }, exp));
  }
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
  log(exp, at, `Phase ${exp.phase} complete. Power ratio ${ratio.toFixed(2)}, Threat +${Math.round(gain)}.`, outcome === 'struggling' ? 'bad' : outcome === 'dominant' ? 'good' : 'info');
  lines.forEach((l) => log(exp, at, l));
  log(exp, at, `Recovered: ${describeHold(data, added)}.`, 'good');
  if (bp) log(exp, at, `Blueprint recovered: ${data.jumpships.get(data.blueprints.get(bp)!.jumpship)!.name}!`, 'event');
  if (sigDrop) log(exp, at, 'An Exotic Signal was recovered from the static!', 'event');
  if (holdLoad(data, exp.hold) >= stats.cargo) log(exp, at, 'The hold is full.', 'info');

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
  exp.commsDeadline = undefined;
  exp.returnAt = at + data.balance.expedition.returnMinutes * MINUTE;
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
    const stats = squadStats(data, state, exp.jumpshipUid, exp.robotUids, exp.factionId);
    exp.phase++;
    exp.status = 'inPhase';
    exp.commsDeadline = undefined;
    exp.phaseEndsAt = at + phaseDuration(data, exp.locationId, stats.phaseTimeMult);
    log(exp, at, `Orders received: push deeper. Phase ${exp.phase} begins.`, 'event');
    return;
  }
  divert(data, state, exp, at);
}

export function canDivert(data: GameData, exp: Expedition, state?: SaveState) {
  // Affinities like "+1 comms window" add extra diverts per window.
  const extra = state ? Math.round(squadStats(data, state, exp.jumpshipUid, exp.robotUids, exp.factionId).commsWindows) : 0;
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
    const stats = squadStats(data, state, exp.jumpshipUid, exp.robotUids, exp.factionId);
    const added = addToHold(data, exp.hold, rollTable(data, tableId, exp.phase, outcome.loot.rolls, rng), stats.cargo);
    log(exp, at, `Recovered: ${describeHold(data, added)}.`, 'good');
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
      log(exp, at, 'An Exotic Signal was recovered from the static!', 'event');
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

  const stats = squadStats(data, state, exp.jumpshipUid, exp.robotUids, exp.factionId);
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
  const lines = exp.log.map((l) => l.text);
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
  if (exp.status === 'inPhase') return exp.phaseEndsAt;
  if (exp.status === 'awaitingComms') return exp.commsDeadline;
  if (exp.status === 'returning') return exp.returnAt;
  return undefined;
}

/** Process one due event for this expedition. */
export function processEvent(data: GameData, state: SaveState, exp: Expedition) {
  const at = nextEventAt(exp)!;
  if (exp.status === 'inPhase') resolvePhase(data, state, exp, at);
  else if (exp.status === 'awaitingComms') {
    log(exp, at, 'No response within the comms window. Auto-extracting.', 'bad');
    beginReturn(data, state, exp, at, 'timeout');
  } else if (exp.status === 'returning') completeReturn(data, state, exp, at);
}
