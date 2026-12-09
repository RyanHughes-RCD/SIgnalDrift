import { expect, test } from 'vitest';
import { data } from './helpers';
import { generatedRotation, dayKeyFromIndex, dayIndex, dayKeyFor, rotationFor } from '../src/core/rotation';

const epoch = data.balance.rotation.epoch;
const locs = [...data.locations.keys()];

test('same day + salt gives the same rotation', () => {
  expect(generatedRotation(data, 'a', '2026-12-09')).toEqual(generatedRotation(data, 'a', '2026-12-09'));
});

test('different salt changes the rotation over a month', () => {
  const a = [], b = [];
  for (let i = 300; i < 330; i++) {
    a.push(generatedRotation(data, 'a', dayKeyFromIndex(i, epoch)));
    b.push(generatedRotation(data, 'b', dayKeyFromIndex(i, epoch)));
  }
  expect(a).not.toEqual(b);
});

test('no faction holds a location more than 2 days in a row, and every faction appears each week', () => {
  for (const salt of ['x', 'y', 'z', 'signal-drift']) {
    const days = Array.from({ length: 400 }, (_, i) => generatedRotation(data, salt, dayKeyFromIndex(i, epoch)));
    for (const loc of locs) {
      for (let i = 2; i < days.length; i++) {
        const same = days[i][loc] === days[i - 1][loc] && days[i][loc] === days[i - 2][loc];
        expect(same, `${salt} ${loc} day ${i}`).toBe(false);
      }
    }
    for (let w = 0; w + 7 <= days.length; w += 7) {
      const seen = new Set(days.slice(w, w + 7).flatMap((d) => Object.values(d)));
      expect(seen.has('brood') && seen.has('concord'), `${salt} week ${w / 7}`).toBe(true);
    }
  }
});

test('day rolls over at 06:00 local', () => {
  const before = new Date(2026, 11, 9, 5, 59).getTime();
  const after = new Date(2026, 11, 9, 6, 0).getTime();
  expect(dayKeyFor(before, 6)).toBe('2026-12-08');
  expect(dayKeyFor(after, 6)).toBe('2026-12-09');
  expect(dayIndex('2026-01-02', epoch)).toBe(1);
});

test('dev override wins over the generated rotation', () => {
  const rot = rotationFor(data, 'a', { '2026-12-09': { luna_outpost: 'concord' } }, '2026-12-09');
  expect(rot.luna_outpost).toBe('concord');
});
