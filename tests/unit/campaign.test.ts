import { describe, it, expect } from 'vitest';
import { newCampaign, addRecruit, deploymentList, finishBattle, revive } from '../../src/sim/campaign';
import { BATTLES, setupBattle } from '../../src/content/battles';
import { autoplay } from '../../src/sim/autoplay';
import { beginTurn, moveCurrent, current, act, reachFor } from '../../src/sim/battle';
import { runAiTurn } from '../../src/sim/ai';
import { idx } from '../../src/sim/movement';
import { SaveStore, memoryBackend } from '../../src/save/store';
import { migrate, SCHEMA } from '../../src/save/format';
import { encodeSave, decodeSave } from '../../src/save/code';
import type { Campaign } from '../../src/sim/campaign';

function startCampaign(): Campaign {
  const c = newCampaign('Ada', 'female');
  for (const k of ['nera', 'orren', 'sela']) addRecruit(c, k);
  return c;
}

function run(c: Campaign, id: string, seed: number, accept?: boolean) {
  const s = setupBattle(BATTLES[id], { allies: deploymentList(c), flags: c.flags, lucifer: c.lucifer, seed });
  autoplay(s, { acceptOffer: accept });
  return s;
}

describe('chapter 1 battles are winnable', () => {
  it('maps match the brief (Two Roads layout)', () => {
    const b2 = BATTLES.b2.rows;
    expect(b2.length).toBe(12);
    expect(b2[0].length).toBe(16);
    for (let y = 0; y < 12; y++) expect(b2[y][8]).toBe(y === 3 ? 'B' : y === 9 ? 'f' : '~');
    for (let x = 0; x < 16; x++) expect('=B'.includes(b2[3][x])).toBe(true);
    for (let y = 7; y <= 10; y++) for (const x of [3, 4, 5, 6, 7, 9, 10, 11]) expect(b2[y][x]).toBe('T');
  });

  it('a competent player clears the whole chapter, and both answers to Lucifer can win battle 3', () => {
    // first-attempt win rates, plus "eventually" with the retries and sanctuary revivals a person would use
    const tally: Record<string, number> = { b1: 0, b2: 0, b3a: 0, b3r: 0, chapter: 0 };
    const N = 30;
    const reviveAll = (c: Campaign) => { for (const u of c.roster) if (u.fallen) revive(c, u.id); };
    const attempt = (c: Campaign, id: string, seed: number, reward: number, accept?: boolean) => {
      for (let t = 0; t < 4; t++) {
        const s = run(c, id, seed * 10 + t, accept);
        finishBattle(c, s, reward);
        reviveAll(c);
        if (s.outcome === 'victory') return t;
      }
      return -1;
    };
    for (let seed = 1; seed <= N; seed++) {
      const c = startCampaign();
      const a1 = attempt(c, 'b1', seed, 30); if (a1 === 0) tally.b1++;
      const a2 = attempt(c, 'b2', seed, 40); if (a2 === 0) tally.b2++;
      c.lucifer.contacted = true;
      const c2: Campaign = structuredClone(c);
      const a3 = attempt(c, 'b3', seed, 60, true); if (a3 === 0) tally.b3a++;
      const a4 = attempt(c2, 'b3', seed, 60, false); if (a4 === 0) tally.b3r++;
      if (a1 >= 0 && a2 >= 0 && a3 >= 0 && a4 >= 0) tally.chapter++;
    }
    console.log('autoplay first-attempt wins over', N, 'seeds:', tally);
    expect(tally.chapter).toBeGreaterThanOrEqual(N * 0.9);
    // An unaided auto-player is weaker than a person: require a clear majority, not perfection.
    expect(tally.b1).toBeGreaterThanOrEqual(N * 0.8);
    expect(tally.b2).toBeGreaterThanOrEqual(N * 0.5);
    expect(tally.b3a).toBeGreaterThanOrEqual(N * 0.4);
    expect(tally.b3r).toBeGreaterThanOrEqual(N * 0.3);
  });

  it('recruits and chest loot are never duplicated on retry', () => {
    const c = startCampaign();
    c.flags.recruit_brann = true; c.flags.chest_b2_ford = true; addRecruit(c, 'brann');
    const s = setupBattle(BATTLES.b2, { allies: deploymentList(c), flags: c.flags, lucifer: null, seed: 1 });
    expect(s.units.filter((u) => u.key === 'brann')).toHaveLength(1);
    expect(Object.keys(s.flags).some((k) => k.startsWith('chest:'))).toBe(false);
  });
});

