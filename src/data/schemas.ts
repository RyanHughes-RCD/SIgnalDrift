// zod schemas for every data file. Types used across the game are inferred from these,
// so the JSON files and the code can never drift apart silently.
import { z } from 'zod';

export const Id = z.string().min(1);
export const Rarity = z.enum(['common', 'rare', 'legendary', 'exotic']);
const Range = z.tuple([z.number(), z.number()]);
const Cost = z.record(z.string(), z.number().nonnegative());

export const ModifierStat = z.enum([
  'power',
  'threatGain',
  'loot',
  'cargo',
  'phaseTime',
  'threatTolerance',
  'commsWindows',
  'damageChance',
]);

export const Modifier = z.object({
  stat: ModifierStat,
  op: z.enum(['mult', 'add']),
  value: z.number(),
  when: z
    .object({
      element: Id.optional(),
      faction: Id.optional(),
      solo: z.boolean().optional(),
      squadSizeMin: z.number().int().optional(),
      weakness: z.boolean().optional(),
    })
    .optional(),
});

export const Balance = z.object({
  rotation: z.object({
    resetHourLocal: z.number().int().min(0).max(23),
    epoch: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    maxConsecutiveDays: z.number().int().min(1),
    coverageWindowDays: z.number().int().min(1),
  }),
  expedition: z.object({
    maxPhases: z.number().int().min(1),
    returnMinutes: z.number().positive(),
    commsTimeoutMinutes: z.number().positive(),
    threatMax: z.number().positive(),
    threatNoise: Range,
    durabilityLossPerPhase: z.number().nonnegative(),
    durabilityLossStrugglingPhase: z.number().nonnegative(),
    forcedExtraction: z.object({
      holdLossPct: z.number().min(0).max(1),
      durabilityLoss: z.number().nonnegative(),
      robotCriticalChance: z.number().min(0).max(1),
    }),
    ratio: z.object({
      lootMultMin: z.number(),
      lootMultMax: z.number(),
      threatMultMin: z.number(),
      threatMultMax: z.number(),
      damageChanceBelowRatio1: z.number(),
      damageChanceCap: z.number(),
      dominantAt: z.number(),
      strugglingBelow: z.number(),
    }),
    maxDivertsPerWindow: z.number().int().min(0),
  }),
  loot: z.object({
    blueprintChanceByPhase: z.array(z.number()),
    blueprintBonusPerThreatAbove50: z.number(),
    rareComponent: z.object({ minPhase: z.number(), minThreat: z.number(), chance: z.number() }),
    logLinesPerPhase: Range,
  }),
  robots: z.object({
    damagedPowerMult: z.number(),
    xpPerPhase: z.number(),
    xpPerLevel: z.number().positive(),
    powerPerLevel: z.number(),
    maxLevel: z.number().int(),
    repairCost: z.object({ damaged: Cost, critical: Cost }),
  }),
  jumpships: z.object({ repairCostPerPoint: Cost }),
  gacha: z.object({
    rates: z.object({ common: z.number(), rare: z.number(), legendary: z.number(), exotic: z.number() }),
    featuredShare: z.number().min(0).max(1),
    pity: z.object({
      legendaryHard: z.number().int().min(1),
      exoticSoftStart: z.number().int().min(1),
      exoticSoftStep: z.number().min(0),
      exoticHard: z.number().int().min(1),
    }),
    multiPull: z.object({ count: z.number().int().min(2), guaranteeRareOrBetter: z.boolean() }),
    cachesPerPull: z.object({ factionBanner: z.number().int().min(1), standardBanner: z.number().int().min(1) }),
    shardYield: z.object({ common: Cost, rare: Cost, legendary: Cost, exotic: Cost }),
    standardBannerName: z.string(),
    standardBannerArt: z.string().regex(/^art\/[a-z0-9_\/-]+\.png$/).optional(),
    factionBannerName: z.string(),
  }),
  weapons: z.object({
    perkSlots: z.object({ common: z.number().int(), rare: z.number().int(), legendary: z.number().int(), exotic: z.number().int() }),
    masterwork: z.object({ maxLevel: z.number().int().min(1), shardCostPerLevel: z.array(z.number()), powerPerLevel: z.number() }),
    rerollCost: Cost,
  }),
  dev: z.object({ timeMultipliers: z.array(z.number().positive()) }),
});

// Path to a sprite under public/, e.g. "art/weapons/static_lance.png". Optional: without it the placeholder is drawn.
export const Art = z.string().regex(/^art\/[a-z0-9_\/-]+\.png$/);

export const Element = z.object({ id: Id, name: z.string(), color: z.string(), art: Art.optional() });

export const ThreatBehaviour = z.discriminatedUnion('type', [
  z.object({ type: z.literal('steady') }),
  z.object({ type: z.literal('escalating'), perPhaseIncrease: z.number() }),
  z.object({ type: z.literal('adaptive'), lookbackRuns: z.number().int().min(1), sameLoadoutMult: z.number() }),
]);

