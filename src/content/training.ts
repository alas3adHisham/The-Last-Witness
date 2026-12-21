// Training yard: a sparring match bought at camp (Bellford from after the first battle, and Highwater).
// Once per day, 1 or 2 chosen characters spar for a gold fee. A "day" is the stretch between story battles:
// every story victory starts a new day. Uneven growth stays part of the game; this lets a player who wants
// to bring someone along do it slowly. Experience is kept win or lose; no gold, loot, Control or remarks;
// nobody is left fallen after sparring.
import type { BattleDef, EnemySpawn } from './battles';
import type { Campaign } from '../sim/campaign';
import { type Unit, type AiType, attackRange, knownSpells } from '../sim/units';

export type CourseId = 'tr_ring' | 'tr_field' | 'tr_gauntlet';

export interface Course {
  id: CourseId;
  title: string;
  blurb: string;
  /** fee by chapter (index 0 = Chapter 1) */
  fee: [number, number];
  /** partner level relative to the trainee */
  levelDelta: number;
  /** most XP one trainee can earn in a session */
  cap: number;
  /** the partner for a melee trainee (ranged trainees spar with an archer) */
  melee: [string, AiType];
  rows: string[];
  allySlots: [number, number][];
  enemySlots: [number, number][];
}

const SLOTS_L: [number, number][] = [[1, 4], [1, 3], [1, 5], [2, 4], [0, 4], [0, 3], [0, 5], [1, 2], [1, 6], [0, 2], [0, 6], [2, 2]];

export const COURSES: Record<CourseId, Course> = {
  tr_ring: {
    id: 'tr_ring', title: 'Sparring Ring', blurb: 'Easy. One partner each, a level below the trainee.',
    fee: [5, 8], levelDelta: -1, cap: 30,
    melee: ['soldier', 'aggressive'],
    rows: [
      'TT..........TT',
      'T.,,,,,,,,,,.T',
      '..,,,,S,,,,,..',
      '..,,,,,,,,^,..',
      '..,,,,,,,,,,..',
      '..,,^,,,,,,,..',
      '..,,,,,S,,,,..',
      'T.,,,,,,,,,,.T',
      'TT..........TT',
    ],
    allySlots: [[1, 4], [1, 3], [1, 5], [2, 4], [2, 3], [2, 5], [1, 2], [1, 6], [2, 2], [2, 6], [3, 4], [3, 3]],
    enemySlots: [[11, 4], [11, 3], [11, 5], [12, 4], [10, 2], [10, 6], [12, 2], [12, 6], [11, 1], [11, 7]],
  },
  tr_field: {
    id: 'tr_field', title: 'Drill Field', blurb: "Normal. One partner each, at the trainee's level, across a stream.",
    fee: [8, 12], levelDelta: 0, cap: 45,
    melee: ['spearman', 'aggressive'],
    rows: [
      '....TT.~..^^..',
      '..T.TT.~...^..',
      '.......f......',
      '..^^...~..TT..',
      '=======B======',
      '..^....~..TT..',
      '.......f...^..',
      '..TT...~......',
      '..TT...~..^^..',
    ],
    allySlots: SLOTS_L,
    enemySlots: [[12, 4], [11, 4], [12, 3], [12, 5], [13, 4], [12, 2], [12, 6], [13, 2], [13, 6], [12, 1], [12, 7]],
  },
  tr_gauntlet: {
    id: 'tr_gauntlet', title: "Veterans' Gauntlet", blurb: 'Hard. One veteran each, a level above the trainee. Losing is likely, and still teaches.',
    fee: [12, 20], levelDelta: 1, cap: 60,
    melee: ['warden', 'aggressive'],
    rows: [
      '....#....#....',
      '....#....#....',
      '..............',
      '..^^..##..^^..',
      '======,,======',
      '..^^..##..^^..',
      '..............',
      '....#....#....',
      '....#....#....',
    ],
    allySlots: SLOTS_L,
    enemySlots: [[12, 4], [13, 4], [12, 3], [12, 5], [11, 4], [13, 3], [13, 5], [12, 2], [12, 6], [11, 2], [11, 6]],
  },
};

export const COURSE_IDS = Object.keys(COURSES) as CourseId[];
export const isTraining = (defId: string) => defId.startsWith('tr_');

/** Effective level: promoted units keep the levels they had before promotion. */
export const effLevel = (u: Unit) => u.level + (u.pastLevels || 0);

export const MAX_TRAINEES = 2;

export function trainingFee(c: Campaign, id: CourseId): number { return COURSES[id].fee[c.chapter >= 2 ? 1 : 0]; }

/** Where the yard is open: Bellford from after the first battle, and the Highwater hub. */
export function trainingOpen(c: Campaign): boolean {
  return c.chapter >= 2 || !['market', 'b1'].includes(c.step);
}

/** The current day: how many story battles have been won (training never counts). */
export const trainingDay = (c: Campaign) => c.battlesWon.filter((id) => !isTraining(id)).length;
export const trainedToday = (c: Campaign) => c.flags.trainDay === trainingDay(c);

/** Who may train: anyone not fallen (the leader too). */
export const canTrain = (u: Unit) => !u.fallen;

/** Each trainee's partner is matched to them: their own level plus the course's offset. */
export function partnerLevel(u: Unit, id: CourseId): number { return Math.max(1, effLevel(u) + COURSES[id].levelDelta); }

/** Ranged fighters (bows, attack spells) duel an archer; everyone else meets the course's fighter. */
export function partnerFor(u: Unit, id: CourseId): [string, AiType] {
  const ranged = attackRange(u)[0] >= 2 || knownSpells(u).some((k) => k.id === 'ember');
  return ranged ? ['archer', 'archer'] : COURSES[id].melee;
}

/** A battle definition for these trainees (levels and numbers depend on who trains). */
export function trainingDef(id: CourseId, trainees: Unit[]): BattleDef {
  const k = COURSES[id];
  const enemies: EnemySpawn[] = [];
  const list = trainees.length ? trainees : [null];
  list.forEach((u, i) => {
    const [tpl, ai] = u ? partnerFor(u, id) : k.melee;
    const [x, y] = k.enemySlots[i];
    enemies.push({ id: `t${i + 1}`, tpl, level: u ? partnerLevel(u, id) : 1, x, y, ai, name: i === 0 ? 'Drill Sergeant' : 'Sparring Partner' });
  });
  return {
    id, title: k.title, subtitle: 'Training', music: 'battle2',
    objective: { type: 'rout' }, objectiveText: 'Training: defeat your sparring partners. Experience is kept win or lose.',
    rows: k.rows, allySlots: k.allySlots, enemies,
  };
}

/** Static entries so a saved training match can be resumed and titled (levels come from the saved state). */
export const TRAINING_BATTLES: Record<string, BattleDef> = Object.fromEntries(
  COURSE_IDS.map((id) => [id, trainingDef(id, [])]),
);
