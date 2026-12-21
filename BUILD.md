# Build log and test results

## Status (2026-12-18)

Chapter 1 *Small Change* is playable from a new game to the chapter-end screen. Chapter 2 *Highwater* is
playable from a finished Chapter 1 save (or after finishing Chapter 1 in the same save) to its chapter-clear
screen. Chapter 3 *The Imperial Foundry* and chapters 4 to 8 are **in development** (the chapter-end screen
and the Control menu say so; later borrowed powers show as `???`).

### Chapter 2 *Highwater* (2026-12-18)
* **Data**: the supplied JSON was adapted into `src/content/ch2/{maps,enemies,equipment,banter}.json` and
  loaded through the existing `src/sim/data.ts` tables; story beats and choices are in `src/content/story2.ts`,
  rules glue in `src/content/ch2.ts` and `src/sim/chapter2.ts`.
* **Eight battles**: six main (`c2_01`–`c2_06`) and two optional contracts (`c2_A` cages, `c2_B` register),
  each with its own objective HUD, map sites (goal, bells, cages, stores, crates, register, wheels, valves)
  and a Stay interaction to use them. Special rules: leader-only goal (01), bell order with Lucifer hint
  (03), sapper alarm with 2/1/0 store outcomes (04), raft deadline / both wheels / abandon (05), flood rows
  with 4/2/cancel valve outcomes (06). Optional contracts are missable after 06.
* **Universal protagonist weapons (whole game, Chapter 1 included)**: the leader can equip any weapon
  family; Item ▸ Equip is free and can be repeated within a turn (Lucifer remarks on a third swap), shows range preview and a
  stat comparison, and a full Back undoes the move *and* restores the weapon held at turn start. Weapon
  effects: bow (no adjacent), lance charge +2, dagger flank +3, spear reach, hammer armor break, staff,
  whip pull (diagonal: struck, not pulled), axe. The leader's map sprite, town walker and close-up change
  with the equipped family.
* **Equipment and camp**: accessory slot (Waders, Second Thought, locket, Dry Match, …), carry/equip/swap
  when picking up loot with a full bag (displaced items go to camp), tempering (no stacking), salvage and
  voucher rewards, camp preview with Deploy.
* **Chapter opening**: after the prison-door scene the party starts in Bellford (one-time tip: revive at the
  sanctuary, shop, set who deploys at camp); the river scene and *The High Road* begin at the east gate.
* **Experience counter** (2026-12-21): XP still needed for the next level is shown in the party and camp lists
  ("Next Lv: 34 XP"), the character details, the battle unit panel, and the "+N XP (M to next Lv)" pop-ups.
* **Training yard and battle spoils** (2026-12-21): once per day (a day = the stretch between story
  victories), the camp in Bellford (from after Market Steps) and Highwater lets 1 or 2 characters spar for a
  fee (Ch1 5/8/12 gold, Ch2 8/12/20). Each trainee faces one partner matched to them (an archer for ranged
  fighters), one level below / equal / above, and earns at most 30 / 45 / 60 XP, kept win or lose. No gold,
  loot, Control or Lucifer remarks; nobody is left fallen. Story victories now also pay a bounty for each
  foe defeated (tier + half its level: rank and file 2, specialists 3, captains 8, bosses 12), on victory
  only so it can't be farmed by retreating. Measured over 20 autoplayed seeds: +8 / 12 / 18 gold in Chapter 1
  battles, +12 to +43 in Chapter 2 (about one training session per battle).
* **Recruitment**: Mara (contract A, joins at victory) and Edda (register recovered in B).
* **Highwater hub**: walkable map with rails, sanctuary boat, Bellford gate, shop, camp and NPCs; free
  travel back to Bellford.
* **Lucifer's contextual sarcasm**: event-driven remarks with per-battle and per-hub limits, no repeats
  (persisted in the save), a toggle and a Remarks history panel in the battle menu.
* **Branching decisions**: contracts, which bank to save (raft / one wheel / abandon), the hearing and
  repay choices, with consequences in later battles, rewards and the epilogue.
* **Saves**: schema 1 → 2 migration with a backup copy of the old save under `<slot>.backup.schema1`;
  mid-battle Chapter 1 saves still resume.
* **Art** (`tools/build_assets.py`, original procedural art): nine Chapter 2 enemy types, Mara, Edda, Pip
  and Highwater NPCs with portraits, 16 leader weapon variants (male/female × 8 families, sprites and
  close-ups), 14 hub tiles, and in-scene site icons. Existing assets are byte-identical.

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

