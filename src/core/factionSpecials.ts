// Faction specials (factions.json `specials`): Raider hold theft on the way out, Choir lore fragments,
// Hollow void surges. Each function returns log lines for expedition.ts to write.
import type { GameData } from '../data';
import type { Expedition, SaveState } from '../state/types';
import type { Rng } from './rng';

export interface SpecialLine { text: string; tone: 'bad' | 'event'; items?: Record<string, number> }

/** Per-encounter chance that gives the same chance over a phase of n encounters. */
function perEncounter(p: number, n: number) {
  return p <= 0 ? 0 : p >= 1 ? 1 : 1 - Math.pow(1 - p, 1 / n);
}

/** Next lore fragment not yet found, in data order. */
export function nextLore(data: GameData, state: SaveState): string | undefined {
  return [...data.lore.keys()].find((id) => !state.lore.includes(id));
}

/** Specials that can fire during an encounter. Mutates exp.threat and state.lore. */
export function encounterSpecials(data: GameData, state: SaveState, exp: Expedition, rng: Rng, encountersInPhase: number): SpecialLine[] {
  const out: SpecialLine[] = [];
  for (const sp of data.factions.get(exp.factionId)?.specials ?? []) {
    if (sp.type === 'loreDrop') {
      const id = nextLore(data, state);
      if (id && rng.chance(perEncounter(sp.chancePerPhase, encountersInPhase))) {
        state.lore.push(id);
        out.push({ text: `${sp.text} Lore recovered: "${data.lore.get(id)!.title}".`, tone: 'event' });
      }
    }
    if (sp.type === 'voidSurge' && exp.phase >= sp.minPhase && rng.chance(perEncounter(sp.chancePerPhase, encountersInPhase))) {
      exp.threat += sp.threat;
      out.push({ text: `${sp.text} Threat +${sp.threat}.`, tone: 'bad' });
    }
  }
  return out;
}

/** Raider theft as the squad leaves. Removes the stolen share from the hold and records it on exp.stolen. */
export function extractionSpecials(data: GameData, exp: Expedition, rng: Rng): SpecialLine[] {
  const out: SpecialLine[] = [];
  for (const sp of data.factions.get(exp.factionId)?.specials ?? []) {
    if (sp.type !== 'holdTheft') continue;
    if (!rng.chance(Math.min(1, sp.chance + sp.chancePerThreat * exp.threat))) continue;
    const share = rng.range(sp.stealMin, sp.stealMax);
    const stolen: Record<string, number> = {};
    for (const [id, qty] of Object.entries(exp.hold.items)) {
      if (data.materials.get(id)?.kind !== 'material' && id !== 'credits') continue;
      const n = Math.floor(qty * share);
      if (n > 0) {
        stolen[id] = n;
        exp.hold.items[id] = qty - n;
      }
    }
    if (Object.keys(stolen).length) {
      exp.stolen = stolen;
      out.push({ text: `${sp.text} They took about ${Math.round(share * 100)}% of the materials.`, tone: 'bad', items: stolen });
    }
  }
  return out;
}

/** One-line summary for the Bridge. */
export function describeSpecial(sp: import('../data/schemas').FactionSpecial): string {
  switch (sp.type) {
    case 'holdTheft': return 'Raids the hold on extraction';
    case 'loreDrop': return 'Sings lore fragments';
    case 'voidSurge': return `Threat surges from phase ${sp.minPhase}`;
  }
}
