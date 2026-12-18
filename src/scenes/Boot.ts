import Phaser from 'phaser';
import { Session } from '../game/session';
import { txt, COL } from '../ui/ui';

/** Loads the font and the save store, then the asset manifest. */
export class BootScene extends Phaser.Scene {
  constructor() { super('Boot'); }
  preload() { this.load.json('manifest', 'assets/manifest.json'); this.load.json('tilesjson', 'assets/tiles/tiles.json'); }
  async create() {
    try {
      const f400 = new FontFace('Atkinson', 'url(assets/fonts/atkinson-400.woff2)', { weight: '400' });
      const f700 = new FontFace('Atkinson', 'url(assets/fonts/atkinson-700.woff2)', { weight: '700' });
      await Promise.all([f400.load(), f700.load()]).then((fs) => fs.forEach((f) => document.fonts.add(f)));
    } catch (e) { console.warn('font failed', e); }
    await Session.init();
    this.scene.start('Preload');
  }
}

export class PreloadScene extends Phaser.Scene {
  constructor() { super('Preload'); }
  preload() {
    const W = this.scale.width, H = this.scale.height;
    const t = txt(this, W / 2, H / 2 - 30, 'THE LAST WITNESS', { size: 40, color: COL.gold, origin: [0.5, 0.5], bold: true });
    const g = this.add.graphics();
    this.load.on('progress', (p: number) => { g.clear().fillStyle(0x5a4c86).fillRect(W / 2 - 200, H / 2 + 20, 400, 14).fillStyle(0xf2c84b).fillRect(W / 2 - 200, H / 2 + 20, 400 * p, 14); });
    void t;
    const m = this.cache.json.get('manifest');
    this.load.spritesheet('tiles', 'assets/tiles/tiles.png', { frameWidth: 32, frameHeight: 32 });
    const sp = m.spriteSize || 32;
    for (const k of m.sprites) this.load.spritesheet('spr_' + k, `assets/sprites/${k}.png`, { frameWidth: sp, frameHeight: sp });
    for (const [k, v] of Object.entries(m.closeups) as [string, { w: number; h: number }][]) this.load.spritesheet('cu_' + k, `assets/closeups/${k}.png`, { frameWidth: v.w, frameHeight: v.h });
    for (const k of m.portraits) this.load.image('portrait_' + k, `assets/portraits/${k}.png`);
    for (const k of m.backgrounds) this.load.image('bg_' + k, `assets/backgrounds/${k}.png`);
    for (const [k, v] of Object.entries(m.fx) as [string, { frames: number; size: number }][]) this.load.spritesheet('fx_' + k, `assets/fx/${k}.png`, { frameWidth: v.size, frameHeight: v.size });
    this.load.image('fx_arrow', 'assets/fx/arrow.png');
    this.load.spritesheet('cursor', 'assets/ui/cursor.png', { frameWidth: 32, frameHeight: 32 });
    for (const k of m.ui) this.load.image(k, `assets/ui/${k}.png`);
  }
  create() {
    const m = this.cache.json.get('manifest');
    for (const k of m.sprites) {
      ['down', 'left', 'right', 'up'].forEach((d, row) => {
        this.anims.create({ key: `${k}_${d}`, frames: this.anims.generateFrameNumbers('spr_' + k, { start: row * 4, end: row * 4 + 3 }), frameRate: 6, repeat: -1 });
      });
    }
    for (const [k, v] of Object.entries(m.fx) as [string, { frames: number }][]) {
      this.anims.create({ key: 'fx_' + k, frames: this.anims.generateFrameNumbers('fx_' + k, { start: 0, end: v.frames - 1 }), frameRate: 14, repeat: 0 });
    }
    this.anims.create({ key: 'cursor', frames: this.anims.generateFrameNumbers('cursor', { start: 0, end: 1 }), frameRate: 3, repeat: -1 });
    const q = new URLSearchParams(location.search);
    if (q.get('scene')) { this.scene.start(q.get('scene')!); return; }
    this.scene.start('Title');
  }
}

/** Tile frame index by name. */
export function tileFrame(scene: Phaser.Scene, name: string): number {
  const j = scene.cache.json.get('tilesjson');
  return j.frames[name] ?? 0;
}
