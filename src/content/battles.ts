// Chapter 1 battle definitions and their scripting hooks.
import { type BattleState, type BEvent, type Objective, type Site, registerHooks, newBattle, recruit, addUnit, unitById, leaderOf, living } from '../sim/battle';
import { ENEMIES, HEROES } from '../sim/data';
import { C2_BATTLES, setupCh2 } from './ch2';
import { TRAINING_BATTLES } from './training';
import { type Unit, type AiType, unitFromTemplate, unitAtLevel } from '../sim/units';
import { manhattan, unitAt } from '../sim/movement';
import { parseMap, setTile, type ParsedMap } from './maps';
import type { LuciferState } from '../sim/lucifer';

export interface EnemySpawn { id: string; tpl: string; level: number; x: number; y: number; ai: AiType; name?: string }
export interface BattleDef {
  id: string;
  title: string;
  subtitle: string;
  rows: string[];
  objective: Objective;
  objectiveText: string;
  allySlots: [number, number][];
  enemies: EnemySpawn[];
  music: string;
  chests?: { x: number; y: number; item: string; flag: string }[];
  /** interaction tiles besides chests */
  sites?: Site[];
  chapter?: number;
  /** enemy stats are already at their level (Chapter 2 JSON); level only scales XP */
  fixedLevel?: boolean;
}

// ---------------------------------------------------------------- Battle 1: Market Steps (14 x 10)
export const B1: BattleDef = {
  id: 'b1', title: 'Market Steps', subtitle: 'Chapter 1 • Battle 1', music: 'battle',
  objective: { type: 'rout' }, objectiveText: 'Clear the square of Veyran soldiers.',
  rows: [
    'HHHHHH,,HHHHHH',
    'HT..S,,,,S..TH',
    '..,,,,,,,,,,..',
    ',,,,,FFFF,,,,,',
    ',,,,,FFFF,,,,,',
    ',,sss,,,,sss,,',
    ',,^^^,,,,^^^,,',
    '..,,,,,,,,,,..',
    'HT..,,,,,,..TH',
    'HHHH,,,,,,HHHH',
  ],
  allySlots: [[6, 8], [5, 9], [7, 9], [8, 8], [4, 8], [9, 8], [6, 9], [8, 9], [5, 8], [7, 8], [4, 9], [9, 9]],
  enemies: [
    { id: 'e1', tpl: 'soldier', level: 1, x: 4, y: 2, ai: 'aggressive' },
    { id: 'e2', tpl: 'soldier', level: 1, x: 9, y: 2, ai: 'aggressive' },
    { id: 'e3', tpl: 'soldier', level: 1, x: 6, y: 1, ai: 'guard' },
    { id: 'e4', tpl: 'archer', level: 1, x: 7, y: 0, ai: 'archer' },
  ],
};

// ---------------------------------------------------------------- Battle 2: Two Roads (16 x 12)
// River at x=8, road bridge at y=3, ford at y=9. Road across row 3. Woods x=3-7 and 9-11 on rows 7-10.
export const B2: BattleDef = {
  id: 'b2', title: 'Two Roads', subtitle: 'Chapter 1 • Battle 2', music: 'battle2',
  objective: { type: 'reach', x: 14, y: 6 }, objectiveText: 'Bring the leader to the waymarker at the east road (14,6), or rout the column.',
  rows: [
    '....::..~...^^..',
    '........~...^...',
    '..:.....~.......',
    '========B=======',
    '........~.....=.',
    '...:....~.....=.',
    '........~.....=.',
    '...TTTTT~TTT..=.',
    '...TTTTT~TTT..=.',
    '...TTTTTfTTT....',
    '...TTTTT~TTT....',
    '........~.......',
  ],
  allySlots: [[2, 6], [1, 6], [2, 5], [2, 7], [1, 5], [1, 7], [3, 5], [3, 6], [0, 6], [0, 5], [0, 7], [1, 4]],
  enemies: [
    { id: 'sp1', tpl: 'spearman', level: 1, x: 9, y: 2, ai: 'guard' },
    { id: 'sp2', tpl: 'spearman', level: 1, x: 9, y: 4, ai: 'guard' },
    { id: 'hu1', tpl: 'hunter', level: 1, x: 10, y: 8, ai: 'ambush' },
    { id: 'hu2', tpl: 'hunter', level: 1, x: 10, y: 10, ai: 'ambush' },
    { id: 'ar1', tpl: 'archer', level: 1, x: 13, y: 4, ai: 'archer' },
    { id: 'ar2', tpl: 'archer', level: 1, x: 13, y: 7, ai: 'archer' },
  ],
  chests: [{ x: 12, y: 10, item: 'yew_bow', flag: 'chest_b2_ford' }],
};

