// Chapter flow: which scene follows which, and how battles start and end.
import Phaser from 'phaser';
import { Session } from './session';
import { BATTLES, setupBattle } from '../content/battles';
import { deploymentList, finishBattle, finishTraining } from '../sim/campaign';
import { type CourseId, COURSES, trainingDef, trainingFee, trainingDay, isTraining } from '../content/training';
import type { Unit } from '../sim/units';
import type { BattleState } from '../sim/battle';
import { SANCTUARY_SPOT } from '../content/town';
import { REPLAY_SLOT } from '../save/format';
import { c2Reward, commitCh2Victory } from '../sim/chapter2';
import { HW_SANCTUARY, HW_ARRIVE, HW_LOW_START } from '../content/highwater';
import { Banter } from './banter';

export const REWARDS: Record<string, number> = { b1: 30, b2: 50, b3: 80 };
const AFTER_DEFEAT_STEP: Record<string, string> = { b1: 'b1', b2: 'town1', b3: 'town2' };

export function go(scene: Phaser.Scene, key: string, data?: object) {
  scene.cameras.main.fadeOut(250, 0, 0, 0);
  scene.cameras.main.once('camerafadeoutcomplete', () => {
    for (const s of scene.scene.manager.getScenes(true)) if (s.scene.key !== key && s.scene.key !== scene.scene.key) scene.scene.stop(s.scene.key);
    scene.scene.start(key, data);
  });
}

export function resumeGame(scene: Phaser.Scene) {
  const r = Session.resume!;
  if (r.kind === 'battle') return go(scene, 'Battle', { state: r.battle });
  if (r.kind === 'scene') return go(scene, 'Story', { id: r.id, index: r.index });
  if (Session.c.step === 'done') return go(scene, 'ChapterEnd', { chapter: 1 });
  return go(scene, 'Town', { map: r.map, x: r.x, y: r.y, dir: r.dir });
}

/** Leave the Chapter 1 ending for Chapter 2: keep a sandbox copy for Chapter Replay, then open on the prison door. */
export function startChapter2(scene: Phaser.Scene) {
  const c = Session.c;
  if (c.chapter < 2) {
    if (!isReplay()) Session.storeCh2Snapshot();
    c.chapter = 2;
    c.step = 'c2';
  }
  playScript(scene, 'c2_open');
}

export function goHub(scene: Phaser.Scene, spot: { x: number; y: number; dir: 'up' | 'down' | 'left' | 'right' } = HW_ARRIVE, extra: object = {}) {
  const c = Session.c;
  const map = c.step === 'c2_closing' || c.step === 'c2_done' ? 'highwater_low' : 'highwater';
  const at = map === 'highwater_low' && spot === HW_ARRIVE ? HW_LOW_START : spot;
  Session.save({ kind: 'town', map, x: at.x, y: at.y, dir: at.dir });
  go(scene, 'Town', { map, ...at, ...extra });
}

export function playScript(scene: Phaser.Scene, id: string) {
  Session.save({ kind: 'scene', id, index: 0 });
  go(scene, 'Story', { id, index: 0 });
}

export function startBattle(scene: Phaser.Scene, id: string, options?: Record<string, unknown>) {
  const c = Session.c;
  if (!id.startsWith('c2_')) c.step = id;
  if (id === 'c2_06') c.flags.c2_entered06 = true; // contracts close when the party enters 06
  Banter.battleStart();
  const st = setupBattle(BATTLES[id], { allies: deploymentList(c), flags: c.flags, lucifer: c.lucifer, seed: (Math.random() * 2 ** 31) >>> 0, options, rosterOrder: c.roster.map((u) => u.id) });
  Session.save({ kind: 'battle', battle: st });
  go(scene, 'Battle', { state: st, fresh: true });
}

/** Pay the fee and start a sparring match for 1-2 trainees; remembers where to come back to. */
export function startTraining(scene: Phaser.Scene, id: CourseId, trainees: Unit[], back: { map: string; x: number; y: number; dir: string }) {
  const c = Session.c;
  const fee = trainingFee(c, id);
  if (c.gold < fee || !trainees.length) return false;
  c.gold -= fee;
  c.flags.trainDay = trainingDay(c);
  c.flags.trainBack = `${back.map},${back.x},${back.y},${back.dir}`;
  const st = setupBattle(trainingDef(id, trainees), { allies: trainees, flags: {}, lucifer: null, seed: (Math.random() * 2 ** 31) >>> 0, rosterOrder: c.roster.map((u) => u.id) });
  st.flags.training = true;
  st.flags.trainCap = COURSES[id].cap;
  Session.save({ kind: 'battle', battle: st });
  go(scene, 'Battle', { state: st, fresh: true });
  return true;
}

function endTraining(scene: Phaser.Scene, st: BattleState): EndInfo {
  const c = Session.c;
  const res = finishTraining(c, st);
  const [map, x, y, dir] = String(c.flags.trainBack || '').split(',');
  const spot = map ? { map, x: +x, y: +y, dir: dir as 'up' | 'down' | 'left' | 'right' } : { map: 'bellford', ...SANCTUARY_SPOT };
  Session.save({ kind: 'town', map: spot.map, x: spot.x, y: spot.y, dir: spot.dir });
  return { message: res.message, next: () => go(scene, 'Town', spot) };
}

