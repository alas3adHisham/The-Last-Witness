// The battle state machine. Pure TypeScript, fully serializable (JSON), no rendering.
// Flow per unit: beginTurn -> (move/undo)* -> act (ends the turn) -> beginTurn ...
import { ITEMS, MAX_ITEMS, SPELLS, type SpellId } from './data';
import { type RngState, int, makeRng, shuffle } from './rng';
import { type BattleMap, idx, manhattan, reach, pathTo, tilesInRange, terrainAt, unitAt, inBounds, stepCost } from './movement';
import { type Strike, type SpellHit, resolveAttack, spellArea, applySpell, xpFor, previewDamage, hurt } from './combat';
import { type Unit, type LevelUp, attackRange, canEquip, canWear, gainXp, knownSpells, autoEquip, totalAtk, weaponOf, takeItem, wears, hasTrait, xpToNext } from './units';
import { type LuciferState, requestPower, unlockedPowers, addControl } from './lucifer';
import { type Terrain, canLand } from './terrain';

export type Objective =
  | { type: 'rout' }
  | { type: 'reach'; x: number; y: number }
  | { type: 'boss'; id: string }
  /** victory decided by the battle's content hooks (isVictory) */
  | { type: 'custom' };

/**
 * A walkable interaction tile: ending a move there and choosing Stay interacts (allies only).
 * Chests are generic; every other kind is resolved by the battle's onInteract hook.
 */
export interface Site { id: string; kind: string; x: number; y: number; label: string; done?: boolean; item?: string; flag?: string; leaderOnly?: boolean }

/** How a unit takes a find: carry it, carry and equip it (sending `slot` to camp when full), or send it to camp. */
export type Pick = { mode: 'carry' } | { mode: 'equip'; slot?: number } | { mode: 'camp' };

export interface Telegraph { id: string; tiles: [number, number][]; power: number }

export interface Pending {
  id: string; fromX: number; fromY: number; moved: boolean;
  /** weapon slot and item when the activation began (restored on full undo) */
  startEquip?: number; startWeapon?: string | null;
  swaps?: number;
  crossedFord?: boolean;
  /** destinations that were undone this activation (for a banter cue) */
  undone?: string[];
}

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
  /** interaction tiles (absent in Chapter 1 saves) */
  sites?: Site[];
  /** finds and displaced gear going to the shared camp chest; committed once */
  toStorage?: string[];
}

export type BEvent =
  | { t: 'round'; round: number; order: string[] }
  | { t: 'turn'; id: string }
  | { t: 'move'; id: string; path: [number, number][] }
  | { t: 'attack'; actor: string; target: string; terrain: Terrain; strikes: Strike[]; label?: string }
  | { t: 'spell'; actor: string; spell: string; rank: 1 | 2; center: [number, number]; hits: SpellHit[]; terrain: Terrain }
  | { t: 'item'; actor: string; item: string; target: string; amount: number }
  | { t: 'give'; actor: string; item: string; target: string }
  | { t: 'xp'; id: string; amount: number; toNext?: number }
  | { t: 'levelup'; up: LevelUp }
  | { t: 'defeat'; id: string }
  | { t: 'say'; s: string; text: string }
  | { t: 'join'; id: string }
  | { t: 'leave'; id: string }
  | { t: 'spawn'; id: string }
  | { t: 'chest'; id: string; item: string; flag: string; stored: boolean; displaced?: string }
  | { t: 'telegraph'; id: string; tiles: [number, number][] }
  | { t: 'offer' }
  | { t: 'refused'; s: string; text: string }
  | { t: 'control'; value: number; unlocked: string[] }
  | { t: 'terrain'; x: number; y: number; terrain: Terrain }
  | { t: 'stay'; id: string }
  | { t: 'interact'; id: string; site: string; kind: string; text?: string }
  | { t: 'pull'; id: string; from: [number, number]; to: [number, number] }
  | { t: 'heal'; actor: string; target: string; amount: number; source: string }
  | { t: 'damage'; id: string; amount: number; hpBefore: number; hpAfter: number; source: string }
  | { t: 'saved'; id: string }
  /** a confirmed game event for the banter system (never shown by itself) */
  | { t: 'cue'; key: string; id?: string; item?: string }
  | { t: 'site'; id: string; done: boolean }
  | { t: 'outcome'; result: 'victory' | 'defeat' | 'retreat' };

