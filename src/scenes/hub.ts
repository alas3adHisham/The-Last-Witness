// Highwater hub logic for the Town scene: sanctuary boat, contract board at the bell, missing-residents
// chalkboard, roof smith and forge, salvage stall, public ledger, camp chest by the ferry, and the rail
// platform that leads to the next battle (with a camp preview of its terrain first).
import Phaser from 'phaser';
import type { TownScene } from './Town';
import { Session } from '../game/session';
import { playScript, playBattleIntro, go } from '../game/flow';
import { Banter } from '../game/banter';
import { SCRIPTS } from '../content/story';
import { runNodes, heroPortrait } from './Story';
import { menu, choose, toast, showLines, txt, button, panel, COL, type Line } from '../ui/ui';
import { Audio } from '../audio/audio';
import { ITEMS, MAX_ITEMS } from '../sim/data';
import { revive, reviveCost, promoteAtSanctuary, canPromote, leader, hasRecruit } from '../sim/campaign';
import { canEquip, wears } from '../sim/units';
import { CLASSES } from '../sim/data';
import { nextMandatory, openContracts, contractOpen, won, salvageList, salvagePrice, buySalvage, temperWeapon, owesPurse, repayPurse, PURSE } from '../sim/chapter2';
import { C2_BATTLES, c2id } from '../content/ch2';
import { BATTLES } from '../content/battles';
import { parseMap } from '../content/maps';
import { tileFrame } from './Boot';
import { compareText } from '../ui/gear';

const NAMES: Record<string, string> = { '01': 'The High Road', '02': 'Exact Change', A: 'A Very Small Navy', '03': 'The Wrong Bell', '04': 'Bread for the Dead', B: 'Borrowed Names', '05': 'Which Bank?', '06': 'The Cost of Water' };
const SMITH_STOCK = ['herb', 'iron_sword', 'longbow', 'yew_bow', 'spear', 'lance', 'hand_axe', 'dagger', 'ash_staff', 'iron_knuckles'];

/** The chalkboard at the jetty: each name is erased by hand when its task is done. */
const MISSING: { name: string; done: (s: TownScene) => boolean }[] = [
  { name: 'The Arden family (charged twice at the causeway)', done: (s) => won(s.c, '02') },
  { name: 'Nine passengers (customs cages, east reeds)', done: (s) => won(s.c, 'A') },
  { name: "The bellkeeper's apprentice", done: (s) => won(s.c, '03') },
  { name: 'Night shift, the ridge mill', done: (s) => won(s.c, '04') },
  { name: "Names on the chapel rolls", done: (s) => won(s.c, 'B') },
  { name: 'Infirmary patients and machine-shop crew', done: (s) => won(s.c, '05') },
  { name: 'Sluice crews under Warden Olt', done: (s) => won(s.c, '06') },
];

export class Hub {
  constructor(private s: TownScene) {}
  get c() { return this.s.c; }
  get low() { return this.s.mapId === 'highwater_low'; }

  async talk(lines: Line[]) { await this.s.talk(lines); }

