// The battle state machine. Pure TypeScript, fully serializable (JSON), no rendering.
// Flow per unit: beginTurn -> (move/undo)* -> act (ends the turn) -> beginTurn ...
import { ITEMS, MAX_ITEMS, SPELLS, type SpellId } from './data';
import { type RngState, int, makeRng, shuffle } from './rng';
import { type BattleMap, idx, manhattan, reach, pathTo, tilesInRange, terrainAt, unitAt, inBounds } from './movement';
import { type Strike, type SpellHit, resolveAttack, spellArea, applySpell, xpFor, previewDamage } from './combat';
import { type Unit, type LevelUp, attackRange, canEquip, gainXp, knownSpells, autoEquip, totalAtk } from './units';
import { type LuciferState, requestPower, unlockedPowers, addControl } from './lucifer';
import type { Terrain } from './terrain';

export type Objective =
  | { type: 'rout' }
  | { type: 'reach'; x: number; y: number }
  | { type: 'boss'; id: string };

export interface Telegraph { id: string; tiles: [number, number][]; power: number }

export interface Pending { id: string; fromX: number; fromY: number; moved: boolean }

export interface BattleState {
  v: 1;
  defId: string;
  map: BattleMap;
  units: Unit[];
  round: number;
  order: string[];
  turn: number;
  rng: RngState;
  pending: Pending | null;
  outcome: null | 'victory' | 'defeat' | 'retreat';
  objective: Objective;
  flags: Record<string, number | boolean | string>;
  telegraphs: Telegraph[];
  lucifer: LuciferState | null;
  /** one-activation voluntary possession granted by accepting Lucifer's offer */
  possession: boolean;
  /** a borrowed power Lucifer agreed to lend for this unit's turn */
  granted: string | null;
  /** chests opened this battle (permanent ones are also recorded in the campaign) */
  opened: string[];
  turnsTaken: number;
  chapter: number;
}

export type BEvent =
  | { t: 'round'; round: number; order: string[] }
  | { t: 'turn'; id: string }
  | { t: 'move'; id: string; path: [number, number][] }
  | { t: 'attack'; actor: string; target: string; terrain: Terrain; strikes: Strike[]; label?: string }
  | { t: 'spell'; actor: string; spell: string; rank: 1 | 2; center: [number, number]; hits: SpellHit[]; terrain: Terrain }
  | { t: 'item'; actor: string; item: string; target: string; amount: number }
  | { t: 'give'; actor: string; item: string; target: string }
  | { t: 'xp'; id: string; amount: number }
  | { t: 'levelup'; up: LevelUp }
  | { t: 'defeat'; id: string }
  | { t: 'say'; s: string; text: string }
  | { t: 'join'; id: string }
  | { t: 'leave'; id: string }
  | { t: 'spawn'; id: string }
  | { t: 'chest'; id: string; item: string; flag: string; stored: boolean }
  | { t: 'telegraph'; id: string; tiles: [number, number][] }
  | { t: 'offer' }
  | { t: 'refused'; s: string; text: string }
  | { t: 'control'; value: number; unlocked: string[] }
  | { t: 'terrain'; x: number; y: number; terrain: Terrain }
  | { t: 'stay'; id: string }
  | { t: 'outcome'; result: 'victory' | 'defeat' | 'retreat' };

export type Action =
  | { type: 'attack'; target: string }
  | { type: 'magic'; spell: SpellId; rank: 1 | 2; x: number; y: number }
  | { type: 'use'; slot: number; target: string }
  | { type: 'give'; slot: number; target: string }
  | { type: 'horn' }
  | { type: 'borrowed'; power: string; target?: string }
  | { type: 'stay' }
  // enemy-only: the extractor marks a 3x3 sigil on its turn and detonates it on its next turn
  | { type: 'sigil'; x: number; y: number }
  | { type: 'sigil-fire' };

