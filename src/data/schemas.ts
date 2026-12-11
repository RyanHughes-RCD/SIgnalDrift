// zod schemas for every data file. Types used across the game are inferred from these,
// so the JSON files and the code can never drift apart silently.
import { z } from 'zod';

export const Art = z.string().regex(/^art\/[a-z0-9_\/-]+\.png$/);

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
  /** Damage this droid takes (robot sources), or every droid takes (ship, trophy and run sources). */
  'damageTaken',
  /** Damage every droid in the squad takes, from one droid's perk or chassis. */
  'squadDamageTaken',
  'maxHp',
  'ammoCapacity',
  'ammoUse',
  /** Added to the per-encounter success chance (0.05 = +5 points). */
  'successChance',
  /** Dormant frame drop odds. */
  'frameOdds',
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
      /** The target faction has this tag (factions.json tags), e.g. "swarm". */
      factionTag: z.string().optional(),
      /** The droid's weapon family. */
      family: z.string().optional(),
      /** The location's expedition type (expeditionTypes.json). */
      expeditionType: z.string().optional(),
      /** Droid health as a fraction of max: below / at or above. */
      hpBelow: z.number().min(0).max(1).optional(),
      hpAbove: z.number().min(0).max(1).optional(),
    })
    .optional(),
});

const DroidRarityCfg = z.object({
  bonusPerks: z.number().int().min(0),
  hpMult: z.number().positive(),
  /** Recalibration Cores from the roll you don't keep when a duplicate frame is reactivated. */
  dupeCores: z.number().int().min(0),
  reactivateMinutes: z.number().positive(),
  reactivateCost: Cost,
  /** Reroll one bonus perk. */
  recalibrateCost: Cost,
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
    /** Each phase is a series of encounters this long; each one logs a line and some loot. */
    encounterMinutes: z.number().positive(),
    /** Finds of this rarity or rarer (plus blueprints and signals) show as "?" until the squad is home. */
    revealOnReturnFrom: z.enum(['common', 'rare', 'legendary', 'exotic']),
    returnMinutes: z.number().positive(),
    commsTimeoutMinutes: z.number().positive(),
    threatMax: z.number().positive(),
    threatNoise: Range,
    durabilityLossPerPhase: z.number().nonnegative(),
    durabilityLossStrugglingPhase: z.number().nonnegative(),
    forcedExtraction: z.object({
      holdLossPct: z.number().min(0).max(1),
      durabilityLoss: z.number().nonnegative(),
      /** Each droid loses this share of its max health. */
      robotDamagePct: z.number().min(0).max(1),
    }),
    /** Phases past a location's phaseDifficulty list get this much harder each. */
    deepDifficultyGrowth: z.number().min(1),
    /** Per-encounter success chance: piecewise-linear over [powerRatio, chance] points, minus a penalty as Threat climbs. */
    success: z.object({
      curve: z.array(z.tuple([z.number(), z.number().min(0).max(1)])).min(2),
      min: z.number().min(0).max(1),
      max: z.number().min(0).max(1),
      /** Chance lost when Threat is at threatMax (scales linearly). */
      threatPenaltyAtMax: z.number().min(0).max(1),
    }),
    fail: z.object({ lootMult: z.number().min(0), threatMult: z.number().min(0), successThreatMult: z.number().min(0) }),
    damage: z.object({
      /** Squad damage per failed encounter, per droid standing, by phase (last entry repeats deeper). */
      failByPhase: z.array(z.number().nonnegative()).min(1),
      /** A won encounter still grazes for up to this share of a fail. */
      grazePct: z.number().min(0).max(1),
      noise: Range,
    }),
    /** Loot multiplier per phase deeper: growth^(phase - 1). */
    depthLootGrowth: z.number().min(1),
    /** Paid only when the squad lands after a normal extraction. Grows exponentially with the deepest phase. */
    deepHaul: z.object({
      minPhase: z.number().int().min(1),
      credits: z.number().nonnegative(),
      creditsGrowth: z.number().min(1),
      cache: z.object({ fromPhase: z.number().int().min(1), base: z.number().nonnegative(), growth: z.number().min(1) }),
      frame: z.object({ fromPhase: z.number().int().min(1), chance: z.number().min(0).max(1), growth: z.number().min(1) }),
    }),
    /** Every droid downed: the jumpship pulls out with what's left. */
    wipe: z.object({ holdLossPct: z.number().min(0).max(1), durabilityLoss: z.number().nonnegative() }),
    /** One last encounter on the way home, part-way through the return trip. */
    exfil: z.object({ enabled: z.boolean(), atFraction: z.number().min(0).max(1) }),
    /** Power multiplier for a droid out of ammo. */
    dryPowerMult: z.number().min(0).max(1),
    /** Runs simulated for the comms-window and launch forecasts. */
    forecastSamples: z.number().int().min(10),
    ratio: z.object({
      lootMultMin: z.number(),
      lootMultMax: z.number(),
      threatMultMin: z.number(),
      threatMultMax: z.number(),
      dominantAt: z.number(),
      strugglingBelow: z.number(),
    }),
    maxDivertsPerWindow: z.number().int().min(0),
  }),
  loot: z.object({
    blueprintChanceByPhase: z.array(z.number()),
    blueprintBonusPerThreatAbove50: z.number(),
    rareComponent: z.object({ minPhase: z.number(), minThreat: z.number(), chance: z.number() }),
  }),
  robots: z.object({
    /** Max health +this share per level above 1. */
    hpPerLevel: z.number(),
    /** Below this share of health a droid is "damaged" and loses power, down to lowHpPowerMin at 1 health. */
    lowHpBelow: z.number().min(0).max(1),
    lowHpPowerMin: z.number().min(0).max(1),
    /** Health regained per hour while docked (share of max). Downed (critical) droids need a repair. */
    regenPctPerHour: z.number().min(0),
    xpPerPhase: z.number(),
    xpPerLevel: z.number().positive(),
    powerPerLevel: z.number(),
    maxLevel: z.number().int(),
    /** A max-level robot can ascend: back to level 1 with a permanent rank and a power bonus per rank. */
    ascension: z.object({ maxRank: z.number().int().min(1), powerPerRank: z.number(), cost: z.array(Cost).min(1) }),
    repairCost: z.object({ damaged: Cost, critical: Cost }),
    /** Minutes in the Engineering Bay, before the room's efficiency. */
    repairMinutes: z.object({ damaged: z.number().positive(), critical: z.number().positive() }),
    buildMinutes: z.number().positive(),
    /** A critical robot is destroyed this long after it gets home unless a repair has started. */
    criticalDestroyHours: z.number().positive(),
    maxTraits: z.number().int().min(1),
    maxHistory: z.number().int().min(1),
    memoryCoreInstallCost: Cost,
    memoryCoreArt: Art.optional(),
  }),
  jumpships: z.object({ repairCostPerPoint: Cost }),
  droids: z.object({
    rarities: z.object({ common: DroidRarityCfg, rare: DroidRarityCfg, legendary: DroidRarityCfg, exotic: DroidRarityCfg }),
    /** Engineering Bay: build a random Common droid you don't own yet. */
    assembleCost: Cost,
    frames: z.object({
      /** Chance per phase (spread over its encounters) of a dormant frame. Index = phase - 1; the last entry repeats. */
      chanceByPhase: z.array(z.number().min(0).max(1)).min(1),
      perThreatAbove50: z.number().min(0),
      /** [common, rare, legendary, exotic] weights by phase. */
      rarityWeightsByPhase: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])).min(1),
      art: Art.optional(),
    }),
  }),
  /** Droid ↔ weapon ↔ expedition type matching. */
  fit: z.object({ linkPowerMult: z.number(), punishedMult: z.number(), perfectMult: z.number() }),
  ammo: z.object({
    /** Every droid starts a run with this much (ammoCapacity modifiers scale it). */
    capacity: z.number().positive(),
    /** Ammo used per encounter by weapon family. */
    useByFamily: z.record(z.string(), z.number().nonnegative()),
    failUseMult: z.number().min(1),
    /** Extra crates packed at launch: each refills a dry droid by `units`, and takes `cargo` space. */
    crate: z.object({ units: z.number().positive(), cargo: z.number().int().min(0), max: z.number().int().min(0) }),
  }),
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
  ship: z.object({
    segmentCols: z.number().int().min(1),
    segmentRows: z.number().int().min(1),
    maxSegments: z.number().int().min(1),
    extensionCosts: z.array(Cost).min(1),
    extensionCostGrowth: z.number().min(1),
    demolishRefund: z.number().min(0).max(1),
    unpoweredMinEfficiency: z.number().min(0).max(1),
    // Optional hull sprites for the mothership canvas; without them the hull is drawn as shapes.
    art: z.object({ bow: z.string().regex(/^art\/[a-z0-9_\/-]+\.png$/), stern: z.string().regex(/^art\/[a-z0-9_\/-]+\.png$/) }).optional(),
    /** Backdrop nebula: always-present base colours plus the colours of today's factions (factions.json nebula). */
    nebula: z.object({ baseColors: z.array(z.string()), /** How many of today's factions (most locations first) tint the nebula. */ factionsShown: z.number().int().min(1), clouds: z.number().int().min(1), alpha: Range, radius: Range }),
    baseStorageCap: z.number().int().min(0),
    adjacency: z.array(
      z.object({ room: z.string(), neighbour: Id, stat: z.enum(['decodeTime', 'repairCost', 'efficiency']), mult: z.number(), label: z.string() }),
    ),
  }),
  blueprints: z.object({ duplicateSalvage: Cost }),
  signals: z.object({
    /** Chance per phase (index = phase - 1) that a phase drops an Exotic Signal. */
    dropChanceByPhase: z.array(z.number().min(0).max(1)),
    /** What a signal for an exotic you already own or track turns into. */
    duplicateSalvage: Cost,
    /** Icon for an Exotic Signal (encrypted or decoding). */
    art: Art.optional(),
    /** Icon for the Choir Archive (lore) list. */
    archiveArt: Art.optional(),
  }),
  /** Local notifications (only while the app is still running in the background). */
  notifications: z.object({ criticalWarningHours: z.number().nonnegative() }),
  dev: z.object({ timeMultipliers: z.array(z.number().positive()) }),
  /** Show the "export a backup" card on the ship after this many real days without an export. */
  backupReminderDays: z.number().positive(),
  /** Star systems: the mothership sits in one; the Bridge's jumpRange sets how many links away squads can launch. */
  starMap: z.object({ art: Art.optional(), startSystem: z.string(), links: z.record(z.string(), z.array(z.string())), jumpCost: Cost }),
  /** The Static: spreads to one node every few days; contested nodes are harder and pay better, and the faction lives only there. */
  static: z.object({
    /** Badge for contested (Static) sectors. */
    art: Art.optional(),
    enabled: z.boolean(),
    /** The faction that holds every contested node and appears nowhere else. */
    faction: Id,
    spreadEveryDays: z.number().int().min(1),
    /** A node stays contested while one of the last this-many pulses landed on it (unless cleared since). */
    activePulses: z.number().int().min(1),
    /** A run that reaches this phase at a contested node without a forced extraction clears it. */
    clearMinPhase: z.number().int().min(1),
    modifiers: z.array(Modifier),
    /** Permanent fleet-wide upgrades, one per node cleared, in order. */
    rewards: z.array(z.object({ label: z.string(), modifiers: z.array(Modifier) })),
  }),
  /** Weekly Incursion: one faction per week is boosted across several locations, with a premium banner. */
  incursion: z.object({
    /** Badge for the Weekly Incursion. */
    art: Art.optional(),
    enabled: z.boolean(),
    /** 0 = Sunday, 1 = Monday. The Incursion changes at the rotation reset on this day. */
    weekStartsOn: z.number().int().min(0).max(6),
    /** Extra locations the Incursion faction is forced onto (where its roster allows). */
    locations: z.number().int().min(0),
    /** Applied to squads fighting the Incursion faction: e.g. power x0.8 (tougher enemies), loot x1.5. */
    modifiers: z.array(Modifier),
    banner: z.object({ name: z.string(), cachesPerPull: z.number().int().min(1), featuredShare: z.number().min(0).max(1), legendaryHard: z.number().int().min(1) }),
  }),
});

