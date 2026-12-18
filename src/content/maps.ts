// Map parsing: one character per tile. The legend gives both rules terrain and the visual tile.
import type { Terrain } from '../sim/terrain';
import type { BattleMap } from '../sim/movement';

export interface TileInfo { terrain: Terrain; tile: string }

export const LEGEND: Record<string, TileInfo> = {
  '.': { terrain: 'grass', tile: 'grass' },
  ':': { terrain: 'grass', tile: 'grass2' },
  '=': { terrain: 'road', tile: 'road' },
  ',': { terrain: 'road', tile: 'cobble' },
  '_': { terrain: 'road', tile: 'floor' },
  'B': { terrain: 'road', tile: 'bridge' }, // a bridge counts as road
  'T': { terrain: 'woods', tile: 'woods' },
  '^': { terrain: 'hill', tile: 'hill' },
  's': { terrain: 'hill', tile: 'steps' },
  'r': { terrain: 'hill', tile: 'rubble' },
  '~': { terrain: 'water', tile: 'water' },
  'w': { terrain: 'water', tile: 'channel' },
  'f': { terrain: 'ford', tile: 'ford' },
  'p': { terrain: 'ford', tile: 'puddle' },
  '#': { terrain: 'wall', tile: 'wall' },
  'H': { terrain: 'wall', tile: 'house' },
  'S': { terrain: 'wall', tile: 'stall' },
  'F': { terrain: 'water', tile: 'fountain' },
  'D': { terrain: 'wall', tile: 'door' },
  'G': { terrain: 'wall', tile: 'grate' },
  'C': { terrain: 'wall', tile: 'cell' },
  'X': { terrain: 'road', tile: 'seal' },
  'o': { terrain: 'road', tile: 'dooropen' },
};

export interface ParsedMap extends BattleMap { tiles: string[]; rows: string[] }

export function parseMap(rows: string[]): ParsedMap {
  const h = rows.length, w = rows[0].length;
  const terrain: Terrain[] = [], tiles: string[] = [];
  for (const row of rows) {
    if (row.length !== w) throw new Error(`ragged map row: "${row}"`);
    for (const ch of row) {
      const info = LEGEND[ch];
      if (!info) throw new Error(`unknown map char "${ch}"`);
      terrain.push(info.terrain); tiles.push(info.tile);
    }
  }
  return { w, h, terrain, tiles, rows };
}

/** Replace a tile (e.g. a door that opens). Keeps rows/tiles/terrain in sync. */
export function setTile(m: BattleMap & { tiles?: string[]; rows?: string[] }, x: number, y: number, ch: string) {
  const info = LEGEND[ch];
  const i = y * m.w + x;
  m.terrain[i] = info.terrain;
  if (m.tiles) m.tiles[i] = info.tile;
  if (m.rows) m.rows[y] = m.rows[y].slice(0, x) + ch + m.rows[y].slice(x + 1);
}
