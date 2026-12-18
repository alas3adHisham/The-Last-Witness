# Credits

## Artwork
* **Source illustrations:** the project's own LevelUp IRL art packs (Art and Project Pack v1, Aligned
  Character Layers v1.1, Modular Assets v1.0), supplied by the project owner. They are kept in
  `source-material/` (not committed, not in the public build) and converted by `tools/build_assets.py`.
  Mapping checked against the lineup: `mage_female.png` shows the male mage (Orren) and
  `ranger_male.png` shows the blonde female ranger (Nera); warriors and monks match their names.
* **Generated for this game by `tools/build_assets.py`** (original work, no third-party art): pixelized
  close-up battle poses, portraits, recoloured enemies (Veyran soldiers, spearmen, archers, hunters, Open
  Eye acolytes, wardens, the Extractor), Brann's horse, Lucifer's look, every four-direction map walk
  cycle, all map tiles, close-up backgrounds, spell and hit effects, UI icons and app icons.

## Font
* **Atkinson Hyperlegible** by the Braille Institute of America, SIL Open Font License 1.1 (via @fontsource/atkinson-hyperlegible).
  Licence text: `public/assets/fonts/OFL-LICENSE.txt`.

## Audio
* All music and sound effects are synthesized at runtime with the Web Audio API (`src/audio/audio.ts`).
  Original compositions; no samples.

## Engine and tools
* Phaser 3 (MIT), TypeScript (Apache-2.0), Vite (MIT), Vitest (MIT), Playwright (Apache-2.0) for tests,
  Pillow and NumPy for the asset pipeline.

## Design
* Game design, story and rules: the project's `CLAUDE.md` and `battle.json`. Battle feel inspired by
  classic 16-bit tactical RPGs; all characters, maps, story and assets are original to this project.
