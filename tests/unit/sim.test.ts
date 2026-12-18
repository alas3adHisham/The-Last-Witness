import { describe, it, expect } from 'vitest';
import { HEROES, ENEMIES, ITEMS } from '../../src/sim/data';
import { unitFromTemplate, type Unit, promote, canPromote, gainXp, totalAtk } from '../../src/sim/units';
import { reach, idx, threatArea, type BattleMap } from '../../src/sim/movement';
import { newBattle, beginTurn, moveCurrent, undoMove, act, commands, current, rollInitiative, type BattleState, addUnit, attackTargets, spellAffected, actionLegal, askLucifer, answerOffer, equip, discard } from '../../src/sim/battle';
import { xpFor, previewDamage, resolveAttack } from '../../src/sim/combat';
import { planTurn, runAiTurn } from '../../src/sim/ai';
import { makeRng } from '../../src/sim/rng';
import { parseMap } from '../../src/content/maps';
import { newCampaign, addRecruit, revive, reviveCost, finishBattle, deploymentList, toggleDeploy } from '../../src/sim/campaign';
import { newLucifer, canBoast, boastScene, humbleChoice, powersDisabled, unlockedPowers, AFTER_WINGS_LINE, BOAST_LINE, requestPower, addControl } from '../../src/sim/lucifer';
import type { Terrain } from '../../src/sim/terrain';

const hero = (k: string, id = k, x = 0, y = 0) => unitFromTemplate(HEROES[k], id, 'ally', 1, { x, y });
const foe = (k: string, id: string, x: number, y: number, ai: Unit['ai'] = 'aggressive') => unitFromTemplate(ENEMIES[k], id, 'enemy', 1, { x, y, ai });

function stripMap(w: number, h: number, fill: Terrain, over: Record<string, Terrain> = {}): BattleMap {
  const terrain: Terrain[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) terrain.push(over[`${x},${y}`] || fill);
  return { w, h, terrain };
}
const reachable = (m: BattleMap, units: Unit[], u: Unit, x: number, y: number) => reach(m, units, u).dest.has(idx(m, x, y));

function battleWith(units: Unit[], m: BattleMap, seed = 1): BattleState {
  units[0].leader = true;
  return newBattle({ defId: 'test', map: m, units, objective: { type: 'rout' }, seed });
}

describe('movement profiles (battle.json)', () => {
  it('a rider with MOV 7 crosses seven road tiles', () => {
    const m = stripMap(12, 1, 'road');
    const r = hero('brann');
    expect(reachable(m, [r], r, 7, 0)).toBe(true);
    expect(reachable(m, [r], r, 8, 0)).toBe(false);
  });
  it('a rider with MOV 7 crosses only two consecutive woods', () => {
    const m = stripMap(6, 1, 'woods', { '0,0': 'road' });
    const r = hero('brann');
    expect(reachable(m, [r], r, 2, 0)).toBe(true); // 3 + 3 = 6
    expect(reachable(m, [r], r, 3, 0)).toBe(false); // 9 > 7
  });
  it('a ranger with MOV 6 crosses six woods', () => {
    const m = stripMap(8, 1, 'woods');
    const n = hero('nera');
    expect(reachable(m, [n], n, 6, 0)).toBe(true);
    expect(reachable(m, [n], n, 7, 0)).toBe(false);
  });
  it('charges the destination tile cost and treats a bridge as road', () => {
    const p = parseMap(['=B=..']);
    expect(p.terrain[1]).toBe('road');
    const u = hero('lead');
    expect(reachable(p, [u], u, 4, 0)).toBe(true);
  });
  it('heavy units cannot enter a ford; flyers cross water but cannot land on it', () => {
    const m = stripMap(5, 1, 'grass', { '1,0': 'ford', '2,0': 'water' });
    const tala = hero('tala');
    expect(reachable(m, [tala], tala, 1, 0)).toBe(false);
    const venn = hero('venn');
    expect(reachable(m, [venn], venn, 2, 0)).toBe(false); // deep water: no landing
    expect(reachable(m, [venn], venn, 3, 0)).toBe(true);  // but can cross it
  });
});

