// Trophy Deck: exotics the player owns can be put on display, and each displayed one gives the
// whole fleet its small `trophy` bonus (weapons.json). Slots come from the room's level.
import type { GameData } from '../data';
import type { Modifier } from '../data/schemas';
import type { SaveState } from '../state/types';
import { shipEffects } from './ship';

/** Exotic weapon ids the player owns at least one copy of, in data order. */
export function ownedExotics(data: GameData, state: SaveState): string[] {
  const owned = new Set(state.weapons.map((w) => w.defId));
  return [...data.weapons.values()].filter((w) => w.rarity === 'exotic' && owned.has(w.id)).map((w) => w.id);
}

/** Trophies that currently count: owned, within the room's slots, and only while a Trophy Deck exists. */
export function displayedTrophies(data: GameData, state: SaveState): string[] {
  const slots = shipEffects(data, state).trophySlots;
  if (!slots) return [];
  const owned = new Set(ownedExotics(data, state));
  return state.ship.trophies.filter((id) => owned.has(id)).slice(0, slots);
}

export function trophyMods(data: GameData, state: SaveState): Modifier[] {
  return displayedTrophies(data, state).flatMap((id) => data.weapons.get(id)?.trophy ?? []);
}

/** Put an exotic on display, or take it down. */
export function toggleTrophy(data: GameData, state: SaveState, weaponDefId: string) {
  const i = state.ship.trophies.indexOf(weaponDefId);
  if (i >= 0) {
    state.ship.trophies.splice(i, 1);
    return;
  }
  const slots = shipEffects(data, state).trophySlots;
  if (!slots) throw new Error('Build a Trophy Deck first.');
  if (!ownedExotics(data, state).includes(weaponDefId)) throw new Error('You need to own that exotic to display it.');
  // Drop entries for exotics no longer owned so they don't hold a slot.
  state.ship.trophies = displayedTrophies(data, state);
  if (state.ship.trophies.length >= slots) throw new Error('Every display slot is full. Upgrade the Trophy Deck or take one down.');
  state.ship.trophies.push(weaponDefId);
}
