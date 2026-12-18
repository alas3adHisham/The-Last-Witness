import Phaser from 'phaser';
import { Session } from '../game/session';
import { afterScript, go, isReplay, startChapter2, goHub } from '../game/flow';
import { Banter } from '../game/banter';
import { SCRIPTS, fill, type SNode, type Choice } from '../content/story';
import { showLine, choose, txt, COL, button, panel } from '../ui/ui';
import { Audio } from '../audio/audio';
import { addRecruit } from '../sim/campaign';
import type { LuciferState } from '../sim/lucifer';

const BG: Record<string, { key: string; tint?: number }> = {
  market: { key: 'bg_market' }, night: { key: 'bg_market', tint: 0x404a8a }, cellar: { key: 'bg_dungeon' },
  river: { key: 'bg_river' }, bridge: { key: 'bg_bridge' }, field: { key: 'bg_field' }, hill: { key: 'bg_hill' }, forest: { key: 'bg_forest' },
};

export function heroPortrait() { return Session.c.look === 'male' ? 'lead_m' : 'lead_f'; }

export function applyLuc(l: LuciferState, d: Partial<Record<'interest' | 'willingness' | 'seal' | 'control', number>>) {
  for (const [k, v] of Object.entries(d)) {
    const key = k as keyof typeof d;
    (l[key] as number) = Math.max(0, Math.min(100, (l[key] as number) + (v || 0)));
  }
}

/** Plays a list of story nodes on any scene (used by StoryScene and by Town/Battle for short scripts). */
export async function runNodes(scene: Phaser.Scene, nodes: SNode[], start = 0, onStep?: (i: number) => void, hooks: { bg?: (b: string) => void; cue?: (k: string) => void } = {}) {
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
    else if ('ifEq' in n) { if (c.flags[n.ifEq[0]] === n.ifEq[1]) i = labels[n.goto]; }
    else if ('ifGoldBelow' in n) { if (c.gold < n.ifGoldBelow) i = labels[n.goto]; }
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
    else if ('gold' in n) { if (!n.once || !c.flags[n.once]) { c.gold += n.gold; if (n.once) c.flags[n.once] = true; } }
    else if ('store' in n) { if (!c.flags[n.once]) { for (let k = 0; k < (n.n || 1); k++) c.storage.push(n.store); c.flags[n.once] = true; } }
    else if ('cue' in n) hooks.cue?.(n.cue);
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
    let bgName = this.id === 'seal' ? 'night' : this.id === 'b3_intro' || this.id === 'end1' || this.id === 'c2_open' ? 'cellar' : this.id.startsWith('c2_') ? 'river' : 'market';
    for (let i = 0; i < this.index && i < nodes.length; i++) { const n = nodes[i]; if ('bg' in n) bgName = n.bg; }
    this.bg = this.add.image(W / 2, H / 2, 'bg_market').setDisplaySize(W, H);
    this.add.rectangle(W / 2, H / 2, W, H, 0x0b0816, 0.25);
    const setBg = (b: string) => { const d = BG[b] || BG.market; this.bg.setTexture(d.key).setDisplaySize(W, H); if (d.tint) this.bg.setTint(d.tint); else this.bg.clearTint(); };
    setBg(bgName);
    // restore music on resume
    let music: string | null = this.id === 'seal' || this.id === 'c2_open' ? 'night' : this.id === 'b3_intro' || this.id === 'c2_pre06' ? 'boss' : 'town';
    for (let i = 0; i < this.index && i < nodes.length; i++) { const n = nodes[i]; if ('music' in n) music = n.music; }
    if (music) Audio.music(music);
    await runNodes(this, nodes, this.index, (i) => { this.index = i; Session.save({ kind: 'scene', id: this.id, index: i }); }, { bg: setBg, cue: (k) => Banter.hub(this, k) });
    afterScript(this, this.id);
  }
}

export class ChapterEndScene extends Phaser.Scene {
  chapter = 1;
  constructor() { super('ChapterEnd'); }
  init(d: { chapter?: number }) { this.chapter = d?.chapter || 1; }
  create() {
    const W = this.scale.width, H = this.scale.height;
    const c = Session.c;
    this.cameras.main.fadeIn(400);
    Audio.music('victory');
    this.add.image(W / 2, H / 2, this.chapter === 2 ? 'bg_river' : 'bg_dungeon').setDisplaySize(W, H).setTint(0x605080);
    panel(this, W / 2 - 460, 40, 920, H - 80);
    const ch2 = this.chapter === 2;
    txt(this, W / 2, 90, ch2 ? 'Chapter 2 • The Flooded Border' : 'Chapter 1 • Small Change', { size: 40, color: COL.gold, bold: true, origin: [0.5, 0.5] });
    txt(this, W / 2, 140, 'Complete', { size: 30, origin: [0.5, 0.5] });
    const districts = [c.flags.c2_north ? 'north infirmary' : '', c.flags.c2_south ? 'south machine shop' : ''].filter(Boolean).join(' and ') || 'none';
    const rows = ch2 ? [
      `Companions: ${c.roster.length} (${c.roster.map((u) => u.name).join(', ')})`,
      `Gold: ${c.gold}   Stores saved: ${c.flags.c2_stores ?? 0}/2   Districts saved: ${districts}`,
      `Purse: ${c.flags.purseKept ? (c.flags.purseRepaid ? 'kept, then repaid' : 'kept') : 'returned'}   ${c.flags.c2_hearing ? 'Public hearing held' : c.flags.c2_trade ? 'Olt traded for the maintenance key' : ''}`,
      'Chapter-clear save written. Free travel between Highwater and Bellford is open.',
      'Chapter 3 • The Imperial Foundry — in development.',
    ] : [
      `Companions: ${c.roster.length} (${c.roster.map((u) => u.name).join(', ')})`,
      `Gold: ${c.gold}`,
      `Turns taken: ${c.stats.turns}   Defeats: ${c.stats.defeats}   Retreats: ${c.stats.retreats}`,
      `Control: ${c.lucifer.control}`,
      'Chapter Replay is unlocked on the title screen (it uses its own save slot).',
    ];
    rows.forEach((r, i) => txt(this, W / 2 - 400, 200 + i * 56, r, { size: 24, wrap: 800, color: i === rows.length - 1 && ch2 ? COL.violet : COL.text }));
    if (ch2) {
      button(this, W / 2 - 330, H - 150, 320, 84, 'Continue (free travel)', () => goHub(this));
      button(this, W / 2 + 10, H - 150, 320, 84, isReplay() ? 'Back to title' : 'Title screen', () => go(this, 'Title'));
    } else {
      button(this, W / 2 - 330, H - 150, 320, 84, 'Continue: Chapter 2', () => startChapter2(this));
      button(this, W / 2 + 10, H - 150, 320, 84, isReplay() ? 'Back to title' : 'Title screen', () => go(this, 'Title'));
    }
  }
}
