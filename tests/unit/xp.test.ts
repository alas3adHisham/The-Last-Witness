import { describe, it, expect } from 'vitest';
import { HEROES } from '../../src/sim/data';
import { unitFromTemplate, gainXp, xpToNext, XP_PER_LEVEL } from '../../src/sim/units';
import { makeRng } from '../../src/sim/rng';
import { newCampaign, addRecruit, deploymentList } from '../../src/sim/campaign';
import { BATTLES, setupBattle } from '../../src/content/battles';
import { autoplay } from '../../src/sim/autoplay';
import type { BEvent } from '../../src/sim/battle';

describe('experience still needed for the next level', () => {
  it('counts down and rolls over on level-up', () => {
    const u = unitFromTemplate(HEROES.nera, 'nera', 'ally');
    const rng = makeRng(1);
    expect(xpToNext(u)).toBe(XP_PER_LEVEL);
    gainXp(u, 30, rng);
    expect(xpToNext(u)).toBe(70);
    const up = gainXp(u, 85, rng); // 115 -> level up with 15 carried over
    expect(up).not.toBeNull();
    expect(u.xp).toBe(15);
    expect(xpToNext(u)).toBe(85);
  });

  it('every XP event in a real battle carries the correct remaining amount', () => {
    const c = newCampaign('Ada', 'female');
    for (const k of ['nera', 'orren', 'sela']) addRecruit(c, k);
    const s = setupBattle(BATTLES.b1, { allies: deploymentList(c), flags: c.flags, lucifer: c.lucifer, seed: 7, rosterOrder: c.roster.map((u) => u.id) });
    const xp = new Map(s.units.filter((u) => u.side === 'ally').map((u) => [u.id, u.xp]));
    let seen = 0;
    const check = (evs: BEvent[]) => {
      for (const e of evs) {
        if (e.t !== 'xp') continue;
        seen++;
        const after = ((xp.get(e.id) || 0) + e.amount) % XP_PER_LEVEL;
        xp.set(e.id, after);
        expect(e.toNext).toBe(XP_PER_LEVEL - after);
      }
    };
    autoplay(s, { maxRounds: 30, onEvents: check });
    expect(seen).toBeGreaterThan(0);
    for (const u of s.units.filter((x) => x.side === 'ally')) expect(xpToNext(u)).toBe(XP_PER_LEVEL - (xp.get(u.id) || 0));
  });
});
