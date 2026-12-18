// Enemy AI. Uses exactly the same movement, range and damage rules (and preview maths) as the player.
// Guards hold choke points until threatened, hunters pursue vulnerable units, archers seek legal firing
// distance, medics save wounded allies. Out of reach -> path toward a legal attack square, stopping on the
// furthest free tile along the way (never "trying" to enter an occupied tile).
import { SPELLS } from './data';
import { type BattleState, type Action, type BEvent, act, current, moveCurrent, actionLegal, attackTargets, isFoe, isFriend, spellAffected, unitById, reachFor } from './battle';
import { dijkstra, idx, manhattan, pathTo, reach, threatArea, tilesInRange, unitAt, terrainAt } from './movement';
import { canLand, COVER } from './terrain';
import { previewDamage, spellAmount } from './combat';
import { type Unit, attackRange, knownSpells } from './units';

export interface Plan { x: number; y: number; action: Action }

type Cand = { x: number; y: number; score: number; action: Action };

function destTiles(s: BattleState, u: Unit): [number, number][] {
  const r = reachFor(s, u);
  return [...r.dest].sort((a, b) => a - b).map((i) => [i % s.map.w, Math.floor(i / s.map.w)]);
}

function withPos<T>(u: Unit, x: number, y: number, f: () => T): T {
  const ox = u.x, oy = u.y;
  u.x = x; u.y = y;
  try { return f(); } finally { u.x = ox; u.y = oy; }
}

function attackScore(s: BattleState, u: Unit, t: Unit, mode: 'damage' | 'hunt'): number {
  const dmg = previewDamage(u, t, terrainAt(s.map, t.x, t.y));
  const kill = dmg >= t.hp;
  let sc = dmg * 10 + (kill ? 60 : 0);
  if (t.leader) sc += 8;
  if (mode === 'hunt') sc += Math.round((1 - t.hp / t.maxHp) * 40) + (10 - Math.min(10, t.def)) * 3 + (t.maxHp < 14 ? 10 : 0);
  return sc;
}

function bestAttack(s: BattleState, u: Unit, mode: 'damage' | 'hunt' | 'archer', dests: [number, number][]): Cand | null {
  let best: Cand | null = null;
  const dmgSpells = knownSpells(u).filter((k) => SPELLS[k.id].kind === 'damage');
  for (const [x, y] of dests) {
    withPos(u, x, y, () => {
      // offensive magic (same legality checks as the player's Magic menu)
      for (const sp of dmgSpells) for (const rank of [1, 2] as const) {
        if (rank > sp.rank || u.mp < SPELLS[sp.id].cost[rank - 1]) continue;
        for (const [cx, cy] of tilesInRange(s.map, x, y, 0, SPELLS[sp.id].range)) {
          const aff = spellAffected(s, u, sp.id, rank, cx, cy);
          if (!aff.length) continue;
          let sc = -SPELLS[sp.id].cost[rank - 1] * 3 - manhattan(x, y, u.x, u.y) * 0.01;
          for (const t of aff) { const d = spellAmount(sp.id, rank, t); sc += d * 10 + (d >= t.hp ? 60 : 0); }
          if (!best || sc > best.score) best = { x, y, score: sc, action: { type: 'magic', spell: sp.id, rank, x: cx, y: cy } };
        }
      }
      for (const t of attackTargets(s, u)) {
        let sc = attackScore(s, u, t, mode === 'hunt' ? 'hunt' : 'damage');
        if (mode === 'archer') {
          // prefer covered firing spots that no foe stands next to
          sc += Math.round(COVER[terrainAt(s.map, x, y)] * 20);
          const adj = s.units.some((o) => isFoe(u, o) && manhattan(x, y, o.x, o.y) === 1);
          if (adj) sc -= 15;
        }
        // tiny preference for moving less (stable, natural-looking)
        sc -= manhattan(x, y, u.x, u.y) * 0.01;
        if (!best || sc > best.score) best = { x, y, score: sc, action: { type: 'attack', target: t.id } };
      }
    });
  }
  return best;
}

