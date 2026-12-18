// Terrain depth: one pass drawn over the flat tiles so the map reads at a glance.
// Tall tiles (walls, houses, trees) get a lit top edge, a darker front face and a cast shadow;
// low tiles (hills, crates, woods) a short shadow; sunken tiles (water) an inner shadow at the bank.
// Every tile a unit cannot enter is outlined in dark, and the battle map gets a faint grid.
import Phaser from 'phaser';

export type Relief = 'flat' | 'low' | 'tall' | 'sunk';

export interface DepthOpts {
  w: number; h: number; tile: number;
  relief: (x: number, y: number) => Relief;
  blocked: (x: number, y: number) => boolean;
  grid?: boolean;
}

export function drawDepth(scene: Phaser.Scene, o: DepthOpts): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  const T = o.tile;
  const R = (x: number, y: number): Relief => (x < 0 || y < 0 || x >= o.w || y >= o.h ? 'flat' : o.relief(x, y));
  const B = (x: number, y: number) => (x < 0 || y < 0 || x >= o.w || y >= o.h ? false : o.blocked(x, y));
  const height = (r: Relief) => (r === 'tall' ? 2 : r === 'low' ? 1 : r === 'sunk' ? -1 : 0);

  // faint grid on open ground (drawn first so shadows sit over it)
  if (o.grid) {
    g.lineStyle(1, 0x000000, 0.16);
    for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) {
      if (B(x, y)) continue;
      g.strokeRect(x * T + 0.5, y * T + 0.5, T - 1, T - 1);
    }
  }

  for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) {
    const r = R(x, y), hgt = height(r), px = x * T, py = y * T;
    if (hgt > 0) {
      // cast shadow onto lower neighbours: south (long) and east (short), light from the top-left
      const sLen = hgt === 2 ? 14 : 9;
      if (height(R(x, y + 1)) < hgt) {
        for (let i = 0; i < sLen; i++) { g.fillStyle(0x000000, (hgt === 2 ? 0.42 : 0.36) * (1 - i / sLen)); g.fillRect(px + 2, py + T + i, T - 2, 1); }
      }
      if (height(R(x + 1, y)) < hgt) {
        const eLen = hgt === 2 ? 6 : 3;
        for (let i = 0; i < eLen; i++) { g.fillStyle(0x000000, 0.26 * (1 - i / eLen)); g.fillRect(px + T + i, py + 3, 1, T - 3); }
      }
      if (hgt === 2) {
        // front face: darker lower band where the block meets the ground in front of it
        if (height(R(x, y + 1)) < 2) { g.fillStyle(0x000000, 0.32); g.fillRect(px, py + T - 8, T, 8); g.fillStyle(0x000000, 0.55); g.fillRect(px, py + T - 1, T, 1); }
        // lit top edge
        if (height(R(x, y - 1)) < 2) { g.fillStyle(0xffffff, 0.22); g.fillRect(px, py, T, 2); }
      } else {
        if (height(R(x, y - 1)) < 1) { g.fillStyle(0xffffff, 0.12); g.fillRect(px, py, T, 1); }
      }
    } else if (hgt < 0) {
      // sunken water: the bank above throws an inner shadow; a pale lip on the far bank
      if (height(R(x, y - 1)) >= 0) {
        for (let i = 0; i < 8; i++) { g.fillStyle(0x000814, 0.45 * (1 - i / 8)); g.fillRect(px, py + i, T, 1); }
      }
      if (height(R(x - 1, y)) >= 0) {
        for (let i = 0; i < 4; i++) { g.fillStyle(0x000814, 0.3 * (1 - i / 4)); g.fillRect(px + i, py, 1, T); }
      }
      if (height(R(x, y + 1)) >= 0) { g.fillStyle(0xd8e8f0, 0.35); g.fillRect(px, py + T - 2, T, 2); }
    }
  }

  // dark outline where a blocked tile meets open ground: "you cannot step here"
  g.lineStyle(2, 0x0b0814, 0.7);
  for (let y = 0; y < o.h; y++) for (let x = 0; x < o.w; x++) {
    if (!B(x, y)) continue;
    const px = x * T, py = y * T;
    if (y > 0 && !B(x, y - 1)) g.lineBetween(px, py + 1, px + T, py + 1);
    if (y < o.h - 1 && !B(x, y + 1)) g.lineBetween(px, py + T - 1, px + T, py + T - 1);
    if (x > 0 && !B(x - 1, y)) g.lineBetween(px + 1, py, px + 1, py + T);
    if (x < o.w - 1 && !B(x + 1, y)) g.lineBetween(px + T - 1, py, px + T - 1, py + T);
  }
  return g;
}