/** Battle-specific scripting. Lives in content, keyed by defId, never serialized. */
export interface BattleHooks {
  onRoundStart?(s: BattleState, ev: BEvent[]): void;
  onTurnStart?(s: BattleState, u: Unit, ev: BEvent[]): void;
  onTurnEnd?(s: BattleState, u: Unit, ev: BEvent[]): void;
  onDefeat?(s: BattleState, u: Unit, ev: BEvent[]): void;
}
const HOOKS: Record<string, BattleHooks> = {};
export function registerHooks(defId: string, h: BattleHooks) { HOOKS[defId] = h; }
const hooks = (s: BattleState) => HOOKS[s.defId] || {};

export function newBattle(o: {
  defId: string; map: BattleMap; units: Unit[]; objective: Objective; seed: number;
  lucifer?: LuciferState | null; flags?: BattleState['flags']; chapter?: number;
}): BattleState {
  return {
    v: 1, defId: o.defId, map: o.map, units: o.units, round: 0, order: [], turn: 0, rng: makeRng(o.seed),
    pending: null, outcome: null, objective: o.objective, flags: { ...(o.flags || {}) }, telegraphs: [],
    lucifer: o.lucifer ? { ...o.lucifer } : null, possession: false, granted: null, opened: [], turnsTaken: 0, chapter: o.chapter || 1,
  };
}

export const unitById = (s: BattleState, id: string) => s.units.find((u) => u.id === id)!;
export const living = (s: BattleState, side?: Unit['side']) => s.units.filter((u) => u.alive && (!side || u.side === side));
export const leaderOf = (s: BattleState) => s.units.find((u) => u.leader)!;
export const current = (s: BattleState): Unit | null => (s.pending ? unitById(s, s.pending.id) : null);
export const tileTerrain = (s: BattleState, x: number, y: number) => terrainAt(s.map, x, y);

/**
 * Initiative: every living unit on both sides, AGI + seeded integer in [-2, 2], descending.
 * Ties are broken by a seeded shuffle (shuffle first, then a stable sort).
 */
export function rollInitiative(s: BattleState): string[] {
  const live = s.units.filter((u) => u.alive && u.side !== 'neutral' && (u.joinRound ?? 0) <= s.round);
  const key = new Map<string, number>();
  for (const u of live) key.set(u.id, u.agi + int(s.rng, -2, 2));
  const arr = shuffle(s.rng, live.map((u) => u.id));
  return arr.sort((a, b) => key.get(b)! - key.get(a)!); // Array.sort is stable
}

/** Advance to the next living actor (rolling a new round when needed). Returns the events to show. */
export function beginTurn(s: BattleState): BEvent[] {
  const ev: BEvent[] = [];
  if (s.outcome) return ev;
  if (s.pending) return ev; // already mid-turn (e.g. resumed from a save)
  for (let guard = 0; guard < 500; guard++) {
    if (s.turn >= s.order.length) {
      s.round++;
      hooks(s).onRoundStart?.(s, ev);
      s.order = rollInitiative(s);
      s.turn = 0;
      ev.push({ t: 'round', round: s.round, order: [...s.order] });
      checkOutcome(s, ev);
      if (s.outcome) return ev;
      if (!s.order.length) return ev;
    }
    const u = unitById(s, s.order[s.turn]);
    if (!u || !u.alive || u.side === 'neutral') { s.turn++; continue; } // skip fallen units
    s.pending = { id: u.id, fromX: u.x, fromY: u.y, moved: false };
    s.granted = null;
    ev.push({ t: 'turn', id: u.id });
    hooks(s).onTurnStart?.(s, u, ev);
    return ev;
  }
  throw new Error('no actor found');
}

export function reachFor(s: BattleState, u: Unit) {
  // A unit that already moved this turn previews from its original tile.
  if (s.pending && s.pending.id === u.id && s.pending.moved) {
    const save = [u.x, u.y];
    u.x = s.pending.fromX; u.y = s.pending.fromY;
    const r = reach(s.map, s.units, u);
    [u.x, u.y] = save;
    return r;
  }
  return reach(s.map, s.units, u);
}