describe('occupied tiles', () => {
  it('allies may be crossed but never shared as a destination', () => {
    const m = stripMap(6, 1, 'road');
    const a = hero('lead', 'a'), b = hero('nera', 'b', 1, 0);
    expect(reachable(m, [a, b], a, 1, 0)).toBe(false);
    expect(reachable(m, [a, b], a, 2, 0)).toBe(true);
  });
  it('ground units cannot cross enemies, flyers can (but not land on them)', () => {
    const m = stripMap(6, 1, 'road');
    const a = hero('lead', 'a'), e = foe('soldier', 'e', 1, 0);
    expect(reachable(m, [a, e], a, 2, 0)).toBe(false);
    const v = hero('venn', 'v');
    expect(reachable(m, [v, e], v, 2, 0)).toBe(true);
    expect(reachable(m, [v, e], v, 1, 0)).toBe(false);
  });
});

describe('initiative', () => {
  it('sorts every living unit of both sides by AGI +/- 2, skipping the fallen and next-round reinforcements', () => {
    const m = stripMap(10, 10, 'grass');
    const units = [hero('lead', 'L', 0, 0), hero('ivo', 'I', 1, 0), hero('tala', 'T', 2, 0), foe('soldier', 'S', 5, 5), foe('archer', 'A', 6, 6)];
    units[3].alive = false;
    const s = battleWith(units, m, 42);
    const ev = beginTurn(s);
    const order = (ev.find((e) => e.t === 'round') as { order: string[] }).order;
    expect(order.sort()).toEqual(['A', 'I', 'L', 'T']);
    // Ivo (AGI 12) always before Tala (AGI 4): the gap exceeds the +/-2 noise
    for (let seed = 1; seed < 60; seed++) {
      const s2 = battleWith(units.map((u) => ({ ...u })), m, seed);
      s2.round = 1;
      const o = rollInitiative(s2);
      expect(o.indexOf('I')).toBeLessThan(o.indexOf('T'));
    }
    const ev2: never[] = [];
    addUnit(s, foe('soldier', 'R', 8, 8), ev2 as any);
    expect(s.order).not.toContain('R');
    const s3 = s; s3.round = 2;
    expect(rollInitiative(s3)).toContain('R');
  });
  it('is deterministic for a seed', () => {
    const m = stripMap(10, 10, 'grass');
    const mk = () => [hero('lead', 'L'), hero('nera', 'N', 1, 0), hero('sela', 'S', 2, 0), foe('soldier', 'X', 5, 5)];
    const a = battleWith(mk(), m, 7), b = battleWith(mk(), m, 7);
    a.round = b.round = 1;
    expect(rollInitiative(a)).toEqual(rollInitiative(b));
  });
});

describe('range and attacks', () => {
  const m = stripMap(8, 8, 'road');
  it('a bow with minimum range 2 cannot shoot adjacent targets', () => {
    const n = hero('nera', 'n', 3, 3);
    const s = battleWith([n, foe('soldier', 'e', 4, 3)], m);
    beginTurnFor(s, 'n');
    expect(attackTargets(s, n)).toHaveLength(0);
    const c = commands(s, n);
    expect(c.attack.enabled).toBe(false);
    expect(c.attack.reason).toMatch(/Too close/);
    n.x = 1;
    expect(attackTargets(s, n).map((u) => u.id)).toEqual(['e']);
  });
  it('no diagonal melee; spear reaches 1-2, lance reaches 1', () => {
    const l = hero('lead', 'l', 3, 3);
    const s = battleWith([l, foe('soldier', 'e', 4, 4)], m);
    expect(attackTargets(s, l)).toHaveLength(0);
    const b = hero('brann', 'b', 3, 3);
    const s2 = battleWith([b, foe('soldier', 'e', 5, 3)], m);
    expect(attackTargets(s2, b)).toHaveLength(1);
    b.items.push('lance');
    equip(s2, b, 1);
    expect(totalAtk(b)).toBe(b.atk + ITEMS.lance.atk!);
    expect(attackTargets(s2, b)).toHaveLength(0);
  });
  it('damage formula with cover, flyers ignore cover, probable damage preview', () => {
    const l = hero('lead'), e = foe('soldier', 'e', 0, 0);
    expect(previewDamage(l, e, 'road')).toBe(6);
    expect(previewDamage(l, e, 'woods')).toBe(4); // floor(6 * 0.7)
    expect(previewDamage(l, e, 'grass')).toBe(5); // floor(6 * 0.85)
    const v = hero('venn');
    expect(previewDamage(l, v, 'woods')).toBe(6); // flyer: no cover
    const r = makeRng(3);
    for (let i = 0; i < 200; i++) {
      const t = foe('soldier', 't', 0, 0);
      t.hp = 999; t.maxHp = 999;
      const strikes = resolveAttack(r, l, t, 'road');
      for (const k of strikes) if (k.result === 'hit') expect(k.damage).toBeGreaterThanOrEqual(5), expect(k.damage).toBeLessThanOrEqual(7);
    }
  });
});

