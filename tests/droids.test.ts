import { expect, test } from 'vitest';
import { data, fresh, T0, withRooms } from './helpers';
import {
  allPerkIds, fitFor, hpNow, recalibrate, resolveDuplicate, resonanceFor, robotMaxHp, rollBonusPerks, setHp, RARITIES,
} from '../src/core/droids';
import { launch, chooseComms, expStats, deepHaulFor } from '../src/core/expedition';
import { advance } from '../src/core/simulate';
import { startReactivate, startRepair } from '../src/core/engineering';
import { forecastExpedition } from '../src/core/forecast';
import { squadStats } from '../src/core/squad';
import { migrate } from '../src/state/migrations';
import { Rng } from '../src/core/rng';
import { HOUR, MINUTE } from '../src/core/clock';

const withBay = () => {
  const s = withRooms([{ room: 'engineering_bay', x: 0, y: 3, level: 2 }, { room: 'reactor', x: 0, y: 5 }]);
  s.materials.scrap = 50_000;
  s.materials.credits = 500_000;
  s.materials.alloy_ingot = 100;
  s.materials.logic_core = 100;
  return s;
};

test('every droid rolls one bonus perk per rarity step, never a signature or a repeat', () => {
  for (const d of data.droids.values()) {
    for (let i = 0; i < 20; i++) {
      const perks = rollBonusPerks(data, d, new Rng(`${d.id}:${i}`));
      expect(perks).toHaveLength(data.balance.droids.rarities[d.rarity].bonusPerks);
      expect(new Set(perks).size).toBe(perks.length);
      expect(perks.every((p) => !data.droidPerks.get(p)!.signature)).toBe(true);
    }
  }
  expect(RARITIES.map((r) => data.balance.droids.rarities[r].bonusPerks)).toEqual([1, 2, 3, 4]);
});

test('Resonance turns on when perks share a tag, and the top tier needs an Exotic', () => {
  expect(resonanceFor(data, ['steady_aim', 'deadeye']).find((r) => r.tag === 'marksman')?.tier).toBe(1);
  expect(resonanceFor(data, ['steady_aim', 'deadeye', 'calm_core']).find((r) => r.tag === 'marksman')?.tier).toBe(2);
  // Signature + 4 bonus perks (only Exotics have 4) reach tier 3.
  const five = ['sig_mantis_seraph', 'steady_aim', 'deadeye', 'calm_core', 'long_watch'];
  expect(resonanceFor(data, five).find((r) => r.tag === 'marksman')?.tier).toBe(3);
  expect(resonanceFor(data, ['steady_aim', 'magpie'])).toEqual([]);
});

test('Fit: droid, weapon and expedition type all lining up is a Perfect Fit', () => {
  const vex = data.droids.get('vex_9')!; // sniper; wreckfield and hunt
  const perfect = fitFor(data, vex, 'sniper', 'wreckfield');
  expect(perfect.perfect).toBe(true);
  const f = data.balance.fit;
  expect(perfect.mult).toBeCloseTo(f.linkPowerMult ** 3 * f.perfectMult);
  const punished = fitFor(data, vex, 'sniper', 'hive_breach');
  expect(punished.weaponType).toBe('punished');
  expect(punished.mult).toBeLessThan(1);
  expect(fitFor(data, vex, undefined, 'wreckfield').weaponType).toBe('unarmed');
});

test('a docked droid regenerates; a downed one waits for a repair', () => {
  const s = fresh();
  const r = s.robots[0];
  const max = robotMaxHp(data, r);
  r.hpAt = T0;
  setHp(data, r, max / 2);
  expect(r.condition).toBe('ok');
  setHp(data, r, max * 0.3);
  expect(r.condition).toBe('damaged');
  expect(hpNow(data, r, T0 + 2 * HOUR)).toBeGreaterThan(max * 0.3);
  expect(hpNow(data, r, T0 + 48 * HOUR)).toBe(max);
  setHp(data, r, 0);
  expect(r.condition).toBe('critical');
  expect(hpNow(data, r, T0 + 48 * HOUR)).toBe(0);
});