/** Move the current unit (uncommitted). Moving again re-plans from the original tile. */
export function moveCurrent(s: BattleState, x: number, y: number): BEvent[] {
  const u = current(s);
  if (!u) throw new Error('no current unit');
  const p = s.pending!;
  const ox = u.x, oy = u.y;
  u.x = p.fromX; u.y = p.fromY;
  const r = reach(s.map, s.units, u);
  if (!r.dest.has(idx(s.map, x, y))) { u.x = ox; u.y = oy; throw new Error(`illegal destination ${x},${y}`); }
  const path = pathTo(s.map, r.nodes, x, y);
  u.x = x; u.y = y;
  p.moved = x !== p.fromX || y !== p.fromY;
  return [{ t: 'move', id: u.id, path }];
}

/** Back: undo uncommitted movement. */
export function undoMove(s: BattleState): boolean {
  const u = current(s);
  if (!u || !s.pending!.moved) return false;
  u.x = s.pending!.fromX; u.y = s.pending!.fromY;
  s.pending!.moved = false;
  return true;
}

export const isFoe = (a: Unit, b: Unit) => b.alive && b.side !== a.side && b.side !== 'neutral' && a.side !== 'neutral';
export const isFriend = (a: Unit, b: Unit) => b.alive && b.side === a.side;

export function attackTargets(s: BattleState, u: Unit): Unit[] {
  const [mn, mx] = attackRange(u);
  return s.units.filter((o) => isFoe(u, o) && (() => { const d = manhattan(u.x, u.y, o.x, o.y); return d >= mn && d <= mx; })());
}

export function spellCenters(s: BattleState, u: Unit, spell: SpellId, rank: 1 | 2): { x: number; y: number; affected: Unit[] }[] {
  const def = SPELLS[spell];
  const out: { x: number; y: number; affected: Unit[] }[] = [];
  for (const [x, y] of tilesInRange(s.map, u.x, u.y, 0, def.range)) {
    const affected = spellAffected(s, u, spell, rank, x, y);
    if (affected.length) out.push({ x, y, affected });
  }
  return out;
}

/** Damage spells affect enemies only; heals affect allies (including the caster). */
export function spellAffected(s: BattleState, u: Unit, spell: SpellId, rank: 1 | 2, x: number, y: number): Unit[] {
  const heal = SPELLS[spell].kind === 'heal';
  const out: Unit[] = [];
  for (const [ax, ay] of spellArea(x, y, rank)) {
    if (!inBounds(s.map, ax, ay)) continue;
    const t = unitAt(s.units, ax, ay);
    if (!t) continue;
    if (heal ? isFriend(u, t) : isFoe(u, t)) out.push(t);
  }
  return out;
}

export interface CommandState { enabled: boolean; reason?: string }
export interface Commands { attack: CommandState; magic: CommandState; item: CommandState; stay: CommandState }

/** The four-command menu, with a reason for anything disabled. */
export function commands(s: BattleState, u: Unit): Commands {
  const [mn, mx] = attackRange(u);
  const targets = attackTargets(s, u);
  let attack: CommandState = { enabled: targets.length > 0 };
  if (!targets.length) {
    const near = s.units.some((o) => isFoe(u, o) && manhattan(u.x, u.y, o.x, o.y) < mn);
    attack.reason = near ? `Too close: ${u.name}'s weapon needs range ${mn}-${mx}` : `No enemy within range ${mn === mx ? mn : `${mn}-${mx}`}`;
  }
  if (u.equipped < 0) attack = { enabled: false, reason: 'No weapon equipped' };
  const spells = knownSpells(u);
  const borrowed = borrowedOptions(s, u);
  let magic: CommandState = { enabled: false, reason: 'Knows no magic' };
  if (spells.length || borrowed.length) {
    const castable = spells.some((sp) => {
      const cost = SPELLS[sp.id].cost[0];
      return u.mp >= cost && spellCenters(s, u, sp.id, 1).length > 0;
    });
    magic = castable || borrowed.length ? { enabled: true } : { enabled: false, reason: spells.some((sp) => u.mp >= SPELLS[sp.id].cost[0]) ? 'No target in range' : 'Not enough MP' };
  }
  const item: CommandState = u.items.length ? { enabled: true } : { enabled: false, reason: 'Carrying nothing' };
  return { attack, magic, item, stay: { enabled: true } };
}

