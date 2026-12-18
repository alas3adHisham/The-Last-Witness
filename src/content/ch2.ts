// Chapter 2 • The Flooded Border: eight encounters built from content/ch2/maps.json, with their rules.
// Every rule lives in battle flags, so a retry rebuilds a clean encounter and a reload resumes exactly.
import maps from './ch2/maps.json';
import equipment from './ch2/equipment.json';
import { type BattleState, type BEvent, type Site, registerHooks, living, unitById, leaderOf, damageUnits, giveFind, sitesOf, checkOutcome } from '../sim/battle';
import { ITEMS } from '../sim/data';
import type { Unit, AiType } from '../sim/units';
import { dijkstra, idx, pathTo, threatArea } from '../sim/movement';
import { chance } from '../sim/rng';
import type { BattleDef } from './battles';
import type { Terrain } from '../sim/terrain';

/** The brief's item names → item ids. */
export const ITEM_ID: Record<string, string> = {
  Reedbow: 'reedbow', Tollkeeper: 'tollkeeper', Lockpick: 'lockpick', 'Sounding Rod': 'sounding_rod', Millstone: 'millstone',
  'Ash Oar': 'ash_oar', 'Bell Rope': 'bell_rope', Breaker: 'breaker', 'Second Thought': 'second_thought',
  Waders: 'waders', 'Brass Locket': 'brass_locket', 'Dry Match': 'dry_match',
};

// The JSON is the source of truth for stats: refuse to start if the item table drifted from it.
for (const e of equipment as Array<Record<string, any>>) {
  const it = ITEMS[ITEM_ID[e.name]];
  if (!it) throw new Error(`missing item ${e.name}`);
  if (e.family === 'accessory') { if (it.kind !== 'accessory') throw new Error(`${e.name} should be an accessory`); continue; }
  if (it.weapon !== e.family || it.atk !== 3 + e.atkVsStarter || it.rangeMin !== e.minRange || it.rangeMax !== e.maxRange) throw new Error(`item ${e.name} does not match equipment.json`);
}

interface MapJson {
  id: string; name: string; optional: boolean; goal: string; sites: [number, number][];
  chests: { at: [number, number]; item: string }[]; deployment: [number, number][];
  enemies: { type: string; at: [number, number] }[]; terrain: Terrain[][];
}
const MAPS = maps as unknown as MapJson[];

export const C2_ORDER = ['01', '02', '03', '04', '05', '06'] as const;
export const C2_ALL = ['01', '02', 'A', '03', '04', 'B', '05', '06'] as const;
export const c2id = (m: string) => `c2_${m}`;
export const mapOf = (id: string) => MAPS.find((m) => m.id === id || c2id(m.id) === id)!;
export const chestFlag = (map: string, x: number, y: number) => `chest:c2:${map}:${x},${y}`;

const CHAR: Record<Terrain, string> = { grass: '.', road: '=', woods: 'T', hill: '^', water: '~', ford: 'f', wall: '#' };

/** Terrain grid → map rows (rules terrain is identical; roads over water are drawn as bridges). */
export function rowsFor(m: MapJson, wallChar = '#'): string[] {
  const T = m.terrain;
  const wet = (x: number, y: number) => T[y]?.[x] === 'water';
  return T.map((row, y) => row.map((t, x) => {
    if (t === 'road' && ((wet(x - 1, y) && wet(x + 1, y)) || (wet(x, y - 1) && wet(x, y + 1)))) return 'B';
    if (t === 'wall') return wallChar;
    if (t === 'grass' && ((x * 7 + y * 13) % 11 === 0)) return ':';
    return CHAR[t];
  }).join(''));
}

const XP_LEVEL: Record<string, number> = { '01': 3, '02': 3, A: 3, '03': 4, '04': 4, B: 4, '05': 5, '06': 5 };
const COMMANDERS = new Set(['captain', 'warden']);

