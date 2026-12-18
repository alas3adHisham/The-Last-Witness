import { describe, it, expect } from 'vitest';
import { newCampaign, addRecruit, deploymentList, finishBattle, revive, type Campaign } from '../../src/sim/campaign';
import { BATTLES, setupBattle } from '../../src/content/battles';
import { autoplay, type AutoOpts } from '../../src/sim/autoplay';
import { c2Reward, commitCh2Victory } from '../../src/sim/chapter2';
import { migrate } from '../../src/save/format';
import done from '../fixtures/ch1_done.json';

/** The four original heroes exactly as a finished Chapter 1 save left them (no Brann, no Ivo). */
function starters(look: 'female' | 'male' = 'female'): Campaign {
  const c = migrate(structuredClone(done) as never).campaign as Campaign;
  c.look = look;
  c.deploy = ['nera', 'orren', 'sela'];
  c.chapter = 2; c.step = 'c2';
  return c;
}
/** A fresh level-1 party (the harshest case: someone who skipped every Chapter 1 level). */
function freshStarters(): Campaign {
  const c = newCampaign('Ada', 'female');
  for (const k of ['nera', 'orren', 'sela']) addRecruit(c, k);
  c.chapter = 2; c.step = 'c2';
  return c;
}

function fight(c: Campaign, m: string, seed: number, opts: AutoOpts = {}, options?: Record<string, unknown>) {
  const s = setupBattle(BATTLES['c2_' + m], { allies: deploymentList(c), flags: c.flags, lucifer: c.lucifer, seed, options, rosterOrder: c.roster.map((u) => u.id) });
  autoplay(s, { maxRounds: 30, ...opts });
  return s;
}

function attempt(c: Campaign, m: string, seed: number, opts: AutoOpts = {}, options?: Record<string, unknown>) {
  for (let t = 0; t < 4; t++) {
    const s = fight(c, m, seed * 10 + t, opts, options);
    const reward = s.outcome === 'victory' ? c2Reward(c, s.defId) : 0;
    if (s.outcome === 'victory') commitCh2Victory(c, s);
    finishBattle(c, s, reward);
    for (const u of c.roster) if (u.fallen) revive(c, u.id);
    if (s.outcome === 'victory') return { tries: t, s };
  }
  return { tries: -1, s: null };
}

describe('chapter 2 balance (four starters, no powers, no optional gear)', () => {
  it('the six mandatory battles can be finished', () => {
    const N = 20;
    const first: Record<string, number> = {};
    let chapter = 0;
    for (let seed = 1; seed <= N; seed++) {
      const c = starters();
      let ok = true;
      for (const m of ['01', '02', '03', '04', '05', '06']) {
        const r = attempt(c, m, seed);
        if (r.tries === 0) first[m] = (first[m] || 0) + 1;
        if (r.tries < 0) { ok = false; break; }
      }
      if (ok) chapter++;
    }
    console.log('chapter 2 first-attempt wins over', N, 'seeds:', first, 'chapter cleared:', chapter);
    expect(chapter).toBeGreaterThanOrEqual(N * 0.9);
  });

  it('a full party chasing every optional objective (chests, register, valves, both banks) still wins', () => {
    const rate: Record<string, number> = {};
    for (const m of ['01', '02', 'A', '03', '04', 'B', '05', '06']) {
      let w = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const c = starters(); c.deploy = c.roster.filter((u) => !u.leader).map((u) => u.id);
        const s = fight(c, m, seed, { loot: true, extras: ['register', 'valves', 'bothWheels'] }, m === '05' ? { raft: true } : undefined);
        if (s.outcome === 'victory') w++;
      }
      rate[m] = w;
    }
    console.log('first-attempt wins with all optional objectives, 20 seeds:', rate);
    for (const v of Object.values(rate)) expect(v).toBeGreaterThanOrEqual(15);
  });

  it('even a level-1 party of starters can finish with retries', () => {
    let chapter = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const c = freshStarters();
      if (['01', '02', '03', '04', '05', '06'].every((m) => attempt(c, m, seed + 100).tries >= 0)) chapter++;
    }
    expect(chapter).toBeGreaterThanOrEqual(8);
  });
});
