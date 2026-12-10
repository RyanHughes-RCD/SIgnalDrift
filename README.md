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
| `balance.json` | Hull extension costs and growth, adjacency bonuses, demolish refund, base storage cap; gacha rates, pity, 10-pull bonus, banner costs, shard yields per rarity, perk slots, masterwork costs; phase count, return time, comms timeout, Threat limit and noise, ratio curves, forced-extraction penalties, drop chances, robot XP/repair, dev time multipliers |
| `factions.json` | Element weaknesses/resistances, `tags` (e.g. `swarm`, which modifiers can target with `when.factionTag`), Threat behaviour, loot table, rare component, enabled flag |
| `locations.json` | Star system (the Bridge groups by it), `tier` (shown on the Bridge, easiest first), flavour `description`, faction roster, phase length, difficulty per phase, base Threat per phase |
| `lootTables.json` | Weighted drops with per-phase weights and quantities |
| `rooms.json` | Room sizes, build/upgrade costs per level, power draw/supply per level, per-level effects (docking bays, storage, repair discount, banner cost, preview days, decode time) |
| `blueprints.json` | Jumpship blueprints: which ship, rarity, drop weight, minimum phase, whether it must be decoded, construction cost |
| `weapons.json` → `fx`, `flavor` | Exotic particle effects (style, colours, density, speed; drawn in `src/render/exoticFx.ts`) and lore lines |
| `balance.json` → `expedition.encounterMinutes`, `revealOnReturnFrom` | Each phase is split into encounters this long (each logs a line and its share of the phase loot and Threat). Finds of this rarity or rarer, plus blueprints and signals, show as "?" until the squad is home |
| `perks.json` | Weapon perks (any modifier, with conditions such as faction, faction tag, weakness, solo) and exotic intrinsics. `families` limits which weapon families can roll a perk |
| `materials.json`, `weapons.json`, `chassis.json`, `jumpships.json`, `jumpshipClasses.json` | Items, robots, ships |
| `traits.json` | Earned robot traits: how each is earned (`earn`) and what it does (`modifiers`). Robot repair/build times, the 24h critical window, trait slots and Memory Core install cost are under `robots` in `balance.json`; workshop slots per Engineering Bay level are in `rooms.json` |
| `events.json` | Divert events and their outcomes. Optional `factions` and `minPhase` filters; outcomes can change Threat (negative lowers it), damage robots, hurt or repair the hull (`durability`), roll loot, or roll an Exotic Signal (`signalChance`) |
| `signalChains.json` | Exotic Signal quests: one chain per exotic weapon, plus a `"*"` fallback. Each step is location + faction (or `any`) + minimum phase, optional element and no-forced-extraction rule, and the fragment text it reveals. Signal drop chances and duplicate salvage are under `signals` in `balance.json`; decode hours per Signal Decoder level are in `rooms.json` |
| `sounds.json` | Sound and vibration hooks. Each event has a placeholder synth blip; add `"file": "audio/x.mp3"` (under `public/`) to use a real sound |
| `logTemplates.json`, `names.json` | Flavour text. Log lines can use `{robot}`, `{weapon}`, `{ship}`, `{location}`, `{faction}`, `{phase}`; a run doesn't repeat a line until it has used every one for that outcome |
| `factions.json` → `nebula`, `balance.json` → `ship.nebula` | Backdrop nebula: base colours plus the colours of the `factionsShown` factions holding the most locations today; cloud count, opacity and size |
| `starter.json` | What a new game starts with, including the starting hull segments and room layout |

Every file is validated at startup (`src/data/schemas.ts`). A typo shows an error naming the file and field instead of the game.

## Dev tools

Settings → Dev tools (on by default in `npm run dev`). Build with `VITE_DEVTOOLS=false` to strip them.

- Time multiplier 1× / 10× / 60× / 600× (applies while the app is open; offline time counts at 1×)
- Skip to next comms window, finish all timers, +1 hour, +1 day, sync clock to real time
- Force today's faction per location, reroll the date seed, reroll the nebula shape
- Grant materials, caches, rare components; heal all
- Set Threat on a running expedition
- Mothership: +1 hull segment (free)
- Hangar: force a blueprint drop (per blueprint), fill all constructions; "Finish all timers" also completes decodes
- Gacha: +shards/tokens, unlock all Exotic Signals, reset pity, and a 10,000-pull simulator (rarity split, average and max pulls to Legendary/Exotic, featured share)
- Robots: make an idle robot critical (starts its 24h countdown), destroy counting-down robots now (leaves Memory Cores), finish workshop jobs, give every robot a trait
- Signals: grant an Exotic Signal, decode all signals now, complete the current step of every signal, play every sound, send a test notification
- Balance simulator: N runs at a location/faction, pushing to a chosen phase, with forced-extraction rate and loot averages

## Install and notifications

- The production build registers a service worker (`public/sw.js`), so the game works offline and Android Chrome offers "Install app". Settings → App shows an Install button when the browser allows it.
- Notifications (Settings → App) cover comms windows, returns, finished decodes and workshop jobs, signal progress, and robots close to being lost. Without a push server they only fire while the app is still running (open or in the background); a fully closed app can't notify.

## Credits

- Font: [Pixeloid](https://ggbot.net/fonts/) by GGBotNet, SIL Open Font License 1.1 (`public/fonts/OFL.txt`).
