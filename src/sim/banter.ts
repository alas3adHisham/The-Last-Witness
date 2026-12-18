// Lucifer's spontaneous lines (content/ch2/banter.json). Pure decision rules, unit-tested without a browser.
// Each line plays at most once per save. Limits: one per round, three per encounter, one in the hub between
// camp visits. Unique callbacks beat common combat events; lines that lose are dropped, never queued (stale).
// Nothing plays during voiced scenes or danger confirmations, nor in the round of an ally's death or a
// civilian loss and the round after it.
import lines from '../content/ch2/banter.json';
import type { BanterState } from './campaign';

export const LINES: Record<string, string> = Object.fromEntries((lines as { event: string; text: string }[]).map((l) => [l.event, l.text]));

export interface EncounterCounters { count: number; lastRound: number; suppressThrough: number }
export const newEncounter = (): EncounterCounters => ({ count: 0, lastRound: -1, suppressThrough: -1 });

export const PER_ENCOUNTER = 3;
export const PER_HUB_VISIT = 1;

/** Common combat events rank below everything else (unique callbacks, weapon firsts, story beats). */
export function priority(key: string): number {
  if (key.startsWith('combat.')) return 1;
  if (key.startsWith('equip.') || key === 'weapons.thirdSwapSameTurn' || key === 'inventory.firstOverflow') return 2;
  return 3;
}

/** Fold equip cues into the starter-sword callback and record committed families. Returns the key to consider. */
export function resolveEquip(b: BanterState, key: string, item?: string): string | null {
  if (!key.startsWith('equip.')) return key;
  const fam = key.slice(6);
  const isStarter = !!item && item.startsWith('bronze_sword');
  const others = b.families.filter((f) => f !== 'sword').length;
  if (fam !== 'SecondThought' && !b.families.includes(fam)) b.families.push(fam);
  if (fam === 'sword' && isStarter && others >= 3) return 'starterSword.returnAfterThreeFamilies';
  return LINES[key] ? key : null;
}

export interface Ctx { inBattle: boolean; round: number; enc: EncounterCounters; enabled: boolean; blocked?: boolean }

/** Pick at most one line from a batch of confirmed cues, updating counters. */
export function pick(b: BanterState, cues: { key: string; item?: string }[], ctx: Ctx): string | null {
  const keys: string[] = [];
  for (const c of cues) {
    if (c.key === '_loss' || c.key === '_death') { if (ctx.inBattle) ctx.enc.suppressThrough = Math.max(ctx.enc.suppressThrough, ctx.round + 1); continue; }
    const k = resolveEquip(b, c.key, c.item);
    if (k && LINES[k] && !b.used.includes(k) && !keys.includes(k)) keys.push(k);
  }
  if (!keys.length || !ctx.enabled || ctx.blocked) return null;
  if (ctx.inBattle) {
    if (ctx.round <= ctx.enc.suppressThrough) return null;
    if (ctx.enc.count >= PER_ENCOUNTER || ctx.enc.lastRound === ctx.round) return null;
  } else if (b.sinceCamp >= PER_HUB_VISIT) return null;
  keys.sort((a, c) => priority(c) - priority(a));
  const k = keys[0];
  b.used.push(k);
  b.history.push({ key: k, text: LINES[k], at: ctx.inBattle ? 'battle' : 'hub' });
  if (b.history.length > 60) b.history.shift();
  if (ctx.inBattle) { ctx.enc.count++; ctx.enc.lastRound = ctx.round; } else b.sinceCamp++;
  return k;
}
