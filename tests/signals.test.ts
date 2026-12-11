import { expect, test } from 'vitest';
import { data, fresh, T0 } from './helpers';
import { launch, chooseComms } from '../src/core/expedition';
import { advance } from '../src/core/simulate';
import { HOUR, MINUTE } from '../src/core/clock';
import { robotMaxHp, setHp } from '../src/core/droids';
import { Rng } from '../src/core/rng';
import { logLine } from '../src/core/log';
import { decoderBusy, startDecode } from '../src/core/hangar';
import { acquireSignal, chainFor, currentStep, describeStep, startSignalDecode, stepForecast, stepMet } from '../src/core/signals';
import { diffMoments } from '../src/platform/gameEvents';

function withDecoder() {
  const s = fresh();
  s.ship.rooms.push({ uid: 'dec', roomId: 'signal_decoder', x: 1, y: 3, level: 1, spent: {} });
  s.ship.rooms.push({ uid: 'rea', roomId: 'reactor', x: 0, y: 5, level: 1, spent: {} });
  return s;
}

/** Launch at a location vs a faction, push to `phase`, extract, and bring the squad home. */
function run(s: ReturnType<typeof fresh>, locationId: string, factionId: string, phase: number, robotUids = [s.robots[0].uid], tag = 'r') {
  s.rotation.overrides['2026-12-09'] = { ...(s.rotation.overrides['2026-12-09'] ?? {}), [locationId]: factionId };
  const t0 = Math.max(T0, s.lastSimulatedAt);
  // Keep the test about quest logic, not survival: the squad is healed and Threat zeroed after every encounter.
  const heal = () => {
    for (const r of s.robots) setHp(data, r, robotMaxHp(data, r));
    const live = s.expeditions.find((e) => e.id === tag);
    if (live) { live.threat = 0; live.downed = []; }
  };
  heal();
  const exp = launch(data, s, { locationId, jumpshipUid: s.jumpships[0].uid, robotUids }, t0, tag);
  let t = t0;
  for (let p = 1; p <= phase; p++) {
    const until = t + 3 * HOUR;
    while (t < until) {
      t += 5 * MINUTE;
      advance(data, s, t);
      heal();
      if (s.expeditions.find((e) => e.id === exp.id)?.status === 'awaitingComms') break;
    }
    const live = s.expeditions.find((e) => e.id === exp.id);
    if (!live || live.status !== 'awaitingComms') break;
    chooseComms(data, s, exp.id, p < phase ? 'push' : 'extract', t);
  }
  advance(data, s, t + HOUR);
  return s.reports.find((e) => e.id === exp.id)!;
}

test('a signal decodes in the Signal Decoder, sharing it with blueprint decodes', () => {
  const s = withDecoder();
  acquireSignal(data, s, 'skyfracture', T0);
  const sig = s.signals[0];
  expect(sig.status).toBe('encrypted');
  startSignalDecode(data, s, sig.uid, T0);
  expect(decoderBusy(s)).toBe(true);
  s.blueprints.push({ uid: 'b', blueprintId: 'bp_thunderhead', status: 'encrypted', obtainedAt: T0 });
  expect(() => startDecode(data, s, 'b', T0)).toThrow(/busy/);
  advance(data, s, T0 + 5 * HOUR);
  expect(s.signals[0].status).toBe('active');
  expect(currentStep(data, s.signals[0])).toEqual(chainFor(data, 'skyfracture').steps[0]);
});

test('step conditions: location, faction, phase, element and no forced extraction', () => {
  const s = fresh();
  const st = { location: 'europa_rift', faction: 'brood', minPhase: 3, element: 'arc', noForced: true, fragment: 'x' };
  const arcBot = s.robots.find((r) => r.weaponUid && data.weapons.get(s.weapons.find((w) => w.uid === r.weaponUid)!.defId)!.element === 'arc')!;
  const base: any = { locationId: 'europa_rift', factionId: 'brood', phase: 3, extractReason: 'player', robotUids: [arcBot.uid] };
  expect(stepMet(data, s, st, base)).toBe(true);
  expect(stepMet(data, s, st, { ...base, phase: 2 })).toBe(false);
  expect(stepMet(data, s, st, { ...base, factionId: 'concord' })).toBe(false);
  expect(stepMet(data, s, st, { ...base, locationId: 'luna_outpost' })).toBe(false);
  expect(stepMet(data, s, st, { ...base, extractReason: 'forced' })).toBe(false);
  const acidBot = s.robots.find((r) => r.weaponUid && data.weapons.get(s.weapons.find((w) => w.uid === r.weaponUid)!.defId)!.element === 'acid')!;
  expect(stepMet(data, s, st, { ...base, robotUids: [acidBot.uid] })).toBe(false);
  expect(describeStep(data, st)).toMatch(/Phase 3\+ at Europa Rift against The Brood with an Arc weapon aboard/);
});