  /** Small standing details drawn over the tiles: the chalk list, a lantern on the bell, ribbons. */
  decorate() {
    const T = 32;
    const sc = this.s;
    sc.rows.forEach((row, y) => [...row].forEach((ch, x) => {
      if ((ch === 'L' || ch === 'Q') && sc.textures.exists('glow') && ((x + y) % 3 === 0)) {
        sc.world.add(sc.add.image(x * T + T / 2, y * T + 6, 'glow').setDisplaySize(40, 30).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.35));
      }
    }));
  }

  async arrival(fromDefeat: boolean) {
    const c = this.c;
    if (fromDefeat) await this.talk([{ s: 'Boat keeper', p: 'priest', t: 'Pulled out of the water and breathing. The sanctuary boat holds your fallen until you are ready.' }]);
    if (!this.low && wears(leader(c), 'waders')) Banter.hub(this.s, 'hub.returnWithWaders');
    if (this.low && !c.flags.c2_low_seen) { c.flags.c2_low_seen = true; this.s.saveNow(); }
  }

  /** Stepping onto the rails: the way out. */
  async arrived() {
    const ch = this.s.tileAt(this.s.px, this.s.py);
    if (ch !== '|') return;
    this.s.busy = true; this.s.path = [];
    await this.depart();
    if (this.s.scene.isActive()) { this.s.busy = false; this.s.tryStep('left'); }
  }

  async depart() {
    const c = this.c;
    if (this.low) {
      if (c.step === 'c2_closing') {
        const i = await choose(this.s, ['Board the handcar', 'Not yet'], { t: 'The handcar waits on the old rails, pointed toward the foundry.' });
        if (i === 0) { playScript(this.s, 'c2_handcar'); await new Promise(() => {}); }
        return;
      }
      const i = await choose(this.s, ['Travel to Bellford', 'Stay in Highwater'], { t: 'Chapter 3 • The Imperial Foundry is in development. You can travel freely meanwhile.' });
      if (i === 0) { Session.save({ kind: 'town', map: 'bellford', x: 22, y: 7, dir: 'left' }); go(this.s, 'Town', { map: 'bellford', x: 22, y: 7, dir: 'left' }); await new Promise(() => {}); }
      return;
    }
    const next = nextMandatory(c);
    if (!next) return;
    const opts = [`Next battle: ${NAMES[next]}`, ...openContracts(c).map((m) => `Contract ${m}: ${NAMES[m]}`), 'Not yet'];
    const i = await choose(this.s, opts, { t: 'The old rail platform. The line runs out across the water on its embankment.' });
    if (i === opts.length - 1 || i < 0) return;
    const id = i === 0 ? next : openContracts(c)[i - 1];
    await this.launch(id);
  }

  /** Before 06: list unfinished contracts. Then the camp preview, plan choice and Lucifer's quiet line. */
  async launch(m: string) {
    const c = this.c;
    if (m === '06') {
      const open = openContracts(c);
      if (open.length) {
        const list = open.map((k) => `Contract ${k}: ${NAMES[k]}`).join(', ');
        const i = await choose(this.s, ['Turn back', 'Go anyway'], { t: `Unfinished: ${list}. Entering The Cost of Water closes them for good. Anything you miss turns up later at the salvage stall.` });
        if (i !== 1) return;
      }
    }
    let options: Record<string, unknown> | undefined;
    for (;;) {
      const k = await this.preview(m);
      if (k === 'back') return;
      if (k === 'camp') { await this.s.camp(); this.s.busy = true; continue; }
      break;
    }
    if (m === '05' && won(c, 'A')) {
      const i = await choose(this.s, ['Standard plan: turn one wheel', "Pip's raft: try to save both banks"], { t: `Pip: "My raft can brace the first wheel. Turn both by the end of round 6 and nobody loses a roof. If only one turns in time, that one's saved. If neither, it's back to one wheel."` });
      if (i === 1) options = { raft: true };
    }
    if (c.flags.c2_luc_bread === 'pending') {
      c.flags.c2_luc_bread = 'done';
      await runNodes(this.s, SCRIPTS.c2_luc_bread);
    }
    this.s.saveNow();
    playBattleIntro(this.s, c2id(m), options);
    await new Promise(() => {}); // the scene is leaving
  }

  /** Camp preview of the next terrain before deployment. */
  preview(m: string): Promise<'go' | 'camp' | 'back'> {
    const sc = this.s;
    const def = BATTLES[c2id(m)];
    const W = sc.scale.width, H = sc.scale.height;
    const layer = sc.add.container(0, 0).setDepth(1200).setScrollFactor(0);
    layer.add(sc.add.rectangle(W / 2, H / 2, W, H, 0x000000, 0.6).setInteractive());
    const pw = Math.min(1180, W - 40), ph = H - 60, px = (W - pw) / 2, py = 30;
    layer.add(panel(sc, px, py, pw, ph));
    layer.add(txt(sc, px + 24, py + 16, `${def.title} • ${def.subtitle}`, { size: 28, color: COL.gold }));
    const map = parseMap(def.rows);
    const ts = Math.min(26, Math.floor((ph - 210) / map.h), Math.floor((pw * 0.58) / map.w));
    const mx = px + 24, my = py + 66;
    for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) {
      layer.add(sc.add.image(mx + x * ts, my + y * ts, 'tiles', tileFrame(sc, map.tiles[y * map.w + x])).setOrigin(0).setDisplaySize(ts, ts));
    }
    const dot = (x: number, y: number, col: number, r = 0.32) => layer.add(sc.add.circle(mx + x * ts + ts / 2, my + y * ts + ts / 2, ts * r, col).setStrokeStyle(2, 0x000000));
    def.allySlots.slice(0, 1 + this.c.deploy.length).forEach(([x, y]) => dot(x, y, 0x3c7cff));
    def.enemies.forEach((e) => dot(e.x, e.y, 0xd03c3c));
    for (const k of def.sites || []) layer.add(sc.add.rectangle(mx + k.x * ts + ts / 2, my + k.y * ts + ts / 2, ts - 4, ts - 4).setStrokeStyle(3, 0xf2c84b));
    for (const ch of def.chests || []) if (!this.c.flags[ch.flag]) layer.add(sc.add.image(mx + ch.x * ts, my + ch.y * ts, 'tiles', tileFrame(sc, 'chest')).setOrigin(0).setDisplaySize(ts, ts));
    const ix = mx + map.w * ts + 24, iw = px + pw - ix - 20;
    layer.add(txt(sc, ix, my, `Objective: ${def.objectiveText}`, { size: 22, wrap: iw }));
    layer.add(txt(sc, ix, my + 190, `Enemies: ${def.enemies.length}. Blue: your deployment (${1 + this.c.deploy.length}). Gold squares: places to Stay. Chests: unclaimed finds.`, { size: 20, wrap: iw, color: COL.dim }));
    return new Promise((res) => {
      const done = (v: 'go' | 'camp' | 'back') => { layer.destroy(); res(v); };
      const by = py + ph - 100;
      layer.add(button(sc, px + 24, by, 260, 84, 'Deploy', () => done('go')));
      layer.add(button(sc, px + 300, by, 300, 84, 'Choose who deploys', () => done('camp')));
      layer.add(button(sc, px + pw - 244, by, 220, 84, 'Not yet', () => done('back'), { sfx: 'back' }));
      (window as unknown as { __preview?: string }).__preview = def.id;
    });
  }

  async interactTile(ch: string, x: number, y: number) {
    const c = this.c;
    void x; void y;
    switch (ch) {
      case 'O': return this.sanctuary();
      case 'K': return this.talk([{ t: 'The chapel steeple. The rest of the chapel is somewhere under your feet.' }]);
      case 'L': case 'N': return this.board();
      case 'C': return this.chalkboard();
      case 'X': return this.s.camp();
      case 'F':
        await this.talk([{ t: 'A sign nailed to the ferry: CROSSING 2 GOLD A HEAD. ESCAPE 5. BY ORDER OF THE WARDEN.' }]);
        Banter.hub(this.s, 'hub.firstTollSign');
        return;
      case 'M': return this.smith();
      case 'S': return this.salvage();
      case 'G': return this.ledger();
      case 'd': return this.talk([{ t: this.low ? 'A front door, swollen with water. Someone has already chalked a family name on it: HOME.' : 'Shut.' }]);
      case 'x': return this.talk([{ t: 'The flood took this building. Its people were evacuated in time; the walls were not.' }]);
      case 'r': return this.talk([{ t: 'A roof, with a chimney, with a bird on it. The house is underneath.' }]);
      default: void c;
    }
  }

  async npc(a: string) {
    const c = this.c;
    switch (a) {
      case 'hw_ferryman':
        return this.talk([{ s: 'Ferryman', p: 'ferryman', t: won(c, '06') ? 'The water is going down. I will be out of work. Good.' : 'Mind the planks. Under them is a town that still thinks it has a high street.' }]);
      case 'hw_smith': return this.smith();
      case 'hw_salvage': return this.salvage();
      case 'hw_bellkeeper':
        return this.talk(won(c, '03')
          ? [{ s: 'Bellkeeper', p: 'bellkeeper', t: '(She taps the board: ① LOW, ② HIGH, ③ HOME now means "pumps reversing". The old all-clear means "evacuate". She underlines it twice.)' }]
          : [{ s: 'Bellkeeper', p: 'bellkeeper', t: '(She shows you her slate: three symbols. ① LOW, ② HIGH, ③ HOME. She points west, toward the pump towers, and frowns.)' }]);
      case 'hw_bakery':
        this.s.busy = true;
        await showLines(this.s, [{ s: 'Baker', p: 'hwbaker', t: 'Bread again! Parcels for the road, six gold. My husband would have charged seven, the old miser.' }]);
        await this.s.buyFlow(['hot_parcel']);
        this.s.busy = false;
        return;
      case 'hw_marta': {
        this.s.busy = true;
        await runNodes(this.s, SCRIPTS.c2_marta_visit);
        const lead = leader(c);
        if (lead.items.length < MAX_ITEMS) lead.items.push('hot_parcel'); else c.storage.push('hot_parcel');
        c.flags.c2_marta_done = true;
        const i = await choose(this.s, ['Put the change away', 'Look at the change first']);
        if (i === 1) { await showLines(this.s, [{ t: 'One copper. Warm from the oven. You put it carefully in a pocket.' }]); Banter.hub(this.s, 'hub.inspectBreadChange'); }
        this.s.npcs.find((e) => e.n.id === 'marta')?.spr.destroy();
        this.s.npcs = this.s.npcs.filter((e) => e.n.id !== 'marta');
        this.s.busy = false;
        this.s.saveNow();
        return;
      }
      case 'hw_pip':
        await this.talk([{ s: 'Pip', p: 'pip', t: hasRecruit(c, 'mara') ? "Camp boatwright, at your service. Mara keeps telling me the basin leaks. It doesn't. It ventilates." : 'Camp boatwright, at your service.' }]);
        if (hasRecruit(c, 'mara')) Banter.hub(this.s, 'A.pipAndMaraAtCamp');
        return;
      case 'hw_girl': return this.talk([{ s: 'Girl', p: 'child', t: "That's my house. The blue door. You can walk there now!" }]);
    }
  }

  async sanctuary() {
    const sc = this.s;
    sc.busy = true;
    const c = this.c;
    Banter.hub(sc, 'hub.firstBoatSanctuary');
    for (;;) {
      const fallen = c.roster.filter((u) => u.fallen);
      const promo = c.roster.filter((u) => canPromote(u));
      const i = await menu(sc, 'Sanctuary boat (moored to the steeple)', [
        { label: 'Rest: restore everyone\'s HP and MP (free)' },
        { label: `Revive the fallen (${fallen.length})`, enabled: fallen.length > 0, reason: 'Nobody needs reviving.' },
        { label: `Promote (${promo.length} ready)`, enabled: promo.length > 0, reason: 'Promotion opens at level 10.' },
        { label: 'Pray (save)' },
      ], { info: 'Healing here is free. Revival costs 10 gold per level, or nothing if you cannot pay.' });
      if (i < 0) break;
      if (i === 0) { for (const u of c.roster) if (!u.fallen) { u.hp = u.maxHp; u.mp = u.maxMp; } Audio.play('mend'); toast(sc, 'Everyone is rested.', COL.green); }
      else if (i === 1) {
        const k = await menu(sc, 'Revive whom?', fallen.map((u) => ({ label: `${u.name} Lv${u.level}  ${c.gold >= reviveCost(u) ? reviveCost(u) + 'g' : 'free (you are broke)'}` })));
        if (k >= 0) { const r = revive(c, fallen[k].id); Audio.play('mend'); toast(sc, `${fallen[k].name} is back on their feet${r.free ? ' (free)' : ` (-${r.paid}g)`}.`, COL.green); }
      } else if (i === 2) {
        const k = await menu(sc, 'Promote whom?', promo.map((u) => ({ label: `${u.name} Lv${u.level} → ${CLASSES[u.cls].promotedName}` })));
        if (k >= 0 && (await choose(sc, ['Promote now', 'Wait'], { t: `Promote ${promo[k].name} at level ${promo[k].level}?` })) === 0) {
          const b = promoteAtSanctuary(c, promo[k].id); Audio.play('levelup'); toast(sc, `${promo[k].name}: HP+${b.hp} ATK+${b.atk} DEF+${b.def}`, COL.green, 2600);
        }
      } else { sc.saveNow(); await Session.store.flush(); toast(sc, 'Saved.', COL.green); }
      sc.refreshHud(); sc.saveNow();
    }
    sc.busy = false;
  }

  async board() {
    const sc = this.s;
    const c = this.c;
    sc.busy = true;
    const rows: { label: string; enabled?: boolean; reason?: string }[] = [];
    const ids: string[] = [];
    for (const m of ['A', 'B'] as const) {
      const posted = m === 'A' ? won(c, '02') : won(c, '04');
      if (!posted) continue;
      const done = won(c, m);
      rows.push({ label: `Contract ${m}: ${NAMES[m]}${done ? '  (done)' : !contractOpen(c, m) ? '  (closed)' : ''}`, enabled: contractOpen(c, m), reason: done ? 'Already done.' : 'The contract closed when you entered The Cost of Water.' });
      ids.push(m);
    }
    if (won(c, '03')) { rows.push({ label: 'Signal translations' }); ids.push('signal'); }
    if (!rows.length) { sc.busy = false; return this.talk([{ t: 'The board at the bell is empty. Contracts will be posted here.' }]); }
    const i = await menu(sc, 'Board at the bell', rows, { info: 'Optional contracts stay open until you enter The Cost of Water.' });
    if (i >= 0) {
      const k = ids[i];
      if (k === 'signal') await showLines(sc, [{ t: 'SIGNALS, as the Order rang them:  ① LOW → ② HIGH → ③ HOME = "pumps reversing". The old all-clear = "evacuate now". Ask the bellkeeper if unsure.' }]);
      else { await this.launch(k); return; }
    }
    sc.busy = false;
  }

  async chalkboard() {
    const lines = MISSING.map((m) => (m.done(this.s) ? `— ${m.name} — (wiped away)` : m.name));
    await this.talk([{ t: `MISSING, chalked on the jetty board:\n${lines.join('\n')}` }]);
  }

  async smith() {
    const sc = this.s;
    const c = this.c;
    sc.busy = true;
    for (;;) {
      const temper = c.flags.c2_temper === 'ready';
      const i = await menu(sc, `Roof smith • ${c.gold} gold`, [
        { label: 'Buy' },
        { label: temper ? 'Forge temper: +1 ATK on one weapon (free)' : 'Forge temper', enabled: temper, reason: c.flags.c2_temper ? `Already used on ${ITEMS[String(c.flags.c2_temper)]?.name || 'a weapon'}.` : 'The forge needs the south machine shop saved.' },
      ], { info: 'The smith works on a dry roof, three feet above the high street.' });
      if (i < 0) break;
      if (i === 0) await sc.buyFlow(SMITH_STOCK);
      else {
        const cands: { label: string; where: { unitId: string; slot: number } | { storage: number } }[] = [];
        for (const u of c.roster) u.items.forEach((id, k) => { const it = ITEMS[id]; if (it.kind === 'weapon' && !it.temperOf) cands.push({ label: `${u.name}: ${it.name} (ATK +${it.atk} → +${(it.atk || 0) + 1})`, where: { unitId: u.id, slot: k } }); });
        c.storage.forEach((id, k) => { const it = ITEMS[id]; if (it.kind === 'weapon' && !it.temperOf) cands.push({ label: `Camp chest: ${it.name} (ATK +${it.atk} → +${(it.atk || 0) + 1})`, where: { storage: k } }); });
        const k = await menu(sc, 'Temper which weapon? (once)', cands.map((x) => ({ label: x.label })));
        if (k >= 0 && (await choose(sc, ['Temper it', 'Not this one'], { t: 'The temper is permanent and there is only one.' })) === 0) {
          const err = temperWeapon(c, cands[k].where);
          if (err) toast(sc, err, COL.red); else { Audio.play('levelup'); toast(sc, 'Tempered: +1 ATK.', COL.green); }
          sc.saveNow();
        }
      }
    }
    sc.busy = false;
  }

  async salvage() {
    const sc = this.s;
    const c = this.c;
    sc.busy = true;
    for (;;) {
      const list = salvageList(c);
      if (!list.length) { await showLines(sc, [{ s: 'Salvager', p: 'merchant', t: 'Nothing you missed, nothing to sell you. Come back after you have walked past something.' }]); break; }
      const i = await menu(sc, `Salvage stall • ${c.gold} gold`, list.map((x) => {
        const p = salvagePrice(c, x);
        return { label: `${ITEMS[x.item].name} (${NAMES[x.map]})  ${p === 0 ? 'FREE voucher' : p + 'g'}`, enabled: c.gold >= p, reason: 'Not enough gold.' };
      }), { info: 'Things you walked past, fished out of the water. The first missed weapon is free, once.' });
      if (i < 0) break;
      const x = list[i];
      const it = ITEMS[x.item];
      const k = await menu(sc, `${it.name}: who takes it?`, [...c.roster.map((u) => ({ label: `${u.name} (${u.items.length}/${MAX_ITEMS})${it.kind === 'weapon' ? (canEquip(u, it.id) ? '' : '  cannot equip') : ''}`, enabled: u.items.length < MAX_ITEMS, reason: 'Hands full.' })), { label: 'Send it to the camp chest' }], { info: it.kind === 'weapon' ? compareText(leader(c), it.id) : it.desc });
      if (k < 0) continue;
      const free = salvagePrice(c, x) === 0;
      const err = buySalvage(c, x.flag, k < c.roster.length ? c.roster[k].id : undefined);
      if (err) toast(sc, err, COL.red);
      else { Audio.play('buy'); toast(sc, `${it.name} recovered.`, COL.green); Banter.hub(sc, free ? 'camp.firstFreeVoucher' : 'camp.recoverMissedChest'); }
      sc.refreshHud(); sc.saveNow();
    }
    sc.busy = false;
  }

  async ledger() {
    const sc = this.s;
    const c = this.c;
    if (!c.flags.c2_ledger) return this.talk([{ t: 'The public ledger of Highwater. Fares, debts and kindnesses, in very small writing.' }]);
    const lines: string[] = [];
    lines.push(c.flags.purseKept ? `The confiscated purse: kept to fund the expedition (${PURSE} gold).${c.flags.purseRepaid ? ' Repaid in full.' : ''}` : 'The confiscated purse: returned to the families.');
    if (c.flags.c2_hearing) lines.push(c.flags.c2_vouched ? 'Public hearing of Warden Olt: the refugees vouched for the party.' : 'Public hearing of Warden Olt: the refugees asked for their 90 gold back.');
    if (c.flags.c2_trade) lines.push('Warden Olt: exchanged for the tunnel route. The evidence is held by Sela.');
    sc.busy = true;
    await showLines(sc, [{ t: `THE HIGHWATER LEDGER\n${lines.join('\n')}` }]);
    if (c.flags.purseKept) Banter.hub(sc, 'hub.inspectLedgerAfterKeepingPurse');
    if (owesPurse(c)) {
      const i = await choose(sc, [`Repay ${PURSE} gold now`, 'Not now'], { t: 'The families would like their fares back.' });
      if (i === 0) {
        const err = repayPurse(c);
        if (err) toast(sc, err, COL.red); else { Audio.play('coin'); toast(sc, 'Repaid. The ledger says so.', COL.green); Banter.hub(sc, 'hub.repayPurse'); }
        sc.refreshHud(); sc.saveNow();
      }
    }
    sc.busy = false;
  }
}

export { heroPortrait, C2_BATTLES };
