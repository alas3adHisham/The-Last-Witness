// Chapter 2 rules: weapon effects, gear handling, encounter scripting, rewards, banter limits, save upgrade.
import { describe, it, expect } from 'vitest';
import { HEROES, ENEMIES, ITEMS, RECRUITS, MAX_ITEMS } from '../../src/sim/data';
import { unitFromTemplate, unitAtLevel, type Unit, totalAtk, defOf, canEquip, attackRange } from '../../src/sim/units';
import { stepCost, type BattleMap } from '../../src/sim/movement';
import {
  newBattle, beginTurn, moveCurrent, undoMove, act, equip, current, forecast, attackTargets, reachFor, damageUnits,
  commands, type BattleState, type BEvent, type Action,
} from '../../src/sim/battle';
import { spellAmount } from '../../src/sim/combat';
import { BATTLES, setupBattle } from '../../src/content/battles';
import { storesSaved, abandonSecondBank } from '../../src/content/ch2';
import { newCampaign, addRecruit, deploymentList, finishBattle, commitPermanent, type Campaign } from '../../src/sim/campaign';
import { c2Reward, commitCh2Victory, salvageList, salvagePrice, buySalvage, temperWeapon, contractOpen, nextMandatory } from '../../src/sim/chapter2';
import { pick, newEncounter, LINES } from '../../src/sim/banter';
import { migrate, SCHEMA } from '../../src/save/format';
import { SaveStore, memoryBackend } from '../../src/save/store';
import type { Terrain } from '../../src/sim/terrain';
import doneSave from '../fixtures/ch1_done.json';
import midSave from '../fixtures/ch1_midbattle_b2.json';

const lead = (items: string[], x = 0, y = 0) => {
  const u = unitFromTemplate(HEROES.lead, 'lead', 'ally', 3, { x, y });
  u.leader = true; u.items = [...items]; u.equipped = 0;
  return u;
};
const foe = (k: string, id: string, x: number, y: number, hp = 99) => {
  const u = unitFromTemplate(ENEMIES[k], id, 'enemy', 1, { x, y, ai: 'still' });
  u.hp = u.maxHp = hp;
  return u;
};
function field(w: number, h: number, fill: Terrain = 'grass', over: Record<string, Terrain> = {}): BattleMap {
  const terrain: Terrain[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) terrain.push(over[`${x},${y}`] || fill);
  return { w, h, terrain };
}
function battle(units: Unit[], m = field(9, 7)): BattleState {
  const s = newBattle({ defId: 'test', map: m, units, objective: { type: 'rout' }, seed: 3 });
  s.sites = []; s.toStorage = []; s.round = 1;
  return s;
}
/** Make it this unit's activation (as beginTurn would). */
function turn(s: BattleState, u: Unit) {
  s.order = [u.id]; s.turn = 0;
  s.pending = { id: u.id, fromX: u.x, fromY: u.y, moved: false, startEquip: u.equipped, startWeapon: u.equipped >= 0 ? u.items[u.equipped] : null, swaps: 0 };
}
function actAs(s: BattleState, u: Unit, a: Action): BEvent[] { turn(s, u); return act(s, a); }
function endRound(s: BattleState): BEvent[] { s.pending = null; s.turn = s.order.length; return beginTurn(s); }
const byId = (s: BattleState, id: string) => s.units.find((u) => u.id === id)!;
const slot = (u: Unit, id: string) => u.items.indexOf(id);

function ch2(m: string, options?: Record<string, unknown>, c = starters()): BattleState {
  const s = setupBattle(BATTLES['c2_' + m], { allies: deploymentList(c), flags: c.flags, lucifer: c.lucifer, seed: 11, options, rosterOrder: c.roster.map((u) => u.id) });
  s.round = 1;
  return s;
}
function starters(): Campaign {
  const c = migrate(structuredClone(doneSave)).campaign as Campaign;
  c.deploy = ['nera', 'orren', 'sela']; c.chapter = 2; c.step = 'c2';
  return c;
}
/** Put a unit on a tile (moving anyone already there out of the way). */
function place(s: BattleState, u: Unit, x: number, y: number) {
  for (const o of s.units) if (o !== u && o.alive && o.x === x && o.y === y) { o.x = 0; o.y = 0; }
  u.x = x; u.y = y;
}