/** Borrowed powers this unit may ask for right now (leader only). */
export function borrowedOptions(s: BattleState, u: Unit): { id: string; name: string; free?: boolean }[] {
  if (!u.leader || !s.lucifer || !s.lucifer.contacted) return [];
  const out: { id: string; name: string; free?: boolean }[] = [];
  if (s.possession) out.push({ id: 'possession', name: 'Let him in (once)', free: true });
  for (const p of unlockedPowers(s.lucifer, s.chapter)) out.push({ id: p.id, name: p.name });
  return out;
}

/**
 * Ask Lucifer for a borrowed power. A refusal is returned as an event and never consumes the turn.
 * When granted, the power can then be used with act({type:'borrowed'}).
 */
export function askLucifer(s: BattleState, power: string): { granted: boolean; ev: BEvent[] } {
  const u = current(s)!;
  if (!u.leader || !s.lucifer) return { granted: false, ev: [] };
  if (power === 'possession') { if (!s.possession) return { granted: false, ev: [] }; s.granted = 'possession'; return { granted: true, ev: [] }; }
  // one request per power per turn: asking again immediately just gets silence (no re-rolling a refusal)
  const stamp = `${s.round}.${s.turn}`;
  if (s.flags['asked:' + power] === stamp) return { granted: false, ev: [{ t: 'refused', s: '', text: 'Nothing answers. Not this turn.' }] };
  s.flags['asked:' + power] = stamp;
  const ans = requestPower(s.lucifer, power, s.rng, s.chapter);
  if (ans.granted) { s.granted = power; return { granted: true, ev: [{ t: 'say', s: ans.speaker, text: ans.line }] }; }
  return { granted: false, ev: [{ t: 'refused', s: ans.speaker, text: ans.line }] };
}

function award(s: BattleState, u: Unit, amount: number, ev: BEvent[]) {
  if (amount <= 0 || u.side !== 'ally') return;
  ev.push({ t: 'xp', id: u.id, amount });
  const up = gainXp(u, amount, s.rng);
  if (up) ev.push({ t: 'levelup', up });
}

function defeatCheck(s: BattleState, targets: Unit[], ev: BEvent[]) {
  for (const t of targets) {
    if (t.alive && t.hp <= 0) {
      t.alive = false;
      ev.push({ t: 'defeat', id: t.id });
      hooks(s).onDefeat?.(s, t, ev);
    }
  }
}

/** Free action: equip a carried weapon (does not end the turn). */
export function equip(s: BattleState, u: Unit, slot: number): boolean {
  if (!canEquip(u, u.items[slot])) return false;
  u.equipped = slot;
  return true;
}

/** Free action: discard an item (the UI asks for confirmation first). Bound items can't be dropped. */
export function discard(u: Unit, slot: number): boolean {
  const it = ITEMS[u.items[slot]];
  if (!it || it.bound) return false;
  u.items.splice(slot, 1);
  if (u.equipped === slot) u.equipped = -1;
  else if (u.equipped > slot) u.equipped--;
  autoEquip(u);
  return true;
}