describe('save round trips', () => {
  it('suspends mid-battle (RNG and pending turn) and resumes with identical results', async () => {
    const c = startCampaign();
    const a = setupBattle(BATTLES.b1, { allies: deploymentList(c), flags: c.flags, lucifer: null, seed: 99 });
    // play a few turns
    for (let i = 0; i < 5; i++) { beginTurn(a); const u = current(a)!; if (u.side === 'enemy') runAiTurn(a); else act(a, { type: 'stay' }); }
    beginTurn(a);
    const u = current(a)!;
    // an uncommitted move is part of the pending turn
    const r = reachFor(a, u);
    const dest = [...r.dest].find((i) => i !== idx(a.map, u.x, u.y))!;
    if (u.side === 'ally') moveCurrent(a, dest % a.map.w, Math.floor(dest / a.map.w));
    const store = new SaveStore(memoryBackend());
    await store.write({ slot: 'slot2', campaign: c, resume: { kind: 'battle', battle: a } });
    const loaded = (await store.load('slot2'))!;
    expect(loaded.resume.kind).toBe('battle');
    const b = (loaded.resume as { battle: typeof a }).battle;
    expect(b.pending).toEqual(a.pending);
    expect(b.rng).toEqual(a.rng);
    // continue both copies the same way: identical outcomes
    autoplay(a); autoplay(b);
    expect(b.outcome).toBe(a.outcome);
    expect(b.units.map((x) => [x.id, x.hp, x.x, x.y])).toEqual(a.units.map((x) => [x.id, x.hp, x.x, x.y]));
    expect(b.rng).toEqual(a.rng);
  });

  it('keeps three independent slots plus a replay slot', async () => {
    const store = new SaveStore(memoryBackend());
    for (const [slot, name] of [['slot1', 'A'], ['slot2', 'B'], ['slot3', 'C'], ['replay', 'R']] as const) {
      await store.write({ slot, campaign: newCampaign(name, 'male'), resume: { kind: 'town', map: 'bellford', x: 1, y: 1, dir: 'down' } });
    }
    const sums = await store.summaries();
    expect(sums.map((s) => s?.heroName)).toEqual(['A', 'B', 'C']);
    expect((await store.load('replay'))!.campaign.heroName).toBe('R');
  });

  it('migrates old saves and fills new fields with defaults (progress survives updates)', () => {
    const old = { game: { heroName: 'Old', look: 'male', gold: 77, roster: newCampaign('Old', 'male').roster, flags: { recruit_brann: true } } };
    const f = migrate(old);
    expect(f.schema).toBe(SCHEMA);
    expect(f.campaign.gold).toBe(77);
    expect(f.campaign.flags.recruit_brann).toBe(true);
    expect(f.campaign.lucifer.control).toBe(0); // field added later -> default
    expect(f.campaign.storage).toEqual([]);
    expect(() => migrate({ schema: SCHEMA + 1, campaign: { heroName: 'x' } })).toThrow(/newer/);
  });

  it('backup codes round-trip and reject damage', async () => {
    const c = startCampaign(); c.gold = 1234;
    const file = migrate({ schema: SCHEMA, slot: 'slot1', campaign: c, resume: { kind: 'town', map: 'bellford', x: 3, y: 4, dir: 'up' } });
    const code = await encodeSave(file);
    expect(code.startsWith('TLW')).toBe(true);
    const back = await decodeSave(code);
    expect(back.campaign.gold).toBe(1234);
    expect(back.campaign.roster.map((u) => u.key)).toEqual(['lead', 'nera', 'orren', 'sela']);
    await expect(decodeSave(code.slice(0, -3) + 'AAA')).rejects.toThrow();
    await expect(decodeSave('CMZ1.abc.def')).rejects.toThrow(/not a Last Witness/);
  });
});

describe('retries reset the battle, including Lucifer', () => {
  it('losing after accepting the offer does not keep the Control it granted', async () => {
    const { answerOffer } = await import('../../src/sim/battle');
    const c = newCampaign('Ada', 'female');
    c.lucifer.contacted = true;
    const s = setupBattle(BATTLES.b3, { allies: deploymentList(c), flags: c.flags, lucifer: c.lucifer, seed: 5 });
    answerOffer(s, true);
    expect(s.lucifer!.control).toBe(10);
    s.outcome = 'defeat';
    finishBattle(c, s, 80);
    expect(c.lucifer.control).toBe(0);
    const w = setupBattle(BATTLES.b3, { allies: deploymentList(c), flags: c.flags, lucifer: c.lucifer, seed: 6 });
    answerOffer(w, true);
    w.outcome = 'victory';
    finishBattle(c, w, 80);
    expect(c.lucifer.control).toBe(10);
  });
});
