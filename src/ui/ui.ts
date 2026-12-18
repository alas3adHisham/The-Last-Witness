// UI toolkit: original 16-bit style windows, large touch buttons (>= 48 CSS px), dialogue with
// portraits and typewriter text, choices, and keyboard navigation for every menu.
import Phaser from 'phaser';
import { Audio } from '../audio/audio';

export const FONT = 'Atkinson, "Segoe UI", Roboto, Arial, sans-serif';
export const COL = {
  fill: 0x15112a, fill2: 0x221b40, frame: 0xe9dcae, frameDark: 0x5a4c86, text: '#f4efe0', dim: '#a49cc4',
  gold: '#f2c84b', red: '#ff6a6a', green: '#7ef09a', blue: '#8ac8ff', violet: '#c49cff', disabled: '#6c6590',
};

export interface TextOpts { size?: number; color?: string; bold?: boolean; wrap?: number; align?: 'left' | 'center' | 'right'; origin?: [number, number]; stroke?: boolean }

export function txt(scene: Phaser.Scene, x: number, y: number, s: string, o: TextOpts = {}) {
  const t = scene.add.text(x, y, s, {
    fontFamily: FONT, fontSize: `${o.size ?? 26}px`, color: o.color ?? COL.text, fontStyle: o.bold ? 'bold' : 'normal',
    align: o.align ?? 'left', wordWrap: o.wrap ? { width: o.wrap, useAdvancedWrap: true } : undefined,
    stroke: o.stroke ? '#0b0816' : undefined, strokeThickness: o.stroke ? 5 : 0, lineSpacing: 4,
  });
  // crisp, smooth text even though the game itself renders pixel art with nearest-neighbour filtering
  t.setResolution(2);
  t.texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
  if (o.origin) t.setOrigin(o.origin[0], o.origin[1]);
  return t;
}

/** A framed window: double border, dark indigo fill. */
export function panel(scene: Phaser.Scene, x: number, y: number, w: number, h: number, alpha = 0.94) {
  const g = scene.add.graphics();
  g.fillStyle(COL.fill, alpha).fillRoundedRect(x, y, w, h, 10);
  g.lineStyle(4, COL.frameDark, 1).strokeRoundedRect(x + 2, y + 2, w - 4, h - 4, 9);
  g.lineStyle(2, COL.frame, 1).strokeRoundedRect(x + 6, y + 6, w - 12, h - 12, 7);
  return g;
}

export interface Btn extends Phaser.GameObjects.Container {
  setEnabled(on: boolean, reason?: string): Btn;
  setLabel(s: string): Btn;
  setSelected(on: boolean): Btn;
  enabledFlag: boolean;
  reason?: string;
  fire(): void;
  bg: Phaser.GameObjects.Graphics;
  label: Phaser.GameObjects.Text;
}

export interface BtnOpts { icon?: string; size?: number; color?: number; onDisabled?: (reason?: string) => void; align?: 'center' | 'left'; sfx?: string }

