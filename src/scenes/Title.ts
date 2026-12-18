import Phaser from 'phaser';
import { Session } from '../game/session';
import { resumeGame } from '../game/flow';
import { txt, button, panel, MenuNav, COL, choose, toast, type Btn } from '../ui/ui';
import { Audio } from '../audio/audio';
import { askName, openCodePanel } from '../ui/html';
import { SLOT_IDS, REPLAY_SLOT, type SlotId } from '../save/format';
import { summarize } from '../save/format';

function backdrop(scene: Phaser.Scene, dim = 0.55) {
  const W = scene.scale.width, H = scene.scale.height;
  scene.add.image(W / 2, H / 2, 'bg_market').setDisplaySize(W, H);
  scene.add.rectangle(W / 2, H / 2, W, H, 0x0b0816, dim);
}

export class TitleScene extends Phaser.Scene {
  constructor() { super('Title'); }
  async create() {
    const W = this.scale.width, H = this.scale.height;
    this.cameras.main.fadeIn(300);
    backdrop(this, 0.45);
    Audio.music('title');
    // hero and the shadow behind them
    const luc = this.add.sprite(W * 0.24, H - 40, 'cu_lucifer', 0).setOrigin(0.5, 1).setScale(3.2).setAlpha(0.28).setTint(0x804050);
    this.tweens.add({ targets: luc, alpha: 0.4, yoyo: true, repeat: -1, duration: 2600 });
    this.add.sprite(W * 0.24, H - 30, 'cu_lead_f', 0).setOrigin(0.5, 1).setScale(3).setFlipX(true);
    txt(this, W * 0.66, 120, 'THE LAST WITNESS', { size: 64, color: COL.gold, bold: true, origin: [0.5, 0.5], stroke: true });
    txt(this, W * 0.66, 182, 'Chapter 1 • Small Change  ·  Chapter 2 • The Flooded Border', { size: 28, color: COL.text, origin: [0.5, 0.5], stroke: true });
    const items: Btn[] = [];
    const bx = W * 0.66 - 230, bw = 460, bh = 84;
    let y = 240;
    const add = (label: string, fn: () => void) => { const b = button(this, bx, y, bw, bh, label, fn, { size: 30 }); items.push(b); y += bh + 14; return b; };
    const last = this.registry.get('lastSlot') as SlotId | undefined ?? (Session.meta.lastSlot as SlotId | undefined);
    const lastFile = last ? await Session.store.load(last) : null;
    if (lastFile) {
      const s = summarize(lastFile);
      add(`Continue: ${s.heroName} (${s.where})`, async () => { if (await Session.load(last!)) resumeGame(this); }).label.setFontSize(24);
    }
    add('New Game / Load', () => this.scene.start('Slots'));
    if (Session.replayUnlocked) add('Chapter Replay', () => this.scene.start('Slots', { replay: true }));
    add('Settings', () => this.scene.start('Settings'));
    new MenuNav(this, items);
    txt(this, W - 16, H - 14, `v${__APP_VERSION__} • offline ready`, { size: 18, color: COL.dim, origin: [1, 1] });
  }
}


export class SlotsScene extends Phaser.Scene {
  replay = false;
  constructor() { super('Slots'); }
  init(d: { replay?: boolean }) { this.replay = !!d?.replay; }
  async create() {
    const W = this.scale.width, H = this.scale.height;
    backdrop(this, 0.7);
    txt(this, W / 2, 50, this.replay ? 'Chapter Replay (separate save slot)' : 'Choose a save slot', { size: 36, color: COL.gold, origin: [0.5, 0.5], bold: true });
    const items: Btn[] = [];
    const slots: SlotId[] = this.replay ? [REPLAY_SLOT] : [...SLOT_IDS];
    const cardW = Math.min(1100, W - 80), cardH = 150;
    let y = 100;
    for (const slot of slots) {
      const f = await Session.store.load(slot);
      const x = (W - cardW) / 2;
      panel(this, x, y, cardW, cardH);
      const label = slot === REPLAY_SLOT ? 'Replay' : `Slot ${slot.slice(4)}`;
      if (f) {
        const s = summarize(f);
        txt(this, x + 30, y + 24, `${label}: ${s.heroName}`, { size: 30, color: COL.gold });
        txt(this, x + 30, y + 66, `Chapter ${s.chapter} • ${s.where} • Lv ${s.level} • ${s.gold} gold${f.campaign.lucifer.contacted ? ` • Control ${s.control}` : ''}`, { size: 22, color: COL.text });
        txt(this, x + 30, y + 100, `Saved ${new Date(s.savedAt).toLocaleString()}`, { size: 18, color: COL.dim });
        items.push(button(this, x + cardW - 470, y + 33, 150, 84, 'Play', async () => { if (await Session.load(slot)) resumeGame(this); }));
        items.push(button(this, x + cardW - 310, y + 33, 150, 84, 'Code', () => openCodePanel(this, slot, () => this.scene.restart({ replay: this.replay }))));
        items.push(button(this, x + cardW - 150 - 10, y + 33, 150, 84, 'Delete', async () => {
          const i = await choose(this, ['Keep it', `Delete ${s.heroName} forever`], { t: `Delete ${label}? This cannot be undone.` });
          if (i === 1) { await Session.store.remove(slot); this.scene.restart({ replay: this.replay }); }
        }, { color: 0x3a1a2a }));
      } else {
        txt(this, x + 30, y + 24, `${label}: empty`, { size: 30, color: COL.dim });
        txt(this, x + 30, y + 70, this.replay ? 'Replay a chapter without touching your main saves.' : 'Start a new journey here.', { size: 22, color: COL.text });
        items.push(button(this, x + cardW - 330, y + 33, 160, 84, 'New', async () => {
          if (this.replay && Session.ch2Snapshot) {
            const i = await choose(this, ['Replay Chapter 1 (new game)', 'Replay Chapter 2 (sandbox copy of your story)', 'Cancel'], { t: 'Which chapter?' });
            if (i === 1) { if (await Session.startCh2Replay(slot)) resumeGame(this); return; }
            if (i !== 0) return;
          }
          this.scene.start('NewGame', { slot });
        }));
        items.push(button(this, x + cardW - 160 - 10, y + 33, 150, 84, 'Restore', () => openCodePanel(this, slot, () => this.scene.restart({ replay: this.replay }))));
      }
      y += cardH + 18;
    }
    items.push(button(this, 30, H - 94, 220, 84, 'Back', () => this.scene.start('Title'), { sfx: 'back' }));
    new MenuNav(this, items, () => this.scene.start('Title'));
  }
}