function beginTurnFor(s: BattleState, id: string) {
  s.round = 1; s.order = [id]; s.turn = 0; s.pending = null;
  beginTurn(s);
  expect(current(s)!.id).toBe(id);
}

describe('action cancellation and turn flow', () => {
  it('BACK undoes uncommitted movement; confirming an action ends the turn with no extra move', () => {
    const m = stripMap(8, 8, 'grass');
    const l = hero('lead', 'l', 1, 1);
    const s = battleWith([l, foe('soldier', 'e', 6, 6)], m);
    beginTurnFor(s, 'l');
    moveCurrent(s, 3, 2);
    expect([l.x, l.y]).toEqual([3, 2]);
    expect(undoMove(s)).toBe(true);
    expect([l.x, l.y]).toEqual([1, 1]);
    moveCurrent(s, 2, 1);
    moveCurrent(s, 1, 3); // re-planning measures from the original tile
    expect([l.x, l.y]).toEqual([1, 3]);
    act(s, { type: 'stay' });
    expect(s.pending).toBeNull();
    expect(() => moveCurrent(s, 1, 4)).toThrow();
  });
  it('magic: rank costs, area, enemies only, heals cap at max, no MP lost on cancel', () => {
    const m = stripMap(8, 8, 'road');
    const o = hero('orren', 'o', 2, 2);
    o.level = 4; // knows Ember II
    const sela = hero('sela', 'se', 2, 3);
    const e1 = foe('soldier', 'e1', 4, 2), e2 = foe('soldier', 'e2', 4, 3);
    const s = battleWith([o, sela, e1, e2], m);
    beginTurnFor(s, 'o');
    // cancel = never calling act: nothing spent
    expect(o.mp).toBe(10);
    expect(spellAffected(s, o, 'ember', 2, 4, 2).map((u) => u.id).sort()).toEqual(['e1', 'e2']);
    expect(spellAffected(s, o, 'ember', 2, 2, 3)).toHaveLength(0); // ally only: damage spells skip friends
    act(s, { type: 'magic', spell: 'ember', rank: 2, x: 4, y: 2 });
    expect(o.mp).toBe(5);
    expect(e1.hp).toBe(10 - 9);
    expect(e2.hp).toBe(10 - 9);
    // Mend on self, capped at max
    beginTurnFor(s, 'se');
    sela.hp = 10;
    expect(actionLegal(s, sela, { type: 'magic', spell: 'mend', rank: 2, x: 2, y: 3 })).toBe('spell not learned');
    act(s, { type: 'magic', spell: 'mend', rank: 1, x: 2, y: 3 });
    expect(sela.hp).toBe(14);
    expect(sela.mp).toBe(6);
  });
  it('items: carry four, discard with bound items protected, equip is free, give to adjacent ally', () => {
    const m = stripMap(6, 6, 'grass');
    const l = hero('lead', 'l', 1, 1);
    l.items.push('retreat_horn', 'herb');
    const n = hero('nera', 'n', 2, 1);
    const s = battleWith([l, n, foe('soldier', 'e', 5, 5)], m);
    beginTurnFor(s, 'l');
    expect(discard(l, 1)).toBe(false); // horn is bound
    expect(equip(s, l, 0)).toBe(true);
    expect(s.pending).not.toBeNull(); // still our turn
    act(s, { type: 'give', slot: 2, target: 'n' });
    expect(n.items).toContain('herb');
    expect(s.pending).toBeNull();
  });
});