// Path to a sprite under public/, e.g. "art/weapons/static_lance.png". Optional: without it the placeholder is drawn.

const PerLevel = z.array(z.number());
export const RoomDef = z.object({
  id: Id,
  name: z.string(),
  size: z.tuple([z.number().int().min(1), z.number().int().min(1)]),
  unique: z.boolean(),
  enabled: z.boolean(),
  color: z.string(),
  description: z.string(),
  costs: z.array(Cost).min(1),
  power: PerLevel,
  effects: z.object({
    previewDays: PerLevel.optional(),
    standardCachesPerPull: PerLevel.optional(),
    repairCostMult: PerLevel.optional(),
    dockingBays: PerLevel.optional(),
    storageBonus: PerLevel.optional(),
    decodeHours: PerLevel.optional(),
    workshopSlots: PerLevel.optional(),
    signalDecodeHours: PerLevel.optional(),
    /** Bridge: how many star-map links away squads can launch. */
    jumpRange: PerLevel.optional(),
    /** Sensor Array: loot multiplier on Static-contested runs. */
    contestedLoot: PerLevel.optional(),
    /** Trophy Deck: how many exotics can be on display. */
    trophySlots: PerLevel.optional(),
  }),
  art: Art.optional(),
});

export const Element = z.object({ id: Id, name: z.string(), color: z.string(), art: Art.optional() });

