import Phaser from 'phaser';
import { Session } from '../game/session';
import { afterScript, go, isReplay } from '../game/flow';
import { SCRIPTS, fill, type SNode, type Choice } from '../content/story';
import { showLine, choose, txt, COL, button, panel } from '../ui/ui';
import { Audio } from '../audio/audio';
import { addRecruit } from '../sim/campaign';
import type { LuciferState } from '../sim/lucifer';

const BG: Record<string, { key: string; tint?: number }> = {
  market: { key: 'bg_market' }, night: { key: 'bg_market', tint: 0x404a8a }, cellar: { key: 'bg_dungeon' },
};

export function heroPortrait() { return Session.c.look === 'male' ? 'lead_m' : 'lead_f'; }

export function applyLuc(l: LuciferState, d: Partial<Record<'interest' | 'willingness' | 'seal' | 'control', number>>) {
  for (const [k, v] of Object.entries(d)) {
    const key = k as keyof typeof d;
    (l[key] as number) = Math.max(0, Math.min(100, (l[key] as number) + (v || 0)));
  }
}

/** Plays a list of story nodes on any scene (used by StoryScene and by Town/Battle for short scripts). */
export async function runNodes(scene: Phaser.Scene, nodes: SNode[], start = 0, onStep?: (i: number) => void, hooks: { bg?: (b: string) => void } = {}) {
  const c = Session.c;
  const labels: Record<string, number> = {};
  nodes.forEach((n, i) => { if ('label' in n) labels[n.label] = i; });
  for (let i = start; i < nodes.length; i++) {
    onStep?.(i);
    const n = nodes[i];
    if ('choice' in n) {
      const cn = n as { choice: Choice[]; prompt?: string };
      const idx = await choose(scene, cn.choice.map((ch) => fill(ch.t, c.heroName)), cn.prompt ? { t: cn.prompt } : undefined);
      const ch: Choice = cn.choice[idx];
      if (ch.set) Object.assign(c.flags, ch.set);
      if (ch.luc) applyLuc(c.lucifer, ch.luc);
      await Session.save();
      if (ch.reply) await runNodes(scene, ch.reply);
      if (ch.goto) { i = labels[ch.goto] - 1; }
      continue;
    }
    if ('t' in n) {
      const p = n.p === 'hero' ? heroPortrait() : n.p;
      await showLine(scene, { s: n.s ? fill(n.s, c.heroName) : undefined, p, t: fill(n.t, c.heroName) });
    } else if ('ifFlag' in n) { if (c.flags[n.ifFlag]) i = labels[n.goto]; }
    else if ('ifNot' in n) { if (!c.flags[n.ifNot]) i = labels[n.goto]; }
    else if ('goto' in n) { i = labels[n.goto]; }
    else if ('fx' in n) {
      if (n.fx === 'shake') scene.cameras.main.shake(260, 0.012);
      else if (n.fx === 'quake') scene.cameras.main.shake(900, 0.02);
      else if (n.fx === 'flash') scene.cameras.main.flash(500, 255, 120, 90);
      else scene.cameras.main.fadeIn(500);
      await new Promise((r) => scene.time.delayedCall(n.fx === 'quake' ? 900 : 350, r));
    } else if ('sfx' in n) Audio.play(n.sfx);
    else if ('music' in n) { if (n.music) Audio.music(n.music); else Audio.stopMusic(); }
    else if ('bg' in n) hooks.bg?.(n.bg);
    else if ('set' in n) Object.assign(c.flags, n.set);
    else if ('luc' in n) applyLuc(c.lucifer, n.luc);
    else if ('recruit' in n) { if (addRecruit(c, n.recruit)) Audio.play('join'); }
    else if ('contact' in n) c.lucifer.contacted = true;
    else if ('gold' in n) c.gold += n.gold;
  }
}

export class StoryScene extends Phaser.Scene {
  id = '';
  index = 0;
  bg!: Phaser.GameObjects.Image;
  constructor() { super('Story'); }
  init(d: { id: string; index?: number }) { this.id = d.id; this.index = d.index || 0; }
  async create() {
    const W = this.scale.width, H = this.scale.height;
    this.cameras.main.fadeIn(300);
    const nodes = SCRIPTS[this.id];
    // the scene's backdrop: last bg node before the resume point, else by script
    let bgName = this.id === 'seal' ? 'night' : this.id === 'b3_intro' || this.id === 'end1' ? 'cellar' : 'market';
    for (let i = 0; i < this.index && i < nodes.length; i++) { const n = nodes[i]; if ('bg' in n) bgName = n.bg; }
    this.bg = this.add.image(W / 2, H / 2, 'bg_market').setDisplaySize(W, H);
    this.add.rectangle(W / 2, H / 2, W, H, 0x0b0816, 0.25);
    const setBg = (b: string) => { const d = BG[b] || BG.market; this.bg.setTexture(d.key).setDisplaySize(W, H); if (d.tint) this.bg.setTint(d.tint); else this.bg.clearTint(); };
    setBg(bgName);
    // restore music on resume
    let music: string | null = this.id === 'seal' ? 'night' : this.id === 'b3_intro' ? 'boss' : 'town';
    for (let i = 0; i < this.index && i < nodes.length; i++) { const n = nodes[i]; if ('music' in n) music = n.music; }
    if (music) Audio.music(music);
    await runNodes(this, nodes, this.index, (i) => { this.index = i; Session.save({ kind: 'scene', id: this.id, index: i }); }, { bg: setBg });
    afterScript(this, this.id);
  }
}

export class ChapterEndScene extends Phaser.Scene {
  constructor() { super('ChapterEnd'); }
  create() {
    const W = this.scale.width, H = this.scale.height;
    const c = Session.c;
    this.cameras.main.fadeIn(400);
    Audio.music('victory');
    this.add.image(W / 2, H / 2, 'bg_dungeon').setDisplaySize(W, H).setTint(0x605080);
    panel(this, W / 2 - 460, 40, 920, H - 80);
    txt(this, W / 2, 90, 'Chapter 1 • Small Change', { size: 40, color: COL.gold, bold: true, origin: [0.5, 0.5] });
    txt(this, W / 2, 140, 'Complete', { size: 30, origin: [0.5, 0.5] });
    const rows = [
      `Companions: ${c.roster.length} (${c.roster.map((u) => u.name).join(', ')})`,
      `Gold: ${c.gold}`,
      `Turns taken: ${c.stats.turns}   Defeats: ${c.stats.defeats}   Retreats: ${c.stats.retreats}`,
      `Control: ${c.lucifer.control}`,
      'Chapter Replay is unlocked on the title screen (it uses its own save slot).',
      'Chapter 2 • The Flooded Border — in development.',
    ];
    rows.forEach((r, i) => txt(this, W / 2 - 400, 200 + i * 52, r, { size: 24, wrap: 800, color: i === 5 ? COL.violet : COL.text }));
    button(this, W / 2 - 160, H - 150, 320, 84, isReplay() ? 'Back to title' : 'Title screen', () => go(this, 'Title'));
  }
}
