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

### Art and readability upgrade (2026-12-18)
* **Map sprites** are 48×48 (were 32×32), built from the full-resolution character art instead of
  procedural figures: front view, an approximate back view, a narrowed side view (mirrored for left), and
  walk frames. Characters are about 42 px tall on a 32 px tile, so they overlap the row above, and each
  map sorts its units by y.
* **Enemies redesigned so each type has its own silhouette and main colour**:
  * Veyran soldier: steel helmet and a round red shield.
  * Spearman: bronze cone helmet and a long spear.
  * Archer: crimson hood and a bow.
  * Hunter: dark green, with a face mask and twin daggers.
  * Order acolyte: white hood and a violet staff.
  * Warden: dark iron, a violet-eye helmet, a shield and a gold spear.
  * Extractor: violet robe and a gold eye mitre, drawn larger.
* **Townsfolk** are full composed figures with matching portraits:
  * Baker: apron and cap.
  * Priest: white and gold.
  * Merchant: purple, with a cap.
  * Guard: blue, with a helmet.
  * Ferryman: straw hat.
  * Kid: smaller than the others.
* **Portraits** are 80×80 (were 64×64) and cropped at fixed head coordinates.
* **Terrain**:
  * Repainted darker and muted so units stand out.
  * Woods are a dense dark canopy; hills are raised grassy rock with a cliff face.
  * The town square has calmer flagstones; the steps and fountain are shaded.
  * A depth pass (`src/ui/depth.ts`), shared by battle and town, adds cast shadows from tall and low
    tiles, front faces on walls and houses, and inner shadows on water banks.
  * Every tile a unit can't enter gets a dark outline, and the battle map gets a faint grid.
* **Team markers**: a stronger ring (filled, with a solid outline) under every unit.
* **Font**: Atkinson Hyperlegible (designed for legibility, OFL) replaces Pixelify Sans. Text is rendered
  at 2× resolution with smooth filtering.
* **Map dressing** (`src/ui/decor.ts`, decoration only, never changes where units may walk):
  * Varied ground tiles picked per cell (grass, cobble, road, dungeon floor).
  * Grass spilling over the edges of roads and paving.
  * Scattered flat props: tufts, flowers, leaves.
  * Standing trees around the town, sorted with the characters.
  * Shaded roof shingles, and eaves shadows on the walls below them.
  * Soft shadows under every character.
  * A screen vignette: warm by day, blue at night, violet in the dungeon.
  * Glowing windows in the night town.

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
Final run on the production build (2026-12-18): **15 / 15 checks passed**, no uncaught page errors.

* PASS  title screen loads on a 915x412 landscape phone viewport
* PASS  new game starts in Bellford (touch on buttons)
* PASS  touch: tapping a blue tile twice moves the unit and opens the command menu  — mode=command
* PASS  Back from the command menu undoes the move  — mode=move
* PASS  offline reload: the game loads from the service worker cache with the network off
* PASS  unfinished battle resumes exactly (units, HP, RNG, turn order, pending turn)
* PASS  chapter 1 completes through the UI (market, 3 battles, story, chapter end)  — step=done
* PASS  defeat/retry path exercised where it happened (sanctuary revivals)  — revived 3
* PASS  recruits joined without duplicates  — lead,nera,orren,sela,brann,ivo
* PASS  Lucifer contact recorded and Control visible  — control=10
* PASS  chapter replay unlocked on the title screen after reload
* PASS  Continue offered for the saved slot after reload
* PASS  save is in IndexedDB (last played slot) with schema 1  — {"slot":"slot3","step":"done","schema":1,"backend":"indexeddb"}
* PASS  only this game's cache and storage names are used  — {"keys":["the-last-witness-ad1523e0e5"],"ls":[]}
* PASS  no uncaught page errors

Story path taken in that run: market → invasion → b1 → town1 → b2 → night → town2 → b3 → done.

Earlier runs the same day also lost Two Roads once and The Empty Cell twice; each time the game returned
the group to the sanctuary, the test revived the fallen, and the retried battle was won, so the
defeat → sanctuary → retry path works through the UI. (Those runs also exposed that Control could be
farmed by losing after accepting Lucifer's offer; fixed and covered by a unit test.)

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