/** Button with a generous hit area. Disabled buttons still respond to taps by explaining why. */
export function button(scene: Phaser.Scene, x: number, y: number, w: number, h: number, label: string, onClick: () => void, o: BtnOpts = {}): Btn {
  const c = scene.add.container(x, y) as Btn;
  const bg = scene.add.graphics();
  c.bg = bg;
  c.enabledFlag = true;
  let selected = false;
  const draw = (pressed = false) => {
    bg.clear();
    const fill = !c.enabledFlag ? 0x1c1830 : pressed ? 0x4a3c8a : selected ? 0x342a66 : (o.color ?? COL.fill2);
    bg.fillStyle(fill, 0.97).fillRoundedRect(0, 0, w, h, 10);
    bg.lineStyle(3, selected ? 0xf2c84b : c.enabledFlag ? COL.frame : 0x4a4466, 1).strokeRoundedRect(1.5, 1.5, w - 3, h - 3, 9);
  };
  c.add(bg);
  let lx = o.align === 'left' ? 18 : w / 2;
  if (o.icon) {
    const ic = scene.add.image(o.align === 'left' ? 34 : 34, h / 2, o.icon).setScale(Math.min(2, (h - 12) / 32));
    c.add(ic);
    if (o.align === 'left') lx = 64;
    else lx = w / 2 + 18;
  }
  const t = txt(scene, lx, h / 2, label, { size: o.size ?? 26, origin: [o.align === 'left' ? 0 : 0.5, 0.5] });
  c.label = t;
  c.add(t);
  draw();
  c.setSize(w, h);
  const zone = scene.add.zone(w / 2, h / 2, w, h).setInteractive({ useHandCursor: true });
  c.add(zone);
  c.fire = () => {
    if (!c.enabledFlag) { Audio.play('deny'); o.onDisabled?.(c.reason); return; }
    Audio.play(o.sfx ?? 'select');
    onClick();
  };
  zone.on('pointerdown', () => draw(true));
  zone.on('pointerout', () => draw(false));
  zone.on('pointerup', () => { draw(false); c.fire(); });
  c.setEnabled = (on, reason) => { c.enabledFlag = on; c.reason = reason; t.setColor(on ? COL.text : COL.disabled); draw(); return c; };
  c.setLabel = (s) => { t.setText(s); return c; };
  c.setSelected = (on) => { selected = on; draw(); return c; };
  return c;
}

/** Keyboard navigation for a vertical (or horizontal) list of buttons. */
export class MenuNav {
  i = 0;
  private keys: Phaser.Input.Keyboard.Key[] = [];
  constructor(private scene: Phaser.Scene, public items: Btn[], private onBack?: () => void, horizontal = false) {
    const kb = scene.input.keyboard;
    if (!kb) return;
    const prev = horizontal ? 'LEFT' : 'UP', nxt = horizontal ? 'RIGHT' : 'DOWN';
    const handler = (e: KeyboardEvent) => {
      if (!this.items.length) return;
      if (e.code === `Arrow${prev[0] + prev.slice(1).toLowerCase()}` || (!horizontal && e.code === 'KeyW')) this.move(-1);
      else if (e.code === `Arrow${nxt[0] + nxt.slice(1).toLowerCase()}` || (!horizontal && e.code === 'KeyS')) this.move(1);
      else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyZ') this.items[this.i]?.fire();
      else if (e.code === 'Escape' || e.code === 'Backspace' || e.code === 'KeyX') this.onBack?.();
    };
    kb.on('keydown', handler);
    this.dispose = () => kb.off('keydown', handler);
    this.move(0);
  }
  dispose: () => void = () => {};
  move(d: number) {
    if (!this.items.length) return;
    this.items[this.i]?.setSelected(false);
    this.i = (this.i + d + this.items.length) % this.items.length;
    this.items[this.i].setSelected(true);
    if (d) Audio.play('cursor');
  }
}

export interface Line { s?: string; p?: string; t: string }

/** Read-only UI state on window for the automated browser tests (dialog open, choice options, menu rows). */
const probe = window as unknown as { __dialogs: number; __choice: string[] | null; __menu: string[] | null };
probe.__dialogs = 0; probe.__choice = null; probe.__menu = null;