/** Move toward the nearest legal attack square of the chosen targets, stopping on a free tile. */
function approach(s: BattleState, u: Unit, targets: Unit[], prefer?: (t: Unit) => number): Plan {
  const stay: Plan = { x: u.x, y: u.y, action: { type: 'stay' } };
  if (!targets.length) return stay;
  const field = dijkstra(s.map, s.units, u, Infinity);
  const [mn, mx] = attackRange(u);
  let goal = -1, goalScore = Infinity;
  for (const t of targets) {
    for (const [gx, gy] of tilesInRange(s.map, t.x, t.y, mn, mx)) {
      const gi = idx(s.map, gx, gy);
      const node = field.get(gi);
      if (!node || !canLand(u.profile, terrainAt(s.map, gx, gy))) continue;
      const occ = unitAt(s.units, gx, gy, u);
      const sc = node.cost + (occ ? 3 : 0) + (prefer ? prefer(t) : 0);
      if (sc < goalScore || (sc === goalScore && gi < goal)) { goalScore = sc; goal = gi; }
    }
  }
  const r = reach(s.map, s.units, u);
  if (goal >= 0) {
    const path = pathTo(s.map, field, goal % s.map.w, Math.floor(goal / s.map.w));
    for (let i = path.length - 1; i >= 0; i--) {
      const [px, py] = path[i];
      if (r.dest.has(idx(s.map, px, py))) return { x: px, y: py, action: { type: 'stay' } };
    }
    return stay;
  }
  // No legal square is reachable at all (blocked): close the straight-line distance instead.
  let best: [number, number] = [u.x, u.y];
  let bd = Math.min(...targets.map((t) => manhattan(u.x, u.y, t.x, t.y)));
  for (const i of [...r.dest].sort((a, b) => a - b)) {
    const x = i % s.map.w, y = Math.floor(i / s.map.w);
    const d = Math.min(...targets.map((t) => manhattan(x, y, t.x, t.y)));
    if (d < bd) { bd = d; best = [x, y]; }
  }
  return { x: best[0], y: best[1], action: { type: 'stay' } };
}

function foesOf(s: BattleState, u: Unit) { return s.units.filter((o) => isFoe(u, o)); }

/** Is this guard threatened? Any foe that could strike it next turn, or that stands inside its own reach. */
function guardThreatened(s: BattleState, u: Unit): boolean {
  if (u.hp < u.maxHp) return true;
  const me = idx(s.map, u.x, u.y);
  for (const f of foesOf(s, u)) {
    if (threatArea(s.map, s.units, f).attack.has(me)) return true;
  }
  const mine = threatArea(s.map, s.units, u).attack;
  return foesOf(s, u).some((f) => mine.has(idx(s.map, f.x, f.y)));
}

function medicPlan(s: BattleState, u: Unit, dests: [number, number][]): Plan | null {
  const mend = knownSpells(u).find((k) => k.id === 'mend');
  if (!mend || u.mp < SPELLS.mend.cost[0]) return null;
  let best: Cand | null = null;
  for (const [x, y] of dests) {
    withPos(u, x, y, () => {
      for (const [cx, cy] of tilesInRange(s.map, x, y, 0, SPELLS.mend.range)) {
        const aff = spellAffected(s, u, 'mend', 1, cx, cy);
        if (!aff.length) continue;
        const t = aff[0];
        const missing = t.maxHp - t.hp;
        if (missing < 4 && t.hp / t.maxHp > 0.6) continue;
        const sc = missing * 10 + (t.hp / t.maxHp < 0.5 ? 30 : 0) - manhattan(x, y, u.x, u.y) * 0.01;
        if (!best || sc > best.score) best = { x, y, score: sc, action: { type: 'magic', spell: 'mend', rank: 1, x: cx, y: cy } };
      }
    });
  }
  return best;
}

function extractorPlan(s: BattleState, u: Unit): Plan {
  const armed = s.telegraphs.find((t) => t.id === u.id);
  if (armed) return { x: u.x, y: u.y, action: { type: 'sigil-fire' } as Action };
  // adjacent foe? strike with the staff
  const atk = bestAttack(s, u, 'damage', [[u.x, u.y]]);
  if (atk && s.flags.extractorStruck !== s.round - 1) {
    return { x: atk.x, y: atk.y, action: atk.action };
  }
  // telegraph a 3x3 sigil over the densest group of foes within range 4
  let best: { x: number; y: number; n: number } | null = null;
  for (const [cx, cy] of tilesInRange(s.map, u.x, u.y, 0, SPELLS.drain.range)) {
    let n = 0;
    for (const f of foesOf(s, u)) if (Math.abs(f.x - cx) <= 1 && Math.abs(f.y - cy) <= 1) n += f.leader ? 1.5 : 1;
    if (n > 0 && (!best || n > best.n)) best = { x: cx, y: cy, n };
  }
  if (best) return { x: u.x, y: u.y, action: { type: 'sigil', x: best.x, y: best.y } as Action };
  return approach(s, u, foesOf(s, u));
}