export const ThreatBehaviour = z.discriminatedUnion('type', [
  z.object({ type: z.literal('steady') }),
  z.object({ type: z.literal('escalating'), perPhaseIncrease: z.number() }),
  z.object({ type: z.literal('adaptive'), lookbackRuns: z.number().int().min(1), sameLoadoutMult: z.number() }),
]);

/** Faction-specific twists on a run, beyond the Threat behaviour. Chances are per phase and spread over its encounters. */
export const FactionSpecial = z.discriminatedUnion('type', [
  // On extraction (any reason), a chance to steal part of every material stack in the hold.
  z.object({ type: z.literal('holdTheft'), chance: z.number().min(0).max(1), chancePerThreat: z.number().min(0), stealMin: z.number().min(0).max(1), stealMax: z.number().min(0).max(1), text: z.string() }),
  // A chance to recover the next unread lore fragment (lore.json).
  z.object({ type: z.literal('loreDrop'), chancePerPhase: z.number().min(0).max(1), text: z.string() }),
  // A chance of a sudden Threat spike, from minPhase on.
  z.object({ type: z.literal('voidSurge'), chancePerPhase: z.number().min(0).max(1), threat: z.number(), minPhase: z.number().int().min(1), text: z.string() }),
]);

export const LoreEntry = z.object({ id: Id, title: z.string(), text: z.string() });