// ------------------------------------------------------------------ equipment
describe('universal weapon equipping', () => {
  it('total ATK is base growth plus exactly one weapon, and atkVsStarter matches the JSON', () => {
    const u = lead(['bronze_sword', 'tollkeeper', 'breaker', 'lockpick']);
    const base = u.atk;
    expect(totalAtk(u)).toBe(base + 3);
    u.equipped = 1; expect(totalAtk(u)).toBe(base + 4);  // +1 vs starter
    u.equipped = 2; expect(totalAtk(u)).toBe(base + 5);  // +2
    u.equipped = 3; expect(totalAtk(u)).toBe(base + 2);  // -1
    expect(u.atk).toBe(base); // swapping never changes stored stats
  });

  it('the leader can use every physical family; companions keep their specialties; enemy-only and props are refused', () => {
    const u = lead(['bronze_sword']);
    for (const id of ['reedbow', 'tollkeeper', 'lockpick', 'sounding_rod', 'millstone', 'ash_oar', 'bell_rope', 'breaker', 'second_thought']) expect(canEquip(u, id)).toBe(true);
    for (const id of ['fangs', 'torch', 'pike_pole', 'guard_axe']) expect(canEquip(u, id)).toBe(false);
    const nera = unitFromTemplate(HEROES.nera, 'nera', 'ally', 1);
    expect(canEquip(nera, 'reedbow')).toBe(true);
    expect(canEquip(nera, 'tollkeeper')).toBe(false);
    const mara = unitAtLevel(RECRUITS.mara, 'mara', 'ally', 4);
    expect(mara.level).toBe(4);
    expect(canEquip(mara, 'lockpick')).toBe(true);
  });

  it('bow → lance after moving refreshes range; full undo restores the bow with no stat drift', () => {
    const u = lead(['reedbow', 'tollkeeper'], 1, 3);
    const s = battle([u, foe('soldier', 'f', 6, 3)]);
    turn(s, u);
    const atk0 = totalAtk(u), def0 = defOf(u);
    moveCurrent(s, 4, 3);
    expect(attackRange(u)).toEqual([2, 3]);
    expect(attackTargets(s, u).map((t) => t.id)).toEqual(['f']); // distance 2 for the bow
    equip(s, u, 1);
    expect(attackRange(u)).toEqual([1, 1]);
    expect(attackTargets(s, u)).toEqual([]);  // lance can't reach 2 tiles
    expect(s.pending!.swaps).toBe(1);
    undoMove(s);
    expect([u.x, u.y]).toEqual([1, 3]);
    expect(u.items[u.equipped]).toBe('reedbow');
    expect([totalAtk(u), defOf(u)]).toEqual([atk0, def0]);
  });

  it('a bow never targets an adjacent foe', () => {
    const u = lead(['reedbow'], 2, 2);
    const s = battle([u, foe('soldier', 'f', 3, 2)]);
    turn(s, u);
    expect(attackTargets(s, u)).toEqual([]);
    expect(commands(s, u).attack.reason).toMatch(/Too close/);
  });
});

