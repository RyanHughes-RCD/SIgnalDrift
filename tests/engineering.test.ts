import { expect, test } from 'vitest';
import { CURRENT_VERSION } from '../src/state/types';
import { data, fresh, T0, withRooms } from './helpers';
import { launch, chooseComms, launchProblems } from '../src/core/expedition';
import { advance } from '../src/core/simulate';
import { HOUR, MINUTE } from '../src/core/clock';
import { squadStats } from '../src/core/squad';
import { synergyPips } from '../src/core/synergy';
import {
  acceptPendingTrait, checkTraits, grantTrait, startAssemble, startRepair, successorName, withCoreCost,
} from '../src/core/engineering';
import { setHp } from '../src/core/droids';
import { migrate } from '../src/state/migrations';

const withBay = (level = 1) => {
  const s = withRooms([{ room: 'engineering_bay', x: 0, y: 3, level }, { room: 'reactor', x: 0, y: 5 }]);
  s.materials.scrap = 5000;
  s.materials.credits = 50_000;
  s.materials.alloy_ingot = 100;
  return s;
};

const facts = { factionId: 'concord', threat: 10, fullHold: false, lastStanding: false, element: null };

test('each MVP trait is earned from its event', () => {
  const s = fresh();
  const r = s.robots[0];
  expect(checkTraits(data, r, { ...facts, factionId: 'brood', threat: 85 })).toContain('acid_scarred');
  expect(checkTraits(data, r, { ...facts, lastStanding: true })).toContain('lone_signal');
  r.counters.fullHolds = 3;
  expect(checkTraits(data, r, facts)).toContain('packrat');
  r.counters.runs_arc = 9;
  expect(checkTraits(data, r, facts)).not.toContain('arc_tuned');
  r.counters.runs_arc = 10;
  expect(checkTraits(data, r, facts)).toContain('arc_tuned');
  // A critical robot did not "survive" the Brood run.
  const r2 = s.robots[1];
  r2.condition = 'critical';
  expect(checkTraits(data, r2, { ...facts, factionId: 'brood', threat: 95 })).not.toContain('acid_scarred');
});

test('a fourth trait waits as pending until the player swaps one out', () => {
  const r = fresh().robots[0];
  for (const t of ['packrat', 'lone_signal', 'arc_tuned']) expect(grantTrait(data, r, t)).toBe('added');
  expect(grantTrait(data, r, 'acid_scarred')).toBe('pending');
  const s = fresh();
  s.robots[0] = r;
  expect(() => acceptPendingTrait(data, s, r.uid, 'acid_scarred')).toThrow(/replace/);
  acceptPendingTrait(data, s, r.uid, 'acid_scarred', 'packrat');
  expect(s.robots[0].traits.sort()).toEqual(['acid_scarred', 'arc_tuned', 'lone_signal']);
  expect(s.robots[0].pendingTraits).toEqual([]);
});

test('traits change squad stats and light the Traits pip', () => {
  const s = fresh();
  const ship = s.jumpships[0].uid;
  const r = s.robots[0];
  const base = squadStats(data, s, ship, [r.uid], 'brood').power;
  r.traits = ['lone_signal'];
  expect(squadStats(data, s, ship, [r.uid], 'brood').power).toBeCloseTo(base * 1.3);
  expect(synergyPips(data, s, ship, [r.uid], 'brood').find((p) => p.id === 'traits')!.lit).toBe(true);
  expect(synergyPips(data, s, ship, [r.uid, s.robots[1].uid], 'brood').find((p) => p.id === 'traits')!.lit).toBe(false);
});

function runHome(s: ReturnType<typeof fresh>, robotUids: string[], threat: number, critical: string[] = []) {
  s.rotation.overrides['2026-12-09'] = { luna_outpost: 'brood' };
  const exp = launch(data, s, { locationId: 'luna_outpost', jumpshipUid: s.jumpships[0].uid, robotUids }, T0, 'run');
  advance(data, s, T0 + 2 * HOUR); // phase 1 ends, comms window opens
  const live = s.expeditions[0];
  live.threat = threat;
  for (const u of critical) setHp(data, s.robots.find((r) => r.uid === u)!, 0);
  chooseComms(data, s, live.id, 'extract', T0 + 2 * HOUR);
  advance(data, s, T0 + 3 * HOUR);
  return s.reports.find((e) => e.id === exp.id)!;
}

test('a run home earns traits, writes history, and starts the critical countdown', () => {
  const s = fresh();
  const [a, b] = s.robots;
  const report = runHome(s, [a.uid, b.uid], 85, [b.uid]);
  const ra = s.robots.find((r) => r.uid === a.uid)!;
  const rb = s.robots.find((r) => r.uid === b.uid)!;
  expect(ra.traits).toEqual(expect.arrayContaining(['acid_scarred', 'lone_signal']));
  expect(rb.traits).toEqual([]);
  expect(rb.destroyAt).toBe(report.completedAt! + 24 * HOUR);
  expect(ra.history[0].lines.join(' ')).toMatch(/earned a trait/);
  expect(rb.history[0].lines.join(' ')).toMatch(/Repair within 24h/);
});