/** Per-map enemy behaviour and ids (Chapter 1 AI unless the encounter overrides it). */
const ROLES: Record<string, Record<string, { id?: string; ai: AiType }>> = {
  '01': { '7,5': { ai: 'guard' }, '10,6': { ai: 'archer' }, '9,2': { ai: 'hunter' }, '12,7': { ai: 'hunter' }, '13,4': { ai: 'guard' } },
  '02': { '7,4': { ai: 'guard' }, '10,6': { ai: 'archer' }, '9,2': { ai: 'guard' }, '12,7': { ai: 'hunter' }, '13,4': { ai: 'medic' }, '14,5': { id: 'captain', ai: 'booth' } },
  A: { '7,4': { ai: 'hunter' }, '10,6': { ai: 'archer' }, '9,2': { ai: 'guard' }, '12,7': { ai: 'guard' }, '13,4': { ai: 'hunter' } },
  '03': { '7,4': { ai: 'archer' }, '10,6': { ai: 'archer' }, '9,2': { ai: 'guard' }, '12,7': { ai: 'guard' }, '13,4': { ai: 'medic' }, '14,8': { ai: 'hunter' } },
  '04': { '7,4': { ai: 'guard' }, '10,6': { ai: 'guard' }, '9,2': { ai: 'archer' }, '12,7': { ai: 'guard' }, '13,3': { id: 'sapN', ai: 'sapper' }, '13,7': { id: 'sapS', ai: 'sapper' }, '14,4': { ai: 'medic' } },
  B: { '7,4': { ai: 'aggressive' }, '10,6': { ai: 'archer' }, '9,5': { ai: 'hunter' }, '12,9': { ai: 'guard' }, '13,4': { ai: 'guard' }, '14,5': { id: 'captain', ai: 'guard' } },
  '05': { '7,4': { ai: 'aggressive' }, '10,6': { ai: 'guard' }, '9,2': { ai: 'guard' }, '12,7': { ai: 'archer' }, '13,4': { ai: 'archer' }, '14,8': { ai: 'medic' }, '14,6': { ai: 'hunter' } },
  '06': { '7,4': { ai: 'guard' }, '10,6': { ai: 'guard' }, '9,2': { ai: 'archer' }, '12,7': { ai: 'aggressive' }, '13,4': { ai: 'medic' }, '14,8': { ai: 'guard' }, '14,5': { id: 'olt', ai: 'olt' } },
};

const SITE_DEFS: Record<string, (m: MapJson) => Site[]> = {
  '01': (m) => [{ id: 'goal', kind: 'goal', x: m.sites[0][0], y: m.sites[0][1], label: 'Confirm arrival', leaderOnly: true }],
  A: (m) => m.sites.map(([x, y], i) => ({ id: `cage${i + 1}`, kind: 'cage', x, y, label: `Open cage ${i + 1}` })),
  '03': (m) => m.sites.map(([x, y], i) => ({ id: `bell${i + 1}`, kind: 'bell', x, y, label: BELLS[i].label })),
  '04': (m) => [
    { id: 'storeN', kind: 'store', x: m.sites[0][0], y: m.sites[0][1], label: 'North store' },
    { id: 'storeS', kind: 'store', x: m.sites[1][0], y: m.sites[1][1], label: 'South store' },
    { id: 'crate', kind: 'crate', x: 8, y: 2, label: 'Break the cracked crate' },
  ],
  B: (m) => [{ id: 'register', kind: 'register', x: m.sites[0][0], y: m.sites[0][1], label: 'Recover the register' }],
  '05': (m) => [
    { id: 'wheelN', kind: 'wheel', x: m.sites[0][0], y: m.sites[0][1], label: 'Turn wheel • Save the north infirmary' },
    { id: 'wheelS', kind: 'wheel', x: m.sites[1][0], y: m.sites[1][1], label: 'Turn wheel • Save the south machine shop' },
  ],
  '06': (m) => m.sites.map(([x, y], i) => ({ id: `valve${i + 1}`, kind: 'valve', x, y, label: `Close valve ${i + 1}` })),
};

export const BELLS = [
  { n: 1, sym: '①', name: 'LOW', label: 'Ring bell ① LOW' },
  { n: 2, sym: '②', name: 'HIGH', label: 'Ring bell ② HIGH' },
  { n: 3, sym: '③', name: 'HOME', label: 'Ring bell ③ HOME' },
];

