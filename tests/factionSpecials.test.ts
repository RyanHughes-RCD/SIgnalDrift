import { expect, test } from 'vitest';
import { data, fresh } from './helpers';
import { Rng } from '../src/core/rng';
import { encounterSpecials, extractionSpecials } from '../src/core/factionSpecials';
import type { Expedition } from '../src/state/types';

function run(factionId: string, over: Partial<Expedition> = {}): Expedition {
  return {
    id: 'x', locationId: 'luna_outpost', factionId, jumpshipUid: 'j', robotUids: [], loadoutKey: '', launchedAt: 0,
    phase: 3, status: 'inPhase', threat: 50, hold: { items: { scrap: 100, credits: 200, cache_raiders: 3 }, weapons: [], blueprints: [], signals: [] },
    log: [], divertsThisWindow: 0, adapted: false, ...over,
  } as Expedition;
}

test('the three new factions each have a special', () => {
  for (const id of ['raiders', 'choir', 'hollow']) expect(data.factions.get(id)!.specials.length, id).toBeGreaterThan(0);
  expect(data.factions.get('brood')!.specials).toEqual([]);
});

test('Raiders sometimes steal materials and credits, never caches', () => {
  let hits = 0;
  for (let i = 0; i < 200; i++) {
    const e = run('raiders');
    const lines = extractionSpecials(data, e, new Rng(`t${i}`));
    if (!lines.length) continue;
    hits++;
    expect(e.stolen!.scrap).toBeGreaterThan(0);
    expect(e.hold.items.scrap + e.stolen!.scrap).toBe(100);
    expect(e.hold.items.cache_raiders).toBe(3);
  }
  expect(hits).toBeGreaterThan(40);
  expect(hits).toBeLessThan(160);
  expect(extractionSpecials(data, run('brood'), new Rng('x'))).toEqual([]);
});

test('Choir lore arrives in order and never repeats; Hollow surges add Threat', () => {
  const s = fresh();
  for (let i = 0; i < 400 && s.lore.length < data.lore.size; i++) encounterSpecials(data, s, run('choir'), new Rng(`c${i}`), 3);
  expect(s.lore).toEqual([...data.lore.keys()]);
  let surged = 0;
  for (let i = 0; i < 100; i++) {
    const e = run('hollow');
    if (encounterSpecials(data, s, e, new Rng(`h${i}`), 3).length) {
      surged++;
      expect(e.threat).toBeGreaterThan(50);
    }
  }
  expect(surged).toBeGreaterThan(0);
  const early = run('hollow', { phase: 1 });
  for (let i = 0; i < 50; i++) encounterSpecials(data, s, early, new Rng(`e${i}`), 3);
  expect(early.threat).toBe(50);
});
