// Save file format, versioning and migration. Pure (no browser APIs) so it is unit-testable.
// Same idea as Cursed Maze: every load is merged over fresh defaults, so a save written by an older
// build gains new fields with sensible values instead of breaking. Explicit migrations handle renames.
import type { Campaign } from '../sim/campaign';
import { newCampaign } from '../sim/campaign';
import type { BattleState } from '../sim/battle';
import { newLucifer } from '../sim/lucifer';
import { normalizeBattle } from '../sim/battle';

export const SCHEMA = 2;
export const SLOT_IDS = ['slot1', 'slot2', 'slot3'] as const;
export const REPLAY_SLOT = 'replay';
export type SlotId = (typeof SLOT_IDS)[number] | typeof REPLAY_SLOT;

export type Resume =
  | { kind: 'town'; map: string; x: number; y: number; dir: 'up' | 'down' | 'left' | 'right' }
  | { kind: 'scene'; id: string; index: number }
  | { kind: 'battle'; battle: BattleState };

export interface SaveFile {
  schema: number;
  build: string;
  savedAt: number;
  slot: SlotId;
  campaign: Campaign;
  resume: Resume;
}

export interface SlotSummary { slot: SlotId; heroName: string; chapter: number; where: string; savedAt: number; level: number; gold: number; control: number }

function isObj(v: unknown): v is Record<string, unknown> { return !!v && typeof v === 'object' && !Array.isArray(v); }

/** Deep-merge src over base (base supplies defaults). Arrays and primitives in src win. */
export function mergeDefaults<T>(base: T, src: unknown): T {
  if (!isObj(src) || !isObj(base)) return (src === undefined ? base : (src as T));
  const out: Record<string, unknown> = { ...base };
  for (const k of Object.keys(src)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = isObj(b) && isObj(src[k]) ? mergeDefaults(b, src[k]) : src[k];
  }
  return out as T;
}

/** Ordered migrations: index n upgrades schema n -> n+1. */
const MIGRATIONS: ((raw: Record<string, any>) => void)[] = [
  // 0 -> 1: pre-release builds stored the campaign under `game`
  (raw) => { if (raw.game && !raw.campaign) { raw.campaign = raw.game; delete raw.game; } },
  // 1 -> 2 (Chapter 2): accessories and the universal equipment system. Only absent keys are added;
  // every legacy value (inventory, flags, mid-turn resume) is kept as it was.
  (raw) => {
    const c = raw.campaign;
    if (isObj(c) && Array.isArray(c.roster)) for (const u of c.roster) if (isObj(u) && u.accessory === undefined) u.accessory = -1;
    if (isObj(raw.resume) && raw.resume.kind === 'battle' && isObj(raw.resume.battle)) normalizeBattle(raw.resume.battle as unknown as BattleState);
  },
];

/** Does this raw save need migrating (and so a backup first)? */
export function needsMigration(input: unknown): boolean { return isObj(input) && (typeof input.schema !== 'number' || input.schema < SCHEMA); }

export function migrate(input: unknown): SaveFile {
  if (!isObj(input)) throw new Error('not a save');
  const raw: Record<string, any> = structuredClone(input);
  let v = typeof raw.schema === 'number' ? raw.schema : 0;
  if (v > SCHEMA) throw new Error('This save was made by a newer version of the game.');
  while (v < SCHEMA) { MIGRATIONS[v](raw); v++; }
  raw.schema = SCHEMA;
  if (!isObj(raw.campaign) || typeof raw.campaign.heroName !== 'string') throw new Error('save has no campaign');
  const defaults = newCampaign(raw.campaign.heroName, raw.campaign.look === 'female' ? 'female' : 'male');
  const campaign = mergeDefaults(defaults, raw.campaign);
  campaign.lucifer = mergeDefaults(newLucifer(), raw.campaign.lucifer);
  // the roster always comes from the save (never default units)
  if (Array.isArray(raw.campaign.roster) && raw.campaign.roster.length) campaign.roster = raw.campaign.roster;
  const resume: Resume = isObj(raw.resume) && typeof raw.resume.kind === 'string'
    ? (raw.resume as Resume)
    : { kind: 'town', map: 'bellford', x: 10, y: 8, dir: 'down' };
  if (resume.kind === 'battle') normalizeBattle(resume.battle);
  return { schema: SCHEMA, build: String(raw.build || 'unknown'), savedAt: Number(raw.savedAt) || 0, slot: raw.slot || 'slot1', campaign, resume };
}

export function summarize(f: SaveFile): SlotSummary {
  const lead = f.campaign.roster.find((u) => u.leader);
  const town: Record<string, string> = { bellford: 'Bellford', highwater: 'Highwater', highwater_low: 'Highwater (low water)' };
  const where = f.resume.kind === 'battle' ? `In battle (round ${f.resume.battle.round})` : f.resume.kind === 'scene' ? 'Story scene' : town[f.resume.map] || 'Bellford';
  return { slot: f.slot, heroName: f.campaign.heroName, chapter: f.campaign.chapter, where, savedAt: f.savedAt, level: lead?.level || 1, gold: f.campaign.gold, control: f.campaign.lucifer.control };
}