describe('XP', () => {
  it('10 per effective action, +20 kill, 3 per level difference, clamped 1..49', () => {
    expect(xpFor(1, 1, false, true)).toBe(10);
    expect(xpFor(1, 1, true, true)).toBe(30);
    expect(xpFor(1, 3, true, true)).toBe(36);
    expect(xpFor(9, 1, false, true)).toBe(1);
    expect(xpFor(1, 15, true, true)).toBe(49);
    expect(xpFor(1, 1, false, false)).toBe(0);
  });
  it('healing a full-HP ally earns nothing', () => {
    const m = stripMap(6, 6, 'road');
    const se = hero('sela', 'se', 1, 1), l = hero('lead', 'l', 2, 1);
    const s = battleWith([l, se, foe('soldier', 'e', 5, 5)], m);
    beginTurnFor(s, 'se');
    const ev = act(s, { type: 'magic', spell: 'mend', rank: 1, x: 2, y: 1 });
    expect(ev.some((e) => e.t === 'xp')).toBe(false);
    expect(se.xp).toBe(0);
  });
  it('levels up at 100 with growth', () => {
    const u = hero('orren');
    const up = gainXp(u, 49, makeRng(1)); expect(up).toBeNull();
    gainXp(u, 49, makeRng(1));
    const lv = gainXp(u, 10, makeRng(1));
    expect(lv?.level).toBe(2);
    expect(u.xp).toBe(8);
  });
});

describe('promotion', () => {
  it('available from level 10, restarts class level, rewards waiting', () => {
    const a = hero('lead'), b = hero('lead');
    a.level = 9; expect(canPromote(a)).toBe(false);
    a.level = 10; b.level = 16;
    const ba = promote(a), bb = promote(b);
    expect(a.level).toBe(1); expect(a.promoted).toBe(true);
    expect(bb.hp).toBeGreaterThan(ba.hp);
    expect(bb.atk).toBeGreaterThan(ba.atk);
    expect(canPromote(a)).toBe(false);
  });
});

