import { expect, test } from 'vitest';
import { data, fresh, T0 } from './helpers';
import { launch, chooseComms, launchProblems, nextEncounterAt } from '../src/core/expedition';
import { findChips } from '../src/core/loot';
import { advance } from '../src/core/simulate';
import { MINUTE, HOUR } from '../src/core/clock';

function setup() {
  const s = fresh();
  s.rotation.overrides['2026-12-09'] = { luna_outpost: 'brood' };
  const req = { locationId: 'luna_outpost', jumpshipUid: s.jumpships[0].uid, robotUids: [s.robots[0].uid, s.robots[1].uid] };
  return { s, req };
}

test('a phase resolves into a comms window with loot and threat', () => {
  const { s, req } = setup();
  const exp = launch(data, s, req, T0, 'e1');
  expect(exp.factionId).toBe('brood');
  advance(data, s, T0 + 44 * MINUTE);
  expect(s.expeditions[0].status).toBe('inPhase');
  advance(data, s, T0 + 45 * MINUTE);
  const e = s.expeditions[0];
  expect(e.status).toBe('awaitingComms');
  expect(e.threat).toBeGreaterThan(0);
  expect(Object.keys(e.hold.items).length).toBeGreaterThan(0);
});

test('busy robots and ships cannot launch twice; seat limit applies', () => {
  const { s, req } = setup();
  launch(data, s, req, T0, 'e1');
  expect(launchProblems(data, s, req).length).toBeGreaterThan(0);
  const s2 = fresh();
  const tooMany = { locationId: 'luna_outpost', jumpshipUid: s2.jumpships[0].uid, robotUids: s2.robots.map((r) => r.uid) };
  expect(launchProblems(data, s2, tooMany).join(' ')).toMatch(/seats/);
});

test('extract returns home after 15 minutes and unloads the hold', () => {
  const { s, req } = setup();
  launch(data, s, req, T0, 'e1');
  advance(data, s, T0 + 45 * MINUTE);
  const before = s.materials.credits ?? 0;
  const held = s.expeditions[0].hold.items.credits ?? 0;
  chooseComms(data, s, 'e1', 'extract', T0 + 46 * MINUTE);
  advance(data, s, T0 + 60 * MINUTE);
  expect(s.expeditions).toHaveLength(1);
  advance(data, s, T0 + 61 * MINUTE);
  expect(s.expeditions).toHaveLength(0);
  expect(s.reports[0].id).toBe('e1');
  expect(s.materials.credits).toBe(before + held);
  expect(s.robots[0].history[0].expeditionId).toBe('e1');
});

test('unanswered comms window auto-extracts after 6 hours', () => {
  const { s, req } = setup();
  launch(data, s, req, T0, 'e1');
  advance(data, s, T0 + 45 * MINUTE + 6 * HOUR);
  expect(s.expeditions[0].status).toBe('returning');
  expect(s.expeditions[0].extractReason).toBe('timeout');
});

test('offline catch-up gives the same result as ticking live', () => {
  const a = setup();
  const b = structuredClone(a);
  launch(data, a.s, a.req, T0, 'e1');
  launch(data, b.s, b.req, T0, 'e1');
  // a: one big jump (app closed for 8 hours)
  advance(data, a.s, T0 + 8 * HOUR);
  // b: ticking every 30 seconds
  for (let t = T0; t <= T0 + 8 * HOUR; t += 30_000) advance(data, b.s, t);
  advance(data, b.s, T0 + 8 * HOUR);
  expect(a.s.reports).toEqual(b.s.reports);
  expect(a.s.materials).toEqual(b.s.materials);
  expect(a.s.robots).toEqual(b.s.robots);
});

