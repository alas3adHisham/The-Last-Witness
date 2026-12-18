// A simple "competent player" used by tests and balance checks. It plays the human side with the same
// AI routines (aggressive / medic) and answers Lucifer's offer as told. It never cheats: every move goes
// through moveCurrent/act exactly like the UI.
import { type BattleState, type BEvent, beginTurn, current, moveCurrent, act, actionLegal, answerOffer, askLucifer, isFoe, reachFor, attackTargets } from './battle';
import { planTurn, runAiTurn } from './ai';
import { manhattan, threatArea, idx } from './movement';

export interface AutoOpts { acceptOffer?: boolean; maxRounds?: number; onEvents?: (ev: BEvent[]) => void }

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
  if (!u.ai) u.ai = u.cls === 'monk' ? 'medic' : 'aggressive';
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
  const o = s.objective;
  const popts = o.type === 'boss' && u.cls !== 'monk' ? { focus: o.id } : o.type === 'reach' && u.leader && s.round >= 3 ? { goal: [o.x, o.y] as [number, number] } : {};
  let p = planTurn(s, u, popts);
  u.ai = saved;
  if (u.leader) p = leaderSafety(s, u, p);
  if (p.x !== u.x || p.y !== u.y) ev.push(...moveCurrent(s, p.x, p.y));
  ev.push(...act(s, actionLegal(s, u, p.action) ? { type: 'stay' } : p.action));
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
