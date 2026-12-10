import { expect, test } from 'vitest';
import { data, fresh, T0, withRooms } from './helpers';
import { contestedNodes, nextPulse, rotationFor, rotationForState, staticPool } from '../src/core/rotation';
import { inRange, jumpTo, staticRewardMods, systemsInRange, tryClearNode } from '../src/core/starMap';
import { launch, launchProblems } from '../src/core/expedition';
import { squadStats } from '../src/core/squad';
import { parseSave } from '../src/state/save';
import type { Expedition } from '../src/state/types';

const DAY = '2026-12-09';
const S = data.balance.static;

test('launch range follows the mothership and the Bridge level', () => {
  const s = fresh();
  expect([...systemsInRange(data, s)]).toEqual(['Sol']);
  expect(inRange(data, s, 'luna_outpost')).toBe(true);
  expect(inRange(data, s, 'tollgate_ring')).toBe(false);
  const req = { locationId: 'tollgate_ring', jumpshipUid: s.jumpships[0].uid, robotUids: [s.robots[0].uid] };
  expect(launchProblems(data, s, req).join(' ')).toMatch(/jump range/);
  s.materials = { ...s.materials, credits: 5000, power_cell: 50 };
  jumpTo(data, s, 'Cindra');
  expect(inRange(data, s, 'tollgate_ring')).toBe(true);
  expect(inRange(data, s, 'luna_outpost')).toBe(false);
  s.ship.rooms.find((r) => r.roomId === 'bridge')!.level = 2;
  expect(systemsInRange(data, s).size).toBe(2);
});

test('the Static: a few nodes contested, its faction only on contested nodes', () => {
  const nodes = contestedNodes(data, 'test', {}, DAY);
  expect(nodes.length).toBeGreaterThan(0);
  expect(nodes.length).toBeLessThanOrEqual(S.activePulses);
  for (const n of nodes) expect(staticPool(data)).toContain(n);
  for (let d = 0; d < 30; d++) {
    const key = new Date(Date.UTC(2026, 11, 1 + d)).toISOString().slice(0, 10);
    const contested = new Set(contestedNodes(data, 'test', {}, key));
    const rot = rotationFor(data, 'test', {}, key, {});
    for (const [loc, f] of Object.entries(rot)) {
      if (contested.has(loc)) expect(f).toBe(S.faction);
      else expect(f, `${key} ${loc}`).not.toBe(S.faction);
    }
  }
  const p = nextPulse(data, 'test', DAY);
  expect(p.dayKey > DAY).toBe(true);
});

test('clearing a node removes it until the next pulse lands there, and grants an upgrade', () => {
  const s = fresh();
  const node = contestedNodes(data, s.rotation.seedSalt, s.starMap.clearedAt, DAY)[0];
  const exp = { contested: true, extractReason: 'player', phase: S.clearMinPhase, locationId: node } as Expedition;
  expect(tryClearNode(data, s, { ...exp, phase: S.clearMinPhase - 1 } as Expedition, T0)).toBeNull();
  expect(tryClearNode(data, s, { ...exp, extractReason: 'forced' } as Expedition, T0)).toBeNull();
  const r = tryClearNode(data, s, exp, T0)!;
  expect(r.label).toBe(S.rewards[0].label);
  expect(contestedNodes(data, s.rotation.seedSalt, s.starMap.clearedAt, DAY)).not.toContain(node);
  expect(rotationForState(data, s, DAY)[node]).not.toBe(S.faction);
  expect(staticRewardMods(data, s)).toEqual(S.rewards[0].modifiers);
  expect(tryClearNode(data, s, exp, T0)).toBeNull(); // already cleared
});

test('runs at contested nodes are flagged and harder, with a Sensor Array loot bonus', () => {
  const s = withRooms([{ room: 'sensor_array', x: 0, y: 3 }]);
  const node = contestedNodes(data, s.rotation.seedSalt, {}, DAY)[0];
  s.starMap.system = data.locations.get(node)!.system;
  const req = { locationId: node, jumpshipUid: s.jumpships[0].uid, robotUids: [s.robots[0].uid] };
  const exp = launch(data, s, req, T0, 'e1');
  expect(exp.contested).toBe(true);
  expect(exp.factionId).toBe(S.faction);
  const plain = squadStats(data, s, req.jumpshipUid, req.robotUids, S.faction);
  const hard = squadStats(data, s, req.jumpshipUid, req.robotUids, S.faction, { contested: true });
  const sensor = data.rooms.get('sensor_array')!.effects.contestedLoot![0];
  expect(hard.lootMult).toBeCloseTo(plain.lootMult * 1.4 * sensor);
  expect(hard.power).toBeLessThan(plain.power);
});

test('older saves without starMap load in the start system', () => {
  const s = fresh() as any;
  delete s.starMap;
  const p = parseSave(JSON.stringify(s));
  expect(p.starMap.cleared).toBe(0);
  expect([...systemsInRange(data, p)]).toEqual([data.balance.starMap.startSystem]);
});
