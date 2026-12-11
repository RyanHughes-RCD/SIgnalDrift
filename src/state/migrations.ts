// Save migrations. Each entry upgrades a save from version N to N+1.
// Add one whenever SaveState changes shape, then bump CURRENT_VERSION in types.ts.
import type { GameData } from '../data';
import { CURRENT_VERSION } from './types';
import { rollPerks } from '../core/weapons';
import { Rng } from '../core/rng';
import { starterShip } from '../core/ship';
import { starterBlueprints } from '../core/hangar';
import { robotMaxHp, rollBonusPerks } from '../core/droids';

type AnySave = { version: number } & Record<string, any>;

export const migrations: Record<number, (save: AnySave, data: GameData) => AnySave> = {
  // v1 -> v2 (Milestone 2): weapon perks, gacha pity, Exotic Signals.
  1: (save, data) => ({
    ...save,
    version: 2,
    weapons: (save.weapons ?? []).map((w: any) => ({
      ...w,
      perks: data.weapons.has(w.defId) ? rollPerks(data, w.defId, new Rng(`migrate:${w.uid}`)) : [],
    })),
    pity: {},
    signals: [],
    gachaPulls: 0,
  }),
  // v2 -> v3 (Milestone 3): mothership room grid.
  2: (save, data) => ({ ...save, version: 3, ship: starterShip(data) }),
  // v3 -> v4 (Milestone 4): blueprints, hangar construction, blueprints in expedition holds.
  3: (save, data) => {
    const fixHold = (h: any) => (h ? { ...h, blueprints: h.blueprints ?? [] } : h);
    const fixExp = (e: any) => ({ ...e, hold: fixHold(e.hold), lostOnForced: fixHold(e.lostOnForced) });
    return {
      ...save,
      version: 4,
      expeditions: (save.expeditions ?? []).map(fixExp),
      reports: (save.reports ?? []).map(fixExp),
      blueprints: starterBlueprints(data, save.createdAt ?? 0),
      constructions: [],
    };
  },
  // v4 -> v5 (Milestone 5): robot traits and lineage, critical timers, Memory Cores, Engineering Bay jobs.
  4: (save, data) => {
    const now = save.lastSimulatedAt ?? 0;
    const hours = data.balance.robots.criticalDestroyHours;
    const busy = new Set((save.expeditions ?? []).flatMap((e: any) => e.robotUids ?? []));
    return {
      ...save,
      version: 5,
      robots: (save.robots ?? []).map((r: any) => ({
        ...r,
        traits: [],
        pendingTraits: [],
        lineage: [],
        // Critical robots already at home get the full 24 hours from the moment of the update.
        ...(r.condition === 'critical' && !busy.has(r.uid) ? { destroyAt: now + hours * 3_600_000 } : {}),
      })),
      memoryCores: [],
      workshop: [],
    };
  },
  // v5 -> v6 (Milestone 6): signal quest status, signals in holds, sound/haptics/notification settings.
  5: (save) => {
    const fixHold = (h: any) => (h ? { ...h, signals: h.signals ?? [] } : h);
    const fixExp = (e: any) => ({ ...e, hold: fixHold(e.hold), lostOnForced: fixHold(e.lostOnForced) });
    return {
      ...save,
      version: 6,
      expeditions: (save.expeditions ?? []).map(fixExp),
      reports: (save.reports ?? []).map(fixExp),
      signals: (save.signals ?? []).map((sig: any) => ({ ...sig, status: 'encrypted', step: 0 })),
      settings: { sound: true, volume: 0.5, haptics: true, notifications: false, ...save.settings },
    };
  },
  // v6 -> v7: unique droids (roster id, rolled perks, health), dormant frames, ammo and downed droids on runs.
  6: (save, data) => {
    const now = save.lastSimulatedAt ?? 0;
    const active = (save.expeditions ?? []).filter((e: any) => e.status !== 'complete');
    const deployed = new Set(active.flatMap((e: any) => e.robotUids ?? []));
    const commons = [...data.droids.values()].filter((d) => d.rarity === 'common');
    const taken = new Set<string>();
    // Each robot becomes a Common droid of its chassis (keeping its name, level, traits and history).
    const pickFor = (chassisId: string) => {
      const d = commons.find((x) => x.chassisId === chassisId && !taken.has(x.id)) ?? commons.find((x) => !taken.has(x.id)) ?? commons.find((x) => x.chassisId === chassisId) ?? commons[0];
      taken.add(d.id);
      return d;
    };
    const robots = (save.robots ?? []).map((r: any) => {
      const d = pickFor(r.chassisId);
      const robot = { ...r, droidId: d.id, perks: rollBonusPerks(data, d, new Rng(`migrate7:${r.uid}`)), hp: 1 };
      const max = robotMaxHp(data, robot);
      robot.hp = r.condition === 'critical' ? 0 : r.condition === 'damaged' ? Math.round(max * 0.4) : max;
      if (!deployed.has(r.uid)) robot.hpAt = now;
      return robot;
    });
    const workshop = (save.workshop ?? []).map((j: any) => {
      if (j.kind !== 'build' || j.droidId) return j;
      const { chassisId, ...rest } = j;
      return { ...rest, droidId: pickFor(chassisId).id };
    });
    const fixHold = (h: any) => (h ? { ...h, frames: h.frames ?? [] } : h);
    const fixExp = (e: any) => ({
      ...e,
      hold: fixHold(e.hold),
      lostOnForced: fixHold(e.lostOnForced),
      ammo: e.ammo ?? Object.fromEntries((e.robotUids ?? []).map((u: string) => [u, data.balance.ammo.capacity])),
      crates: e.crates ?? 0,
      downed: e.downed ?? [],
      wins: e.wins ?? 0,
      fails: e.fails ?? 0,
    });
    return {
      ...save,
      version: 7,
      robots,
      workshop,
      frames: [],
      expeditions: (save.expeditions ?? []).map(fixExp),
      reports: (save.reports ?? []).map(fixExp),
    };
  },
};

export function migrate(save: AnySave, data: GameData): AnySave {
  let s = save;
  if (typeof s.version !== 'number') throw new Error('Save has no version number.');
  if (s.version > CURRENT_VERSION) throw new Error(`Save is from a newer version (${s.version}) of the game.`);
  while (s.version < CURRENT_VERSION) {
    const step = migrations[s.version];
    if (!step) throw new Error(`No migration from save version ${s.version}.`);
    s = step(s, data);
  }
  return s;
}