### Unit tests: `npm test` → 90 / 90 passed (2026-12-21)
`tests/unit/xp.test.ts` (2): the XP counter, including the roll-over on level-up.
`tests/unit/training.test.ts` (8): fees per chapter; opens after the first battle, once per day, training
never advances the day; partner matching and levels; XP cap per session win or lose (all courses, 15 seeds);
training keeps XP only (no gold, win record or Control), clears only trainees' fallen state; a leaderless
match is lost only when every trainee is down; spoils on story victories only, added to the reward.

Training XP per session (autoplayed, 60 seeds, characters from the finished Chapter 1 save; a careful player
does better with the fragile ones): Easy about 20–30 XP for everyone; Normal 24–45; Hard 17–60. Strong
melee characters and Sela usually reach the cap; Orren (mage) and Ivo (scout) win less often alone and earn
roughly 20–35, and on Hard Ivo alone always lost (still about 17 XP). Pairs win more often than solos.

As of 2026-12-18, after Chapter 2 (80 tests):
`tests/unit/ch2.test.ts` (33): equipment rules; bow→lance swap and undo; bow can't hit adjacent; every weapon
effect incl. diagonal whip and anchored commanders; Breaker −2; Waders, Second Thought, locket, Dry Match;
Mara ford; full-bag pickup swap / send to camp / plain stay; chests commit once; each battle's special rule
and all its outcomes (01, 03, 04 2/1/0, B, A, 05 single wheel / raft both / raft one by deadline / abandon /
timeout, 06 flood 4/2/cancel); contract rewards with no repeat; salvage, voucher, temper no-stack; missed
contracts after 06; banter limits and no repeats across JSON reload; migration of both schema-1 fixtures
(finished Ch1 and mid-battle) with backup and exact mid-turn resume.
`tests/unit/ch2_balance.test.ts` (3): see Chapter 2 balance below.

Chapter 1 suites (44, unchanged and still passing):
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

Chapter 2 balance (autoplay, 20 seeds, first attempt):
* Starters from the real finished-Chapter-1 fixture (Nera, Orren, Sela + leader): 20/20 in every mandatory
  battle; chapter cleared 20/20.
* Full party chasing every optional objective (register, valves, both wheels with the raft):
  `{ c2_01: 20, c2_02: 20, c2_A: 20, c2_03: 17, c2_04: 20, c2_B: 20, c2_05 (raft): 17, c2_06: 18 }`.
* A level-1 fresh party finishes the chapter with retries (≥ 8/10 seeds).

### Browser test: `npm run test:e2e` (Playwright, Chromium, 915×412 landscape phone viewport, touch)
Re-run on the Chapter 2 production build (2026-12-18): **15 / 15 checks passed**, no uncaught page errors.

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
* PASS  save is in IndexedDB (last played slot) with schema 2  — {"slot":"slot3","step":"done","schema":2,"backend":"indexeddb"}
* PASS  only this game's cache and storage names are used  — {"keys":["the-last-witness-ad1523e0e5"],"ls":[]}
* PASS  no uncaught page errors

Story path taken in that run: market → invasion → b1 → town1 → b2 → night → town2 → b3 → done.

