// Unit records, derived stats, levelling and promotion. Pure and serializable.
import { CLASSES, ITEMS, PROMOTED_GROWTH, PROMOTION_MAX_LEVEL, PROMOTION_MIN_LEVEL, type SpellId, type StatKey, type UnitTemplate, MAX_ITEMS } from './data';
import type { MoveProfile } from './terrain';
import { type RngState, next } from './rng';

export type Side = 'ally' | 'enemy' | 'neutral';
export type AiType = 'guard' | 'ambush' | 'hunter' | 'archer' | 'medic' | 'aggressive' | 'extractor' | 'still';

export interface Unit {
  id: string;
  key: string;
  name: string;
  side: Side;
  cls: string;
  profile: MoveProfile;
  level: number;
  /** Total levels gained before promotion (kept for display). */
  pastLevels: number;
  promoted: boolean;
  xp: number;
  hp: number; maxHp: number;
  mp: number; maxMp: number;
  /** Base attack WITHOUT weapon. */
  atk: number;
  def: number;
  agi: number;
  mov: number;
  res: number;
  x: number; y: number;
  items: string[];
  /** index into items of the equipped weapon, -1 for none */
  equipped: number;
  alive: boolean;
  leader?: boolean;
  ai?: AiType;
  /** guard has been provoked */
  alert?: boolean;
  sprite: string;
  portrait?: string;
  /** Round after which a newly joined unit may act. */
  joinRound?: number;
  /** campaign: fell in battle and must be revived */
  fallen?: boolean;
}

export function unitFromTemplate(t: UnitTemplate, id: string, side: Side, level = 1, extra: Partial<Unit> = {}): Unit {
  const w = ITEMS[t.weapon];
  const items = [t.weapon, ...(t.items || [])].slice(0, MAX_ITEMS);
  const u: Unit = {
    id, key: t.key, name: t.name, side, cls: t.cls, profile: t.profile,
    level: 1, pastLevels: 0, promoted: false, xp: 0,
    hp: t.HP, maxHp: t.HP, mp: t.MP, maxMp: t.MP,
    atk: t.ATK - (w.atk || 0), def: t.DEF, agi: t.AGI, mov: t.MOV, res: t.res || 0,
    x: 0, y: 0, items, equipped: 0, alive: true, sprite: t.sprite, portrait: t.portrait,
    ...extra,
  };
  // Enemies above level 1 get fixed average growth (no rolls) so maps stay deterministic.
  for (let l = 1; l < level; l++) applyGrowth(u, null);
  u.level = level;
  u.hp = u.maxHp; u.mp = u.maxMp;
  return u;
}

export function weaponOf(u: Unit) { return u.equipped >= 0 ? ITEMS[u.items[u.equipped]] : undefined; }
export function totalAtk(u: Unit): number { return u.atk + (weaponOf(u)?.atk || 0); }
export function attackRange(u: Unit): [number, number] {
  const w = weaponOf(u);
  return w ? [w.rangeMin ?? 1, w.rangeMax ?? 1] : [1, 1];
}
export function canEquip(u: Unit, itemId: string): boolean {
  const it = ITEMS[itemId];
  if (!it || it.kind !== 'weapon' || !it.weapon) return false;
  if (it.advanced && !u.promoted) return false;
  return CLASSES[u.cls]?.weapons.includes(it.weapon) ?? false;
}
export function className(u: Unit): string { const c = CLASSES[u.cls]; return u.promoted ? c.promotedName : c.name; }

/** Spells known: highest learned rank per spell. Promotion keeps every spell already learned. */
export function knownSpells(u: Unit): { id: SpellId; rank: 1 | 2 }[] {
  const c = CLASSES[u.cls];
  const out = new Map<SpellId, 1 | 2>();
  for (const s of c.spells || []) {
    const learned = u.promoted || u.level >= s.level;
    if (learned && (out.get(s.id) || 0) < s.rank) out.set(s.id, s.rank);
  }
  return [...out].map(([id, rank]) => ({ id, rank }));
}

const STATS: StatKey[] = ['maxHp', 'maxMp', 'atk', 'def', 'agi'];

/** Apply one level of growth. With rng=null the fractional part is rounded (deterministic). Returns the gains. */
export function applyGrowth(u: Unit, rng: RngState | null): Record<StatKey, number> {
  const c = CLASSES[u.cls];
  const mult = u.promoted ? PROMOTED_GROWTH : 1;
  const gains = {} as Record<StatKey, number>;
  for (const k of STATS) {
    const rate = c.growth[k] * mult;
    const base = Math.floor(rate);
    const frac = rate - base;
    const g = base + (rng ? (next(rng) < frac ? 1 : 0) : (frac >= 0.5 ? 1 : 0));
    gains[k] = g;
    u[k] += g;
  }
  u.hp = Math.min(u.maxHp, u.hp + gains.maxHp);
  u.mp = Math.min(u.maxMp, u.mp + gains.maxMp);
  return gains;
}

export interface LevelUp { unitId: string; level: number; gains: Record<StatKey, number>; learned: string[] }

/** Add XP; level up at 100 (possibly more than once is impossible since XP per action <= 49). */
export function gainXp(u: Unit, amount: number, rng: RngState): LevelUp | null {
  u.xp += amount;
  if (u.xp < 100) return null;
  u.xp -= 100;
  const before = knownSpells(u).map((s) => `${s.id}${s.rank}`);
  u.level++;
  const gains = applyGrowth(u, rng);
  const learned = knownSpells(u).filter((s) => !before.includes(`${s.id}${s.rank}`)).map((s) => `${s.id === 'ember' ? 'Ember' : 'Mend'} ${s.rank === 1 ? 'I' : 'II'}`);
  return { unitId: u.id, level: u.level, gains, learned };
}

export function canPromote(u: Unit): boolean { return !u.promoted && u.level >= PROMOTION_MIN_LEVEL && u.side === 'ally'; }

/**
 * Promote: class level restarts at 1 with stronger growth and advanced equipment.
 * Benefit for waiting: every level past 10 at promotion adds +1 max HP and, every second level, +1 ATK/DEF.
 */
export function promote(u: Unit): { hp: number; atk: number; def: number; mov: number } {
  if (!canPromote(u)) throw new Error('cannot promote');
  const extra = Math.min(u.level, PROMOTION_MAX_LEVEL) - PROMOTION_MIN_LEVEL;
  const bonus = { hp: 2 + extra, atk: 1 + Math.floor(extra / 2), def: 1 + Math.floor(extra / 2), mov: CLASSES[u.cls].movBonusPromoted || 0 };
  u.pastLevels += u.level;
  u.level = 1;
  u.xp = 0;
  u.promoted = true;
  u.maxHp += bonus.hp; u.hp = u.maxHp;
  u.atk += bonus.atk; u.def += bonus.def; u.mov += bonus.mov;
  u.mp = u.maxMp;
  return bonus;
}

/** Equip the first weapon the unit can use (used when the equipped weapon is handed away). */
export function autoEquip(u: Unit) {
  if (u.equipped >= 0 && canEquip(u, u.items[u.equipped])) return;
  u.equipped = u.items.findIndex((i) => canEquip(u, i));
}
