// Bellford: the walkable market town. NPCs and triggers depend on the campaign step.
import type { Campaign } from '../sim/campaign';

export const TOWN_ROWS = [
  'TTTTTTTTTTTTTTTTTTTTTTTT',
  'T.RRRRR..HHHHHH..HHHHH.T',
  'T.RRRRR..HHHHHH..HHHHH.T',
  'T.wwDww..wwwvww..wwdww.T',
  'T.*,,,*..,,,,,,..*,,,*.T',
  'T..,,,,,,,,,,,,,,,,,,..T',
  'THHH,,,,,,,,,,,,,,,,,,,g',
  'THHH,,,,,,,FF,,,,,,,,,,g',
  'Twdw,,,S,,,FF,,,S,,,,,,T',
  'Tccc,,,,,,,,,,,,,,,HHHHT',
  'T,,,,,,,,,,,,,,,,,,HHHHT',
  'T~~.,,,,,====,,,,,,wwdwT',
  'T~~...*..====..b.x....AT',
  'T~~......====.........fT',
  'T~~f.....====....*....fT',
  'TTTTTTTTT====TTTTTTTTTTT',
];

export const TOWN_LEGEND: Record<string, { tile: string; walk: boolean; under?: string }> = {
  'T': { tile: 'tree', walk: false }, '.': { tile: 'grass', walk: true }, '*': { tile: 'flowers', walk: true },
  ',': { tile: 'cobble', walk: true }, '=': { tile: 'road', walk: true }, 'R': { tile: 'roofgrey', walk: false },
  'H': { tile: 'house', walk: false }, 'w': { tile: 'housewin', walk: false }, 'd': { tile: 'housedoor', walk: false },
  'D': { tile: 'sanctdoor', walk: false }, 'v': { tile: 'stairs', walk: true }, 'c': { tile: 'counter', walk: false },
  'S': { tile: 'stall', walk: false }, 'F': { tile: 'fountain', walk: false }, '~': { tile: 'water', walk: false },
  'b': { tile: 'barrel', walk: false }, 'x': { tile: 'crate', walk: false }, 'f': { tile: 'fence', walk: false },
  'A': { tile: 'tent', walk: false }, 'g': { tile: 'gate', walk: true },
};

export type Dir = 'up' | 'down' | 'left' | 'right';
export interface Npc { id: string; name: string; sprite: string; portrait?: string; x: number; y: number; dir: Dir; action: string; wander?: boolean }

export const stepAtLeast = (c: Campaign, s: string) => STEP_ORDER.indexOf(c.step) >= STEP_ORDER.indexOf(s);
export const STEP_ORDER = ['market', 'invasion', 'b1', 'town1', 'b2', 'night', 'town2', 'b3', 'end', 'done', 'c2', 'c2_closing', 'c2_done'];