/** Bottom dialogue box with portrait and typewriter. Tap (or Enter) completes, then advances. */
export function showLine(scene: Phaser.Scene, line: Line, depth = 1000): Promise<void> {
  probe.__dialogs++;
  return new Promise<void>((resolve) => {
    const W = scene.scale.width, H = scene.scale.height;
    const h = 210, y = H - h - 14, x = 20, w = W - 40;
    const root = scene.add.container(0, 0).setDepth(depth).setScrollFactor(0);
    const blocker = scene.add.zone(W / 2, H / 2, W, H).setInteractive();
    root.add(blocker);
    root.add(panel(scene, x, y, w, h));
    let tx = x + 30;
    if (line.p && scene.textures.exists('portrait_' + line.p)) {
      const pf = scene.add.graphics();
      pf.fillStyle(0x0b0816, 1).fillRect(x + 22, y + 22, 166, 166);
      pf.lineStyle(3, COL.frame, 1).strokeRect(x + 22, y + 22, 166, 166);
      root.add(pf);
      const img = scene.add.image(x + 105, y + 105, 'portrait_' + line.p).setScale(2);
      if (line.p === 'lucifer') img.setTint(0xffe0e0);
      root.add(img);
      tx = x + 210;
    }
    if (line.s) root.add(txt(scene, tx, y + 22, line.s, { size: 26, color: line.s === 'Lucifer' ? COL.red : line.s === 'Tip' ? COL.blue : COL.gold, bold: true }));
    const body = txt(scene, tx, y + (line.s ? 62 : 34), '', { size: 28, wrap: x + w - tx - 40, color: line.s ? COL.text : '#d8d0f0' });
    root.add(body);
    const more = txt(scene, x + w - 46, y + h - 46, '▼', { size: 24, color: COL.gold });
    more.setVisible(false);
    root.add(more);
    scene.tweens.add({ targets: more, y: more.y + 6, yoyo: true, repeat: -1, duration: 400 });
    const full = line.t;
    let shown = 0;
    let done = false;
    const timer = scene.time.addEvent({
      delay: 18, loop: true, callback: () => {
        shown = Math.min(full.length, shown + 2);
        body.setText(full.slice(0, shown));
        if (shown >= full.length) { timer.remove(); done = true; more.setVisible(true); }
      },
    });
    const advance = () => {
      if (!done) { timer.remove(); body.setText(full); done = true; more.setVisible(true); return; }
      cleanup();
      Audio.play('cursor');
      root.destroy();
      probe.__dialogs--;
      resolve();
    };
    blocker.on('pointerup', advance);
    const key = (e: KeyboardEvent) => { if (['Enter', 'Space', 'KeyZ', 'Escape', 'KeyX'].includes(e.code)) advance(); };
    scene.input.keyboard?.on('keydown', key);
    const cleanup = () => scene.input.keyboard?.off('keydown', key);
  });
}

export async function showLines(scene: Phaser.Scene, lines: Line[]) { for (const l of lines) await showLine(scene, l); }

/** A choice list. Returns the chosen index. Optional prompt line shown above. */
export function choose(scene: Phaser.Scene, options: string[], prompt?: Line, depth = 1100): Promise<number> {
  return new Promise((resolve) => {
    const W = scene.scale.width, H = scene.scale.height;
    const root = scene.add.container(0, 0).setDepth(depth).setScrollFactor(0);
    root.add(scene.add.zone(W / 2, H / 2, W, H).setInteractive());
    const bw = Math.min(900, W - 80), bh = 84, gap = 10;
    const total = options.length * (bh + gap);
    let top = H / 2 - total / 2;
    if (prompt) {
      const ph = 120;
      top = Math.max(150, top + 40);
      root.add(panel(scene, (W - bw) / 2, top - ph - 20, bw, ph));
      root.add(txt(scene, W / 2, top - ph / 2 - 20, (prompt.s ? prompt.s + ': ' : '') + prompt.t, { size: 26, wrap: bw - 60, align: 'center', origin: [0.5, 0.5] }));
    }
    probe.__choice = options;
    const btns = options.map((o, i) => {
      const b = button(scene, (W - bw) / 2, top + i * (bh + gap), bw, bh, o, () => { probe.__choice = null; nav.dispose(); root.destroy(); resolve(i); }, { size: 26 });
      root.add(b);
      return b;
    });
    const nav = new MenuNav(scene, btns);
  });
}

export function toast(scene: Phaser.Scene, s: string, color = COL.text, ms = 1800) {
  const W = scene.scale.width;
  const t = txt(scene, W / 2, 96, s, { size: 26, color, origin: [0.5, 0.5], stroke: true, wrap: W - 200, align: 'center' }).setDepth(2000).setScrollFactor(0);
  scene.tweens.add({ targets: t, alpha: 0, y: 70, delay: ms, duration: 400, onComplete: () => t.destroy() });
  return t;
}

