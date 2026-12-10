import { expect, test } from 'vitest';
import { data, fresh, T0, withRooms } from './helpers';
import { simulateGacha, rollRarity, emptyPity, activeBanners, pull, affordablePulls, exoticChance } from '../src/core/gacha';
import { Rng } from '../src/core/rng';
import { rollPerks, masterwork, rerollPerk, shardWeapon } from '../src/core/weapons';
import { squadStats } from '../src/core/squad';
import { synergyPips } from '../src/core/synergy';

test('10,000 pulls land near the base rates, with pity on top', () => {
  const r = simulateGacha(data, 'brood', 10_000, 'rates');
  expect(r.pct.common).toBeGreaterThan(52);
  expect(r.pct.common).toBeLessThan(62);
  expect(r.pct.rare).toBeGreaterThan(25);
  expect(r.pct.rare).toBeLessThan(33);
  expect(r.maxPullsToLegendary).toBeLessThanOrEqual(40);
  expect(r.maxPullsToExotic).toBeLessThanOrEqual(90);
  expect(r.featuredPctOfLegendaryPlus).toBeGreaterThan(45);
  expect(r.featuredPctOfLegendaryPlus).toBeLessThan(55);
});

test('hard pity: legendary on pull 40 and exotic on pull 90', () => {
  const rng = new Rng('x');
  expect(rollRarity(data, { sinceLegendary: 39, sinceExotic: 39, pulls: 39 }, rng)).toMatch(/legendary|exotic/);
  expect(rollRarity(data, { sinceLegendary: 0, sinceExotic: 89, pulls: 89 }, rng)).toBe('exotic');
  expect(exoticChance(data, { ...emptyPity(), sinceExotic: 69 })).toBeCloseTo(0.065);
  expect(exoticChance(data, emptyPity())).toBeCloseTo(0.015);
});

test('banners follow the rotation; faction caches pay 1, standard pays 2', () => {
  const s = fresh();
  const rot: Record<string, string> = {};
  for (const l of data.locations.values()) rot[l.id] = l.factionRoster.includes('brood') ? 'brood' : 'concord';
  rot.titan_foundry = 'concord';
  s.rotation.overrides['2026-12-09'] = rot;
  s.materials.cache_brood = 3;
  const banners = activeBanners(data, s, T0);
  expect(banners.map((b) => b.id).filter((id) => id !== 'incursion').sort()).toEqual(['brood', 'concord', 'standard']);
  expect(affordablePulls(s, banners.find((b) => b.id === 'brood')!)).toBe(3);
  expect(affordablePulls(s, banners.find((b) => b.id === 'standard')!)).toBe(1);
  expect(affordablePulls(s, banners.find((b) => b.id === 'concord')!)).toBe(0);
});

test('decrypting needs a Weapon Decryption Bay', () => {
  const s = withRooms([]);
  s.materials.cache_brood = 5;
  s.rotation.overrides['2026-12-09'] = { luna_outpost: 'brood' };
  expect(() => pull(data, s, 'brood', 1, T0)).toThrow(/Decryption Bay/);
});

test('a 10-pull spends caches, guarantees a rare, tracks pity and keeps duplicates', () => {
  const s = withRooms([{ room: 'decryption_bay', x: 0, y: 3 }, { room: 'reactor', x: 1, y: 3 }]);
  s.rotation.overrides['2026-12-09'] = { luna_outpost: 'brood' };
  s.materials.cache_brood = 30;
  const weaponsBefore = s.weapons.length;
  const res = pull(data, s, 'brood', 10, T0);
  expect(res).toHaveLength(10);
  expect(s.materials.cache_brood).toBe(20);
  expect(res.some((r) => r.rarity !== 'common')).toBe(true);
  expect(s.pity.brood.pulls).toBe(10);
  const signals = res.filter((r) => r.outcome === 'signal').length;
  expect(s.weapons.length - weaponsBefore + signals).toBe(10);
  expect(res.some((r) => r.copies > 1)).toBe(true); // starter commons come back as copies
  expect(() => pull(data, s, 'brood', 30, T0)).toThrow(/Need/);
});

test('perk slots by rarity; exotics get their intrinsic perk first', () => {
  const rng = new Rng('p');
  expect(rollPerks(data, 'static_lance', rng)).toHaveLength(2);
  expect(rollPerks(data, 'stormcaller', rng)).toHaveLength(3);
  const ex = rollPerks(data, 'skyfracture', rng);
  expect(ex[0]).toBe('chain_surge');
  expect(ex).toHaveLength(3);
  expect(new Set(ex).size).toBe(3);
});

test('masterwork spends shards and raises power; reroll swaps a perk', () => {
  const s = fresh();
  s.weapons.forEach((w) => (w.perks = []));
  const robot = s.robots[0];
  const before = squadStats(data, s, s.jumpships[0].uid, [robot.uid], 'brood').power;
  s.materials.masterwork_shard = 3;
  masterwork(data, s, robot.weaponUid!);
  expect(s.materials.masterwork_shard).toBe(0);
  expect(squadStats(data, s, s.jumpships[0].uid, [robot.uid], 'brood').power).toBeGreaterThan(before);
  const w = s.weapons.find((x) => x.uid === robot.weaponUid)!;
  w.perks = ['overcharge', 'deep_pockets'];
  s.materials.reroll_token = 1;
  rerollPerk(data, s, w.uid, 0);
  expect(w.perks[0]).not.toBe('overcharge');
  expect(w.perks[1]).toBe('deep_pockets');
});

test('weakness perks only apply against a weak target', () => {
  const s = fresh();
  const robot = s.robots[0]; // Static Lance (Arc)
  const w = s.weapons.find((x) => x.uid === robot.weaponUid)!;
  w.perks = [];
  const plainBrood = squadStats(data, s, s.jumpships[0].uid, [robot.uid], 'brood').power;
  const plainConcord = squadStats(data, s, s.jumpships[0].uid, [robot.uid], 'concord').power;
  w.perks = ['exploit'];
  expect(squadStats(data, s, s.jumpships[0].uid, [robot.uid], 'brood').power).toBeCloseTo(plainBrood * 1.2);
  expect(squadStats(data, s, s.jumpships[0].uid, [robot.uid], 'concord').power).toBeCloseTo(plainConcord);
});

test('synergy pips light for element and perks', () => {
  const s = fresh();
  const robot = s.robots[0];
  s.weapons.find((x) => x.uid === robot.weaponUid)!.perks = ['brood_hunter'];
  const pips = synergyPips(data, s, s.jumpships[0].uid, [robot.uid], 'brood');
  expect(pips.find((p) => p.id === 'element')!.lit).toBe(true);
  expect(pips.find((p) => p.id === 'perks')!.lit).toBe(true);
  expect(pips.find((p) => p.id === 'jumpship')!.lit).toBe(false);
  expect(pips.find((p) => p.id === 'traits')!.lit).toBe(false);
});

test('sharding a weapon pays out its rarity yield and unequips an idle holder', () => {
  const s = fresh();
  const robot = s.robots[0];
  const uid = robot.weaponUid!;
  shardWeapon(data, s, uid);
  expect(s.weapons.some((w) => w.uid === uid)).toBe(false);
  expect(robot.weaponUid).toBeNull();
  expect(s.materials.masterwork_shard).toBe(1);
});
