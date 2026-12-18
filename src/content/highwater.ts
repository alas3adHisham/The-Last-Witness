// Highwater: the Chapter 2 hub. A raised market of planks over drowned rooftops. After the chapter's last
// battle the waterline falls and the same town becomes walkable mud, roofs and front doors.
import type { Campaign } from '../sim/campaign';
import type { Npc, Dir } from './town';
import { hasRecruit } from '../sim/campaign';
import { won, nextMandatory } from '../sim/chapter2';

export const HW_ROWS = [
  '~~~~~~~~~~~~~~~~~~~~~~~~',
  '~rr~~~~~~KK~~~~uuuu~~Q|Q',
  '~rr~~~~~~KK~~~~uMuu~~Q|Q',
  '~~~~~~~~~OP~~~~uuhu~~Q|Q',
  '~~PPPPPPPPPPPPPPPPPPPPQQ',
  '~~P~~~~~~~P~~~LN~~~~~P~~',
  '~~P~rr~~~~P~~~PP~~~~~P~~',
  '~~P~rr~~~~PPPPPPPPPPPP~~',
  '~~PPPPPPPPP~~~~~~~~~~P~~',
  '~~PPPPPPPPP~~rr~~rr~~P~~',
  '~~~~~~SG~~P~~rr~~rr~~P~~',
  '~FJJJJJJJJPbbbbbbbbbbP~~',
  '~~JJJJJJJJ~~~~~~~~~~~~~~',
  '~~~CX~~~~~~~~~~~~~~~~~~~',
  '~rr~~~~rr~~~~~~~~~~rr~~~',
  '~rr~~~~rr~~~~~~~~~~rr~~~',
];

export interface HubLegend { tile: string; walk: boolean; under?: string }
export const HW_LEGEND: Record<string, HubLegend> = {
  '~': { tile: 'water', walk: false }, 'P': { tile: 'planks', walk: true }, 'J': { tile: 'planks', walk: true },
  'r': { tile: 'roofwet', walk: false, under: 'water' }, 'u': { tile: 'roofwalk', walk: true }, 'h': { tile: 'ladder', walk: true },
  'K': { tile: 'steeple', walk: false, under: 'water' }, 'O': { tile: 'boat', walk: false, under: 'water' },
  'L': { tile: 'bell', walk: false, under: 'planks' }, 'N': { tile: 'board', walk: false, under: 'planks' },
  'C': { tile: 'chalk', walk: false, under: 'planks' }, 'X': { tile: 'chest', walk: false, under: 'planks' },
  'Q': { tile: 'platform', walk: true }, '|': { tile: 'rails', walk: true },
  'F': { tile: 'ferry', walk: false, under: 'water' }, 'M': { tile: 'forge', walk: false, under: 'roofwalk' },
  'S': { tile: 'stall2', walk: false, under: 'planks' }, 'G': { tile: 'board', walk: false, under: 'planks' },
  // footbridge: open water until both banks were saved in Which Bank?
  'b': { tile: 'water', walk: false }, 'B': { tile: 'bridge', walk: true, under: 'water' },
  // low-water variants
  'm': { tile: 'mud', walk: true }, 'd': { tile: 'housedoor', walk: false, under: 'mud' }, 'x': { tile: 'rubble', walk: false, under: 'mud' },
};

/** Rows for the current state of the town (footbridge; fallen waterline after the last battle). */
export function hubRows(c: Campaign, low: boolean): string[] {
  const rows = HW_ROWS.map((r) => (c.flags.c2_footbridge ? r.replace(/b/g, 'B') : r));
  if (!low) return rows;
  // the water drops: roofs become walkable, front doors appear under them, open water is mud.
  // The two districts from Which Bank? stand where they were saved and are rubble where they were lost.
  const g = rows.map((r) => [...r]);
  const lost = (x: number, y: number) => {
    const d = Object.entries(DISTRICTS).find(([, [dx, dy]]) => x >= dx && x <= dx + 1 && y >= dy && y <= dy + 1);
    return d ? !c.flags[d[0] === 'north' ? 'c2_north' : 'c2_south'] : false;
  };
  for (let y = 0; y < g.length; y++) for (let x = 0; x < g[y].length; x++) {
    if (g[y][x] !== 'r') continue;
    if (lost(x, y)) { g[y][x] = 'x'; continue; }
    g[y][x] = 'u';
    if (y + 1 < g.length && g[y + 1][x] !== 'r') g[y + 1][x] = 'd';
  }
  return g.map((r) => r.join('').replace(/[~b]/g, 'm'));
}

/** Top-left of the roof blocks that are the north infirmary and the south machine shop. */
export const DISTRICTS: Record<'north' | 'south', [number, number]> = { north: [1, 1], south: [13, 9] };


export const HW_ARRIVE = { x: 3, y: 11, dir: 'right' as Dir };
export const HW_SANCTUARY = { x: 10, y: 3, dir: 'left' as Dir };
export const HW_LOW_START = { x: 3, y: 11, dir: 'right' as Dir };
export const HW_EXIT = { x: 21, y: 4, dir: 'left' as Dir };

