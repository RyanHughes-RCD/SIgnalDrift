import { expect, test } from 'vitest';
import { fresh } from './helpers';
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

test('migrations run in order', () => {
  migrations[0] = (s) => ({ ...s, version: 1, migrated: true });
  expect(migrate({ version: 0 })).toEqual({ version: 1, migrated: true });
  delete migrations[0];
});

test('offline time counts at 1x; multiplier changes do not jump time', () => {
  const c = resumeClock(1000, 5000, 600, 65_000);
  expect(gameNow(c, 65_000)).toBe(61_000);
  expect(gameNow(c, 66_000)).toBe(61_000 + 600_000);
  const c2 = setMultiplier(c, 1, 66_000);
  expect(gameNow(c2, 66_000)).toBe(gameNow(c, 66_000));
});
