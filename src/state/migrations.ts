// Save migrations. Each entry upgrades a save from version N to N+1.
// Add one whenever SaveState changes shape, then bump CURRENT_VERSION in types.ts.
import { CURRENT_VERSION } from './types';

type AnySave = { version: number } & Record<string, unknown>;

export const migrations: Record<number, (save: AnySave) => AnySave> = {
  // 1: (save) => ({ ...save, version: 2, newField: defaultValue }),
};

export function migrate(save: AnySave): AnySave {
  let s = save;
  if (typeof s.version !== 'number') throw new Error('Save has no version number.');
  if (s.version > CURRENT_VERSION) throw new Error(`Save is from a newer version (${s.version}) of the game.`);
  while (s.version < CURRENT_VERSION) {
    const step = migrations[s.version];
    if (!step) throw new Error(`No migration from save version ${s.version}.`);
    s = step(s);
  }
  return s;
}