describe('weapon effects', () => {
  it('Tollkeeper charge: +2 ATK after moving 3+ tiles in a straight line or not', () => {
    const u = lead(['tollkeeper'], 0, 3);
    const f = foe('soldier', 'f', 4, 3);
    const s = battle([u, f]);
    turn(s, u);
    moveCurrent(s, 3, 3);
    const a = forecast(s, u, f);
    expect(a.tags).toContain('charge');
    moveCurrent(s, 0, 3); u.x = 3; // compare with a short approach
    s.pending!.fromX = 2;
    expect(forecast(s, u, f).tags).not.toContain('charge');
    expect(a.damage).toBe(forecast(s, u, f).damage + 2);
  });

  it('Lockpick flank: +3 when another ally is adjacent to the target', () => {
    const u = lead(['lockpick'], 2, 3);
    const f = foe('soldier', 'f', 3, 3);
    const ally = unitFromTemplate(HEROES.nera, 'nera', 'ally', 1, { x: 6, y: 6 });
    const s = battle([u, f, ally]);
    turn(s, u);
    const plain = forecast(s, u, f);
    ally.x = 3; ally.y = 2;
    const fl = forecast(s, u, f);
    expect(fl.tags).toEqual(['flank']);
    expect(fl.damage).toBe(plain.damage + 3);
  });

  it('Millstone ignores 2 DEF only against armored targets', () => {
    const u = lead(['millstone'], 2, 3);
    const g = foe('c2_guard', 'g', 3, 3);
    const s = battle([u, g, foe('soldier', 'x', 2, 4)]);
    turn(s, u);
    expect(g.armored).toBe(true);
    expect(forecast(s, u, g).tags).toEqual(['armorbreak']);
    expect(forecast(s, u, byId(s, 'x')).tags).toEqual([]);
  });

  it('Bell Rope pulls a straight-line target one tile, never a diagonal one or an anchored commander', () => {
    const u = lead(['bell_rope'], 2, 2);
    const straight = foe('soldier', 's', 4, 2);
    const diag = foe('soldier', 'd', 3, 3);
    const s = battle([u, straight, diag]);
    turn(s, u);
    expect(attackTargets(s, u).map((t) => t.id).sort()).toEqual(['d', 's']); // reach 2 either way
    act(s, { type: 'attack', target: 's' });
    expect([straight.x, straight.y]).toEqual([3, 2]);
    straight.x = 7; straight.y = 6;
    actAs(s, u, { type: 'attack', target: 'd' });
    expect([diag.x, diag.y]).toEqual([3, 3]); // diagonal: struck, not moved
    const boss = foe('c2_captain', 'captain', 2, 4); boss.anchored = true; s.units.push(boss);
    actAs(s, u, { type: 'attack', target: 'captain' });
    expect([boss.x, boss.y]).toEqual([2, 4]);
  });

  it('Breaker leaves the wielder exposed (DEF -2) until their next activation', () => {
    const u = lead(['breaker'], 2, 2);
    const s = battle([u, foe('soldier', 'f', 3, 2)]);
    const d0 = defOf(u);
    actAs(s, u, { type: 'attack', target: 'f' });
    expect(defOf(u)).toBe(d0 - 2);
    s.order = [u.id]; s.turn = 0; s.pending = null;
    beginTurn(s);
    expect(defOf(u)).toBe(d0);
  });

  it('Ash Oar heals the most hurt adjacent ally by 2 on an attack', () => {
    const u = lead(['ash_oar'], 2, 2);
    const ally = unitFromTemplate(HEROES.nera, 'nera', 'ally', 1, { x: 2, y: 1 });
    ally.hp = ally.maxHp - 5;
    const s = battle([u, foe('soldier', 'f', 3, 2), ally]);
    const ev = actAs(s, u, { type: 'attack', target: 'f' });
    expect(ally.hp).toBe(ally.maxHp - 3);
    expect(ev.some((e) => e.t === 'heal')).toBe(true);
  });

  it('Second Thought adds 1 DEF; Waders make fords cost 1; Brass Locket softens spells; Dry Match saves once', () => {
    const u = lead(['second_thought', 'waders', 'brass_locket', 'dry_match']);
    const d0 = u.def;
    expect(defOf(u)).toBe(d0 + 1);
    u.accessory = 1; expect(stepCost(u, 'ford')).toBe(1);
    u.accessory = -1; expect(stepCost(u, 'ford')!).toBeGreaterThan(1);
    const raw = spellAmount('ember', 2, u);
    u.accessory = 2; expect(spellAmount('ember', 2, u)).toBe(Math.max(1, raw - 2));
    u.accessory = 3;
    const s = battle([u, foe('soldier', 'f', 8, 6)]);
    const ev: BEvent[] = [];
    damageUnits(s, [u], 999, 'flood', ev);
    expect(u.hp).toBe(1); expect(u.alive).toBe(true);
    expect(ev.some((e) => e.t === 'saved')).toBe(true);
    damageUnits(s, [u], 999, 'flood', ev);
    expect(u.alive).toBe(false); // only once per battle
  });

  it('Mara crosses her first ford each turn for free', () => {
    const m = field(12, 1, 'ford', { '0,0': 'grass' });
    const mara = unitAtLevel(RECRUITS.mara, 'mara', 'ally', 4, { x: 0, y: 0 });
    const s = battle([mara], m);
    turn(s, mara);
    const far = Math.max(...[...reachFor(s, mara).dest]);
    mara.traits = [];
    const farPlain = Math.max(...[...reachFor(s, mara).dest]);
    expect(far).toBeGreaterThan(farPlain);
  });
});