Earlier runs the same day also lost Two Roads once and The Empty Cell twice; each time the game returned
the group to the sanctuary, the test revived the fallen, and the retried battle was won, so the
defeat → sanctuary → retry path works through the UI. (Those runs also exposed that Control could be
farmed by losing after accepting Lucifer's offer; fixed and covered by a unit test.)

### Browser test: `npm run test:e2e2` (Chapter 2, same viewport and touch emulation)
Two full runs on 2026-12-18: **12 / 12 checks passed** both times. A third run on 2026-12-19 adds the check
"Chapter 2 opens in Bellford before the first battle": it passed, along with 11 others. The old footbridge
check failed because the autoplayer's raft reached only the north bank before the deadline, a valid
outcome; that check now verifies the outcome is recorded consistently instead of requiring both banks. A fourth
run on the same build passed **13 / 13** (again one bank saved; both banks were saved in the first two runs).

* PASS  a Chapter 1 save (schema 1) loads and is upgraded, keeping a backup copy  — gold=122 roster=6
* PASS  Item ▸ Equip switches the leader to the bow for free (pose changes to the bow look)  — lead_f_bow
* PASS  Back (full undo) restores the weapon held when the turn began  — bronze_sword, mode=move
* PASS  mid-raft reload resumes Which Bank? exactly (Pip's raft plan kept)
* PASS  chapter 2 completes through the UI to the chapter-clear screen  — step=c2_done
* PASS  all eight battles won, including both optional contracts  — c2_01…c2_06, c2_A, c2_B
* PASS  Mara and Edda recruited  — lead,nera,orren,sela,brann,ivo,mara,edda
* PASS  Which Bank? with Pip's raft saved both banks (footbridge)
* PASS  gold total plausible after rewards, repay and revivals  — gold=177 (once-only payment: unit tests)
* PASS  Lucifer's remarks appeared and none repeated  — 5 and 2 remarks in history across the two runs
* PASS  Chapter 3 is clearly marked as in development
* PASS  no uncaught page errors

The test starts from a real finished-Chapter-1 save injected into IndexedDB, walks the Highwater hub by
touch (rails, sanctuary boat when someone fell, Bellford gate, camp Deploy), and takes the branch that
exercises the most content (both contracts, raft, hearing, repay). In the first run Battle 02 was lost
once; the group revived at the sanctuary boat and won the retry.

After adding training and spoils (2026-12-21, production build): `npm run test:e2e` **15 / 15**,
`npm run test:e2e2` **13 / 13** (Chapter 2 ends with 386 gold instead of 177–187, from the bounties), and the
new `npm run test:training` **11 / 11**: the Bellford camp offers the yard; courses show fees 8 / 12 / 20 and
caps 30 / 45 / 60; two trainees picked (Nera, Brann) each face one matched partner; 12 gold paid once and no
gold won; Nera +40 and Brann +40 XP (within the cap of 45); nobody else changed and no win recorded; nobody
left fallen, back in town; the yard then shows "done today"; no page errors.

Screenshots of the runs are written to `test-results/` and `test-results/ch2/` (not committed).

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
* **Chapter 2 coverage limits**: one story branch was driven through the browser (raft / both contracts);
  the other branches (single wheel, abandon, missed contracts, 2/1/0 stores, flood outcomes) are covered by
  unit tests on the same rules code, not by the browser run. The e2e weapon swap uses an injected Reedbow
  and is done by touch on one leader turn; other turns use the autoplayer. Lucifer's remarks are once per
  save and tied to specific moments, so an autoplayed run sees only a few of the 48.
* **Interpretations of the Chapter 2 spec**: the Sounding Rod's "gap" uses range only (the engine has no line
  of sight); "one remark between camp visits" applies to the hub; no Chapter 2 enemy inflicts poison yet
  (cleansing works); a diagonal whip strike hits but does not pull; Dry Match is once per wearer; Mara joins
  at the victory screen; old Chapter 1 saves have no record of the Ch1 offer wording, so that callback line
  is skipped for them; accessories change only at camp; leader weapon art is drawn over the existing hero
  stills with the starter sword erased; map site icons are drawn in-scene, not as image files.
* Venn and Tala art exists for later chapters but is rough (Venn's wings especially); they don't appear
  in chapter 1.
* Shared origin with Cursed Maze: its service worker deletes caches it doesn't own when it updates.
  This game rebuilds its cache on the next online visit; saves (IndexedDB) are unaffected. See README.

## Chapter 2 changed files
New: `src/content/ch2/{maps,enemies,equipment,banter}.json`, `src/content/{ch2,story2,highwater}.ts`,
`src/sim/{chapter2,banter}.ts`, `src/game/banter.ts`, `src/scenes/hub.ts`, `src/ui/gear.ts`,
`tests/unit/{ch2,ch2_balance}.test.ts`, `tests/e2e/e2e2.mjs`, `tests/fixtures/` (real schema-1 saves),
new generated images in `public/assets/{sprites,portraits,closeups}/`.
Changed: `src/sim/{data,units,combat,movement,battle,ai,autoplay,campaign}.ts`,
`src/content/{battles,story,town}.ts`, `src/game/{session,flow}.ts`, `src/save/{format,store}.ts`,
`src/scenes/{Battle,Story,Town,Title}.ts`, `tools/build_assets.py`, `public/assets/manifest.json`,
`public/assets/tiles/tiles.{png,json}` (tiles appended; existing tiles unchanged), `tests/e2e/e2e.mjs`
(schema 2), `package.json` (`test:e2e2`), `README.md`, `docs/LUCIFER_LEDGER.md`, `BUILD.md`.
