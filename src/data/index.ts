// Loads every data file, validates it against its schema and cross-checks every id reference.
// A mistake in a JSON file throws a DataError naming the file and the field.
import { z } from 'zod';
import * as S from './schemas';

import balanceJson from './balance.json';
import elementsJson from './elements.json';
import factionsJson from './factions.json';
import locationsJson from './locations.json';
import materialsJson from './materials.json';
import lootTablesJson from './lootTables.json';
import weaponsJson from './weapons.json';
import perksJson from './perks.json';
import roomsJson from './rooms.json';
import blueprintsJson from './blueprints.json';
import chassisJson from './chassis.json';
import traitsJson from './traits.json';
import signalChainsJson from './signalChains.json';
import soundsJson from './sounds.json';
import jumpshipClassesJson from './jumpshipClasses.json';
import jumpshipsJson from './jumpships.json';
import eventsJson from './events.json';
import logTemplatesJson from './logTemplates.json';
import namesJson from './names.json';
import starterJson from './starter.json';
import tutorialJson from './tutorial.json';
import contractsJson from './contracts.json';
import loreJson from './lore.json';
import droidsJson from './droids.json';
import droidPerksJson from './droidPerks.json';
import resonanceJson from './resonance.json';
import expeditionTypesJson from './expeditionTypes.json';

export class DataError extends Error {}

export interface RawData {
  balance: unknown;
  elements: unknown;
  factions: unknown;
  locations: unknown;
  materials: unknown;
  lootTables: unknown;
  weapons: unknown;
  perks: unknown;
  rooms: unknown;
  blueprints: unknown;
  chassis: unknown;
  traits: unknown;
  signalChains: unknown;
  sounds: unknown;
  jumpshipClasses: unknown;
  jumpships: unknown;
  events: unknown;
  logTemplates: unknown;
  names: unknown;
  starter: unknown;
  tutorial: unknown;
  contracts: unknown;
  lore: unknown;
  droids: unknown;
  droidPerks: unknown;
  resonance: unknown;
  expeditionTypes: unknown;
}

export const rawData: RawData = {
  balance: balanceJson,
  elements: elementsJson,
  factions: factionsJson,
  locations: locationsJson,
  materials: materialsJson,
  lootTables: lootTablesJson,
  weapons: weaponsJson,
  perks: perksJson,
  rooms: roomsJson,
  blueprints: blueprintsJson,
  chassis: chassisJson,
  traits: traitsJson,
  signalChains: signalChainsJson,
  sounds: soundsJson,
  jumpshipClasses: jumpshipClassesJson,
  jumpships: jumpshipsJson,
  events: eventsJson,
  logTemplates: logTemplatesJson,
  names: namesJson,
  starter: starterJson,
  tutorial: tutorialJson,
  contracts: contractsJson,
  lore: loreJson,
  droids: droidsJson,
  droidPerks: droidPerksJson,
  resonance: resonanceJson,
  expeditionTypes: expeditionTypesJson,
};

type ById<T> = Map<string, T>;

export interface GameData {
  balance: S.Balance;
  elements: ById<S.Element>;
  factions: ById<S.Faction>;
  locations: ById<S.Location>;
  materials: ById<S.Material>;
  lootTables: ById<S.LootTable>;
  weapons: ById<S.WeaponDef>;
  perks: ById<S.Perk>;
  rooms: ById<S.RoomDef>;
  blueprints: ById<S.Blueprint>;
  chassis: ById<S.Chassis>;
  traits: ById<S.Trait>;
  /** Keyed by exotic weapon id; "*" is the fallback chain. */
  signalChains: Map<string, S.SignalChain>;
  sounds: Record<S.SoundId, S.SoundDef>;
  jumpshipClasses: ById<S.JumpshipClass>;
  jumpships: ById<S.JumpshipDef>;
  events: S.DivertEvent[];
  logTemplates: S.LogTemplate[];
  names: S.NameParts;
  starter: S.Starter;
  tutorial: S.TutorialStep[];
  contracts: S.Contracts;
  lore: ById<S.LoreEntry>;
  droids: ById<S.Droid>;
  droidPerks: ById<S.DroidPerk>;
  resonance: Map<S.DroidPerkTag, S.Resonance>;
  expeditionTypes: ById<S.ExpeditionType>;
}

