// Templated run-log lines.
import type { GameData } from '../data';
import type { LogOutcome } from '../data/schemas';
import type { Rng } from './rng';

/** Pass `run` (anything with usedTemplates) to avoid repeating a line within one expedition. */
export function logLine(data: GameData, rng: Rng, outcome: LogOutcome, factionId: string, vars: Record<string, string>, run?: { usedTemplates?: string[] }): string {
  const used = new Set(run?.usedTemplates ?? []);
  const ownAll = data.logTemplates.filter((t) => t.outcome === outcome && t.faction === factionId);
  const anyAll = data.logTemplates.filter((t) => t.outcome === outcome && t.faction === 'any');
  // Unused lines first; only repeat once every line for this outcome has been used on this run.
  let own = ownAll.filter((t) => !used.has(t.id));
  let any = anyAll.filter((t) => !used.has(t.id));
  if (!own.length && !any.length) {
    own = ownAll;
    any = anyAll;
  }
  // Prefer faction flavour two times out of three when both exist.
  const pool = own.length && (!any.length || rng.chance(0.67)) ? own : any;
  if (!pool.length) return '';
  const t = rng.pick(pool);
  if (run) run.usedTemplates = [...(run.usedTemplates ?? []), t.id];
  return t.text.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? `{${k}}`);
}