export function actionLegal(s: BattleState, u: Unit, a: Action): string | null {
  switch (a.type) {
    case 'stay': return null;
    case 'attack': {
      const t = s.units.find((o) => o.id === a.target);
      if (!t || !isFoe(u, t)) return 'not a foe';
      if (u.equipped < 0) return 'no weapon';
      const [mn, mx] = attackRange(u);
      const d = manhattan(u.x, u.y, t.x, t.y);
      return d >= mn && d <= mx ? null : 'out of range';
    }
    case 'magic': {
      const known = knownSpells(u).find((k) => k.id === a.spell);
      if (!known || known.rank < a.rank) return 'spell not learned';
      if (u.mp < SPELLS[a.spell].cost[a.rank - 1]) return 'not enough MP';
      if (manhattan(u.x, u.y, a.x, a.y) > SPELLS[a.spell].range) return 'out of range';
      return spellAffected(s, u, a.spell, a.rank, a.x, a.y).length ? null : 'no one affected';
    }
    case 'use': {
      const it = ITEMS[u.items[a.slot]];
      if (!it || it.kind !== 'consumable') return 'not usable';
      const t = s.units.find((o) => o.id === a.target);
      if (!t || !isFriend(u, t) || manhattan(u.x, u.y, t.x, t.y) > 1) return 'target must be you or adjacent ally';
      return null;
    }
    case 'give': {
      const it = ITEMS[u.items[a.slot]];
      if (!it || it.bound) return 'cannot hand this over';
      const t = s.units.find((o) => o.id === a.target);
      if (!t || !isFriend(u, t) || t === u || manhattan(u.x, u.y, t.x, t.y) !== 1) return 'needs an adjacent ally';
      if (t.items.length >= MAX_ITEMS) return `${t.name} can't carry more`;
      return null;
    }
    case 'sigil': return u.ai === 'extractor' ? null : 'enemy only';
    case 'sigil-fire': return s.telegraphs.some((g) => g.id === u.id) ? null : 'no sigil';
    case 'horn': return u.leader && u.items.includes('retreat_horn') ? null : 'only the leader can blow the horn';
    case 'borrowed': {
      if (!u.leader || s.granted !== a.power) return 'not granted';
      if (a.power === 'cinder_edge' || a.power === 'possession') {
        if (a.power === 'possession' && !a.target) return null; // possession can also be a burst with no target
        const t = s.units.find((o) => o.id === a.target);
        if (!t || !isFoe(u, t)) return 'not a foe';
        const d = manhattan(u.x, u.y, t.x, t.y);
        return d >= 1 && d <= (a.power === 'possession' ? 2 : 1) ? null : 'out of range';
      }
      return null;
    }
  }
}