function parse<T>(file: string, schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `  ${file}.json → ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    throw new DataError(`Invalid data file ${file}.json:\n${issues}`);
  }
  return result.data;
}

function byId<T extends { id: string }>(file: string, items: T[]): ById<T> {
  const map = new Map<string, T>();
  for (const item of items) {
    if (map.has(item.id)) throw new DataError(`${file}.json: duplicate id "${item.id}"`);
    map.set(item.id, item);
  }
  return map;
}

export function buildGameData(raw: RawData): GameData {
  const d: GameData = {
    balance: parse('balance', S.Balance, raw.balance),
    elements: byId('elements', parse('elements', z.array(S.Element), raw.elements)),
    factions: byId('factions', parse('factions', z.array(S.Faction), raw.factions)),
    locations: byId('locations', parse('locations', z.array(S.Location), raw.locations)),
    materials: byId('materials', parse('materials', z.array(S.Material), raw.materials)),
    lootTables: byId('lootTables', parse('lootTables', z.array(S.LootTable), raw.lootTables)),
    weapons: byId('weapons', parse('weapons', z.array(S.WeaponDef), raw.weapons)),
    perks: byId('perks', parse('perks', z.array(S.Perk), raw.perks)),
    rooms: byId('rooms', parse('rooms', z.array(S.RoomDef), raw.rooms)),
    blueprints: byId('blueprints', parse('blueprints', z.array(S.Blueprint), raw.blueprints)),
    chassis: byId('chassis', parse('chassis', z.array(S.Chassis), raw.chassis)),
    traits: byId('traits', parse('traits', z.array(S.Trait), raw.traits)),
    sounds: parse('sounds', z.object(Object.fromEntries(S.SoundId.options.map((id) => [id, S.SoundDef])) as Record<S.SoundId, typeof S.SoundDef>), raw.sounds),
    signalChains: new Map(parse('signalChains', z.array(S.SignalChain), raw.signalChains).map((c) => [c.weapon, c])),
    jumpshipClasses: byId('jumpshipClasses', parse('jumpshipClasses', z.array(S.JumpshipClass), raw.jumpshipClasses)),
    jumpships: byId('jumpships', parse('jumpships', z.array(S.JumpshipDef), raw.jumpships)),
    events: parse('events', z.array(S.DivertEvent), raw.events),
    logTemplates: parse('logTemplates', z.array(S.LogTemplate), raw.logTemplates),
    names: parse('names', S.NameParts, raw.names),
    starter: parse('starter', S.Starter, raw.starter),
    tutorial: parse('tutorial', z.array(S.TutorialStep), raw.tutorial),
    contracts: parse('contracts', S.Contracts, raw.contracts),
    lore: byId('lore', parse('lore', z.array(S.LoreEntry), raw.lore)),
    droids: byId('droids', parse('droids', z.array(S.Droid), raw.droids)),
    droidPerks: byId('droidPerks', parse('droidPerks', z.array(S.DroidPerk), raw.droidPerks)),
    resonance: new Map(parse('resonance', z.array(S.Resonance), raw.resonance).map((r) => [r.tag, r])),
    expeditionTypes: byId('expeditionTypes', parse('expeditionTypes', z.array(S.ExpeditionType), raw.expeditionTypes)),
  };
  crossCheck(d);
  return d;
}

function crossCheck(d: GameData) {
  const errors: string[] = [];
  const need = (map: Map<string, unknown>, id: string | null | undefined, where: string, what: string) => {
    if (id != null && !map.has(id)) errors.push(`${where}: unknown ${what} "${id}"`);
  };
  const checkCost = (cost: Record<string, number> | null, where: string) => {
    if (cost) for (const k of Object.keys(cost)) need(d.materials, k, where, 'material');
  };
  const checkMods = (mods: S.Modifier[], where: string) => {
    for (const m of mods) {
      need(d.elements, m.when?.element, where, 'element');
      need(d.factions, m.when?.faction, where, 'faction');
      const tag = m.when?.factionTag;
      if (tag !== undefined && ![...d.factions.values()].some((f) => f.tags.includes(tag)))
        errors.push(`${where}: no faction has the tag "${tag}"`);
      need(d.expeditionTypes, m.when?.expeditionType, where, 'expedition type');
      if (m.when?.family !== undefined && !families.has(m.when.family)) errors.push(`${where}: no weapon has the family "${m.when.family}"`);
    }
  };
  const families = new Set([...d.weapons.values()].map((w) => w.family));

  for (const f of d.factions.values()) {
    need(d.lootTables, f.lootTable, `factions.json ${f.id}.lootTable`, 'loot table');
    need(d.materials, f.rareComponent, `factions.json ${f.id}.rareComponent`, 'material');
    for (const el of Object.keys(f.elementMultipliers)) need(d.elements, el, `factions.json ${f.id}.elementMultipliers`, 'element');
  }
  for (const l of d.locations.values()) {
    for (const f of l.factionRoster) need(d.factions, f, `locations.json ${l.id}.factionRoster`, 'faction');
    need(d.expeditionTypes, l.type, `locations.json ${l.id}.type`, 'expedition type');
  }
  for (const m of d.materials.values()) need(d.factions, m.faction, `materials.json ${m.id}.faction`, 'faction');
  for (const t of d.lootTables.values()) {
    t.entries.forEach((e, i) => {
      const where = `lootTables.json ${t.id}.entries[${i}]`;
      if (e.drop.kind === 'material') need(d.materials, e.drop.id, where, 'material');
      else need(d.weapons, e.drop.id, where, 'weapon');
    });
  }
  for (const w of d.weapons.values()) {
    need(d.elements, w.element, `weapons.json ${w.id}.element`, 'element');
    need(d.factions, w.faction, `weapons.json ${w.id}.faction`, 'faction');
    need(d.perks, w.intrinsicPerk, `weapons.json ${w.id}.intrinsicPerk`, 'perk');
    if (w.rarity === 'exotic' && !w.intrinsicPerk) errors.push(`weapons.json ${w.id}: exotic weapons need an intrinsicPerk`);
  }
  for (const p of d.perks.values()) checkMods(p.modifiers, `perks.json ${p.id}.modifiers`);
  for (const r of ['common', 'rare', 'legendary', 'exotic'] as const) {
    checkCost(d.balance.gacha.shardYield[r], `balance.json gacha.shardYield.${r}`);
    if (![...d.weapons.values()].some((w) => w.rarity === r)) errors.push(`weapons.json: the gacha needs at least one ${r} weapon`);
  }
  checkCost(d.balance.weapons.rerollCost, 'balance.json weapons.rerollCost');
  const rateSum = Object.values(d.balance.gacha.rates).reduce((a, b) => a + b, 0);
  if (Math.abs(rateSum - 1) > 1e-6) errors.push(`balance.json gacha.rates: must add up to 1 (now ${rateSum})`);
  if (d.balance.weapons.masterwork.shardCostPerLevel.length < d.balance.weapons.masterwork.maxLevel - 1)
    errors.push('balance.json weapons.masterwork.shardCostPerLevel: needs maxLevel - 1 entries');
  for (const c of d.chassis.values()) checkMods(c.modifiers, `chassis.json ${c.id}.modifiers`);
  // Droids, perks, Resonance, expedition types, ammo.
  for (const t of d.expeditionTypes.values()) {
    checkMods(t.modifiers, `expeditionTypes.json ${t.id}.modifiers`);
    for (const f of [...t.favoredFamilies, ...t.punishedFamilies]) if (!families.has(f)) errors.push(`expeditionTypes.json ${t.id}: no weapon has the family "${f}"`);
  }
  for (const f of families) if (d.balance.ammo.useByFamily[f] === undefined) errors.push(`balance.json ammo.useByFamily: missing "${f}"`);
  for (const p of d.droidPerks.values()) checkMods(p.modifiers, `droidPerks.json ${p.id}.modifiers`);
  for (const r of d.resonance.values()) r.tiers.forEach((t, i) => checkMods(t.modifiers, `resonance.json ${r.tag}.tiers[${i}]`));
  for (const dr of d.droids.values()) {
    const where = `droids.json ${dr.id}`;
    need(d.chassis, dr.chassisId, `${where}.chassisId`, 'chassis');
    const sig = d.droidPerks.get(dr.signaturePerk);
    if (!sig) errors.push(`${where}.signaturePerk: unknown perk "${dr.signaturePerk}"`);
    else if (!sig.signature) errors.push(`${where}.signaturePerk: "${sig.id}" is not marked signature`);
    for (const f of dr.doctrine.families) if (!families.has(f)) errors.push(`${where}.doctrine.families: no weapon has the family "${f}"`);
    for (const t of dr.doctrine.expeditionTypes) need(d.expeditionTypes, t, `${where}.doctrine.expeditionTypes`, 'expedition type');
    const pool = [...d.droidPerks.values()].filter((p) => !p.signature && p.tags.some((t) => (dr.perkWeights[t] ?? 0) > 0));
    if (pool.length < d.balance.droids.rarities[dr.rarity].bonusPerks) errors.push(`${where}.perkWeights: only ${pool.length} perks to roll ${d.balance.droids.rarities[dr.rarity].bonusPerks} from`);
  }
  for (const r of ['common', 'rare', 'legendary', 'exotic'] as const) {
    if (![...d.droids.values()].some((x) => x.rarity === r)) errors.push(`droids.json: needs at least one ${r} droid`);
    checkCost(d.balance.droids.rarities[r].reactivateCost, `balance.json droids.rarities.${r}.reactivateCost`);
    checkCost(d.balance.droids.rarities[r].recalibrateCost, `balance.json droids.rarities.${r}.recalibrateCost`);
  }
  checkCost(d.balance.droids.assembleCost, 'balance.json droids.assembleCost');
  for (const t of d.traits.values()) {
    checkMods(t.modifiers, `traits.json ${t.id}.modifiers`);
    if (t.earn.type === 'survivedThreat') need(d.factions, t.earn.faction, `traits.json ${t.id}.earn.faction`, 'faction');
    if (t.earn.type === 'runsWithElement') need(d.elements, t.earn.element, `traits.json ${t.id}.earn.element`, 'element');
  }
  checkCost(d.balance.robots.memoryCoreInstallCost, 'balance.json robots.memoryCoreInstallCost');
  checkCost(d.balance.signals.duplicateSalvage, 'balance.json signals.duplicateSalvage');
  if (!d.signalChains.has('*')) errors.push('signalChains.json: needs a fallback chain with "weapon": "*"');
  for (const c of d.signalChains.values()) {
    const where = `signalChains.json ${c.weapon}`;
    if (c.weapon !== '*' && d.weapons.get(c.weapon)?.rarity !== 'exotic') errors.push(`${where}: "${c.weapon}" is not an exotic weapon`);
    c.steps.forEach((st, i) => {
      if (st.location !== 'any') need(d.locations, st.location, `${where}.steps[${i}].location`, 'location');
      if (st.faction !== 'any') need(d.factions, st.faction, `${where}.steps[${i}].faction`, 'faction');
      const stepLoc = d.locations.get(st.location);
      if (stepLoc && st.faction !== 'any' && !stepLoc.factionRoster.includes(st.faction))
        errors.push(`${where}.steps[${i}]: ${st.faction} never appears at ${st.location}`);
      need(d.elements, st.element, `${where}.steps[${i}].element`, 'element');
      if (st.minPhase > d.balance.expedition.maxPhases) errors.push(`${where}.steps[${i}].minPhase is deeper than maxPhases`);
    });
  }
  for (const c of d.jumpshipClasses.values()) checkMods(c.modifiers, `jumpshipClasses.json ${c.id}.modifiers`);
  for (const j of d.jumpships.values()) {
    need(d.jumpshipClasses, j.class, `jumpships.json ${j.id}.class`, 'class');
    checkMods(j.affinity, `jumpships.json ${j.id}.affinity`);
  }
  for (const e of d.events) {
    (e.factions ?? []).forEach((f) => need(d.factions, f, `events.json ${e.id}.factions`, 'faction'));
    e.outcomes.forEach((o, i) => {
      if (o.loot && o.loot.table !== '@faction') need(d.lootTables, o.loot.table, `events.json ${e.id}.outcomes[${i}].loot.table`, 'loot table');
    });
  }
  for (const t of d.logTemplates) if (t.faction !== 'any') need(d.factions, t.faction, `logTemplates.json ${t.id}.faction`, 'faction');
  checkCost(d.balance.robots.repairCost.damaged, 'balance.json robots.repairCost.damaged');
  checkCost(d.balance.robots.repairCost.critical, 'balance.json robots.repairCost.critical');
  checkCost(d.balance.jumpships.repairCostPerPoint, 'balance.json jumpships.repairCostPerPoint');
  checkCost(d.starter.materials, 'starter.json materials');
  for (const j of d.starter.jumpships) need(d.jumpships, j, 'starter.json jumpships', 'jumpship');
  for (const r of d.starter.robots) {
    need(d.droids, r.droid, 'starter.json robots', 'droid');
    need(d.weapons, r.weapon, 'starter.json robots', 'weapon');
  }
  for (const w of d.starter.weapons) need(d.weapons, w, 'starter.json weapons', 'weapon');
  const checkReward = (r: Record<string, number>, where: string) => {
    for (const k of Object.keys(r)) if (k !== '$factionCache' && k !== '$anyCache') need(d.materials, k, where, 'material');
  };
  for (const t of d.contracts.templates) checkReward(t.reward, `contracts.json ${t.id}.reward`);
  d.contracts.weeklyTrack.forEach((s, i) => checkReward(s.reward, `contracts.json weeklyTrack[${i}].reward`));

  for (const r of d.rooms.values()) {
    const levels = r.costs.length;
    r.costs.forEach((c, i) => checkCost(c, `rooms.json ${r.id}.costs[${i}]`));
    if (r.power.length !== levels) errors.push(`rooms.json ${r.id}.power: needs one entry per level (${levels})`);
    for (const [k, v] of Object.entries(r.effects)) if (v && v.length !== levels) errors.push(`rooms.json ${r.id}.effects.${k}: needs one entry per level (${levels})`);
    if (r.size[0] > d.balance.ship.segmentCols) errors.push(`rooms.json ${r.id}.size: wider than the hull (${d.balance.ship.segmentCols} columns)`);
  }
  for (const a of d.balance.ship.adjacency) {
    if (a.room !== '*') need(d.rooms, a.room, 'balance.json ship.adjacency.room', 'room');
    need(d.rooms, a.neighbour, 'balance.json ship.adjacency.neighbour', 'room');
  }
  d.balance.ship.extensionCosts.forEach((c, i) => checkCost(c, `balance.json ship.extensionCosts[${i}]`));
  for (const b of d.blueprints.values()) {
    need(d.jumpships, b.jumpship, `blueprints.json ${b.id}.jumpship`, 'jumpship');
    checkCost(b.cost, `blueprints.json ${b.id}.cost`);
  }
  checkCost(d.balance.blueprints.duplicateSalvage, 'balance.json blueprints.duplicateSalvage');
  for (const b of d.starter.blueprints) need(d.blueprints, b, 'starter.json blueprints', 'blueprint');
  for (const r of d.starter.ship.rooms) need(d.rooms, r.room, 'starter.json ship.rooms', 'room');

  const enabled = [...d.factions.values()].filter((f) => f.enabled);
  if (enabled.length === 0) errors.push('factions.json: at least one faction must be enabled');
  for (const l of d.locations.values()) {
    if (!l.factionRoster.some((id) => d.factions.get(id)?.enabled))
      errors.push(`locations.json ${l.id}: no enabled faction in its roster`);
  }

  if (errors.length) throw new DataError(`Data cross-check failed:\n  ${errors.join('\n  ')}`);
}

let cached: GameData | null = null;
/** The validated game data. Throws a DataError on the first call if any file is invalid. */
export function gameData(): GameData {
  if (!cached) cached = buildGameData(rawData);
  return cached;
}
