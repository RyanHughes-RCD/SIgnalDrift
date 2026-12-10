import { expect, test } from 'vitest';
import { data, fresh, T0 } from './helpers';
import { incursionFor, rotationFor } from '../src/core/rotation';
import { activeBanners, pull } from '../src/core/gacha';
import { launch } from '../src/core/expedition';
import { squadStats } from '../src/core/squad';

const DAY = '2026-12-09';

test('the Incursion is fixed for a week and takes over its locations', () => {
  const a = incursionFor(data, 'test', DAY)!;
  expect(incursionFor(data, 'test', '2026-12-13')).toEqual(a); // same week (Mon 7th - Sun 13th)
  expect(a.locations.length).toBe(Math.min(data.balance.incursion.locations, a.locations.length));
  expect(a.locations.length).toBeGreaterThan(0);
  const rot = rotationFor(data, 'test', {}, DAY);
  for (const l of a.locations) {
    expect(rot[l]).toBe(a.factionId);
    expect(data.locations.get(l)!.factionRoster).toContain(a.factionId);
  }
  // Over a few months more than one faction gets a turn.
  const seen = new Set<string>();
  for (let w = 0; w < 20; w++) seen.add(incursionFor(data, 'test', new Date(Date.UTC(2026, 0, 5 + w * 7)).toISOString().slice(0, 10))!.factionId);
  expect(seen.size).toBeGreaterThan(1);
});

test('runs against the Incursion faction get its modifiers', () => {
  const s = fresh();
  const inc = incursionFor(data, s.rotation.seedSalt, DAY)!;
  s.starMap.system = data.locations.get(inc.locations[0])!.system;
  const req = { locationId: inc.locations[0], jumpshipUid: s.jumpships[0].uid, robotUids: [s.robots[0].uid] };
  const exp = launch(data, s, req, T0, 'e1');
  expect(exp.factionId).toBe(inc.factionId);
  expect(exp.incursion).toBe(true);
  const plain = squadStats(data, s, req.jumpshipUid, req.robotUids, inc.factionId);
  const boosted = squadStats(data, s, req.jumpshipUid, req.robotUids, inc.factionId, { incursion: true });
  expect(boosted.lootMult).toBeCloseTo(plain.lootMult * 1.5);
  expect(boosted.power).toBeLessThan(plain.power);
});

test('the Incursion banner costs its faction caches and has lower legendary pity', () => {
  const s = fresh();
  const inc = incursionFor(data, s.rotation.seedSalt, DAY)!;
  const b = activeBanners(data, s, T0).find((x) => x.id === 'incursion')!;
  expect(b.factionId).toBe(inc.factionId);
  expect(b.cachesPerPull).toBe(data.balance.incursion.banner.cachesPerPull);
  const cache = b.accepts[0];
  s.materials[cache] = 200;
  const res = pull(data, s, 'incursion', data.balance.incursion.banner.legendaryHard, T0);
  expect(res.some((r) => r.rarity === 'legendary' || r.rarity === 'exotic')).toBe(true);
  expect(s.materials[cache]).toBe(200 - 2 * data.balance.incursion.banner.legendaryHard);
});