export type Action =
  | { type: 'attack'; target: string }
  | { type: 'magic'; spell: SpellId; rank: 1 | 2; x: number; y: number }
  | { type: 'use'; slot: number; target: string }
  | { type: 'give'; slot: number; target: string }
  | { type: 'horn' }
  | { type: 'borrowed'; power: string; target?: string }
  | { type: 'stay'; plain?: boolean; pick?: Pick }
  // enemy-only: the extractor marks a 3x3 sigil on its turn and detonates it on its next turn
  | { type: 'sigil'; x: number; y: number }
  | { type: 'sigil-fire' };

/** Battle-specific scripting. Lives in content, keyed by defId, never serialized. */
export interface BattleHooks {
  onRoundStart?(s: BattleState, ev: BEvent[]): void;
  /** after every unit in the round has acted */
  onRoundEnd?(s: BattleState, ev: BEvent[]): void;
  /** victory test for objective type custom */
  isVictory?(s: BattleState): boolean;
  /** label for Stay on this site, or null if this unit can't use it now */
  interactLabel?(s: BattleState, u: Unit, site: Site): string | null;
  onInteract?(s: BattleState, u: Unit, site: Site, ev: BEvent[]): void;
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

/**
 * Bring a battle state written by an older build up to date (Chapter 1 mid-battle resumes): chest flags
 * become Stay sites, chest overflow moves to toStorage, the current activation gains its undo record.
 * Only absent keys are filled; nothing present is changed.
 */
export function normalizeBattle(s: BattleState): BattleState {
  if (!s.sites) {
    s.sites = [];
    for (const [k, v] of Object.entries(s.flags)) {
      if (!k.startsWith('chest:') || typeof v !== 'string') continue;
      const [x, y, item] = v.split(',');
      const flag = k.slice(6);
      s.sites.push({ id: flag, kind: 'chest', x: +x, y: +y, label: 'Open chest', item, flag });
      delete s.flags[k];
    }
  }
  if (!s.toStorage) {
    s.toStorage = [];
    for (const [k, v] of Object.entries(s.flags)) if (k.startsWith('stored:') && typeof v === 'string') { s.toStorage.push(v); delete s.flags[k]; }
  }
  if (!s.chapter) s.chapter = 1;
  if (s.pending && s.pending.startEquip === undefined) {
    const u = s.units.find((x) => x.id === s.pending!.id);
    if (u) { s.pending.startEquip = u.equipped; s.pending.startWeapon = u.equipped >= 0 ? u.items[u.equipped] : null; s.pending.swaps = 0; }
  }
  return s;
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
      if (s.round > 0) {
        // the round counts only now that everyone has acted
        const tally = (s.flags[`misses:${s.round}`] as string || '0,0').split(',').map(Number);
        if (tally[0] >= 2 && tally[0] === tally[1]) ev.push({ t: 'cue', key: 'combat.firstFullRoundOfMisses' });
        withLastStand(s, ev, () => hooks(s).onRoundEnd?.(s, ev));
        checkOutcome(s, ev);
        if (s.outcome) return ev;
      }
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
    s.pending = { id: u.id, fromX: u.x, fromY: u.y, moved: false, startEquip: u.equipped, startWeapon: u.equipped >= 0 ? u.items[u.equipped] : null, swaps: 0 };
    s.granted = null;
    u.exposed = 0; // Breaker's exposure lasts until this unit's next activation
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
  p.crossedFord = path.some(([px, py]) => terrainAt(s.map, px, py) === 'ford');
  return [{ t: 'move', id: u.id, path }];
}

/** Back: undo uncommitted movement. */
export function undoMove(s: BattleState): boolean {
  const u = current(s);
  if (!u) return false;
  const p = s.pending!;
  const swapped = p.startEquip != null && u.equipped !== p.startEquip;
  if (!p.moved && !swapped) return false;
  if (p.moved) (p.undone ||= []).push(`${u.x},${u.y}`);
  u.x = p.fromX; u.y = p.fromY;
  p.moved = false;
  // full undo also restores the weapon chosen at the start of the activation
  if (swapped && p.startEquip! < u.items.length) u.equipped = p.startEquip!;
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

export interface CommandState { enabled: boolean; reason?: string; label?: string }

// ---------------------------------------------------------------- interaction sites
export const sitesOf = (s: BattleState) => s.sites || (s.sites = []);
export const siteAt = (s: BattleState, x: number, y: number) => sitesOf(s).find((k) => k.x === x && k.y === y && !k.done);

/** The site this unit would use with Stay, and the menu label ("Open chest"). Allies only. */
export function stayTarget(s: BattleState, u: Unit): { site: Site; label: string } | null {
  if (u.side !== 'ally') return null;
  const site = siteAt(s, u.x, u.y);
  if (!site) return null;
  if (site.leaderOnly && !u.leader) return null;
  const h = hooks(s).interactLabel;
  const label = h ? h(s, u, site) : site.label;
  if (label === null || label === undefined) return site.kind === 'chest' ? { site, label: site.label } : null;
  return { site, label };
}

// ---------------------------------------------------------------- weapon effects
export interface AttackMods { atkBonus: number; ignoreDef: number; tags: string[] }

/** Conditional weapon bonuses for u striking t from u's current tile (same maths for forecast and resolution). */
export function attackMods(s: BattleState, u: Unit, t: Unit): AttackMods {
  const w = weaponOf(u);
  const m: AttackMods = { atkBonus: 0, ignoreDef: 0, tags: [] };
  if (!w?.effect) return m;
  if (w.effect === 'charge' && s.pending && s.pending.id === u.id && manhattan(s.pending.fromX, s.pending.fromY, u.x, u.y) >= 3) { m.atkBonus += 2; m.tags.push('charge'); }
  if (w.effect === 'flank' && s.units.some((o) => o !== u && o.alive && o.side === u.side && manhattan(o.x, o.y, t.x, t.y) === 1)) { m.atkBonus += 3; m.tags.push('flank'); }
  if (w.effect === 'armorbreak' && t.armored) { m.ignoreDef += 2; m.tags.push('armorbreak'); }
  return m;
}

/** Probable damage shown before attacking, including conditional effects. */
export function forecast(s: BattleState, u: Unit, t: Unit): { damage: number; tags: string[] } {
  const m = attackMods(s, u, t);
  return { damage: previewDamage(u, t, tileTerrain(s, t.x, t.y), m.atkBonus, false, m.ignoreDef), tags: m.tags };
}

/** Bell Rope: the tile a straight-line target would be pulled onto, or null. Never diagonals, bosses or objective carriers. */
export function pullDestination(s: BattleState, u: Unit, t: Unit): [number, number] | null {
  if (t.anchored || !t.alive) return null;
  const dx = t.x - u.x, dy = t.y - u.y;
  if (dx !== 0 && dy !== 0) return null;
  if (Math.abs(dx) + Math.abs(dy) !== 2) return null;
  const nx = t.x - Math.sign(dx), ny = t.y - Math.sign(dy);
  if (!inBounds(s.map, nx, ny) || unitAt(s.units, nx, ny)) return null;
  const terr = terrainAt(s.map, nx, ny);
  if (stepCost(t, terr) == null || !canLand(t.profile, terr)) return null;
  return [nx, ny];
}

/** Arm Dry Match for everyone wearing one that hasn't burned yet, run fn, then record what triggered. */
export function withLastStand(s: BattleState, ev: BEvent[], fn: () => void) {
  const armed: Unit[] = [];
  for (const u of s.units) if (u.alive && wears(u, 'dry_match') && !s.flags[`match:${u.id}:dry_match`]) { u.lastStand = true; armed.push(u); }
  try { fn(); } finally {
    for (const u of armed) {
      if (u.lastStand === false) {
        s.flags[`match:${u.id}:dry_match`] = true;
        ev.push({ t: 'saved', id: u.id });
        if (u.leader) ev.push({ t: 'cue', key: 'combat.heroSurvivesDryMatch', id: u.id });
      }
      delete u.lastStand;
    }
  }
}

/** Direct damage from the map (floods, fire): normal lethal rules, Dry Match and defeat hooks. */
export function damageUnits(s: BattleState, targets: Unit[], amount: number, source: string, ev: BEvent[]) {
  withLastStand(s, ev, () => {
    for (const t of targets) {
      if (!t.alive) continue;
      const before = t.hp;
      hurt(t, amount);
      ev.push({ t: 'damage', id: t.id, amount: before - t.hp, hpBefore: before, hpAfter: t.hp, source });
    }
  });
  defeatCheck(s, targets, ev);
}

/** Put an item in a unit's hands following the player's pick; anything that doesn't fit goes to camp. */
export function giveFind(s: BattleState, u: Unit, item: string, pick: Pick | undefined, ev: BEvent[], flag: string) {
  const store = s.toStorage || (s.toStorage = []);
  const mode = pick?.mode ?? (u.items.length < MAX_ITEMS ? 'carry' : 'camp');
  let stored = false;
  let displaced: string | undefined;
  if (mode === 'camp') { store.push(item); stored = true; }
  else {
    if (u.items.length >= MAX_ITEMS) {
      const slot = pick && pick.mode === 'equip' ? pick.slot : undefined;
      const it = slot != null ? ITEMS[u.items[slot]] : undefined;
      if (slot == null || !it || it.bound) { store.push(item); stored = true; ev.push({ t: 'cue', key: 'inventory.firstOverflow', id: u.id }); }
      else { displaced = takeItem(u, slot); store.push(displaced); ev.push({ t: 'cue', key: 'inventory.firstOverflow', id: u.id }); }
    }
    if (!stored) {
      u.items.push(item);
      const at = u.items.length - 1;
      if (mode === 'equip') { if (canEquip(u, item)) u.equipped = at; else if (canWear(u, item)) u.accessory = at; }
      autoEquip(u);
    }
  }
  ev.push({ t: 'chest', id: u.id, item, flag, stored, ...(displaced ? { displaced } : {}) } as BEvent);
}

function interact(s: BattleState, u: Unit, site: Site, a: { pick?: Pick }, ev: BEvent[]) {
  if (site.kind === 'chest') {
    site.done = true;
    s.opened.push(site.flag!);
    giveFind(s, u, site.item!, a.pick, ev, site.flag!);
    ev.push({ t: 'site', id: site.id, done: true });
    return;
  }
  ev.push({ t: 'interact', id: u.id, site: site.id, kind: site.kind });
  hooks(s).onInteract?.(s, u, site, ev);
}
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
  const st = stayTarget(s, u);
  return { attack, magic, item, stay: { enabled: true, ...(st ? { label: st.label } : {}) } };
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
  // training: each trainee earns at most the course's cap per session
  const cap = s.flags.trainCap;
  if (typeof cap === 'number') {
    const k = 'trainXp:' + u.id, got = Number(s.flags[k] || 0);
    amount = Math.min(amount, cap - got);
    if (amount <= 0) return;
    s.flags[k] = got + amount;
  }
  const e: Extract<BEvent, { t: 'xp' }> = { t: 'xp', id: u.id, amount };
  ev.push(e);
  const up = gainXp(u, amount, s.rng);
  e.toNext = xpToNext(u);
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

/**
 * Free action: switch to a carried weapon before committing (range and forecast refresh immediately).
 * Returns false if it can't be equipped. Swaps are counted for the activation.
 */
export function equip(s: BattleState, u: Unit, slot: number): boolean {
  if (!canEquip(u, u.items[slot])) return false;
  if (u.equipped === slot) return true;
  u.equipped = slot;
  if (s.pending && s.pending.id === u.id) s.pending.swaps = (s.pending.swaps || 0) + 1;
  return true;
}

/** Free action: discard an item (the UI asks for confirmation first). Bound items can't be dropped. */
export function discard(u: Unit, slot: number): boolean {
  const it = ITEMS[u.items[slot]];
  if (!it || it.bound || it.keepsake || it.unique) return false;
  takeItem(u, slot);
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
    case 'stay': {
      const st = a.plain ? null : stayTarget(s, u);
      if (st) interact(s, u, st.site, a, ev);
      else ev.push({ t: 'stay', id: u.id });
      break;
    }
    case 'attack': {
      const tgt = t!;
      const terr = tileTerrain(s, tgt.x, tgt.y);
      const mods = attackMods(s, u, tgt);
      const before = tgt.hp;
      let strikes: Strike[] = [];
      withLastStand(s, ev, () => { strikes = resolveAttack(s.rng, u, tgt, terr, mods.atkBonus, false, mods.ignoreDef); });
      ev.push({ t: 'attack', actor: u.id, target: tgt.id, terrain: terr, strikes, ...(mods.tags.length ? { label: effectLabel(mods.tags) } : {}) });
      if (u.ai === 'extractor') s.flags.extractorStruck = s.round;
      const dealt = strikes.reduce((n, k) => n + k.damage, 0);
      const hit = strikes.some((k) => k.result !== 'miss');
      const kill = tgt.hp <= 0;
      combatCues(s, u, tgt, strikes, before, mods, kill, ev);
      // on-hit weapon effects (once per action)
      const w = weaponOf(u);
      if (hit && w?.effect === 'oarheal') {
        const hurtAllies = s.units.filter((o) => o !== u && o.alive && o.side === u.side && o.hp < o.maxHp && manhattan(o.x, o.y, u.x, u.y) === 1)
          .sort((a2, b2) => a2.hp - b2.hp || s.units.indexOf(a2) - s.units.indexOf(b2));
        const h = hurtAllies[0];
        if (h) {
          const hb = h.hp; h.hp = Math.min(h.maxHp, h.hp + 2);
          ev.push({ t: 'heal', actor: u.id, target: h.id, amount: h.hp - hb, source: 'Ash Oar' });
          if (u.leader) ev.push({ t: 'cue', key: 'staff.firstHeal', id: u.id });
        }
      }
      if (hit && !kill && w?.effect === 'pull') {
        const dest = pullDestination(s, u, tgt);
        if (dest) {
          const from: [number, number] = [tgt.x, tgt.y];
          tgt.x = dest[0]; tgt.y = dest[1];
          ev.push({ t: 'pull', id: tgt.id, from, to: dest });
          if (u.leader) ev.push({ t: 'cue', key: 'whip.firstPull', id: u.id });
        }
      }
      if (w?.effect === 'exposed') u.exposed = 2;
      defeatCheck(s, [tgt], ev);
      award(s, u, xpFor(u.level, tgt.level, kill, dealt > 0), ev);
      break;
    }
    case 'magic': {
      const sp = SPELLS[a.spell];
      u.mp -= sp.cost[a.rank - 1];
      const affected = spellAffected(s, u, a.spell, a.rank, a.x, a.y);
      let hits: SpellHit[] = [];
      if (sp.kind === 'heal') hits = applySpell(a.spell, a.rank, affected);
      else withLastStand(s, ev, () => { hits = applySpell(a.spell, a.rank, affected); });
      ev.push({ t: 'spell', actor: u.id, spell: a.spell, rank: a.rank, center: [a.x, a.y], hits, terrain: tileTerrain(s, a.x, a.y) });
      if (sp.kind === 'heal') {
        const healed = hits.some((h) => h.amount > 0);
        // Edda: once per battle her first effective heal also removes poison
        if (healed && hasTrait(u, 'cleanse') && !s.flags['cleansed:' + u.id]) {
          s.flags['cleansed:' + u.id] = true;
          for (const x of affected) if (x.poison) { x.poison = false; ev.push({ t: 'say', s: '', text: `${x.name} is no longer poisoned.` }); }
        }
        if (u.side === 'ally') for (const h of hits) {
          if (h.amount === 1) ev.push({ t: 'cue', key: 'combat.healOneEffectiveHP', id: u.id });
          if (h.hpBefore === 1 && h.amount > 0) ev.push({ t: 'cue', key: 'combat.firstAllyRescueAtOneHP', id: h.target });
        }
        if (u.side === 'enemy' && affected.some((x) => x.key === 'c2_captain' || x.key === 'c2_warden') && healed) ev.push({ t: 'cue', key: 'combat.firstEnemyMedicHealsCaptain', id: u.id });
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
      takeItem(u, a.slot);
      ev.push({ t: 'item', actor: u.id, item: id, target: t!.id, amount: t!.hp - before });
      if (t!.hp - before === 1) ev.push({ t: 'cue', key: 'combat.healOneEffectiveHP', id: u.id });
      if (before === 1 && t!.hp > before) ev.push({ t: 'cue', key: 'combat.firstAllyRescueAtOneHP', id: t!.id });
      // support XP only when the item actually helped someone else
      if (t !== u) award(s, u, xpFor(u.level, u.level, false, t!.hp > before), ev);
      break;
    }
    case 'give': {
      const id = takeItem(u, a.slot);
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
      let hits: SpellHit[] = [];
      withLastStand(s, ev, () => { hits = inside.map((o) => { const before = o.hp; hurt(o, Math.max(1, Math.floor(g.power * (1 - o.res)))); return { target: o.id, amount: before - o.hp, hpBefore: before, hpAfter: o.hp, heal: false }; }); });
      ev.push({ t: 'telegraph', id: u.id, tiles: [] });
      ev.push({ t: 'spell', actor: u.id, spell: 'drain', rank: 2, center: g.tiles[4] || g.tiles[0], hits, terrain: tileTerrain(s, u.x, u.y) });
      defeatCheck(s, inside, ev);
      break;
    }
    case 'horn': {
      ev.push({ t: 'say', s: '', text: 'The retreat horn sounds. Everyone falls back to the sanctuary.' });
      ev.push({ t: 'cue', key: 'combat.firstHornRetreat', id: u.id });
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
  if (u.leader) leaderCues(s, u, ev);
  if (!s.outcome) hooks(s).onTurnEnd?.(s, u, ev);
  checkOutcome(s, ev);
  s.pending = null;
  s.granted = null;
  s.turn++;
  s.turnsTaken++;
  return ev;
}

function effectLabel(tags: string[]): string {
  const n: Record<string, string> = { charge: 'Charge +2', flank: 'Flank +3', armorbreak: 'Armor break' };
  return tags.map((t) => n[t] || t).join(' • ');
}

/** Bow kill "across the river": a water or ford tile lies between attacker and target. */
function acrossWater(s: BattleState, u: Unit, t: Unit): boolean {
  const x0 = Math.min(u.x, t.x), x1 = Math.max(u.x, t.x), y0 = Math.min(u.y, t.y), y1 = Math.max(u.y, t.y);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if ((x === u.x && y === u.y) || (x === t.x && y === t.y)) continue;
    const tt = terrainAt(s.map, x, y);
    if (tt === 'water' || tt === 'ford') return true;
  }
  return false;
}

function combatCues(s: BattleState, u: Unit, t: Unit, strikes: Strike[], before: number, mods: AttackMods, kill: boolean, ev: BEvent[]) {
  const cue = (key: string) => ev.push({ t: 'cue', key, id: u.id });
  const allMiss = strikes.every((k) => k.result === 'miss');
  // round tally for "a full round of misses"
  const rk = `misses:${s.round}`;
  const tally = (s.flags[rk] as string || '0,0').split(',').map(Number);
  tally[0]++; if (allMiss) tally[1]++;
  s.flags[rk] = tally.join(',');
  delete s.flags[`misses:${s.round - 1}`];
  if (u.leader) {
    const w = weaponOf(u);
    s.flags.heroMissStreak = allMiss ? (Number(s.flags.heroMissStreak) || 0) + 1 : 0;
    if (s.flags.heroMissStreak === 2) cue('combat.heroMissesTwiceConsecutive');
    if (strikes.some((k) => k.damage === 1)) cue('combat.heroDealsOne');
    if (kill && strikes.reduce((n, k) => n + k.damage, 0) - before >= 10) cue('combat.enemyOverkillByTen');
    if (!allMiss && mods.tags.includes('charge')) cue('lance.firstChargeHit');
    if (kill && mods.tags.includes('flank')) cue('dagger.firstFlankKill');
    if (kill && mods.tags.includes('armorbreak')) cue('hammer.firstArmoredKill');
    if (kill && w?.weapon === 'bow' && acrossWater(s, u, t)) cue('bow.killAcrossRiver');
  }
  if (t.leader) {
    s.flags.heroDodgeStreak = allMiss ? (Number(s.flags.heroDodgeStreak) || 0) + 1 : 0;
    if (s.flags.heroDodgeStreak === 2) ev.push({ t: 'cue', key: 'combat.heroDodgesTwiceConsecutive', id: t.id });
    if (allMiss && u.key === 'c2_warden') ev.push({ t: 'cue', key: '06.heroDodgesOlt', id: t.id });
  }
}

/** Confirmed end-of-activation facts about the leader (weapon chosen, standing still, undo loops, waders). */
function leaderCues(s: BattleState, u: Unit, ev: BEvent[]) {
  const p = s.pending;
  if (!p || p.id !== u.id) return;
  const cue = (key: string, item?: string) => ev.push({ t: 'cue', key, id: u.id, ...(item ? { item } : {}) });
  const now = u.equipped >= 0 ? u.items[u.equipped] : null;
  if (now && now !== p.startWeapon) {
    const it = ITEMS[now];
    cue(it.id.startsWith('second_thought') ? 'equip.SecondThought' : `equip.${it.weapon}`, now);
  }
  const unmoved = !p.moved;
  s.flags.heroStill = unmoved ? (Number(s.flags.heroStill) || 0) + 1 : 0;
  if (s.flags.heroStill === 3) cue('combat.heroEndsThirdTurnUnmoved');
  if (p.undone && p.undone.length >= 2 && p.undone.every((k) => k === `${u.x},${u.y}`)) cue('combat.heroReturnsToSameTileAfterUndoTwice');
  if (p.moved && p.crossedFord && wears(u, 'waders')) cue('combat.firstFordCrossingInWaders');
}

export function checkOutcome(s: BattleState, ev: BEvent[]) {
  if (s.outcome) return;
  const leader = s.units.find((u) => u.leader);
  // training without the leader: lost only when every trainee is down
  if (leader ? !leader.alive : living(s, 'ally').length === 0) { s.outcome = 'defeat'; ev.push({ t: 'outcome', result: 'defeat' }); return; }
  const o = s.objective;
  const foes = living(s, 'enemy');
  if (o.type === 'rout' && foes.length === 0) s.outcome = 'victory';
  if (o.type === 'reach' && ((leader && leader.x === o.x && leader.y === o.y) || foes.length === 0)) s.outcome = 'victory';
  if (o.type === 'boss') { const b = s.units.find((x) => x.id === o.id); if (b && !b.alive) s.outcome = 'victory'; }
  if (o.type === 'custom' && hooks(s).isVictory?.(s)) s.outcome = 'victory';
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
