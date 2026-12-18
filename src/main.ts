// Entry point: landscape sizing, Phaser config, PWA registration, suspend/resume and gesture hardening.
import Phaser from 'phaser';
import { BootScene, PreloadScene } from './scenes/Boot';
import { TitleScene, SlotsScene, SettingsScene, NewGameScene } from './scenes/Title';
import { StoryScene, ChapterEndScene } from './scenes/Story';
import { TownScene } from './scenes/Town';
import { BattleScene } from './scenes/Battle';
import { CloseUpScene } from './scenes/CloseUp';
import { Audio } from './audio/audio';
import { Session } from './game/session';
import { startBattle, playScript } from './game/flow';

// Landscape-first: height is fixed at 720 game px, width follows the screen's aspect ratio (16:9 .. 20:9).
function gameWidth() {
  const w = window.innerWidth, h = window.innerHeight;
  const aspect = Math.max(w, h) / Math.max(1, Math.min(w, h));
  return Math.round(720 * Math.min(20 / 9, Math.max(16 / 9, aspect)) / 2) * 2;
}

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: gameWidth(),
  height: 720,
  backgroundColor: '#0b0816',
  pixelArt: true,
  roundPixels: true,
  antialias: false,
  input: { activePointers: 3, touch: { capture: true } },
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  disableContextMenu: true,
  scene: [BootScene, PreloadScene, TitleScene, SlotsScene, SettingsScene, NewGameScene, StoryScene, ChapterEndScene, TownScene, BattleScene, CloseUpScene],
});
(window as unknown as { __game: Phaser.Game }).__game = game;
(window as unknown as { __session: typeof Session }).__session = Session;
// hooks used by the automated browser tests
Object.assign(window, { __flow: { startBattle, playScript } });

// Suspend: write the save the moment the app is hidden (home button, app switch, screen off).
function suspend() { Session.save(); Audio.suspend(); }
document.addEventListener('visibilitychange', () => { if (document.hidden) suspend(); else Audio.resume(); });
window.addEventListener('pagehide', suspend);

// Block browser gestures (scroll, pinch, double-tap zoom, selection) except inside HTML panels.
const stop = (e: Event) => { if ((e.target as HTMLElement)?.closest?.('.tlw-html')) return; if (e.cancelable) e.preventDefault(); };
document.addEventListener('touchmove', stop, { passive: false });
document.addEventListener('gesturestart', stop);
document.addEventListener('dblclick', stop);
document.addEventListener('contextmenu', stop);

// First touch: unlock audio; on Android browsers (not the installed PWA) go fullscreen landscape.
document.addEventListener('pointerdown', () => {
  Audio.unlock();
  const standalone = matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
  const el = document.documentElement;
  if (!standalone && !document.fullscreenElement && el.requestFullscreen && /Android/i.test(navigator.userAgent)) {
    el.requestFullscreen({ navigationUI: 'hide' }).then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })?.lock?.('landscape').catch(() => {})).catch(() => {});
  }
}, { passive: true });

// Scoped service worker for offline play (only this game's cache; see vite.config.ts).
if ('serviceWorker' in navigator && import.meta.env.PROD && window.top === window) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' })
      // another app on the same origin may have cleared our cache: ask the worker to rebuild it if so
      .then((reg) => navigator.serviceWorker.ready.then(() => (reg.active || navigator.serviceWorker.controller)?.postMessage({ type: 'ensure-cache' })))
      .catch((e) => console.warn('SW failed', e));
  });
}