/** Called by StoryScene when a script ends. */
export function afterScript(scene: Phaser.Scene, id: string) {
  const c = Session.c;
  switch (id) {
    case 'swallow': c.step = 'invasion'; return playScript(scene, 'invasion');
    case 'invasion': return startBattle(scene, 'b1');
    case 'after_b1': c.step = 'town1'; Session.save({ kind: 'town', map: 'bellford', x: 11, y: 10, dir: 'down' }); return go(scene, 'Town', { x: 11, y: 10, dir: 'down' });
    case 'after_b2': c.step = 'night'; return playScript(scene, 'seal');
    case 'seal': c.step = 'town2'; Session.save({ kind: 'town', map: 'bellford', x: 21, y: 12, dir: 'down' }); return go(scene, 'Town', { x: 21, y: 12, dir: 'down' });
    case 'b3_intro': return startBattle(scene, 'b3');
    case 'end1':
      c.step = 'done';
      Session.save({ kind: 'town', map: 'bellford', x: 12, y: 10, dir: 'down' });
      Session.unlockReplay();
      return go(scene, 'ChapterEnd', { chapter: 1 });
    // ---------------------------------------------------------------- Chapter 2
    case 'c2_open':
      // open in Bellford, so the party can revive, shop and pick who deploys before the first battle
      Session.save({ kind: 'town', map: 'bellford', x: 12, y: 10, dir: 'down' });
      return go(scene, 'Town', { map: 'bellford', x: 12, y: 10, dir: 'down' });
    case 'c2_road': c.flags.c2_roadSeen = true; return startBattle(scene, 'c2_01');
    case 'c2_after01': return playScript(scene, 'c2_arrive');
    case 'c2_arrive': c.flags.c2_arrived = true; return goHub(scene);
    case 'c2_pre02': return startBattle(scene, 'c2_02');
    case 'c2_preA': return startBattle(scene, 'c2_A');
    case 'c2_pre03': return startBattle(scene, 'c2_03');
    case 'c2_pre04': return startBattle(scene, 'c2_04');
    case 'c2_preB': return startBattle(scene, 'c2_B');
    case 'c2_pre05': return startBattle(scene, 'c2_05', pendingOptions);
    case 'c2_pre06': return startBattle(scene, 'c2_06');
    case 'c2_after02': case 'c2_afterA': case 'c2_after03': case 'c2_after04': case 'c2_afterB': case 'c2_after05':
      return goHub(scene);
    case 'c2_after06': c.step = 'c2_closing'; return playScript(scene, 'c2_closing');
    case 'c2_closing': return goHub(scene);
    case 'c2_handcar':
      c.step = 'c2_done';
      Session.save({ kind: 'town', map: 'highwater_low', x: HW_LOW_START.x, y: HW_LOW_START.y, dir: HW_LOW_START.dir });
      Session.unlockReplay();
      return go(scene, 'ChapterEnd', { chapter: 2 });
    default:
      return go(scene, 'Town', { x: 12, y: 10, dir: 'down' });
  }
}

export interface EndInfo { message: string; next: () => void }

/** Apply a finished battle to the campaign and return what to show/do next. */
/** Plan options chosen before deployment (Pip's raft). */
let pendingOptions: Record<string, unknown> | undefined;
export function playBattleIntro(scene: Phaser.Scene, id: string, options?: Record<string, unknown>) {
  pendingOptions = options;
  playScript(scene, `c2_pre${id.slice(3)}`);
}

export function endBattle(scene: Phaser.Scene, st: BattleState): EndInfo {
  const c = Session.c;
  if (isTraining(st.defId)) return endTraining(scene, st);
  if (st.defId.startsWith('c2_')) return endCh2Battle(scene, st);
  const res = finishBattle(c, st, REWARDS[st.defId] || 0);
  if (st.outcome === 'victory') {
    const next = st.defId === 'b1' ? 'after_b1' : st.defId === 'b2' ? 'after_b2' : 'end1';
    Session.save({ kind: 'scene', id: next, index: 0 });
    return { message: res.message, next: () => go(scene, 'Story', { id: next, index: 0 }) };
  }
  // defeat or retreat: back to the sanctuary, enemies and objectives reset for the retry
  c.step = AFTER_DEFEAT_STEP[st.defId];
  const spot = SANCTUARY_SPOT;
  Session.save({ kind: 'town', map: 'bellford', x: spot.x, y: spot.y, dir: spot.dir });
  return { message: res.message, next: () => go(scene, 'Town', { ...spot, fromDefeat: st.outcome === 'defeat' }) };
}

function endCh2Battle(scene: Phaser.Scene, st: BattleState): EndInfo {
  const c = Session.c;
  const reward = st.outcome === 'victory' ? c2Reward(c, st.defId) : 0;
  const notes = st.outcome === 'victory' ? commitCh2Victory(c, st) : [];
  const res = finishBattle(c, st, reward);
  Banter.battleEnd();
  if (st.outcome === 'victory') {
    const next = `c2_after${st.defId.slice(3)}`;
    Session.save({ kind: 'scene', id: next, index: 0 });
    const msg = res.goldChange > 0 ? res.message : 'Victory!';
    return { message: [msg, ...notes].join('\n'), next: () => go(scene, 'Story', { id: next, index: 0 }) };
  }
  // defeat or retreat: back to the sanctuary boat (or Bellford before Highwater is reached)
  if (!c.flags.c2_highwater) {
    const spot = SANCTUARY_SPOT;
    Session.save({ kind: 'town', map: 'bellford', x: spot.x, y: spot.y, dir: spot.dir });
    return { message: res.message, next: () => go(scene, 'Town', { map: 'bellford', ...spot, fromDefeat: st.outcome === 'defeat' }) };
  }
  return { message: res.message, next: () => goHub(scene, HW_SANCTUARY, { fromDefeat: st.outcome === 'defeat' }) };
}

export function isReplay() { return Session.slot === REPLAY_SLOT; }

