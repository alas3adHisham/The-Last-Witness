// Tactical battle view. All rules live in src/sim; this scene only asks the sim for legal options,
// sends the player's choices, and replays the resulting event log. It autosaves after every turn,
// every move and every action, so a closed app resumes mid-turn (including an uncommitted move).
import Phaser from 'phaser';
import { Session } from '../game/session';
import { endBattle } from '../game/flow';
import { BATTLES } from '../content/battles';
import { SCRIPTS } from '../content/story';
import {
  type BattleState, type BEvent, type Action, beginTurn, current, reachFor, moveCurrent, undoMove, commands, attackTargets,
  spellCenters, spellAffected, borrowedOptions, askLucifer, act, equip, discard, answerOffer, unitById, isFoe, isFriend, previewDamage,
  normalizeBattle, stayTarget, sitesOf, forecast, pullDestination, type Site, type Pick,
} from '../sim/battle';
import { BELLS, canAbandon, abandonSecondBank, luciferWheelHint, DISTRICT, RAFT_DEADLINE, storesSaved } from '../content/ch2';
import { Banter, showHistory } from '../game/banter';
import { compareText, slotTag } from '../ui/gear';
import { runAiTurn } from '../sim/ai';
import { playerTurn } from '../sim/autoplay';
import { idx, pathTo, manhattan, threatArea, tilesInRange, terrainAt } from '../sim/movement';
import { type Unit, attackRange, className, knownSpells, totalAtk, canEquip, canWear, defOf, weaponOf, accessoryOf, xpToNext, XP_PER_LEVEL } from '../sim/units';

/** Floating XP text: the gain plus what is still needed for the next level. */
const xpFloat = (amount: number, toNext?: number) => (toNext != null ? `+${amount} XP (${toNext} to next Lv)` : `+${amount} XP`);
import { ITEMS, SPELLS, MAX_ITEMS, type SpellId } from '../sim/data';
import { COVER, TERRAIN_NAMES } from '../sim/terrain';
import { commitPermanent } from '../sim/campaign';
import { coverFor, spellArea } from '../sim/combat';
import { tileFrame } from './Boot';
import { drawDepth } from '../ui/depth';
import { drawDecor, variantOf, footShadow, addLighting } from '../ui/decor';
import { runNodes } from './Story';
import type { CUData, CUUnit } from './CloseUp';
import { txt, button, panel, showLine, choose, toast, menu, COL, bar, MenuNav, type Btn } from '../ui/ui';
import { Audio } from '../audio/audio';

const T = 32, S = 2, D = T * S;
type Mode = 'busy' | 'move' | 'command' | 'target' | 'spell' | 'borrowed';
interface USpr { spr: Phaser.GameObjects.Sprite; base: Phaser.GameObjects.Ellipse; hp: Phaser.GameObjects.Graphics; dir: string }

const AI_HINT: Record<string, string> = {
  guard: 'Guard: holds position until someone comes close or attacks it.',
  ambush: 'Ambush: waits in cover until you come near.',
  hunter: 'Hunter: goes after the weakest target it can reach.',
  archer: 'Archer: keeps its distance and shoots from range.',
  medic: 'Medic: heals hurt allies first.',
  aggressive: 'Aggressive: advances and attacks.',
  extractor: 'Marks a 3x3 sigil, then detonates it next turn. Step out of the purple tiles.',
  still: 'Not moving.',
};

export class BattleScene extends Phaser.Scene {
  st!: BattleState;
  world!: Phaser.GameObjects.Container;
  tileImgs: Phaser.GameObjects.Image[] = [];
  overlay!: Phaser.GameObjects.Graphics;
  tele!: Phaser.GameObjects.Graphics;
  cursor!: Phaser.GameObjects.Sprite;
  sprites = new Map<string, USpr>();
  baseLayer!: Phaser.GameObjects.Container;
  unitLayer!: Phaser.GameObjects.Container;
  hpLayer!: Phaser.GameObjects.Container;
  chestImgs = new Map<string, Phaser.GameObjects.Image>();
  hud!: Phaser.GameObjects.Container;
  topText!: Phaser.GameObjects.Text;
  objText!: Phaser.GameObjects.Text;
  strip!: Phaser.GameObjects.Container;
  info!: Phaser.GameObjects.Container;
  cmd: Phaser.GameObjects.Container | null = null;
  cmdNav: MenuNav | null = null;
  mode: Mode = 'busy';
  cx = 0; cy = 0;
  sel: { x: number; y: number } | null = null;
  inspect: string | null = null;
  resolveTurn: (() => void) | null = null;
  spellSel: { id: SpellId; rank: 1 | 2 } | null = null;
  borrowedSel: string | null = null;
  drag = { down: false, sx: 0, sy: 0, wx: 0, wy: 0, moved: false };
  fresh = false;
  ending = false;
  startedFrom = '';
  constructor() { super('Battle'); }

  init(d: { state: BattleState; fresh?: boolean }) {
    this.st = normalizeBattle(d.state); this.fresh = !!d.fresh; this.ending = false;
    Banter.suspend(!!this.st.flags.training);
    this.startedFrom = JSON.stringify(d.state); // what the scene was resumed from (checked by the browser test)
    this.sprites = new Map(); this.chestImgs = new Map(); this.tileImgs = []; this.cmd = null; this.cmdNav = null; this.mode = 'busy';
    this.sel = null; this.inspect = null; this.resolveTurn = null; this.hintPath = null;
  }
  hintPath: { id: string; path: [number, number][] } | null = null;
  siteLayer!: Phaser.GameObjects.Container;

  get def() { return BATTLES[this.st.defId]; }
  get fast() { return Session.settings.fastBattle; }
  get mapTiles(): string[] { return (this.st.map as unknown as { tiles: string[] }).tiles; }

  create() {
    const st = this.st;
    // read-only helpers for the automated browser test
    Object.assign(window, { __battle: this, __tlwReach: reachFor, __tlwCommands: (s: BattleState) => commands(s, current(s)!) });
    this.cameras.main.fadeIn(300);
    Audio.music(this.def.music);
    this.world = this.add.container(0, 0).setScale(S);
    this.drawMap();
    if (st.objective.type === 'reach') {
      // the goal tile: a waymarker sign with a pulsing gold frame
      const o = st.objective;
      this.world.add(this.add.image(o.x * T, o.y * T, 'tiles', tileFrame(this, 'sign')).setOrigin(0));
      const fr = this.add.rectangle(o.x * T + T / 2, o.y * T + T / 2, T - 2, T - 2).setStrokeStyle(2, 0xf2c84b);
      this.world.add(fr);
      this.tweens.add({ targets: fr, alpha: 0.25, yoyo: true, repeat: -1, duration: 700 });
    }
    this.siteLayer = this.add.container(0, 0); this.world.add(this.siteLayer);
    this.drawSites();
    this.tele = this.add.graphics(); this.world.add(this.tele);
    this.overlay = this.add.graphics(); this.world.add(this.overlay);
    // units live in their own layers: team rings under, figures sorted by y (taller sprites overlap the row above), HP bars on top
    this.baseLayer = this.add.container(0, 0); this.unitLayer = this.add.container(0, 0); this.hpLayer = this.add.container(0, 0);
    this.world.add([this.baseLayer, this.unitLayer, this.hpLayer]);
    for (const u of st.units) if (u.alive) this.makeSprite(u);
    this.cursor = this.add.sprite(0, 0, 'cursor', 0).setOrigin(0).play('cursor').setVisible(false);
    this.world.add(this.cursor);
    this.drawTelegraphs();
    addLighting(this, this.st.defId === 'b3' ? 'dungeon' : 'day');
    this.buildHud();
    this.setupInput();
    const lead = st.units.find((u) => u.leader) || st.units.find((u) => u.side === 'ally')!;
    this.centerOn(lead.x, lead.y, true);
    this.loop();
  }