const OBJECTIVE_TEXT: Record<string, string> = {
  '01': 'Bring the leader to the east marker (14,5) and choose Stay • Confirm arrival.',
  '02': 'Defeat the toll captain. He holds the booth until attacked or until someone reaches the east bank (x ≥ 11).',
  A: 'Open both floating cages: end a move on each and choose Stay. Defeating the guards does not open them.',
  '03': 'Ring the bells in order: ① LOW (5,8), ② HIGH (8,2), ③ HOME (13,6). A wrong bell costs that turn but keeps your progress.',
  '04': 'Defeat both sappers. A sapper standing on its store at the end of a round (from round 3) sets it alight. Guarding both stores is a bonus.',
  B: 'Defeat the captain. Recover the register at (7,5) first if you want the medic to trust you.',
  '05': 'Turn a wheel with Stay. Each wheel is labelled by the district it SAVES; the other district loses its building.',
  '06': 'Defeat Warden Olt. Closing both valves (Stay on each) stops his flood for good.',
};

const TITLES: Record<string, string> = { '01': 'Battle 1', '02': 'Battle 2', A: 'Contract A', '03': 'Battle 3', '04': 'Battle 4', B: 'Contract B', '05': 'Battle 5', '06': 'Battle 6' };
const MUSIC: Record<string, string> = { '01': 'battle', '02': 'battle2', A: 'battle', '03': 'battle2', '04': 'battle', B: 'battle2', '05': 'battle', '06': 'boss' };

export const C2_BATTLES: Record<string, BattleDef> = {};
for (const m of MAPS) {
  const roles = ROLES[m.id];
  const def: BattleDef = {
    id: c2id(m.id), title: m.name, subtitle: `Chapter 2 • ${TITLES[m.id]}${m.optional ? ' (optional)' : ''}`,
    music: MUSIC[m.id], rows: rowsFor(m, m.id === '04' ? 'H' : '#'),
    objective: m.goal === 'defeatCaptain' ? { type: 'boss', id: 'captain' } : m.goal === 'defeatWarden' ? { type: 'boss', id: 'olt' } : { type: 'custom' },
    objectiveText: OBJECTIVE_TEXT[m.id],
    allySlots: m.deployment,
    enemies: m.enemies.map((e, i) => {
      const r = roles[`${e.at[0]},${e.at[1]}`];
      if (!r) throw new Error(`no role for ${m.id} ${e.type} at ${e.at}`);
      return { id: r.id || `${e.type}${i + 1}`, tpl: 'c2_' + e.type, level: XP_LEVEL[m.id] + (COMMANDERS.has(e.type) ? 1 : 0), x: e.at[0], y: e.at[1], ai: r.ai };
    }),
    chests: m.chests.map((c) => ({ x: c.at[0], y: c.at[1], item: ITEM_ID[c.item], flag: chestFlag(m.id, c.at[0], c.at[1]) })),
    chapter: 2,
    fixedLevel: true,
    sites: SITE_DEFS[m.id]?.(m),
  };
  C2_BATTLES[def.id] = def;
}

/** Extra setup that depends on the story state (raft plan, roster order for Olt's tie-break). */
export function setupCh2(st: BattleState, inp: { flags: Record<string, unknown>; options?: Record<string, unknown>; rosterOrder?: string[] }) {
  const m = st.defId.slice(3);
  st.chapter = 2;
  if (inp.rosterOrder) st.flags.rosterOrder = inp.rosterOrder.join(',');
  for (const u of st.units) if (u.id === 'captain' || u.id === 'olt' || u.id === 'sapN' || u.id === 'sapS') u.anchored = true;
  if (m === '04') { st.flags['target:sapN'] = 'storeN'; st.flags['target:sapS'] = 'storeS'; }
  if (m === '05' && inp.options?.raft) st.flags.raft = true;
  if (m === '01' && !inp.flags.tip_equipment) st.flags.tipEquip = true;
}

// ---------------------------------------------------------------- helpers
const say = (ev: BEvent[], s: string, text: string) => ev.push({ t: 'say', s, text });
const once = (st: BattleState, key: string) => { if (st.flags[key]) return false; st.flags[key] = true; return true; };
const site = (st: BattleState, id: string) => sitesOf(st).find((k) => k.id === id)!;
const alive = (st: BattleState, id: string) => st.units.some((u) => u.id === id && u.alive);

