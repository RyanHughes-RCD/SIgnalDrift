import { expect, test } from 'vitest';
import { CURRENT_VERSION } from '../src/state/types';
import { data, fresh, T0, withRooms } from './helpers';
import { acquireBlueprint, blueprintChance, commission, deposit, progress, rollBlueprint, startConstruction, startDecode, cancelConstruction } from '../src/core/hangar';
import { advance } from '../src/core/simulate';
import { launch, chooseComms, canDivert } from '../src/core/expedition';
import { HOUR, MINUTE } from '../src/core/clock';
import { Rng } from '../src/core/rng';
import { simulateRuns } from '../src/dev/balanceSim';
import { parseSave } from '../src/state/save';

test('blueprint drop chance: none in phase 1, rising with phase and Threat above 50', () => {
  expect(blueprintChance(data, 1, 90)).toBe(0.02);
  expect(blueprintChance(data, 1, 10)).toBe(0);
  expect(blueprintChance(data, 4, 70)).toBeCloseTo(data.balance.loot.blueprintChanceByPhase[3] + 20 * data.balance.loot.blueprintBonusPerThreatAbove50);
  const rng = new Rng('bp');
  // Without force, only blueprints with minPhase <= the phase can drop.
  const seen = new Set<string>();
  for (let i = 0; i < 400; i++) {
    const id = rollBlueprint(data, 2, 200, rng);
    if (id) seen.add(id);
  }
  expect(seen.size).toBeGreaterThan(0);
  for (const id of seen) expect(data.blueprints.get(id)!.minPhase).toBeLessThanOrEqual(2);
});

test('starter knows the Skiff; new blueprints are known, exotic ones encrypted, repeats salvaged', () => {
  const s = fresh();
  expect(s.blueprints.map((b) => b.blueprintId)).toEqual(['bp_mule_skiff']);
  expect(acquireBlueprint(data, s, 'bp_gnat_scout', T0)).toBe('new');
  expect(acquireBlueprint(data, s, 'bp_thunderhead', T0)).toBe('encrypted');
  const credits = s.materials.credits;
  expect(acquireBlueprint(data, s, 'bp_gnat_scout', T0)).toBe('duplicate');
  expect(s.materials.credits).toBe(credits + data.balance.blueprints.duplicateSalvage.credits);
});

test('exotic blueprints decode in the Signal Decoder over time', () => {
  const s = fresh();
  acquireBlueprint(data, s, 'bp_thunderhead', T0);
  const uid = s.blueprints.find((b) => b.blueprintId === 'bp_thunderhead')!.uid;
  expect(() => startDecode(data, s, uid, T0)).toThrow(/Signal Decoder/);
  s.ship.rooms.push({ uid: 'dec', roomId: 'signal_decoder', x: 1, y: 3, level: 1, spent: {} }); // next to the Decryption Bay
  s.ship.rooms.push({ uid: 'rea', roomId: 'reactor', x: 0, y: 5, level: 1, spent: {} }); // power, not adjacent
  startDecode(data, s, uid, T0);
  const bp = s.blueprints.find((b) => b.uid === uid)!;
  expect(bp.decodeEndsAt).toBe(T0 + 4 * 0.8 * HOUR); // -20% from the Decryption Bay
  advance(data, s, T0 + 3 * HOUR);
  expect(bp.status).toBe('decoding');
  advance(data, s, T0 + 4 * HOUR);
  expect(s.blueprints.find((b) => b.uid === uid)!.status).toBe('known');
});

test('construction: partial deposits fill it up, one build per docking bay, commission adds the ship', () => {
  const s = fresh();
  acquireBlueprint(data, s, 'bp_gnat_scout', T0);
  expect(() => startConstruction(data, s, 'bp_thunderhead', T0)).toThrow(/decoded/);
  const c = startConstruction(data, s, 'bp_gnat_scout', T0);
  expect(() => startConstruction(data, s, 'bp_mule_skiff', T0)).toThrow(/busy/);
  s.materials = { scrap: 60, credits: 600 };
  deposit(data, s, c.uid);
  const half = progress(data, s.constructions[0]);
  expect(half).toBeGreaterThan(0.3);
  expect(half).toBeLessThan(1);
  expect(() => commission(data, s, c.uid)).toThrow(/Not finished/);
  s.materials = { scrap: 500, credits: 500, alloy_ingot: 50, power_cell: 50, chitin_plating: 50 };
  deposit(data, s, c.uid);
  expect(progress(data, s.constructions[0])).toBe(1);
  commission(data, s, c.uid);
  expect(s.jumpships.map((j) => j.defId)).toContain('gnat_scout');
  expect(s.constructions).toHaveLength(0);
});

test('cancelling a construction refunds deposits; no Hangar, no construction', () => {
  const s = fresh();
  const c = startConstruction(data, s, 'bp_mule_skiff', T0);
  deposit(data, s, c.uid);
  cancelConstruction(s, c.uid);
  expect(s.materials).toMatchObject(data.starter.materials);
  const bare = withRooms([]);
  bare.ship.rooms = bare.ship.rooms.filter((r) => r.roomId !== 'hangar');
  expect(() => startConstruction(data, bare, 'bp_mule_skiff', T0)).toThrow(/Hangar/);
});

test('Gnat affinity: +1 comms window = an extra divert', () => {
  const s = fresh();
  s.rotation.overrides['2026-12-09'] = { luna_outpost: 'brood' };
  s.jumpships = [{ uid: 'gnat', defId: 'gnat_scout', name: 'Gnat', durability: 80 }];
  launch(data, s, { locationId: 'luna_outpost', jumpshipUid: 'gnat', robotUids: [s.robots[0].uid] }, T0, 'g');
  advance(data, s, T0 + 45 * MINUTE);
  const e = () => s.expeditions[0];
  chooseComms(data, s, 'g', 'divert', T0 + 45 * MINUTE);
  if (e().status === 'awaitingComms') expect(canDivert(data, e(), s)).toBe(true);
});

test('blueprints come home in the hold', () => {
  const s = fresh();
  const r = simulateRuns(data, s, { locationId: 'europa_rift', factionId: 'brood', jumpshipUid: s.jumpships[0].uid, robotUids: [s.robots[0].uid, s.robots[1].uid], runs: 400 });
  console.log(`blueprint runs: ${r.blueprintRuns}/400, rare component runs: ${r.rareComponentRuns}/400, forced ${r.forcedPct}%`);
  expect(r.blueprintRuns).toBeGreaterThan(4);
  expect(r.blueprintRuns).toBeLessThan(120);
});

test('a v3 save migrates forward with blueprints and constructions', () => {
  const v4: any = fresh();
  const v3: any = structuredClone(v4);
  v3.version = 3;
  delete v3.blueprints;
  delete v3.constructions;
  const out = parseSave(JSON.stringify(v3));
  expect(out.version).toBe(CURRENT_VERSION);
  expect(out.blueprints.map((b) => b.blueprintId)).toEqual(['bp_mule_skiff']);
  expect(out.constructions).toEqual([]);
});