test('finishing all three steps unlocks the exotic weapon', () => {
  const s = withDecoder();
  acquireSignal(data, s, 'skyfracture', T0);
  s.signals[0].status = 'active';
  const arcBot = s.robots.find((r) => r.weaponUid && data.weapons.get(s.weapons.find((w) => w.uid === r.weaponUid)!.defId)!.element === 'arc')!;
  const r1 = run(s, 'luna_outpost', 'brood', 1, [arcBot.uid], 'a');
  expect(s.signals[0].step).toBe(0); // phase 1 is not enough
  expect(r1.log.some((l) => l.text.startsWith('Fragment'))).toBe(false);
  run(s, 'luna_outpost', 'brood', 2, [arcBot.uid], 'b');
  expect(s.signals[0].step).toBe(1);
  run(s, 'europa_rift', 'brood', 3, [arcBot.uid], 'c');
  expect(s.signals[0].step).toBe(2);
  const last = run(s, 'titan_foundry', 'concord', 3, [arcBot.uid], 'd');
  expect(s.signals).toHaveLength(0);
  expect(s.weapons.some((w) => w.defId === 'skyfracture')).toBe(true);
  expect(last.log.map((l) => l.text).join(' ')).toMatch(/Skyfracture unlocked/);
});

test('a duplicate signal is salvaged; exotics without their own chain use the fallback', () => {
  const s = fresh();
  expect(acquireSignal(data, s, 'ninefold_bloom', T0)).toBe('new');
  const shards = s.materials.masterwork_shard ?? 0;
  expect(acquireSignal(data, s, 'ninefold_bloom', T0)).toBe('duplicate');
  expect(s.materials.masterwork_shard).toBe(shards + data.balance.signals.duplicateSalvage.masterwork_shard);
  expect(chainFor(data, 'not_a_weapon').weapon).toBe('*');
});

test('the tracker forecast finds days the step can be attempted', () => {
  const s = fresh();
  const st = { location: 'luna_outpost', faction: 'concord', minPhase: 1, fragment: 'x' };
  s.rotation.overrides['2026-12-09'] = { luna_outpost: 'concord' };
  expect(stepForecast(data, s, st, T0)[0]).toMatchObject({ day: 0, locations: ['luna_outpost'] });
  s.rotation.overrides['2026-12-09'] = { luna_outpost: 'brood' };
  expect(stepForecast(data, s, st, T0).every((d) => d.day > 0)).toBe(true);
});

test('divert events respect faction and phase filters', () => {
  const brood = data.events.filter((e) => !e.factions || e.factions.includes('brood'));
  expect(brood.some((e) => e.id === 'concord_relay')).toBe(false);
  expect(data.events.find((e) => e.id === 'static_echo')!.minPhase).toBe(3);
  expect(data.events.length).toBeGreaterThanOrEqual(7);
});

test('log lines avoid repeating within a run until the pool runs out', () => {
  const run: { usedTemplates?: string[] } = {};
  const rng = new Rng('log');
  const pool = data.logTemplates.filter((t) => t.outcome === 'dominant' && (t.faction === 'brood' || t.faction === 'any')).length;
  const lines = Array.from({ length: pool }, () => logLine(data, rng, 'dominant', 'brood', { robot: 'R', ship: 'S', location: 'L', faction: 'F', weapon: 'W', phase: '2' }, run));
  expect(new Set(run.usedTemplates).size).toBe(pool);
  expect(lines.every((l) => !l.includes('{'))).toBe(true);
});

test('state diffs become sounds and notifications', () => {
  const s = fresh();
  const prev = structuredClone(s);
  s.reports.unshift({ ...(structuredClone(s) as any).expeditions[0], id: 'x', locationId: 'luna_outpost', extractReason: 'forced', log: [] });
  const robot = s.robots[0];
  robot.traits = ['packrat'];
  const m = diffMoments(data, prev, s, T0, new Set());
  expect(m.map((x) => x.sound)).toEqual(['forced', 'traitEarned']);
  expect(m[0].title).toMatch(/battered/);
});