function setTelegraph(st: BattleState, id: string, tiles: [number, number][], ev: BEvent[]) {
  st.telegraphs = st.telegraphs.filter((g) => g.id !== id);
  if (tiles.length) st.telegraphs.push({ id, tiles, power: 0 });
  ev.push({ t: 'telegraph', id, tiles });
}

// ---------------------------------------------------------------- 01 • The High Road
registerHooks('c2_01', {
  onRoundStart(st, ev) {
    if (st.round !== 1) return;
    say(ev, 'Tip', 'Bows shoot across water. Nera can hit the far bank without crossing the river.');
    if (st.flags.tipEquip && sitesOf(st).some((k) => k.kind === 'chest' && !k.done)) {
      say(ev, 'Tip', 'A red ribbon marks a chest. End a move on it and choose "Stay • Open chest". Your leader can wield any weapon you find: Item ▸ Equip switches for free before you act, and Back undoes the switch.');
    }
  },
  interactLabel(st, u, s) { return s.kind === 'goal' && u.leader ? 'Confirm arrival at the east marker' : null; },
  onInteract(st, u, s, ev) {
    if (s.kind !== 'goal') return;
    s.done = true;
    st.flags.arrived = true;
    say(ev, '', `${u.name} reaches the east marker.`);
  },
  isVictory(st) { return !!st.flags.arrived; },
});

// ---------------------------------------------------------------- 02 • Exact Change
registerHooks('c2_02', {
  onRoundStart(st, ev) {
    if (st.round !== 1) return;
    say(ev, 'Captain', 'Every passenger paid of their own free will.');
    say(ev, 'Lucifer', 'A touching endorsement of your spear.');
    say(ev, 'Tip', 'The broken south road is a ford. The northern bridge leads to a chest.');
  },
  onTurnEnd(st, u) {
    if (u.side === 'ally' && u.x >= 11) st.flags.boothAlert = true;
  },
});

// ---------------------------------------------------------------- A • A Very Small Navy
registerHooks('c2_A', {
  onRoundStart(st, ev) {
    if (st.round === 1) say(ev, 'Pip', 'Two cages, two keys, no keys. Stand on a cage and work the latch. I\'ll row them off the moment they\'re out.');
  },
  interactLabel(st, u, s) { return s.kind === 'cage' ? `Open cage ${s.id.slice(-1)}` : null; },
  onInteract(st, u, s, ev) {
    if (s.kind !== 'cage') return;
    s.done = true;
    ev.push({ t: 'site', id: s.id, done: true });
    st.flags[s.id] = true;
    if (s.id === 'cage2') {
      st.flags.maraFreed = true;
      say(ev, 'Mara', 'Took you long enough. I\'m the one who reads the fords around here. Pip\'s got the others.');
    } else say(ev, 'Pip', 'In you get! Mind the soap.');
    if (st.flags.cage1 && st.flags.cage2) ev.push({ t: 'cue', key: 'A.openSecondCage', id: u.id });
  },
  onDefeat(st, u, ev) {
    if (u.side === 'enemy' && living(st, 'enemy').length === 0 && !(st.flags.cage1 && st.flags.cage2)) say(ev, 'Tip', 'The guards are down, but the cages are still shut. Keep moving and open them with Stay.');
  },
  isVictory(st) { return !!(st.flags.cage1 && st.flags.cage2); },
});

// ---------------------------------------------------------------- 03 • The Wrong Bell
registerHooks('c2_03', {
  onRoundStart(st, ev) {
    if (st.round === 1) {
      say(ev, 'Bellkeeper', '(She holds up a slate: ① LOW  →  ② HIGH  →  ③ HOME. Each bell tower carries its number.)');
      say(ev, 'Tip', 'Ring ① LOW at (5,8), then ② HIGH at (8,2), then ③ HOME at (13,6). The two archers cover the crossing.');
    }
  },
  interactLabel(st, u, s) { return s.kind === 'bell' ? BELLS[+s.id.slice(-1) - 1].label : null; },
  onInteract(st, u, s, ev) {
    if (s.kind !== 'bell') return;
    const n = +s.id.slice(-1);
    const step = Number(st.flags.bellStep) || 0;
    const b = BELLS[n - 1];
    if (n === step + 1) {
      st.flags.bellStep = n;
      s.done = true;
      ev.push({ t: 'site', id: s.id, done: true });
      say(ev, '', `${b.sym} ${b.name} rings out (${n} of 3).`);
      if (st.flags.bellWrong && once(st, 'bellRecovered')) ev.push({ t: 'cue', key: '03.nextCorrectAfterWrong', id: u.id });
      if (n === 3) say(ev, '', 'The third note reverses the pumps for a second. The water sinks, and steel rails shine under the street.');
    } else {
      st.flags.bellWrong = (Number(st.flags.bellWrong) || 0) + 1;
      st.flags.bellHint = true;
      const nb = BELLS[step];
      say(ev, '', `✗ ${b.sym} ${b.name} is the wrong bell. Your progress is kept. Next: ${nb.sym} ${nb.name} (highlighted).`);
      if (st.flags.bellWrong === 1) ev.push({ t: 'cue', key: '03.firstWrongBell', id: u.id });
    }
  },
  isVictory(st) { return Number(st.flags.bellStep) >= 3; },
});

