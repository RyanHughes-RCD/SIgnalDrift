import { expect, test } from 'vitest';
import { data, fresh, withRooms } from './helpers';
import { displayedTrophies, toggleTrophy, trophyMods } from '../src/core/trophies';
import { squadStats } from '../src/core/squad';
import { parseSave } from '../src/state/save';

test('every exotic has a trophy bonus', () => {
  const exotics = [...data.weapons.values()].filter((w) => w.rarity === 'exotic');
  expect(exotics.length).toBeGreaterThan(0);
  for (const w of exotics) expect(w.trophy?.length, w.id).toBeGreaterThan(0);
});

test('trophies need the room, ownership and a free slot', () => {
  const s = fresh();
  s.weapons.push({ uid: 'w1', defId: 'skyfracture', level: 1, perks: [] });
  expect(() => toggleTrophy(data, s, 'skyfracture')).toThrow(/Trophy Deck/);

  const t = withRooms([{ room: 'trophy_deck', x: 0, y: 3 }]);
  t.weapons.push({ uid: 'w1', defId: 'skyfracture', level: 1, perks: [] });
  expect(() => toggleTrophy(data, t, 'lodestar')).toThrow(/own/);
  toggleTrophy(data, t, 'skyfracture');
  expect(displayedTrophies(data, t)).toEqual(['skyfracture']);
  expect(trophyMods(data, t)).toEqual(data.weapons.get('skyfracture')!.trophy);

  const slots = data.rooms.get('trophy_deck')!.effects.trophySlots![0];
  const others = [...data.weapons.values()].filter((w) => w.rarity === 'exotic' && w.id !== 'skyfracture').slice(0, slots);
  others.forEach((w, i) => t.weapons.push({ uid: `x${i}`, defId: w.id, level: 1, perks: [] }));
  for (let i = 0; i < slots - 1; i++) toggleTrophy(data, t, others[i].id);
  expect(() => toggleTrophy(data, t, others[slots - 1].id)).toThrow(/full/);
  toggleTrophy(data, t, 'skyfracture'); // take down
  expect(displayedTrophies(data, t)).not.toContain('skyfracture');
});

test('a displayed trophy raises squad stats; demolishing the room removes it', () => {
  const t = withRooms([{ room: 'trophy_deck', x: 0, y: 3 }]);
  t.weapons.push({ uid: 'w1', defId: 'cantors_verse', level: 1, perks: [] });
  const ship = t.jumpships[0].uid;
  const bots = t.robots.map((r) => r.uid).slice(0, 1);
  const before = squadStats(data, t, ship, bots, 'brood').lootMult;
  toggleTrophy(data, t, 'cantors_verse');
  const after = squadStats(data, t, ship, bots, 'brood').lootMult;
  expect(after).toBeCloseTo(before * 1.03);
  t.ship.rooms = t.ship.rooms.filter((r) => r.roomId !== 'trophy_deck');
  expect(squadStats(data, t, ship, bots, 'brood').lootMult).toBeCloseTo(before);
});

test('older saves without trophies still load', () => {
  const s = fresh() as any;
  delete s.ship.trophies;
  expect(parseSave(JSON.stringify(s)).ship.trophies).toEqual([]);
});