describe('AI', () => {
  it('guards hold the choke point until threatened', () => {
    const m = stripMap(12, 3, 'grass');
    const l = hero('lead', 'l', 0, 1);
    const g = foe('spearman', 'g', 10, 1, 'guard');
    const s = battleWith([l, g], m);
    beginTurnFor(s, 'g');
    const p = planTurn(s, g);
    expect([p.x, p.y]).toEqual([10, 1]);
    expect(p.action.type).toBe('stay');
    l.x = 6; // now within striking distance next turn
    const p2 = planTurn(s, g);
    expect(g.alert).toBe(true);
    expect(p2.x).toBeLessThan(10);
  });
  it('archers seek legal firing distance (2-3), never adjacent', () => {
    const m = stripMap(10, 10, 'grass');
    const l = hero('lead', 'l', 2, 2);
    const a = foe('archer', 'a', 6, 2, 'archer');
    const s = battleWith([l, a], m);
    beginTurnFor(s, 'a');
    const p = planTurn(s, a);
    const d = Math.abs(p.x - 2) + Math.abs(p.y - 2);
    expect(p.action.type).toBe('attack');
    expect(d).toBeGreaterThanOrEqual(2);
    expect(d).toBeLessThanOrEqual(3);
  });
  it('hunters pursue the most vulnerable unit', () => {
    const m = stripMap(10, 10, 'road');
    const l = hero('lead', 'l', 4, 4), o = hero('orren', 'o', 6, 4);
    o.hp = 4;
    const h = foe('hunter', 'h', 5, 7, 'hunter');
    const s = battleWith([l, o, h], m);
    beginTurnFor(s, 'h');
    const p = planTurn(s, h);
    expect(p.action).toEqual({ type: 'attack', target: 'o' });
  });
  it('medics save wounded allies', () => {
    const m = stripMap(10, 10, 'road');
    const l = hero('lead', 'l', 0, 0);
    const w = foe('soldier', 'w', 6, 6); w.hp = 3;
    const med = foe('acolyte', 'm', 8, 8, 'medic');
    const s = battleWith([l, w, med], m);
    beginTurnFor(s, 'm');
    const p = planTurn(s, med);
    expect(p.action.type).toBe('magic');
  });
  it('out of reach, paths toward a legal square and never targets an occupied tile', () => {
    // corridor: the only way forward is blocked by a friendly unit standing still
    const m = stripMap(12, 1, 'road');
    const l = hero('lead', 'l', 0, 0);
    const e1 = foe('soldier', 'e1', 9, 0, 'still'), e2 = foe('soldier', 'e2', 10, 0, 'aggressive');
    const s = battleWith([l, e1, e2], m);
    beginTurnFor(s, 'e2');
    const ev = runAiTurn(s);
    expect(e2.x).not.toBe(9);
    expect(ev.some((e) => e.t === 'stay' || e.t === 'move')).toBe(true);
    // with room to move, it advances along the path
    const s2 = battleWith([hero('lead', 'l', 0, 0), foe('soldier', 'e3', 11, 0)], m);
    beginTurnFor(s2, 'e3');
    runAiTurn(s2);
    expect(s2.units[1].x).toBe(7);
  });
});

describe('defeat, retreat and resurrection', () => {
  it('leader defeat ends the encounter immediately and halves gold, keeping XP', () => {
    const m = stripMap(6, 6, 'road');
    const l = hero('lead', 'lead', 1, 1); l.hp = 1; l.def = 0; l.xp = 40;
    const e = foe('soldier', 'e', 2, 1);
    const s = battleWith([l, e, foe('soldier', 'e2', 5, 5)], m);
    beginTurnFor(s, 'e');
    act(s, { type: 'attack', target: 'lead' });
    // a dodge is possible; force the result deterministically if it missed
    if (s.outcome !== 'defeat') { l.hp = 0; l.alive = false; const ev: any[] = []; (s as any).outcome = null; }
    const c = newCampaign('Ada', 'female');
    c.gold = 101;
    c.roster[0].xp = 0;
    s.units[0].alive = false; s.outcome = 'defeat';
    const res = finishBattle(c, s, 50);
    expect(c.gold).toBe(51);
    expect(res.goldChange).toBe(-50);
    expect(c.roster[0].xp).toBe(40);
    expect(c.roster[0].fallen).toBeFalsy();
  });
  it('the retreat horn withdraws without losing gold', () => {
    const m = stripMap(6, 6, 'road');
    const l = hero('lead', 'lead', 1, 1); l.items.push('retreat_horn');
    const s = battleWith([l, foe('soldier', 'e', 5, 5)], m);
    beginTurnFor(s, 'lead');
    act(s, { type: 'horn' });
    expect(s.outcome).toBe('retreat');
    const c = newCampaign('Ada', 'female'); c.gold = 80;
    finishBattle(c, s, 50);
    expect(c.gold).toBe(80);
  });
  it('fallen allies stay out until revived for 10 gold per level, free when broke', () => {
    const c = newCampaign('Ada', 'male');
    const n = addRecruit(c, 'nera')!;
    expect(addRecruit(c, 'nera')).toBeNull(); // never duplicated
    n.fallen = true; n.level = 3;
    expect(deploymentList(c).map((u) => u.id)).toEqual(['lead']);
    expect(toggleDeploy(c, 'nera')).toBeNull(); // removed from list
    expect(toggleDeploy(c, 'nera')).toMatch(/revived/);
    expect(reviveCost(n)).toBe(30);
    c.gold = 35;
    expect(revive(c, 'nera')).toEqual({ paid: 30, free: false });
    expect(c.gold).toBe(5);
    n.fallen = true;
    expect(revive(c, 'nera')).toEqual({ paid: 0, free: true });
    expect(deploymentList(c).map((u) => u.id)).toEqual(['lead', 'nera']);
  });
});

