// Combat maths. Every roll is made here, once, into an event record; animation only replays it.
import { COVER, type Terrain } from './terrain';
import { SPELLS, type SpellId } from './data';
import { type RngState, chance, int } from './rng';
import { type Unit, totalAtk, defOf, wears } from './units';

export const DODGE = 0.05;
export const CRIT = 0.06;
export const SECOND = 0.05;

export function coverFor(defender: Unit, t: Terrain): number {
  return defender.profile === 'flight' ? 0 : COVER[t];
}

/** Probable ordinary damage shown to the player (no dodge/crit/variance revealed). */
export function previewDamage(att: Unit, def: Unit, t: Terrain, atkBonus = 0, ignoreCover = false, ignoreDef = 0): number {
  const cover = ignoreCover ? 0 : coverFor(def, t);
  return Math.max(1, Math.floor((totalAtk(att) + atkBonus - Math.max(0, defOf(def) - ignoreDef)) * (1 - cover)));
}

export interface Strike {
  attacker: string;
  target: string;
  result: 'hit' | 'miss' | 'crit';
  damage: number;
  hpBefore: number;
  hpAfter: number;
  second: boolean;
  /** Dry Match: the blow would have been lethal; the target clung on at 1 HP */
  saved?: boolean;
}

/** Apply damage respecting a pending last stand (Dry Match). Returns true if the last stand triggered. */
export function hurt(u: Unit, dmg: number): boolean {
  if (u.lastStand && dmg >= u.hp && u.hp > 0) { u.hp = 1; u.lastStand = false; return true; }
  u.hp = Math.max(0, u.hp - dmg);
  return false;
}

function oneStrike(r: RngState, att: Unit, def: Unit, t: Terrain, second: boolean, atkBonus: number, ignoreCover: boolean, ignoreDef: number): Strike {
  const hpBefore = def.hp;
  if (chance(r, DODGE)) return { attacker: att.id, target: def.id, result: 'miss', damage: 0, hpBefore, hpAfter: hpBefore, second };
  const cover = ignoreCover ? 0 : coverFor(def, t);
  let dmg = Math.max(1, Math.floor((totalAtk(att) + atkBonus - Math.max(0, defOf(def) - ignoreDef) + int(r, -1, 1)) * (1 - cover)));
  const crit = chance(r, CRIT);
  if (crit) dmg = Math.floor(dmg * 1.5);
  const saved = hurt(def, dmg);
  return { attacker: att.id, target: def.id, result: crit ? 'crit' : 'hit', damage: dmg, hpBefore, hpAfter: def.hp, second, ...(saved ? { saved } : {}) };
}

/** One attack sequence: a strike and a 5% chance of a second strike if the target survives. No retaliation. */
export function resolveAttack(r: RngState, att: Unit, def: Unit, t: Terrain, atkBonus = 0, ignoreCover = false, ignoreDef = 0): Strike[] {
  const out = [oneStrike(r, att, def, t, false, atkBonus, ignoreCover, ignoreDef)];
  if (def.hp > 0 && chance(r, SECOND)) out.push(oneStrike(r, att, def, t, true, atkBonus, ignoreCover, ignoreDef));
  return out;
}

export interface SpellHit { target: string; amount: number; hpBefore: number; hpAfter: number; heal: boolean; saved?: boolean }

export function spellAmount(id: SpellId, rank: 1 | 2, target: Unit): number {
  const s = SPELLS[id];
  const base = s.power[rank - 1];
  if (s.kind === 'heal') return base;
  const dmg = Math.max(1, Math.floor(base * (1 - target.res)));
  // Brass Locket: damaging spell hits are reduced by 2, minimum 1
  return wears(target, 'brass_locket') ? Math.max(1, dmg - 2) : dmg;
}

/** Area of a spell: rank I = centre only, rank II = centre + cardinal neighbours. */
export function spellArea(x: number, y: number, rank: 1 | 2): [number, number][] {
  return rank === 1 ? [[x, y]] : [[x, y], [x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y]];
}

export function applySpell(id: SpellId, rank: 1 | 2, targets: Unit[]): SpellHit[] {
  const heal = SPELLS[id].kind === 'heal';
  return targets.map((t) => {
    const hpBefore = t.hp;
    const amt = spellAmount(id, rank, t);
    let saved = false;
    if (heal) t.hp = Math.min(t.maxHp, t.hp + amt); else saved = hurt(t, amt);
    return { target: t.id, amount: Math.abs(t.hp - hpBefore), hpBefore, hpAfter: t.hp, heal, ...(saved ? { saved } : {}) };
  });
}

/**
 * XP for one effective action: 10, +20 for a kill, ±3 per level of difference, clamped 1..49.
 * Heals use the caster's own level (difference 0). Ineffective actions (all misses, healing a full-HP ally) give 0.
 */
export function xpFor(actorLevel: number, targetLevel: number, kill: boolean, effective: boolean): number {
  if (!effective) return 0;
  const raw = 10 + (kill ? 20 : 0) + 3 * (targetLevel - actorLevel);
  return Math.max(1, Math.min(49, raw));
}