export const Faction = z.object({
  id: Id,
  name: z.string(),
  theme: z.string(),
  /** Free-form tags that modifiers can target with when.factionTag, e.g. "swarm". */
  tags: z.array(z.string()).default([]),
  color: z.string(),
  elementMultipliers: z.record(z.string(), z.number()),
  threatBehaviour: ThreatBehaviour,
  specials: z.array(FactionSpecial).default([]),
  lootTable: Id,
  rareComponent: Id.nullable(),
  enabled: z.boolean(),
  /** Nebula colours used on the mothership backdrop while this faction is in the daily rotation. */
  nebula: z.array(z.string()).min(1),
  art: Art.optional(),
});

export const ExpeditionType = z.object({
  id: Id,
  name: z.string(),
  description: z.string(),
  color: z.string(),
  favoredFamilies: z.array(z.string()),
  punishedFamilies: z.array(z.string()),
  /** Applied to every squad on this type of run. */
  modifiers: z.array(Modifier),
  damageMult: z.number().positive(),
  ammoMult: z.number().positive(),
  /** Extra Threat on a failed encounter. */
  failThreatMult: z.number().positive(),
  frameOddsMult: z.number().min(0),
  art: Art.optional(),
});

export const DroidPerkTag = z.enum(['marksman', 'breacher', 'scrounger', 'bulwark', 'ghost', 'hunter', 'volatile']);