// ---------------------------------------------------------------- Battle 3: The Empty Cell (16 x 12)
export const B3: BattleDef = {
  id: 'b3', title: 'The Empty Cell', subtitle: 'Chapter 1 • Battle 3', music: 'boss',
  objective: { type: 'boss', id: 'boss' }, objectiveText: 'Defeat the Extractor before its guards overwhelm you.',
  rows: [
    '################',
    '#___#_w____r___#',
    '#___#_w_____#__#',
    '#_____w__r__#__#',
    '#_____w_____CCC#',
    '__r___p___X_o__#',
    '______p_____C__#',
    '#_____w_____CCC#',
    '#___#_w__r_____#',
    '#___#_G________#',
    '#___#_w________#',
    '################',
  ],
  allySlots: [[1, 5], [1, 6], [0, 5], [0, 6], [2, 6], [1, 4], [1, 7], [2, 4], [2, 7], [3, 5], [3, 6], [3, 4]],
  enemies: [
    { id: 'boss', tpl: 'extractor', level: 1, x: 10, y: 5, ai: 'extractor' },
    { id: 'wa1', tpl: 'warden', level: 1, x: 7, y: 4, ai: 'guard' },
    { id: 'wa2', tpl: 'warden', level: 1, x: 7, y: 7, ai: 'guard' },
    { id: 'ac1', tpl: 'acolyte', level: 1, x: 11, y: 3, ai: 'medic' },
    { id: 'ac2', tpl: 'acolyte', level: 1, x: 11, y: 8, ai: 'medic' },
    { id: 'so1', tpl: 'soldier', level: 1, x: 9, y: 9, ai: 'hunter', name: 'Hired Blade' },
  ],
};

export const BATTLES: Record<string, BattleDef> = { b1: B1, b2: B2, b3: B3, ...C2_BATTLES, ...TRAINING_BATTLES };

export interface SetupInput {
  allies: Unit[];          // leader first, already chosen for deployment
  flags: Record<string, unknown>;
  lucifer: LuciferState | null;
  seed: number;
  /** pre-battle plan choices (e.g. Pip's raft in Which Bank?) */
  options?: Record<string, unknown>;
  /** campaign roster ids in order (tie-breaks) */
  rosterOrder?: string[];
}

function neutral(id: string, tplKey: string, name: string, x: number, y: number, sprite: string): Unit {
  const base = HEROES[tplKey] || ENEMIES[tplKey];
  return unitFromTemplate(base, id, 'neutral', 1, { x, y, name, sprite, ai: 'still' });
}

export function setupBattle(def: BattleDef, inp: SetupInput): BattleState {
  const map: ParsedMap = parseMap(def.rows);
  const units: Unit[] = [];
  inp.allies.forEach((a, i) => {
    const [x, y] = def.allySlots[i];
    units.push({ ...structuredClone(a), x, y, side: 'ally', alive: true, joinRound: 0 });
  });
  for (const e of def.enemies) {
    const tpl = ENEMIES[e.tpl];
    const extra = { x: e.x, y: e.y, ai: e.ai, name: e.name || tpl.name };
    units.push(def.fixedLevel ? unitAtLevel(tpl, e.id, 'enemy', e.level, extra) : unitFromTemplate(tpl, e.id, 'enemy', e.level, extra));
  }
  const flags: BattleState['flags'] = {};
  if (def.id === 'b2') {
    if (!inp.flags.recruit_brann) {
      const b = unitFromTemplate(HEROES.brann, 'brann', 'neutral', 1, { x: 5, y: 1, ai: 'still' });
      units.push(b);
    }
    if (!inp.flags.found_ferryman) units.push(neutral('ferryman', 'ivo', 'Ferryman Hollis', 6, 10, 'ferryman'));
    if (!inp.flags.rescued_pell) units.push(neutral('pell', 'soldier', 'Pell', 13, 1, 'pell'));
  }
  if (def.id === 'b3' && inp.flags.rescued_pell) {
    flags.shortcut = true;
    setTile(map, 6, 9, 'B');
  }
  const st = newBattle({ defId: def.id, map, units, objective: def.objective, seed: inp.seed, lucifer: inp.lucifer, flags, chapter: def.chapter || 1 });
  // chests are Stay interactions; a claimed chest (campaign flag) never comes back
  st.sites = (def.sites || []).map((k) => ({ ...k }));
  for (const c of def.chests || []) {
    if (inp.flags[c.flag]) continue;
    st.sites.push({ id: c.flag, kind: 'chest', x: c.x, y: c.y, label: 'Open chest', item: c.item, flag: c.flag });
  }
  st.toStorage = [];
  if ((def.chapter || 1) === 2) setupCh2(st, inp);
  (st as BattleState & { tiles?: string[] }).map = map;
  return st;
}

const say = (ev: BEvent[], s: string, text: string) => ev.push({ t: 'say', s, text });
const once = (st: BattleState, key: string) => { if (st.flags[key]) return false; st.flags[key] = true; return true; };


