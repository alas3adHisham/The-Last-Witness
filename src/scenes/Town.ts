// Bellford: tap-to-walk / keyboard exploration, NPCs, shop, sanctuary, reserve camp and party menu.
import Phaser from 'phaser';
import { Session } from '../game/session';
import { playScript, startBattle, go, startChapter2, goHub, startTraining } from '../game/flow';
import { COURSES, COURSE_IDS, MAX_TRAINEES, canTrain, partnerLevel, trainedToday, trainingFee, trainingOpen } from '../content/training';
import { TOWN_ROWS, TOWN_LEGEND, townNpcs, NPC_LINES, type Npc, type Dir } from '../content/town';
import { HW_LEGEND, hubRows, hubNpcs, HUB_LINES, hubObjective } from '../content/highwater';
import { Hub } from './hub';
import { Banter } from '../game/banter';
import { SCRIPTS } from '../content/story';
import { tileFrame } from './Boot';
import { drawDepth } from '../ui/depth';
import { drawDecor, variantOf, footShadow, addLighting, cellRand } from '../ui/decor';
import { runNodes, heroPortrait } from './Story';
import { txt, button, showLine, showLines, choose, toast, menu, COL, type Line } from '../ui/ui';
import { Audio } from '../audio/audio';
import { ITEMS, MAX_ITEMS, CLASSES } from '../sim/data';
import { buy, sell, revive, reviveCost, promoteAtSanctuary, toggleDeploy, leader, canPromote, type Campaign } from '../sim/campaign';
import { className, canEquip, totalAtk, autoEquip, defOf, accessoryOf, weaponOf, xpToNext, XP_PER_LEVEL, type Unit } from '../sim/units';
import { toCamp, fromCamp, recoverStarterSword, ownsStarterSword } from '../sim/chapter2';
import { compareText, slotTag } from '../ui/gear';
const recoverStarterSwordAvailable = (c: Campaign) => !ownsStarterSword(c);
import { POWERS } from '../sim/lucifer';

const T = 32, S = 2, D = T * S;
const SHOP = ['herb', 'iron_sword', 'longbow', 'oak_staff', 'ash_staff', 'iron_knuckles', 'spear', 'lance', 'hand_axe', 'yew_bow'];
const DVEC: Record<Dir, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const SQUARE = (x: number, y: number) => x >= 8 && x <= 16 && y >= 5 && y <= 10;

export class TownScene extends Phaser.Scene {
  world!: Phaser.GameObjects.Container;
  player!: Phaser.GameObjects.Sprite;
  px = 12; py = 14; dir: Dir = 'up';
  moving = false;
  busy = false;
  path: [number, number][] = [];
  afterPath: (() => void) | null = null;
  npcs: { n: Npc; spr: Phaser.GameObjects.Sprite }[] = [];
  hud!: Phaser.GameObjects.Container;
  goldText!: Phaser.GameObjects.Text;
  hint!: Phaser.GameObjects.Text;
  saveTimer: Phaser.Time.TimerEvent | null = null;
  fromDefeat = false;
  units!: Phaser.GameObjects.Container;
  shadows!: Phaser.GameObjects.Container;
  /** which town: bellford, highwater, or highwater_low (after the waterline falls) */
  mapId = 'bellford';
  rows: string[] = TOWN_ROWS;
  legend: Record<string, { tile: string; walk: boolean; under?: string }> = TOWN_LEGEND;
  hub!: Hub;
  constructor() { super('Town'); }
  get mw() { return this.rows[0].length; }
  get mh() { return this.rows.length; }
  get isHub() { return this.mapId !== 'bellford'; }

  override update() { this.units?.sort('y'); }

  init(d: { map?: string; x?: number; y?: number; dir?: Dir; fromDefeat?: boolean }) {
    this.mapId = d?.map && d.map !== 'bellford' ? d.map : 'bellford';
    this.px = d?.x ?? 12; this.py = d?.y ?? 14; this.dir = d?.dir ?? 'up'; this.fromDefeat = !!d?.fromDefeat;
    this.path = []; this.moving = false; this.busy = false; this.npcs = []; this.afterPath = null;
  }

  get c(): Campaign { return Session.c; }

  /** The walking leader carries the weapon family currently equipped (sword look when unknown). */
  playerKey(): string {
    const c = Session.c;
    const base = c.look === 'male' ? 'lead_m' : 'lead_f';
    const lead = c.roster.find((u) => u.leader);
    const w = lead ? weaponOf(lead) : null;
    return w?.weapon && this.textures.exists(`spr_${base}_${w.weapon}`) ? `${base}_${w.weapon}` : base;
  }

  /** After gear changes at camp, swap the walking pose. */
  refreshPlayerLook() {
    const k = this.playerKey();
    if (!this.player || this.player.getData('key') === k) return;
    this.player.setTexture('spr_' + k, 0).setData('key', k);
    this.face(this.dir);
  }

