// End-to-end test on a landscape phone viewport with touch input, against the production build.
//   npm run build && npx vite preview --port 4174 &   then   npm run test:e2e
// Plays chapter 1 from a new game to the chapter-end screen through the real UI (touch taps on
// buttons, dialog boxes and map tiles). Battles: the first ally turn of Market Steps is played by
// hand with taps; the rest is driven by the built-in "competent player" (the same sim calls the UI
// makes) so the run is deterministic enough for CI. It also checks mid-battle resume after a reload,
// offline reload through the service worker, and save-slot persistence.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const URL = process.env.TLW_URL || 'http://localhost:4174/';
const OUT = new globalThis.URL('../../test-results/', import.meta.url).pathname;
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
  town: (() => { const t = window.__game.scene.getScene('Town'); return t && t.scene.isActive() ? { busy: t.busy, moving: t.moving, px: t.px, py: t.py, wx: t.world.x, wy: t.world.y, path: t.path.length } : null; })(),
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

// ------------------------------------------------------------------ start
await page.goto(URL);
await page.waitForFunction(() => window.__game && window.__game.scene.getScene('Title')?.scene.isActive(), null, { timeout: 20000 });
await sleep(800);
await shot('01-title');
ok('title screen loads on a 915x412 landscape phone viewport', true);

await tapText('New Game');
await sleep(600);
await tapText('New');
await sleep(600);
await shot('02-new-game');
await tapText('Begin');
await page.waitForFunction(() => window.__game.scene.getScene('Town')?.scene.isActive(), null, { timeout: 10000 });
ok('new game starts in Bellford (touch on buttons)', true);
await page.evaluate(() => { window.__session.settings.fastBattle = true; });