describe('gear pickups (Stay • Open chest)', () => {
  it('with four full slots: swap equips the find and sends the displaced item to camp; or send straight to camp', () => {
    const u = lead(['bronze_sword', 'herb', 'herb', 'herb'], 2, 2);
    const s = battle([u, foe('soldier', 'f', 8, 6)]);
    s.sites = [{ id: 'c1', kind: 'chest', x: 2, y: 2, label: 'Open chest', item: 'reedbow', flag: 'chest:t1' }];
    turn(s, u);
    expect(commands(s, u).stay.label).toBe('Open chest');
    act(s, { type: 'stay', pick: { mode: 'equip', slot: 0 } });
    expect(u.items.length).toBe(MAX_ITEMS);
    expect(u.items[u.equipped]).toBe('reedbow');
    expect(s.toStorage).toEqual(['bronze_sword']);
    s.sites.push({ id: 'c2', kind: 'chest', x: 2, y: 2, label: 'Open chest', item: 'waders', flag: 'chest:t2' });
    actAs(s, u, { type: 'stay', pick: { mode: 'camp' } });
    expect(s.toStorage).toEqual(['bronze_sword', 'waders']);
    // a plain Stay or a preview never opens anything
    s.sites.push({ id: 'c3', kind: 'chest', x: 2, y: 2, label: 'Open chest', item: 'lockpick', flag: 'chest:t3' });
    actAs(s, u, { type: 'stay', plain: true });
    expect(s.sites.find((k) => k.id === 'c3')!.done).toBeFalsy();
  });

  it('chest finds and displaced gear reach the camp chest once', () => {
    const c = starters();
    const s = ch2('01');
    const ch = s.sites!.find((k) => k.kind === 'chest')!;
    const leadU = s.units.find((u) => u.leader)!;
    place(s, leadU, ch.x, ch.y);
    actAs(s, leadU, { type: 'stay', pick: { mode: 'camp' } });
    commitPermanent(c, s);
    commitPermanent(c, s);
    expect(c.storage.filter((x) => x === ch.item).length).toBe(1);
    expect(c.flags[ch.flag!]).toBeTruthy();
  });
});