/** Confirm one action: resolves everything, awards XP, runs hooks, ends the unit's turn. */
export function act(s: BattleState, a: Action): BEvent[] {
  const u = current(s);
  if (!u) throw new Error('no current unit');
  const bad = actionLegal(s, u, a);
  if (bad) throw new Error(`illegal action ${a.type}: ${bad}`);
  const ev: BEvent[] = [];
  const t = 'target' in a && a.target ? unitById(s, a.target) : null;
  switch (a.type) {
    case 'stay': ev.push({ t: 'stay', id: u.id }); break;
    case 'attack': {
      const strikes = resolveAttack(s.rng, u, t!, tileTerrain(s, t!.x, t!.y));
      ev.push({ t: 'attack', actor: u.id, target: t!.id, terrain: tileTerrain(s, t!.x, t!.y), strikes });
      if (u.ai === 'extractor') s.flags.extractorStruck = s.round;
      const dealt = strikes.reduce((n, k) => n + k.damage, 0);
      const kill = t!.hp <= 0;
      defeatCheck(s, [t!], ev);
      award(s, u, xpFor(u.level, t!.level, kill, dealt > 0), ev);
      break;
    }
    case 'magic': {
      const sp = SPELLS[a.spell];
      u.mp -= sp.cost[a.rank - 1];
      const affected = spellAffected(s, u, a.spell, a.rank, a.x, a.y);
      const hits = applySpell(a.spell, a.rank, affected);
      ev.push({ t: 'spell', actor: u.id, spell: a.spell, rank: a.rank, center: [a.x, a.y], hits, terrain: tileTerrain(s, a.x, a.y) });
      if (sp.kind === 'heal') {
        const healed = hits.some((h) => h.amount > 0);
        award(s, u, xpFor(u.level, u.level, false, healed), ev);
      } else {
        const kill = affected.some((x) => x.hp <= 0);
        const lvl = Math.max(...affected.map((x) => x.level));
        defeatCheck(s, affected, ev);
        award(s, u, xpFor(u.level, lvl, kill, hits.some((h) => h.amount > 0)), ev);
      }
      break;
    }
    case 'use': {
      const id = u.items[a.slot];
      const it = ITEMS[id];
      const before = t!.hp;
      t!.hp = Math.min(t!.maxHp, t!.hp + (it.heal || 0));
      u.items.splice(a.slot, 1);
      if (u.equipped > a.slot) u.equipped--;
      ev.push({ t: 'item', actor: u.id, item: id, target: t!.id, amount: t!.hp - before });
      // support XP only when the item actually helped someone else
      if (t !== u) award(s, u, xpFor(u.level, u.level, false, t!.hp > before), ev);
      break;
    }
    case 'give': {
      const id = u.items[a.slot];
      u.items.splice(a.slot, 1);
      if (u.equipped === a.slot) u.equipped = -1; else if (u.equipped > a.slot) u.equipped--;
      autoEquip(u);
      t!.items.push(id);
      autoEquip(t!);
      ev.push({ t: 'give', actor: u.id, item: id, target: t!.id });
      break;
    }
    case 'sigil': {
      const tiles: [number, number][] = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (inBounds(s.map, a.x + dx, a.y + dy)) tiles.push([a.x + dx, a.y + dy]);
      s.telegraphs.push({ id: u.id, tiles, power: SPELLS.drain.power[0] });
      ev.push({ t: 'telegraph', id: u.id, tiles });
      ev.push({ t: 'say', s: u.name, text: 'The sigil drinks first. Step out of it, if you can.' });
      break;
    }
    case 'sigil-fire': {
      const g = s.telegraphs.find((x) => x.id === u.id)!;
      s.telegraphs = s.telegraphs.filter((x) => x !== g);
      const inside = s.units.filter((o) => isFoe(u, o) && g.tiles.some(([x, y]) => o.x === x && o.y === y));
      const hits = inside.map((o) => { const before = o.hp; o.hp = Math.max(0, o.hp - Math.max(1, Math.floor(g.power * (1 - o.res)))); return { target: o.id, amount: before - o.hp, hpBefore: before, hpAfter: o.hp, heal: false }; });
      ev.push({ t: 'telegraph', id: u.id, tiles: [] });
      ev.push({ t: 'spell', actor: u.id, spell: 'drain', rank: 2, center: g.tiles[4] || g.tiles[0], hits, terrain: tileTerrain(s, u.x, u.y) });
      defeatCheck(s, inside, ev);
      break;
    }
    case 'horn': {
      ev.push({ t: 'say', s: '', text: 'The retreat horn sounds. Everyone falls back to the sanctuary.' });
      s.outcome = 'retreat';
      ev.push({ t: 'outcome', result: 'retreat' });
      break;
    }
    case 'borrowed': {
      s.granted = null;
      if (a.power === 'possession') {
        // Voluntary possession lasts exactly one activation.
        s.possession = false;
        if (s.lucifer) s.lucifer.activations++;
        const foes = s.units.filter((o) => isFoe(u, o) && manhattan(u.x, u.y, o.x, o.y) <= 2);
        const hits = foes.map((f) => { const before = f.hp; f.hp = Math.max(0, f.hp - 10); return { target: f.id, amount: before - f.hp, hpBefore: before, hpAfter: f.hp, heal: false }; });
        ev.push({ t: 'spell', actor: u.id, spell: 'hellfire', rank: 2, center: [u.x, u.y], hits, terrain: tileTerrain(s, u.x, u.y) });
        const kill = foes.some((f) => f.hp <= 0);
        defeatCheck(s, foes, ev);
        if (foes.length) award(s, u, xpFor(u.level, Math.max(...foes.map((f) => f.level)), kill, true), ev);
      } else if (a.power === 'cinder_edge') {
        const strikes = resolveAttack(s.rng, u, t!, tileTerrain(s, t!.x, t!.y), 5, true);
        ev.push({ t: 'attack', actor: u.id, target: t!.id, terrain: tileTerrain(s, t!.x, t!.y), strikes, label: 'Cinder Edge' });
        const kill = t!.hp <= 0;
        defeatCheck(s, [t!], ev);
        award(s, u, xpFor(u.level, t!.level, kill, strikes.some((k) => k.damage > 0)), ev);
      } else if (a.power === 'ashen_ward') {
        const before = u.hp;
        u.hp = Math.min(u.maxHp, u.hp + 12);
        ev.push({ t: 'item', actor: u.id, item: 'ashen_ward', target: u.id, amount: u.hp - before });
      }
      break;
    }
  }
  return finishTurn(s, u, ev);
}

