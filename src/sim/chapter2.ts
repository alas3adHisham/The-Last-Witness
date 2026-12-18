// Chapter 2 campaign rules: progression, contracts, permanent results committed once at victory,
// the salvage stall, the forge temper and the purse. Pure and serializable (tested without a browser).
import { ITEMS, MAX_ITEMS, TEMPER } from './data';
import { type Campaign, addRecruit, hasRecruit, leader } from './campaign';
import type { BattleState } from './battle';
import { autoEquip, canEquip } from './units';
import { C2_ALL, C2_ORDER, C2_BATTLES, c2id, storesSaved, districtsSaved } from '../content/ch2';

export const SALVAGE_PRICE = 40;
export const PURSE = 90;

export const won = (c: Campaign, m: string) => c.battlesWon.includes(c2id(m));

/** The next mandatory encounter (01..06), or null when the chapter's battles are done. */
export function nextMandatory(c: Campaign): string | null {
  return C2_ORDER.find((m) => !won(c, m)) || null;
}

/** Optional contracts: A after 02, B after 04; both stay open until the party enters 06. */
export function contractOpen(c: Campaign, m: 'A' | 'B'): boolean {
  if (c.flags.c2_entered06 || won(c, m)) return false;
  return m === 'A' ? won(c, '02') : won(c, '04');
}
export const openContracts = (c: Campaign) => (['A', 'B'] as const).filter((m) => contractOpen(c, m));

/** First-win gold: 25 per encounter, 50 for The Cost of Water. Replays and retries pay nothing. */
export function c2Reward(c: Campaign, defId: string): number {
  if (c.battlesWon.includes(defId)) return 0;
  return defId === 'c2_06' ? 50 : 25;
}

/** Items that go to the shared camp chest. */
function stash(c: Campaign, item: string, n = 1) { for (let i = 0; i < n; i++) c.storage.push(item); }

/**
 * Commit an encounter's permanent results exactly once (call on victory, before battlesWon is updated or
 * after; it is guarded by its own flag). Retries and reloads can never repeat these.
 */
export function commitCh2Victory(c: Campaign, st: BattleState): string[] {
  const m = st.defId.slice(3);
  const key = `c2_commit:${m}`;
  if (c.flags[key]) return [];
  c.flags[key] = true;
  const notes: string[] = [];
  switch (m) {
    case '01': c.flags.c2_highwater = true; notes.push('Highwater is open.'); break;
    case '02': notes.push('Contract A is posted on the board.'); break;
    case 'A':
      c.flags.c2_pip = true;
      if (addRecruit(c, 'mara')) notes.push('Mara joins.');
      notes.push('Pip becomes the camp boatwright.');
      break;
    case '03': c.flags.c2_signal = true; break;
    case '04': {
      const n = storesSaved(st);
      c.flags.c2_stores = n;
      stash(c, 'herb', n === 2 ? 4 : n === 1 ? 2 : 0);
      if (n === 2) c.flags.c2_bakery = true; else if (n === 1) c.flags.c2_rations = true; else c.flags.c2_kitchen = true;
      notes.push(n === 2 ? 'Both stores saved: 4 herbs to the camp chest.' : n === 1 ? 'One store saved: 2 herbs to the camp chest.' : 'The grain is lost.');
      notes.push('Contract B is posted on the board.');
      break;
    }
    case 'B':
      if (st.flags.register) { c.flags.c2_register = true; if (addRecruit(c, 'edda')) notes.push('Edda joins.'); }
      else { c.flags.c2_edda_town = true; notes.push('Edda stays in Highwater to identify survivors.'); }
      break;
    case '05': {
      const d = districtsSaved(st);
      c.flags.c2_north = d.north; c.flags.c2_south = d.south;
      if (d.north) { stash(c, 'field_tonic', 2); notes.push('North infirmary saved: 2 field tonics to the camp chest.'); }
      if (d.south) { if (!c.flags.c2_temper) c.flags.c2_temper = 'ready'; notes.push('South machine shop saved: the forge offers one free +1 ATK temper.'); }
      if (d.north && d.south) { c.flags.c2_footbridge = true; notes.push('A new footbridge links the market.'); }
      break;
    }
    case '06': c.flags.c2_olt = true; break;
  }
  return notes;
}

// ---------------------------------------------------------------- salvage stall
export interface Salvage { flag: string; item: string; map: string }

/** Unique items missed in finished encounters (and in contracts closed by entering 06). */
export function salvageList(c: Campaign): Salvage[] {
  const out: Salvage[] = [];
  for (const m of C2_ALL) {
    const over = won(c, m) || ((m === 'A' || m === 'B') && !!c.flags.c2_entered06);
    if (!over) continue;
    for (const ch of C2_BATTLES[c2id(m)].chests || []) if (!c.flags[ch.flag]) out.push({ flag: ch.flag, item: ch.item, map: m });
  }
  return out;
}

