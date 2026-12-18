// Weighted shortest paths over four cardinal steps. Each step pays the DESTINATION tile's cost.
// Allies may be crossed but never shared as a destination; ground units can't cross enemies;
// flyers cross enemies and water but can't land on occupied squares, deep water or walls.
// The same functions drive the player's previews and the enemy AI.
import { type Terrain, moveCost, canLand } from './terrain';
import type { Unit } from './units';
import { attackRange, hasTrait, wears } from './units';

export interface BattleMap { w: number; h: number; terrain: Terrain[] }

export const idx = (m: { w: number }, x: number, y: number) => y * m.w + x;
export const inBounds = (m: BattleMap, x: number, y: number) => x >= 0 && y >= 0 && x < m.w && y < m.h;
export const terrainAt = (m: BattleMap, x: number, y: number): Terrain => m.terrain[idx(m, x, y)];
export const manhattan = (ax: number, ay: number, bx: number, by: number) => Math.abs(ax - bx) + Math.abs(ay - by);
export const DIRS: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

export interface Node { cost: number; prev: number; /** full tile path when the search had extra state (Mara's free ford) */ trail?: number[] }

/** Cost to ENTER a tile for this unit: terrain table, adjusted by Waders (ford costs 1 if passable). */
export function stepCost(u: Unit, t: Terrain): number | null {
  const c = moveCost(u.profile, t);
  if (c == null) return null;
  if (t === 'ford' && wears(u, 'waders')) return Math.min(c, 1);
  return c;
}
export interface Reach {
  /** every tile the unit can pass through within its MOV, with path cost */
  nodes: Map<number, Node>;
  /** subset of nodes where the unit may END its move (includes its own tile) */
  dest: Set<number>;
}

function hostile(a: Unit, b: Unit) { return a.side !== b.side; }

export function unitAt(units: Unit[], x: number, y: number, except?: Unit): Unit | undefined {
  return units.find((u) => u.alive && u !== except && u.x === x && u.y === y);
}

/**
 * Dijkstra from the unit's tile. limit = budget (MOV) or Infinity for AI distance fields.
 * `ignoreUnits` lets the AI plan a long route through friends (they will move).
 */
export function dijkstra(m: BattleMap, units: Unit[], u: Unit, limit: number): Map<number, Node> {
  if (hasTrait(u, 'fordFree')) return dijkstraFordFree(m, units, u, limit);
  const flyer = u.profile === 'flight';
  const block = blockers(m, units, u, flyer);
  const nodes = new Map<number, Node>();
  const start = idx(m, u.x, u.y);
  nodes.set(start, { cost: 0, prev: -1 });
  const open: number[] = [start];
  const done = new Set<number>();
  while (open.length) {
    // small maps: linear scan for the cheapest open node is fast enough and keeps ordering deterministic
    let bi = 0;
    for (let i = 1; i < open.length; i++) {
      const a = nodes.get(open[i])!, b = nodes.get(open[bi])!;
      if (a.cost < b.cost || (a.cost === b.cost && open[i] < open[bi])) bi = i;
    }
    const cur = open.splice(bi, 1)[0];
    if (done.has(cur)) continue;
    done.add(cur);
    const cx = cur % m.w, cy = Math.floor(cur / m.w);
    const base = nodes.get(cur)!.cost;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (!inBounds(m, nx, ny)) continue;
      const ni = idx(m, nx, ny);
      if (block.has(ni)) continue;
      const c = stepCost(u, terrainAt(m, nx, ny));
      if (c == null) continue;
      const nc = base + c;
      if (nc > limit) continue;
      const old = nodes.get(ni);
      if (!old || nc < old.cost) { nodes.set(ni, { cost: nc, prev: cur }); open.push(ni); }
    }
  }
  return nodes;
}

function blockers(m: BattleMap, units: Unit[], u: Unit, flyer: boolean): Set<number> {
  const block = new Set<number>();
  for (const o of units) {
    if (!o.alive || o === u) continue;
    if (hostile(u, o) && !flyer) block.add(idx(m, o.x, o.y));
  }
  return block;
}

/**
 * Mara: once per turn, the first ford she enters costs 0. Non-negative costs, with a "spent" bit in the
 * search state, so Dijkstra stays exact. The result is collapsed to the cheapest state per tile; each
 * node carries its full trail so paths stay consistent.
 */