// ---------------------------------------------------------------- 04 • Bread for the Dead
const STORE_NAME: Record<string, string> = { storeN: 'north', storeS: 'south' };
function sapperOn(st: BattleState, sapId: string): boolean {
  const sp = st.units.find((u) => u.id === sapId && u.alive);
  const sid = st.flags['target:' + sapId] as string;
  const s = sid ? site(st, sid) : null;
  return !!(sp && s && !st.flags['burned:' + sid] && sp.x === s.x && sp.y === s.y);
}
function updateAlarms(st: BattleState, ev: BEvent[]) {
  for (const sapId of ['sapN', 'sapS']) {
    const sid = st.flags['target:' + sapId] as string;
    const s = site(st, sid);
    const on = sapperOn(st, sapId);
    const had = !!st.flags['alarm:' + sid];
    if (on && !had) {
      st.flags['alarm:' + sid] = true;
      setTelegraph(st, 'fire:' + sid, [[s.x, s.y]], ev);
      say(ev, '⚠ Warning', `A sapper is on the ${STORE_NAME[sid]} store! It ignites at the end of round ${Math.max(3, st.round)} unless he is stopped or driven off.`);
    } else if (!on && had) {
      delete st.flags['alarm:' + sid];
      setTelegraph(st, 'fire:' + sid, [], ev);
    }
  }
}
registerHooks('c2_04', {
  onRoundStart(st, ev) {
    if (st.round !== 1) return;
    say(ev, 'Mill hand', 'Here, the grain ledger. Don\'t let them near the stores. North and south, one torch each.');
    say(ev, 'Tip', 'Each sapper heads for one store. From round 3, a sapper still standing on his store when the round ends sets it alight. Block the stores or bring the sappers down.');
  },
  interactLabel(st, u, s) { return s.kind === 'crate' ? 'Break the cracked crate' : null; },
  onInteract(st, u, s, ev) {
    if (s.kind !== 'crate') return;
    s.done = true;
    ev.push({ t: 'site', id: s.id, done: true });
    st.flags.crate = true;
    giveFind(st, u, 'herb', undefined, ev, 'crate');
    ev.push({ t: 'cue', key: '04.breakWorkshopCrate', id: u.id });
  },
  onTurnEnd(st, u, ev) { updateAlarms(st, ev); },
  onDefeat(st, u, ev) { if (u.id === 'sapN' || u.id === 'sapS') updateAlarms(st, ev); },
  onRoundEnd(st, ev) {
    if (st.round < 3) return;
    for (const sapId of ['sapN', 'sapS']) {
      if (!sapperOn(st, sapId)) continue;
      const sid = st.flags['target:' + sapId] as string;
      const s = site(st, sid);
      st.flags['burned:' + sid] = true;
      s.done = true;
      delete st.flags['alarm:' + sid];
      setTelegraph(st, 'fire:' + sid, [], ev);
      ev.push({ t: 'site', id: sid, done: true });
      ev.push({ t: 'cue', key: '_loss' });
      say(ev, '', `The ${STORE_NAME[sid]} store goes up in flames.`);
      unitById(st, sapId).ai = 'aggressive';
    }
  },
  isVictory(st) { return !alive(st, 'sapN') && !alive(st, 'sapS'); },
});
export const storesSaved = (st: BattleState) => ['storeN', 'storeS'].filter((s) => !st.flags['burned:' + s]).length;

