import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pkg from './package.json';

// Same offline approach as Cursed Maze (a generated service worker with a precache list of every built
// file and a content-hashed cache name), but fully independent of it:
//  * its own cache prefix 'the-last-witness-' and it only ever deletes caches with that prefix,
//  * it reads only from its own cache (never caches.match across the origin),
//  * if another app on the same origin deletes our cache, the page asks the worker to rebuild it.
const CACHE_PREFIX = 'the-last-witness-';

function offlineServiceWorker() {
  let outDir = 'dist';
  return {
    name: 'the-last-witness-sw',
    apply: 'build' as const,
    configResolved(c: { build: { outDir: string } }) { outDir = c.build.outDir; },
    closeBundle() {
      const files: string[] = [];
      const walk = (dir: string) => {
        for (const f of fs.readdirSync(dir)) {
          const p = path.join(dir, f);
          if (fs.statSync(p).isDirectory()) walk(p);
          else if (f !== 'sw.js') files.push(path.relative(outDir, p).split(path.sep).join('/'));
        }
      };
      walk(outDir);
      const hash = crypto.createHash('sha1');
      files.sort().forEach((f) => { hash.update(f); hash.update(fs.readFileSync(path.join(outDir, f))); });
      const version = hash.digest('hex').slice(0, 10);
      const sw = `// Auto-generated offline service worker for The Last Witness. Touches only its own caches.
const PREFIX = '${CACHE_PREFIX}';
const CACHE = PREFIX + '${version}';
const PRECACHE = ${JSON.stringify(['./', ...files.map((f) => './' + f)])};
function fill() { return caches.open(CACHE).then((c) => c.addAll(PRECACHE)); }
function ensure() { return caches.has(CACHE).then((ok) => ok ? caches.open(CACHE).then((c) => c.keys()).then((k) => k.length < PRECACHE.length ? fill() : null) : fill()).catch(() => {}); }
self.addEventListener('install', (e) => { e.waitUntil(fill().then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data && e.data.type === 'ensure-cache') e.waitUntil(ensure()); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(e.request).then((res) => {
    if (res.ok && url.pathname.startsWith(new URL(self.registration.scope).pathname)) c.put(e.request, res.clone());
    return res;
  }).catch(() => e.request.mode === 'navigate' ? c.match('./index.html') : Response.error()))));
});
`;
      fs.writeFileSync(path.join(outDir, 'sw.js'), sw);
      console.log(`[sw] precached ${files.length} files (cache ${CACHE_PREFIX}${version})`);
    },
  };
}

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD__: JSON.stringify(`${pkg.version}+${new Date().toISOString().slice(0, 10)}`),
  },
  build: { target: 'es2020', chunkSizeWarningLimit: 2500, assetsInlineLimit: 0 },
  plugins: [offlineServiceWorker()],
  server: { host: true },
  test: { include: ['tests/unit/**/*.test.ts'] },
} as never);