  // ------------------------------------------------------------------ drawing
  drawMap() {
    const m = this.st.map;
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      const name = this.mapTiles[idx(m, x, y)];
      if (['bridge', 'ford', 'puddle', 'channel', 'woods', 'hill', 'steps', 'rubble', 'house', 'stall', 'fountain', 'door', 'dooropen', 'grate', 'cell', 'seal', 'wall'].includes(name)) {
        const under = this.st.defId === 'b3' ? 'floor' : this.st.defId === 'b1' ? 'cobble' : 'grass';
        this.world.add(this.add.image(x * T, y * T, 'tiles', tileFrame(this, variantOf(this, under, x, y))).setOrigin(0));
      }
      const img = this.add.image(x * T, y * T, 'tiles', tileFrame(this, variantOf(this, name, x, y))).setOrigin(0);
      this.world.add(img);
      this.tileImgs[idx(m, x, y)] = img;
    }
    // grass spilling over roads and paving, scattered flat props on open grass (decoration only)
    const dungeon = this.st.defId === 'b3';
    this.world.add(drawDecor(this, {
      w: m.w, h: m.h, tile: T, density: dungeon ? 0 : 0.3, props: ['prop_tuft', 'prop_tuft', 'prop_flowers', 'prop_leaves'],
      ground: (x, y) => { const n = this.mapTiles[idx(m, x, y)]; return n === 'grass' || n === 'grass2' || n === 'woods' || n === 'hill' ? 'grass' : n === 'road' || n === 'cobble' || n === 'steps' ? 'paved' : 'other'; },
      propOk: (x, y) => { const n = this.mapTiles[idx(m, x, y)]; return n === 'grass' || n === 'grass2'; },
    }));
    this.drawDepthLayer();
    // animated water: swap to the alternate frame
    const waterAlt: Record<string, string> = { water: 'water_b', channel: 'channel_b', ford: 'ford_b', puddle: 'puddle_b', seal: 'seal_b' };
    let flip = false;
    this.time.addEvent({ delay: 600, loop: true, callback: () => {
      flip = !flip;
      this.tileImgs.forEach((img, i) => { const n = this.mapTiles[i]; if (waterAlt[n]) img.setFrame(tileFrame(this, flip ? waterAlt[n] : n)); });
    } });
  }

  /** Chests and Chapter 2 interaction tiles (bells, cages, stores, wheels, valves, the register, the goal). */
  drawSites() {
    this.siteLayer.removeAll(true);
    this.chestImgs.clear();
    const st = this.st;
    const firstChest = sitesOf(st).find((k) => k.kind === 'chest' && !k.done);
    for (const k of sitesOf(st)) {
      const px = k.x * T, py = k.y * T;
      if (k.kind === 'chest') {
        const c = this.add.image(px, py, 'tiles', tileFrame(this, k.done ? 'chest_open' : 'chest')).setOrigin(0);
        this.siteLayer.add(c);
        this.chestImgs.set(k.flag || k.id, c);
        if (!k.done && st.flags.tipEquip && k === firstChest) {
          // the red ribbon of the equipment tip
          const g = this.add.graphics();
          g.fillStyle(0xd0202a, 1).fillTriangle(px + 22, py + 2, px + 30, py + 2, px + 26, py + 12).fillRect(px + 25, py + 1, 2, 16);
          g.fillStyle(0xd0202a, 1).fillTriangle(px + 27, py + 3, px + 31, py + 8, px + 27, py + 9);
          this.siteLayer.add(g);
          this.tweens.add({ targets: g, alpha: 0.5, yoyo: true, repeat: -1, duration: 650 });
        }
        continue;
      }
      this.siteLayer.add(this.siteIcon(k));
    }
  }

  siteIcon(k: Site): Phaser.GameObjects.Container {
    const st = this.st;
    const px = k.x * T, py = k.y * T, c = this.add.container(px, py);
    const key = `site_${k.kind}${k.done ? '_done' : ''}`;
    if (this.textures.exists(key)) c.add(this.add.image(0, 0, key).setOrigin(0));
    else {
      const g = this.add.graphics();
      const ring = (col: number) => g.lineStyle(2, col, 1).strokeRoundedRect(2, 2, T - 4, T - 4, 5);
      switch (k.kind) {
        case 'goal':
          g.fillStyle(0x6b4a2a, 1).fillRect(15, 6, 3, 22); g.fillStyle(0xf2c84b, 1).fillRect(17, 6, 11, 8); ring(0xf2c84b); break;
        case 'bell':
          g.fillStyle(0x3a2a1a, 1).fillRect(6, 4, 20, 3);
          g.fillStyle(k.done ? 0x8a7a5a : 0xd9a441, 1).fillTriangle(16, 7, 7, 24, 25, 24).fillCircle(16, 12, 6).fillRect(7, 22, 18, 3);
          g.fillStyle(0x3a2a1a, 1).fillCircle(16, 27, 2); break;
        case 'cage':
          g.fillStyle(0x2c4a6a, 0.6).fillRect(4, 22, 24, 6);
          g.lineStyle(2, k.done ? 0x6a6a6a : 0xb8b8c8, 1).strokeRect(6, 6, 20, 18);
          for (const x of [11, 16, 21]) g.lineBetween(x, 6, x, 24);
          if (k.done) g.lineStyle(2, 0x57d26a, 1).lineBetween(6, 24, 6, 6); break;
        case 'store': {
          const burned = st.flags['burned:' + k.id];
          g.fillStyle(burned ? 0x2a1a14 : 0x8a5a32, 1).fillRect(5, 10, 22, 16);
          g.fillStyle(burned ? 0x1a1010 : 0x6a2a1a, 1).fillTriangle(3, 11, 16, 3, 29, 11);
          if (!burned) { g.fillStyle(0xe8d8a8, 1).fillCircle(11, 19, 3).fillCircle(20, 19, 3); }
          if (st.flags['alarm:' + k.id]) ring(0xff5a1a); break;
        }
        case 'crate':
          g.fillStyle(0x9a6a3a, 1).fillRect(7, 9, 18, 16); g.lineStyle(2, 0x5a3a1a, 1).strokeRect(7, 9, 18, 16).lineBetween(7, 9, 25, 25).lineBetween(14, 9, 18, 14); break;
        case 'register':
          g.fillStyle(0x6a3a1a, 1).fillRect(7, 18, 18, 8); g.fillStyle(0xff8a2a, 0.9).fillTriangle(9, 18, 13, 8, 16, 18).fillTriangle(15, 18, 20, 6, 24, 18);
          g.fillStyle(0xe8dcc0, 1).fillRect(10, 14, 12, 7); g.lineStyle(1, 0x6a4a2a, 1).strokeRect(10, 14, 12, 7); break;
        case 'wheel':
          g.lineStyle(3, k.done ? 0x57d26a : 0x9a7a4a, 1).strokeCircle(16, 16, 11);
          for (let a = 0; a < 4; a++) { const r = (a * Math.PI) / 4; g.lineBetween(16 - Math.cos(r) * 11, 16 - Math.sin(r) * 11, 16 + Math.cos(r) * 11, 16 + Math.sin(r) * 11); }
          g.fillStyle(0x3a2a1a, 1).fillCircle(16, 16, 3); break;
        case 'valve':
          g.fillStyle(0x4a5a66, 1).fillRect(4, 18, 24, 6);
          g.lineStyle(3, k.done ? 0x57d26a : 0xc84a3a, 1).strokeCircle(16, 12, 7).lineBetween(16, 12, 16, 20); break;
        default: ring(0xf2c84b);
      }
      c.add(g);
    }
    // bell numbers, cage and valve numbers
    const n = k.kind === 'bell' ? BELLS[Number(k.id.slice(4)) - 1]?.sym : k.kind === 'cage' || k.kind === 'valve' ? k.id.slice(-1) : '';
    if (n) c.add(txt(this, T - 2, -2, n, { size: 12, color: k.done ? '#9a9a9a' : '#ffe9a0', bold: true, origin: [1, 0], stroke: true }));
    if (!k.done && k.kind !== 'store') {
      const fr = this.add.rectangle(T / 2, T / 2, T - 2, T - 2).setStrokeStyle(1, 0xf2c84b, 0.9);
      c.add(fr);
      this.tweens.add({ targets: fr, alpha: 0.2, yoyo: true, repeat: -1, duration: 800 });
    }
    return c;
  }

  depthG?: Phaser.GameObjects.Graphics;
  drawDepthLayer() {
    const m = this.st.map;
    const g = drawDepth(this, {
      w: m.w, h: m.h, tile: T, grid: true,
      relief: (x, y) => {
        const t = m.terrain[idx(m, x, y)], n = this.mapTiles[idx(m, x, y)];
        if (t === 'wall' || ['house', 'cell', 'door'].includes(n)) return 'tall';
        if (t === 'water') return 'sunk';
        if (t === 'hill' || t === 'woods' || ['rubble', 'stall', 'fountain'].includes(n)) return 'low';
        return 'flat';
      },
      blocked: (x, y) => { const t = m.terrain[idx(m, x, y)]; return t === 'wall' || t === 'water'; },
    });
    if (this.depthG) { const i = this.world.getIndex(this.depthG); this.depthG.destroy(); this.world.addAt(g, i); } else this.world.add(g);
    this.depthG = g;
  }

  override update() { this.unitLayer?.sort('y'); }

  /** The leader's map pose follows the weapon family in hand (both looks have every family). */
  spriteKey(u: Unit): string {
    if (u.leader) {
      const w = weaponOf(u);
      if (w?.weapon && this.textures.exists(`spr_${u.sprite}_${w.weapon}`)) return `${u.sprite}_${w.weapon}`;
    }
    return this.textures.exists('spr_' + u.sprite) ? u.sprite : 'soldier';
  }

  makeSprite(u: Unit) {
    const key = this.spriteKey(u);
    const col = u.side === 'ally' ? 0x4a8cff : u.side === 'enemy' ? 0xff4a4a : 0xf2c84b;
    const base = this.add.ellipse(u.x * T + T / 2, u.y * T + T - 4, 28, 11, col, 0.45).setStrokeStyle(2, col, 1);
    const dir = u.side === 'enemy' ? 'left' : u.side === 'ally' ? 'right' : 'down';
    const spr = this.add.sprite(u.x * T + T / 2, u.y * T + T, 'spr_' + key, 0).setOrigin(0.5, 1);
    spr.play({ key: `${key}_${dir}`, frameRate: 3 });
    const hp = this.add.graphics();
    footShadow(this, this.baseLayer, spr, 34, 11);
    this.baseLayer.add(base); this.unitLayer.add(spr); this.hpLayer.add(hp);
    const e: USpr = { spr, base, hp, dir };
    spr.setData('key', key);
    this.sprites.set(u.id, e);
    this.drawHp(u);
    if (u.joinRound && u.joinRound > this.st.round && u.side === 'ally') spr.setAlpha(0.75);
    return e;
  }

  drawHp(u: Unit, hpOverride?: number) {
    const e = this.sprites.get(u.id);
    if (!e) return;
    const hp = hpOverride ?? u.hp;
    const x = e.spr.x - 12, y = e.spr.y + 1;
    e.hp.clear();
    if (u.side === 'neutral') return;
    e.hp.fillStyle(0x0b0816, 1).fillRect(x, y, 24, 3);
    const f = Math.max(0, hp / u.maxHp);
    e.hp.fillStyle(f > 0.5 ? 0x57d26a : f > 0.25 ? 0xf2c84b : 0xe84a4a, 1).fillRect(x, y, Math.ceil(24 * f), 3);
  }

  placeSprite(u: Unit) {
    const e = this.sprites.get(u.id);
    if (!e) return;
    e.spr.setPosition(u.x * T + T / 2, u.y * T + T);
    e.base.setPosition(u.x * T + T / 2, u.y * T + T - 4);
    this.drawHp(u);
  }

  faceSprite(id: string, dir: string) {
    const e = this.sprites.get(id);
    if (!e) return;
    e.dir = dir;
    e.spr.play({ key: `${e.spr.getData('key')}_${dir}`, frameRate: 3 }, true);
  }

  /** Bring every sprite in line with the simulation (after a batch of events, or on resume). */
  syncAll() {
    for (const u of this.st.units) {
      const e = this.sprites.get(u.id);
      if (!u.alive) { if (e) { e.spr.destroy(); e.base.destroy(); e.hp.destroy(); this.sprites.delete(u.id); } continue; }
      if (e && e.spr.getData('key') !== this.spriteKey(u)) { e.spr.destroy(); e.base.destroy(); e.hp.destroy(); this.sprites.delete(u.id); this.makeSprite(u); continue; }
      if (!e) this.makeSprite(u);
      else {
        this.placeSprite(u);
        { const col = u.side === 'ally' ? 0x4a8cff : u.side === 'enemy' ? 0xff4a4a : 0xf2c84b; e.base.setFillStyle(col, 0.45).setStrokeStyle(2, col, 1); }
        e.spr.setAlpha(u.joinRound && u.joinRound > this.st.round ? 0.75 : 1);
      }
    }
    this.drawTelegraphs();
    this.refreshHud();
  }

  drawTelegraphs() {
    this.tele.clear();
    for (const g of this.st.telegraphs) {
      // purple: sigils • orange: a store about to burn • blue: Olt's flood row
      const [fill, line] = g.id.startsWith('fire:') ? [0xff6a1a, 0xffc08a] : g.id === 'flood' ? [0x2a7aff, 0xa0d0ff] : [0x9a3cff, 0xd8a0ff];
      for (const [x, y] of g.tiles) {
        this.tele.fillStyle(fill, 0.38).fillRect(x * T, y * T, T, T);
        this.tele.lineStyle(1, line, 0.9).strokeRect(x * T + 1, y * T + 1, T - 2, T - 2);
      }
    }
  }

  tilesFill(tiles: Iterable<number> | [number, number][], color: number, alpha = 0.38) {
    const m = this.st.map;
    for (const t of tiles as Iterable<number | [number, number]>) {
      const [x, y] = typeof t === 'number' ? [t % m.w, Math.floor(t / m.w)] : t;
      this.overlay.fillStyle(color, alpha).fillRect(x * T + 1, y * T + 1, T - 2, T - 2);
    }
  }

  // ------------------------------------------------------------------ camera
  clampWorld(x: number, y: number): [number, number] {
    const W = this.scale.width, H = this.scale.height;
    const ww = this.st.map.w * D, wh = this.st.map.h * D;
    const top = 74, bottom = 8;
    const nx = ww <= W ? (W - ww) / 2 : Phaser.Math.Clamp(x, W - ww - 8, 8);
    const ny = wh <= H - top - bottom ? top + (H - top - bottom - wh) / 2 : Phaser.Math.Clamp(y, H - wh - bottom - 150, top);
    return [Math.round(nx), Math.round(ny)];
  }
  centerOn(tx: number, ty: number, instant = false) {
    const W = this.scale.width, H = this.scale.height;
    const [x, y] = this.clampWorld(W / 2 - (tx * D + D / 2), H / 2 - (ty * D + D / 2) + 20);
    if (instant) { this.world.setPosition(x, y); return Promise.resolve(); }
    return new Promise<void>((r) => this.tweens.add({ targets: this.world, x, y, duration: this.fast ? 120 : 250, onComplete: () => r() }));
  }

  // ------------------------------------------------------------------ HUD
  buildHud() {
    const W = this.scale.width;
    this.hud = this.add.container(0, 0).setDepth(400);
    const g = this.add.graphics();
    g.fillStyle(0x0b0816, 0.88).fillRect(0, 0, W, 66);
    g.lineStyle(2, COL.frameDark, 1).lineBetween(0, 66, W, 66);
    this.hud.add(g);
    this.topText = txt(this, 14, 8, '', { size: 22 });
    this.objText = txt(this, 14, 36, '', { size: 18, color: COL.dim });
    this.hud.add([this.topText, this.objText]);
    this.strip = this.add.container(0, 0);
    this.hud.add(this.strip);
    const menuBtn = button(this, W - 92, 0, 88, 84, '', () => this.battleMenu(), { icon: 'icon_menu' });
    this.hud.add(menuBtn);
    this.info = this.add.container(0, 0).setDepth(410);
    this.refreshHud();
  }

  refreshHud() {
    const st = this.st;
    const u = current(st);
    const W = this.scale.width;
    this.topText.setText(`${this.def.title} • Round ${Math.max(1, st.round)}${u ? `  •  ${u.name}${u.side === 'enemy' ? ' (enemy)' : ''}` : ''}${st.lucifer?.contacted ? `   Control ${st.lucifer.control}` : ''}`);
    this.objText.setText(this.objectiveLine());
    // initiative strip: current unit first, then the rest of this round
    this.strip.removeAll(true);
    const order = st.order.slice(st.turn).map((id) => unitById(st, id)).filter((x) => x && x.alive);
    const size = 46, max = Math.max(3, Math.floor((W * 0.42) / (size + 4)));
    const x0 = W - 96 - Math.min(order.length, max) * (size + 4);
    order.slice(0, max).forEach((ou, i) => {
      const x = x0 + i * (size + 4);
      const g = this.add.graphics();
      g.fillStyle(ou.side === 'ally' ? 0x1d2f6a : 0x5a1d2a, 1).fillRect(x, 10, size, size);
      g.lineStyle(i === 0 ? 3 : 1, i === 0 ? 0xf2c84b : 0x8a80b0, 1).strokeRect(x, 10, size, size);
      const key = this.textures.exists('spr_' + ou.sprite) ? 'spr_' + ou.sprite : 'spr_soldier';
      const img = this.add.image(x + size / 2, 10 + size / 2, key, 0).setScale(0.95);
      const z = this.add.zone(x + size / 2, 10 + size / 2, size, size).setInteractive();
      z.on('pointerup', () => { this.centerOn(ou.x, ou.y); this.showUnitInfo(ou); });
      this.strip.add([g, img, z]);
    });
  }

  /** One-line live objective with deadlines (the full text is under Menu ▸ Objective). */
  objectiveLine(): string {
    const st = this.st, f = st.flags;
    const done = (kind: string) => sitesOf(st).filter((k) => k.kind === kind && k.done).length;
    switch (st.defId) {
      case 'c2_01': return 'Objective: leader to the east marker (14,5), then Stay • Confirm arrival';
      case 'c2_02': return `Objective: defeat the toll captain${f.boothAlert ? ' • he has left the booth' : ' • he holds the booth until attacked or x ≥ 11'}`;
      case 'c2_A': return `Objective: open both cages with Stay • ${done('cage')}/2 open`;
      case 'c2_03': {
        const n = Number(f.bellStep) || 0;
        const next = BELLS[n];
        if (!next) return 'All three bells rung.';
        const s = sitesOf(st).find((k) => k.id === 'bell' + next.n);
        return `Objective: ring the bells in order • next ${next.sym} ${next.name}${f.bellHint && s ? ` at (${s.x},${s.y})` : ''} • ${n}/3`;
      }
      case 'c2_04': {
        const alarms = ['storeN', 'storeS'].filter((k) => f['alarm:' + k]).map((k) => `⚠ ${k === 'storeN' ? 'north' : 'south'} store burns at end of round ${Math.max(3, st.round)}`);
        return `Objective: defeat both sappers • stores standing ${storesSaved(st)}/2${alarms.length ? ' • ' + alarms.join(' • ') : ''}`;
      }
      case 'c2_B': return `Objective: defeat the captain • register ${f.register ? 'recovered' : 'still at (7,5)'}`;
      case 'c2_05': {
        const turned = ['wheelN', 'wheelS'].filter((k) => f[k]).map((k) => DISTRICT[k]);
        if (f.raft) {
          const left = Math.max(0, RAFT_DEADLINE - Math.max(1, st.round) + 1);
          return `Objective: turn both wheels • raft holds ${left} more round(s) incl. this one${turned.length ? ` • saved: ${turned.join(', ')}` : ''}`;
        }
        return `Objective: turn one wheel (Stay) • it saves the district it names${turned.length ? ` • saved: ${turned.join(', ')}` : ''}`;
      }
      case 'c2_06': {
        const v = (f.valve1 ? 1 : 0) + (f.valve2 ? 1 : 0);
        const flood = f.floodRow !== undefined && v < 2 ? ` • ⚠ flood on row ${f.floodRow} at end of round ${f.floodDue} (${v ? 2 : 4} dmg)` : '';
        return `Objective: defeat Warden Olt • valves closed ${v}/2${flood}`;
      }
    }
    return this.def.objectiveText;
  }

  clearInfo() { this.info.removeAll(true); }

  showInfoLines(lines: string[], color = COL.text) {
    this.clearInfo();
    const H = this.scale.height;
    const w = Math.min(620, this.scale.width - 290);
    // lay out by measured height so wrapped lines never overlap
    const texts = lines.filter(Boolean).map((l, i) => txt(this, 28, 0, l, { size: 21, color: i === 0 ? COL.gold : color, wrap: w - 40 }));
    const h = 28 + texts.reduce((n, t) => n + t.height + 4, 0);
    this.info.add(panel(this, 10, H - h - 10, w, h));
    let y = H - h + 4;
    for (const t of texts) { t.setY(y); y += t.height + 4; this.info.add(t); }
  }

  showUnitInfo(u: Unit) {
    const [mn, mx] = attackRange(u);
    const w = u.equipped >= 0 ? ITEMS[u.items[u.equipped]].name : 'no weapon';
    const lines = [
      `${u.name}  Lv${u.level} ${className(u)}${u.side === 'neutral' ? ' (not hostile)' : ''}`,
      `HP ${u.hp}/${u.maxHp}  MP ${u.mp}/${u.maxMp}  ATK ${totalAtk(u)}  DEF ${defOf(u)}  AGI ${u.agi}  MOV ${u.mov}`,
      `${w}${accessoryOf(u) ? ` + ${accessoryOf(u)!.name}` : ''} • range ${mn === mx ? mn : `${mn}-${mx}`} • on ${TERRAIN_NAMES[terrainAt(this.st.map, u.x, u.y)]}`,
    ];
    if (u.side === 'ally') lines.push(`XP ${u.xp}/${XP_PER_LEVEL} • ${xpToNext(u)} more to reach Lv${u.level + 1}`);
    if (u.armored) lines.push('Armored.');
    if (u.exposed) lines.push('Exposed: DEF -2 until its next turn.');
    if (u.side === 'enemy' && u.ai) lines.push(AI_HINT[u.ai] || '');
    if (u.side === 'ally' && u.joinRound && u.joinRound > this.st.round) lines.push('Joins the turn order next round.');
    this.showInfoLines(lines);
  }

  // ------------------------------------------------------------------ input
  setupInput() {
    this.input.on('pointerdown', (p: Phaser.Input.Pointer, over: unknown[]) => {
      if (over.length) return;
      this.drag = { down: true, sx: p.x, sy: p.y, wx: this.world.x, wy: this.world.y, moved: false };
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!this.drag.down || !p.isDown) return;
      const dx = p.x - this.drag.sx, dy = p.y - this.drag.sy;
      if (!this.drag.moved && Math.hypot(dx, dy) < 14) return;
      this.drag.moved = true;
      const [x, y] = this.clampWorld(this.drag.wx + dx, this.drag.wy + dy);
      this.world.setPosition(x, y);
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer, over: unknown[]) => {
      const wasDrag = this.drag.moved;
      const started = this.drag.down;
      this.drag.down = false; this.drag.moved = false;
      if (!started || wasDrag || over.length) return;
      const tx = Math.floor((p.x - this.world.x) / D), ty = Math.floor((p.y - this.world.y) / D);
      if (tx < 0 || ty < 0 || tx >= this.st.map.w || ty >= this.st.map.h) return;
      this.cx = tx; this.cy = ty;
      this.tapTile(tx, ty);
    });
    this.input.keyboard?.on('keydown', (e: KeyboardEvent) => {
      if (this.mode === 'busy' || this.mode === 'command') return;
      const mv: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0] };
      if (mv[e.code]) {
        this.cx = Phaser.Math.Clamp(this.cx + mv[e.code][0], 0, this.st.map.w - 1);
        this.cy = Phaser.Math.Clamp(this.cy + mv[e.code][1], 0, this.st.map.h - 1);
        this.cursor.setPosition(this.cx * T, this.cy * T).setVisible(true);
        Audio.play('cursor');
        const W = this.scale.width, H = this.scale.height;
        const sx = this.world.x + this.cx * D, sy = this.world.y + this.cy * D;
        if (sx < 40 || sx > W - 100 || sy < 90 || sy > H - 120) this.centerOn(this.cx, this.cy);
      } else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyZ') this.tapTile(this.cx, this.cy, true);
      else if (e.code === 'Escape' || e.code === 'Backspace' || e.code === 'KeyX') this.back();
    });
  }

  tapTile(x: number, y: number, keyboard = false) {
    const st = this.st;
    const u = current(st);
    const there = st.units.find((o) => o.alive && o.x === x && o.y === y);
    if (!keyboard) this.cursor.setPosition(x * T, y * T).setVisible(true);
    if (this.mode === 'move' && u) {
      const r = reachFor(st, u);
      const i = idx(st.map, x, y);
      if (there && there !== u && there.side !== 'ally') { this.toggleInspect(there); return; }
      if (r.dest.has(i)) {
        if (this.sel && this.sel.x === x && this.sel.y === y) { this.doMove(x, y); return; }
        this.sel = { x, y };
        this.inspect = null;
        this.drawMoveOverlay();
        const node = r.nodes.get(i)!;
        const t = terrainAt(st.map, x, y);
        const cov = coverFor(u, t);
        this.showInfoLines([
          x === u.x && y === u.y && !st.pending?.moved ? `${u.name}: stay here` : `${TERRAIN_NAMES[t]} • cover ${Math.round(cov * 100)}%`,
          `MOV left after moving: ${u.mov - node.cost} of ${u.mov}`,
          'Tap the same tile again to move there.',
        ]);
        Audio.play('cursor');
        return;
      }
      if (there) { this.showUnitInfo(there); return; }
      const t = terrainAt(st.map, x, y);
      this.showInfoLines([`${TERRAIN_NAMES[t]} • cover ${Math.round(COVER[t] * 100)}%`, `${u.name} can't end a move here this turn.`]);
      return;
    }
    if (this.mode === 'target' && u) {
      const targets = attackTargets(st, u);
      const t = targets.find((o) => o.x === x && o.y === y);
      if (!t) {
        if (there && isFoe(u, there) && manhattan(u.x, u.y, x, y) < attackRange(u)[0]) {
          toast(this, `Too close: ${weaponOf(u)?.name || 'this weapon'} needs range ${attackRange(u).join('-')}.`, COL.red);
          if (u.leader && weaponOf(u)?.weapon === 'bow') Banter.ui(this, 'bow.adjacentRejected', this.st.round);
          return;
        }
        if (there) this.showUnitInfo(there);
        return;
      }
      if (this.sel && this.sel.x === x && this.sel.y === y) { this.confirmAttack(t); return; }
      this.sel = { x, y };
      this.drawTargetOverlay();
      this.attackPreview(u, t);
      return;
    }
    if (this.mode === 'spell' && u && this.spellSel) {
      const centers = spellCenters(st, u, this.spellSel.id, this.spellSel.rank);
      const c = centers.find((o) => o.x === x && o.y === y);
      if (!c) { toast(this, 'Nobody to affect there.', COL.red); return; }
      if (this.sel && this.sel.x === x && this.sel.y === y) { this.commit({ type: 'magic', spell: this.spellSel.id, rank: this.spellSel.rank, x, y }); return; }
      this.sel = { x, y };
      this.drawSpellOverlay();
      const sp = SPELLS[this.spellSel.id];
      const amt = sp.power[this.spellSel.rank - 1];
      this.showInfoLines([`${sp.name} ${'I'.repeat(this.spellSel.rank)} • ${sp.cost[this.spellSel.rank - 1]} MP`, `${sp.kind === 'heal' ? 'Heals' : 'Hits'}: ${c.affected.map((a) => a.name).join(', ')} (${sp.kind === 'heal' ? '+' : ''}${amt}${sp.kind === 'heal' ? '' : ' before resistance'})`, 'Tap again to cast. Back cancels at no cost.']);
      this.showConfirm(() => this.commit({ type: 'magic', spell: this.spellSel!.id, rank: this.spellSel!.rank, x, y }));
      return;
    }
    if (this.mode === 'borrowed' && u && this.borrowedSel) {
      const range = this.borrowedSel === 'cinder_edge' ? 1 : 2;
      const t = st.units.find((o) => isFoe(u, o) && o.x === x && o.y === y && manhattan(u.x, u.y, o.x, o.y) <= range);
      if (!t) return;
      if (this.sel && this.sel.x === x && this.sel.y === y) { this.commit({ type: 'borrowed', power: this.borrowedSel, target: t.id }); return; }
      this.sel = { x, y };
      this.drawBorrowOverlay();
      this.showInfoLines([`Cinder Edge on ${t.name}`, `about ${previewDamage(u, t, terrainAt(st.map, t.x, t.y), 5, true)} damage, ignores cover`, 'Tap again to strike.']);
      return;
    }
    if (there) this.showUnitInfo(there);
  }

  toggleInspect(o: Unit) {
    if (this.inspect === o.id) { this.inspect = null; this.drawMoveOverlay(); this.clearInfo(); return; }
    this.inspect = o.id;
    this.sel = null;
    this.drawMoveOverlay();
    this.showUnitInfo(o);
  }

  // ------------------------------------------------------------------ overlays
  drawMoveOverlay() {
    const st = this.st, u = current(st)!;
    this.overlay.clear();
    const r = reachFor(st, u);
    this.tilesFill(r.dest, 0x3c7cff, 0.42);
    if (this.inspect) {
      const o = unitById(st, this.inspect);
      const th = threatArea(st.map, st.units, o);
      this.tilesFill([...th.attack].filter((i) => !th.move.has(i)), 0xff3c3c, 0.35);
      this.tilesFill(th.move, 0xff9a3c, 0.3);
    }
    if (this.sel) {
      const path = pathTo(st.map, r.nodes, this.sel.x, this.sel.y);
      this.overlay.lineStyle(3, 0xf2c84b, 1);
      const pts = [[st.pending!.fromX, st.pending!.fromY], ...path];
      for (let i = 1; i < pts.length; i++) this.overlay.lineBetween(pts[i - 1][0] * T + T / 2, pts[i - 1][1] * T + T / 2, pts[i][0] * T + T / 2, pts[i][1] * T + T / 2);
      this.overlay.lineStyle(2, 0xf2c84b, 1).strokeRect(this.sel.x * T + 1, this.sel.y * T + 1, T - 2, T - 2);
    }
    // Lucifer's safest path to a wheel (05), if he agreed to show it
    if (this.hintPath && this.hintPath.id === u.id && this.hintPath.path.length) {
      const pts = [[u.x, u.y], ...this.hintPath.path];
      this.overlay.lineStyle(3, 0xe05a6a, 0.95);
      for (let i = 1; i < pts.length; i++) this.overlay.lineBetween(pts[i - 1][0] * T + T / 2, pts[i - 1][1] * T + T / 2, pts[i][0] * T + T / 2, pts[i][1] * T + T / 2);
      const [ex, ey] = pts[pts.length - 1];
      this.overlay.lineStyle(2, 0xe05a6a, 1).strokeCircle(ex * T + T / 2, ey * T + T / 2, 12);
    }
    // the active unit
    this.overlay.lineStyle(2, 0xffffff, 0.9).strokeRect(u.x * T, u.y * T, T, T);
  }

  drawTargetOverlay() {
    const st = this.st, u = current(st)!;
    this.overlay.clear();
    const [mn, mx] = attackRange(u);
    this.tilesFill(tilesInRange(st.map, u.x, u.y, mn, mx), 0xff3c3c, 0.22);
    for (const t of attackTargets(st, u)) this.overlay.lineStyle(2, 0xff6a6a, 1).strokeRect(t.x * T + 1, t.y * T + 1, T - 2, T - 2);
    if (this.sel) this.overlay.lineStyle(3, 0xf2c84b, 1).strokeRect(this.sel.x * T, this.sel.y * T, T, T);
  }

  drawSpellOverlay() {
    const st = this.st, u = current(st)!;
    const sp = this.spellSel!;
    this.overlay.clear();
    const heal = SPELLS[sp.id].kind === 'heal';
    this.tilesFill(tilesInRange(st.map, u.x, u.y, 0, SPELLS[sp.id].range), heal ? 0x3cff8a : 0xb04cff, 0.2);
    for (const c of spellCenters(st, u, sp.id, sp.rank)) this.overlay.lineStyle(2, heal ? 0x7ef09a : 0xc49cff, 1).strokeRect(c.x * T + 1, c.y * T + 1, T - 2, T - 2);
    if (this.sel) this.tilesFill(spellArea(this.sel.x, this.sel.y, sp.rank).filter(([x, y]) => x >= 0 && y >= 0 && x < st.map.w && y < st.map.h), heal ? 0x7ef09a : 0xff7a3c, 0.5);
  }

  drawBorrowOverlay() {
    const st = this.st, u = current(st)!;
    this.overlay.clear();
    this.tilesFill(tilesInRange(st.map, u.x, u.y, 1, 1), 0xff3c3c, 0.3);
    if (this.sel) this.overlay.lineStyle(3, 0xf2c84b, 1).strokeRect(this.sel.x * T, this.sel.y * T, T, T);
  }

  attackPreview(u: Unit, t: Unit) {
    const terr = terrainAt(this.st.map, t.x, t.y);
    const fc = forecast(this.st, u, t);
    const dmg = fc.damage;
    const cov = coverFor(t, terr);
    const w = weaponOf(u);
    const names: Record<string, string> = { charge: 'Charge +2 ATK', flank: 'Flank +3 ATK', armorbreak: 'Armor break: ignores 2 DEF' };
    const extra: string[] = fc.tags.map((k) => names[k] || k);
    if (w?.effect === 'pull') extra.push(pullDestination(this.st, u, t) ? 'Pulls it 1 tile closer' : 'Cannot be pulled from here');
    if (w?.effect === 'exposed') extra.push('Leaves you exposed (DEF -2) until your next turn');
    if (w?.effect === 'oarheal') extra.push('Heals the most hurt adjacent ally by 2');
    const lines = [
      `${u.name} → ${t.name} (HP ${t.hp}/${t.maxHp})${w ? ` with ${w.name}` : ''}`,
      `about ${dmg} damage (±1) • ${t.name} on ${TERRAIN_NAMES[terr]}, cover ${Math.round(cov * 100)}%`,
      `95% to hit • 6% critical • ${dmg >= t.hp ? 'likely defeats it' : `${Math.max(0, t.hp - dmg)} HP would remain`}`,
    ];
    if (extra.length) lines.push(extra.join(' • '));
    if (this.registerRisk(t, dmg)) lines.push('⚠ The register is still in the brazier at (7,5). Defeating the captain now loses it.');
    lines.push('Tap the target again (or Confirm) to attack.');
    this.showInfoLines(lines);
    this.showConfirm(() => this.confirmAttack(t));
  }

  /** Contract B: a probably lethal command against the captain while the register is still missing. */
  registerRisk(t: Unit, dmg: number) {
    return this.st.defId === 'c2_B' && t.id === 'captain' && !this.st.flags.register && sitesOf(this.st).some((k) => k.kind === 'register' && !k.done) && dmg + 1 >= t.hp;
  }

  async confirmAttack(t: Unit) {
    const u = current(this.st)!;
    if (this.registerRisk(t, forecast(this.st, u, t).damage)) {
      this.mode = 'busy';
      this.clearCmd();
      Banter.block(true);
      const k = await choose(this, ['Back', 'Strike anyway (lose the register)'], { s: 'Reminder', t: 'The employment register is still at (7,5). If the captain falls now, it burns and Edda will not trust you. You win the battle either way.' });
      Banter.block(false);
      if (k !== 1) { this.mode = 'target'; this.drawTargetOverlay(); this.attackPreview(u, t); return; }
    }
    await this.commit({ type: 'attack', target: t.id });
  }

  // ------------------------------------------------------------------ command flow
  clearCmd() { this.cmdNav?.dispose(); this.cmdNav = null; this.cmd?.destroy(); this.cmd = null; }

  showConfirm(onOk: () => void) {
    this.clearCmd();
    const W = this.scale.width, H = this.scale.height;
    this.cmd = this.add.container(0, 0).setDepth(420);
    const ok = button(this, W - 264, H - 186, 250, 84, 'Confirm', onOk);
    const bk = button(this, W - 264, H - 94, 250, 84, 'Back', () => this.back(), { sfx: 'back', icon: 'icon_back' });
    this.cmd.add([ok, bk]);
    this.cmdNav = new MenuNav(this, [ok, bk], () => this.back());
  }

  showBackOnly() {
    this.clearCmd();
    const W = this.scale.width, H = this.scale.height;
    this.cmd = this.add.container(0, 0).setDepth(420);
    const bk = button(this, W - 264, H - 94, 250, 84, 'Back', () => this.back(), { sfx: 'back', icon: 'icon_back' });
    this.cmd.add(bk);
  }

  enterMove() {
    const u = current(this.st)!;
    this.mode = 'move';
    this.sel = null;
    this.inspect = null;
    this.clearCmd();
    this.drawMoveOverlay();
    this.cx = u.x; this.cy = u.y;
    this.cursor.setPosition(u.x * T, u.y * T).setVisible(true);
    this.showInfoLines([`${u.name}'s turn • HP ${u.hp}/${u.maxHp}${u.maxMp ? ` MP ${u.mp}/${u.maxMp}` : ''}`, 'Tap a blue tile to move (tap twice), or tap the unit itself to act here.', 'Tap an enemy to see where it can reach.']);
    // tapping your own tile once opens the command menu straight away
    this.sel = null;
    this.showActHere();
  }

  showActHere() {
    const W = this.scale.width, H = this.scale.height;
    this.clearCmd();
    this.cmd = this.add.container(0, 0).setDepth(420);
    const b = button(this, W - 264, H - 94, 250, 84, 'Act here', () => { const u = current(this.st)!; this.doMove(u.x, u.y); });
    this.cmd.add(b);
  }

  async doMove(x: number, y: number) {
    const st = this.st;
    const u = current(st)!;
    this.mode = 'busy';
    this.clearCmd();
    this.overlay.clear();
    const ev = moveCurrent(st, x, y);
    this.save();
    await this.play(ev);
    this.enterCommand();
  }

  enterCommand() {
    const st = this.st, u = current(st)!;
    this.mode = 'command';
    this.sel = null;
    this.overlay.clear();
    this.overlay.lineStyle(2, 0xffffff, 0.9).strokeRect(u.x * T, u.y * T, T, T);
    this.clearCmd();
    const W = this.scale.width, H = this.scale.height;
    const cm = commands(st, u);
    this.cmd = this.add.container(0, 0).setDepth(420);
    const bw = 250, bh = 84, x = W - bw - 14;
    const deny = (why?: string) => {
      toast(this, why || 'Not now.', COL.red);
      if (why?.startsWith('Too close') && u.leader && weaponOf(u)?.weapon === 'bow') Banter.ui(this, 'bow.adjacentRejected', st.round);
    };
    const rows: [string, string, keyof typeof cm, () => void][] = [
      ['Attack', 'icon_attack', 'attack', () => this.enterTarget()],
      ['Magic', 'icon_magic', 'magic', () => this.magicMenu()],
      ['Item', 'icon_item', 'item', () => this.itemMenu()],
      [cm.stay.label ? `Stay • ${cm.stay.label}` : 'Stay', 'icon_stay', 'stay', () => this.stayFlow()],
    ];
    const btns: Btn[] = rows.map(([label, icon, k, fn], i) => {
      const b = button(this, x, H - 5 * (bh + 6) - 4 + i * (bh + 6), bw, bh, label, fn, { icon, onDisabled: deny, size: label.length > 18 ? 17 : undefined });
      if (!cm[k].enabled) b.setEnabled(false, cm[k].reason);
      return b;
    });
    const bk = button(this, x, H - (bh + 6) - 4, bw, bh, st.pending?.moved ? 'Back (undo move)' : 'Back', () => this.back(), { icon: 'icon_back', sfx: 'back', size: 22 });
    btns.push(bk);
    this.cmd.add(btns);
    this.cmdNav = new MenuNav(this, btns, () => this.back());
    this.showUnitInfo(u);
  }

  enterTarget() {
    this.mode = 'target';
    this.sel = null;
    this.drawTargetOverlay();
    this.showBackOnly();
    const u = current(this.st)!;
    const ts = attackTargets(this.st, u);
    this.showInfoLines([`${u.name}: choose a target`, `${ts.length} in range. Tap one to see the expected damage.`]);
    if (ts.length === 1) { this.sel = { x: ts[0].x, y: ts[0].y }; this.drawTargetOverlay(); this.attackPreview(u, ts[0]); }
    this.cx = ts[0]?.x ?? u.x; this.cy = ts[0]?.y ?? u.y;
    this.cursor.setPosition(this.cx * T, this.cy * T);
  }

  back() {
    const st = this.st;
    if (this.mode === 'busy') return;
    Audio.play('back');
    if (this.mode === 'target' || this.mode === 'spell' || this.mode === 'borrowed') { this.enterCommand(); return; }
    if (this.mode === 'command') {
      // full undo: position and the weapon held when the activation began
      if (undoMove(st)) { this.syncAll(); this.save(); }
      this.enterMove();
      return;
    }
    if (this.mode === 'move') { this.sel = null; this.inspect = null; this.drawMoveOverlay(); }
  }

  /** Stay: plain wait, or the interaction on this tile (chest pickup choice, wheel confirmation). */
  async stayFlow() {
    const st = this.st, u = current(st)!;
    const tgt = stayTarget(st, u);
    if (!tgt) return this.commit({ type: 'stay' });
    if (tgt.site.kind === 'chest') return this.pickupFlow(u, tgt.site);
    if (tgt.site.kind === 'wheel') return this.wheelFlow(u, tgt.site);
    return this.commit({ type: 'stay' });
  }

  async pickupFlow(u: Unit, site: Site) {
    this.mode = 'busy';
    this.clearCmd();
    const item = site.item!;
    const it = ITEMS[item];
    const full = u.items.length >= MAX_ITEMS;
    const usable = canEquip(u, item) || canWear(u, item);
    const opts: { label: string; pick: Pick; enabled?: boolean; reason?: string }[] = [];
    if (!full) {
      if (usable) opts.push({ label: it.kind === 'accessory' ? `Take and wear ${it.name}` : `Take and equip ${it.name}`, pick: { mode: 'equip' } });
      opts.push({ label: `Carry ${it.name}`, pick: { mode: 'carry' } });
    } else {
      u.items.forEach((id, k) => {
        const cur = ITEMS[id];
        opts.push({ label: `Swap: ${slotTag(u, k)}${cur.name} goes to camp`, pick: { mode: 'equip', slot: k }, enabled: !cur.bound, reason: `${cur.name} can't be put down.` });
      });
    }
    opts.push({ label: `Send ${it.name} to the camp chest`, pick: { mode: 'camp' } });
    const info = `${compareText(u, item)}${full ? `\n${u.name}'s hands are full (${MAX_ITEMS}/${MAX_ITEMS}). Anything swapped out waits in the camp chest.` : ''}`;
    const i = await menu(this, `Chest: ${it.name}`, opts.map((o) => ({ label: o.label, enabled: o.enabled, reason: o.reason })), { info });
    if (i < 0) { this.enterCommand(); return; }
    await this.commit({ type: 'stay', pick: opts[i].pick });
  }

  async wheelFlow(u: Unit, site: Site) {
    const st = this.st;
    this.mode = 'busy';
    this.clearCmd();
    const other = site.id === 'wheelN' ? 'wheelS' : 'wheelN';
    const saves = DISTRICT[site.id], loses = DISTRICT[other];
    let cost: string;
    if (st.flags[other]) cost = `The ${saves} will be saved as well. Nobody loses a roof.`;
    else if (st.flags.raft) cost = `Pip's raft braces this wheel. You then have until the end of round ${RAFT_DEADLINE} to turn the other one, or the ${loses} is evacuated and loses its building.`;
    else cost = `This saves the ${saves}. The ${loses} is evacuated, but it loses its building. This can't be undone.`;
    Banter.block(true);
    const k = await choose(this, [`Turn the wheel • Save the ${saves}`, 'Just wait here', 'Back'], { s: 'Wheel', t: cost });
    Banter.block(false);
    if (k === 0) return this.commit({ type: 'stay' });
    if (k === 1) return this.commit({ type: 'stay', plain: true });
    this.enterCommand();
  }

  async magicMenu() {
    const st = this.st, u = current(st)!;
    this.mode = 'busy';
    this.clearCmd();
    const opts: { label: string; enabled: boolean; reason?: string; run: () => void | Promise<void> }[] = [];
    for (const k of knownSpells(u)) {
      for (const rank of [1, 2] as const) {
        if (rank > k.rank) continue;
        const sp = SPELLS[k.id];
        const cost = sp.cost[rank - 1];
        const has = spellCenters(st, u, k.id, rank).length > 0;
        opts.push({
          label: `${sp.name} ${'I'.repeat(rank)}  ${cost} MP  ${rank === 1 ? '(1 target)' : '(cross)'}`,
          enabled: u.mp >= cost && has, reason: u.mp < cost ? `Not enough MP (${u.mp}/${cost})` : 'No target in range',
          run: () => { this.spellSel = { id: k.id, rank }; this.mode = 'spell'; this.sel = null; this.drawSpellOverlay(); this.showBackOnly(); this.showInfoLines([`${sp.name} ${'I'.repeat(rank)}: choose where`, `Range ${sp.range}. Outlined tiles have someone to ${sp.kind === 'heal' ? 'heal' : 'hit'}.`]); },
        });
      }
    }
    for (const b of borrowedOptions(st, u)) {
      opts.push({ label: b.free ? `${b.name}` : `Ask Lucifer: ${b.name}`, enabled: true, run: () => this.borrow(b.id) });
    }
    const i = await menu(this, `${u.name} • MP ${u.mp}/${u.maxMp}`, opts.map((o) => ({ label: o.label, enabled: o.enabled, reason: o.reason })), { info: opts.some((o) => o.label.startsWith('Ask')) ? 'Asking him never uses your action. He decides.' : undefined });
    if (i < 0) { this.enterCommand(); return; }
    await opts[i].run();
  }

  async borrow(power: string) {
    const st = this.st, u = current(st)!;
    const r = askLucifer(st, power);
    this.save();
    await this.play(r.ev);
    if (!r.granted) { this.enterCommand(); return; }
    if (power === 'possession') {
      const foes = st.units.filter((o) => isFoe(u, o) && manhattan(u.x, u.y, o.x, o.y) <= 2);
      this.overlay.clear();
      this.tilesFill(tilesInRange(st.map, u.x, u.y, 0, 2), 0xff3c3c, 0.35);
      const i = await choose(this, ['Let him in', 'Not yet'], { t: `Hellfire: 10 damage to every foe within 2 tiles (${foes.length}). This happens once.` });
      if (i === 0) return this.commit({ type: 'borrowed', power: 'possession' });
      st.granted = null; // stays available
      this.enterCommand();
      return;
    }
    if (power === 'ashen_ward') { await this.commit({ type: 'borrowed', power }); return; }
    if (power === 'cinder_edge') {
      const adj = st.units.filter((o) => isFoe(u, o) && manhattan(u.x, u.y, o.x, o.y) === 1);
      if (!adj.length) { toast(this, 'Cinder Edge needs an adjacent foe. The favour passes.', COL.red); st.granted = null; this.enterCommand(); return; }
      this.mode = 'borrowed'; this.borrowedSel = power; this.sel = null;
      this.drawBorrowOverlay(); this.showBackOnly();
      this.showInfoLines(['Cinder Edge: choose an adjacent foe', '+5 ATK, ignores cover.']);
      return;
    }
    this.enterCommand();
  }

  async itemMenu() {
    const st = this.st, u = current(st)!;
    this.mode = 'busy';
    this.clearCmd();
    for (;;) {
      this.drawRangePreview(u);
      const i = await menu(this, `${u.name}'s items (${u.items.length}/${MAX_ITEMS})`, u.items.map((id, k) => ({ label: `${slotTag(u, k)}${ITEMS[id].name}` })), { info: 'Switching weapons is free until you act; Back (undo) restores the one you started with. Using, giving or the horn ends the turn. Accessories are changed at camp.' });
      if (i < 0) { this.overlay.clear(); this.enterCommand(); return; }
      const it = ITEMS[u.items[i]];
      const opts: string[] = [];
      if (it.kind === 'consumable') opts.push('Use');
      if (it.kind === 'weapon' && canEquip(u, it.id) && u.equipped !== i) opts.push('Equip');
      if (it.id === 'retreat_horn') opts.push('Blow the horn (retreat)');
      if (!it.bound && !it.keepsake && !it.unique) opts.push('Give to adjacent ally', 'Discard');
      else if (!it.bound) opts.push('Give to adjacent ally');
      const j = await menu(this, it.name, opts.map((o) => ({ label: o })), { info: it.kind === 'weapon' || it.kind === 'accessory' ? compareText(u, it.id) : it.desc });
      if (j < 0) continue;
      const o = opts[j];
      if (o === 'Equip') {
        equip(st, u, i); Audio.play('select'); this.save(); this.syncAll();
        if (u.leader && (st.pending?.swaps || 0) === 3) Banter.ui(this, 'weapons.thirdSwapSameTurn', st.round);
        continue;
      }
      if (o === 'Discard') {
        const k = await choose(this, ['Keep it', `Throw away ${it.name}`], { t: `Discard ${it.name}? It is gone for good.` });
        if (k === 1) { discard(u, i); this.save(); }
        continue;
      }
      if (o.startsWith('Blow')) {
        const k = await choose(this, ['Keep fighting', 'Retreat to the sanctuary'], { t: 'Everyone withdraws. Gold and experience are kept; the battle resets.' });
        if (k === 1) { await this.commit({ type: 'horn' }); return; }
        continue;
      }
      if (o === 'Use') {
        const cands = st.units.filter((x) => isFriend(u, x) && manhattan(u.x, u.y, x.x, x.y) <= 1);
        const k = cands.length === 1 ? 0 : await menu(this, `Use ${it.name} on`, cands.map((x) => ({ label: `${x.name}  HP ${x.hp}/${x.maxHp}` })));
        if (k < 0) continue;
        await this.commit({ type: 'use', slot: i, target: cands[k].id });
        return;
      }
      if (o.startsWith('Give')) {
        const cands = st.units.filter((x) => isFriend(u, x) && x !== u && manhattan(u.x, u.y, x.x, x.y) === 1);
        if (!cands.length) { toast(this, 'Nobody is standing next to you.', COL.red); continue; }
        const k = await menu(this, `Give ${it.name} to`, cands.map((x) => ({ label: `${x.name} (${x.items.length}/${MAX_ITEMS})`, enabled: x.items.length < MAX_ITEMS, reason: `${x.name} can't carry more.` })));
        if (k < 0) continue;
        await this.commit({ type: 'give', slot: i, target: cands[k].id });
        return;
      }
    }
  }

  /** While choosing gear: the current weapon's reach and anyone it could hit right now. */
  drawRangePreview(u: Unit) {
    this.overlay.clear();
    const [mn, mx] = attackRange(u);
    this.tilesFill(tilesInRange(this.st.map, u.x, u.y, mn, mx), 0xff3c3c, 0.22);
    for (const t of attackTargets(this.st, u)) this.overlay.lineStyle(2, 0xff6a6a, 1).strokeRect(t.x * T + 1, t.y * T + 1, T - 2, T - 2);
    this.overlay.lineStyle(2, 0xffffff, 0.9).strokeRect(u.x * T, u.y * T, T, T);
  }

  async commit(a: Action) {
    this.mode = 'busy';
    this.clearCmd();
    this.overlay.clear();
    this.clearInfo();
    this.cursor.setVisible(false);
    const ev = act(this.st, a);
    this.save();
    await this.play(ev);
    const r = this.resolveTurn;
    this.resolveTurn = null;
    r?.();
  }

  // ------------------------------------------------------------------ main loop
  save() {
    if (this.ending) return;
    commitPermanent(Session.c, this.st);
    Session.save({ kind: 'battle', battle: this.st });
  }

  wait(ms: number) { return new Promise<void>((r) => this.time.delayedCall(this.fast ? ms / 2 : ms, () => r())); }

  async loop() {
    const st = this.st;
    if (this.fresh) {
      await this.banner(this.def.title, this.def.subtitle);
      await showLine(this, { s: 'Objective', t: this.def.objectiveText });
    } else {
      toast(this, 'Battle resumed where you left off.', COL.green);
    }
    for (;;) {
      if (st.outcome) return this.finish();
      if (!st.pending) {
        const ev = beginTurn(st);
        this.save();
        await this.play(ev);
        continue;
      }
      const u = current(st)!;
      if (st.flags.offerPending && !st.flags.offerAnswered && u.leader) await this.offerFlow();
      this.refreshHud();
      if (u.side === 'ally') {
        await this.centerOn(u.x, u.y);
        if ((window as unknown as { __autoBattle?: boolean }).__autoBattle) {
          const w = window as unknown as { __acceptOffer?: boolean; __autoOpts?: Record<string, unknown> };
          const ev = playerTurn(st, { acceptOffer: !!w.__acceptOffer, ...(w.__autoOpts || {}) });
          this.save();
          await this.play(ev);
          continue;
        }
        await new Promise<void>((r) => { this.resolveTurn = r; this.enterMove(); });
      } else {
        this.cursor.setVisible(false);
        await this.centerOn(u.x, u.y);
        const e = this.sprites.get(u.id);
        if (e) this.tweens.add({ targets: e.spr, alpha: 0.4, yoyo: true, duration: 120, repeat: 1 });
        await this.wait(320);
        const ev = runAiTurn(st);
        this.save();
        await this.play(ev);
      }
    }
  }

  banner(title: string, sub = '') {
    const W = this.scale.width, H = this.scale.height;
    const c = this.add.container(0, 0).setDepth(900);
    c.add(this.add.rectangle(W / 2, H / 2, W, 150, 0x0b0816, 0.85));
    c.add(txt(this, W / 2, H / 2 - 18, title, { size: 46, color: COL.gold, bold: true, origin: [0.5, 0.5], stroke: true }));
    if (sub) c.add(txt(this, W / 2, H / 2 + 36, sub, { size: 24, origin: [0.5, 0.5] }));
    c.setAlpha(0);
    return new Promise<void>((r) => this.tweens.add({ targets: c, alpha: 1, duration: 200, yoyo: true, hold: this.fast ? 500 : 1000, onComplete: () => { c.destroy(); r(); } }));
  }

  portraitFor(name: string): string | undefined {
    if (!name || name === 'Tip' || name === 'Objective') return undefined;
    if (name === 'Lucifer') return 'lucifer';
    if (name === 'Ferryman Hollis') return 'ferryman';
    const u = this.st.units.find((x) => x.name === name);
    const k = u?.portrait || u?.sprite || name.toLowerCase();
    return this.textures.exists('portrait_' + k) ? k : undefined;
  }

  async offerFlow() {
    const st = this.st;
    await runNodes(this, SCRIPTS.offer);
    const i = await choose(this, ['Let him help (once)', 'No. We finish this ourselves.'], { s: 'Lucifer', t: 'Well?' });
    st.flags.offerPending = false;
    const ev = answerOffer(st, i === 0);
    this.save();
    await runNodes(this, i === 0 ? SCRIPTS.offer_yes : SCRIPTS.offer_no);
    await this.play(ev);
  }

  /** Replay events in order. The simulation has already resolved them. */
  async play(evs: BEvent[]) {
    const st = this.st;
    for (let k = 0; k < evs.length; k++) {
      const e = evs[k];
      switch (e.t) {
        case 'round': this.refreshHud(); if (e.round > 1 || !this.fresh) await this.banner(`Round ${e.round}`); else await this.banner('Round 1'); Audio.play('turn'); break;
        case 'turn': this.refreshHud(); break;
        case 'move': await this.animMove(e.id, e.path); break;
        case 'attack':
        case 'spell': {
          // gather the XP that immediately follows so the close-up can show it
          const xp: { id: string; amount: number; toNext?: number }[] = [];
          while (evs[k + 1]?.t === 'xp') { const x = evs[k + 1] as Extract<BEvent, { t: 'xp' }>; xp.push({ id: x.id, amount: x.amount, toNext: x.toNext }); k++; }
          await this.animExchange(e, xp);
          break;
        }
        case 'item': {
          const t = unitById(st, e.target);
          const name = e.item === 'ashen_ward' ? 'Ashen Ward' : ITEMS[e.item]?.name || e.item;
          Audio.play('mend');
          this.floatAt(t.x, t.y, `+${e.amount}`, COL.green);
          toast(this, `${unitById(st, e.actor).name} used ${name}${e.target !== e.actor ? ` on ${t.name}` : ''}.`);
          this.drawHp(t);
          await this.wait(500);
          break;
        }
        case 'give': toast(this, `${unitById(st, e.actor).name} gave ${ITEMS[e.item].name} to ${unitById(st, e.target).name}.`); await this.wait(400); break;
        case 'xp': { const u = unitById(st, e.id); this.floatAt(u.x, u.y, xpFloat(e.amount, e.toNext), COL.gold); await this.wait(300); break; }
        case 'levelup': {
          const u = unitById(st, e.up.unitId);
          Audio.play('levelup');
          const g = e.up.gains;
          const parts = [`HP+${g.maxHp}`, g.maxMp ? `MP+${g.maxMp}` : '', `ATK+${g.atk}`, `DEF+${g.def}`, `AGI+${g.agi}`].filter(Boolean).join('  ');
          await showLine(this, { s: 'Level up!', p: this.portraitFor(u.name), t: `${u.name} reached level ${e.up.level}.  ${parts}${e.up.learned.length ? `\nLearned ${e.up.learned.join(', ')}!` : ''}` });
          break;
        }
        case 'defeat': {
          const s = this.sprites.get(e.id);
          if (s) {
            Audio.play('defeat');
            await new Promise<void>((r) => this.tweens.add({ targets: [s.spr, s.base], alpha: 0, duration: 450, onComplete: () => r() }));
            s.spr.destroy(); s.base.destroy(); s.hp.destroy();
            this.sprites.delete(e.id);
          }
          const u = unitById(st, e.id);
          if (u.side === 'ally' && !u.leader) toast(this, `${u.name} has fallen. Revive them at the sanctuary after the battle.`, COL.red, 2400);
          break;
        }
        case 'say': await showLine(this, { s: e.s || undefined, p: this.portraitFor(e.s), t: e.text }); break;
        case 'refused': Audio.play(e.s ? 'deny' : 'sync_fail'); await showLine(this, { s: e.s || undefined, p: e.s ? 'lucifer' : undefined, t: e.text }); break;
        case 'join': { Audio.play('join'); this.syncAll(); const u = unitById(st, e.id); toast(this, `${u.name} joins you! (acts from next round)`, COL.green, 2200); await this.wait(600); break; }
        case 'leave': {
          const s = this.sprites.get(e.id);
          if (s) { await new Promise<void>((r) => this.tweens.add({ targets: [s.spr, s.base, s.hp], alpha: 0, duration: 500, onComplete: () => r() })); s.spr.destroy(); s.base.destroy(); s.hp.destroy(); this.sprites.delete(e.id); }
          break;
        }
        case 'spawn': {
          const u = unitById(st, e.id);
          if (!this.sprites.get(u.id)) { const s = this.makeSprite(u); s.spr.setAlpha(0); this.tweens.add({ targets: s.spr, alpha: 1, duration: 400 }); }
          break;
        }
        case 'chest': {
          Audio.play('chest');
          const c = this.chestImgs.get(e.flag);
          c?.setFrame(tileFrame(this, 'chest_open'));
          const who = unitById(st, e.id).name, name = ITEMS[e.item]?.name || e.item;
          const msg = e.displaced ? `${who} took ${name}; ${ITEMS[e.displaced]?.name} went to the camp chest.`
            : e.stored ? `${who} found ${name}. It went to the camp chest.` : `${who} found ${name}!`;
          toast(this, msg, COL.gold, 2600);
          this.syncAll();
          await this.wait(700);
          break;
        }
        case 'site': this.drawSites(); break;
        case 'interact': Audio.play(e.kind === 'bell' ? 'turn' : 'select'); this.drawSites(); await this.wait(250); break;
        case 'pull': {
          const s = this.sprites.get(e.id);
          Audio.play('step');
          if (s) {
            const [x, y] = e.to;
            this.tweens.add({ targets: s.base, x: x * T + T / 2, y: y * T + T - 4, duration: 220 });
            await new Promise<void>((r) => this.tweens.add({ targets: s.spr, x: x * T + T / 2, y: y * T + T, duration: 220, onComplete: () => r() }));
          }
          this.drawHp(unitById(st, e.id));
          break;
        }
        case 'heal': { const t = unitById(st, e.target); Audio.play('mend'); this.floatAt(t.x, t.y, `+${e.amount}`, COL.green); this.drawHp(t); await this.wait(350); break; }
        case 'damage': {
          const t = unitById(st, e.id);
          Audio.play('hit');
          this.floatAt(t.x, t.y, `${e.amount}`, e.source === 'flood' ? '#8ac8ff' : '#ffb070');
          const s = this.sprites.get(e.id);
          if (s) this.tweens.add({ targets: s.spr, alpha: 0.3, yoyo: true, duration: 80, repeat: 1 });
          this.drawHp(t, e.hpAfter);
          await this.wait(260);
          break;
        }
        case 'saved': { const t = unitById(st, e.id); Audio.play('crit'); this.floatAt(t.x, t.y, 'Dry Match!', COL.gold); toast(this, `${t.name}'s Dry Match flares: they hold on at 1 HP.`, COL.gold, 2400); await this.wait(500); break; }
        case 'cue': break;
        case 'telegraph': this.drawTelegraphs(); Audio.play(e.id === 'flood' ? 'step' : e.id.startsWith('fire:') ? 'hellfire' : 'drain'); await this.wait(400); break;
        case 'offer': await this.offerFlow(); break;
        case 'control': Audio.play('lucifer'); toast(this, `Control ${e.value}${e.unlocked.length ? ` • ${e.unlocked.join(', ')} can now be requested` : ''}`, COL.violet, 2600); await this.wait(700); break;
        case 'terrain': { const img = this.tileImgs[idx(st.map, e.x, e.y)]; img?.setFrame(tileFrame(this, this.mapTiles[idx(st.map, e.x, e.y)])); this.drawDepthLayer(); break; }
        case 'stay': break;
        case 'outcome': break;
      }
    }
    this.syncAll();
    // Lucifer's private remarks come only after the animations, and never for a fallen ally's round
    if (evs.some((e) => e.t === 'turn')) this.hintPath = null;
    const allyDied = evs.some((e) => e.t === 'defeat' && unitById(st, e.id)?.side === 'ally');
    Banter.fromEvents(this, evs, st.round, allyDied);
  }

  animMove(id: string, path: [number, number][]) {
    const s = this.sprites.get(id);
    if (!s || !path.length) return Promise.resolve();
    const step = this.fast ? 60 : 110;
    return new Promise<void>((resolve) => {
      let i = 0;
      const nextStep = () => {
        if (i >= path.length) { resolve(); return; }
        const [x, y] = path[i++];
        const cx = (s.spr.x - T / 2) / T, cy = (s.spr.y - T) / T;
        const dir = x > cx ? 'right' : x < cx ? 'left' : y > cy ? 'down' : 'up';
        if (dir !== s.dir) this.faceSprite(id, dir);
        Audio.play('step');
        this.tweens.add({ targets: s.spr, x: x * T + T / 2, y: y * T + T, duration: step, onComplete: nextStep });
        this.tweens.add({ targets: s.base, x: x * T + T / 2, y: y * T + T - 4, duration: step });
        s.hp.setVisible(false);
      };
      nextStep();
    }).then(() => { s.hp.setVisible(true); const u = unitById(this.st, id); this.drawHp(u); });
  }

  cuUnit(u: Unit, hp: number): CUUnit {
    const [, mx] = attackRange(u);
    return { id: u.id, name: u.name, sprite: this.spriteKey(u), side: u.side, hp, maxHp: u.maxHp, level: u.level, ranged: mx >= 2 && u.equipped >= 0 && ITEMS[u.items[u.equipped]]?.weapon === 'bow' };
  }

  bgFor(terrain: string): string {
    if (this.st.defId === 'b1') return 'market';
    if (this.st.defId === 'b3') return 'dungeon';
    return ({ road: 'road', grass: 'field', woods: 'forest', hill: 'hill', ford: 'river', water: 'river' } as Record<string, string>)[terrain] || 'field';
  }

  async animExchange(e: Extract<BEvent, { t: 'attack' } | { t: 'spell' }>, xp: { id: string; amount: number; toNext?: number }[]) {
    const st = this.st;
    const actor = unitById(st, e.actor);
    const units: Record<string, CUUnit> = { [actor.id]: this.cuUnit(actor, actor.hp) };
    if (e.t === 'attack') units[e.target] = this.cuUnit(unitById(st, e.target), e.strikes[0].hpBefore);
    else for (const h of e.hits) units[h.target] = this.cuUnit(unitById(st, h.target), h.hpBefore);
    if (e.t === 'spell' && units[actor.id] && e.hits.some((h) => h.target === actor.id)) units[actor.id].hp = e.hits.find((h) => h.target === actor.id)!.hpBefore;
    // face each other on the map first
    if (e.t === 'attack') {
      const t = unitById(st, e.target);
      this.faceSprite(actor.id, t.x > actor.x ? 'right' : t.x < actor.x ? 'left' : t.y > actor.y ? 'down' : 'up');
    }
    if (Session.settings.skipCloseups || (window as unknown as { __autoBattle?: boolean }).__autoBattle) {
      // quick on-map version
      if (e.t === 'attack') {
        const t = unitById(st, e.target);
        for (const k of e.strikes) {
          Audio.play(k.result === 'miss' ? 'miss' : k.result === 'crit' ? 'crit' : 'hit');
          this.floatAt(t.x, t.y, k.result === 'miss' ? 'MISS' : `${k.damage}${k.result === 'crit' ? '!' : ''}`, k.result === 'crit' ? COL.gold : '#ffffff');
          const s = this.sprites.get(t.id);
          if (s && k.result !== 'miss') this.tweens.add({ targets: s.spr, alpha: 0.3, yoyo: true, duration: 80, repeat: 1 });
          this.drawHp(t, k.hpAfter);
          await this.wait(380);
        }
      } else {
        Audio.play(e.spell === 'mend' ? 'mend' : e.spell === 'hellfire' ? 'hellfire' : 'ember');
        const fxKey = 'fx_' + (e.spell === 'mend' ? 'mend' : e.spell === 'hellfire' ? 'hellfire' : e.spell === 'drain' ? 'drain' : 'ember');
        for (const h of e.hits) {
          const t = unitById(st, h.target);
          const fx = this.add.sprite(t.x * T + T / 2, t.y * T + T / 2, fxKey).setScale(0.5);
          this.world.add(fx);
          fx.play(fxKey); fx.once('animationcomplete', () => fx.destroy());
          this.floatAt(t.x, t.y, h.heal ? `+${h.amount}` : `${h.amount}`, h.heal ? COL.green : '#ffffff');
          this.drawHp(t, h.hpAfter);
        }
        await this.wait(600);
      }
      for (const x of xp) { const u = unitById(st, x.id); this.floatAt(u.x, u.y, xpFloat(x.amount, x.toNext), COL.gold); }
      if (xp.length) await this.wait(300);
      return;
    }
    const terr = e.terrain;
    await new Promise<void>((resolve) => {
      const data: CUData = { ev: e, units, bg: this.bgFor(terr), xp, onDone: resolve };
      this.scene.launch('CloseUp', data);
      this.scene.bringToTop('CloseUp');
    });
  }

  floatAt(x: number, y: number, s: string, color: string) {
    const t = txt(this, x * T + T / 2, y * T, s, { size: 14, color, bold: true, origin: [0.5, 1], stroke: true });
    t.setStroke('#0b0816', 3);
    this.world.add(t);
    this.tweens.add({ targets: t, y: y * T - 16, alpha: 0, delay: 450, duration: 450, onComplete: () => t.destroy() });
  }

  // ------------------------------------------------------------------ menu & end
  async battleMenu() {
    if (this.mode === 'busy') { toast(this, 'Wait for the current action to finish.'); return; }
    const prev = this.mode;
    const st = this.st;
    const u = current(st);
    this.mode = 'busy';
    type Row = { label: string; run: () => Promise<void | 'stop'> | void | 'stop'; enabled?: boolean; reason?: string };
    const rows: Row[] = [
      { label: 'Objective & tips', run: () => showLine(this, { s: 'Objective', t: `${this.def.objectiveText} Tap enemies to see their reach. Purple tiles are about to explode${st.chapter === 2 ? ', orange stores are about to burn, blue rows are about to flood' : ''}. The leader's Retreat Horn (Item) withdraws everyone safely.` }) },
    ];
    if (st.defId === 'c2_05' && u?.side === 'ally' && u.leader) rows.push({ label: '"You could help." (Lucifer)', run: () => this.askWheelHint() });
    if (canAbandon(st) && u?.side === 'ally') rows.push({ label: 'Let the raft go (keep the one bank saved)', run: () => this.abandonFlow() });
    rows.push(
      { label: `Fast enemy turns: ${Session.settings.fastBattle ? 'ON' : 'OFF'}`, run: () => { Session.settings.fastBattle = !Session.settings.fastBattle; Session.saveSettings(); } },
      { label: `Close-up animations: ${Session.settings.skipCloseups ? 'OFF' : 'ON'}`, run: () => { Session.settings.skipCloseups = !Session.settings.skipCloseups; Session.saveSettings(); } },
      { label: `Lucifer's remarks: ${Session.settings.banter !== false ? 'ON' : 'OFF'}`, run: () => { Session.settings.banter = Session.settings.banter === false; Session.saveSettings(); } },
      { label: 'Remarks history', run: () => showHistory(this) },
      { label: 'Save and return to title', run: async () => { this.save(); await Session.store.flush(); this.scene.stop('CloseUp'); this.scene.start('Title'); return 'stop' as const; } },
    );
    const i = await menu(this, this.def.title, rows.map((r) => ({ label: r.label, enabled: r.enabled, reason: r.reason })), { info: 'The battle saves after every turn and every move.' });
    if (i >= 0 && (await rows[i].run()) === 'stop') return;
    if (st.outcome) { this.resolveTurn?.(); this.resolveTurn = null; return; }
    this.mode = prev;
    if (prev === 'command') this.enterCommand();
    else if (prev === 'move') { this.drawMoveOverlay(); this.showActHere(); }
  }

  /** Battle 05: the short question, then (asked again) the willingness check and a path overlay. */
  async askWheelHint() {
    const st = this.st, u = current(st)!;
    if (!st.flags.luc05asked) {
      st.flags.luc05asked = true;
      this.save();
      await runNodes(this, SCRIPTS.c2_luc05a);
      return;
    }
    const r = luciferWheelHint(st, u);
    this.save();
    if (r.agreed && r.path.length) {
      await runNodes(this, SCRIPTS.c2_luc05yes);
      this.hintPath = { id: u.id, path: r.path };
    } else await runNodes(this, SCRIPTS.c2_luc05no);
  }

  async abandonFlow() {
    Banter.block(true);
    const k = await choose(this, ['Keep trying for both', 'Let the raft go'], { s: 'Pip', t: 'If I let her go, the bank you saved stays saved and the other district is evacuated. It loses its building.' });
    Banter.block(false);
    if (k !== 1) return;
    const ev = abandonSecondBank(this.st);
    this.save();
    await this.play(ev);
  }

  async finish() {
    const st = this.st;
    this.mode = 'busy';
    this.clearCmd();
    this.overlay.clear();
    this.ending = true;
    const win = st.outcome === 'victory';
    Audio.music(win ? 'victory' : null);
    if (!win) Audio.play(st.outcome === 'retreat' ? 'horn' : 'defeat');
    await this.banner(win ? 'Victory!' : st.outcome === 'retreat' ? 'Retreat' : 'Defeat', win ? this.def.title : '');
    const info = endBattle(this, st);
    await showLine(this, { s: win ? 'Victory' : 'Sanctuary', t: info.message });
    info.next();
  }
}