// ---------------------------------------------------------------- B • Borrowed Names
registerHooks('c2_B', {
  onRoundStart(st, ev) {
    if (st.round !== 1) return;
    say(ev, 'Clerk', 'Rolls, rolls, all of it into the brazier. Orders are orders!');
    say(ev, 'Tip', 'The employment register lies at (7,5). Recover it with Stay before the captain falls.');
  },
  interactLabel(st, u, s) { return s.kind === 'register' ? 'Recover the register' : null; },
  onInteract(st, u, s, ev) {
    if (s.kind !== 'register') return;
    s.done = true;
    ev.push({ t: 'site', id: s.id, done: true });
    st.flags.register = true;
    say(ev, '', `${u.name} pulls the register from the brazier, singed but readable. It stays private.`);
  },
});

// ---------------------------------------------------------------- 05 • Which Bank?
export const DISTRICT: Record<string, string> = { wheelN: 'north infirmary', wheelS: 'south machine shop' };
export const RAFT_DEADLINE = 6;
registerHooks('c2_05', {
  onRoundStart(st, ev) {
    if (st.round !== 1) return;
    if (st.flags.raft) say(ev, 'Pip', `My raft can brace the first wheel. Turn both by the end of round ${RAFT_DEADLINE} and nobody loses a roof.`);
    else say(ev, 'Tip', 'One wheel saves one district. The other district is evacuated but loses its building.');
  },
  interactLabel(st, u, s) { return s.kind === 'wheel' ? s.label : null; },
  onInteract(st, u, s, ev) {
    if (s.kind !== 'wheel') return;
    s.done = true;
    st.flags[s.id] = st.round;
    ev.push({ t: 'site', id: s.id, done: true });
    const other = s.id === 'wheelN' ? 'wheelS' : 'wheelN';
    if (st.flags.raft && !st.flags[other]) {
      say(ev, 'Pip', `Braced! The ${DISTRICT[s.id]} is safe. Now the ${DISTRICT[other]}: ${RAFT_DEADLINE - st.round + 1} round(s) left, counting this one.`);
    } else {
      say(ev, '', `The wheel groans round. The ${DISTRICT[s.id]} is saved.`);
      if (st.flags.raft && st.flags[other]) ev.push({ t: 'cue', key: '05.saveBothWithRaft', id: u.id });
    }
  },
  onRoundEnd(st, ev) {
    if (!st.flags.raft || st.round < RAFT_DEADLINE || st.flags.raftDone) return;
    st.flags.raftDone = true;
    if (st.flags.wheelN || st.flags.wheelS) {
      st.flags.raftResolved = true;
      say(ev, 'Pip', 'That\'s all the raft can hold. One bank it is, and it\'s saved.');
    } else {
      st.flags.raft = false;
      say(ev, 'Pip', 'The raft\'s gone downriver. One wheel will have to do now.');
    }
  },
  isVictory(st) {
    const n = !!st.flags.wheelN, s = !!st.flags.wheelS;
    if (!st.flags.raft) return n || s;
    return (n && s) || ((n || s) && !!(st.flags.raftResolved || st.flags.abandon));
  },
});

/** Raft mode: after the first wheel, the player may explicitly give up the second bank. */
export function abandonSecondBank(st: BattleState): BEvent[] {
  const ev: BEvent[] = [];
  if (st.defId !== 'c2_05' || !st.flags.raft || !(st.flags.wheelN || st.flags.wheelS) || st.outcome) return ev;
  st.flags.abandon = true;
  say(ev, '', 'You signal Pip to let the raft go. One bank is saved.');
  checkOutcome(st, ev);
  return ev;
}
export const canAbandon = (st: BattleState) => st.defId === 'c2_05' && !!st.flags.raft && !!(st.flags.wheelN || st.flags.wheelS) && !(st.flags.wheelN && st.flags.wheelS) && !st.outcome;
export const districtsSaved = (st: BattleState) => ({ north: !!st.flags.wheelN, south: !!st.flags.wheelS });

/**
 * "You could help." Asking again consults the existing willingness system once per battle. If he agrees,
 * the safest path (fewest enemy threat tiles) from the unit to an unturned wheel is revealed. No action cost.
 */