  create() {
    this.cameras.main.fadeIn(300);
    const c = this.c;
    const low = this.mapId === 'highwater_low';
    if (this.isHub) { this.rows = hubRows(c, low); this.legend = HW_LEGEND; } else { this.rows = TOWN_ROWS; this.legend = TOWN_LEGEND; }
    this.hub = new Hub(this);
    Audio.music(this.isHub ? 'town' : c.step === 'market' ? 'market' : c.step === 'town2' ? 'night' : 'town');
    this.world = this.add.container(0, 0).setScale(S);
    const trees: [number, number][] = [];
    this.rows.forEach((row, y) => [...row].forEach((ch, x) => {
      const def = this.legend[ch] || this.legend['.'] || this.legend['~'];
      if (this.isHub) {
        if (def.under) this.world.add(this.add.image(x * T, y * T, 'tiles', tileFrame(this, variantOf(this, def.under, x, y))).setOrigin(0));
      } else if (!['grass', 'cobble', 'road', 'flowers'].includes(def.tile)) this.world.add(this.add.image(x * T, y * T, 'tiles', tileFrame(this, variantOf(this, ch === 'T' || ch === 'f' || ch === 'b' || ch === 'x' || ch === 'A' ? 'grass' : 'cobble', x, y))).setOrigin(0));
      if (!this.isHub && ch === 'T' && this.textures.exists('deco_tree')) { trees.push([x, y]); return; }  // drawn standing, below
      this.world.add(this.add.image(x * T, y * T, 'tiles', tileFrame(this, variantOf(this, def.tile, x, y))).setOrigin(0));
    }));
    // grass spilling over paths, and small flat props on open grass
    const grassy = '.*Tf';
    if (!this.isHub) {
      this.world.add(drawDecor(this, {
        w: this.mw, h: this.mh, tile: T, density: 0.28, props: ['prop_tuft', 'prop_tuft', 'prop_flowers', 'prop_leaves'],
        ground: (x, y) => { const ch = this.tileAt(x, y); return grassy.includes(ch) ? 'grass' : ',=v'.includes(ch) ? 'paved' : 'other'; },
        propOk: (x, y) => this.tileAt(x, y) === '.',
      }));
      // a few fallen leaves on the square
      this.world.add(drawDecor(this, {
        w: this.mw, h: this.mh, tile: T, density: 0.1, props: ['prop_leaves'],
        ground: () => 'other', propOk: (x, y) => this.tileAt(x, y) === ',',
      }));
    } else {
      // flotsam on the planks and the mud
      this.world.add(drawDecor(this, {
        w: this.mw, h: this.mh, tile: T, density: 0.12, props: ['prop_debris', 'prop_leaves'],
        ground: () => 'other', propOk: (x, y) => 'PJm'.includes(this.tileAt(x, y)),
      }));
    }
    const tallTiles = ['tree', 'house', 'housewin', 'housedoor', 'sanctdoor', 'roofgrey', 'stall', 'stall2', 'counter', 'steeple', 'bell', 'board', 'forge', 'roofwet'];
    this.world.add(drawDepth(this, {
      w: this.mw, h: this.mh, tile: T,
      relief: (x, y) => {
        const def = this.legend[this.tileAt(x, y)] || this.legend['.'] || this.legend['~'];
        if (def.tile === 'tree') return 'low';
        if (tallTiles.includes(def.tile)) return 'tall';
        if (def.tile === 'water' || def.tile === 'fountain') return 'sunk';
        if (!def.walk) return 'low';
        // Highwater's planks stand on legs above the water: give them a cast shadow
        if (this.isHub && ['planks', 'roofwalk', 'platform', 'bridge', 'rails', 'ladder'].includes(def.tile)) return this.mapId === 'highwater_low' ? 'flat' : 'low';
        return 'flat';
      },
      blocked: (x, y) => !(this.legend[this.tileAt(x, y)] || { walk: false }).walk,
    }));
    // eaves: the roof throws a shadow onto the wall below it
    const eaves = this.add.graphics();
    this.rows.forEach((row, y) => [...row].forEach((ch, x) => {
      if (!this.isHub && 'wdDv'.includes(ch) && 'RH'.includes(this.tileAt(x, y - 1))) {
        for (let i = 0; i < 7; i++) { eaves.fillStyle(0x000000, 0.4 * (1 - i / 7)); eaves.fillRect(x * T, y * T + i, T, 1); }
      }
      if (this.isHub && ch === 'd' && this.tileAt(x, y - 1) === 'u') {
        for (let i = 0; i < 7; i++) { eaves.fillStyle(0x000000, 0.4 * (1 - i / 7)); eaves.fillRect(x * T, y * T + i, T, 1); }
      }
    }));
    this.world.add(eaves);
    if (this.isHub) this.hub.decorate();
    this.shadows = this.add.container(0, 0);
    this.units = this.add.container(0, 0);
    this.world.add([this.shadows, this.units]);
    for (const [x, y] of trees) {
      this.shadows.add(this.add.image(x * T + T / 2 + 3, y * T + T - 3, 'soft_shadow').setDisplaySize(40, 14).setAlpha(0.6));
      this.units.add(this.add.image(x * T + T / 2, y * T + T, 'deco_tree').setOrigin(0.5, 1));
    }
    if (c.step === 'town2' && !this.isHub) {
      this.world.add(this.add.rectangle(0, 0, 24 * T, 16 * T, 0x101840, 0.35).setOrigin(0));
      // lit windows glow at night
      TOWN_ROWS.forEach((row, y) => [...row].forEach((ch, x) => {
        if (ch === 'w' && cellRand(x, y, 1) < 0.7) this.world.add(this.add.image(x * T + T / 2, y * T + T / 2, 'glow').setDisplaySize(70, 56).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.55));
      }));
    }
    for (const n of this.isHub ? hubNpcs(c, low) : townNpcs(c)) {
      const spr = this.add.sprite(n.x * T + T / 2, n.y * T + T, 'spr_' + n.sprite, 0).setOrigin(0.5, 1);
      spr.play(`${n.sprite}_${n.dir}`); spr.anims.pause();
      this.units.add(spr);
      footShadow(this, this.shadows, spr);
      this.npcs.push({ n, spr });
    }
    const pk = this.playerKey();
    this.player = this.add.sprite(this.px * T + T / 2, this.py * T + T, 'spr_' + pk, 0).setOrigin(0.5, 1);
    this.player.setData('key', pk);
    this.units.add(this.player);
    footShadow(this, this.shadows, this.player);
    this.face(this.dir);
    this.follow(true);
    addLighting(this, c.step === 'town2' && !this.isHub ? 'night' : 'day');
    this.buildHud();
    this.setupInput();
    this.saveNow();
    this.time.delayedCall(350, () => this.arrival());
  }

  // ------------------------------------------------------------------ helpers
  tileAt(x: number, y: number) { return this.rows[y]?.[x] ?? (this.isHub ? '~' : 'T'); }
  npcAt(x: number, y: number) { return this.npcs.find((e) => e.n.x === x && e.n.y === y); }
  walkable(x: number, y: number) {
    const def = this.legend[this.tileAt(x, y)];
    return !!def?.walk && !this.npcAt(x, y);
  }
  face(d: Dir) { this.dir = d; const k = this.player.getData('key'); this.player.play(`${k}_${d}`, true); this.player.anims.pause(); this.player.setFrame(['down', 'left', 'right', 'up'].indexOf(d) * 4); }
  follow(instant = false) {
    const W = this.scale.width, H = this.scale.height;
    const ww = this.mw * D, wh = this.mh * D;
    const tx = ww <= W ? (W - ww) / 2 : Phaser.Math.Clamp(W / 2 - (this.px * D + D / 2), W - ww, 0);
    const ty = Phaser.Math.Clamp(H / 2 - (this.py * D + D / 2), H - wh, 0);
    if (instant) this.world.setPosition(Math.round(tx), Math.round(ty));
    else this.tweens.add({ targets: this.world, x: Math.round(tx), y: Math.round(ty), duration: 150 });
  }
  saveNow() { Session.save({ kind: 'town', map: this.mapId, x: this.px, y: this.py, dir: this.dir }); }
  saveSoon() { this.saveTimer?.remove(); this.saveTimer = this.time.delayedCall(500, () => this.saveNow()); }

  objective(): string {
    const c = this.c;
    if (this.isHub) return hubObjective(c, this.mapId === 'highwater_low');
    if (c.chapter >= 2) return c.flags.c2_highwater ? 'The east gate leads back to Highwater.' : 'Leave by the east gate for the flooded border (The High Road).';
    switch (c.step) {
      case 'market': return c.flags.bought ? 'Head back across the square.' : "Buy two hot parcels at Marta's bakery (west).";
      case 'b1': return 'The Veyran vanguard still holds the square. Walk into it to fight.';
      case 'town1': return 'Prepare, then leave by the east gate (Two Roads).';
      case 'town2': return 'The town hall stairs lead down to the old cellar.';
      default: return '';
    }
  }

  buildHud() {
    const W = this.scale.width;
    this.hud = this.add.container(0, 0).setDepth(500).setScrollFactor(0);
    const g = this.add.graphics();
    g.fillStyle(0x0b0816, 0.72).fillRoundedRect(10, 10, 560, 84, 10);
    this.hud.add(g);
    this.hud.add(this.add.image(38, 34, 'icon_gold').setScale(1.4));
    this.goldText = txt(this, 62, 20, '', { size: 24, color: COL.gold });
    this.hint = txt(this, 22, 56, '', { size: 20, color: COL.text, wrap: 540 });
    this.hud.add([this.goldText, this.hint]);
    const mb = button(this, W - 196, 8, 186, 84, 'Party', () => this.partyMenu(), { icon: 'icon_menu' });
    this.hud.add(mb);
    this.refreshHud();
  }
  refreshHud() {
    this.refreshPlayerLook();
    const c = this.c;
    this.goldText.setText(`${c.gold} gold${c.lucifer.contacted ? `     Control ${c.lucifer.control}` : ''}`);
    this.hint.setText(this.objective());
  }

  setupInput() {
    const kb = this.input.keyboard!;
    const cur = kb.createCursorKeys();
    const wasd = kb.addKeys('W,A,S,D') as Record<string, Phaser.Input.Keyboard.Key>;
    this.events.on('update', () => {
      if (this.busy || this.moving) return;
      let d: Dir | null = null;
      if (cur.left.isDown || wasd.A.isDown) d = 'left'; else if (cur.right.isDown || wasd.D.isDown) d = 'right';
      else if (cur.up.isDown || wasd.W.isDown) d = 'up'; else if (cur.down.isDown || wasd.S.isDown) d = 'down';
      if (d) { this.path = []; this.afterPath = null; this.tryStep(d); }
      else if (this.path.length) { const [nx, ny] = this.path.shift()!; this.tryStep(this.dirTo(nx, ny)); }
      else if (this.afterPath) { const f = this.afterPath; this.afterPath = null; f(); }
    });
    kb.on('keydown', (e: KeyboardEvent) => {
      if (this.busy) return;
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyZ') { const [dx, dy] = DVEC[this.dir]; this.interactAt(this.px + dx, this.py + dy); }
      else if (e.code === 'Escape' || e.code === 'KeyM' || e.code === 'KeyX') this.partyMenu();
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => {
      if (this.busy || over.length) return;
      const tx = Math.floor((p.x - this.world.x) / D), ty = Math.floor((p.y - this.world.y) / D);
      if (tx < 0 || ty < 0 || tx >= this.mw || ty >= this.mh) return;
      this.tapTile(tx, ty);
    });
  }

  dirTo(x: number, y: number): Dir { return x > this.px ? 'right' : x < this.px ? 'left' : y > this.py ? 'down' : 'up'; }

  bfs(tx: number, ty: number, adjacentOk: boolean): [number, number][] | null {
    const W = this.mw;
    const key = (x: number, y: number) => y * W + x;
    const prev = new Map<number, number>();
    const q: [number, number][] = [[this.px, this.py]];
    prev.set(key(this.px, this.py), -1);
    while (q.length) {
      const [x, y] = q.shift()!;
      const goal = adjacentOk ? Math.abs(x - tx) + Math.abs(y - ty) === 1 : x === tx && y === ty;
      if (goal) {
        const out: [number, number][] = [];
        let k = key(x, y);
        while (k !== key(this.px, this.py)) { out.unshift([k % W, Math.floor(k / W)]); k = prev.get(k)!; }
        return out;
      }
      for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
        const nx = x + dx, ny = y + dy;
        if (prev.has(key(nx, ny)) || !this.walkable(nx, ny)) continue;
        prev.set(key(nx, ny), key(x, y));
        q.push([nx, ny]);
      }
    }
    return null;
  }

  tapTile(tx: number, ty: number) {
    if (Math.abs(tx - this.px) + Math.abs(ty - this.py) === 1 && !this.walkable(tx, ty)) { this.face(this.dirTo(tx, ty)); this.interactAt(tx, ty); return; }
    if (this.walkable(tx, ty)) {
      const p = this.bfs(tx, ty, false);
      if (p) { this.path = p; this.afterPath = null; this.showMarker(tx, ty); }
      return;
    }
    if (tx === this.px && ty === this.py) return;
    // tapped something solid: walk next to it, then interact
    const p = this.bfs(tx, ty, true);
    if (p) { this.path = p; this.afterPath = () => { this.face(this.dirTo(tx, ty)); this.interactAt(tx, ty); }; this.showMarker(tx, ty); }
  }

  showMarker(x: number, y: number) {
    const m = this.add.rectangle(x * T + T / 2, y * T + T / 2, T - 4, T - 4).setStrokeStyle(2, 0xf2c84b);
    this.world.add(m);
    this.tweens.add({ targets: m, alpha: 0, duration: 600, onComplete: () => m.destroy() });
  }

  tryStep(d: Dir) {
    this.face(d);
    const [dx, dy] = DVEC[d];
    const nx = this.px + dx, ny = this.py + dy;
    if (this.c.step === 'market' && this.tileAt(nx, ny) === 'g') { this.path = []; this.blockedGate(); return; }
    if (!this.walkable(nx, ny)) { this.path = []; return; }
    this.moving = true;
    this.px = nx; this.py = ny;
    this.player.anims.resume();
    Audio.play('step');
    this.tweens.add({
      targets: this.player, x: nx * T + T / 2, y: ny * T + T, duration: 150, onComplete: () => {
        this.moving = false;
        if (!this.path.length) { this.player.anims.pause(); this.face(this.dir); }
        this.saveSoon();
        this.arrived();
      },
    });
    this.follow();
  }

  async talk(lines: Line[]) { this.busy = true; this.path = []; await showLines(this, lines); this.busy = false; }

  async blockedGate() {
    await this.talk([{ s: this.c.heroName, p: heroPortrait(), t: "Breakfast first. Marta's parcels won't stay hot forever." }]);
  }

  // ------------------------------------------------------------------ story triggers
  async arrival() {
    const c = this.c;
    if (this.isHub) { await this.hub.arrival(this.fromDefeat); this.fromDefeat = false; this.refreshHud(); return; }
    if (this.fromDefeat) {
      this.fromDefeat = false;
      await this.talk([{ s: 'Brother Aldo', p: 'priest', t: 'Back on your feet. The candles held. Your fallen friends are waiting for you here when you are ready.' }]);
    }
    if (c.step === 'market' && !c.flags.intro) {
      c.flags.intro = true;
      await this.talk([
        { t: 'Bellford, a market town with more hens than soldiers. A bright morning.' },
        { s: c.heroName, p: heroPortrait(), t: "Two hot parcels from Marta's. Then home. Nothing ever happens here." },
        { s: 'Tip', t: 'Tap where you want to walk, or use the arrow keys. Tap people to talk. The Party button opens your group.' },
      ]);
      this.saveNow();
    }
    if (c.chapter >= 2 && !this.isHub && !c.flags.c2_highwater && !c.flags.c2_prepTip) {
      c.flags.c2_prepTip = true;
      await this.talk([
        { s: 'Tip', t: 'Prepare before you leave. Brother Aldo at the sanctuary revives fallen friends, the shop sells gear, and the camp sets who deploys.' },
        { s: 'Tip', t: 'When you are ready, leave by the east gate for the flooded border.' },
      ]);
      this.saveNow();
    }
    this.refreshHud();
  }

  async arrived() {
    const c = this.c;
    if (this.isHub) return this.hub.arrived();
    if (c.chapter >= 2 && this.tileAt(this.px, this.py) === 'g') {
      this.busy = true; this.path = [];
      if (!c.flags.c2_highwater) {
        const i = await choose(this, ['Take the border road (Battle: The High Road)', 'Stay in Bellford'], { t: 'The road to the flooded border. Two days out, it runs down into the river.' });
        if (i === 0) return c.flags.c2_roadSeen ? startBattle(this, 'c2_01') : playScript(this, 'c2_road');
      } else {
        const i = await choose(this, ['Travel to Highwater', 'Stay in Bellford'], { t: 'The road to Highwater.' });
        if (i === 0) return goHub(this);
      }
      this.busy = false;
      this.tryStep('left');
      return;
    }
    if (c.step === 'market' && c.flags.bought && SQUARE(this.px, this.py) && !c.flags.swallowed) {
      this.busy = true; this.path = [];
      playScript(this, 'swallow');
      return;
    }
    if (c.step === 'b1' && SQUARE(this.px, this.py)) {
      this.busy = true; this.path = [];
      const i = await choose(this, ['Fight for the square', 'Not yet'], { t: 'The Veyran vanguard still holds the market square.' });
      if (i === 0) return startBattle(this, 'b1');
      this.busy = false;
      this.tryStep('down');
      return;
    }
    if (this.tileAt(this.px, this.py) === 'g') {
      if (c.step === 'town1') {
        this.busy = true; this.path = [];
        const i = await choose(this, ['March east (Battle: Two Roads)', 'Stay in town'], { t: 'The east road. Bridge or ford, the Veyran column is waiting.' });
        if (i === 0) return startBattle(this, 'b2');
        this.busy = false;
        this.tryStep('left');
      } else if (c.step === 'town2') {
        await this.talk([{ s: 'Nera', p: 'nera', t: "The column's gone quiet. Whatever happens next happens under the town hall." }]);
        this.tryStep('left');
      }
      return;
    }
    if (this.tileAt(this.px, this.py) === 'v') {
      if (c.step === 'town2') {
        this.busy = true; this.path = [];
        const i = await choose(this, ['Go down into the cellar (Battle: The Empty Cell)', 'Not yet'], { t: 'Stairs down to the old cellar. Torchlight, and chanting.' });
        if (i === 0) { playScript(this, 'b3_intro'); return; }
        this.busy = false;
        this.tryStep('down');
      } else if (c.step === 'town1') {
        await this.talk(NPC_LINES.hall_closed);
        this.tryStep('down');
      } else if (c.step === 'done') {
        await this.talk([{ t: 'The cellar is empty now, in the ordinary way.' }]);
        this.tryStep('down');
      }
    }
  }

  // ------------------------------------------------------------------ interactions
  async interactAt(x: number, y: number) {
    if (this.busy) return;
    const e = this.npcAt(x, y);
    const ch = this.tileAt(x, y);
    if (e) {
      e.spr.play(`${e.n.sprite}_${({ up: 'down', down: 'up', left: 'right', right: 'left' } as const)[this.dir]}`); e.spr.anims.pause();
      return this.npcAction(e.n);
    }
    if (this.isHub) return this.hub.interactTile(ch, x, y);
    if (ch === 'c') { const m = this.npcs.find((q) => q.n.id === 'marta'); if (m) return this.npcAction(m.n); }
    if (ch === 'D') return this.npcAction({ id: 'aldo', name: 'Brother Aldo', sprite: 'priest', x, y, dir: 'down', action: this.c.step === 'market' ? 'aldo_early' : 'sanctuary' });
    if (ch === 'A') return this.c.step === 'market' ? this.talk([{ t: 'An old campsite. Somebody left a very good stick here.' }]) : this.camp();
    if (ch === 'F') return this.talk([{ t: 'Coins glint at the bottom of the fountain. You have had enough of coins for one day.' }]);
    if (ch === 'S') return this.talk([{ t: this.c.step === 'market' ? 'Turnips, ribbons, a very judgmental goose.' : 'The stall is shuttered. Somebody chalked "BACK AFTER THE INVASION".' }]);
    if (ch === 'd') return this.talk([{ t: x === 19 && this.c.step !== 'market' ? "Fenn's back door. He's out front by his stall." : 'Locked. Someone inside is pretending not to be home.' }]);
    if (ch === 'w') return this.talk([{ t: 'Through the window: a cat, asleep on a loaf.' }]);
  }

  async npcAction(n: Npc) {
    const c = this.c;
    const a = n.action;
    if (NPC_LINES[a]) return this.talk(NPC_LINES[a]);
    if (HUB_LINES[a]) return this.talk(HUB_LINES[a]);
    if (a.startsWith('hw_')) return this.hub.npc(a);
    switch (a) {
      case 'baker': return this.baker();
      case 'sanctuary': return this.sanctuary();
      case 'shop': return this.shop();
      case 'camp': return this.camp();
      case 'ivo':
        if (!c.flags.asked_ferryman) { this.busy = true; await runNodes(this, SCRIPTS.ferry_ask); this.busy = false; this.saveNow(); return; }
        return this.talk([{ s: 'Ivo', p: 'ivo', t: 'The ford woods, south of the river crossing. Straw hat. Bad knee. Please.' }]);
      case 'kid': return this.kid();
    }
  }

  async baker() {
    const c = this.c;
    const lead = leader(c);
    if (c.step === 'market' && !c.flags.bought) {
      this.busy = true;
      await showLines(this, [{ s: 'Marta', p: 'baker', t: 'Two hot parcels, same as always? Four coppers.' }]);
      const i = await choose(this, ['Pay 4 gold for two hot parcels', 'Just looking']);
      if (i === 0) {
        c.gold -= 4;
        lead.items.push('hot_parcel', 'hot_parcel');
        c.flags.bought = true;
        Audio.play('coin');
        await showLines(this, [
          { t: 'You hand over a silver piece. Marta gives you two parcels and one copper of change.' },
          { t: 'Both hands full, you hold the copper between your lips.' },
          { s: 'Marta', p: 'baker', t: "Mind the square. Old Hobb's boy is chasing that hen again." },
        ]);
        this.refreshHud();
        this.saveNow();
      }
      this.busy = false;
      return;
    }
    if (c.step === 'market') return this.talk([{ s: 'Marta', p: 'baker', t: 'Go on, eat them while they are hot.' }]);
    // later: Marta sells parcels at cost
    this.busy = true;
    await showLines(this, [{ s: 'Marta', p: 'baker', t: c.step === 'town2' ? "They took my flour, but not the last batch. Parcels, six gold. They're healing, I swear it's the butter." : 'Parcels for the fighters? Six gold each. Restores six HP.' }]);
    await this.buyFlow(['hot_parcel']);
    this.busy = false;
  }

  async kid() {
    const c = this.c;
    this.busy = true;
    const holder = c.roster.find((u) => u.items.includes('hot_parcel'));
    if (!holder) {
      await showLines(this, [{ s: 'Boy', p: 'villager', t: "The soldiers took the bakery's flour. Biscuit and me haven't eaten since yesterday." }, { t: "You've got nothing warm left to give. Marta might." }]);
      this.busy = false; return;
    }
    const before = !!c.flags.gave_parcel;
    await runNodes(this, SCRIPTS.kid_kindness);
    if (!before && c.flags.gave_parcel) {
      const i = holder.items.indexOf('hot_parcel');
      holder.items.splice(i, 1);
      if (holder.equipped > i) holder.equipped--;
    }
    c.flags.kid_done = true;
    this.npcs.find((e) => e.n.id === 'kid')?.spr.destroy();
    this.npcs = this.npcs.filter((e) => e.n.id !== 'kid');
    this.busy = false;
    this.saveNow();
  }

  // ------------------------------------------------------------------ menus
  unitLine(u: Unit) { return `${u.name}  Lv${u.level} ${className(u)}  HP ${u.hp}/${u.maxHp}  Next Lv: ${xpToNext(u)} XP${u.fallen ? '  (fallen)' : ''}`; }

  async partyMenu() {
    if (this.busy) return;
    this.busy = true; this.path = [];
    const c = this.c;
    for (;;) {
      const rows = c.roster.map((u) => ({ label: this.unitLine(u) }));
      const extra: string[] = [];
      if (c.lucifer.contacted) { rows.push({ label: 'Talk to the voice in your chest' }); extra.push('talk'); }
      if (c.lucifer.contacted) { rows.push({ label: `Control ${c.lucifer.control}: borrowed powers` }); extra.push('powers'); }
      rows.push({ label: 'Save and return to title' }); extra.push('title');
      const i = await menu(this, `${c.heroName}'s group • ${c.gold} gold`, rows, { info: 'Progress saves automatically.' });
      if (i < 0) break;
      if (i < c.roster.length) { await this.unitMenu(c.roster[i]); continue; }
      const k = extra[i - c.roster.length];
      if (k === 'talk') { await runNodes(this, SCRIPTS.luc_talk); this.saveNow(); }
      else if (k === 'powers') await this.powersInfo();
      else if (k === 'title') { this.saveNow(); await Session.store.flush(); go(this, 'Title'); return; }
    }
    this.busy = false;
    this.refreshHud();
    this.saveNow();
  }

  async powersInfo() {
    const l = this.c.lucifer;
    const rows = POWERS.map((p) => ({ label: `${p.at}  ${l.control >= p.at && p.chapter <= this.c.chapter ? p.name : '???'}`, enabled: l.control >= p.at && p.chapter <= this.c.chapter, reason: 'Not yet.' }));
    const i = await menu(this, `Control ${l.control}`, rows, { info: 'It shows how much of his power he has let you touch. Asking never costs your action. He may still say no.' });
    if (i >= 0) await showLine(this, { s: POWERS[i].name, t: POWERS[i].desc });
  }

  statText(u: Unit) {
    const w = weaponOf(u)?.name || 'none';
    const acc = accessoryOf(u)?.name;
    return `HP ${u.hp}/${u.maxHp}  MP ${u.mp}/${u.maxMp}  ATK ${totalAtk(u)}  DEF ${defOf(u)}  AGI ${u.agi}  MOV ${u.mov}  XP ${u.xp}/${XP_PER_LEVEL} (${xpToNext(u)} more for Lv${u.level + 1})  Weapon: ${w}${acc ? `  Accessory: ${acc}` : ''}`;
  }

  async unitMenu(u: Unit) {
    const c = this.c;
    for (;;) {
      const rows = u.items.map((id, k) => ({ label: `${slotTag(u, k)}${ITEMS[id].name}` }));
      const i = await menu(this, `${u.name} • Lv${u.level} ${className(u)}`, rows.length ? rows : [{ label: '(no items)', enabled: false, reason: 'Nothing carried.' }], { info: this.statText(u) });
      if (i < 0 || !u.items.length) return;
      const it = ITEMS[u.items[i]];
      const opts: string[] = [];
      if (it.kind === 'weapon' && canEquip(u, it.id) && u.equipped !== i) opts.push('Equip');
      if (it.kind === 'accessory') opts.push(u.accessory === i ? 'Take off' : 'Wear');
      if (!it.bound && c.roster.length > 1) opts.push('Give to…');
      if (!it.bound) opts.push('Put in the camp chest');
      const info = it.kind === 'weapon' || it.kind === 'accessory' ? compareText(u, it.id) : it.desc;
      const j = await menu(this, it.name, opts.map((o) => ({ label: o })), { info: u.equipped === i ? `Equipped. ${it.desc}` : info });
      if (j < 0) continue;
      const o = opts[j];
      if (o === 'Equip') {
        u.equipped = i; Audio.play('select');
        if (u.leader) Banter.hub(this, it.id.startsWith('second_thought') ? 'equip.SecondThought' : `equip.${it.weapon}`, it.id);
      } else if (o === 'Wear') { u.accessory = i; Audio.play('select'); }
      else if (o === 'Take off') { u.accessory = -1; }
      else if (o === 'Give to…') {
        const others = c.roster.filter((x) => x !== u);
        const k = await menu(this, `Give ${it.name} to`, others.map((x) => ({ label: `${x.name} (${x.items.length}/${MAX_ITEMS})`, enabled: x.items.length < MAX_ITEMS, reason: `${x.name}'s hands are full.` })));
        if (k >= 0) { const id = u.items[i]; this.takeItem(u, i); others[k].items.push(id); autoEquip(others[k]); }
      } else if (o.startsWith('Put')) { toCamp(c, u.id, i); }
      this.saveNow();
    }
  }

  takeItem(u: Unit, i: number) {
    u.items.splice(i, 1);
    if (u.equipped === i) u.equipped = -1; else if (u.equipped > i) u.equipped--;
    if (u.accessory != null) { if (u.accessory === i) u.accessory = -1; else if (u.accessory > i) u.accessory--; }
    autoEquip(u);
  }

  async buyFlow(stock: string[]) {
    const c = this.c;
    for (;;) {
      const i = await menu(this, `Buy • ${c.gold} gold`, stock.map((id) => ({ label: `${ITEMS[id].name}  ${ITEMS[id].price}g`, enabled: c.gold >= ITEMS[id].price, reason: 'Not enough gold.' })), { info: 'Tap an item to choose who carries it.' });
      if (i < 0) return;
      const it = ITEMS[stock[i]];
      const k = await menu(this, `${it.name}: who carries it?`, c.roster.map((u) => ({
        label: `${u.name}${it.kind === 'weapon' ? (canEquip(u, it.id) ? '  can equip' : '  cannot equip') : ''}  (${u.items.length}/${MAX_ITEMS})`,
        enabled: u.items.length < MAX_ITEMS, reason: `${u.name} can carry only ${MAX_ITEMS} things.`,
      })), { info: it.desc });
      if (k < 0) continue;
      const err = buy(c, it.id, c.roster[k].id);
      if (err) toast(this, err, COL.red); else { Audio.play('buy'); toast(this, `${c.roster[k].name} got ${it.name}.`, COL.green); }
      this.refreshHud();
      this.saveNow();
    }
  }

  async shop() {
    this.busy = true;
    const c = this.c;
    for (;;) {
      const i = await menu(this, `Fenn's stall • ${c.gold} gold`, [{ label: 'Buy' }, { label: 'Sell' }], { info: "Fenn: 'Patriotic prices. Mostly patriotic.'" });
      if (i < 0) break;
      if (i === 0) await this.buyFlow(SHOP);
      else {
        const k = await menu(this, 'Sell from whose pack?', c.roster.map((u) => ({ label: `${u.name} (${u.items.length})`, enabled: u.items.length > 0, reason: 'Nothing to sell.' })));
        if (k < 0) continue;
        const u = c.roster[k];
        const j = await menu(this, `Sell ${u.name}'s…`, u.items.map((id) => ({ label: `${ITEMS[id].name}  ${ITEMS[id].bound ? '—' : Math.floor(ITEMS[id].price / 2) + 'g'}`, enabled: !ITEMS[id].bound, reason: 'That cannot be sold.' })));
        if (j >= 0) { const err = sell(c, u.id, j); if (err) toast(this, err, COL.red); else Audio.play('coin'); }
        this.refreshHud(); this.saveNow();
      }
    }
    this.busy = false;
  }

  async sanctuary() {
    this.busy = true;
    const c = this.c;
    for (;;) {
      const fallen = c.roster.filter((u) => u.fallen);
      const promo = c.roster.filter((u) => canPromote(u));
      const i = await menu(this, 'Sanctuary of Bellford', [
        { label: `Revive the fallen (${fallen.length})`, enabled: fallen.length > 0, reason: 'Nobody needs reviving.' },
        { label: `Promote (${promo.length} ready)`, enabled: promo.length > 0, reason: 'Promotion opens at level 10.' },
        { label: 'Pray (save)' },
      ], { info: 'Brother Aldo: revival costs 10 gold per level. If you cannot pay, it is free.' });
      if (i < 0) break;
      if (i === 0) {
        const k = await menu(this, 'Revive whom?', fallen.map((u) => ({ label: `${u.name} Lv${u.level}  ${c.gold >= reviveCost(u) ? reviveCost(u) + 'g' : 'free (you are broke)'}` })));
        if (k >= 0) { const r = revive(c, fallen[k].id); Audio.play('mend'); toast(this, `${fallen[k].name} is back on their feet${r.free ? ' (free)' : ` (-${r.paid}g)`}.`, COL.green); }
      } else if (i === 1) {
        const k = await menu(this, 'Promote whom?', promo.map((u) => ({ label: `${u.name} Lv${u.level} → ${CLASSES[u.cls].promotedName}` })), { info: 'Waiting until a higher level (up to 20) gives a bigger bonus.' });
        if (k >= 0) {
          const ok = await choose(this, ['Promote now', 'Wait'], { t: `Promote ${promo[k].name} at level ${promo[k].level}?` });
          if (ok === 0) { const b = promoteAtSanctuary(c, promo[k].id); Audio.play('levelup'); toast(this, `${promo[k].name}: HP+${b.hp} ATK+${b.atk} DEF+${b.def}${b.mov ? ` MOV+${b.mov}` : ''}`, COL.green, 2600); }
        }
      } else { this.saveNow(); await Session.store.flush(); toast(this, 'Saved.', COL.green); }
      this.refreshHud(); this.saveNow();
    }
    this.busy = false;
  }

  /** Training yard: pick a course, then 1 or 2 trainees, pay, spar. Returns true once a match starts. */
  async trainingYard(): Promise<boolean> {
    const c = this.c;
    const k = await menu(this, `Training yard • ${c.gold} gold`, COURSE_IDS.map((id) => {
      const fee = trainingFee(c, id);
      return { label: `${COURSES[id].title} • ${fee}g • up to ${COURSES[id].cap} XP each`, enabled: c.gold >= fee, reason: `Not enough gold (${fee} needed).` };
    }), { info: `Once a day, 1 or ${MAX_TRAINEES} characters spar. Experience is kept win or lose; no gold or loot. ` + COURSE_IDS.map((id) => COURSES[id].blurb.split('.')[0]).join(' / ') + '.' });
    if (k < 0) return false;
    const id = COURSE_IDS[k];
    const picked: string[] = [];
    for (;;) {
      const rows = c.roster.map((u) => ({
        label: `${picked.includes(u.id) ? '✓ ' : '   '}${this.unitLine(u)}`,
        enabled: canTrain(u) && (picked.includes(u.id) || picked.length < MAX_TRAINEES),
        reason: u.fallen ? 'Fallen: revive them at the sanctuary first.' : `At most ${MAX_TRAINEES} can train at once.`,
      }));
      rows.push({ label: picked.length ? `Start: ${picked.length} chosen` : 'Choose 1 or 2 first', enabled: picked.length > 0, reason: 'Choose who trains.' });
      const j = await menu(this, `${COURSES[id].title}: who trains?`, rows, { info: COURSES[id].blurb });
      if (j < 0) return false;
      if (j === c.roster.length) break;
      const uid = c.roster[j].id;
      if (picked.includes(uid)) picked.splice(picked.indexOf(uid), 1); else picked.push(uid);
    }
    const trainees = c.roster.filter((u) => picked.includes(u.id));
    const fee = trainingFee(c, id);
    const who = trainees.map((u) => `${u.name} (vs Lv${partnerLevel(u, id)})`).join(' and ');
    const ok = await choose(this, [`Pay ${fee} gold and spar`, 'Not now'], { t: `${COURSES[id].title}: ${who}. Up to ${COURSES[id].cap} XP each. This uses today's training.` });
    if (ok !== 0) return false;
    return startTraining(this, id, trainees, { map: this.mapId, x: this.px, y: this.py, dir: this.dir });
  }

  async camp() {
    this.busy = true;
    const c = this.c;
    Banter.campVisit();
    for (;;) {
      const lead = leader(c);
      const rows = [
        { label: 'Choose who deploys' },
        { label: `Camp chest (${c.storage.length})`, enabled: c.storage.length > 0, reason: 'The chest is empty.' },
        { label: 'Store carried gear' },
        { label: 'Recover the starter sword', enabled: recoverStarterSwordAvailable(c), reason: 'You still have it.' },
        {
          label: trainedToday(c) ? 'Training yard (done today)' : 'Training yard',
          enabled: trainingOpen(c) && !trainedToday(c),
          reason: !trainingOpen(c) ? 'The yard opens once the square is safe.' : 'Already trained today. A new day starts after the next story battle.',
        },
      ];
      const i = await menu(this, this.isHub ? 'Camp by the ferry' : 'Reserve camp', rows, { info: `The leader always deploys, with up to 11 companions. ${lead.name} can wield every weapon type.` });
      if (i < 0) break;
      if (i === 0) {
        for (;;) {
          const comps = c.roster.filter((u) => !u.leader);
          const k = await menu(this, 'Deployment', comps.map((u) => ({ label: `${c.deploy.includes(u.id) ? '✓ ' : '   '}${this.unitLine(u)}` })), { info: `${c.deploy.length} companions deploying.` });
          if (k < 0) break;
          const err = toggleDeploy(c, comps[k].id);
          if (err) toast(this, err, COL.red);
          this.saveNow();
        }
      } else if (i === 1) {
        const k = await menu(this, 'Camp chest', c.storage.map((id) => ({ label: ITEMS[id].name })));
        if (k < 0) continue;
        const id = c.storage[k];
        const it = ITEMS[id];
        const j = await menu(this, `Give ${it.name} to`, c.roster.map((u) => ({
          label: `${u.name} (${u.items.length}/${MAX_ITEMS})${it.kind === 'weapon' ? (canEquip(u, id) ? '' : '  cannot equip') : ''}`,
          enabled: u.items.length < MAX_ITEMS, reason: 'Hands full: store something first.',
        })), { info: it.desc });
        if (j < 0) continue;
        const u = c.roster[j];
        const wearable = it.kind === 'accessory' || (it.kind === 'weapon' && canEquip(u, id));
        let eq = false;
        if (wearable) eq = (await choose(this, [it.kind === 'accessory' ? 'Carry and wear it' : 'Carry and equip it', 'Just carry it'], { t: compareText(u, id) })) === 0;
        const err = fromCamp(c, k, u.id, eq);
        if (err) toast(this, err, COL.red);
        else if (eq && u.leader && it.kind === 'weapon') Banter.hub(this, id.startsWith('second_thought') ? 'equip.SecondThought' : `equip.${it.weapon}`, id);
        this.saveNow();
      } else if (i === 2) {
        const k = await menu(this, 'Whose gear?', c.roster.map((u) => ({ label: `${u.name} (${u.items.length}/${MAX_ITEMS})`, enabled: u.items.length > 0, reason: 'Nothing carried.' })));
        if (k < 0) continue;
        const u = c.roster[k];
        const j = await menu(this, `Store ${u.name}'s…`, u.items.map((id, n) => ({ label: `${slotTag(u, n)}${ITEMS[id].name}`, enabled: !ITEMS[id].bound, reason: 'That stays with its owner.' })));
        if (j >= 0) { toCamp(c, u.id, j); this.saveNow(); }
      } else if (i === 3) {
        if (recoverStarterSword(c)) toast(this, 'The bronze sword is back in the camp chest.', COL.green);
        this.saveNow();
      } else if (i === 4) {
        if (await this.trainingYard()) { await new Promise(() => {}); } // the scene is leaving for the match
      }
    }
    this.busy = false;
    this.refreshHud();
  }
}
