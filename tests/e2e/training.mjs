// Training yard browser check (landscape phone viewport, touch), against the production build.
//   npm run build && npx vite preview --port 4174 &   then   npm run test:training
// From a finished Chapter 1 save: open the Bellford camp, buy a Drill Field session for two characters,
// spar (autoplayed after the first touch turn), and check the fee, capped XP, the day limit and that
// nothing else changed.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const URL = process.env.TLW_URL || 'http://localhost:4174/';
const OUT = new globalThis.URL('../../test-results/training/', import.meta.url).pathname;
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
for (let i = 0; i < 30 && !(await findText('Continue: Chapter 2')); i++) await sleep(300);
await tapText('Continue: Chapter 2'); await sleep(800);
let calm = 0;
for (let i = 0; i < 150 && calm < 8; i++) { const p = await probe(); if (p.town && !p.town.busy && p.dialogs === 0 && !p.menu) { calm++; await sleep(150); continue; } calm = 0; if (p.dialogs) await tapGame(640, 600); await sleep(160); }
const before = await page.evaluate(() => { const c = window.__session.campaign; return { gold: c.gold, xp: Object.fromEntries(c.roster.map((u) => [u.id, u.level * 100 + u.xp])) }; });
// walk to the reserve camp keeper and talk
for (let i = 0; i < 12 && !(await probe()).menu; i++) { await tapTownTile(21, 12); await sleep(1500); const p = await probe(); if (p.dialogs) await tapGame(640, 600); }
await shot('01-camp-menu');
ok('the camp offers the training yard in Chapter 2 Bellford', !!(await probe()).menu?.includes('Training yard'));
await tapText('Training yard'); await sleep(500);
await shot('02-courses');
const courses = (await probe()).menu || [];
ok('three courses with Chapter 2 fees 8 / 12 / 20 gold and XP caps 30 / 45 / 60', /8g.*30 XP/.test(courses[0]) && /12g.*45 XP/.test(courses[1]) && /20g.*60 XP/.test(courses[2]), courses.join(' | '));
await tapText('Drill Field'); await sleep(500);
await tapText('Nera'); await sleep(400);
await tapText('Brann'); await sleep(400);
await shot('03-trainees');
const tm = (await probe()).menu || [];
ok('two trainees picked and Start offered (the 2-trainee limit is enforced by the menu)', tm.filter((r) => r.startsWith('✓')).length === 2 && tm.includes('Start: 2 chosen'));
await tapText('Start: 2 chosen'); await sleep(500);
await shot('04-confirm');
await tapText('Pay 12 gold'); await sleep(2000);
for (let i = 0; i < 40; i++) { const p = await probe(); if (p.battle && p.battle.mode === 'move' && !p.dialogs) break; if (p.dialogs) await tapGame(640, 600); await sleep(250); }
await shot('05-training-battle');
const units = await page.evaluate(() => window.__game.scene.getScene('Battle').st.units.map((u) => `${u.side}:${u.name} Lv${u.level}`));
ok('one matched partner per trainee', units.length === 4 && units.filter((u) => u.startsWith('enemy')).length === 2, units.join(', '));
await page.evaluate(() => { window.__autoBattle = true; window.__session.settings.fastBattle = true; });
await tapText('Act here'); await sleep(700); { const st = await findText('Stay'); if (st) await tapGame(st[0], st[1]); } await sleep(800);
let shotEnd = false;
for (let i = 0; i < 600; i++) {
  const p = await probe();
  if (p.town && !p.battle && !p.dialogs && !p.menu) break;
  if (p.battle?.outcome && !shotEnd) { await sleep(1200); await shot('06-result'); shotEnd = true; }
  if (p.dialogs) await tapGame(640, 600);
  if (p.battle && p.battle.mode === 'move' && !p.dialogs) { const a = await findText('Act here'); if (a) { await tapGame(a[0], a[1]); await sleep(500); const st = await findText('Stay'); if (st) await tapGame(st[0], st[1]); } }
  await sleep(200);
}
await sleep(1500);
const after = await page.evaluate(() => { const c = window.__session.campaign; return { gold: c.gold, day: c.flags.trainDay, won: c.battlesWon, xp: Object.fromEntries(c.roster.map((u) => [u.id, u.level * 100 + u.xp])), fallen: c.roster.filter((u) => u.fallen).map((u) => u.id), resume: window.__session.resume?.kind } ; });
ok('the fee is paid once and no gold is won', after.gold === before.gold - 12, `gold ${before.gold} -> ${after.gold}`);
const gains = ['nera', 'brann'].map((k) => after.xp[k] - before.xp[k]);
ok('both trainees gained experience, at most 45 each', gains.every((g) => g > 0 && g <= 45), `nera +${gains[0]} brann +${gains[1]}`);
ok('nobody else changed and no battle was recorded as won', Object.keys(after.xp).every((k) => ['nera', 'brann'].includes(k) || after.xp[k] === before.xp[k]) && after.won.join() === 'b1,b2,b3');
ok('nobody is left fallen and the game is back in town', after.fallen.length === 0 && after.resume === 'town');
for (let i = 0; i < 12 && !(await probe()).menu; i++) { await tapTownTile(21, 12); await sleep(1500); const p = await probe(); if (p.dialogs) await tapGame(640, 600); }
ok('the yard is closed for the rest of the day', !!(await probe()).menu?.includes('Training yard (done today)'));
await shot('07-camp-after');
ok('no uncaught page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const passed = results.filter((r) => r.pass).length;
console.log(`${passed}/${results.length} checks passed`);
process.exit(passed === results.length ? 0 : 1);
