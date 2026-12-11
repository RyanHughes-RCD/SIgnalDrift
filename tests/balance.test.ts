import { expect, test } from 'vitest';
import { data, fresh } from './helpers';
import { simulateRuns } from '../src/dev/balanceSim';
import { equipWeapon } from '../src/core/maintenance';

test('element synergy lowers the rough-ending rate at Europa vs the Brood', () => {
  // Strip perks so the test measures element synergy alone.
  const noPerks = () => { const s = fresh(); s.weapons.forEach((w) => (w.perks = [])); return s; };
  const base = noPerks();
  const squad = [base.robots[0].uid, base.robots[1].uid];
  const plain = simulateRuns(data, base, { locationId: 'europa_rift', factionId: 'brood', jumpshipUid: base.jumpships[0].uid, robotUids: squad, runs: 300, pushTo: 4 });

  const tuned = noPerks();
  const arcs = tuned.weapons.filter((w) => data.weapons.get(w.defId)!.element === 'arc');
  equipWeapon(tuned, tuned.robots[0].uid, arcs[0].uid);
  equipWeapon(tuned, tuned.robots[1].uid, arcs[1].uid);
  const arc = simulateRuns(data, tuned, { locationId: 'europa_rift', factionId: 'brood', jumpshipUid: tuned.jumpships[0].uid, robotUids: [tuned.robots[0].uid, tuned.robots[1].uid], runs: 300, pushTo: 4 });

  // A rough end = Threat forced the squad out, or every droid went down.
  const rough = (r: typeof plain) => r.forcedPct + r.wipedPct;
  expect(rough(plain)).toBeGreaterThan(15);
  expect(rough(arc)).toBeLessThan(rough(plain));
});

test('Raiders are not a free ride: no-synergy deep pushes get forced out sometimes', () => {
  const s = fresh();
  s.weapons.forEach((w) => (w.perks = []));
  // Arc is neutral against the Raiders.
  const arcs = s.weapons.filter((w) => data.weapons.get(w.defId)!.element === 'arc');
  equipWeapon(s, s.robots[0].uid, arcs[0].uid);
  equipWeapon(s, s.robots[1].uid, arcs[1].uid);
  s.rotation.seedSalt = 'no-incursion-check';
  const rep = simulateRuns(data, s, { locationId: 'europa_rift', factionId: 'raiders', jumpshipUid: s.jumpships[0].uid, robotUids: [s.robots[0].uid, s.robots[1].uid], runs: 300, pushTo: 4 });
  expect(rep.forcedPct + rep.wipedPct).toBeGreaterThan(5);
});
