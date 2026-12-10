import { expect, test } from 'vitest';
import { buildGameData, rawData, DataError } from '../src/data';

test('shipped data files are valid', () => {
  expect(() => buildGameData(rawData)).not.toThrow();
});

test('a bad id in a data file gives a clear error', () => {
  const bad = structuredClone(rawData) as any;
  bad.weapons[0].element = 'plasma';
  expect(() => buildGameData(bad)).toThrow(DataError);
  expect(() => buildGameData(bad)).toThrow(/weapons\.json static_lance\.element: unknown element "plasma"/);
});

test('a wrong type in a data file names the file and field', () => {
  const bad = structuredClone(rawData) as any;
  bad.locations[1].phaseMinutes = 'forty';
  expect(() => buildGameData(bad)).toThrow(/locations\.json → 1\.phaseMinutes/);
});