// ---------------------------------------------------------------- hooks
registerHooks('b1', {
  onTurnStart(st, u, ev) {
    if (u.side === 'enemy' && once(st, 'tip_enemy')) say(ev, 'Tip', 'Every unit acts on its own turn, fastest first. Tap any enemy at any time to see where it can move and strike.');
    if (u.side !== 'ally') return;
    if (u.leader && once(st, 'tip_lead')) say(ev, 'Tip', 'Blue tiles show where you can move. Tap one, then choose a command. BACK undoes the move until you confirm an action.');
    if (u.key === 'nera' && once(st, 'tip_nera')) say(ev, 'Tip', "Nera's longbow reaches 2 to 3 tiles but cannot hit an enemy standing next to her. Red tiles show where she can shoot.");
    if (u.key === 'orren' && once(st, 'tip_orren')) say(ev, 'Tip', 'Magic: Ember costs 2 MP and burns one enemy within 2 tiles. Cancelling costs nothing.');
    if (u.key === 'sela' && once(st, 'tip_sela')) say(ev, 'Tip', 'Sela can Mend herself or an ally within 2 tiles for 8 HP. Healing someone at full HP earns no experience.');
  },
  onDefeat(st, u, ev) {
    if (u.side === 'enemy' && living(st, 'enemy').length === 1 && once(st, 'b1_last')) say(ev, 'Nera', "One left. He's already looking for the road out.");
  },
});

registerHooks('b2', {
  onRoundStart(st, ev) {
    if (st.round === 1) {
      say(ev, 'Tip', 'Two ways east: the bridge road (fast, guarded) or the ford (slow water, hidden hunters). Tap the river to compare.');
      if (st.units.some((x) => x.id === 'brann' && x.side === 'neutral')) say(ev, 'Brann', "Bellford colours! I'm pinned by the bridge. Get someone beside me and I'll ride with you.");
    }
  },
  onTurnEnd(st, u, ev) {
    if (u.side !== 'ally') return;
    const near = (id: string) => { const n = st.units.find((x) => x.id === id && x.side === 'neutral' && x.alive); return n && manhattan(u.x, u.y, n.x, n.y) === 1 ? n : null; };
    const b = near('brann');
    if (b) {
      recruit(st, 'brann', ev);
      st.flags.recruit_brann = true;
      say(ev, 'Brann', "Brann, courier, formerly of the Bellford post. My horse is faster than your plan. I'll prove it next round.");
    }
    const f = near('ferryman');
    if (f) {
      f.alive = false;
      st.flags.found_ferryman = true;
      ev.push({ t: 'leave', id: 'ferryman' });
      say(ev, 'Ferryman Hollis', "Bless you. I hid my boat in the reeds and then hid me in the trees. Tell Ivo I'm alive and he's to stop worrying, and stop stealing my good knife.");
    }
    const p = near('pell');
    if (p) {
      p.alive = false;
      st.flags.rescued_pell = true;
      ev.push({ t: 'leave', id: 'pell' });
      say(ev, 'Pell', "Don't, I'm not fighting, I was conscripted last spring! I know the tunnels under your town hall. If you ever need a way in, find me.");
    }
  },
});

registerHooks('b3', {
  onRoundStart(st, ev) {
    if (st.round === 1) {
      if (st.flags.shortcut) say(ev, 'Pell', 'I told you I knew the tunnels. The grate over the south channel is open. Go!');
      say(ev, 'Extractor', 'An empty cell, a broken seal, and the vessel walks in on its own feet. How considerate.');
    }
    // the Order's guards keep coming
    const waves: Record<number, [number, number][]> = { 4: [[14, 1]], 6: [[14, 10]], 8: [[14, 1], [14, 10]], 10: [[14, 1], [14, 10]] };
    const w = waves[st.round];
    if (w) {
      for (const [x, y] of w) {
        let tx = x, ty = y;
        if (unitAt(st.units, tx, ty)) { const alt = [[x - 1, y], [x, y + 1], [x, y - 1]].find(([a, b]) => !unitAt(st.units, a, b) && st.map.terrain[b * st.map.w + a] !== 'wall'); if (!alt) continue; [tx, ty] = alt; }
        const n = st.units.filter((q) => q.id.startsWith('rw')).length + 1;
        addUnit(st, unitFromTemplate(ENEMIES.soldier, `rw${n}`, 'enemy', 1, { x: tx, y: ty, ai: 'hunter', name: 'Warden' }), ev);
      }
      say(ev, '', 'More wardens pour down the north-east stair.');
    }
  },
  onTurnStart(st, u, ev) {
    if (!u.leader || !st.lucifer || st.flags.offerAnswered || st.flags.offerPending) return;
    const fallen = st.units.filter((x) => x.side === 'ally' && !x.alive).length;
    const cornered = u.hp <= Math.ceil(u.maxHp * 0.6) || fallen >= 2 || st.round >= 5;
    if (cornered) {
      st.flags.offerPending = true;
      ev.push({ t: 'offer' });
    }
  },
  onDefeat(st, u, ev) {
    if (u.id === 'boss') say(ev, 'Extractor', 'It was supposed to be empty... it was supposed to be...');
    if (u.side === 'ally' && u.leader === undefined && st.lucifer && once(st, 'luc_quip_fall')) say(ev, 'Lucifer', 'Your friend is breathing. I checked. Out of professional curiosity.');
  },
});

export { unitById, leaderOf };