export function luciferWheelHint(st: BattleState, u: Unit): { agreed: boolean; path: [number, number][] } {
  if (st.flags.hintAnswer === undefined) {
    const l = st.lucifer;
    const odds = l ? 0.25 + l.willingness / 160 + l.interest / 400 : 0;
    st.flags.hintAnswer = !!l && chance(st.rng, Math.min(0.95, odds));
  }
  if (!st.flags.hintAnswer) return { agreed: false, path: [] };
  const threat = new Map<number, number>();
  for (const f of living(st, 'enemy')) for (const i of threatArea(st.map, st.units, f).attack) threat.set(i, (threat.get(i) || 0) + 1);
  const field = dijkstra(st.map, st.units, u, Infinity);
  let best: { path: [number, number][]; score: number } | null = null;
  for (const s of sitesOf(st).filter((k) => k.kind === 'wheel' && !k.done)) {
    const path = pathTo(st.map, field, s.x, s.y);
    if (!path.length) continue;
    const score = path.reduce((n, [x, y]) => n + (threat.get(idx(st.map, x, y)) || 0) * 10, 0) + path.length;
    if (!best || score < best.score) best = { path, score };
  }
  return { agreed: true, path: best?.path || [] };
}

// ---------------------------------------------------------------- 06 • The Cost of Water
const valvesClosed = (st: BattleState) => (st.flags.valve1 ? 1 : 0) + (st.flags.valve2 ? 1 : 0);
registerHooks('c2_06', {
  onRoundStart(st, ev) {
    if (st.round !== 1) return;
    say(ev, 'Olt', 'I was told the lowlands were empty.');
    say(ev, leaderOf(st).name, 'You were charging them to leave.');
    say(ev, 'Olt', 'I followed the orders I was given.');
    say(ev, 'Lucifer', 'You added the toll yourself.');
    say(ev, 'Tip', 'At the end of every odd round Olt marks a row for his flood; it hits at the end of the next round. Close both valves to stop it for good.');
  },
  interactLabel(st, u, s) { return s.kind === 'valve' ? s.label : null; },
  onInteract(st, u, s, ev) {
    if (s.kind !== 'valve') return;
    s.done = true;
    st.flags[s.id] = true;
    ev.push({ t: 'site', id: s.id, done: true });
    if (valvesClosed(st) === 2) {
      delete st.flags.floodRow; delete st.flags.floodDue;
      setTelegraph(st, 'flood', [], ev);
      say(ev, '', 'Both valves are shut. The sluice coughs and falls silent for good.');
      ev.push({ t: 'cue', key: '06.closeBothValves', id: u.id });
    } else say(ev, '', 'One valve closed. The flood will be weaker.');
  },
  onRoundEnd(st, ev) {
    const oltAlive = alive(st, 'olt');
    // a marked row hits at the end of the following round
    if (st.flags.floodRow !== undefined && st.flags.floodDue === st.round) {
      const row = Number(st.flags.floodRow);
      delete st.flags.floodRow; delete st.flags.floodDue;
      setTelegraph(st, 'flood', [], ev);
      const open = 2 - valvesClosed(st);
      if (oltAlive && open > 0) {
        const dmg = open === 2 ? 4 : 2;
        const hit = st.units.filter((x) => x.alive && x.y === row && x.id !== 'olt');
        say(ev, '', `The sluice opens. Floodwater tears along row ${row} (${dmg} damage).`);
        damageUnits(st, hit, dmg, 'flood', ev);
      }
    }
    if (st.round % 2 === 1 && oltAlive && valvesClosed(st) < 2) {
      const order = String(st.flags.rosterOrder || '').split(',');
      const rank = (u: Unit) => { const i = order.indexOf(u.id); return i < 0 ? 999 : i; };
      const allies = living(st, 'ally').sort((a, b) => b.hp - a.hp || rank(a) - rank(b));
      const t = allies[0];
      if (t) {
        st.flags.floodRow = t.y;
        st.flags.floodDue = st.round + 1;
        const tiles: [number, number][] = [];
        for (let x = 0; x < st.map.w; x++) tiles.push([x, t.y]);
        setTelegraph(st, 'flood', tiles, ev);
        say(ev, '⚠ Warning', `Olt marks row ${t.y}. The flood hits that whole row at the end of next round.`);
      }
    }
  },
});

