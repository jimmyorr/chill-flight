---
name: gameplay-critic
description: >-
  Gameplay balance simulation and multi-viewport HUD critic workflow for Chill
  Flight multiplayer modes (Fight Flight, Tag, Pursuit, Race, and future FFA,
  Red vs. Blue, Capture the Flag, and 99-NPC Hunt). Use this skill whenever
  designing, tuning, or auditing combat weapons, AI bots, match pacing, scoring
  balance, or responsive multiplayer HUD layouts across desktop, phone, and
  tablet viewports.
---

# Gameplay balance and HUD critique workflow

Use this workflow whenever adding or tuning any Chill Flight multiplayer mode, weapon system, scoring rule, bot AI, or combat/game-mode HUD. Never judge game balance or mobile HUD readability from code alone: run deterministic simulations to measure fairness and pacing, render a multi-viewport HUD contact sheet, check the gameplay and HUD slop lists, and hand the scorecard plus contact sheet to a separate read-only critic pass before asking the player to test feel on preview.

## Guardrails

1. **One headless Chrome at a time**: Never run `hud-sheet.js`, `smoke-test.js`, `shot.js`, or `npm test` concurrently.
2. **Deterministic seeds always**: Every simulation and HUD capture must pin its seed (`--seed=20260101` or fixed PRNG seeds) so before/after rounds are directly comparable.
3. **Separate metrics from subjective feel**: Simulations catch unfair lethality, runaway stalemates, 3-on-1 focus fire, missile spam, and scattered arenas; HUD sheets catch overlaps, clipping, and bad contrast. Subjective game feel (control responsiveness, audio punch, thrill) still gets a final human fly-through on preview.
4. **Cross-device parity**: Every multiplayer HUD must pass cleanly on Desktop (`1280x720`), iPhone portrait dark and light (`390x844`, touch), and iPad landscape (`1024x768`, touch).

## Step 1: Run quantitative gameplay simulations

Run the deterministic Node balance harness for the mode(s) being tuned:

```bash
# Fight Flight balance scorecard (2-minute simulated dogfights across planes & playstyles)
npm run sim:fight
node scripts/sim-fight.js --planes=biplane,jet --seeds=6

# Tag, Pursuit, and Race full-match gameplay simulator (pacing, busts/tags, close finishes)
npm run sim:modes
node scripts/sim-modes.js --modes=tag,pursuit,race --seeds=6

# Unit checks for bots, race courses, multiplayer, and fight mechanics
npm run test:bots
npm run test:race
npm run test:multiplayer
npm run test:fight
```

Record the key metrics before making any changes:

- **Fight Flight:** `kills`, `deaths`, `botVsBot`, `msl/m` (incoming missiles per minute), `3v1%` (frames where all 3 bots simultaneously focus the player), `density%` (time with an enemy within 1,500 m), and `avgDist`.
- **Tag & Pursuit:** catch time (seconds), near-range scoring %, runaway gap, and bust bounty balance.
- **Race:** gate completion rate across all planes/buggy, slipstream value, and finish spread.

## Step 2: Capture multi-viewport HUD & layout contact sheet

With the dev server running on `http://localhost:5173`, run the single-tab HUD auditor for the active mode:

```bash
# Generates a labeled 2x2 JPEG contact sheet (Desktop, iPhone Dark, iPhone Light, iPad)
# and fails immediately on any DOM overlap, viewport clipping, or JS error
npm run hud:sheet -- scratch/hud-fight.jpg fight
npm run hud:sheet -- scratch/hud-fight-jet.jpg fight --plane=jet
npm run hud:sheet -- scratch/hud-tag.jpg tag
npm run hud:sheet -- scratch/hud-pursuit.jpg pursuit
npm run hud:sheet -- scratch/hud-race.jpg race
```

## Step 3: Run a separate read-only critic pass

Separate **building** from **critiquing** by invoking a read-only `research` subagent (passing only the simulation metrics table, the rendered contact sheet path, and the slop list below) or auditing strictly against the checklist before writing fixes:

