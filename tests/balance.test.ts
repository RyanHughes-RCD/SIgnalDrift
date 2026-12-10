import { expect, test } from 'vitest';
import { data, fresh } from './helpers';
import { simulateRuns } from '../src/dev/balanceSim';
import { equipWeapon } from '../src/core/maintenance';

test('element synergy lowers the forced-extraction rate at Europa vs the Brood', () => {
  // Strip perks so the test measures element synergy alone.
  const noPerks = () => { const s = fresh(); s.weapons.forEach((w) => (w.perks = [])); return s; };
  const base = noPerks();
  const squad = [base.robots[0].uid, base.robots[1].uid];
  const plain = simulateRuns(data, base, { locationId: 'europa_rift', factionId: 'brood', jumpshipUid: base.jumpships[0].uid, robotUids: squad, runs: 300 });

  const tuned = noPerks();
  const arcs = tuned.weapons.filter((w) => data.weapons.get(w.defId)!.element === 'arc');
  equipWeapon(tuned, tuned.robots[0].uid, arcs[0].uid);
  equipWeapon(tuned, tuned.robots[1].uid, arcs[1].uid);
  const arc = simulateRuns(data, tuned, { locationId: 'europa_rift', factionId: 'brood', jumpshipUid: tuned.jumpships[0].uid, robotUids: [tuned.robots[0].uid, tuned.robots[1].uid], runs: 300 });

  expect(plain.forcedPct).toBeGreaterThan(15);
  expect(arc.forcedPct).toBeLessThan(plain.forcedPct);
});

test('Raiders are not a free ride: no-synergy deep pushes get forced out sometimes', () => {
  const s = fresh();
  s.weapons.forEach((w) => (w.perks = []));
  // Arc is neutral against the Raiders.
  const arcs = s.weapons.filter((w) => data.weapons.get(w.defId)!.element === 'arc');
  equipWeapon(s, s.robots[0].uid, arcs[0].uid);
  equipWeapon(s, s.robots[1].uid, arcs[1].uid);
  s.rotation.seedSalt = 'no-incursion-check';
  const rep = simulateRuns(data, s, { locationId: 'europa_rift', factionId: 'raiders', jumpshipUid: s.jumpships[0].uid, robotUids: [s.robots[0].uid, s.robots[1].uid], runs: 300 });
  expect(rep.forcedPct).toBeGreaterThan(5);
});
