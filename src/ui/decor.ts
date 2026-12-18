// Map dressing shared by the town and the battle maps: varied ground tiles, grass spilling over
// paved edges, small scattered props, soft shadows under characters, and screen lighting.
// Everything here is decoration only: it never changes where units may walk.
import Phaser from 'phaser';
import { tileFrame } from '../scenes/Boot';

/** Stable per-cell pseudo-random number in [0,1). */
export function cellRand(x: number, y: number, salt = 0): number {
  let h = (x * 374761393 + y * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const VARIANTS: Record<string, string[]> = {
  grass: ['grass', 'grass', 'grass_v1', 'grass_v2', 'grass_v3'],
  cobble: ['cobble', 'cobble', 'cobble', 'cobble_v1', 'cobble_v2'],
  road: ['road', 'road', 'road_v1'],
  floor: ['floor', 'floor', 'floor_v1', 'floor_v2'],
};

/** A ground tile name, swapped for one of its variants so large areas don't look stamped. */
export function variantOf(scene: Phaser.Scene, name: string, x: number, y: number): string {
  const v = VARIANTS[name];
  if (!v) return name;
  const pick = v[Math.floor(cellRand(x, y, 7) * v.length)];
  return scene.cache.json.get('tilesjson').frames[pick] != null ? pick : name;
}

export type Ground = 'grass' | 'paved' | 'other';

export interface DecorOpts {
  w: number; h: number; tile: number;
  ground: (x: number, y: number) => Ground;
  /** may a small prop be scattered here (open, flat, not a special tile) */
  propOk: (x: number, y: number) => boolean;
  props: string[];
  density: number;
}

/** Grass fringes over paved edges, then scattered props. Returns one container to add above the tiles. */
export function drawDecor(scene: Phaser.Scene, o: DecorOpts): Phaser.GameObjects.Container {
  const c = scene.add.container(0, 0);
  const T = o.tile;
  const G = (x: number, y: number): Ground => (x < 0 || y < 0 || x >= o.w || y >= o.h ? 'other' : o.ground(x, y));
  for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) {
    if (G(x, y) === 'paved') {
      const sides: [string, number, number][] = [['n', 0, -1], ['s', 0, 1], ['w', -1, 0], ['e', 1, 0]];
      for (const [s, dx, dy] of sides) if (G(x + dx, y + dy) === 'grass') c.add(scene.add.image(x * T, y * T, 'tiles', tileFrame(scene, 'fringe_' + s)).setOrigin(0));
    }
    if (o.props.length && o.propOk(x, y) && cellRand(x, y, 3) < o.density) {
      const p = o.props[Math.floor(cellRand(x, y, 5) * o.props.length)];
      const img = scene.add.image(x * T + (cellRand(x, y, 9) - 0.5) * 8, y * T + (cellRand(x, y, 11) - 0.5) * 6, 'tiles', tileFrame(scene, p)).setOrigin(0);
      if (cellRand(x, y, 13) < 0.5) img.setFlipX(true);
      c.add(img);
    }
  }
  return c;
}

/** A soft dark ellipse that keeps itself under a sprite's feet. */
export function footShadow(scene: Phaser.Scene, layer: Phaser.GameObjects.Container, target: Phaser.GameObjects.Sprite, w = 30, h = 10) {
  const s = scene.add.image(target.x, target.y - 2, 'soft_shadow').setDisplaySize(w, h).setAlpha(0.55);
  layer.add(s);
  const sync = () => { if (!target.active) { s.destroy(); scene.events.off('postupdate', sync); return; } s.setPosition(target.x, target.y - 2).setVisible(target.visible).setAlpha(0.55 * target.alpha); };
  scene.events.on('postupdate', sync);
  scene.events.once('shutdown', () => scene.events.off('postupdate', sync));
  return s;
}

/** Screen-space lighting over the map: a soft vignette, warm by day, cold blue at night. */
export function addLighting(scene: Phaser.Scene, mood: 'day' | 'night' | 'dungeon') {
  const W = scene.scale.width, H = scene.scale.height;
  const key = 'vignette_' + mood;
  if (!scene.textures.exists(key)) {
    const cv = scene.textures.createCanvas(key, 256, 128)!;
    const ctx = cv.getContext();
    const g = ctx.createRadialGradient(128, 64, 30, 128, 64, 150);
    const edge = mood === 'day' ? 'rgba(20,12,30,0.42)' : mood === 'night' ? 'rgba(4,8,30,0.72)' : 'rgba(6,2,14,0.7)';
    const mid = mood === 'day' ? 'rgba(255,220,150,0.06)' : mood === 'night' ? 'rgba(10,20,60,0.25)' : 'rgba(30,10,50,0.18)';
    g.addColorStop(0, mid); g.addColorStop(0.55, mid); g.addColorStop(1, edge);
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 128);
    cv.setFilter(Phaser.Textures.FilterMode.LINEAR);
    cv.refresh();
  }
  return scene.add.image(0, 0, key).setOrigin(0).setDisplaySize(W, H).setScrollFactor(0);
}