function dijkstraFordFree(m: BattleMap, units: Unit[], u: Unit, limit: number): Map<number, Node> {
  const block = blockers(m, units, u, false);
  type S = { cost: number; prev: number };
  const st = new Map<number, S>(); // key = tile*2 + spent
  const start = idx(m, u.x, u.y) * 2;
  st.set(start, { cost: 0, prev: -1 });
  const open: number[] = [start];
  const done = new Set<number>();
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) {
      const a = st.get(open[i])!, b = st.get(open[bi])!;
      if (a.cost < b.cost || (a.cost === b.cost && open[i] < open[bi])) bi = i;
    }
    const cur = open.splice(bi, 1)[0];
    if (done.has(cur)) continue;
    done.add(cur);
    const tile = cur >> 1, spent = cur & 1;
    const cx = tile % m.w, cy = Math.floor(tile / m.w);
    const base = st.get(cur)!.cost;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (!inBounds(m, nx, ny)) continue;
      const ni = idx(m, nx, ny);
      if (block.has(ni)) continue;
      const t = terrainAt(m, nx, ny);
      let c = stepCost(u, t);
      if (c == null) continue;
      let ns = spent;
      if (t === 'ford' && !spent) { c = 0; ns = 1; }
      const nc = base + c;
      if (nc > limit) continue;
      const nk = ni * 2 + ns;
      const old = st.get(nk);
      if (!old || nc < old.cost) { st.set(nk, { cost: nc, prev: cur }); open.push(nk); }
    }
  }
  const nodes = new Map<number, Node>();
  for (const [k, v] of st) {
    const tile = k >> 1;
    const old = nodes.get(tile);
    if (old && old.cost <= v.cost) continue;
    const trail: number[] = [];
    for (let q = k; q !== -1; q = st.get(q)!.prev) trail.unshift(q >> 1);
    nodes.set(tile, { cost: v.cost, prev: trail.length > 1 ? trail[trail.length - 2] : -1, trail });
  }
  return nodes;
}

export function reach(m: BattleMap, units: Unit[], u: Unit, movOverride?: number): Reach {
  const nodes = dijkstra(m, units, u, movOverride ?? u.mov);
  const dest = new Set<number>();
  for (const [i] of nodes) {
    const x = i % m.w, y = Math.floor(i / m.w);
    const own = x === u.x && y === u.y;
    if (!own && (unitAt(units, x, y, u) || !canLand(u.profile, terrainAt(m, x, y)))) continue;
    dest.add(i);
  }
  return { nodes, dest };
}

export function pathTo(m: BattleMap, nodes: Map<number, Node>, x: number, y: number): [number, number][] {
  const out: [number, number][] = [];
  let i = idx(m, x, y);
  if (!nodes.has(i)) return out;
  const trail = nodes.get(i)!.trail;
  if (trail) return trail.map((t) => [t % m.w, Math.floor(t / m.w)] as [number, number]);
  while (i !== -1) { out.unshift([i % m.w, Math.floor(i / m.w)]); i = nodes.get(i)!.prev; }
  return out;
}

/** Tiles at Manhattan distance within [min,max] of (x,y). */
export function tilesInRange(m: BattleMap, x: number, y: number, min: number, max: number): [number, number][] {
  const out: [number, number][] = [];
  for (let dy = -max; dy <= max; dy++) for (let dx = -max; dx <= max; dx++) {
    const d = Math.abs(dx) + Math.abs(dy);
    if (d < min || d > max) continue;
    const nx = x + dx, ny = y + dy;
    if (inBounds(m, nx, ny)) out.push([nx, ny]);
  }
  return out;
}

/** Enemy inspection: every tile this unit could reach and every tile it could hit next turn. */
export function threatArea(m: BattleMap, units: Unit[], u: Unit): { move: Set<number>; attack: Set<number> } {
  const r = reach(m, units, u);
  const [mn, mx] = attackRange(u);
  const attack = new Set<number>();
  for (const i of r.dest) {
    const x = i % m.w, y = Math.floor(i / m.w);
    for (const [tx, ty] of tilesInRange(m, x, y, mn, mx)) attack.add(idx(m, tx, ty));
  }
  return { move: r.dest, attack };
}