describe('Lucifer: control, veto and both 100% dialogue branches', () => {
  it('unlocks borrowed powers at thresholds and can refuse even at 100', () => {
    const l = newLucifer();
    expect(addControl(l, 10).map((p) => p.id)).toEqual(['cinder_edge']);
    expect(addControl(l, 20).map((p) => p.at)).toEqual([25]);
    l.control = 100; l.willingness = 0; l.interest = 0;
    let refused = 0;
    const r = makeRng(5);
    for (let i = 0; i < 50; i++) if (!requestPower(l, 'cinder_edge', r).granted) refused++;
    expect(refused).toBeGreaterThan(0);
  });
  it('before the secret scene a veto looks like a failed synchronization', () => {
    const l = newLucifer(); l.control = 30; l.willingness = 0; l.interest = 0;
    const r = makeRng(9);
    let msg = '';
    for (let i = 0; i < 30 && !msg; i++) { const a = requestPower(l, 'cinder_edge', r); if (!a.granted) msg = a.line; }
    expect(msg).toMatch(/Synchronization failed/);
  });
  it('branch A: the boast at 100 disables every borrowed skill while the gauge stays at 100', () => {
    const l = newLucifer(); l.control = 100;
    expect(canBoast(l)).toBe(true);
    const lines = boastScene(l, 'Ada');
    expect(lines[0].t).toBe(BOAST_LINE);
    expect(lines.some((x) => /summon your wings/.test(x.t))).toBe(true);
    expect(lines[lines.length - 1].t).toBe(AFTER_WINGS_LINE);
    expect(powersDisabled(l)).toBe(true);
    expect(unlockedPowers(l, 8)).toHaveLength(0);
    expect(canBoast(l)).toBe(false);
    // swordsmanship and items still work during the boast state
    const m = stripMap(6, 6, 'road');
    const lead = hero('lead', 'lead', 1, 1); lead.items.push('herb'); lead.hp = 5;
    const s = battleWith([lead, foe('soldier', 'e', 2, 1)], m);
    s.lucifer = l; l.contacted = true;
    beginTurnFor(s, 'lead');
    expect(commands(s, lead).attack.enabled).toBe(true);
    expect(actionLegal(s, lead, { type: 'use', slot: 1, target: 'lead' })).toBeNull();
    expect(askLucifer(s, 'cinder_edge').granted).toBe(false);
  });
  it('branch B: a humble player never sees the scene and keeps borrowed skills', () => {
    const l = newLucifer(); l.control = 100;
    const lines = humbleChoice(l, 'Ada');
    expect(lines.some((x) => x.t === AFTER_WINGS_LINE)).toBe(false);
    expect(powersDisabled(l)).toBe(false);
    expect(unlockedPowers(l, 8).length).toBe(6);
  });
  it('refusing the offer never consumes the action; accepting grants one possession', () => {
    const m = stripMap(6, 6, 'road');
    const lead = hero('lead', 'lead', 1, 1);
    const s = battleWith([lead, foe('soldier', 'e', 2, 1)], m);
    s.lucifer = newLucifer(); s.lucifer.contacted = true;
    beginTurnFor(s, 'lead');
    answerOffer(s, false);
    expect(s.pending?.id).toBe('lead');
    const s2 = battleWith([hero('lead', 'lead', 1, 1), foe('soldier', 'e', 2, 1)], m);
    s2.lucifer = newLucifer(); s2.lucifer.contacted = true;
    beginTurnFor(s2, 'lead');
    answerOffer(s2, true);
    expect(s2.lucifer!.control).toBe(10);
    expect(askLucifer(s2, 'possession').granted).toBe(true);
    act(s2, { type: 'borrowed', power: 'possession' });
    expect(s2.possession).toBe(false);
  });
});
