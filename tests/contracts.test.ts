import { expect, test } from 'vitest';
import { data, fresh, T0 } from './helpers';
import { checkContracts, claimTrackStep, contractMet, contractsFor, todaysContracts, weekKeyFor, weeklyTrack } from '../src/core/contracts';
import { squadStats } from '../src/core/squad';
import { parseSave } from '../src/state/save';
import type { Expedition } from '../src/state/types';

const DAY = '2026-12-09';

function fakeRun(s: ReturnType<typeof fresh>, over: Partial<Expedition>): Expedition {
  return {
    id: 'x', locationId: 'luna_outpost', factionId: 'brood', jumpshipUid: s.jumpships[0].uid, robotUids: [s.robots[0].uid],
    loadoutKey: '', launchedAt: T0, phase: 4, status: 'complete', threat: 90, extractReason: 'final',
    hold: { items: { cache_brood: 5 }, weapons: [], blueprints: [], signals: [] }, log: [], divertsThisWindow: 0, adapted: false,
    ...over,
  } as Expedition;
}

test('contracts are seeded by day and drawn from that day\'s map', () => {
  const s = fresh();
  const a = contractsFor(data, s, DAY);
  expect(a).toHaveLength(data.contracts.perDay);
  expect(contractsFor(data, s, DAY).map((c) => c.text)).toEqual(a.map((c) => c.text));
  expect(new Set(a.map((c) => c.id)).size).toBe(a.length);
  for (const c of a) expect(c.text).not.toMatch(/\{/);
});

test('week key is the most recent week start', () => {
  expect(weekKeyFor('2026-12-09', 1)).toBe('2026-12-07'); // Wednesday -> Monday
  expect(weekKeyFor('2026-12-07', 1)).toBe('2026-12-07');
  expect(weekKeyFor('2026-12-06', 1)).toBe('2026-11-30');
});

test('a run that meets every contract completes each once, pays and scores', () => {
  const s = fresh();
  // Force a deterministic set: every template, with the run matching faction and location.
  const exp = fakeRun(s, {});
  const list = contractsFor(data, s, DAY);
  const exps = list.map((c) => fakeRun(s, { factionId: c.faction ?? 'brood', locationId: c.location ?? 'titan_foundry' }));
  let points = 0;
  for (const e of [...exps, exp]) {
    const stats = squadStats(data, s, e.jumpshipUid, e.robotUids, e.factionId);
    stats.robots.forEach((r) => (r.elementMult = 1.5));
    stats.robots.push({ ...stats.robots[0], uid: 'y' });
    for (const d of checkContracts(data, s, e, stats, T0)) points += d.contract.template.points;
  }
  const done = todaysContracts(data, s, T0).filter((c) => c.done);
  expect(done.length).toBeGreaterThan(0);
  expect(s.contracts.points).toBe(points);
  // Second identical return doesn't pay again.
  const again = checkContracts(data, s, exps[0], squadStats(data, s, exp.jumpshipUid, exp.robotUids, exp.factionId), T0);
  expect(again.map((d) => d.contract.id)).not.toContain(done[0].id);
});

test('forced extraction fails noForced contracts', () => {
  const s = fresh();
  const tpl = data.contracts.templates.find((t) => t.noForced && !t.faction && !t.location)!;
  const c = { id: tpl.id, template: tpl, text: '' };
  const stats = squadStats(data, s, s.jumpships[0].uid, [s.robots[0].uid], 'brood');
  expect(contractMet(data, c, fakeRun(s, { extractReason: 'forced', locationId: 'titan_foundry' }), stats)).toBe(false);
});

test('weekly track: claim once points are reached, resets next week', () => {
  const s = fresh();
  s.contracts = { dayKey: DAY, done: [], weekKey: weekKeyFor(DAY, data.contracts.weekStartsOn), points: 0, claimed: [] };
  expect(() => claimTrackStep(data, s, 0, T0)).toThrow(/Needs/);
  s.contracts.points = data.contracts.weeklyTrack[0].points;
  const before = s.materials.credits ?? 0;
  claimTrackStep(data, s, 0, T0);
  expect((s.materials.credits ?? 0)).toBeGreaterThan(before);
  expect(() => claimTrackStep(data, s, 0, T0)).toThrow(/Already/);
  expect(weeklyTrack(data, s, T0).steps[0].claimed).toBe(true);
  expect(weeklyTrack(data, s, T0 + 8 * 86_400_000).points).toBe(0);
});

test('older saves without contracts still load', () => {
  const s = fresh() as any;
  delete s.contracts;
  expect(parseSave(JSON.stringify(s)).contracts.points).toBe(0);
});
