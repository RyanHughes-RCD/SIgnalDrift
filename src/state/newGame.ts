// Builds a fresh save from starter.json.
import type { GameData } from '../data';
import { CURRENT_VERSION, type SaveState } from './types';
import { newDroidRobot } from '../core/droids';
import { newId, Rng } from '../core/rng';
import { rollPerks } from '../core/weapons';
import { starterShip } from '../core/ship';
import { starterBlueprints } from '../core/hangar';

export function robotName(data: GameData, rng: Rng, taken: Set<string>): string {
  for (let i = 0; i < 50; i++) {
    const n = `${rng.pick(data.names.prefixes)}-${rng.int(data.names.numbers[0], data.names.numbers[1])}`;
    if (!taken.has(n)) return n;
  }
  return `Unit-${rng.int(100, 999)}`;
}

export function newGame(data: GameData, realNow = Date.now(), seed: string = String(realNow)): SaveState {
  const rng = new Rng(`newgame:${seed}`);
  const state: SaveState = {
    version: CURRENT_VERSION,
    createdAt: realNow,
    clock: { multiplier: 1, anchorReal: realNow, anchorGame: realNow },
    lastSeen: { real: realNow, game: realNow },
    lastSimulatedAt: realNow,
    rotation: { seedSalt: 'signal-drift', overrides: {} },
    materials: { ...data.starter.materials },
    weapons: [],
    robots: [],
    jumpships: [],
    expeditions: [],
    reports: [],
    recentLoadouts: {},
    settings: { devTools: import.meta.env?.DEV ?? false, reduceMotion: false, sound: true, volume: 0.5, haptics: true, notifications: false, lastExportAt: 0 },
    pity: {},
    signals: [],
    gachaPulls: 0,
    ship: starterShip(data),
    blueprints: starterBlueprints(data, realNow),
    frames: [],
    constructions: [],
    memoryCores: [],
    workshop: [],
    tutorial: { done: [], off: false },
    stats: {},
    contracts: { dayKey: '', done: [], weekKey: '', points: 0, claimed: [] },
    lore: [],
    starMap: { system: data.balance.starMap.startSystem, clearedAt: {}, cleared: 0 },
  };
  for (const defId of data.starter.jumpships) {
    const def = data.jumpships.get(defId)!;
    state.jumpships.push({ uid: newId('ship'), defId, name: def.name, durability: def.maxDurability });
  }
  for (const r of data.starter.robots) {
    let weaponUid: string | null = null;
    if (r.weapon) {
      weaponUid = newId('wpn');
      state.weapons.push({ uid: weaponUid, defId: r.weapon, level: 1, perks: rollPerks(data, r.weapon, rng) });
    }
    const robot = newDroidRobot(data, r.droid, rng, realNow);
    robot.weaponUid = weaponUid;
    state.robots.push(robot);
  }
  for (const w of data.starter.weapons) state.weapons.push({ uid: newId('wpn'), defId: w, level: 1, perks: rollPerks(data, w, rng) });
  return state;
}
