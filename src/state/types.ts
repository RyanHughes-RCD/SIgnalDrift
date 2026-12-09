// Save-state schema (zod), used to validate imports and to type the whole game state.
// Bump CURRENT_VERSION and add a migration in migrations.ts whenever this shape changes.
import { z } from 'zod';

export const CURRENT_VERSION = 4;

const Counts = z.record(z.string(), z.number());

export const LogEntry = z.object({ at: z.number(), text: z.string(), tone: z.enum(['info', 'good', 'bad', 'event']).optional() });

export const WeaponInstance = z.object({ uid: z.string(), defId: z.string(), level: z.number().int(), perks: z.array(z.string()) });

export const PityState = z.object({ sinceLegendary: z.number().int(), sinceExotic: z.number().int(), pulls: z.number().int() });

export const ExoticSignal = z.object({ uid: z.string(), weaponDefId: z.string(), obtainedAt: z.number(), step: z.number().int() });

export const RobotCondition = z.enum(['ok', 'damaged', 'critical']);

export const Robot = z.object({
  uid: z.string(),
  name: z.string(),
  chassisId: z.string(),
  level: z.number().int(),
  xp: z.number(),
  weaponUid: z.string().nullable(),
  condition: RobotCondition,
  history: z.array(z.object({ expeditionId: z.string(), at: z.number(), locationId: z.string(), factionId: z.string(), lines: z.array(z.string()) })),
  counters: Counts,
});

export const JumpshipInstance = z.object({ uid: z.string(), defId: z.string(), name: z.string(), durability: z.number() });

export const Hold = z.object({ items: Counts, weapons: z.array(z.string()), blueprints: z.array(z.string()) });

export const ExpeditionStatus = z.enum(['inPhase', 'awaitingComms', 'returning', 'complete']);
export const ExtractReason = z.enum(['player', 'timeout', 'forced', 'final']);

export const Expedition = z.object({
  id: z.string(),
  locationId: z.string(),
  factionId: z.string(),
  jumpshipUid: z.string(),
  robotUids: z.array(z.string()),
  loadoutKey: z.string(),
  launchedAt: z.number(),
  phase: z.number().int(),
  status: ExpeditionStatus,
  phaseEndsAt: z.number().optional(),
  commsDeadline: z.number().optional(),
  returnAt: z.number().optional(),
  completedAt: z.number().optional(),
  threat: z.number(),
  hold: Hold,
  log: z.array(LogEntry),
  extractReason: ExtractReason.optional(),
  divertsThisWindow: z.number().int(),
  adapted: z.boolean(),
  lostOnForced: Hold.optional(),
});

export const RoomInstance = z.object({ uid: z.string(), roomId: z.string(), x: z.number().int(), y: z.number().int(), level: z.number().int(), spent: Counts });

export const BlueprintEntry = z.object({
  uid: z.string(),
  blueprintId: z.string(),
  status: z.enum(['encrypted', 'decoding', 'known']),
  decodeEndsAt: z.number().optional(),
  obtainedAt: z.number(),
});

export const Construction = z.object({ uid: z.string(), blueprintId: z.string(), deposited: Counts, startedAt: z.number() });

export const SaveState = z.object({
  version: z.literal(4),
  createdAt: z.number(),
  clock: z.object({ multiplier: z.number().positive(), anchorReal: z.number(), anchorGame: z.number() }),
  lastSeen: z.object({ real: z.number(), game: z.number() }),
  lastSimulatedAt: z.number(),
  rotation: z.object({ seedSalt: z.string(), overrides: z.record(z.string(), z.record(z.string(), z.string())) }),
  materials: Counts,
  weapons: z.array(WeaponInstance),
  robots: z.array(Robot),
  jumpships: z.array(JumpshipInstance),
  expeditions: z.array(Expedition),
  reports: z.array(Expedition),
  recentLoadouts: z.record(z.string(), z.array(z.string())),
  settings: z.object({ devTools: z.boolean(), reduceMotion: z.boolean() }),
  pity: z.record(z.string(), PityState),
  signals: z.array(ExoticSignal),
  gachaPulls: z.number().int(),
  ship: z.object({ segments: z.number().int(), rooms: z.array(RoomInstance) }),
  blueprints: z.array(BlueprintEntry),
  constructions: z.array(Construction),
});

export type LogEntry = z.infer<typeof LogEntry>;
export type WeaponInstance = z.infer<typeof WeaponInstance>;
export type PityState = z.infer<typeof PityState>;
export type ExoticSignal = z.infer<typeof ExoticSignal>;
export type RoomInstance = z.infer<typeof RoomInstance>;
export type BlueprintEntry = z.infer<typeof BlueprintEntry>;
export type Construction = z.infer<typeof Construction>;
export type Robot = z.infer<typeof Robot>;
export type RobotCondition = z.infer<typeof RobotCondition>;
export type JumpshipInstance = z.infer<typeof JumpshipInstance>;
export type Hold = z.infer<typeof Hold>;
export type Expedition = z.infer<typeof Expedition>;
export type ExtractReason = z.infer<typeof ExtractReason>;
export type SaveState = z.infer<typeof SaveState>;