// ------------------------------------------------------------------ encounters
describe('encounter scripting', () => {
  it('01: only the leader can confirm arrival at the marker', () => {
    const s = ch2('01');
    const goal = s.sites!.find((k) => k.kind === 'goal')!;
    const nera = byId(s, 'nera');
    place(s, nera, goal.x, goal.y); turn(s, nera);
    expect(commands(s, nera).stay.label).toBeUndefined();
    const L = s.units.find((u) => u.leader)!;
    place(s, L, goal.x, goal.y);
    actAs(s, L, { type: 'stay' });
    expect(s.outcome).toBe('victory');
  });

  it('03: a wrong bell costs the turn, keeps progress and reveals the next location; the right order wins', () => {
    const s = ch2('03');
    const L = s.units.find((u) => u.leader)!;
    const bell = (n: number) => s.sites!.find((k) => k.id === 'bell' + n)!;
    place(s, L, bell(2).x, bell(2).y); actAs(s, L, { type: 'stay' });
    expect(s.flags.bellWrong).toBe(1); expect(s.flags.bellHint).toBe(true); expect(Number(s.flags.bellStep || 0)).toBe(0);
    for (const n of [1, 2, 3]) { place(s, L, bell(n).x, bell(n).y); actAs(s, L, { type: 'stay' }); }
    expect(s.flags.bellStep).toBe(3);
    expect(s.outcome).toBe('victory');
  });

  it('04: a sapper on its store at the end of round 3+ burns it; stores outcomes 2/1/0 commit once', () => {
    const s = ch2('04');
    const sap = byId(s, 'sapN');
    const store = s.sites!.find((k) => k.id === 'storeN')!;
    place(s, sap, store.x, store.y);
    s.round = 2; actAs(s, sap, { type: 'stay' }); // the alarm goes up when his turn ends on the store
    endRound(s);
    expect(s.flags['burned:storeN']).toBeFalsy();
    expect(s.telegraphs.some((g) => g.id === 'fire:storeN')).toBe(true); // warning before it happens
    s.round = 3; endRound(s);
    expect(s.flags['burned:storeN']).toBe(true);
    expect(storesSaved(s)).toBe(1);
    for (const [burn, herbs, flag] of [[[], 4, 'c2_bakery'], [['storeN'], 2, 'c2_rations'], [['storeN', 'storeS'], 0, 'c2_kitchen']] as const) {
      const c = starters();
      const t = ch2('04');
      for (const b of burn) t.flags['burned:' + b] = true;
      t.outcome = 'victory';
      commitCh2Victory(c, t); commitCh2Victory(c, t);
      expect(c.storage.filter((x) => x === 'herb').length).toBe(herbs);
      expect(c.flags[flag]).toBe(true);
    }
  });

  it('B: the register recruits Edda; a missed register leaves her in town', () => {
    const c1 = starters(); const s1 = ch2('B');
    const reg = s1.sites!.find((k) => k.kind === 'register')!;
    const L = s1.units.find((u) => u.leader)!;
    place(s1, L, reg.x, reg.y); actAs(s1, L, { type: 'stay' });
    expect(s1.flags.register).toBe(true);
    commitCh2Victory(c1, s1);
    expect(c1.roster.some((u) => u.id === 'edda' && u.level === 5)).toBe(true);
    const c2 = starters(); commitCh2Victory(c2, ch2('B'));
    expect(c2.roster.some((u) => u.id === 'edda')).toBe(false);
    expect(c2.flags.c2_edda_town).toBe(true);
  });

  it('A: both cages must be opened; Mara joins at level 4', () => {
    const c = starters(); const s = ch2('A');
    const L = s.units.find((u) => u.leader)!;
    for (const k of s.sites!.filter((x) => x.kind === 'cage')) { place(s, L, k.x, k.y); actAs(s, L, { type: 'stay' }); }
    expect(s.outcome).toBe('victory');
    commitCh2Victory(c, s);
    expect(c.roster.find((u) => u.id === 'mara')?.level).toBe(4);
  });

  const wheel = (s: BattleState, id: string) => { const k = s.sites!.find((x) => x.id === id)!; const L = s.units.find((u) => u.leader)!; place(s, L, k.x, k.y); return actAs(s, L, { type: 'stay' }); };

  it('05 without the raft: one wheel saves its district and wins', () => {
    for (const [w, north, south] of [['wheelN', true, false], ['wheelS', false, true]] as const) {
      const c = starters(); const s = ch2('05');
      wheel(s, w);
      expect(s.outcome).toBe('victory');
      commitCh2Victory(c, s);
      expect([!!c.flags.c2_north, !!c.flags.c2_south]).toEqual([north, south]);
      expect(c.storage.filter((x) => x === 'field_tonic').length).toBe(north ? 2 : 0);
      expect(c.flags.c2_temper).toBe(south ? 'ready' : undefined);
    }
  });

  it('05 with the raft: both banks by round 6 saves both and opens the footbridge', () => {
    const c = starters(); const s = ch2('05', { raft: true });
    s.round = 2; wheel(s, 'wheelN');
    expect(s.outcome).toBeNull();
    s.round = 5; wheel(s, 'wheelS');
    expect(s.outcome).toBe('victory');
    commitCh2Victory(c, s);
    expect(c.flags.c2_footbridge).toBe(true);
  });

  it('05 raft: one bank by the deadline saves that bank; explicit abandonment works; a timeout with none falls back', () => {
    const s = ch2('05', { raft: true });
    s.round = 3; wheel(s, 'wheelS');
    s.round = 6; endRound(s);
    expect(s.outcome).toBe('victory');
    expect(!!s.flags.wheelN).toBe(false);
    const a = ch2('05', { raft: true });
    a.round = 2; wheel(a, 'wheelN');
    abandonSecondBank(a);
    expect(a.outcome).toBe('victory');
    const t = ch2('05', { raft: true });
    t.round = 6; endRound(t);
    expect(t.outcome).toBeNull();
    expect(t.flags.raft).toBe(false);   // back to standard one-wheel rules, no dead end
    wheel(t, 'wheelS');
    expect(t.outcome).toBe('victory');
  });

  it('06: Olt marks the highest-HP ally row on odd rounds and floods it next round; valves weaken then stop it', () => {
    const s = ch2('06');
    for (const e of s.units) if (e.side === 'enemy' && e.id !== 'olt') { e.alive = false; }
    const allies = s.units.filter((u) => u.side === 'ally');
    s.round = 1; endRound(s);
    const row = s.flags.floodRow as number;
    expect(typeof row).toBe('number');
    expect(s.flags.floodDue).toBe(2);
    const onRow = allies.filter((u) => u.y === row);
    expect(onRow.length).toBeGreaterThan(0);
    const before = onRow.map((u) => u.hp);
    s.round = 2; endRound(s);
    onRow.forEach((u, i) => expect(u.hp).toBe(Math.max(0, before[i] - 4)));
    // one valve: 2 damage
    s.flags.valve1 = true; s.sites!.find((k) => k.id === 'valve1')!.done = true;
    s.round = 3; endRound(s);
    const row2 = s.flags.floodRow as number;
    const on2 = allies.filter((u) => u.alive && u.y === row2), b2 = on2.map((u) => u.hp);
    s.round = 4; endRound(s);
    on2.forEach((u, i) => expect(u.hp).toBe(Math.max(0, b2[i] - 2)));
    // both valves cancel a pending strike for good
    s.round = 5; endRound(s);
    const v2 = s.sites!.find((k) => k.id === 'valve2')!;
    const L = s.units.find((u) => u.leader && u.alive)!;
    place(s, L, v2.x, v2.y); actAs(s, L, { type: 'stay' });
    expect(s.flags.floodRow).toBeUndefined();
    const hp = allies.map((u) => u.hp);
    s.round = 6; endRound(s);
    expect(allies.map((u) => u.hp)).toEqual(hp);
  });
});

