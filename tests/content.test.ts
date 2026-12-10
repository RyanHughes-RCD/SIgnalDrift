import { expect, test } from 'vitest';
import { data, fresh } from './helpers';
import { squadStats } from '../src/core/squad';
import { matches } from '../src/core/modifiers';
import { nebulaStyleFor } from '../src/render/MothershipCanvas';

test('every enabled faction has a loot table with its own weapons, a cache and a rare component', () => {
  for (const f of data.factions.values()) {
    if (!f.enabled) continue;
    const table = data.lootTables.get(f.lootTable)!;
    const weapons = table.entries.filter((e) => e.drop.kind === 'weapon').map((e) => data.weapons.get(e.drop.id)!);
    expect(weapons.length, f.id).toBeGreaterThan(0);
    expect(weapons.every((w) => w.faction === f.id), f.id).toBe(true);
    expect([...data.materials.values()].some((m) => m.kind === 'cache' && m.faction === f.id), f.id).toBe(true);
    expect(f.rareComponent, f.id).not.toBeNull();
    for (const o of ['dominant', 'even', 'struggling', 'forced'] as const)
      expect(data.logTemplates.some((t) => t.faction === f.id && t.outcome === o), `${f.id} ${o}`).toBe(true);
  }
});

test('every element is a weakness of some enabled faction and has common weapons', () => {
  for (const el of data.elements.keys()) {
    expect([...data.factions.values()].some((f) => f.enabled && (f.elementMultipliers[el] ?? 1) > 1), el).toBe(true);
    expect([...data.weapons.values()].filter((w) => w.element === el && w.rarity === 'common').length, el).toBeGreaterThanOrEqual(3);
  }
});

test('there are at least 5 exotic weapons, each with its own signal chain', () => {
  const exotics = [...data.weapons.values()].filter((w) => w.rarity === 'exotic');
  expect(exotics.length).toBeGreaterThanOrEqual(5);
  for (const w of exotics) expect(data.signalChains.has(w.id), w.id).toBe(true);
});

test('factionTag modifiers: Wildfork forks through swarms, not machines', () => {
  const forked = data.perks.get('forked_current')!.modifiers[0];
  expect(matches(forked, { factionTags: data.factions.get('brood')!.tags })).toBe(true);
  expect(matches(forked, { factionTags: data.factions.get('hollow')!.tags })).toBe(true);
  expect(matches(forked, { factionTags: data.factions.get('concord')!.tags })).toBe(false);

  const s = fresh();
  const robot = s.robots[0];
  s.weapons.push({ uid: 'w_wildfork', defId: 'wildfork', level: 1, perks: ['forked_current'] });
  robot.weaponUid = 'w_wildfork';
  const ship = s.jumpships[0].uid;
  // Brood are weak to Arc (x1.5) and a swarm (x1.4); Choir take Arc at x1.2 and are not a swarm.
  const vsBrood = squadStats(data, s, ship, [robot.uid], 'brood').power;
  const vsChoir = squadStats(data, s, ship, [robot.uid], 'choir').power;
  expect(vsBrood / vsChoir).toBeCloseTo((1.5 * 1.4) / 1.2);
});

test('nebula uses only the top factions of the day', () => {
  const rot: Record<string, string> = {};
  const ids = [...data.locations.keys()];
  ids.forEach((l, i) => (rot[l] = i < 8 ? 'hollow' : i < 12 ? 'raiders' : 'brood'));
  const style = nebulaStyleFor(data, rot);
  const brood = data.factions.get('brood')!.nebula.filter((c) => !data.balance.ship.nebula.baseColors.includes(c) && !data.factions.get('hollow')!.nebula.includes(c) && !data.factions.get('raiders')!.nebula.includes(c));
  expect(brood.some((c) => style.colors.includes(c))).toBe(false);
  expect(style.colors).toContain(data.factions.get('hollow')!.nebula[0]);
  expect(style.colors).toContain(data.factions.get('raiders')!.nebula[0]);
});

test('every exotic has a moving particle effect and a flavour line', () => {
  const exotics = [...data.weapons.values()].filter((w) => w.rarity === 'exotic');
  expect(exotics.length).toBeGreaterThanOrEqual(10);
  for (const w of exotics) {
    expect(w.fx, w.id).toBeDefined();
    expect(w.flavor, w.id).toBeTruthy();
  }
  // Every exotic looks different.
  expect(new Set(exotics.map((w) => w.fx!.style)).size).toBe(exotics.length);
});
