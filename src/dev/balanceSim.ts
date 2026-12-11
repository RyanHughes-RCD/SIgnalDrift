// "Simulate N runs" balance report: always pushes to the deepest phase, then extracts.
import type { GameData } from '../data';
import type { SaveState } from '../state/types';
import { launch, chooseComms } from '../core/expedition';
import { advance } from '../core/simulate';
import { holdLoad } from '../core/loot';
import { dayKeyFor } from '../core/rotation';
import { robotMaxHp, setHp } from '../core/droids';

export interface SimReport {
  runs: number;
  forcedPct: number;
  wipedPct: number;
  /** Average health share the squad came home with. */
  avgEndHpPct: number;
  avgFails: number;
  avgDeepHaulCredits: number;
  frameRuns: number;
  avgPhaseReached: number;
  avgThreat: number;
  avgCargoUnits: number;
  avgCredits: number;
  avgCaches: number;
  rareComponentRuns: number;
  blueprintRuns: number;
  damagedRobotPct: number;
  criticalRobotPct: number;
  /** Average units of each item brought home per run. */
  avgItems: Record<string, number>;
}

export function simulateRuns(
  data: GameData,
  base: SaveState,
  opts: { locationId: string; factionId: string; jumpshipUid: string; robotUids: string[]; runs: number; pushTo?: number },
): SimReport {
  const pushTo = opts.pushTo ?? data.balance.expedition.maxPhases;
  const items: Record<string, number> = {};
  let wiped = 0, endHp = 0, fails = 0, haul = 0, frames = 0;
  let blueprints = 0, forced = 0, phases = 0, threat = 0, cargo = 0, credits = 0, caches = 0, rare = 0, damaged = 0, critical = 0, robotRuns = 0;
  for (let i = 0; i < opts.runs; i++) {
    const s = structuredClone(base);
    s.expeditions = [];
    // Fresh, healthy squad each run so runs are independent.
    for (const r of s.robots) {
      setHp(data, r, robotMaxHp(data, r));
      r.hpAt = s.lastSimulatedAt;
      r.destroyAt = undefined;
    }
    for (const j of s.jumpships) j.durability = data.jumpships.get(j.defId)!.maxDurability;
    let now = s.lastSimulatedAt;
    const day = dayKeyFor(now, data.balance.rotation.resetHourLocal);
    s.rotation.overrides[day] = { ...(s.rotation.overrides[day] ?? {}), [opts.locationId]: opts.factionId };
    s.recentLoadouts = {};
    // Park the mothership in the location's system so it's in jump range.
    s.starMap.system = data.locations.get(opts.locationId)!.system;
    const exp = launch(data, s, { locationId: opts.locationId, jumpshipUid: opts.jumpshipUid, robotUids: opts.robotUids }, now, `sim${i}`);
    for (let guard = 0; guard < 40; guard++) {
      const e = s.expeditions.find((x) => x.id === exp.id);
      if (!e) break;
      const at = e.phaseEndsAt ?? e.returnAt ?? now;
      now = Math.max(now, at);
      advance(data, s, now);
      const cur = s.expeditions.find((x) => x.id === exp.id);
      if (cur?.status === 'awaitingComms') chooseComms(data, s, cur.id, cur.phase < pushTo ? 'push' : 'extract', now);
    }
    const rep = s.reports.find((x) => x.id === exp.id)!;
    if (rep.extractReason === 'forced') forced++;
    if (rep.extractReason === 'wiped') wiped++;
    fails += rep.fails;
    haul += rep.deepHaul?.credits ?? 0;
    if (rep.hold.frames.length) frames++;
    if (rep.hold.blueprints.length) blueprints++;
    phases += rep.phase;
    threat += rep.threat;
    cargo += holdLoad(data, rep.hold);
    credits += rep.hold.items.credits ?? 0;
    for (const [id, q] of Object.entries(rep.hold.items)) {
      items[id] = (items[id] ?? 0) + q;
      const m = data.materials.get(id);
      if (m?.kind === 'cache') caches += q;
      if (m?.kind === 'component' && q > 0) rare++;
    }
    for (const uid of opts.robotUids) {
      const r = s.robots.find((x) => x.uid === uid)!;
      robotRuns++;
      endHp += r.hp / robotMaxHp(data, r);
      if (r.condition === 'damaged') damaged++;
      if (r.condition === 'critical') critical++;
    }
  }
  const n = opts.runs;
  return {
    runs: n,
    forcedPct: (forced / n) * 100,
    wipedPct: (wiped / n) * 100,
    avgEndHpPct: (endHp / robotRuns) * 100,
    avgFails: fails / n,
    avgDeepHaulCredits: haul / n,
    frameRuns: frames,
    avgPhaseReached: phases / n,
    avgThreat: threat / n,
    avgCargoUnits: cargo / n,
    avgCredits: credits / n,
    avgCaches: caches / n,
    rareComponentRuns: rare,
    blueprintRuns: blueprints,
    damagedRobotPct: (damaged / robotRuns) * 100,
    criticalRobotPct: (critical / robotRuns) * 100,
    avgItems: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v / n])),
  };
}
