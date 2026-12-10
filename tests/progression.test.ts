import { expect, test } from 'vitest';
import { data, fresh } from './helpers';
import { ascendCost, ascendRobot, checkTraits, traitProgress } from '../src/core/engineering';
import { squadStats } from '../src/core/squad';
import { parseSave } from '../src/state/save';

test('new chassis and traits load and are enabled', () => {
  expect(data.chassis.size).toBeGreaterThanOrEqual(6);
  for (const id of ['warden', 'spectre', 'breacher']) expect(data.chassis.has(id)).toBe(true);
  expect([...data.traits.values()].filter((t) => t.enabled).length).toBeGreaterThanOrEqual(15);
});

test('runsVsFaction counts runs against that faction', () => {
  const s = fresh();
  const r = s.robots[0];
  const t = data.traits.get('concord_breaker')!;
  const facts = { factionId: 'concord', threat: 10, fullHold: false, lastStanding: false, element: null };
  let earned: string[] = [];
  for (let i = 0; i < 10; i++) earned = checkTraits(data, r, facts);
  expect(traitProgress(r, t.id, t.earn)).toEqual([10, 10]);
  expect(earned).toContain('concord_breaker');
  checkTraits(data, r, { ...facts, factionId: 'brood' });
  expect(r.counters.vs_brood).toBe(1);
});

test('totalRuns, forcedExtractions and levelReached read existing counters', () => {
  const r = fresh().robots[0];
  r.counters.runs = 25;
  r.counters.forcedExtractions = 3;
  r.level = 10;
  const got = checkTraits(data, r, { factionId: 'brood', threat: 0, fullHold: false, lastStanding: false, element: null });
  expect(got).toEqual(expect.arrayContaining(['veteran', 'scorched_hull', 'ace']));
});

test('ascension needs max level, costs materials, resets level and adds power', () => {
  const s = fresh();
  const r = s.robots[0];
  expect(ascendCost(data, r)).toBeNull();
  expect(() => ascendRobot(data, s, r.uid, new Set())).toThrow(/level/);
  r.level = data.balance.robots.maxLevel;
  const before = squadStats(data, s, s.jumpships[0].uid, [r.uid], 'brood').power;
  s.materials = { scrap: 99999, credits: 99999, logic_core: 999, brood_resin: 999, concord_prime_core: 9 };
  expect(() => ascendRobot(data, s, r.uid, new Set([r.uid]))).toThrow(/run/);
  ascendRobot(data, s, r.uid, new Set());
  expect(r.rank).toBe(1);
  expect(r.level).toBe(1);
  r.level = data.balance.robots.maxLevel;
  const after = squadStats(data, s, s.jumpships[0].uid, [r.uid], 'brood').power;
  expect(after / before).toBeCloseTo(1 + data.balance.robots.ascension.powerPerRank);
});

test('older robots without rank still load', () => {
  const s = fresh() as any;
  delete s.robots[0].rank;
  expect(parseSave(JSON.stringify(s)).robots[0].rank).toBe(0);
});