export class SettingsScene extends Phaser.Scene {
  constructor() { super('Settings'); }
  create() {
    const W = this.scale.width, H = this.scale.height;
    backdrop(this, 0.75);
    txt(this, W / 2, 60, 'Settings', { size: 40, color: COL.gold, origin: [0.5, 0.5], bold: true });
    const st = Session.settings;
    const rows: [keyof typeof st, string][] = [['sound', 'Sound effects'], ['music', 'Music'], ['fastBattle', 'Fast enemy turns'], ['skipCloseups', 'Skip battle close-ups'], ['banter', "Lucifer's remarks (banter)"]];
    const items: Btn[] = [];
    rows.forEach(([k, label], i) => {
      const b = button(this, W / 2 - 300, 130 + i * 92, 600, 84, `${label}: ${st[k] ? 'ON' : 'OFF'}`, () => {
        st[k] = !st[k] as never;
        b.setLabel(`${label}: ${st[k] ? 'ON' : 'OFF'}`);
        Session.saveSettings();
        if (k === 'music' && st.music) { const t = Audio.current; Audio.stopMusic(); Audio.music(t || 'title'); }
      });
      items.push(b);
    });
    txt(this, W / 2, 120 + rows.length * 92 + 10, `Saves: ${Session.store.kind}. Progress saves automatically after every turn, story event and decision.`, { size: 20, color: COL.dim, origin: [0.5, 0], wrap: 900, align: 'center' });
    items.push(button(this, 30, H - 94, 220, 84, 'Back', () => this.scene.start('Title'), { sfx: 'back' }));
    new MenuNav(this, items, () => this.scene.start('Title'));
  }
}

export class NewGameScene extends Phaser.Scene {
  slot: SlotId = 'slot1';
  constructor() { super('NewGame'); }
  init(d: { slot: SlotId }) { this.slot = d.slot; }
  create() {
    const W = this.scale.width, H = this.scale.height;
    backdrop(this, 0.7);
    txt(this, W / 2, 50, 'Who walks into Bellford market this morning?', { size: 32, color: COL.gold, origin: [0.5, 0.5] });
    let look: 'male' | 'female' = 'female';
    let name = 'Ada';
    const cards: { look: 'male' | 'female'; g: Phaser.GameObjects.Graphics; x: number }[] = [];
    const cw = 300, ch = 400;
    const draw = () => cards.forEach((c) => { c.g.clear(); c.g.lineStyle(6, c.look === look ? 0xf2c84b : 0x5a4c86).strokeRoundedRect(c.x, 100, cw, ch, 12); });
    (['female', 'male'] as const).forEach((lk, i) => {
      const x = W / 2 - cw - 30 + i * (cw + 60);
      panel(this, x, 100, cw, ch);
      this.add.sprite(x + cw / 2, 100 + ch - 30, lk === 'male' ? 'cu_lead_m' : 'cu_lead_f', 0).setOrigin(0.5, 1).setScale(2.4);
      const g = this.add.graphics();
      cards.push({ look: lk, g, x });
      this.add.zone(x + cw / 2, 100 + ch / 2, cw, ch).setInteractive().on('pointerup', () => { look = lk; draw(); Audio.play('cursor'); });
    });
    draw();
    const nameBtn = button(this, W / 2 - 330, H - 190, 420, 84, `Name: ${name}`, async () => { name = await askName(this, name); nameBtn.setLabel(`Name: ${name}`); });
    const begin = button(this, W / 2 + 110, H - 190, 220, 84, 'Begin', async () => {
      await Session.start(this.slot, name, look);
      this.cameras.main.fadeOut(400);
      this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start('Town', { x: 12, y: 14, dir: 'up' }));
    });
    const back = button(this, 30, H - 94, 220, 84, 'Back', () => this.scene.start('Slots'), { sfx: 'back' });
    const nav = new MenuNav(this, [nameBtn, begin, back], () => this.scene.start('Slots'), true);
    this.input.keyboard?.on('keydown', (e: KeyboardEvent) => { if (e.code === 'KeyQ' || e.code === 'KeyE') { look = look === 'male' ? 'female' : 'male'; draw(); } });
    txt(this, W / 2, H - 100, 'Tap a portrait to choose. Both are ordinary people with a sword and a breakfast errand.', { size: 20, color: COL.dim, origin: [0.5, 0.5] });
    void nav; void toast;
  }
}
