// The running game: which slot is active, the campaign, and autosave. Every scene saves through here.
import { SaveStore, REPLAY_SLOT } from '../save/store';
import type { Resume, SlotId } from '../save/format';
import { type Campaign, newCampaign } from '../sim/campaign';
import { Audio } from '../audio/audio';

export interface Settings { sound: boolean; music: boolean; fastBattle: boolean; skipCloseups: boolean; banter: boolean }
const DEFAULT_SETTINGS: Settings = { sound: true, music: true, fastBattle: false, skipCloseups: false, banter: true };

class SessionImpl {
  store!: SaveStore;
  slot: SlotId | null = null;
  campaign: Campaign | null = null;
  resume: Resume | null = null;
  settings: Settings = { ...DEFAULT_SETTINGS };
  meta: Record<string, unknown> = {};
  lastSaved = 0;

  async init() {
    this.store = await SaveStore.open();
    this.meta = await this.store.getMeta();
    this.settings = { ...DEFAULT_SETTINGS, ...((this.meta.settings as Settings) || {}) };
    this.applySettings();
  }

  applySettings() { Audio.sfxOn = this.settings.sound; Audio.musicOn = this.settings.music; }
  async saveSettings() { this.meta.settings = this.settings; this.applySettings(); await this.store.setMeta(this.meta); }

  get c(): Campaign { if (!this.campaign) throw new Error('no campaign'); return this.campaign; }
  get replayUnlocked() { return !!this.meta.replayUnlocked; }
  /** Chapter Replay for Chapter 2 starts from a sandbox copy of the story as it stood when Chapter 2 began. */
  get ch2Snapshot(): Campaign | null { return (this.meta.ch2Snapshot as Campaign) || null; }
  storeCh2Snapshot() {
    if (!this.campaign) return;
    this.meta.ch2Snapshot = JSON.parse(JSON.stringify(this.campaign));
    this.store.setMeta(this.meta);
  }
  /** Begin Chapter 2 in the replay slot from the sandbox copy (the main saves are never touched). */
  startCh2Replay(slot: SlotId) {
    const snap = this.ch2Snapshot;
    if (!snap) return Promise.resolve(false);
    this.slot = slot;
    this.campaign = JSON.parse(JSON.stringify(snap));
    this.resume = { kind: 'scene', id: 'c2_open', index: 0 };
    return this.save(this.resume).then(() => true);
  }
  async unlockReplay() { this.meta.replayUnlocked = true; await this.store.setMeta(this.meta); }

  start(slot: SlotId, name: string, look: 'male' | 'female') {
    this.slot = slot;
    this.campaign = newCampaign(name, look);
    this.resume = { kind: 'town', map: 'bellford', x: 12, y: 14, dir: 'up' };
    return this.save(this.resume);
  }

  async load(slot: SlotId): Promise<boolean> {
    const f = await this.store.load(slot);
    if (!f) return false;
    this.slot = slot;
    this.campaign = f.campaign;
    this.resume = f.resume;
    this.meta.lastSlot = slot;
    await this.store.setMeta(this.meta);
    return true;
  }

  /** Autosave the current campaign with where to resume. Writes are queued in order. */
  save(resume?: Resume): Promise<void> {
    if (resume) this.resume = resume;
    if (!this.slot || !this.campaign || !this.resume) return Promise.resolve();
    this.lastSaved = Date.now();
    if (this.slot !== REPLAY_SLOT) this.meta.lastSlot = this.slot;
    const p = this.store.write({ slot: this.slot, campaign: this.campaign, resume: this.resume });
    if (this.slot !== REPLAY_SLOT) this.store.setMeta(this.meta);
    (window as unknown as { __lastSave: number }).__lastSave = this.lastSaved;
    return p;
  }
}

export const Session = new SessionImpl();
