// Save-state schema (zod), used to validate imports and to type the whole game state.
// Bump CURRENT_VERSION and add a migration in migrations.ts whenever this shape changes.
import { z } from 'zod';

export const CURRENT_VERSION = 7;

const Counts = z.record(z.string(), z.number());

/** What one log line found. Rare finds show as "?" until the squad is home. */
export const LogFinds = z.object({ items: Counts, weapons: z.array(z.string()), blueprints: z.array(z.string()), signals: z.array(z.string()), frames: z.array(z.string()).optional() });
export const LogEntry = z.object({
  at: z.number(),
  text: z.string(),
  tone: z.enum(['info', 'good', 'bad', 'event']).optional(),
  art: z.string().optional(),
  finds: LogFinds.optional(),
});

export const WeaponInstance = z.object({ uid: z.string(), defId: z.string(), level: z.number().int(), perks: z.array(z.string()) });

export const PityState = z.object({ sinceLegendary: z.number().int(), sinceExotic: z.number().int(), pulls: z.number().int() });

export const ExoticSignal = z.object({
  uid: z.string(),
  weaponDefId: z.string(),
  obtainedAt: z.number(),
  /** encrypted -> decoding (Signal Decoder) -> active (quest steps). Unlocking removes the signal and grants the weapon. */
  status: z.enum(['encrypted', 'decoding', 'active']),
  decodeEndsAt: z.number().optional(),
  /** Steps completed so far. */
  step: z.number().int(),
});

export const RobotCondition = z.enum(['ok', 'damaged', 'critical']);

export const HistoryEntry = z.object({ expeditionId: z.string(), at: z.number(), locationId: z.string(), factionId: z.string(), lines: z.array(z.string()) });

export const Robot = z.object({
  uid: z.string(),
  name: z.string(),
  /** Roster entry (droids.json). Rarity, signature perk and doctrine come from it. */
  droidId: z.string(),
  chassisId: z.string(),
  /** Bonus perks rolled at reactivation (droidPerks.json); count = the rarity's bonusPerks. */
  perks: z.array(z.string()),
  /** A duplicate frame's roll, waiting for the player to keep it or the current one. */
  pendingRoll: z.array(z.string()).optional(),
  /** Current health. While docked it regenerates from hpAt (see core/droids.ts hpNow). */
  hp: z.number(),
  /** Game time `hp` was last written while docked; unset while deployed. */
  hpAt: z.number().optional(),
  level: z.number().int(),
  xp: z.number(),
  weaponUid: z.string().nullable(),
  condition: RobotCondition,
  history: z.array(HistoryEntry),
  counters: Counts,
  traits: z.array(z.string()),
  /** Traits earned while all trait slots were full; the player can swap one in or dismiss it. */
  pendingTraits: z.array(z.string()),
  /** Game time a critical robot is destroyed unless a repair has started. */
  destroyAt: z.number().optional(),
  /** Names of the robots whose Memory Cores this one carries, oldest first. */
  lineage: z.array(z.string()),
  /** Times ascended (reset from max level). Defaulted, so older saves load without a migration. */
  rank: z.number().int().default(0),
});

/** What a destroyed robot leaves behind. */
export const MemoryCore = z.object({
  uid: z.string(),
  robotName: z.string(),
  droidId: z.string().optional(),
  chassisId: z.string(),
  level: z.number().int(),
  traits: z.array(z.string()),
  history: z.array(HistoryEntry),
  lineage: z.array(z.string()),
  destroyedAt: z.number(),
});

/** A timed Engineering Bay job. */
export const WorkshopJob = z.discriminatedUnion('kind', [
  z.object({ uid: z.string(), kind: z.literal('repair'), robotUid: z.string(), startedAt: z.number(), endsAt: z.number() }),
  z.object({
    uid: z.string(),
    kind: z.literal('build'),
    /** The droid this job brings online: assembled (a random Common) or reactivated from a frame. */
    droidId: z.string(),
    /** Reactivating a dormant frame (vs assembling from scrap). */
    frame: z.boolean().optional(),
    /** Memory Core installed into the new chassis, with the one trait it carries forward. */
    core: MemoryCore.optional(),
    coreTrait: z.string().optional(),
    startedAt: z.number(),
    endsAt: z.number(),
  }),
]);

export const JumpshipInstance = z.object({ uid: z.string(), defId: z.string(), name: z.string(), durability: z.number() });

export const Hold = z.object({
  items: Counts,
  weapons: z.array(z.string()),
  blueprints: z.array(z.string()),
  /** Exotic weapon ids whose signals were recovered on this run. */
  signals: z.array(z.string()),
  /** Dormant droid frames (droid ids). They take no cargo. */
  frames: z.array(z.string()).default([]),
});

/** A dormant droid frame waiting in storage for reactivation. */
export const Frame = z.object({ uid: z.string(), droidId: z.string(), obtainedAt: z.number() });