test('an unrepaired critical robot is destroyed after 24h and leaves a Memory Core', () => {
  const s = fresh();
  const b = s.robots[1];
  b.traits = ['packrat'];
  const weapon = b.weaponUid;
  runHome(s, [s.robots[0].uid, b.uid], 10, [b.uid]);
  const destroyAt = s.robots.find((r) => r.uid === b.uid)!.destroyAt!;
  advance(data, s, destroyAt - 1);
  expect(s.robots.some((r) => r.uid === b.uid)).toBe(true);
  advance(data, s, destroyAt + 1); // also works as offline catch-up
  expect(s.robots.some((r) => r.uid === b.uid)).toBe(false);
  expect(s.memoryCores).toHaveLength(1);
  expect(s.memoryCores[0]).toMatchObject({ robotName: b.name, traits: ['packrat'] });
  expect(s.memoryCores[0].history.length).toBe(1);
  if (weapon) expect(s.weapons.some((w) => w.uid === weapon)).toBe(true);
});

test('starting a repair stops the countdown; the repair takes time and blocks launches', () => {
  const s = withBay();
  const r = s.robots[0];
  setHp(data, r, 0);
  r.destroyAt = T0 + HOUR;
  startRepair(data, s, r.uid, T0);
  expect(r.destroyAt).toBeUndefined();
  s.rotation.overrides['2026-12-09'] = { luna_outpost: 'brood' };
  expect(launchProblems(data, s, { locationId: 'luna_outpost', jumpshipUid: s.jumpships[0].uid, robotUids: [r.uid] }).join(' ')).toMatch(/Engineering Bay/);
  const endsAt = s.workshop[0].endsAt;
  expect(endsAt - T0).toBeCloseTo(data.balance.robots.repairMinutes.critical * MINUTE, -3);
  advance(data, s, T0 + 30 * HOUR);
  expect(s.robots.find((x) => x.uid === r.uid)!.condition).toBe('ok');
  expect(s.workshop).toEqual([]);
});

test('workshop slots come from the Engineering Bay level', () => {
  const s = withBay(1);
  startAssemble(data, s, T0);
  expect(() => startAssemble(data, s, T0)).toThrow(/slot/);
  const s2 = withBay(2);
  startAssemble(data, s2, T0);
  startAssemble(data, s2, T0);
  expect(s2.workshop[0].kind === 'build' && s2.workshop[1].kind === 'build' && s2.workshop[0].droidId !== s2.workshop[1].droidId).toBe(true);
  expect(s2.workshop).toHaveLength(2);
});

test('assembling with a Memory Core carries one trait, the history and the lineage forward', () => {
  const s = withBay();
  s.memoryCores.push({
    uid: 'core1', robotName: 'Rook-12', chassisId: 'striker', level: 7, traits: ['packrat', 'arc_tuned'],
    history: [{ expeditionId: 'x', at: T0, locationId: 'luna_outpost', factionId: 'brood', lines: ['old run'] }], lineage: [], destroyedAt: T0,
  });
  const before = s.materials.credits;
  const droidId = startAssemble(data, s, T0, 'core1', 'arc_tuned', 'seed');
  expect(before - s.materials.credits).toBe(withCoreCost(data, data.balance.droids.assembleCost, true).credits);
  expect(s.memoryCores).toEqual([]);
  const count = s.robots.length;
  advance(data, s, T0 + 2 * HOUR);
  expect(s.robots).toHaveLength(count + 1);
  const bot = s.robots[s.robots.length - 1];
  const d = data.droids.get(droidId)!;
  expect(d.rarity).toBe('common');
  expect(bot).toMatchObject({ name: d.name, droidId, chassisId: d.chassisId, level: 1, traits: ['arc_tuned'], lineage: ['Rook-12'] });
  expect(bot.history[0].lines).toEqual(['old run']);
  expect(successorName('Rook-12 II')).toBe('Rook-12 III');
});

test('a v4 save migrates: home critical robots get a fresh 24h timer', () => {
  const s: any = structuredClone(fresh());
  s.version = 4;
  delete s.memoryCores; delete s.workshop;
  s.robots = s.robots.map(({ traits, pendingTraits, lineage, ...r }: any) => r);
  s.robots[0].condition = 'critical';
  const out: any = migrate(s, data);
  expect(out.version).toBe(CURRENT_VERSION);
  expect(out.robots[0].destroyAt).toBe(s.lastSimulatedAt + 24 * HOUR);
  expect(out.robots[1].destroyAt).toBeUndefined();
  expect(out.robots[1].traits).toEqual([]);
  expect(out.workshop).toEqual([]);
});