export interface PlanOpts { focus?: string; goal?: [number, number] }

/** Walk toward a goal tile along the cheapest path, stopping on the furthest free tile. */
export function towardGoal(s: BattleState, u: Unit, gx: number, gy: number): Plan {
  const field = dijkstra(s.map, s.units, u, Infinity);
  const r = reach(s.map, s.units, u);
  const path = pathTo(s.map, field, gx, gy);
  for (let i = path.length - 1; i >= 0; i--) if (r.dest.has(idx(s.map, path[i][0], path[i][1]))) return { x: path[i][0], y: path[i][1], action: { type: 'stay' } };
  return { x: u.x, y: u.y, action: { type: 'stay' } };
}

export function planTurn(s: BattleState, u: Unit, opts: PlanOpts = {}): Plan {
  const dests = destTiles(s, u);
  let foes = foesOf(s, u);
  const stay: Plan = { x: u.x, y: u.y, action: { type: 'stay' } };
  if (opts.goal) {
    const atk = bestAttack(s, u, 'damage', dests);
    if (atk && atk.score >= 60) return { x: atk.x, y: atk.y, action: atk.action }; // take a kill on the way
    return towardGoal(s, u, opts.goal[0], opts.goal[1]);
  }
  if (!foes.length) return stay;
  if (opts.focus) {
    const f = foes.find((x) => x.id === opts.focus);
    if (f) {
      const atk = bestAttack(s, u, 'damage', dests);
      const onBoss = dests.length ? (() => { let best: Cand | null = null; for (const [x, y] of dests) withPos(u, x, y, () => { if (attackTargets(s, u).includes(f)) { const sc = -manhattan(x, y, u.x, u.y); if (!best || sc > best.score) best = { x, y, score: sc, action: { type: 'attack', target: f.id } }; } }); return best as Cand | null; })() : null;
      if (onBoss) return { x: onBoss.x, y: onBoss.y, action: onBoss.action };
      if (atk) return { x: atk.x, y: atk.y, action: atk.action };
      foes = [f];
      return approach(s, u, foes);
    }
  }
  switch (u.ai || 'aggressive') {
    case 'still': return stay;
    case 'sapper': return sapperPlan(s, u, dests) || defaultPlan(s, u, dests, foes);
    case 'booth': {
      // the toll captain holds his booth until attacked or until an ally reaches the east bank
      if (!u.alert && (u.hp < u.maxHp || s.flags.boothAlert)) u.alert = true;
      if (!u.alert) { const here = bestAttack(s, u, 'damage', [[u.x, u.y]]); return here ? { x: here.x, y: here.y, action: here.action } : stay; }
      return defaultPlan(s, u, dests, foes);
    }
    case 'olt': {
      // Warden Olt keeps his platform until half HP, then pursues the nearest reachable ally
      if (u.hp * 2 > u.maxHp) { const here = bestAttack(s, u, 'damage', [[u.x, u.y]]); return here ? { x: here.x, y: here.y, action: here.action } : stay; }
      const a = bestAttack(s, u, 'damage', dests);
      if (a) return { x: a.x, y: a.y, action: a.action };
      const field = dijkstra(s.map, s.units, u, Infinity);
      const reachable = foes.filter((f) => [[0, -1], [1, 0], [0, 1], [-1, 0]].some(([dx, dy]) => field.has(idx(s.map, f.x + dx, f.y + dy))));
      const near = (reachable.length ? reachable : foes).map((f) => ({ f, d: Math.min(...[[0, -1], [1, 0], [0, 1], [-1, 0]].map(([dx, dy]) => field.get(idx(s.map, f.x + dx, f.y + dy))?.cost ?? Infinity)) }))
        .sort((p, q) => p.d - q.d)[0];
      return approach(s, u, near ? [near.f] : foes);
    }
    case 'extractor': return extractorPlan(s, u);
    case 'guard': {
      if (!u.alert && guardThreatened(s, u)) u.alert = true;
      if (!u.alert) {
        // hold the choke point; strike only what is already in reach from where it stands
        const here = bestAttack(s, u, 'damage', [[u.x, u.y]]);
        return here ? { x: here.x, y: here.y, action: here.action } : stay;
      }
      const a = bestAttack(s, u, 'damage', dests);
      return a ? { x: a.x, y: a.y, action: a.action } : approach(s, u, foes);
    }
    case 'ambush':
      // hides at its post (e.g. the ford) like a guard, then hunts once threatened
      if (!u.alert && guardThreatened(s, u)) u.alert = true;
      if (!u.alert) { const here = bestAttack(s, u, 'hunt', [[u.x, u.y]]); return here ? { x: here.x, y: here.y, action: here.action } : stay; }
    // falls through
    case 'hunter': {
      const a = bestAttack(s, u, 'hunt', dests);
      if (a) return { x: a.x, y: a.y, action: a.action };
      // pursue the most vulnerable unit (low HP ratio, low DEF)
      return approach(s, u, foes, (t) => Math.round((t.hp / t.maxHp) * 6 + t.def * 0.5));
    }
    case 'archer': {
      const a = bestAttack(s, u, 'archer', dests);
      return a ? { x: a.x, y: a.y, action: a.action } : approach(s, u, foes);
    }
    case 'medic': {
      const m = medicPlan(s, u, dests);
      if (m) return m;
      const a = bestAttack(s, u, 'damage', dests);
      if (a) return { x: a.x, y: a.y, action: a.action };
      // stay behind friends
      const friends = s.units.filter((o) => isFriend(u, o) && o !== u && o.ai !== 'medic');
      return friends.length ? approach(s, u, foes, () => 0) : stay;
    }
    default: {
      const a = bestAttack(s, u, 'damage', dests);
      return a ? { x: a.x, y: a.y, action: a.action } : approach(s, u, foes);
    }
  }
}

