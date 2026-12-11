import { expect, test } from 'vitest';
import { data, fresh, T0, withRooms } from './helpers';
import { buildRoom, canPlace, demolishRoom, extendHull, extensionCost, moveRoom, shipEffects, upgradeRoom, gridSize } from '../src/core/ship';
import { launch, launchProblems } from '../src/core/expedition';
import { robotRepairCost } from '../src/core/maintenance';
import { setHp } from '../src/core/droids';
import { startRepair } from '../src/core/engineering';
import { activeBanners } from '../src/core/gacha';
import { advance } from '../src/core/simulate';
import { HOUR } from '../src/core/clock';

test('new game: two segments with the Bridge, Hangar and Decryption Bay, all powered', () => {
  const s = fresh();
  expect(gridSize(data, s)).toEqual({ cols: 2, rows: 6 });
  expect(s.ship.rooms.map((r) => r.roomId).sort()).toEqual(['bridge', 'decryption_bay', 'hangar']);
  expect(canPlace(data, s, 'reactor', 0, 0)).toBe(false);
  expect(canPlace(data, s, 'reactor', 1, 3)).toBe(true);
  expect(canPlace(data, s, 'reactor', 0, 6)).toBe(false); // off the hull
  expect(shipEffects(data, s).powerEfficiency).toBe(1);
});

test('hull extension adds 2x3 slots and costs more each time', () => {
  const s = fresh();
  s.materials = { scrap: 10_000, credits: 50_000, chitin_plating: 500, alloy_ingot: 500, acid_gland: 500, power_cell: 500, brood_resin: 500, logic_core: 500 };
  const first = extensionCost(data, s)!;
  extendHull(data, s);
  expect(first.scrap).toBe(data.balance.ship.extensionCosts[0].scrap);
  expect(gridSize(data, s).rows).toBe(9);
  expect(extensionCost(data, s)!.scrap).toBeGreaterThan(first.scrap);
  expect(canPlace(data, s, 'engineering_bay', 0, 6)).toBe(true);
  expect(canPlace(data, s, 'engineering_bay', 1, 6)).toBe(false); // 2 wide
});

test('build, move, upgrade and demolish (50% refund); unique rooms stay unique', () => {
  const s = withRooms([]);
  s.materials = { scrap: 5000, credits: 20000, power_cell: 100, logic_core: 100 };
  const r = buildRoom(data, s, 'reactor', 0, 3);
  expect(s.materials.scrap).toBe(5000 - 80);
  expect(() => buildRoom(data, s, 'reactor', 0, 3)).toThrow(/fit/);
  expect(() => buildRoom(data, s, 'bridge', 0, 4)).toThrow(/only have one/);
  moveRoom(data, s, r.uid, 1, 5);
  expect(s.ship.rooms.find((x) => x.uid === r.uid)).toMatchObject({ x: 1, y: 5 });
  upgradeRoom(data, s, r.uid);
  const scrapBefore = s.materials.scrap;
  demolishRoom(data, s, r.uid);
  expect(s.materials.scrap).toBe(scrapBefore + Math.floor((80 + 160) * 0.5));
});

test('power: draw above supply lowers efficiency; reactors fix it and boost neighbours', () => {
  const s = withRooms([{ room: 'engineering_bay', x: 0, y: 3 }, { room: 'decryption_bay', x: 0, y: 4 }, { room: 'cargo_hold', x: 1, y: 4 }]);
  const low = shipEffects(data, s);
  expect(low.draw).toBeGreaterThan(low.supply);
  expect(low.powerEfficiency).toBeLessThan(1);
  s.ship.rooms.push({ uid: 'r1', roomId: 'reactor', x: 0, y: 5, level: 1, spent: {} });
  const ok = shipEffects(data, s);
  expect(ok.powerEfficiency).toBe(1);
  const bay = ok.rooms.find((r) => r.room.roomId === 'decryption_bay')!;
  expect(bay.efficiency).toBeCloseTo(1.1); // reactor directly below
});