/** NPCs present for the current step. `action` is handled by TownScene. */
export function townNpcs(c: Campaign): Npc[] {
  const s = c.step;
  const out: Npc[] = [];
  out.push({ id: 'marta', name: 'Marta', sprite: 'baker', portrait: 'baker', x: 4, y: 9, dir: 'left', action: 'baker' });
  if (s === 'market') {
    out.push({ id: 'v1', name: 'Villager', sprite: 'villager', portrait: 'villager', x: 14, y: 5, dir: 'down', action: 'v_market1', wander: true });
    out.push({ id: 'v2', name: 'Villager', sprite: 'villager2', portrait: 'villager', x: 17, y: 9, dir: 'left', action: 'v_market2', wander: true });
    out.push({ id: 'aldo', name: 'Brother Aldo', sprite: 'priest', portrait: 'priest', x: 5, y: 4, dir: 'down', action: 'aldo_early' });
    return out;
  }
  out.push({ id: 'aldo', name: 'Brother Aldo', sprite: 'priest', portrait: 'priest', x: 5, y: 4, dir: 'down', action: stepAtLeast(c, 'town1') ? 'sanctuary' : 'sanctuary' });
  if (stepAtLeast(c, 'town1')) {
    out.push({ id: 'fenn', name: 'Fenn', sprite: 'merchant', portrait: 'merchant', x: 18, y: 4, dir: 'down', action: 'shop' });
    out.push({ id: 'camp', name: 'Reserve Camp', sprite: 'guard', portrait: 'villager', x: 21, y: 12, dir: 'left', action: 'camp' });
    out.push({ id: 'nera', name: 'Nera', sprite: 'nera', portrait: 'nera', x: 9, y: 6, dir: 'right', action: 'party_nera' });
    out.push({ id: 'orren', name: 'Orren', sprite: 'orren', portrait: 'orren', x: 14, y: 9, dir: 'left', action: 'party_orren' });
    out.push({ id: 'sela', name: 'Sela', sprite: 'sela', portrait: 'sela', x: 6, y: 5, dir: 'down', action: 'party_sela' });
  }
  if (s === 'town1') {
    out.push({ id: 'hguard', name: 'Town Guard', sprite: 'guard', portrait: 'villager', x: 12, y: 4, dir: 'down', action: 'hall_closed' });
    if (!c.flags.found_ferryman) out.push({ id: 'ivo', name: 'Ivo', sprite: 'ivo', portrait: 'ivo', x: 3, y: 12, dir: 'left', action: 'ivo' });
    out.push({ id: 'v1', name: 'Villager', sprite: 'villager', portrait: 'villager', x: 14, y: 12, dir: 'down', action: 'v_after1', wander: true });
  }
  if (s === 'town2') {
    if (c.flags.rescued_pell) out.push({ id: 'pell', name: 'Pell', sprite: 'pell', portrait: 'pell', x: 13, y: 4, dir: 'down', action: 'pell' });
    if (c.roster.some((u) => u.key === 'brann')) out.push({ id: 'brann', name: 'Brann', sprite: 'brann', portrait: 'brann', x: 20, y: 6, dir: 'left', action: 'party_brann' });
    if (c.roster.some((u) => u.key === 'ivo')) out.push({ id: 'ivo', name: 'Ivo', sprite: 'ivo', portrait: 'ivo', x: 3, y: 12, dir: 'left', action: 'party_ivo' });
    else out.push({ id: 'ivo', name: 'Ivo', sprite: 'ivo', portrait: 'ivo', x: 3, y: 12, dir: 'left', action: 'ivo_sad' });
    if (!c.flags.kid_done) out.push({ id: 'kid', name: 'Boy', sprite: 'kid', portrait: 'villager', x: 8, y: 12, dir: 'right', action: 'kid' });
  }
  if (s === 'b1') {
    // defeated in battle 1: the square is still occupied
    out.push({ id: 'nera', name: 'Nera', sprite: 'nera', portrait: 'nera', x: 9, y: 6, dir: 'right', action: 'b1_retry' });
  }
  return out;
}

export const NPC_LINES: Record<string, { s: string; p?: string; t: string }[]> = {
  aldo_early: [{ s: 'Brother Aldo', p: 'priest', t: "Morning! The bakery's open, if you can get past the queue. Marta saves the burnt ones for me." }],
  v_market1: [{ s: 'Villager', p: 'villager', t: 'Fresh bread, a sunny morning, nothing ever happens in Bellford. I love it here.' }],
  v_market2: [{ s: 'Villager', p: 'villager', t: 'Have you seen a hen called Biscuit? My son is chasing her again.' }],
  v_after1: [{ s: 'Villager', p: 'villager', t: 'They had orders, they said. Months old. Imagine planning to invade somewhere before you know if it rains.' }],
  hall_closed: [{ s: 'Town Guard', p: 'villager', t: 'Town hall is closed. The pilgrims paid for the whole week. Something about the old cellar.' }],
  party_nera: [{ s: 'Nera', p: 'nera', t: "The ford's slow, the bridge is guarded. I can move through woods faster than any of you, so use me there." }],
  party_orren: [{ s: 'Orren', p: 'orren', t: 'Ember costs two MP for one target, five for a cross. I have ten MP. I have done the maths several times, nervously.' }],
  party_sela: [{ s: 'Sela', p: 'sela', t: 'Mend reaches two tiles. Keep the wounded close and I will keep them standing.' }],
  party_brann: [{ s: 'Brann', p: 'brann', t: "On a road I'm the fastest thing you own. In woods I'm a very expensive tree. Plan accordingly." }],
  party_ivo: [{ s: 'Ivo', p: 'ivo', t: 'Fords are easy if you have no dignity. I wade through them like they owe me money.' }],
  ivo_sad: [{ s: 'Ivo', p: 'ivo', t: "I'll find him myself. He can't have gone far, he's got a bad knee and no sense of direction." }],
  pell: [{ s: 'Pell', p: 'pell', t: "I'm not going back to the column. The cellar's under the town hall. There's a grate in the south channel; I'll open it for you." }],
  b1_retry: [{ s: 'Nera', p: 'nera', t: "They're still in the square. Ready when you are. Walk into the square to fight again." }],
};

export const TOWN_START = { x: 12, y: 14, dir: 'up' as Dir };
export const SANCTUARY_SPOT = { x: 4, y: 5, dir: 'down' as Dir };