1. **Audit simulation numbers first:** Flag any breached balance invariant (for example, player deaths > 3.5 per 2m, incoming missiles > 3.5/min exceeding flare cooldown, 3-on-1 focus > 45%, combat density < 55%, or zero AI threat at all where bots never score or launch missiles).
2. **Audit the 2x2 HUD contact sheet visually:** Inspect every viewport (Desktop, iPhone Dark, iPhone Light, iPad) for overlap, edge crowding, unreadable empty gauges, occluded lock reticles, or distracting center-screen clutter.
3. **Rank top 1 to 3 fixes:** Fix the highest-impact balance or layout issues per round, then re-run Steps 1 and 2 to verify the delta.

### Convergence rule

**Iterate until simulations and HUD sheets are green and scores plateau.** If two consecutive parameter tweaks fail to fix a gameplay problem (for example, adjusting turn rates still leaves fights scattered 4 km apart), change the underlying mechanic (for example, add a soft arena boundary or respawn closer to the combat center) instead of micro-tuning numbers.

## Step 4: Gameplay and HUD slop lists

### Shared multiplayer HUD invariants (all modes)

- **Overlap & clipping:** Zero overlap between touch buttons (`#fight-touch-controls`), status bars (`#fight-status-bar`), throttle (`#throttle`), top cockpit HUD (`#cockpit-ui`), mode chips (`#tag-chip`, `#room-chip`), kill feeds, or scoreboards on 390x844 portrait phones and tablets.
- **Light & dark contrast:** Empty gauge tracks, labels, pills, and floating enemy health bars remain clearly legible over bright daytime skies, dark twilight terrain, and both light and dark appearance themes.
- **Center-screen clarity:** Reticles, lock brackets, and lead pips frame the target cleanly without obscuring the player's own aircraft or creating visual noise.
- **Touch ergonomics:** Touch action buttons sit clear of the bottom throttle bar and safe-area home indicator, with obvious visual feedback for ready, cooling, pressed, and urgent warning states.

### Fight Flight balance invariants

- **No 3-on-1 dogpiling:** Bots spread targets across humans and other bots (`3v1% <= 45%`) so solo dogfights feel like a free-for-all rather than a firing squad.
- **Readable counterplay:** Bot missiles require a real lock-on window and never pile onto a target that already has a missile inbound; incoming missile rate stays below what flares can counter (`msl/m <= 3.5/min`).
- **Exciting but fair pressure:** Bot tracers streak visibly near the player without laser-beaming (`deaths <= 3.5` per 2m for an active player), while still posing enough threat that ignoring them feels risky.
- **Tight engagement density:** Active fights keep at least one opponent within 1,500 m for >= 55% of the round so players spend time dogfighting instead of flying in empty sky.

### Tag, Pursuit, and Race invariants

- **Tag / Pursuit:** Chasers can close on a straight-flying runner within a reasonable window (~10-25 s), while a weaving runner can survive and score; no bot gets wedged on cliffs or bridges.
- **Race:** Bots clear all rings/arches across biplane, seaplane, twin, jet, and buggy without stalling or missing checkpoints; slipstream creates real passing opportunities without breaking formation fairness.

### Future Fight Flight modes checklist (Phases 2 to 4)

- **Classic FFA (2m):** Clear countdown + live leaderboard standing on chip/panel, soft arena boundary (~2.5-3 km) keeping density high, crisp end-of-round winner summary.
- **Red vs. Blue (Team):** Unmistakable team color coding on markers/liveries, strict friendly-fire protection (MG, aim assist, and missile lock all ignore teammates), balanced team score chip.
- **Capture the Flag:** Two readable bases ~2-3 km apart, unmistakable flag carrier marker, clean drop/return rules on kill, no stalemate camping.
- **99-NPC Hunt:** 8-12 active bandit planes in the sky at once ticking down a shared "99 remaining" counter, deterministic seeded wave spawns, light return fire, zero frame-rate drops or relay rate-limit bursts.
