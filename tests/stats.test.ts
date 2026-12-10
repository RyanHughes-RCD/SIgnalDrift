import { expect, test } from 'vitest';
import { data, fresh, T0 } from './helpers';
import { launch, chooseComms } from '../src/core/expedition';
import { advance } from '../src/core/simulate';
import { HOUR } from '../src/core/clock';
import { daysSinceBackup, statLines } from '../src/core/stats';
import { parseSave } from '../src/state/save';

test('a finished run updates the lifetime stats', () => {
  const s = fresh();
  s.rotation.overrides['2026-12-09'] = { luna_outpost: 'brood' };
  launch(data, s, { locationId: 'luna_outpost', jumpshipUid: s.jumpships[0].uid, robotUids: [s.robots[0].uid] }, T0, 'e1');
  // Extract at the first comms window, whenever it opens.
  for (let t = T0; t < T0 + 12 * HOUR && s.expeditions.length; t += 5 * 60_000) {
    advance(data, s, t);
    const e = s.expeditions[0];
    if (e?.status === 'awaitingComms') chooseComms(data, s, 'e1', 'extract', t);
  }
  expect(s.expeditions).toHaveLength(0);
  expect(s.stats.runs).toBe(1);
  expect(s.stats.loc_luna_outpost).toBe(1);
  expect(s.stats.vs_brood).toBe(1);
  expect(s.stats.deepestPhase).toBeGreaterThanOrEqual(1);
  expect(statLines(data, s).find((l) => l.label === 'Runs home')?.value).toBe('1');
});

test('backup reminder counts from the last export, or the start of the game', () => {
  const s = fresh();
  expect(daysSinceBackup(s, s.createdAt + 3 * 86_400_000)).toBeCloseTo(3);
  s.settings.lastExportAt = s.createdAt + 2 * 86_400_000;
  expect(daysSinceBackup(s, s.createdAt + 3 * 86_400_000)).toBeCloseTo(1);
});

test('older saves without stats or lastExportAt still load', () => {
  const s = fresh() as any;
  delete s.stats;
  delete s.settings.lastExportAt;
  const p = parseSave(JSON.stringify(s));
  expect(p.stats).toEqual({});
  expect(p.settings.lastExportAt).toBe(0);
});
