# Build log and test results

## Status (2026-12-18)

Chapter 1 *Small Change* is playable from a new game to the chapter-end screen. Chapters 2 to 8 are
**in development** (the chapter-end screen and the Control menu say so; later borrowed powers show as `???`).

### Done
* **Rules (pure TypeScript, `src/sim`)**: seeded initiative (AGI ±2, ties by seeded shuffle then stable
  sort); weighted Dijkstra movement with destination cost, occupied tiles and flyer rules from
  `battle.json`; four-command menu with reasons for disabled commands; Back cancels targeting, then undoes
  the move; spells (Ember 6/9, Mend 8/13; rank I 2 MP one target range 2, rank II 5 MP cross); damage
  `max(1, floor((ATK−DEF+[-1..1])×(1−cover)))`, cover road/ford 0, grass 15%, woods/hills 30%, flyers ignore
  cover; 5% dodge, 6% crit ×1.5, 5% second strike, no retaliation; XP 10 / +20 kill / ±3 per level gap,
  clamped 1–49, level at 100; promotion at 10–20 with a bigger bonus for waiting; deploy leader + 11;
  revival 10 gold/level or free when broke; leader defeat → sanctuary, half gold lost, XP kept; retreat
  horn; battles reset on retry; recruits and chest loot never duplicate.
* **AI**: guard, ambush, hunter, archer, medic, aggressive, and the Extractor (telegraphed 3×3 sigil).
* **Lucifer**: visible Control, hidden seal / interest / willingness; powers at 10/25/50/75/90/100
  (chapter-gated); refusals disguised as failed synchronization before the secret scene; refusal never
  costs the action; one request per power per turn; one-activation voluntary possession; boast scene
  logic and reconciliation in the sim (reachable only at Control 100, i.e. not in chapter 1). Exact
  first-contact exchange plays once. Writers' ledger: `docs/LUCIFER_LEDGER.md`.
* **Chapter 1 content**: Bellford market (baker, two hot parcels, the swallowed coin as a mundane joke),
  Veyran invasion with months-old orders, recruits Nera/Orren/Sela, Market Steps (tutorial tips),
  sanctuary/shop/camp unlock, the Order of the Open Eye, Two Roads (16×12 layout as specified; Brann
  recruitable on the main road, joins later anyway if you took the ford; optional ferryman → Ivo; Pell
  rescue → B3 shortcut; yew bow chest beyond the ford; reach (14,6) or rout), the night transfer scene,
  town talk with the voice, the hungry boy, The Empty Cell (defeat the Extractor; reinforcement waves;
  Lucifer's offer when cornered, both answers winnable), ending on the doors designed to open from inside.
  Chapter Replay unlocks and uses its own save slot.
* **Presentation**: Phaser 3 scenes for title/slots/settings/new game, town exploration, story, battle
  map, close-up exchanges (allies right, enemies left; skip/speed-up never re-rolls because results are
  resolved before playback), initiative strip, threat preview, attack preview, synthesized music + SFX.
* **PWA**: manifest (landscape, fullscreen, maskable icon), relative paths, generated scoped service worker
  with its own cache prefix, IndexedDB saves (3 slots + replay), suspend on hide, backup codes,
  persistent-storage request, GitHub Pages workflow.
* **Assets**: generated from the supplied art by `tools/build_assets.py` (see CREDITS.md).

## Test results (actual runs in this container)

### Unit tests: `npm test` → 44 / 44 passed
`tests/unit/sim.test.ts` (32): rider MOV 7 crosses 7 road tiles but only 2 consecutive woods; ranger MOV 6
crosses 6 woods; destination cost and bridge-as-road; heavy units vs fords, flyers over water; occupied
tiles (allies crossable but not shareable, enemies block ground units); initiative (AGI ±2, fallen and
next-round reinforcements skipped, deterministic per seed); bow minimum range, no diagonal melee, spear/
lance reach; damage formula with cover, flyers ignore cover, preview; Back undoes movement and a confirmed
action ends the turn; spell rank costs/areas, no MP lost on cancel; items (carry 4, bound items, free equip,
give to adjacent); XP rules, no XP for healing a full-HP ally, level-up at 100; promotion rewards waiting;
AI guard/archer/hunter/medic/pathing; leader defeat halves gold and keeps XP; retreat horn; revival cost
and free when broke; Lucifer thresholds and refusal at 100, sync-failure disguise, both 100% dialogue
branches (boast disables borrowed skills / humble player never sees it), refusing the offer costs no action.
`tests/unit/campaign.test.ts` (8): Two Roads exact layout; losing a battle resets what Lucifer gained in it; balance by autoplay over 30 seeds; no duplicate
recruits/loot on retries; mid-battle save → reload → identical results; slots + replay; migration; backup codes.
`tests/unit/town.test.ts` (4): town grid; every story location and NPC reachable at every step; exact
first-contact lines appear once; every script `goto` has a label; chapter ends on the inside-opening doors.

Balance (autoplay "competent player", 30 seeds, first attempt; retries with sanctuary revivals reach 30/30):
`{ b1: 30, b2: 28, b3 (offer accepted): 26, b3 (offer refused): 26, whole chapter: 30 }`.
Both answers to Lucifer's offer can win Battle 3.

### Browser test: `npm run test:e2e` (Playwright, Chromium, 915×412 landscape phone viewport, touch)
E2E_RESULTS_PLACEHOLDER

Screenshots of the run are written to `test-results/` (not committed).

## Not tested / limitations (honest list)
* **No physical Android device was available.** Not verified on hardware: real install prompt, home-screen
  launch in fullscreen landscape, orientation lock, notch/safe-area insets, audio unlock on first touch,
  performance on low-end phones, and resuming after the OS kills the app. All of these were only
  exercised in desktop Chromium with phone emulation.
* Touch targets: buttons and menu rows are 84 game px (about 48 CSS px on a 412-CSS-px-tall phone).
  Map tiles are 64 game px (about 36 CSS px); to make mis-taps harmless, moves and targets need a second
  tap (or Confirm) and the map can be dragged.
* The e2e test plays the first ally turn of Market Steps by touch; the remaining battle turns use the
  built-in autoplayer through the same simulation calls as the UI (not literal taps for every turn).
* Venn and Tala art exists for later chapters but is rough (Venn's wings especially); they don't appear
  in chapter 1.
* Shared origin with Cursed Maze: its service worker deletes caches it doesn't own when it updates.
  This game rebuilds its cache on the next online visit; saves (IndexedDB) are unaffected. See README.