export function salvagePrice(c: Campaign, s: Salvage): number {
  return !c.flags.c2_voucher && ITEMS[s.item].kind === 'weapon' && salvageList(c).find((x) => ITEMS[x.item].kind === 'weapon')?.flag === s.flag ? 0 : SALVAGE_PRICE;
}

/** Buy a missed item: it goes to the given unit (if there's room) or the camp chest. Never twice. */
export function buySalvage(c: Campaign, flag: string, unitId?: string): string | null {
  const s = salvageList(c).find((x) => x.flag === flag);
  if (!s) return 'That is no longer for sale.';
  const price = salvagePrice(c, s);
  if (c.gold < price) return 'Not enough gold.';
  c.gold -= price;
  if (price === 0) c.flags.c2_voucher = true;
  c.flags[flag] = true;
  const u = unitId ? c.roster.find((x) => x.id === unitId) : undefined;
  if (u && u.items.length < MAX_ITEMS) { u.items.push(s.item); autoEquip(u); } else c.storage.push(s.item);
  return null;
}

// ---------------------------------------------------------------- forge temper (south district saved)
/** One free +1 ATK temper on one weapon; the tempered id ("reedbow+1") is what the save keeps. */
export function temperWeapon(c: Campaign, where: { unitId: string; slot: number } | { storage: number }): string | null {
  if (c.flags.c2_temper !== 'ready') return 'The forge has no free temper to give.';
  const get = (): string | undefined => ('storage' in where ? c.storage[where.storage] : c.roster.find((u) => u.id === where.unitId)?.items[where.slot]);
  const id = get();
  const it = id ? ITEMS[id] : undefined;
  if (!it || it.kind !== 'weapon' || it.enemyOnly || it.temperOf || id!.endsWith(TEMPER)) return 'Only an untempered weapon can be tempered.';
  const nid = id + TEMPER;
  if ('storage' in where) c.storage[where.storage] = nid;
  else c.roster.find((u) => u.id === where.unitId)!.items[where.slot] = nid;
  c.flags.c2_temper = nid;
  return null;
}

// ---------------------------------------------------------------- purse and ledger
export function owesPurse(c: Campaign) { return !!c.flags.purseKept && !c.flags.purseRepaid; }
export function repayPurse(c: Campaign): string | null {
  if (!owesPurse(c)) return 'Nothing is owed.';
  if (c.gold < PURSE) return `You need ${PURSE} gold.`;
  c.gold -= PURSE;
  c.flags.purseRepaid = true;
  return null;
}

// ---------------------------------------------------------------- the starter sword stays recoverable
export function ownsStarterSword(c: Campaign) {
  return c.storage.some((i) => i.startsWith('bronze_sword')) || c.roster.some((u) => u.items.some((i) => i.startsWith('bronze_sword')));
}
export function recoverStarterSword(c: Campaign): boolean {
  if (ownsStarterSword(c)) return false;
  c.storage.push('bronze_sword');
  return true;
}

/** Move an item from a unit to the camp chest (bound items stay). */
export function toCamp(c: Campaign, unitId: string, slot: number): string | null {
  const u = c.roster.find((x) => x.id === unitId);
  const it = u ? ITEMS[u.items[slot]] : undefined;
  if (!u || !it) return 'Nothing there.';
  if (it.bound) return 'That stays with its owner.';
  const id = u.items.splice(slot, 1)[0];
  if (u.equipped === slot) u.equipped = -1; else if (u.equipped > slot) u.equipped--;
  if (u.accessory != null) { if (u.accessory === slot) u.accessory = -1; else if (u.accessory > slot) u.accessory--; }
  autoEquip(u);
  c.storage.push(id);
  return null;
}

/** Take an item from the camp chest; equip it straight away when asked and possible. */
export function fromCamp(c: Campaign, index: number, unitId: string, equipIt = false): string | null {
  const u = c.roster.find((x) => x.id === unitId);
  const id = c.storage[index];
  if (!u || !id) return 'Nothing there.';
  if (u.items.length >= MAX_ITEMS) return `${u.name} can carry only ${MAX_ITEMS} things.`;
  c.storage.splice(index, 1);
  u.items.push(id);
  const at = u.items.length - 1;
  if (equipIt) { if (canEquip(u, id)) u.equipped = at; else if (ITEMS[id].kind === 'accessory') u.accessory = at; }
  autoEquip(u);
  return null;
}

export const ivoPresent = (c: Campaign) => hasRecruit(c, 'ivo');
export { leader };