test('adjacency: Engineering next to Hangar cuts repair cost by 25%', () => {
  const far = withRooms([{ room: 'engineering_bay', x: 0, y: 4 }, { room: 'reactor', x: 0, y: 5 }]);
  const near = withRooms([{ room: 'engineering_bay', x: 0, y: 3 }, { room: 'reactor', x: 0, y: 5 }]);
  for (const s of [far, near]) { s.robots[0].hpAt = undefined; setHp(data, s.robots[0], 30); }
  const cFar = robotRepairCost(data, far, far.robots[0].uid, T0)!;
  const cNear = robotRepairCost(data, near, near.robots[0].uid, T0)!;
  expect(cNear.credits).toBe(Math.ceil(cFar.credits * 0.75));
});

test('robot repairs need an Engineering Bay', () => {
  const s = withRooms([]);
  setHp(data, s.robots[0], 30);
  expect(() => startRepair(data, s, s.robots[0].uid, T0)).toThrow(/Engineering Bay/);
});

test('docking bays cap concurrent expeditions; no Bridge means no launch', () => {
  const s = fresh();
  s.rotation.overrides['2026-12-09'] = { luna_outpost: 'brood' };
  s.jumpships.push({ uid: 'ship2', defId: 'mule_skiff', name: 'Second', durability: 100 });
  launch(data, s, { locationId: 'luna_outpost', jumpshipUid: s.jumpships[0].uid, robotUids: [s.robots[0].uid] }, T0, 'a');
  expect(launchProblems(data, s, { locationId: 'luna_outpost', jumpshipUid: 'ship2', robotUids: [s.robots[1].uid] }).join(' ')).toMatch(/docking bay/);
  s.ship.rooms.find((r) => r.roomId === 'hangar')!.level = 2;
  expect(launchProblems(data, s, { locationId: 'luna_outpost', jumpshipUid: 'ship2', robotUids: [s.robots[1].uid] })).toEqual([]);
  s.ship.rooms = s.ship.rooms.filter((r) => r.roomId !== 'bridge');
  expect(launchProblems(data, s, { locationId: 'luna_outpost', jumpshipUid: 'ship2', robotUids: [s.robots[1].uid] }).join(' ')).toMatch(/Bridge/);
});

test("can't demolish the Hangar while its squads are out", () => {
  const s = fresh();
  s.rotation.overrides['2026-12-09'] = { luna_outpost: 'brood' };
  launch(data, s, { locationId: 'luna_outpost', jumpshipUid: s.jumpships[0].uid, robotUids: [s.robots[0].uid] }, T0, 'a');
  expect(() => demolishRoom(data, s, s.ship.rooms.find((r) => r.roomId === 'hangar')!.uid)).toThrow(/docked/);
});

test('Decryption Bay upgrades lower the standard banner cost', () => {
  const s = withRooms([{ room: 'decryption_bay', x: 0, y: 3 }, { room: 'reactor', x: 1, y: 3 }]);
  const std = () => activeBanners(data, s, T0).find((b) => b.id === 'standard')!.cachesPerPull;
  expect(std()).toBe(2);
  s.ship.rooms.find((r) => r.roomId === 'decryption_bay')!.level = 3;
  s.ship.rooms.find((r) => r.roomId === 'reactor')!.level = 3;
  expect(std()).toBe(1);
});

test('materials above the storage cap are lost on return; Cargo Holds raise the cap', () => {
  const s = fresh();
  s.rotation.overrides['2026-12-09'] = { luna_outpost: 'brood' };
  s.materials.scrap = 299;
  launch(data, s, { locationId: 'luna_outpost', jumpshipUid: s.jumpships[0].uid, robotUids: [s.robots[0].uid] }, T0, 'a');
  advance(data, s, T0 + 10 * HOUR);
  expect(s.materials.scrap).toBeLessThanOrEqual(300);
  expect(shipEffects(data, withRooms([{ room: 'cargo_hold', x: 0, y: 3 }])).storageCap).toBeGreaterThan(300);
});
