// Templated run-log lines.
import type { GameData } from '../data';
import type { LogOutcome } from '../data/schemas';
import type { Rng } from './rng';

export function logLine(data: GameData, rng: Rng, outcome: LogOutcome, factionId: string, vars: Record<string, string>): string {
  const own = data.logTemplates.filter((t) => t.outcome === outcome && t.faction === factionId);
  const any = data.logTemplates.filter((t) => t.outcome === outcome && t.faction === 'any');
  // Prefer faction flavour two times out of three when both exist.
  const pool = own.length && (!any.length || rng.chance(0.67)) ? own : any;
  if (!pool.length) return '';
  return rng.pick(pool).text.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? `{${k}}`);
}
