// Chapter flow: which scene follows which, and how battles start and end.
import Phaser from 'phaser';
import { Session } from './session';
import { BATTLES, setupBattle } from '../content/battles';
import { deploymentList, finishBattle } from '../sim/campaign';
import type { BattleState } from '../sim/battle';
import { SANCTUARY_SPOT } from '../content/town';
import { REPLAY_SLOT } from '../save/format';

export const REWARDS: Record<string, number> = { b1: 30, b2: 50, b3: 80 };
const AFTER_DEFEAT_STEP: Record<string, string> = { b1: 'b1', b2: 'town1', b3: 'town2' };

function go(scene: Phaser.Scene, key: string, data?: object) {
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
  if (Session.c.step === 'done') return go(scene, 'ChapterEnd');
  return go(scene, 'Town', { x: r.x, y: r.y, dir: r.dir });
}

export function playScript(scene: Phaser.Scene, id: string) {
  Session.save({ kind: 'scene', id, index: 0 });
  go(scene, 'Story', { id, index: 0 });
}

export function startBattle(scene: Phaser.Scene, id: 'b1' | 'b2' | 'b3') {
  const c = Session.c;
  c.step = id;
  const st = setupBattle(BATTLES[id], { allies: deploymentList(c), flags: c.flags, lucifer: c.lucifer, seed: (Math.random() * 2 ** 31) >>> 0 });
  Session.save({ kind: 'battle', battle: st });
  go(scene, 'Battle', { state: st, fresh: true });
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
      return go(scene, 'ChapterEnd');
    default:
      return go(scene, 'Town', { x: 12, y: 10, dir: 'down' });
  }
}

export interface EndInfo { message: string; next: () => void }

/** Apply a finished battle to the campaign and return what to show/do next. */
export function endBattle(scene: Phaser.Scene, st: BattleState): EndInfo {
  const c = Session.c;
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

export function isReplay() { return Session.slot === REPLAY_SLOT; }
export { go };
