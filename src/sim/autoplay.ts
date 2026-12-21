// A simple "competent player" used by tests and balance checks. It plays the human side with the same
// AI routines (aggressive / medic) and answers Lucifer's offer as told. It never cheats: every move goes
// through moveCurrent/act exactly like the UI.
import { type BattleState, type BEvent, type Site, type Action, beginTurn, current, moveCurrent, act, actionLegal, answerOffer, askLucifer, isFoe, reachFor, attackTargets, sitesOf, stayTarget, living } from './battle';
import type { Unit } from './units';
import { planTurn, runAiTurn } from './ai';
import { manhattan, threatArea, idx } from './movement';

export interface AutoOpts {
  acceptOffer?: boolean; maxRounds?: number; onEvents?: (ev: BEvent[]) => void;
  /** pick up chests on the way (off for "no optional gear" balance runs) */
  loot?: boolean;
  /** optional interactions to pursue: 'register' (Contract B), 'valves' (06), 'bothWheels' (05 with the raft) */
  extras?: string[];
  /** Battle 05: which wheel to turn first */
  wheel?: 'wheelN' | 'wheelS';
}

/** Interaction tiles this side wants right now, in priority order (Chapter 2 objectives). */
function wantedSites(s: BattleState, opts: AutoOpts): Site[] {
  const open = sitesOf(s).filter((k) => !k.done);
  const ex = opts.extras || [];
  const out: Site[] = [];
  switch (s.defId) {
    case 'c2_01': out.push(...open.filter((k) => k.kind === 'goal')); break;
    case 'c2_A': out.push(...open.filter((k) => k.kind === 'cage')); break;
    case 'c2_03': { const n = (Number(s.flags.bellStep) || 0) + 1; out.push(...open.filter((k) => k.id === 'bell' + n)); break; }
    case 'c2_B': if (ex.includes('register')) out.push(...open.filter((k) => k.kind === 'register')); break;
    case 'c2_05': {
      const turned = s.flags.wheelN || s.flags.wheelS;
      if (!turned) out.push(...open.filter((k) => k.id === (opts.wheel || 'wheelN')));
      else if (s.flags.raft && ex.includes('bothWheels')) out.push(...open.filter((k) => k.kind === 'wheel'));
      break;
    }
    case 'c2_06': if (ex.includes('valves')) out.push(...open.filter((k) => k.kind === 'valve')); break;
  }
  if (opts.loot) {
    // a careful player only detours for a chest that no enemy can reach this turn
    const threat = new Set<number>();
    for (const f of living(s, 'enemy')) for (const i of threatArea(s.map, s.units, f).attack) threat.add(i);
    out.push(...open.filter((k) => k.kind === 'chest' && !threat.has(idx(s.map, k.x, k.y))));
  }
  return out;
}

/** Each wanted site goes to the nearest free ally (leader-only sites to the leader). */
function siteFor(s: BattleState, u: Unit, opts: AutoOpts): Site | null {
  const allies = living(s, 'ally').filter((a) => !a.joinRound || a.joinRound <= s.round);
  const taken = new Set<string>();
  for (const k of wantedSites(s, opts)) {
    const cands = allies.filter((a) => !taken.has(a.id) && (!k.leaderOnly || a.leader));
    if (!cands.length) continue;
    // keep the leader out of the scrum unless the site is theirs alone
    const pickFrom = k.leaderOnly ? cands : cands.filter((a) => !a.leader).length ? cands.filter((a) => !a.leader) : cands;
    const best = pickFrom.sort((a, b) => manhattan(a.x, a.y, k.x, k.y) - manhattan(b.x, b.y, k.x, k.y) || a.id.localeCompare(b.id))[0];
    taken.add(best.id);
    if (best === u) return k;
  }
  return null;
}

/** Plain Stay unless this unit means to use the tile (never ring the wrong bell or turn a wheel by accident). */
function careful(s: BattleState, u: Unit, a: Action, want: Site | null): Action {
  if (a.type !== 'stay') return a;
  const t = stayTarget(s, u);
  if (!t) return a;
  return want && t.site.id === want.id ? { type: 'stay' } : { type: 'stay', plain: true };
}