test('a hurt, under-powered squad goes down: the hold is partly lost and no Deep Haul is paid', () => {
  const s = fresh();
  s.rotation.overrides['2026-12-09'] = { static_maw: 'hollow' };
  s.starMap.system = 'Cindra';
  const squad = [s.robots[0].uid, s.robots[1].uid];
  for (const u of squad) setHp(data, s.robots.find((r) => r.uid === u)!, 5);
  launch(data, s, { locationId: 'static_maw', jumpshipUid: s.jumpships[0].uid, robotUids: squad }, T0, 'w');
  advance(data, s, T0 + 3 * HOUR);
  const rep = s.reports.find((x) => x.id === 'w')!;
  expect(rep.extractReason).toBe('wiped');
  expect([...rep.downed].sort()).toEqual([...squad].sort());
  expect(rep.log.some((l) => l.text.startsWith('SQUAD DOWN'))).toBe(true);
  expect(rep.deepHaul).toBeUndefined();
  for (const u of squad) {
    const r = s.robots.find((x) => x.uid === u)!;
    expect(r.condition).toBe('critical');
    expect(r.destroyAt).toBeDefined();
  }
});

test('Deep Haul grows exponentially and is paid after a clean extraction', () => {
  const credits = [2, 3, 4, 5, 6].map((p) => deepHaulFor(data, 'brood', p).credits);
  for (let i = 1; i < credits.length; i++) expect(credits[i] / credits[i - 1]).toBeCloseTo(data.balance.expedition.deepHaul.creditsGrowth, 1);
  expect(deepHaulFor(data, 'brood', 1).credits).toBe(0);
  expect(deepHaulFor(data, 'brood', 6).caches).toBeGreaterThan(deepHaulFor(data, 'brood', 4).caches);

  const s = fresh();
  s.rotation.overrides['2026-12-09'] = { luna_outpost: 'brood' };
  launch(data, s, { locationId: 'luna_outpost', jumpshipUid: s.jumpships[0].uid, robotUids: [s.robots[0].uid, s.robots[1].uid] }, T0, 'd');
  advance(data, s, T0 + 45 * MINUTE);
  chooseComms(data, s, 'd', 'push', T0 + 45 * MINUTE);
  advance(data, s, T0 + 90 * MINUTE);
  const before = s.materials.credits;
  const held = s.expeditions[0].hold.items.credits ?? 0;
  chooseComms(data, s, 'd', 'extract', T0 + 90 * MINUTE);
  advance(data, s, T0 + 3 * HOUR);
  const rep = s.reports.find((x) => x.id === 'd')!;
  expect(rep.extractReason).toBe('player');
  expect(rep.deepHaul?.credits).toBe(deepHaulFor(data, 'brood', 2).credits);
  expect(s.materials.credits).toBe(before + held + rep.deepHaul!.credits);
});

test('ammo runs down each encounter; a spare crate refills a dry droid and takes cargo until used', () => {
  const s = fresh();
  s.rotation.overrides['2026-12-09'] = { luna_outpost: 'brood' };
  const uid = s.robots[0].uid;
  const exp = launch(data, s, { locationId: 'luna_outpost', jumpshipUid: s.jumpships[0].uid, robotUids: [uid], crates: 1 }, T0, 'a');
  const full = exp.ammo[uid];
  const cargoWithCrate = s.expeditions[0].crates;
  expect(cargoWithCrate).toBe(1);
  advance(data, s, T0 + 5 * MINUTE);
  expect(s.expeditions[0].ammo[uid]).toBeLessThan(full);
  s.expeditions[0].ammo[uid] = 0.1;
  advance(data, s, T0 + 10 * MINUTE);
  expect(s.expeditions[0].crates).toBe(0);
  expect(s.expeditions[0].ammo[uid]).toBeGreaterThan(data.balance.ammo.crate.units * 0.8);
  // Dry droids hit much softer.
  const live = s.expeditions[0];
  const wet = expStats(data, s, live).power;
  live.ammo[uid] = 0;
  expect(expStats(data, s, live).power).toBeCloseTo(wet * data.balance.expedition.dryPowerMult, 0);
});