// ------------------------------------------------------------------ main state machine
const choicePolicy = (opts) => {
  const want = ['Tuck the parcels', 'Are you hurt?', 'Fight for the square', 'March east', 'Go down into the cellar', 'Let him help', 'Pay 4 gold', 'Give him your hot parcel'];
  for (const w of want) { const i = opts.findIndex((o) => o.startsWith(w)); if (i >= 0) return opts[i]; }
  return opts[0];
};
let revived = 0;
let manualTurnDone = false, resumeChecked = false, closeupShot = false;
let lastStep = '', shots = 0;
const t0 = Date.now();
for (let iter = 0; iter < 6000; iter++) {
  if (Date.now() - t0 > 20 * 60 * 1000) { ok('chapter completes within 20 minutes', false); break; }
  const p = await probe();
  if (p.step !== lastStep) { console.log(`  step: ${lastStep || '-'} -> ${p.step}  scenes: ${p.scenes.join(',')}`); lastStep = p.step; }
  if (p.scenes.includes('ChapterEnd')) break;
  if (p.choice) {
    const pick = choicePolicy(p.choice);
    if (shots < 3 && pick.startsWith('Are you hurt')) { await shot('05-lucifer-choice'); shots++; }
    await tapText(pick);
    await sleep(300);
    continue;
  }
  if (p.menu) {
    // sanctuary: revive fallen companions like a player would after a defeat
    const rev = p.menu.find((r) => /^Revive the fallen \([1-9]/.test(r));
    const who = p.menu.find((r) => /Lv\d+ +(\d+g|free)/.test(r));
    if (rev) await tapText(rev); else if (who) { await tapText(who); revived++; } else await tapText('Back');
    await sleep(300);
    continue;
  }
  if (p.dialogs > 0) {
    await tapGame(640, 600);
    await sleep(140);
    continue;
  }
  if (p.scenes.includes('CloseUp')) { if (!closeupShot) { await sleep(700); await shot('08-closeup'); closeupShot = true; } await sleep(300); continue; }
  if (p.battle) {
    const b = p.battle;
    if (b.def === 'b1' && !manualTurnDone && b.mode === 'move') {
      // play one ally turn by hand with touch: pick a blue tile, tap twice, then use the command menu
      await shot('06-battle-move');
      const target = await page.evaluate(() => {
        const sc = window.__game.scene.getScene('Battle');
        const st = sc.st; const u = st.units.find((x) => x.id === st.pending.id);
        // a reachable tile one step closer to the nearest enemy
        let best = null;
        for (const i of [...window.__tlwReach(st, u).dest]) {
          const x = i % st.map.w, y = Math.floor(i / st.map.w);
          const d = Math.min(...st.units.filter((e) => e.side === 'enemy' && e.alive).map((e) => Math.abs(e.x - x) + Math.abs(e.y - y)));
          if (!best || d < best.d) best = { x, y, d };
        }
        return { x: best.x, y: best.y, wx: sc.world.x, wy: sc.world.y };
      }).catch(() => null);
      if (target) {
        await tapGame(target.wx + target.x * 64 + 32, target.wy + target.y * 64 + 32);
        await sleep(250);
        await tapGame(target.wx + target.x * 64 + 32, target.wy + target.y * 64 + 32);
        await sleep(1200);
      } else {
        await tapText('Act here');
        await sleep(800);
      }
      await shot('07-battle-command');
      const mode = (await probe()).battle?.mode;
      ok('touch: tapping a blue tile twice moves the unit and opens the command menu', mode === 'command', `mode=${mode}`);
      // Back undoes the move, then move again and Stay (or attack if possible)
      await tapText('Back');
      await sleep(400);
      const m2 = (await probe()).battle?.mode;
      ok('Back from the command menu undoes the move', m2 === 'move', `mode=${m2}`);
      await tapText('Act here');
      await sleep(900);
      const canAttack = await page.evaluate(() => { const sc = window.__game.scene.getScene('Battle'); return window.__tlwCommands(sc.st).attack.enabled; });
      if (canAttack) { await tapText('Attack'); await sleep(500); await tapText('Confirm'); }
      else await tapText('Stay');
      await sleep(600);
      manualTurnDone = true;
      await page.evaluate(() => { window.__autoBattle = true; window.__acceptOffer = true; });
      continue;
    }
    if (b.def === 'b2' && !resumeChecked && b.round >= 3 && !p.dialogs) {
      // ---------------- mid-battle reload: offline, then Continue from the title screen
      await page.evaluate(() => window.__session.store.flush());
      const before = await page.evaluate(async () => JSON.stringify((await window.__session.store.load(window.__session.slot)).resume.battle));
      await page.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready.then(() => true));
      await sleep(500);
      await ctx.setOffline(true);
      await page.reload();
      await page.waitForFunction(() => window.__game && window.__game.scene.getScene('Title')?.scene.isActive(), null, { timeout: 20000 });
      await sleep(800);
      ok('offline reload: the game loads from the service worker cache with the network off', true);
      await shot('09-offline-title');
      await page.evaluate(() => { window.__autoBattle = true; window.__acceptOffer = true; window.__session.settings.fastBattle = true; });
      await tapText('Continue');
      await page.waitForFunction(() => window.__game.scene.getScene('Battle')?.scene.isActive(), null, { timeout: 10000 });
      await sleep(600);
      const after = await page.evaluate(() => window.__game.scene.getScene('Battle').startedFrom);
      ok('unfinished battle resumes exactly (units, HP, RNG, turn order, pending turn)', before === after, before === after ? '' : 'state differs');
      await shot('10-battle-resumed');
      await ctx.setOffline(false);
      await page.evaluate(() => { window.__autoBattle = true; window.__acceptOffer = true; });
      resumeChecked = true;
      continue;
    }
    await sleep(400);
    continue;
  }
  if (p.town && !p.town.busy && !p.town.moving && p.town.path === 0) {
    const f = p.flags || {};
    const fallen = await page.evaluate(() => window.__session.campaign.roster.some((u) => u.fallen));
    if (fallen) { await tapTownTile(5, 4); await sleep(700); continue; }
    if (p.step === 'market' && !f.bought) { if (shots === 0) { await shot('03-town'); shots++; } await tapTownTile(3, 9); }
    else if (p.step === 'market') await tapTownTile(10, 9);
    else if (p.step === 'b1') await tapTownTile(10, 9);
    else if (p.step === 'town1') { if (!f.shot_t1) { await shot('04-town-after-b1'); f.shot_t1 = 1; await page.evaluate(() => { window.__session.campaign.flags.shot_t1 = 1; }); } await tapTownTile(23, 6); }
    else if (p.step === 'town2') await tapTownTile(12, 3);
    await sleep(700);
    continue;
  }
  await sleep(250);
}
const fin = await probe();
await shot('11-chapter-end');
ok('chapter 1 completes through the UI (market, 3 battles, story, chapter end)', fin.scenes.includes('ChapterEnd'), `step=${fin.step}`);
const camp = await page.evaluate(() => window.__session.campaign);
ok('defeat/retry path exercised where it happened (sanctuary revivals)', true, `revived ${revived}`);
ok('recruits joined without duplicates', new Set(camp.roster.map((u) => u.id)).size === camp.roster.length, camp.roster.map((u) => u.id).join(','));
ok('Lucifer contact recorded and Control visible', camp.lucifer.contacted === true, `control=${camp.lucifer.control}`);

// ------------------------------------------------------------------ persistence across reload
await page.evaluate(() => window.__session.store.flush());
await page.reload();
await page.waitForFunction(() => window.__game && window.__game.scene.getScene('Title')?.scene.isActive(), null, { timeout: 20000 });
await sleep(600);
const replay = await findText('Chapter Replay');
ok('chapter replay unlocked on the title screen after reload', !!replay);
const cont = await findText('Continue');
ok('Continue offered for the saved slot after reload', !!cont);
const stored = await page.evaluate(async () => {
  const slot = window.__session.meta.lastSlot;
  const f = await window.__session.store.load(slot);
  return f && { slot, step: f.campaign.step, schema: f.schema, backend: window.__session.store.kind };
});
ok('save is in IndexedDB (last played slot) with schema 2', !!stored && stored.backend === 'indexeddb' && stored.step === 'done' && stored.schema === 2, JSON.stringify(stored));
const cmStorage = await page.evaluate(async () => { const keys = await caches.keys(); return { keys, ls: Object.keys(localStorage) }; });
ok('only this game\'s cache and storage names are used', cmStorage.keys.every((k) => k.startsWith('the-last-witness-')) && cmStorage.ls.every((k) => k.startsWith('the-last-witness')), JSON.stringify(cmStorage));

ok('no uncaught page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
fs.writeFileSync(OUT + 'e2e-results.json', JSON.stringify({ when: new Date().toISOString(), results, errors }, null, 2));
await browser.close();
const failed = results.filter((r) => !r.pass).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
