# Signal Drift

Mobile-first sci-fi expedition/loot game. TypeScript + Vite + Preact PWA, no backend; all state lives in `localStorage`.

## Run it

```sh
npm install
npm run dev        # http://localhost:5173/SIgnalDrift/  (also reachable from a phone on the same network)
npm test           # unit tests for rotation, expeditions, offline catch-up, saves, data validation
npm run build      # production build into dist/
```

Pushing to `main` deploys to GitHub Pages via `.github/workflows/deploy.yml`
(repo Settings → Pages → Source: **GitHub Actions**).

## Tuning the game

All content and numbers live in `src/data/*.json`. Edit and reload; no code changes needed.

| File | What it controls |
| --- | --- |
| `balance.json` | Gacha rates, pity, 10-pull bonus, banner costs, shard yields per rarity, perk slots, masterwork costs; phase count, return time, comms timeout, Threat limit and noise, ratio curves, forced-extraction penalties, drop chances, robot XP/repair, dev time multipliers |
| `factions.json` | Element weaknesses/resistances, Threat behaviour, loot table, rare component, enabled flag |
| `locations.json` | Faction roster, phase length, difficulty per phase, base Threat per phase |
| `lootTables.json` | Weighted drops with per-phase weights and quantities |
| `perks.json` | Weapon perks (any modifier, with conditions such as faction, weakness, solo) and exotic intrinsics |
| `materials.json`, `weapons.json`, `chassis.json`, `jumpships.json`, `jumpshipClasses.json` | Items, robots, ships |
| `events.json` | Divert events and their outcomes |
| `logTemplates.json`, `names.json` | Flavour text |
| `starter.json` | What a new game starts with |

Every file is validated at startup (`src/data/schemas.ts`). A typo shows an error naming the file and field instead of the game.

## Dev tools

Settings → Dev tools (on by default in `npm run dev`). Build with `VITE_DEVTOOLS=false` to strip them.

- Time multiplier 1× / 10× / 60× / 600× (applies while the app is open; offline time counts at 1×)
- Skip to next comms window, finish all timers, +1 hour, +1 day, sync clock to real time
- Force today's faction per location, reroll the date seed
- Grant materials, caches, rare components; heal all
- Set Threat on a running expedition
- Gacha: +shards/tokens, unlock all Exotic Signals, reset pity, and a 10,000-pull simulator (rarity split, average and max pulls to Legendary/Exotic, featured share)
- Balance simulator: N runs at a location/faction, pushing to a chosen phase, with forced-extraction rate and loot averages
