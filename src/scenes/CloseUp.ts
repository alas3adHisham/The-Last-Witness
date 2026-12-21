// Close-up exchange view. It only REPLAYS an already-resolved event (attack or spell): skipping or
// speeding up can never change the result, because nothing is rolled here.
import Phaser from 'phaser';
import { txt, COL, bar, panel, button } from '../ui/ui';
import { Audio } from '../audio/audio';
import type { BEvent } from '../sim/battle';

export interface CUUnit { id: string; name: string; sprite: string; side: string; hp: number; maxHp: number; level: number; ranged?: boolean }
export interface CUData {
  ev: Extract<BEvent, { t: 'attack' } | { t: 'spell' }>;
  units: Record<string, CUUnit>;
  bg: string;
  xp?: { id: string; amount: number; toNext?: number }[];
  levelups?: string[];
  onDone: () => void;
}

const FX_BY_SPELL: Record<string, string> = { ember: 'ember', mend: 'mend', drain: 'drain', hellfire: 'hellfire' };

export class CloseUpScene extends Phaser.Scene {
  d!: CUData;
  speed = 1;
  finished = false;
  constructor() { super('CloseUp'); }
  init(d: CUData) { this.d = d; this.speed = 1; this.finished = false; }

  wait(ms: number) { return new Promise<void>((r) => this.time.delayedCall(ms / this.speed, () => r())); }
  tween(cfg: Phaser.Types.Tweens.TweenBuilderConfig) { return new Promise<void>((r) => this.tweens.add({ ...cfg, duration: (cfg.duration as number) / this.speed, onComplete: () => r() })); }