test('frames come home, reactivate into new droids, and duplicates offer a second roll for cores', () => {
  const s = withBay();
  s.frames.push({ uid: 'f1', droidId: 'vex_9', obtainedAt: T0 }, { uid: 'f2', droidId: 'vex_9', obtainedAt: T0 });
  startReactivate(data, s, 'f1', T0);
  advance(data, s, T0 + 5 * HOUR);
  const vex = s.robots.find((r) => r.droidId === 'vex_9')!;
  expect(vex.perks).toHaveLength(3);
  expect(vex.hp).toBe(robotMaxHp(data, vex));
  startReactivate(data, s, 'f2', T0 + 5 * HOUR);
  advance(data, s, T0 + 10 * HOUR);
  expect(s.robots.filter((r) => r.droidId === 'vex_9')).toHaveLength(1);
  expect(vex.pendingRoll).toHaveLength(3);
  const next = vex.pendingRoll!;
  resolveDuplicate(data, s, vex.uid, 'new');
  expect(vex.perks).toEqual(next);
  expect(s.materials.recalibration_core).toBe(data.balance.droids.rarities.legendary.dupeCores);
  const before = [...vex.perks];
  recalibrate(data, s, vex.uid, 1, 'seed');
  expect(vex.perks[0]).toBe(before[0]);
  expect(vex.perks[2]).toBe(before[2]);
  expect(vex.perks[1]).not.toBe(before[1]);
  expect(allPerkIds(data, vex)[0]).toBe('sig_vex_9');
});

test('repairs restore full health', () => {
  const s = withBay();
  const r = s.robots[0];
  setHp(data, r, 10);
  r.hpAt = undefined;
  startRepair(data, s, r.uid, T0);
  advance(data, s, T0 + 3 * HOUR);
  expect(r.hp).toBe(robotMaxHp(data, r));
  expect(r.condition).toBe('ok');
});

test('the comms forecast is a sane probability picture and gets riskier deeper', () => {
  const s = fresh();
  s.rotation.overrides['2026-12-09'] = { europa_rift: 'brood' };
  launch(data, s, { locationId: 'europa_rift', jumpshipUid: s.jumpships[0].uid, robotUids: [s.robots[0].uid, s.robots[1].uid] }, T0, 'f');
  advance(data, s, T0 + 45 * MINUTE);
  const e = s.expeditions[0];
  expect(e.status).toBe('awaitingComms');
  const f = forecastExpedition(data, s, e, 5, 120);
  expect(f[0].phase).toBe(2);
  for (const p of f) {
    expect(p.success).toBeGreaterThanOrEqual(0);
    expect(p.success).toBeLessThanOrEqual(1);
    expect(p.wipePct + p.reachPct + p.forcedPct).toBeLessThanOrEqual(1.0001);
    for (const d of p.droids) if (d.ammoFrac !== null) { expect(d.ammoFrac).toBeGreaterThanOrEqual(0); expect(d.ammoFrac).toBeLessThanOrEqual(1); }
  }
  expect(f[f.length - 1].wipePct + f[f.length - 1].forcedPct).toBeGreaterThan(f[0].wipePct + f[0].forcedPct);
  // The forecast never touches the real save.
  expect(s.expeditions[0].phase).toBe(1);
  expect(s.expeditions[0].log.length).toBe(e.log.length);
});

test('expedition types change which weapons hit hardest', () => {
  const s = fresh();
  const r = s.robots[0]; // Rook-7 with a rifle
  const hive = squadStats(data, s, s.jumpships[0].uid, [r.uid], 'brood', { locationId: 'europa_rift' }).power; // Hive Breach: rifle neutral
  const wreck = squadStats(data, s, s.jumpships[0].uid, [r.uid], 'brood', { locationId: 'titan_foundry' }).power; // Wreckfield: rifle favoured, and in Rook's doctrine
  expect(wreck).toBeGreaterThan(hive);
});

test('a v6 save migrates: robots become Common droids with perks and health', () => {
  const s: any = structuredClone(fresh());
  s.version = 6;
  delete s.frames;
  s.robots = s.robots.map(({ droidId, perks, hp, hpAt, pendingRoll, ...r }: any) => r);
  s.robots[1].condition = 'critical';
  s.robots[2].condition = 'damaged';
  const out: any = migrate(s, data);
  expect(out.version).toBe(7);
  expect(out.frames).toEqual([]);
  for (const r of out.robots) {
    expect(data.droids.get(r.droidId)?.rarity).toBe('common');
    expect(r.perks).toHaveLength(1);
  }
  expect(new Set(out.robots.map((r: any) => r.droidId)).size).toBe(out.robots.length);
  expect(out.robots[0].hp).toBe(robotMaxHp(data, out.robots[0]));
  expect(out.robots[1].hp).toBe(0);
  expect(out.robots[2].hp).toBeLessThan(robotMaxHp(data, out.robots[2]) / 2);
});
