import { expect, test } from 'vitest';
import { data, fresh, T0 } from './helpers';
import { advanceTutorial, currentTutorialStep } from '../src/core/tutorial';
import { launch } from '../src/core/expedition';
import { parseSave } from '../src/state/save';

test('new games start the tutorial; steps advance in order', () => {
  const s = fresh();
  expect(currentTutorialStep(data, s)?.id).toBe(data.tutorial[0].id);
  expect(advanceTutorial(data, s, 'home')).toBe(false);
  expect(advanceTutorial(data, s, 'bridge')).toBe(true);
  expect(currentTutorialStep(data, s)?.id).toBe('launch');
  s.rotation.overrides['2026-12-09'] = { luna_outpost: 'brood' };
  launch(data, s, { locationId: 'luna_outpost', jumpshipUid: s.jumpships[0].uid, robotUids: [s.robots[0].uid] }, T0, 'e1');
  advanceTutorial(data, s, 'squad');
  expect(currentTutorialStep(data, s)?.id).toBe('comms');
});

test('finishing every step turns it off; old saves skip it', () => {
  const s = fresh();
  s.tutorial.done = data.tutorial.slice(0, -1).map((t) => t.id);
  s.ship.rooms.push({ uid: 'r', roomId: 'reactor', x: 0, y: 3, level: 1, spent: {} });
  advanceTutorial(data, s, 'home');
  expect(s.tutorial.off).toBe(true);
  const old = fresh() as any;
  delete old.tutorial;
  expect(currentTutorialStep(data, parseSave(JSON.stringify(old)))).toBeNull();
});
