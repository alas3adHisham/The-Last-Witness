// Chapter 2 end-to-end run on a landscape phone viewport with touch input, against the production build.
//   npm run build && npx vite preview --port 4174 &   then   npm run test:e2e2
// Starts from a real finished Chapter 1 save (schema 1, written by the Chapter 1 build), lets the game
// upgrade it, and plays Chapter 2 through the UI: Bellford gate, the High Road, Highwater hub (rail
// platform, camp preview, both contracts, Pip's raft), all eight battles and the closing scenes. Battles
// are driven by the built-in competent player; one leader turn is played by hand to swap weapons and
// undo. Also checks a mid-raft reload, banter limits in practice and the chapter-clear screen.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const URL = process.env.TLW_URL || 'http://localhost:4174/';
const OUT = new globalThis.URL('../../test-results/ch2/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const ok = (name, pass, detail = '') => { results.push({ name, pass, detail }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

const sleep = (ms) => page.waitForTimeout(ms);
const shot = (n) => page.screenshot({ path: OUT + n + '.png' });

// game-space -> page-space conversion
async function toPage(gx, gy) {
  return page.evaluate(([x, y]) => {
    const g = window.__game; const r = g.canvas.getBoundingClientRect();
    return [r.left + (x * r.width) / g.scale.width, r.top + (y * r.height) / g.scale.height];
  }, [gx, gy]);
}
async function tapGame(gx, gy) { const [x, y] = await toPage(gx, gy); await page.touchscreen.tap(x, y); }
/** Center of the first visible text object whose text contains `s` (searches containers too). */
async function findText(s) {
  return page.evaluate((needle) => {
    const g = window.__game;
    const found = [];
    const walk = (list) => { for (const o of list) { if (o.list) walk(o.list); if (o.type === 'Text' && o.visible && o.text && o.text.includes(needle)) found.push(o); } };
    for (const sc of g.scene.getScenes(true)) walk(sc.children.list);
    if (!found.length) return null;
    const o = found[found.length - 1];
    const b = o.getBounds();
    return [b.centerX, b.centerY];
  }, s);
}
async function tapText(s) { const p = await findText(s); if (!p) throw new Error('text not found: ' + s); await tapGame(p[0], p[1]); return true; }
const probe = () => page.evaluate(() => ({
  dialogs: window.__dialogs, choice: window.__choice, menu: window.__menu,
  scenes: window.__game.scene.getScenes(true).map((s) => s.scene.key),
  step: window.__session?.campaign?.step, flags: window.__session?.campaign?.flags,
  town: (() => { const t = window.__game.scene.getScene('Town'); return t && t.scene.isActive() ? { map: t.mapId, busy: t.busy, moving: t.moving, px: t.px, py: t.py, wx: t.world.x, wy: t.world.y, path: t.path.length } : null; })(),
  battle: (() => { const b = window.__game.scene.getScene('Battle'); return b && b.scene.isActive() ? { mode: b.mode, round: b.st.round, outcome: b.st.outcome, def: b.st.defId } : null; })(),
}));
async function tapTownTile(tx, ty) {
  // like a player: if the target is off screen, walk toward it first (tap the furthest visible walkable tile)
  const p = await probe();
  const vis = (x, y) => { const sx = p.town.wx + x * 64 + 32, sy = p.town.wy + y * 64 + 32; return sx > 20 && sx < 1580 && sy > 110 && sy < 700; };
  let [x, y] = [tx, ty];
  if (!vis(x, y)) {
    const best = await page.evaluate(([tx, ty, wx, wy]) => {
      const t = window.__game.scene.getScene('Town');
      let b = null;
      for (let yy = 0; yy < 16; yy++) for (let xx = 0; xx < 24; xx++) {
        const sx = wx + xx * 64 + 32, sy = wy + yy * 64 + 32;
        if (!(sx > 20 && sx < 1580 && sy > 110 && sy < 700) || !t.walkable(xx, yy) || !t.bfs(xx, yy, false)) continue;
        const d = Math.abs(xx - tx) + Math.abs(yy - ty);
        if (!b || d < b.d) b = { x: xx, y: yy, d };
      }
      return b;
    }, [tx, ty, p.town.wx, p.town.wy]);
    if (best) [x, y] = [best.x, best.y];
  }
  await tapGame(p.town.wx + x * 64 + 32, p.town.wy + y * 64 + 32);
}


const fixture = JSON.parse(fs.readFileSync(new globalThis.URL('../fixtures/ch1_done.json', import.meta.url).pathname, 'utf8'));

// ------------------------------------------------------------------ install the Chapter 1 save
await page.goto(URL);
await page.waitForFunction(() => window.__game && window.__game.scene.getScene('Title')?.scene.isActive() && window.__session?.store, null, { timeout: 20000 });
await page.evaluate(async (f) => {
  const st = window.__session.store;
  await st.backend.put('slot1', f);
  const meta = await st.getMeta();
  await st.setMeta({ ...meta, lastSlot: 'slot1' });
}, fixture);
await page.reload();
await page.waitForFunction(() => window.__game && window.__game.scene.getScene('Title')?.scene.isActive(), null, { timeout: 20000 });
await sleep(800);
await shot('01-title-with-ch1-save');
await tapText('Continue');
await sleep(1200);
const up = await page.evaluate(async () => ({ backup: await window.__session.store.backup('slot1', 1), c: window.__session.campaign }));
ok('a Chapter 1 save (schema 1) loads and is upgraded, keeping a backup copy', !!up.backup && up.backup.schema === 1 && up.c.gold === 122 && up.c.roster.length === 6, `gold=${up.c?.gold} roster=${up.c?.roster?.length}`);
await page.evaluate(() => {
  window.__session.settings.fastBattle = true;
  window.__session.settings.skipCloseups = false;
  window.__acceptOffer = false;
  window.__autoOpts = { extras: ['register', 'valves', 'bothWheels'], loot: true };
});

const choicePolicy = (opts) => {
  const want = ['Continue: Chapter 2', 'Contract A', 'Contract B', 'Next battle', 'Take the border road', 'Travel to Highwater', "Pip's raft", 'Go anyway', 'Hold a public hearing', 'Return the purse', 'Repay now', 'Let him help'];
  for (const w of want) { const i = opts.findIndex((o) => o.startsWith(w)); if (i >= 0) return opts[i]; }
  return opts[0];
};
let bellfordChecked = false;
let manualDone = false, raftChecked = false, hubShot = false, previewShot = false, cuShot = 0;
const seenBattles = new Set();
let lastStep = '';
const t0 = Date.now();
let lastLive = 0;
for (let iter = 0; iter < 9000; iter++) {
  if (process.env.TLW_LIVE && Date.now() - lastLive > 45000) {
    lastLive = Date.now();
    await shot('live');
    fs.writeFileSync(OUT + 'live.json', JSON.stringify(await probe(), null, 1));
  }
  if (Date.now() - t0 > 40 * 60 * 1000) { ok('chapter 2 completes within 40 minutes', false); break; }
  const p = await probe();
  if (p.step !== lastStep) { console.log(`  step: ${lastStep || '-'} -> ${p.step}  scenes: ${p.scenes.join(',')}`); lastStep = p.step; }
  if (p.scenes.includes('ChapterEnd')) {
    if (await findText('Continue: Chapter 2')) { await tapText('Continue: Chapter 2'); await sleep(800); continue; }
    if (await findText('in development')) break;
  }
  if (p.choice) { await tapText(choicePolicy(p.choice)); await sleep(300); continue; }
  if (p.menu) {
    const rev = p.menu.find((r) => /^Revive the fallen \([1-9]/.test(r));
    const who = p.menu.find((r) => /Lv\d+ +(\d+g|free)/.test(r));
    if (rev) await tapText(rev); else if (who) await tapText(who); else await tapText('Back');
    await sleep(300);
    continue;
  }
  if (p.dialogs > 0) { await tapGame(640, 600); await sleep(140); continue; }
  if (p.scenes.includes('CloseUp')) { if (cuShot < 2) { await sleep(700); await shot('closeup-' + cuShot); cuShot++; } await sleep(300); continue; }
  const deploy = await findText('Deploy');
  if (deploy && p.town) { if (!previewShot) { await shot('03-camp-preview'); previewShot = true; } await tapGame(deploy[0], deploy[1]); await sleep(500); continue; }
  if (p.battle) {
    const b = p.battle;
    if (!seenBattles.has(b.def)) { seenBattles.add(b.def); await sleep(300); await shot('battle-' + b.def); }
    if (b.def === 'c2_01' && !manualDone && b.mode === 'move') {
      const isLead = await page.evaluate(() => { const sc = window.__game.scene.getScene('Battle'); return sc.st.units.find((u) => u.id === sc.st.pending.id).leader; });
      if (!isLead) { await tapText('Act here'); await sleep(600); await tapText('Stay'); await sleep(800); continue; }
      // a found bow in hand: Item ▸ Reedbow ▸ Equip, check range and pose, then Back undoes the swap
      await page.evaluate(() => { const sc = window.__game.scene.getScene('Battle'); const u = sc.st.units.find((x) => x.leader); u.items.splice(1, 0, 'reedbow'); });
      await tapText('Act here'); await sleep(700);
      await tapText('Item'); await sleep(400);
      await tapText('Reedbow'); await sleep(400);
      await shot('04-equip-compare');
      await tapText('Equip'); await sleep(400);
      const mid = await page.evaluate(() => { const sc = window.__game.scene.getScene('Battle'); const u = sc.st.units.find((x) => x.leader); return { w: u.items[u.equipped], key: sc.sprites.get(u.id).spr.getData('key') }; });
      ok('Item ▸ Equip switches the leader to the bow for free (pose changes to the bow look)', mid.w === 'reedbow' && /_bow$/.test(mid.key), JSON.stringify(mid));
      await tapText('Back'); await sleep(300); // close item list
      await shot('05-bow-equipped');
      await tapText('Back'); await sleep(500); // undo: restores the starting weapon
      const after = await page.evaluate(() => { const sc = window.__game.scene.getScene('Battle'); const u = sc.st.units.find((x) => x.leader); return { w: u.items[u.equipped], mode: sc.mode }; });
      ok('Back (full undo) restores the weapon held when the turn began', after.w === 'bronze_sword', JSON.stringify(after));
      manualDone = true;
      await page.evaluate(() => { window.__autoBattle = true; });
      continue;
    }
    if (!manualDone && b.def !== 'c2_01') manualDone = true;
    if (manualDone) await page.evaluate(() => { window.__autoBattle = true; });
    // a turn that was already waiting for input when the autoplayer took over: finish it by touch
    if (manualDone && b.mode === 'move' && !p.dialogs) { if (await findText('Act here')) { await tapText('Act here'); await sleep(600); } continue; }
    if (manualDone && b.mode === 'command' && !p.dialogs) { const st = await findText('Stay'); if (st) await tapGame(st[0], st[1]); await sleep(700); continue; }
    if (b.def === 'c2_05' && !raftChecked && b.round >= 3 && !p.dialogs) {
      await page.evaluate(() => window.__session.store.flush());
      const before = await page.evaluate(async () => JSON.stringify((await window.__session.store.load(window.__session.slot)).resume.battle));
      const raft = await page.evaluate(() => window.__game.scene.getScene('Battle').st.flags.raft);
      await page.reload();
      await page.waitForFunction(() => window.__game && window.__game.scene.getScene('Title')?.scene.isActive(), null, { timeout: 20000 });
      await sleep(600);
      await page.evaluate(() => { window.__autoBattle = true; window.__autoOpts = { extras: ['register', 'valves', 'bothWheels'], loot: true }; window.__session.settings.fastBattle = true; });
      await tapText('Continue');
      await page.waitForFunction(() => window.__game.scene.getScene('Battle')?.scene.isActive(), null, { timeout: 10000 });
      await sleep(600);
      const resumed = await page.evaluate(() => window.__game.scene.getScene('Battle').startedFrom);
      ok("mid-raft reload resumes Which Bank? exactly (Pip's raft plan kept)", before === resumed && raft === true, `raft=${raft}`);
      raftChecked = true;
      continue;
    }
    await sleep(400);
    continue;
  }
  if (p.town && !p.town.busy && !p.town.moving && p.town.path === 0) {
    if (p.town.map === 'highwater' || p.town.map === 'highwater_low') {
      if (!hubShot) { await sleep(400); await shot('02-highwater-hub'); hubShot = true; }
      const fallen = await page.evaluate(() => window.__session.campaign.roster.some((u) => u.fallen));
      if (fallen) await tapTownTile(9, 3); else await tapTownTile(22, 2);
    } else {
      if (!bellfordChecked && p.step === 'c2') {
        bellfordChecked = true;
        const st = await page.evaluate(() => window.__session.campaign.battlesWon.filter((x) => x.startsWith('c2_')).length);
        await shot('01-bellford-before-ch2');
        ok('Chapter 2 opens in Bellford before the first battle (revive, shop, camp first)', p.town.map === 'bellford' && st === 0, `map=${p.town.map} c2 wins=${st}`);
      }
      await tapTownTile(23, 6);
    }
    await sleep(700);
    continue;
  }
  await sleep(250);
}
const fin = await probe();
await shot('99-chapter2-end');
const c = await page.evaluate(() => window.__session.campaign);
ok('chapter 2 completes through the UI to the chapter-clear screen', fin.scenes.includes('ChapterEnd') && c.step === 'c2_done', `step=${c.step}`);
const won = c.battlesWon.filter((x) => x.startsWith('c2_')).sort();
ok('all eight battles won, including both optional contracts', won.length === 8, won.join(','));
ok('Mara and Edda recruited (contract A, register recovered in B)', c.roster.some((u) => u.id === 'mara') && c.roster.some((u) => u.id === 'edda'), c.roster.map((u) => u.id).join(','));
ok("Which Bank? outcome recorded (at least one bank saved; footbridge exactly when both were)", (c.flags.c2_north || c.flags.c2_south) && !!c.flags.c2_footbridge === !!(c.flags.c2_north && c.flags.c2_south), `north=${c.flags.c2_north} south=${c.flags.c2_south} footbridge=${!!c.flags.c2_footbridge}`);
ok('gold total is plausible after first-win rewards, repay choice and revivals (once-only payment is verified by unit tests)', c.gold >= 122 + 225 - 200, `gold=${c.gold}`);
const lines = await page.evaluate(() => window.__banter || []);
ok("Lucifer's remarks appeared and none repeated", new Set(lines).size === lines.length && c.banter.history.length > 0 && new Set(c.banter.history.map((h) => h.key)).size === c.banter.history.length, `${lines.length} lines this session; history ${c.banter.history.length}`);
ok('Chapter 3 is clearly marked as in development', !!(await findText('in development')));
ok('no uncaught page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
fs.writeFileSync(OUT + 'e2e2-results.json', JSON.stringify({ when: new Date().toISOString(), results, errors, banter: lines }, null, 2));
await browser.close();
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