function defaultPlan(s: BattleState, u: Unit, dests: [number, number][], foes: Unit[]): Plan {
  const a = bestAttack(s, u, 'damage', dests);
  return a ? { x: a.x, y: a.y, action: a.action } : approach(s, u, foes);
}

/**
 * Sappers: walk to the assigned store; on it, stay put (striking whatever stands next to it); if the way is
 * blocked, attack the units in the way. Once the store has burned (or no store is assigned) fight normally.
 */
function sapperPlan(s: BattleState, u: Unit, dests: [number, number][]): Plan | null {
  const sid = s.flags['target:' + u.id] as string | undefined;
  const site = sid ? (s.sites || []).find((k) => k.id === sid) : undefined;
  if (!site || s.flags['burned:' + sid]) return null;
  const strikeFrom = (x: number, y: number): Plan => {
    const here = bestAttack(s, u, 'damage', [[x, y]]);
    return here ? { x, y, action: here.action } : { x, y, action: { type: 'stay' } };
  };
  if (u.x === site.x && u.y === site.y) return strikeFrom(u.x, u.y);
  if (dests.some(([x, y]) => x === site.x && y === site.y)) return strikeFrom(site.x, site.y);
  const occupant = unitAt(s.units, site.x, site.y, u);
  const field = dijkstra(s.map, s.units, u, Infinity);
  const open = field.has(idx(s.map, site.x, site.y));
  if (open && !occupant) {
    const p = towardGoal(s, u, site.x, site.y);
    return strikeFrom(p.x, p.y);
  }
  // blocked: hit whoever is in the way, preferring units nearest the store
  const foes = s.units.filter((o) => isFoe(u, o));
  const blockers = foes.slice().sort((a, b) => manhattan(a.x, a.y, site.x, site.y) - manhattan(b.x, b.y, site.x, site.y));
  const a = bestAttack(s, u, 'damage', dests);
  if (a) return { x: a.x, y: a.y, action: a.action };
  return approach(s, u, blockers.slice(0, 2));
}

/** Plan and execute the current enemy's turn with the normal move/act functions. */
export function runAiTurn(s: BattleState): BEvent[] {
  const u = current(s)!;
  const plan = planTurn(s, u);
  const ev: BEvent[] = [];
  if (plan.x !== u.x || plan.y !== u.y) ev.push(...moveCurrent(s, plan.x, plan.y));
  const action = actionLegal(s, u, plan.action) ? { type: 'stay' as const } : plan.action;
  ev.push(...act(s, action));
  return ev;
}

export { unitById };