  async create() {
    const W = this.scale.width, H = this.scale.height;
    const d = this.d;
    this.add.rectangle(W / 2, H / 2, W, H, 0x000000, 1);
    const bgImg = this.add.image(W / 2, H / 2 - 40, 'bg_' + d.bg).setDisplaySize(W, (W * 180) / 320);
    void bgImg;
    this.add.rectangle(W / 2, H - 70, W, 140, 0x0b0816, 0.9);
    const ev = d.ev;
    const actor = d.units[ev.actor];
    const targets = ev.t === 'attack' ? [d.units[ev.target]] : ev.hits.map((h) => d.units[h.target]).filter(Boolean);
    const heal = ev.t === 'spell' && (ev.spell === 'mend' || ev.hits.some((h) => h.heal));
    const allySide = (u: CUUnit) => u.side === 'ally';
    // allies on the right, enemies on the left (16-bit convention)
    const place = (u: CUUnit, i: number, n: number, right: boolean) => {
      const x = right ? W * 0.72 + (i - (n - 1) / 2) * 120 : W * 0.28 + (i - (n - 1) / 2) * 120;
      const key = this.textures.exists('cu_' + u.sprite) ? 'cu_' + u.sprite : 'cu_soldier';
      const s = this.add.sprite(x, H - 150, key, 0).setOrigin(0.5, 1).setScale(n > 2 ? 2.2 : 3);
      if (!right) s.setFlipX(true);
      return s;
    };
    const aRight = allySide(actor);
    const aSpr = place(actor, 0, 1, aRight);
    const tSprs = heal && targets.length === 1 && targets[0].id === actor.id ? [aSpr] : targets.filter((t) => t.id !== actor.id || !heal).map((t, i, arr) => place(t, i, arr.length, heal ? aRight : !aRight));
    // nameplates with HP bars
    const plates: Record<string, { g: Phaser.GameObjects.Graphics; t: Phaser.GameObjects.Text; x: number; y: number; u: CUUnit }> = {};
    const plate = (u: CUUnit, x: number, y: number) => {
      panel(this, x, y, 380, 104);
      txt(this, x + 20, y + 14, `${u.name}  Lv${u.level}`, { size: 22, color: allySide(u) ? COL.blue : COL.red });
      const t = txt(this, x + 20, y + 52, `${u.hp}/${u.maxHp}`, { size: 22 });
      const g = bar(this, x + 140, y + 58, 220, 20, u.hp / u.maxHp, 0x57d26a);
      plates[u.id] = { g, t, x, y, u };
    };
    plate(actor, aRight ? W - 400 : 20, H - 124);
    if (targets[0] && targets[0].id !== actor.id) plate(targets[0], aRight ? 20 : W - 400, H - 124);
    const setHp = (id: string, hp: number) => {
      const p = plates[id];
      if (!p) return;
      p.t.setText(`${hp}/${p.u.maxHp}`);
      p.g.destroy();
      p.g = bar(this, p.x + 140, p.y + 58, 220, 20, hp / p.u.maxHp, hp / p.u.maxHp < 0.3 ? 0xe84a4a : 0x57d26a);
    };
    if (ev.t === 'attack' && ev.label) txt(this, W / 2, 40, ev.label, { size: 34, color: COL.red, bold: true, origin: [0.5, 0.5], stroke: true });
    if (ev.t === 'spell') txt(this, W / 2, 40, `${ev.spell === 'hellfire' ? 'Hellfire' : ev.spell[0].toUpperCase() + ev.spell.slice(1)}${ev.spell !== 'hellfire' ? ' ' + 'I'.repeat(ev.rank) : ''}`, { size: 34, color: ev.spell === 'mend' ? COL.green : COL.violet, bold: true, origin: [0.5, 0.5], stroke: true });
    // tap anywhere: first tap speeds up, Skip button ends immediately (result is already decided)
    button(this, W - 214, 10, 200, 84, 'Skip ▶▶', () => this.done(), { sfx: 'back' });
    this.input.on('pointerup', (_p: unknown, over: unknown[]) => { if (!over.length) this.speed = 3; });
    this.input.keyboard?.on('keydown', (e: KeyboardEvent) => { if (e.code === 'Escape' || e.code === 'KeyX') this.done(); else this.speed = 3; });
    this.cameras.main.fadeIn(150);
    await this.wait(350);

    if (ev.t === 'attack') {
      const tSpr = tSprs[0];
      for (const st of ev.strikes) {
        if (this.finished) return;
        if (st.second) { txt(this, W / 2, 90, 'Second strike!', { size: 30, color: COL.gold, origin: [0.5, 0.5], stroke: true }); await this.wait(300); }
        aSpr.setFrame(1);
        await this.wait(220);
        const ranged = !!actor.ranged;
        const dir = aRight ? -1 : 1;
        if (ranged) {
          Audio.play('arrow');
          aSpr.setFrame(2);
          const arrow = this.add.image(aSpr.x + dir * 40, aSpr.y - 160, 'fx_arrow').setScale(3).setFlipX(dir < 0);
          await this.tween({ targets: arrow, x: tSpr.x - dir * 30, duration: 260 });
          arrow.destroy();
        } else {
          Audio.play('swing');
          const ox = aSpr.x;
          aSpr.setFrame(2);
          await this.tween({ targets: aSpr, x: tSpr.x - dir * 150, duration: 160 });
          this.time.delayedCall(260 / this.speed, () => this.tweens.add({ targets: aSpr, x: ox, duration: 220 / this.speed }));
        }
        if (st.result === 'miss') {
          Audio.play('miss');
          await this.tween({ targets: tSpr, x: tSpr.x - dir * 60, duration: 120, yoyo: true });
          this.float(tSpr.x, tSpr.y - 300, 'MISS', COL.dim);
        } else {
          Audio.play(st.result === 'crit' ? 'crit' : 'hit');
          if (st.result === 'crit') { this.cameras.main.flash(120, 255, 255, 255); this.float(W / 2, 140, 'Critical hit!', COL.gold); }
          const fx = this.add.sprite(tSpr.x, tSpr.y - 140, 'fx_slash').setScale(3);
          fx.play('fx_slash'); fx.once('animationcomplete', () => fx.destroy());
          tSpr.setFrame(3);
          this.cameras.main.shake(140, st.result === 'crit' ? 0.012 : 0.006);
          this.float(tSpr.x, tSpr.y - 300, `${st.damage}`, st.result === 'crit' ? COL.gold : '#ffffff');
          setHp(st.target, st.hpAfter);
          await this.wait(320);
          if (st.hpAfter > 0) tSpr.setFrame(0);
        }
        aSpr.setFrame(0);
        await this.wait(260);
        if (st.hpAfter <= 0) { Audio.play('defeat'); await this.tween({ targets: tSpr, alpha: 0, y: tSpr.y + 20, duration: 500 }); }
      }
    } else {
      // spell
      aSpr.setFrame(1);
      Audio.play(ev.spell === 'mend' ? 'mend' : ev.spell === 'hellfire' ? 'hellfire' : ev.spell === 'drain' ? 'drain' : 'ember');
      if (ev.spell === 'hellfire') this.cameras.main.flash(300, 200, 40, 40);
      await this.wait(300);
      aSpr.setFrame(2);
      const fxKey = 'fx_' + (FX_BY_SPELL[ev.spell] || 'ember');
      for (const [i, h] of ev.hits.entries()) {
        const spr = tSprs[Math.min(i, tSprs.length - 1)] || aSpr;
        const fx = this.add.sprite(spr.x, spr.y - 140, fxKey).setScale(3);
        fx.play(fxKey); fx.once('animationcomplete', () => fx.destroy());
        if (!h.heal && h.amount > 0) spr.setFrame(3);
        this.float(spr.x, spr.y - 300, h.heal ? `+${h.amount}` : `${h.amount}`, h.heal ? COL.green : '#ffffff');
        setHp(h.target, h.hpAfter);
      }
      if (!ev.hits.length) this.float(W / 2, H / 2, 'No effect', COL.dim);
      await this.wait(700);
      for (const [i, h] of ev.hits.entries()) {
        const spr = tSprs[Math.min(i, tSprs.length - 1)];
        if (!spr) continue;
        if (h.hpAfter <= 0 && !h.heal) { Audio.play('defeat'); this.tweens.add({ targets: spr, alpha: 0, duration: 500 / this.speed }); } else spr.setFrame(0);
      }
      aSpr.setFrame(0);
      await this.wait(400);
    }
    // experience
    for (const x of d.xp || []) {
      if (this.finished) return;
      const u = d.units[x.id];
      if (!u) continue;
      txt(this, W / 2, H / 2 - 60, `${u.name} gains ${x.amount} XP${x.toNext != null ? ` • ${x.toNext} to next level` : ''}`, { size: 30, color: COL.gold, origin: [0.5, 0.5], stroke: true });
      Audio.play('coin');
      await this.wait(650);
    }
    await this.wait(250);
    this.done();
  }

  float(x: number, y: number, s: string, color: string) {
    const t = txt(this, x, y, s, { size: 44, color, bold: true, origin: [0.5, 0.5], stroke: true });
    this.tweens.add({ targets: t, y: y - 50, alpha: 0, delay: 500 / this.speed, duration: 500 / this.speed, onComplete: () => t.destroy() });
  }

  done() {
    if (this.finished) return;
    this.finished = true;
    const cb = this.d.onDone;
    this.scene.stop();
    cb();
  }
}
