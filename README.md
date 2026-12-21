# The Last Witness

A 16-bit style fantasy tactical RPG for Android phones (installable, offline PWA). Every unit acts on
its own turn, in initiative order, with close-up battle exchanges. An ordinary person accidentally
swallows a coin, and with it the fallen angel Lucifer.

**Status:** Chapter 1, *Small Change*, is fully playable: the Bellford market, story scenes, recruitment,
a town with shop / sanctuary / reserve camp, and three tactical battles (Market Steps, Two Roads, The
Empty Cell).

Chapter 2, *Highwater*, follows on from a finished Chapter 1 save (older saves are upgraded with a
backup). It has six main battles and two optional contracts, starting from the flooded hub town of
Highwater. Recruit Mara and Edda, and choose which bank to save. The leader can now equip any physical
weapon family (bow, lance, dagger, spear, hammer, staff, whip, axe, sword) in both chapters, switch for
free before acting, and Back undoes the switch. Lucifer makes the occasional private remark (Settings or
the battle menu turns this off; the history is readable).

Chapter 3, *The Imperial Foundry*, and chapters 4 to 8 are **in development** and are marked that way in
the game. After Chapter 2 you can travel freely between Highwater and Bellford.

## Play

```bash
npm ci
npm run dev        # http://localhost:5173
npm run build      # type-check + production build into dist/ (with the offline service worker)
npm run preview    # serve dist/ on http://localhost:4174
```

Controls: tap where you want to walk or what you want to talk to; in battle tap a blue tile twice to
move, then choose Attack / Magic / Item / Stay. Ending a move on a chest, bell, wheel or valve turns
Stay into the interaction ("Stay • Open chest"). Back undoes the move until you confirm an action. Tap
any enemy to see where it can reach. Drag to pan the map. Keyboard: arrows/WASD, Enter/Space/Z to
confirm, Esc/X/Backspace for Back, M for the party menu.

Training and gold: once a day (a new day starts after every story battle won), the camp's Training yard
lets 1 or 2 characters spar for a small fee (Chapter 1: 5 / 8 / 12 gold, Chapter 2: 8 / 12 / 20 for easy /
normal / hard). Each trainee earns up to 30 / 45 / 60 XP, kept win or lose; sparring pays no gold or loot.
Story victories also pay a bounty for every foe actually defeated, more for captains and bosses.

## Install on Android

Open the GitHub Pages address in Chrome, then *Add to Home screen* / *Install app*. The game opens
full screen in landscape and works with no network after the first load.

## Deploy (GitHub Pages)

`.github/workflows/deploy.yml` builds, runs the unit tests and publishes `dist/` on every push to
`main` (same setup as Cursed Maze). In the repository settings, set *Pages → Source* to *GitHub Actions*.
All paths are relative (`base: './'`), so it works under `/The-Last-Witness/`.

## Saving (same approach as Cursed Maze, upgraded)

* Autosave after every battle turn, every move, every action, every story line and every decision, and
  immediately when the app is hidden (home button, app switch, screen off).
* Resume exactly where you stopped, including an unfinished battle: units, HP, the RNG state, the
  initiative order and the current unit's uncommitted move.
* Three save slots plus a separate Chapter Replay slot.
* Like Cursed Maze, every load is merged over fresh defaults, so saves survive game updates; explicit,
  numbered migrations handle renames (`src/save/format.ts`). A save from a newer build is refused rather
  than damaged.
* Like Cursed Maze, the game asks the browser for persistent storage and offers a backup code per slot
  (copy / share / paste to restore on another phone).
* Storage: IndexedDB database `the-last-witness` (store `saves`), falling back to localStorage keys
  starting with `the-last-witness.v1.`.

## Independence from Cursed Maze

Separate repository, storage names, cache names and service worker. The worker only creates and
deletes caches named `the-last-witness-*`, only answers requests inside its own scope and reads only
from its own cache.

**One thing to know:** both games are served from the same origin (`alas3adhisham.github.io`). The
current Cursed Maze service worker deletes *every* cache that is not its own when it updates. That can
remove The Last Witness's offline cache (saves are not affected: they live in IndexedDB, which it does
not touch). The Last Witness detects this and rebuilds its cache on the next online visit. To remove
the issue completely, the Cursed Maze worker could limit its cleanup to `cursed-maze-*` caches; this
project does not modify Cursed Maze.

## Project layout

```
src/sim/        rules: initiative, movement (weighted Dijkstra), combat, spells, AI, campaign, Lucifer
src/content/    battle.json, maps, battles + scripting hooks, story scripts, town
src/save/       save format + migrations, IndexedDB store, backup codes
src/scenes/     Phaser scenes: Boot, Title/Slots/Settings/New game, Town, Story, Battle, CloseUp
src/ui/         16-bit style windows, buttons, dialogue, menus, HTML panels
src/audio/      synthesized music and sound effects (Web Audio)
tools/          build_assets.py: turns the source art into sprites, portraits, tiles, effects, icons
tests/unit/     Vitest: rules, AI, saves, balance (autoplay over many seeds), town and script checks
tests/e2e/      Playwright: plays chapter 1 on a landscape phone viewport with touch input
docs/           LUCIFER_LEDGER.md (writers' ledger)
```

## Rebuilding the art

The original art packs stay out of git and out of the public build. Unzip them into
`source-material/assets/` (see `tools/build_assets.py` for the expected folders), then:

```bash
pip install pillow numpy
npm run assets
```

## Tests

```bash
npm test                                         # unit tests
npm run build && npm run preview & npm run test:e2e   # browser test (needs Playwright + Chromium)
npm run test:e2e2                                 # Chapter 2 browser test (same preview server)
npm run test:training                             # training yard browser test
```

See `BUILD.md` for the latest results and what has not been tested on a physical device.
