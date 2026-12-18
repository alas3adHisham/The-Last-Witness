// HTML overlays for things canvas text can't do well on phones: typing a name, and copying or
// pasting a backup code (a real <textarea> supports the phone's copy/paste menu).
import type Phaser from 'phaser';
import { Session } from '../game/session';
import { encodeSave, decodeSave } from '../save/code';
import { storageIsPersistent } from '../save/store';
import type { SlotId } from '../save/format';

const CSS = `
.tlw-html{position:fixed;inset:0;z-index:50;display:flex;align-items:center;justify-content:center;background:rgba(11,8,22,.82);
  font-family:Atkinson,Arial,sans-serif;-webkit-user-select:text;user-select:text;touch-action:auto;
  padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)}
.tlw-html .box{width:min(92vw,560px);max-height:92vh;overflow:auto;box-sizing:border-box;padding:16px 18px;background:#15112a;
  border:3px solid #e9dcae;box-shadow:0 0 0 3px #5a4c86;color:#f4efe0;border-radius:10px}
.tlw-html h2{margin:0 0 8px;font-size:20px;color:#f2c84b;text-align:center;letter-spacing:1px}
.tlw-html p{margin:6px 0;font-size:14px;line-height:1.4;color:#c8c0e4}
.tlw-html textarea,.tlw-html input{width:100%;box-sizing:border-box;margin:8px 0;padding:10px;background:#0b0816;color:#fff;
  border:2px solid #5a4c86;border-radius:6px;font:16px monospace}
.tlw-html textarea{height:110px;resize:none;word-break:break-all;font-size:12px}
.tlw-html .row{display:flex;gap:10px;margin-top:8px}
.tlw-html button{flex:1;min-height:48px;padding:10px 6px;font:700 16px Atkinson,Arial,sans-serif;color:#fff;background:#221b40;border:2px solid #e9dcae;border-radius:8px}
.tlw-html button:active{background:#4a3c8a}
.tlw-html button.warn{border-color:#ff6a6a}
.tlw-html .msg{min-height:18px;font-size:14px;margin-top:8px;text-align:center}
.tlw-html .ok{color:#7ef09a}.tlw-html .err{color:#ff6a6a}
`;
let styled = false;
function style() { if (styled) return; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); styled = true; }

function lock(scene: Phaser.Scene) {
  const kb = scene.input.keyboard;
  if (kb) { kb.enabled = false; kb.disableGlobalCapture(); }
  scene.input.enabled = false;
  return () => { if (kb) { kb.enabled = true; kb.enableGlobalCapture(); } scene.input.enabled = true; };
}

export function askName(scene: Phaser.Scene, initial: string): Promise<string> {
  style();
  const unlock = lock(scene);
  return new Promise((resolve) => {
    const root = document.createElement('div');
    root.className = 'tlw-html';
    root.innerHTML = `<div class="box" role="dialog" aria-label="Name your hero"><h2>Name your hero</h2>
      <input maxlength="12" autocomplete="off" autocapitalize="words" spellcheck="false" aria-label="Hero name">
      <div class="row"><button class="ok-btn">OK</button></div></div>`;
    document.body.appendChild(root);
    const input = root.querySelector('input')!;
    input.value = initial;
    setTimeout(() => { input.focus(); input.select(); }, 50);
    const done = () => {
      const v = input.value.replace(/[^\p{L}\p{N} '\-]/gu, '').trim().slice(0, 12) || initial;
      root.remove(); unlock(); resolve(v);
    };
    root.querySelector<HTMLButtonElement>('.ok-btn')!.onclick = done;
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') done(); });
  });
}

/** Backup (copy) or restore (paste) one slot. */
export function openCodePanel(scene: Phaser.Scene, slot: SlotId, onRestored: () => void) {
  style();
  const unlock = lock(scene);
  const root = document.createElement('div');
  root.className = 'tlw-html';
  root.innerHTML = `<div class="box" role="dialog" aria-label="Backup and restore"><h2>Save code: slot ${slot.replace('slot', '')}</h2>
    <div class="row"><button data-t="b">Backup</button><button data-t="r">Restore</button></div>
    <div class="pane"></div><div class="msg" aria-live="polite"></div><p class="persist"></p>
    <div class="row"><button class="close">Close</button></div></div>`;
  document.body.appendChild(root);
  const pane = root.querySelector('.pane')!;
  const msg = root.querySelector('.msg')!;
  const say = (t: string, cls = 'ok') => { msg.textContent = t; msg.className = 'msg ' + cls; };
  const close = () => { root.remove(); unlock(); };
  root.querySelector<HTMLButtonElement>('.close')!.onclick = close;
  root.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') close(); });
  storageIsPersistent().then((p) => {
    root.querySelector('.persist')!.textContent = p
      ? 'This device keeps your saves permanently, but clearing site data or uninstalling still erases them. Keep a code.'
      : 'Your saves live only in this browser. Keep a code somewhere safe (notes, an email to yourself).';
  });
  const backup = async () => {
    const f = await Session.store.load(slot);
    if (!f) { pane.innerHTML = '<p>This slot is empty.</p>'; say(''); return; }
    pane.innerHTML = `<p>Copy this code. On another phone open the game, choose this slot's RESTORE and paste it.</p>
      <textarea readonly aria-label="Your save code"></textarea><div class="row"><button class="copy">Copy</button>${'share' in navigator ? '<button class="share">Share</button>' : ''}</div>`;
    const ta = pane.querySelector('textarea')!;
    const code = await encodeSave(f);
    ta.value = code;
    say(`${f.campaign.heroName}, chapter ${f.campaign.chapter}, ${f.campaign.gold} gold`);
    pane.querySelector<HTMLButtonElement>('.copy')!.onclick = async () => {
      try { await navigator.clipboard.writeText(code); say('Copied!'); } catch { ta.focus(); ta.select(); say("Selected. Use your phone's Copy."); }
    };
    const sh = pane.querySelector<HTMLButtonElement>('.share');
    if (sh) sh.onclick = () => navigator.share({ title: 'The Last Witness save code', text: code }).catch(() => {});
  };
  const restore = () => {
    pane.innerHTML = `<p>Paste a save code. This REPLACES slot ${slot.replace('slot', '')}.</p>
      <textarea aria-label="Paste a save code" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="TLW1...."></textarea>
      <div class="row"><button class="warn load">Restore</button></div>`;
    const ta = pane.querySelector('textarea')!;
    const btn = pane.querySelector<HTMLButtonElement>('.load')!;
    let armed: string | null = null;
    btn.onclick = async () => {
      try {
        const f = await decodeSave(ta.value);
        if (armed !== ta.value) { armed = ta.value; btn.textContent = 'Tap again to confirm'; say(`Code OK: ${f.campaign.heroName}, ${f.campaign.gold} gold. The slot will be replaced.`); return; }
        await Session.store.write({ ...f, slot });
        say('Restored!');
        setTimeout(() => { close(); onRestored(); }, 500);
      } catch (e) { armed = null; btn.textContent = 'Restore'; say((e as Error).message, 'err'); }
    };
    ta.addEventListener('input', () => { armed = null; btn.textContent = 'Restore'; });
  };
  root.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) => { b.onclick = () => (b.dataset.t === 'b' ? backup : restore)(); });
  backup();
}
