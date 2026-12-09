// Save migrations. Each entry upgrades a save from version N to N+1.
// Add one whenever SaveState changes shape, then bump CURRENT_VERSION in types.ts.
import type { GameData } from '../data';
import { CURRENT_VERSION } from './types';
import { rollPerks } from '../core/weapons';
import { Rng } from '../core/rng';
import { starterShip } from '../core/ship';
import { starterBlueprints } from '../core/hangar';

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