export const Faction = z.object({
  id: Id,
  name: z.string(),
  theme: z.string(),
  color: z.string(),
  elementMultipliers: z.record(z.string(), z.number()),
  threatBehaviour: ThreatBehaviour,
  lootTable: Id,
  rareComponent: Id.nullable(),
  enabled: z.boolean(),
  art: Art.optional(),
});

export const Location = z.object({
  id: Id,
  name: z.string(),
  system: z.string(),
  factionRoster: z.array(Id).min(1),
  phaseMinutes: z.number().positive(),
  phaseDifficulty: z.array(z.number().positive()).min(1),
  baseThreatPerPhase: z.number().nonnegative(),
  planet: z.object({ color: z.string(), size: z.number() }),
  art: Art.optional(),
});

export const Material = z.object({
  id: Id,
  name: z.string(),
  kind: z.enum(['currency', 'material', 'component', 'cache', 'token']),
  rarity: Rarity,
  faction: Id.nullable(),
  color: z.string(),
  art: Art.optional(),
});

export const LootDrop = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('material'), id: Id }),
  z.object({ kind: z.literal('weapon'), id: Id }),
]);

export const LootTable = z.object({
  id: Id,
  rolls: Range,
  entries: z
    .array(
      z.object({
        drop: LootDrop,
        phaseWeights: z.array(z.number().nonnegative()).min(1),
        qty: Range,
      }),
    )
    .min(1),
});

export const WeaponDef = z.object({
  id: Id,
  name: z.string(),
  element: Id,
  rarity: Rarity,
  family: z.string(),
  baseDamage: z.number().positive(),
  faction: Id.nullable(),
  intrinsicPerk: Id.nullable(),
  art: Art.optional(),
});

export const Perk = z.object({
  id: Id,
  name: z.string(),
  description: z.string(),
  families: z.array(z.string()).min(1),
  intrinsic: z.boolean().optional(),
  modifiers: z.array(Modifier),
});

export const Chassis = z.object({
  id: Id,
  name: z.string(),
  role: z.string(),
  basePower: z.number().positive(),
  cargo: z.number().nonnegative(),
  modifiers: z.array(Modifier),
  buildCost: Cost,
  color: z.string(),
  // Variants: each robot picks one from its uid, so a squad of the same chassis still looks mixed.
  art: z.array(Art).optional(),
});

export const JumpshipClass = z.object({ id: Id, name: z.string(), modifiers: z.array(Modifier) });

export const JumpshipDef = z.object({
  id: Id,
  name: z.string(),
  class: Id,
  seats: z.number().int().min(1).max(3),
  cargo: z.number().nonnegative(),
  maxDurability: z.number().positive(),
  affinity: z.array(Modifier),
  buildCost: Cost.nullable(),
  art: Art.optional(),
});

export const DivertEvent = z.object({
  id: Id,
  name: z.string(),
  weight: z.number().positive(),
  text: z.string(),
  outcomes: z
    .array(
      z.object({
        chance: z.number().min(0).max(1),
        text: z.string(),
        threat: z.number().optional(),
        loot: z.object({ table: z.string(), rolls: z.number().int().min(0) }).optional(),
        robotDamageChance: z.number().min(0).max(1).optional(),
      }),
    )
    .min(1),
});

export const LogOutcome = z.enum(['dominant', 'even', 'struggling', 'extract', 'forced', 'timeout']);
export const LogTemplate = z.object({
  id: Id,
  faction: z.string(),
  outcome: LogOutcome,
  text: z.string(),
});

export const NameParts = z.object({ prefixes: z.array(z.string()).min(1), numbers: Range });

export const Starter = z.object({
  materials: Cost,
  jumpships: z.array(Id),
  robots: z.array(z.object({ chassis: Id, weapon: Id.nullable() })),
  weapons: z.array(Id),
});

export type Modifier = z.infer<typeof Modifier>;
export type ModifierStat = z.infer<typeof ModifierStat>;
export type Balance = z.infer<typeof Balance>;
export type Element = z.infer<typeof Element>;
export type Faction = z.infer<typeof Faction>;
export type Location = z.infer<typeof Location>;
export type Material = z.infer<typeof Material>;
export type LootTable = z.infer<typeof LootTable>;
export type WeaponDef = z.infer<typeof WeaponDef>;
export type Perk = z.infer<typeof Perk>;
export type Chassis = z.infer<typeof Chassis>;
export type JumpshipClass = z.infer<typeof JumpshipClass>;
export type JumpshipDef = z.infer<typeof JumpshipDef>;
export type DivertEvent = z.infer<typeof DivertEvent>;
export type LogOutcome = z.infer<typeof LogOutcome>;
export type LogTemplate = z.infer<typeof LogTemplate>;
export type NameParts = z.infer<typeof NameParts>;
export type Starter = z.infer<typeof Starter>;
export type Rarity = z.infer<typeof Rarity>;