export function playerTurn(s: BattleState, opts: AutoOpts = {}): BEvent[] {
  const u = current(s)!;
  const ev: BEvent[] = [];
  if (s.flags.offerPending && !s.flags.offerAnswered && u.leader) {
    s.flags.offerPending = false;
    ev.push(...answerOffer(s, !!opts.acceptOffer));
  }
  if (u.leader && s.possession && s.units.some((o) => isFoe(u, o) && manhattan(u.x, u.y, o.x, o.y) <= 2)) {
    if (askLucifer(s, 'possession').granted) return [...ev, ...act(s, { type: 'borrowed', power: 'possession' })];
  }
  const saved = u.ai;
  if (!u.ai || u.ai === 'still') u.ai = (u.cls === 'monk' || u.cls === 'fieldmedic') ? 'medic' : 'aggressive';
  // like a person would: walk over to recruitable neutrals when it's cheap to do so
  const recruitable = s.units.find((n) => n.side === 'neutral' && n.alive && (n.id === 'brann' || n.id === 'ferryman' || n.id === 'pell'));
  if (recruitable && !u.leader) {
    const r = reachFor(s, u);
    for (const i of [...r.dest].sort((a, b) => a - b)) {
      const x = i % s.map.w, y = Math.floor(i / s.map.w);
      if (manhattan(x, y, recruitable.x, recruitable.y) === 1) {
        u.ai = saved;
        if (x !== u.x || y !== u.y) ev.push(...moveCurrent(s, x, y));
        const t = attackTargets(s, u)[0];
        return [...ev, ...act(s, t ? { type: 'attack', target: t.id } : { type: 'stay' })];
      }
    }
  }
  const want = siteFor(s, u, opts);
  if (want) {
    const r = reachFor(s, u);
    if (r.dest.has(idx(s.map, want.x, want.y))) {
      if (want.x !== u.x || want.y !== u.y) ev.push(...moveCurrent(s, want.x, want.y));
      return [...ev, ...act(s, careful(s, u, { type: 'stay' }, want))];
    }
  }
  const o = s.objective;
  const sappers = s.defId === 'c2_04' ? living(s, 'enemy').filter((e) => e.id === 'sapN' || e.id === 'sapS') : [];
  const focus = sappers.length && u.cls !== 'monk' && u.cls !== 'fieldmedic' ? sappers.sort((a, b) => manhattan(u.x, u.y, a.x, a.y) - manhattan(u.x, u.y, b.x, b.y))[0].id : undefined;
  const popts = want ? { goal: [want.x, want.y] as [number, number] } : focus ? { focus } : o.type === 'boss' && u.cls !== 'monk' && u.cls !== 'fieldmedic' ? { focus: o.id } : o.type === 'reach' && u.leader && s.round >= 3 ? { goal: [o.x, o.y] as [number, number] } : {};
  let p = planTurn(s, u, popts);
  u.ai = saved;
  if (u.leader) p = leaderSafety(s, u, p);
  if (p.x !== u.x || p.y !== u.y) ev.push(...moveCurrent(s, p.x, p.y));
  ev.push(...act(s, careful(s, u, actionLegal(s, u, p.action) ? { type: 'stay' } : p.action, want)));
  return ev;
}

export function autoplay(s: BattleState, opts: AutoOpts = {}): BattleState {
  const max = opts.maxRounds ?? 40;
  while (!s.outcome && s.round <= max) {
    const ev = beginTurn(s);
    opts.onEvents?.(ev);
    if (s.outcome) break;
    const u = current(s);
    if (!u) break;
    const ev2 = u.side === 'ally' ? playerTurn(s, opts) : runAiTurn(s);
    opts.onEvents?.(ev2);
  }
  return s;
}

/** A careful human keeps the leader out of crossfire: never end a turn where 2+ foes (or any foe when hurt) can strike. */
function leaderSafety(s: BattleState, u: ReturnType<typeof current> & object, p: ReturnType<typeof planTurn>): ReturnType<typeof planTurn> {
  const foes = s.units.filter((o) => isFoe(u, o));
  const threats = foes.map((f) => threatArea(s.map, s.units, f).attack);
  const danger = (x: number, y: number) => threats.reduce((n, t) => n + (t.has(idx(s.map, x, y)) ? 1 : 0), 0);
  const limit = u.hp <= u.maxHp * 0.5 ? 0 : 2;
  if (danger(p.x, p.y) <= limit) return p;
  // pick the safest reachable tile; attack from it if anything is in range
  const ox = u.x, oy = u.y;
  const r = reachFor(s, u);
  let best = { x: ox, y: oy, d: Infinity, dist: Infinity };
  for (const i of [...r.dest].sort((a, b) => a - b)) {
    const x = i % s.map.w, y = Math.floor(i / s.map.w);
    const d = danger(x, y);
    const near = Math.min(...foes.map((f) => manhattan(x, y, f.x, f.y)));
    if (d < best.d || (d === best.d && near < best.dist)) best = { x, y, d, dist: near };
  }
  u.x = best.x; u.y = best.y;
  const t = attackTargets(s, u).sort((a, b) => a.hp - b.hp)[0];
  u.x = ox; u.y = oy;
  return { x: best.x, y: best.y, action: t ? { type: 'attack', target: t.id } : { type: 'stay' } };
}