test('threat at the limit forces extraction and loses part of the hold', () => {
  const { s, req } = setup();
  launch(data, s, req, T0, 'e1');
  advance(data, s, T0 + 45 * MINUTE);
  chooseComms(data, s, 'e1', 'push', T0 + 45 * MINUTE);
  s.expeditions[0].threat = 99.9;
  // Threat is checked every encounter, so the squad is pulled out at the first one.
  advance(data, s, T0 + 50 * MINUTE);
  const e = s.expeditions[0];
  expect(e.status).toBe('returning');
  expect(e.extractReason).toBe('forced');
  expect(e.lostOnForced).toBeDefined();
  expect(s.jumpships[0].durability).toBeLessThan(60);
});

test('divert is limited to one per comms window', () => {
  const { s, req } = setup();
  launch(data, s, req, T0, 'e1');
  advance(data, s, T0 + 45 * MINUTE);
  chooseComms(data, s, 'e1', 'divert', T0 + 46 * MINUTE);
  const e = s.expeditions[0];
  if (e.status === 'awaitingComms') expect(() => chooseComms(data, s, 'e1', 'divert', T0 + 47 * MINUTE)).toThrow();
});

test('a phase is a series of 5-minute encounters, each logged with its finds', () => {
  const { s, req } = setup();
  launch(data, s, req, T0, 'e1');
  const n = 45 / data.balance.expedition.encounterMinutes;
  expect(s.expeditions[0].encountersInPhase).toBe(n);
  expect(nextEncounterAt(s.expeditions[0])).toBe(T0 + 5 * MINUTE);
  const before = s.expeditions[0].log.length;
  advance(data, s, T0 + 5 * MINUTE);
  expect(s.expeditions[0].encounter).toBe(1);
  expect(s.expeditions[0].log.length).toBeGreaterThan(before);
  advance(data, s, T0 + 20 * MINUTE);
  expect(s.expeditions[0].encounter).toBe(4);
  expect(s.expeditions[0].threat).toBeGreaterThan(0);
  advance(data, s, T0 + 45 * MINUTE);
  const e = s.expeditions[0];
  expect(e.status).toBe('awaitingComms');
  // One encounter line per encounter, and everything found is in the log.
  const encounterLines = e.log.filter((l) => l.at > T0 && l.at < T0 + 45 * MINUTE);
  expect(encounterLines.length).toBeGreaterThanOrEqual(n - 1);
  const logged: Record<string, number> = {};
  for (const l of e.log) for (const [id, q] of Object.entries(l.finds?.items ?? {})) logged[id] = (logged[id] ?? 0) + q;
  expect(logged).toEqual(e.hold.items);
});

test('rare finds show as "?" until the squad is home', () => {
  const find = { items: { scrap: 4, cache_brood: 1 }, weapons: ['hive_needler', 'spitter_carbine'], blueprints: ['bp_gnat_scout'], signals: [] };
  const out = findChips(data, find, false);
  expect(out.filter((c) => !c.hidden).map((c) => c.label)).toEqual(['4 Scrap', 'Spitter Carbine']);
  expect(out.filter((c) => c.hidden)).toHaveLength(3);
  expect(findChips(data, find, true).every((c) => !c.hidden)).toBe(true);
});

test('a flight plan pushes through its phases before the first comms window', () => {
  const { s, req } = setup();
  const exp = launch(data, s, { ...req, phases: 2 }, T0, 'e1');
  expect(exp.plannedPhases).toBe(2);
  advance(data, s, T0 + 45 * MINUTE);
  const e = s.expeditions[0];
  // Either still in the field on phase 2, or Threat/a wipe ended it early.
  if (e.status === 'inPhase') expect(e.phase).toBe(2);
  else expect(['returning', 'complete']).toContain(e.status);
  expect(e.status).not.toBe('awaitingComms');
});

test('flight plan length is validated', () => {
  const { s, req } = setup();
  expect(launchProblems(data, s, { ...req, phases: 0 }).join(' ')).toMatch(/phases/);
  expect(launchProblems(data, s, { ...req, phases: data.balance.expedition.maxPhases + 1 }).join(' ')).toMatch(/phases/);
  expect(launchProblems(data, s, { ...req, phases: 3 })).toEqual([]);
});
