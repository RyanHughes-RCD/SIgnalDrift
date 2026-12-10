import { expect, test } from 'vitest';
import { CURRENT_VERSION } from '../src/state/types';
import { data, fresh } from './helpers';
import { parseSave, exportSave } from '../src/state/save';
import { migrate, migrations } from '../src/state/migrations';
import { resumeClock, gameNow, setMultiplier } from '../src/core/clock';

test('export then import round-trips', () => {
  const s = fresh();
  expect(parseSave(exportSave(s))).toEqual(s);
});

test('import rejects junk with a readable message', () => {
  expect(() => parseSave('not json')).toThrow(/not valid JSON/);
  expect(() => parseSave('{"version":1}')).toThrow(/Save is invalid/);
  expect(() => parseSave('{"version":99}')).toThrow(/newer version/);
});

test('a v1 save migrates to the current version with perks, pity, signals, a starter ship and blueprints', () => {
  const v2 = fresh();
  const v1: any = structuredClone(v2);
  v1.version = 1;
  delete v1.pity; delete v1.signals; delete v1.gachaPulls; delete v1.ship; delete v1.blueprints; delete v1.constructions;
  v1.weapons = v1.weapons.map(({ perks, ...w }: any) => w);
  const out = parseSave(JSON.stringify(v1));
  expect(out.version).toBe(CURRENT_VERSION);
  expect(out.ship.rooms.map((r) => r.roomId).sort()).toEqual(['bridge', 'decryption_bay', 'hangar']);
  expect(out.pity).toEqual({});
  expect(out.weapons.every((w) => w.perks.length >= 2)).toBe(true);
});

test('migrations run in order', () => {
  const last = CURRENT_VERSION - 1;
  const saved = migrations[last];
  migrations[last] = (s) => ({ ...s, version: CURRENT_VERSION, migrated: true });
  expect(migrate({ version: last }, data)).toEqual({ version: CURRENT_VERSION, migrated: true });
  migrations[last] = saved;
});

test('offline time counts at 1x; multiplier changes do not jump time', () => {
  const c = resumeClock(1000, 5000, 600, 65_000);
  expect(gameNow(c, 65_000)).toBe(61_000);
  expect(gameNow(c, 66_000)).toBe(61_000 + 600_000);
  const c2 = setMultiplier(c, 1, 66_000);
  expect(gameNow(c2, 66_000)).toBe(gameNow(c, 66_000));
});