export const DroidPerk = z.object({
  id: Id,
  name: z.string(),
  description: z.string(),
  tags: z.array(DroidPerkTag).min(1),
  modifiers: z.array(Modifier),
  /** A droid's fixed signature perk; never rolled as a bonus perk. */
  signature: z.boolean().optional(),
});

/** When `at` or more of a droid's perks (signature included) share a tag, the highest tier reached applies. */
export const Resonance = z.object({
  tag: DroidPerkTag,
  name: z.string(),
  color: z.string(),
  tiers: z.array(z.object({ at: z.number().int().min(2), modifiers: z.array(Modifier) })).min(1),
});

export const Droid = z.object({
  id: Id,
  name: z.string(),
  chassisId: Id,
  rarity: Rarity,
  signaturePerk: Id,
  /** Bonus perks roll a tag by these weights, then a perk with that tag. */
  perkWeights: z.partialRecord(DroidPerkTag, z.number().nonnegative()),
  doctrine: z.object({ families: z.array(z.string()).min(1), expeditionTypes: z.array(Id).min(1) }),
  bio: z.string(),
  art: Art.optional(),
});

export const Location = z.object({
  id: Id,
  /** Expedition type (expeditionTypes.json). */
  type: Id,
  name: z.string(),
  system: z.string(),
  /** Rough difficulty band shown on the Bridge (1 = easiest). */
  tier: z.number().int().min(1).default(1),
  description: z.string().optional(),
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

/** Moving particle effect drawn over a weapon's sprite (exotics). Styles are drawn in src/render/exoticFx.ts. */
export const WeaponFx = z.object({
  style: z.enum(['embers', 'bubbles', 'sparks', 'lightning', 'chain', 'burst', 'notes', 'inward', 'orbit', 'flock', 'rays', 'rings', 'bounce']),
  colors: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).min(1),
  /** Particle count multiplier. */
  density: z.number().positive().optional(),
  /** Animation speed multiplier. */
  speed: z.number().positive().optional(),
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
  /** Lore line shown with the weapon. */
  flavor: z.string().optional(),
  /** Exotics: the fleet-wide bonus this weapon gives while on display in the Trophy Deck. */
  trophy: z.array(Modifier).optional(),
  fx: WeaponFx.optional(),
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
  maxHp: z.number().positive(),
  /** Share of incoming fire this frame draws (1 = average). */
  aggro: z.number().positive(),
  color: z.string(),
  // Variants: each robot picks one from its uid, so a squad of the same chassis still looks mixed.
  art: z.array(Art).optional(),
});

/** How a robot earns a trait. Checked when it gets home from a run. */
export const TraitEarn = z.discriminatedUnion('type', [
  // Came home not critical from a run against this faction that reached this Threat.
  z.object({ type: z.literal('survivedThreat'), faction: Id, threatMin: z.number(), count: z.number().int().min(1) }),
  // Came home with the hold at cargo capacity.
  z.object({ type: z.literal('fullHoldExtracts'), count: z.number().int().min(1) }),
  // The only robot in a squad of 2+ that did not come home critical.
  z.object({ type: z.literal('lastStanding'), count: z.number().int().min(1) }),
  // Runs finished carrying a weapon of this element.
  z.object({ type: z.literal('runsWithElement'), element: Id, count: z.number().int().min(1) }),
  // Runs finished in total.
  z.object({ type: z.literal('totalRuns'), count: z.number().int().min(1) }),
  // Runs that ended in a forced extraction (Threat hit the limit).
  z.object({ type: z.literal('forcedExtractions'), count: z.number().int().min(1) }),
  // Runs finished against this faction.
  z.object({ type: z.literal('runsVsFaction'), faction: Id, count: z.number().int().min(1) }),
  // Reached this robot level.
  z.object({ type: z.literal('levelReached'), level: z.number().int().min(2) }),
]);

export const Trait = z.object({
  id: Id,
  name: z.string(),
  description: z.string(),
  color: z.string(),
  enabled: z.boolean(),
  earn: TraitEarn,
  modifiers: z.array(Modifier),
  art: Art.optional(),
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
  art: Art.optional(),
});

export const Blueprint = z.object({
  id: Id,
  jumpship: Id,
  rarity: Rarity,
  /** Relative chance among blueprints that can drop (0 = never drops). */
  dropWeight: z.number().nonnegative(),
  minPhase: z.number().int().min(1),
  /** Exotic blueprints arrive encrypted and must be decoded in the Signal Decoder. */
  requiresDecode: z.boolean(),
  cost: Cost,
  art: Art.optional(),
});

export const DivertEvent = z.object({
  id: Id,
  name: z.string(),
  weight: z.number().positive(),
  /** Only offered against these factions (omit = any). */
  factions: z.array(Id).optional(),
  /** Only offered at this phase or deeper. */
  minPhase: z.number().int().min(1).optional(),
  text: z.string(),
  art: Art.optional(),
  outcomes: z
    .array(
      z.object({
        chance: z.number().min(0).max(1),
        text: z.string(),
        threat: z.number().optional(),
        loot: z.object({ table: z.string(), rolls: z.number().int().min(0) }).optional(),
        robotDamageChance: z.number().min(0).max(1).optional(),
        /** Health lost (share of max) by each droid the damage roll hits. */
        robotDamagePct: z.number().min(0).max(1).optional(),
        /** Ammo given to every standing droid. */
        ammo: z.number().optional(),
        /** Health restored to every standing droid (share of max). */
        repair: z.number().min(0).max(1).optional(),
        /** Jumpship durability lost. */
        durability: z.number().optional(),
        /** Chance the outcome recovers an Exotic Signal. */
        signalChance: z.number().min(0).max(1).optional(),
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

/** One breadcrumb step: an expedition condition checked when the squad gets home. */
export const SignalStep = z.object({
  /** Location id, or "any". */
  location: z.string(),
  /** Faction id, or "any". */
  faction: z.string(),
  minPhase: z.number().int().min(1),
  /** At least one robot must carry a weapon of this element. */
  element: Id.optional(),
  /** The run must not end in forced extraction. */
  noForced: z.boolean().optional(),
  /** Fragment text revealed when the step is completed. */
  fragment: z.string(),
});

export const SignalChain = z.object({
  /** Exotic weapon id, or "*" for the chain used by any exotic without its own. */
  weapon: z.string(),
  name: z.string(),
  intro: z.string(),
  steps: z.array(SignalStep).min(1),
});

/** A sound hook. `file` (under public/) wins when present; otherwise a tiny synth blip plays as a placeholder. */
/** First-run guidance: steps shown in order until each one's condition is met. */
export const TutorialStep = z.object({
  id: Id,
  title: z.string(),
  text: z.string(),
  /** Screen the "Show me" button opens. */
  route: z.string(),
  done: z.discriminatedUnion('type', [
    z.object({ type: z.literal('visited'), route: z.string() }),
    z.object({ type: z.literal('launched') }),
    z.object({ type: z.literal('commsAnswered') }),
    z.object({ type: z.literal('returned') }),
    z.object({ type: z.literal('pulled') }),
    z.object({ type: z.literal('builtRoom') }),
  ]),
});

/** Reward map: material ids, plus "$factionCache" (the contract's faction's cache) and "$anyCache" (split across today's factions). */
const Reward = z.record(z.string(), z.number().int().positive());

export const ContractTemplate = z.object({
  id: Id,
  /** Placeholders: {faction} {location} {minPhase} {minTier} {minThreat} {minWeakRobots} {minCaches}. */
  text: z.string(),
  /** "rotation" picks a faction (or location) from today's map. */
  faction: z.literal('rotation').optional(),
  location: z.literal('rotation').optional(),
  minPhase: z.number().int().min(1).optional(),
  minTier: z.number().int().min(1).optional(),
  minThreat: z.number().optional(),
  minWeakRobots: z.number().int().min(1).optional(),
  minCaches: z.number().int().min(1).optional(),
  noForced: z.boolean().optional(),
  points: z.number().int().min(0),
  reward: Reward,
  weight: z.number().nonnegative().default(1),
});

export const Contracts = z.object({
  perDay: z.number().int().min(1),
  /** 0 = Sunday, 1 = Monday. The weekly track resets at the rotation reset on this day. */
  weekStartsOn: z.number().int().min(0).max(6),
  templates: z.array(ContractTemplate).min(1),
  weeklyTrack: z.array(z.object({ points: z.number().int().positive(), reward: Reward })).min(1),
});

export const SoundDef = z.object({
  file: z.string().optional(),
  synth: z.object({
    wave: z.enum(['sine', 'square', 'sawtooth', 'triangle']),
    /** Frequencies in Hz; 0 is a rest. */
    notes: z.array(z.number().nonnegative()).min(1),
    noteMs: z.number().positive(),
    gain: z.number().min(0).max(1),
  }),
  /** Vibration pattern in ms (Android). */
  vibrate: z.array(z.number().int().nonnegative()).optional(),
});
export const SoundId = z.enum([
  'tap', 'launch', 'commsOpen', 'returnHome', 'forced', 'pullCommon', 'pullRare', 'pullLegendary', 'pullExotic',
  'traitEarned', 'robotDestroyed', 'signalStep', 'signalUnlocked', 'jobDone', 'error',
]);

export const NameParts = z.object({ prefixes: z.array(z.string()).min(1), numbers: Range });

export const Starter = z.object({
  materials: Cost,
  jumpships: z.array(Id),
  robots: z.array(z.object({ droid: Id, weapon: Id.nullable() })),
  weapons: z.array(Id),
  blueprints: z.array(Id),
  ship: z.object({ segments: z.number().int().min(1), rooms: z.array(z.object({ room: Id, x: z.number().int(), y: z.number().int() })) }),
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
export type WeaponFx = z.infer<typeof WeaponFx>;
export type Perk = z.infer<typeof Perk>;
export type RoomDef = z.infer<typeof RoomDef>;
export type Blueprint = z.infer<typeof Blueprint>;
export type Chassis = z.infer<typeof Chassis>;
export type Trait = z.infer<typeof Trait>;
export type SignalStep = z.infer<typeof SignalStep>;
export type SignalChain = z.infer<typeof SignalChain>;
export type SoundDef = z.infer<typeof SoundDef>;
export type TutorialStep = z.infer<typeof TutorialStep>;
export type FactionSpecial = z.infer<typeof FactionSpecial>;
export type LoreEntry = z.infer<typeof LoreEntry>;
export type ContractTemplate = z.infer<typeof ContractTemplate>;
export type Contracts = z.infer<typeof Contracts>;
export type SoundId = z.infer<typeof SoundId>;
export type TraitEarn = z.infer<typeof TraitEarn>;
export type JumpshipClass = z.infer<typeof JumpshipClass>;
export type JumpshipDef = z.infer<typeof JumpshipDef>;
export type DivertEvent = z.infer<typeof DivertEvent>;
export type LogOutcome = z.infer<typeof LogOutcome>;
export type LogTemplate = z.infer<typeof LogTemplate>;
export type NameParts = z.infer<typeof NameParts>;
export type Starter = z.infer<typeof Starter>;
export type Rarity = z.infer<typeof Rarity>;
export type ExpeditionType = z.infer<typeof ExpeditionType>;
export type DroidPerk = z.infer<typeof DroidPerk>;
export type DroidPerkTag = z.infer<typeof DroidPerkTag>;
export type Resonance = z.infer<typeof Resonance>;
export type Droid = z.infer<typeof Droid>;