function finishTurn(s: BattleState, u: Unit, ev: BEvent[]): BEvent[] {
  if (!s.outcome) hooks(s).onTurnEnd?.(s, u, ev);
  checkOutcome(s, ev);
  s.pending = null;
  s.granted = null;
  s.turn++;
  s.turnsTaken++;
  return ev;
}

export function checkOutcome(s: BattleState, ev: BEvent[]) {
  if (s.outcome) return;
  const leader = leaderOf(s);
  if (!leader.alive) { s.outcome = 'defeat'; ev.push({ t: 'outcome', result: 'defeat' }); return; }
  const o = s.objective;
  const foes = living(s, 'enemy');
  if (o.type === 'rout' && foes.length === 0) s.outcome = 'victory';
  if (o.type === 'reach' && ((leader.x === o.x && leader.y === o.y) || foes.length === 0)) s.outcome = 'victory';
  if (o.type === 'boss') { const b = s.units.find((x) => x.id === o.id); if (b && !b.alive) s.outcome = 'victory'; }
  if (s.outcome) ev.push({ t: 'outcome', result: s.outcome });
}

/** Add a unit mid-battle. It joins the initiative order from the NEXT round. */
export function addUnit(s: BattleState, u: Unit, ev: BEvent[]) {
  u.joinRound = s.round + 1;
  s.units.push(u);
  ev.push({ t: 'spawn', id: u.id });
}

/** A neutral recruit becomes an ally; it acts from the next round. */
export function recruit(s: BattleState, id: string, ev: BEvent[]) {
  const u = unitById(s, id);
  u.side = 'ally';
  u.joinRound = s.round + 1;
  ev.push({ t: 'join', id });
}

/** Leader answers Lucifer's offer. Refusing costs nothing; accepting grants one possession. */
export function answerOffer(s: BattleState, accept: boolean): BEvent[] {
  const ev: BEvent[] = [];
  s.flags.offerAnswered = true;
  if (!s.lucifer) return ev;
  if (accept) {
    s.flags.offerAccepted = true;
    s.possession = true;
    s.lucifer.interest += 6;
    const up = addControl(s.lucifer, 10);
    ev.push({ t: 'control', value: s.lucifer.control, unlocked: up.map((p) => p.name) });
  } else {
    s.flags.offerRefused = true;
    s.lucifer.interest += 10; // a mortal declining him is, at least, novel
    s.lucifer.willingness += 5;
  }
  return ev;
}

export { previewDamage, totalAtk };