// ------------------------------------------------------------------ campaign
describe('travel, rewards, salvage and the forge', () => {
  it('order 01→06; contracts A after 02 and B after 04 stay open until 06 is entered', () => {
    const c = starters();
    expect(nextMandatory(c)).toBe('01');
    c.battlesWon.push('c2_01', 'c2_02');
    expect(contractOpen(c, 'A')).toBe(true); expect(contractOpen(c, 'B')).toBe(false);
    c.battlesWon.push('c2_03', 'c2_04');
    expect(contractOpen(c, 'B')).toBe(true);
    expect(nextMandatory(c)).toBe('05');
    c.flags.c2_entered06 = true;
    expect(contractOpen(c, 'A')).toBe(false);
  });

  it('25 gold per first win, 50 for 06, nothing on replay; commits never repeat', () => {
    const c = starters();
    expect(c2Reward(c, 'c2_02')).toBe(25);
    expect(c2Reward(c, 'c2_06')).toBe(50);
    const s = ch2('A'); s.outcome = 'victory';
    expect(commitCh2Victory(c, s).length).toBeGreaterThan(0);
    finishBattle(c, s, c2Reward(c, s.defId));
    const gold = c.gold, roster = c.roster.length;
    expect(c2Reward(c, 'c2_A')).toBe(0);
    expect(commitCh2Victory(c, s)).toEqual([]);
    expect([c.gold, c.roster.length]).toEqual([gold, roster]);
  });

  it('salvage: missed uniques after their encounter, first missed weapon free once, 40 gold after', () => {
    const c = starters();
    c.battlesWon.push('c2_01');
    const list = salvageList(c);
    expect(list.map((x) => x.item).sort()).toEqual(['reedbow', 'waders']);
    const bow = list.find((x) => x.item === 'reedbow')!, wad = list.find((x) => x.item === 'waders')!;
    expect(salvagePrice(c, bow)).toBe(0);
    expect(salvagePrice(c, wad)).toBe(40);
    c.gold = 0;
    expect(buySalvage(c, bow.flag)).toBeNull();
    expect(c.storage).toContain('reedbow');
    expect(buySalvage(c, bow.flag)).not.toBeNull(); // never twice
    c.battlesWon.push('c2_02');
    const next = salvageList(c).find((x) => ITEMS[x.item].kind === 'weapon')!;
    expect(salvagePrice(c, next)).toBe(40); // voucher spent
  });

  it('a missed contract goes to salvage once 06 is entered', () => {
    const c = starters();
    c.battlesWon.push('c2_01', 'c2_02');
    expect(salvageList(c).some((x) => x.map === 'A')).toBe(false);
    c.flags.c2_entered06 = true;
    expect(salvageList(c).some((x) => x.map === 'A')).toBe(true);
  });

  it('the forge temper is +1 ATK on one weapon, persisted by id, and never stacks', () => {
    const c = starters();
    c.flags.c2_temper = 'ready';
    const L = c.roster.find((u) => u.leader)!;
    const a0 = totalAtk(L);
    expect(temperWeapon(c, { unitId: L.id, slot: L.equipped })).toBeNull();
    expect(L.items[L.equipped]).toBe('bronze_sword+1');
    expect(totalAtk(L)).toBe(a0 + 1);
    expect(temperWeapon(c, { unitId: L.id, slot: L.equipped })).not.toBeNull();
    const s = ch2('05'); s.flags.wheelS = 1; s.outcome = 'victory';
    commitCh2Victory(c, s); // a replay of 05 can't hand out a second temper
    expect(c.flags.c2_temper).toBe('bronze_sword+1');
  });
});

