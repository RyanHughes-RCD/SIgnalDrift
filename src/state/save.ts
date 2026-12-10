// localStorage persistence, export and import.
import { SaveState, type SaveState as SaveStateT } from './types';
import { migrate } from './migrations';
import { gameData, type GameData } from '../data';

export const SAVE_KEY = 'signaldrift.save';
export const BACKUP_KEY = 'signaldrift.save.bak';

export function parseSave(json: string, data: GameData = gameData()): SaveStateT {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  if (!raw || typeof raw !== 'object') throw new Error('That file is not a Signal Drift save.');
  const migrated = migrate(raw as { version: number }, data);
  const result = SaveState.safeParse(migrated);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new Error(`Save is invalid at ${first.path.join('.')}: ${first.message}`);
  }
  return result.data;
}

export function loadSave(storage: Storage = localStorage): SaveStateT | null {
  const json = storage.getItem(SAVE_KEY);
  if (!json) return null;
  const version = (JSON.parse(json) as { version?: number }).version;
  const save = parseSave(json);
  if (version !== save.version) storage.setItem(BACKUP_KEY, json); // keep the pre-migration copy
  return save;
}

export function writeSave(state: SaveStateT, storage: Storage = localStorage) {
  storage.setItem(SAVE_KEY, JSON.stringify(state));
}

export function exportSave(state: SaveStateT): string {
  return JSON.stringify(state, null, 2);
}

export function clearSave(storage: Storage = localStorage) {
  storage.removeItem(SAVE_KEY);
}