export const ExpeditionStatus = z.enum(['inPhase', 'awaitingComms', 'returning', 'complete']);
export const ExtractReason = z.enum(['player', 'timeout', 'forced', 'final', 'wiped']);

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
  /** Encounters: the current phase started at phaseStartedAt and is split into encountersInPhase equal steps. */
  phaseStartedAt: z.number().optional(),
  encountersInPhase: z.number().int().optional(),
  /** Encounters already resolved in the current phase. */
  encounter: z.number().int().optional(),
  commsDeadline: z.number().optional(),
  returnAt: z.number().optional(),
  completedAt: z.number().optional(),
  threat: z.number(),
  hold: Hold,
  log: z.array(LogEntry),
  extractReason: ExtractReason.optional(),
  divertsThisWindow: z.number().int(),
  adapted: z.boolean(),
  /** Materials Raiders stole from the hold on the way out. */
  stolen: Counts.optional(),
  /** Launched against this week's Incursion faction. */
  incursion: z.boolean().optional(),
  /** Launched at a Static-contested node. */
  contested: z.boolean().optional(),
  /** Log templates already used on this run, so lines don't repeat. */
  usedTemplates: z.array(z.string()).optional(),
  /** What a forced extraction or a wipe cost the hold. */
  lostOnForced: Hold.optional(),
  /** Ammo left per droid uid. */
  ammo: z.record(z.string(), z.number()),
  /** Extra ammo crates still packed. */
  crates: z.number().int(),
  /** Droids at 0 health: they stop fighting and ride home. */
  downed: z.array(z.string()),
  /** Encounters won and lost so far. */
  wins: z.number().int(),
  fails: z.number().int(),
  /** Flight plan chosen at launch: phases to push through before the first comms window. */
  plannedPhases: z.number().int().optional(),
  /** When the exfil encounter on the way home happens. */
  exfilAt: z.number().optional(),
  /** Deep Haul bonus paid on landing. */
  deepHaul: Counts.optional(),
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
  version: z.literal(7),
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
  settings: z.object({
    devTools: z.boolean(),
    reduceMotion: z.boolean(),
    sound: z.boolean(),
    volume: z.number().min(0).max(1),
    haptics: z.boolean(),
    notifications: z.boolean(),
    /** Real time of the last save export, for the backup reminder. */
    lastExportAt: z.number().default(0),
  }),
  pity: z.record(z.string(), PityState),
  signals: z.array(ExoticSignal),
  gachaPulls: z.number().int(),
  ship: z.object({
    segments: z.number().int(),
    rooms: z.array(RoomInstance),
    /** Exotic weapon ids on display in the Trophy Deck. Defaulted, so older saves load without a migration. */
    trophies: z.array(z.string()).default([]),
  }),
  blueprints: z.array(BlueprintEntry),
  frames: z.array(Frame),
  constructions: z.array(Construction),
  memoryCores: z.array(MemoryCore),
  workshop: z.array(WorkshopJob),
  /** First-run guidance progress. Older saves default to finished, so only new games see it. */
  tutorial: z.object({ done: z.array(z.string()), off: z.boolean() }).default({ done: [], off: true }),
  /** Lifetime counters for the Logbook (core/stats.ts). Defaulted, so older saves load without a migration. */
  stats: Counts.default({}),
  /** Star map: where the mothership is, and when each Static node was last cleared (dayKey). Defaulted. */
  starMap: z.object({ system: z.string().optional(), clearedAt: z.record(z.string(), z.string()), cleared: z.number().int() }).default({ clearedAt: {}, cleared: 0 }),
  /** Lore fragment ids recovered (lore.json), in order found. Defaulted, so older saves load without a migration. */
  lore: z.array(z.string()).default([]),
  /** Daily contracts done today and this week's track (core/contracts.ts). Defaulted, so older saves load without a migration. */
  contracts: z
    .object({ dayKey: z.string(), done: z.array(z.string()), weekKey: z.string(), points: z.number(), claimed: z.array(z.number().int()) })
    .default({ dayKey: '', done: [], weekKey: '', points: 0, claimed: [] }),
});

export type LogEntry = z.infer<typeof LogEntry>;
export type WeaponInstance = z.infer<typeof WeaponInstance>;
export type PityState = z.infer<typeof PityState>;
export type ExoticSignal = z.infer<typeof ExoticSignal>;
export type RoomInstance = z.infer<typeof RoomInstance>;
export type BlueprintEntry = z.infer<typeof BlueprintEntry>;
export type Construction = z.infer<typeof Construction>;
export type Robot = z.infer<typeof Robot>;
export type Frame = z.infer<typeof Frame>;
export type MemoryCore = z.infer<typeof MemoryCore>;
export type WorkshopJob = z.infer<typeof WorkshopJob>;
export type HistoryEntry = z.infer<typeof HistoryEntry>;
export type RobotCondition = z.infer<typeof RobotCondition>;
export type JumpshipInstance = z.infer<typeof JumpshipInstance>;
export type Hold = z.infer<typeof Hold>;
export type Expedition = z.infer<typeof Expedition>;
export type ExtractReason = z.infer<typeof ExtractReason>;
export type SaveState = z.infer<typeof SaveState>;