// ------------------------------------------------------------------ banter
describe("Lucifer's banter limits", () => {
  const keys = Object.keys(LINES).filter((k) => !k.startsWith('equip.'));
  it('one per round, three per encounter, once per save, suppressed after a death and the next round', () => {
    const c = newCampaign('Ada', 'female');
    const b = c.banter;
    const enc = newEncounter();
    const ctx = (round: number) => ({ inBattle: true, round, enc, enabled: true });
    expect(pick(b, [{ key: keys[0] }], ctx(1))).toBe(keys[0]);
    expect(pick(b, [{ key: keys[1] }], ctx(1))).toBeNull();          // same round
    expect(pick(b, [{ key: keys[0] }], ctx(2))).toBeNull();          // already used this save
    expect(pick(b, [{ key: '_death' }, { key: keys[1] }], ctx(2))).toBeNull(); // a death this round
    expect(pick(b, [{ key: keys[1] }], ctx(3))).toBeNull();          // ...and the next
    expect(pick(b, [{ key: keys[1] }], ctx(4))).toBe(keys[1]);
    expect(pick(b, [{ key: keys[2] }], ctx(5))).toBe(keys[2]);
    expect(pick(b, [{ key: keys[3] }], ctx(6))).toBeNull();          // three per encounter
    expect(b.history.map((h) => h.key)).toEqual([keys[0], keys[1], keys[2]]);
  });

  it('off switch, danger confirmations, and one line between camp visits in the hub', () => {
    const c = newCampaign('Ada', 'female');
    const b = c.banter;
    expect(pick(b, [{ key: keys[0] }], { inBattle: true, round: 1, enc: newEncounter(), enabled: false })).toBeNull();
    expect(pick(b, [{ key: keys[0] }], { inBattle: true, round: 1, enc: newEncounter(), enabled: true, blocked: true })).toBeNull();
    const hub = { inBattle: false, round: 0, enc: newEncounter(), enabled: true };
    expect(pick(b, [{ key: keys[0] }], hub)).toBe(keys[0]);
    expect(pick(b, [{ key: keys[1] }], hub)).toBeNull();
    b.sinceCamp = 0;
    expect(pick(b, [{ key: keys[1] }], hub)).toBe(keys[1]);
  });
});

