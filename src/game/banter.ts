// Banter glue: turns confirmed battle events and hub moments into Lucifer's private remarks, shown as a
// small dismissible portrait caption (never a blocking modal, never a lost turn), with a readable history.
import Phaser from 'phaser';
import { Session } from './session';
import { LINES, pick, newEncounter } from '../sim/banter';
import type { BEvent } from '../sim/battle';
import { txt, COL } from '../ui/ui';

let blocked = 0;
let current: Phaser.GameObjects.Container | null = null;

function state() {
  const b = Session.c.banter;
  if (!b.enc) b.enc = newEncounter();
  return b;
}

/** Training matches are quiet: no remark is spent on sparring. */
let quiet = false;
function enabled() { return !quiet && Session.settings.banter !== false; }

/** Small caption at the top of the screen with Lucifer's portrait. Tap to dismiss; fades on its own. */
export function showCaption(scene: Phaser.Scene, text: string) {
  current?.destroy();
  const W = scene.scale.width;
  const w = Math.min(820, W - 40), x = (W - w) / 2, y = 104;
  const c = scene.add.container(0, 0).setDepth(900).setScrollFactor(0);
  const g = scene.add.graphics();
  g.fillStyle(0x140a14, 0.9).fillRoundedRect(x, y, w, 96, 12).lineStyle(2, 0x8a2a3a).strokeRoundedRect(x, y, w, 96, 12);
  c.add(g);
  if (scene.textures.exists('portrait_lucifer')) c.add(scene.add.image(x + 48, y + 48, 'portrait_lucifer').setDisplaySize(76, 76));
  c.add(txt(scene, x + 96, y + 10, 'Lucifer (only you hear him)', { size: 18, color: '#e07a7a' }));
  c.add(txt(scene, x + 96, y + 36, text, { size: 22, color: COL.text, wrap: w - 116 }));
  const zone = scene.add.zone(x, y, w, 96).setOrigin(0).setInteractive();
  zone.on('pointerup', (_p: unknown, _x: unknown, _y: unknown, e: Phaser.Types.Input.EventData) => { e?.stopPropagation?.(); c.destroy(); if (current === c) current = null; });
  c.add(zone);
  c.setAlpha(0);
  scene.tweens.add({ targets: c, alpha: 1, duration: 200 });
  scene.time.delayedCall(6500, () => { if (c.active) scene.tweens.add({ targets: c, alpha: 0, duration: 400, onComplete: () => { c.destroy(); if (current === c) current = null; } }); });
  current = c;
  (window as unknown as { __banter?: string[] }).__banter = [...((window as unknown as { __banter?: string[] }).__banter || []), text];
}

export const Banter = {
  suspend(v: boolean) { quiet = v; },
  battleStart() { if (Session.campaign) state().enc = newEncounter(); },
  battleEnd() { /* counters stay until the next encounter begins */ },
  campVisit() { if (Session.campaign) state().sinceCamp = 0; },
  /** while a danger confirmation is open nothing may play */
  block(on: boolean) { blocked = Math.max(0, blocked + (on ? 1 : -1)); },

  /** Confirmed battle events (after their animation). Deaths and civilian losses suppress this round and the next. */
  fromEvents(scene: Phaser.Scene, ev: BEvent[], round: number, allyDied: boolean) {
    if (!Session.campaign) return;
    const cues: { key: string; item?: string }[] = [];
    if (allyDied) cues.push({ key: '_death' });
    for (const e of ev) if (e.t === 'cue') cues.push({ key: e.key, item: e.item });
    if (!cues.length) return;
    const b = state();
    const k = pick(b, cues, { inBattle: true, round, enc: b.enc, enabled: enabled(), blocked: blocked > 0 });
    if (k) showCaption(scene, LINES[k]);
  },
  /** Explicit UI events (e.g. a rejected adjacent bow target) fire immediately, still within the limits. */
  ui(scene: Phaser.Scene, key: string, round: number) {
    if (!Session.campaign) return;
    const b = state();
    const k = pick(b, [{ key }], { inBattle: true, round, enc: b.enc, enabled: enabled(), blocked: blocked > 0 });
    if (k) showCaption(scene, LINES[k]);
  },
  /** Hub moments: at most one line between camp visits. */
  hub(scene: Phaser.Scene, key: string, item?: string) {
    if (!Session.campaign) return;
    const b = state();
    const k = pick(b, [{ key, item }], { inBattle: false, round: 0, enc: b.enc, enabled: enabled(), blocked: blocked > 0 });
    if (k) showCaption(scene, LINES[k]);
  },
  history(): { text: string; at: string }[] { return Session.campaign ? [...state().history] : []; },
};

/** Readable history of Lucifer's remarks (newest first). Tap anywhere to close. */
export function showHistory(scene: Phaser.Scene): Promise<void> {
  const W = scene.scale.width, H = scene.scale.height;
  const items = Banter.history().slice().reverse();
  const c = scene.add.container(0, 0).setDepth(1200).setScrollFactor(0);
  c.add(scene.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.6).setInteractive());
  const w = Math.min(900, W - 40), x = (W - w) / 2;
  const g = scene.add.graphics();
  g.fillStyle(0x140a14, 0.96).fillRoundedRect(x, 20, w, H - 40, 12).lineStyle(2, 0x8a2a3a).strokeRoundedRect(x, 20, w, H - 40, 12);
  c.add(g);
  c.add(txt(scene, x + 24, 36, "Lucifer's remarks (only you heard them)", { size: 24, color: '#e07a7a' }));
  let y = 78;
  if (!items.length) c.add(txt(scene, x + 24, y, 'Nothing yet. He is being uncharacteristically quiet.', { size: 20, color: COL.dim }));
  for (const h of items) {
    const t = txt(scene, x + 24, y, `• ${h.text}`, { size: 20, color: COL.text, wrap: w - 48 });
    if (y + t.height > H - 70) { t.destroy(); break; }
    c.add(t);
    y += t.height + 8;
  }
  c.add(txt(scene, W / 2, H - 46, 'Tap to close', { size: 18, color: COL.dim, origin: [0.5, 0.5] }));
  return new Promise((r) => {
    const close = () => { c.destroy(); scene.input.keyboard?.off('keydown', close); r(); };
    scene.time.delayedCall(150, () => { (c.list[0] as Phaser.GameObjects.Rectangle).once('pointerup', close); scene.input.keyboard?.once('keydown', close); });
  });
}
