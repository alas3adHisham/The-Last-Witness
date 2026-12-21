import { describe, it, expect } from 'vitest';
import { setupBattle, BATTLES } from '../../src/content/battles';
import { autoplay } from '../../src/sim/autoplay';
import { COURSES, COURSE_IDS, trainingDef, trainingFee, trainingDay, trainedToday, trainingOpen, partnerFor, partnerLevel, isTraining } from '../../src/content/training';
import { finishTraining, finishBattle, spoils, newCampaign, addRecruit, type Campaign } from '../../src/sim/campaign';
import { checkOutcome, type BattleState, type BEvent } from '../../src/sim/battle';
import { migrate } from '../../src/save/format';
import done from '../fixtures/ch1_done.json';

const ch1Done = () => migrate(structuredClone(done) as never).campaign as Campaign;

function spar(c: Campaign, id: (typeof COURSE_IDS)[number], ids: string[], seed: number): BattleState {
  const tr = c.roster.filter((u) => ids.includes(u.id));
  const s = setupBattle(trainingDef(id, tr), { allies: tr, flags: {}, lucifer: null, seed, rosterOrder: [] });
  s.flags.training = true;
  s.flags.trainCap = COURSES[id].cap;
  autoplay(s, { maxRounds: 30 });
  return s;
}

describe('training yard', () => {
  it('fees are modest and rise in Chapter 2', () => {
    const c = ch1Done();
    c.chapter = 1;
    expect(COURSE_IDS.map((id) => trainingFee(c, id))).toEqual([5, 8, 12]);
    c.chapter = 2;
    expect(COURSE_IDS.map((id) => trainingFee(c, id))).toEqual([8, 12, 20]);
  });

  it('opens after the first battle, once per day; a story victory starts a new day', () => {
    const c = newCampaign('Ada', 'female');
    expect(trainingOpen(c)).toBe(false); // market
    c.step = 'town1'; c.battlesWon = ['b1'];
    expect(trainingOpen(c)).toBe(true);
    expect(trainedToday(c)).toBe(false);
    c.flags.trainDay = trainingDay(c);
    expect(trainedToday(c)).toBe(true);
    c.battlesWon.push('tr_ring'); // training never advances the day
    expect(trainedToday(c)).toBe(true);
    c.battlesWon.push('b2');
    expect(trainedToday(c)).toBe(false);
  });

  it('partners are matched to each trainee (ranged fighters duel an archer)', () => {
    const c = ch1Done();
    const nera = c.roster.find((u) => u.id === 'nera')!, brann = c.roster.find((u) => u.id === 'brann')!, orren = c.roster.find((u) => u.id === 'orren')!;
    expect(partnerFor(nera, 'tr_field')[0]).toBe('archer');
    expect(partnerFor(orren, 'tr_field')[0]).toBe('archer');
    expect(partnerFor(brann, 'tr_field')[0]).toBe('spearman');
    expect(partnerLevel(nera, 'tr_ring')).toBe(Math.max(1, nera.level - 1));
    expect(partnerLevel(nera, 'tr_gauntlet')).toBe(nera.level + 1);
    expect(trainingDef('tr_field', [nera, brann]).enemies).toHaveLength(2);
  });

  it('caps the XP each trainee earns per session, win or lose', () => {
    for (const id of COURSE_IDS) for (let seed = 1; seed <= 15; seed++) {
      const c = ch1Done();
      const before = new Map(c.roster.map((u) => [u.id, u.level * 100 + u.xp]));
      const s = spar(c, id, ['sela', 'ivo'], seed);
      for (const u of s.units.filter((x) => x.side === 'ally')) expect(u.level * 100 + u.xp - before.get(u.id)!).toBeLessThanOrEqual(COURSES[id].cap);
    }
  });

  it('keeps experience only: no gold, no win record, no Control; trainees are not left fallen', () => {
    const c = ch1Done();
    c.roster.find((u) => u.id === 'orren')!.fallen = true; // fallen before training: stays fallen
    const gold = c.gold, control = c.lucifer.control, won = [...c.battlesWon];
    let s: BattleState | null = null;
    for (let seed = 1; seed < 40 && (!s || s.outcome !== 'defeat'); seed++) s = spar(c, 'tr_gauntlet', ['ivo'], seed); // a lost match
    expect(s!.outcome).toBe('defeat');
    const res = finishTraining(c, s!);
    expect(res.goldChange).toBe(0);
    expect(c.gold).toBe(gold);
    expect(c.lucifer.control).toBe(control);
    expect(c.battlesWon).toEqual(won);
    const ivo = c.roster.find((u) => u.id === 'ivo')!;
    expect(ivo.fallen).toBe(false);
    expect(ivo.hp).toBe(ivo.maxHp);
    expect(ivo.level * 100 + ivo.xp).toBe(s!.units.find((u) => u.id === 'ivo')!.level * 100 + s!.units.find((u) => u.id === 'ivo')!.xp); // experience kept
    expect(c.roster.find((u) => u.id === 'orren')!.fallen).toBe(true);
  });

  it('a match without the leader is lost only when every trainee is down', () => {
    const c = ch1Done();
    const tr = c.roster.filter((u) => u.id === 'nera' || u.id === 'brann');
    const s = setupBattle(trainingDef('tr_ring', tr), { allies: tr, flags: {}, lucifer: null, seed: 3, rosterOrder: [] });
    const ev: BEvent[] = [];
    s.units.find((u) => u.id === 'nera')!.alive = false;
    checkOutcome(s, ev);
    expect(s.outcome).toBeNull();
    s.units.find((u) => u.id === 'brann')!.alive = false;
    checkOutcome(s, ev);
    expect(s.outcome).toBe('defeat');
    expect(isTraining(s.defId)).toBe(true);
  });
});

describe('battle spoils', () => {
  it('pay for defeated foes on a story victory only, more for captains and bosses', () => {
    const c = newCampaign('Ada', 'female');
    for (const k of ['nera', 'orren', 'sela']) addRecruit(c, k);
    const s = { defId: 'b1', outcome: 'victory', units: [
      { side: 'enemy', alive: false, key: 'soldier', level: 1 },
      { side: 'enemy', alive: false, key: 'c2_captain', level: 4 },
      { side: 'enemy', alive: true, key: 'soldier', level: 1 },
      { side: 'ally', alive: false, key: 'nera', level: 2 },
    ] } as unknown as BattleState;
    expect(spoils(s)).toBe(2 + 0 + 8 + 2);
    expect(spoils({ ...s, outcome: 'defeat' } as BattleState)).toBe(0);
    expect(spoils({ ...s, outcome: 'retreat' } as BattleState)).toBe(0);
    expect(spoils({ ...s, defId: 'tr_ring' } as BattleState)).toBe(0);
  });

  it('are added to the victory reward in a real battle', () => {
    const c = newCampaign('Ada', 'female');
    for (const k of ['nera', 'orren', 'sela']) addRecruit(c, k);
    c.step = 'b1';
    const tr = c.roster;
    let s: BattleState | null = null;
    for (let seed = 1; seed < 20 && (!s || s.outcome !== 'victory'); seed++) {
      s = setupBattle(BATTLES.b1, { allies: tr, flags: c.flags, lucifer: c.lucifer, seed, rosterOrder: c.roster.map((u) => u.id) });
      autoplay(s, { maxRounds: 30 });
    }
    const bounty = spoils(s!);
    expect(bounty).toBeGreaterThan(0);
    const gold = c.gold;
    const res = finishBattle(c, s!, 30);
    expect(c.gold - gold).toBe(30 + bounty);
    expect(res.message).toContain(`${bounty} from the defeated foes`);
  });
});