/** NPCs present in Highwater for the current progress. Actions are handled by the hub logic. */
export function hubNpcs(c: Campaign, low: boolean): Npc[] {
  const out: Npc[] = [];
  out.push({ id: 'ferryman', name: 'Ferryman', sprite: 'ferryman', portrait: 'ferryman', x: 2, y: 12, dir: 'right', action: 'hw_ferryman' });
  out.push({ id: 'smith', name: 'Roof Smith', sprite: 'smith', portrait: 'smith', x: 18, y: 2, dir: 'left', action: 'hw_smith' });
  out.push({ id: 'salvager', name: 'Salvager', sprite: 'merchant', portrait: 'merchant', x: 6, y: 9, dir: 'down', action: 'hw_salvage' });
  out.push({ id: 'bellkeeper', name: 'Bellkeeper', sprite: 'bellkeeper', portrait: 'bellkeeper', x: 15, y: 6, dir: 'up', action: 'hw_bellkeeper' });
  if (c.flags.c2_bakery) out.push({ id: 'hwbaker', name: 'Baker', sprite: 'hwbaker', portrait: 'hwbaker', x: 3, y: 8, dir: 'down', action: 'hw_bakery' });
  else if (c.flags.c2_rations) out.push({ id: 'queue', name: 'Ration queue', sprite: 'villager2', portrait: 'villager', x: 3, y: 8, dir: 'down', action: 'hw_rations' });
  else if (c.flags.c2_kitchen) out.push({ id: 'kitchen', name: 'Sela', sprite: 'sela', portrait: 'sela', x: 3, y: 8, dir: 'down', action: 'hw_kitchen' });
  if (c.flags.c2_bakery && !c.flags.c2_marta_done && !low) out.push({ id: 'marta', name: 'Marta', sprite: 'baker', portrait: 'baker', x: 4, y: 8, dir: 'down', action: 'hw_marta' });
  if (c.flags.c2_pip) out.push({ id: 'pip', name: 'Pip', sprite: 'pip', portrait: 'pip', x: 6, y: 12, dir: 'up', action: 'hw_pip' });
  if (hasRecruit(c, 'mara')) out.push({ id: 'mara', name: 'Mara', sprite: 'mara', portrait: 'mara', x: 7, y: 12, dir: 'up', action: 'hw_mara' });
  if (c.flags.c2_edda_town) out.push({ id: 'edda', name: 'Edda', sprite: 'edda', portrait: 'edda', x: 9, y: 8, dir: 'left', action: 'hw_edda' });
  else if (hasRecruit(c, 'edda')) out.push({ id: 'edda', name: 'Edda', sprite: 'edda', portrait: 'edda', x: 9, y: 8, dir: 'left', action: 'hw_edda_party' });
  if (won(c, '03')) out.push({ id: 'child', name: 'Child', sprite: 'kid', portrait: 'child', x: 12, y: 7, dir: 'down', action: 'hw_child', wander: false });
  out.push({ id: 'nera', name: 'Nera', sprite: 'nera', portrait: 'nera', x: 5, y: 4, dir: 'down', action: 'party_nera_hw' });
  if (low) {
    out.push({ id: 'girl', name: 'Girl', sprite: 'kid', portrait: 'child', x: 12, y: 13, dir: 'down', action: 'hw_girl' });
  }
  return out;
}

export const HUB_LINES: Record<string, { s: string; p?: string; t: string }[]> = {
  party_nera_hw: [{ s: 'Nera', p: 'nera', t: 'Every one of those roofs had a family under it last week. Let us be quick and not careless.' }],
  hw_child: [{ s: 'Child', p: 'child', t: "The all-clear means go home. Except now it doesn't. The board says what they really mean." }],
  hw_rations: [{ s: 'Refugee', p: 'villager', t: 'One loaf a family, every second day. It is more than yesterday.' }],
  hw_kitchen: [{ s: 'Sela', p: 'sela', t: 'One pot, everyone eats. Bring bowls. The sanctuary boat stays open for anyone hurt.' }],
  hw_mara: [{ s: 'Mara', p: 'mara', t: 'Shallow water is just a road that has opinions. I listen to it.' }],
  hw_edda: [{ s: 'Edda', p: 'edda', t: "I'm matching faces to names on the jetty. Someone has to remember who they really are." }],
  hw_edda_party: [{ s: 'Edda', p: 'edda', t: "I'll keep you all standing. Don't make me regret the resignation." }],
  hw_girl: [{ s: 'Girl', p: 'child', t: "That's my house. The blue door. And that's where the baker was. You can walk there now!" }],
};

/** One-line objective for the hub HUD. */
export function hubObjective(c: Campaign, low: boolean): string {
  if (low) return c.step === 'c2_done' ? 'Chapter 3 is in development. Travel freely from the rail platform.' : 'Walk the rooftops and visit, then board the handcar on the rail platform (north-east).';
  const n = nextMandatory(c);
  const names: Record<string, string> = { '02': 'Exact Change', '03': 'The Wrong Bell', '04': 'Bread for the Dead', '05': 'Which Bank?', '06': 'The Cost of Water' };
  return n ? `Next: ${names[n] || n} (rail platform, north-east). Contracts at the bell.` : '';
}