/** Horizontal bar (HP/MP/XP/Control). */
export function bar(scene: Phaser.Scene, x: number, y: number, w: number, h: number, frac: number, color: number) {
  const g = scene.add.graphics();
  g.fillStyle(0x0b0816, 1).fillRect(x, y, w, h);
  g.fillStyle(color, 1).fillRect(x + 2, y + 2, Math.max(0, (w - 4) * Math.max(0, Math.min(1, frac))), h - 4);
  g.lineStyle(2, COL.frame, 0.8).strokeRect(x, y, w, h);
  return g;
}

export function fadeTo(scene: Phaser.Scene, key: string, data?: object, ms = 280) {
  scene.cameras.main.fadeOut(ms, 0, 0, 0);
  scene.cameras.main.once('camerafadeoutcomplete', () => scene.scene.start(key, data));
}

export interface MenuRow { label: string; enabled?: boolean; reason?: string; icon?: string }

/**
 * A modal list menu with a Back button. Resolves to the chosen row index, or -1 for Back.
 * Two columns when there are many rows. Disabled rows explain themselves when tapped.
 */
export function menu(scene: Phaser.Scene, title: string, rows: MenuRow[], o: { info?: string; depth?: number; back?: string } = {}): Promise<number> {
  return new Promise((resolve) => {
    const W = scene.scale.width, H = scene.scale.height;
    const depth = o.depth ?? 1200;
    const root = scene.add.container(0, 0).setDepth(depth).setScrollFactor(0);
    root.add(scene.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.45).setInteractive());
    // 84 game px is about 48 CSS px on a typical landscape phone (720 game px over ~410 CSS px)
    const bh = 84, gap = 8;
    const infoH = o.info ? 64 : 0;
    const maxPerCol = Math.max(1, Math.floor((H - 90 - infoH - bh - 40) / (bh + gap)));
    const cols = Math.min(3, Math.ceil(rows.length / maxPerCol));
    const bw = cols >= 2 ? Math.min(560, (W - 80 - (cols - 1) * 20) / cols) : Math.min(820, W - 100);
    const perCol = Math.ceil(rows.length / cols);
    const ph = 90 + infoH + perCol * (bh + gap) + bh + 30;
    const pw = cols * bw + (cols - 1) * 20 + 60;
    const px = (W - pw) / 2, py = Math.max(8, (H - ph) / 2);
    root.add(panel(scene, px, py, pw, Math.min(H - 16, ph)));
    root.add(txt(scene, W / 2, py + 40, title, { size: 30, color: COL.gold, bold: true, origin: [0.5, 0.5] }));
    if (o.info) root.add(txt(scene, W / 2, py + 76, o.info, { size: 21, color: COL.dim, origin: [0.5, 0], wrap: pw - 60, align: 'center' }));
    probe.__menu = rows.map((r) => r.label);
    const done = (i: number) => { probe.__menu = null; nav.dispose(); root.destroy(); resolve(i); };
    const btns: Btn[] = rows.map((r, i) => {
      const col = Math.floor(i / perCol), row = i % perCol;
      const b = button(scene, px + 30 + col * (bw + 20), py + 80 + infoH + row * (bh + gap), bw, bh, r.label, () => done(i),
        { size: 23, align: 'left', icon: r.icon, onDisabled: (why) => toast(scene, why || 'Not now.', COL.red) });
      if (r.enabled === false) b.setEnabled(false, r.reason);
      root.add(b);
      return b;
    });
    const back = button(scene, W / 2 - 130, py + 80 + infoH + perCol * (bh + gap) + 6, 260, bh, o.back ?? 'Back', () => done(-1), { sfx: 'back', icon: 'icon_back' });
    root.add(back);
    btns.push(back);
    const nav = new MenuNav(scene, btns, () => done(-1));
  });
}