// ------------------------------------------------------------------ saves
describe('Chapter 1 saves upgrade safely', () => {
  it('a finished Chapter 1 save keeps every unit, item and the gold, gains accessory slots and banter state', () => {
    const f = migrate(structuredClone(doneSave));
    expect(f.schema).toBe(SCHEMA);
    const c = f.campaign as Campaign;
    expect(c.gold).toBe(122);
    expect(c.roster.map((u) => u.id)).toEqual(['lead', 'nera', 'orren', 'sela', 'brann', 'ivo']);
    expect(c.roster[0].items).toEqual(['bronze_sword', 'retreat_horn']);
    expect(c.roster.every((u) => u.accessory === -1)).toBe(true);
    expect(c.banter.used).toEqual([]);
  });

  it('a mid-turn Chapter 1 battle resumes exactly (pending move, chest) and a backup of the old file is kept', async () => {
    const be = memoryBackend();
    be.data.set('slot2', structuredClone(midSave));
    const store = new SaveStore(be);
    const f = (await store.load('slot2'))!;
    expect(await store.backup('slot2', 1)).toEqual(midSave);
    expect(f.resume.kind).toBe('battle');
    const s = (f.resume as { battle: BattleState }).battle;
    expect(s.pending).toMatchObject({ id: 'nera', moved: true, startEquip: 0 });
    expect(s.sites).toEqual([{ id: 'chest_b2_ford', kind: 'chest', x: 12, y: 10, label: 'Open chest', item: 'yew_bow', flag: 'chest_b2_ford' }]);
    expect(s.flags['chest:chest_b2_ford']).toBeUndefined();
    expect(current(s)!.id).toBe('nera');
    // the resumed battle plays on
    act(s, { type: 'stay' });
    expect(beginTurn(s).length).toBeGreaterThan(0);
  });

  it('JSON round-trips mid-encounter never repeat damage, loot or payouts', () => {
    const c = starters();
    let s = ch2('06');
    for (const e of s.units) if (e.side === 'enemy' && e.id !== 'olt') e.alive = false;
    s.round = 1; endRound(s);
    s = JSON.parse(JSON.stringify(s));
    const hp = s.units.map((u) => u.hp);
    s = JSON.parse(JSON.stringify(s)); // reload again while the strike is marked
    expect(s.units.map((u) => u.hp)).toEqual(hp);
    expect(s.flags.floodDue).toBe(2);
    s.outcome = 'victory';
    commitCh2Victory(c, s);
    const snap = JSON.stringify(c);
    commitCh2Victory(JSON.parse(snap), s);
    expect(commitCh2Victory(c, s)).toEqual([]);
  });
});
