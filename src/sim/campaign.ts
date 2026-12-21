// Campaign state: roster, gold, story flags, Lucifer, and what happens between battles.
// Pure and serializable; the save system stores this object as-is.
import { HEROES, ITEMS, MAX_DEPLOY_COMPANIONS, MAX_ITEMS, RECRUITS } from './data';
import { type Unit, unitFromTemplate, unitAtLevel, canPromote, promote, autoEquip, takeItem } from './units';
import { type LuciferState, newLucifer } from './lucifer';
import type { BattleState } from './battle';

export interface Campaign {
  heroName: string;
  look: 'male' | 'female';
  chapter: number;
  /** story progress marker, see content/story.ts */
  step: string;
  gold: number;
  roster: Unit[];
  /** ids chosen for deployment (leader is always deployed) */
  deploy: string[];
  /** reserve camp storage for items nobody can carry */
  storage: string[];
  flags: Record<string, boolean | number | string>;
  lucifer: LuciferState;
  battlesWon: string[];
  /** counts for the results screen */
  stats: { defeats: number; retreats: number; turns: number };
  /** Lucifer's spontaneous lines: used ids (once per save), counters and a readable history */
  banter: BanterState;
}

export interface BanterState {
  used: string[];
  history: { key: string; text: string; at: string }[];
  /** weapon families the leader has committed to (for the starter-sword callback) */
  families: string[];
  /** lines spoken since the last camp visit */
  sinceCamp: number;
  /** counters for the current encounter (saved, so a reload can't replay a line or exceed a limit) */
  enc: { count: number; lastRound: number; suppressThrough: number };
}
export const newBanter = (): BanterState => ({ used: [], history: [], families: [], sinceCamp: 0, enc: { count: 0, lastRound: -1, suppressThrough: -1 } });

export function newCampaign(heroName: string, look: 'male' | 'female'): Campaign {
  const lead = unitFromTemplate(HEROES.lead, 'lead', 'ally', 1, {
    name: heroName, leader: true, sprite: look === 'male' ? 'lead_m' : 'lead_f', portrait: look === 'male' ? 'lead_m' : 'lead_f',
  });
  lead.items.push('retreat_horn');
  return {
    heroName, look, chapter: 1, step: 'market', gold: 12, roster: [lead], deploy: [], storage: [],
    flags: {}, lucifer: newLucifer(), battlesWon: [], stats: { defeats: 0, retreats: 0, turns: 0 }, banter: newBanter(),
  };
}

export function hasRecruit(c: Campaign, key: string) { return c.roster.some((u) => u.key === key); }

/** Recruitment is permanent and can never be duplicated (retries, replays, reloads). */
export function addRecruit(c: Campaign, key: string): Unit | null {
  if (hasRecruit(c, key)) return null;
  const r = RECRUITS[key];
  const u = r ? unitAtLevel(r, key, 'ally', r.level || 1) : unitFromTemplate(HEROES[key], key, 'ally', 1);
  c.roster.push(u);
  if (deployedCompanions(c).length < MAX_DEPLOY_COMPANIONS) c.deploy.push(key);
  return u;
}

export const leader = (c: Campaign) => c.roster.find((u) => u.leader)!;
export const deployedCompanions = (c: Campaign) => c.deploy.map((id) => c.roster.find((u) => u.id === id)!).filter((u) => u && !u.fallen);

/** Leader + up to 11 chosen companions. Fallen allies stay out until revived. */
export function deploymentList(c: Campaign): Unit[] {
  return [leader(c), ...deployedCompanions(c).slice(0, MAX_DEPLOY_COMPANIONS)];
}

export function toggleDeploy(c: Campaign, id: string): string | null {
  const u = c.roster.find((x) => x.id === id);
  if (!u || u.leader) return 'The leader always deploys.';
  if (c.deploy.includes(id)) { c.deploy = c.deploy.filter((x) => x !== id); return null; }
  if (u.fallen) return `${u.name} must be revived at the sanctuary first.`;
  if (deployedCompanions(c).length >= MAX_DEPLOY_COMPANIONS) return 'At most 11 companions can deploy.';
  c.deploy.push(id);
  return null;
}

/** Revival at the sanctuary: 10 gold per level, free if you can't afford it. */
export function reviveCost(u: Unit) { return 10 * (u.level + u.pastLevels); }
export function revive(c: Campaign, id: string): { paid: number; free: boolean } {
  const u = c.roster.find((x) => x.id === id);
  if (!u || !u.fallen) throw new Error('not fallen');
  const cost = reviveCost(u);
  const free = c.gold < cost;
  const paid = free ? 0 : cost;
  c.gold -= paid;
  u.fallen = false; u.alive = true; u.hp = u.maxHp; u.mp = u.maxMp;
  if (!c.deploy.includes(id) && deployedCompanions(c).length < MAX_DEPLOY_COMPANIONS) c.deploy.push(id);
  return { paid, free };
}

export function promoteAtSanctuary(c: Campaign, id: string) {
  const u = c.roster.find((x) => x.id === id)!;
  if (!canPromote(u)) throw new Error('not eligible');
  return promote(u);
}

export function buy(c: Campaign, itemId: string, unitId: string): string | null {
  const it = ITEMS[itemId];
  const u = c.roster.find((x) => x.id === unitId);
  if (!it || !u) return 'Nothing to buy.';
  if (c.gold < it.price) return 'Not enough gold.';
  if (u.items.length >= MAX_ITEMS) return `${u.name} can carry only ${MAX_ITEMS} things.`;
  c.gold -= it.price;
  u.items.push(itemId);
  autoEquip(u);
  return null;
}

export function sell(c: Campaign, unitId: string, slot: number): string | null {
  const u = c.roster.find((x) => x.id === unitId)!;
  const it = ITEMS[u.items[slot]];
  if (!it || it.bound || it.keepsake || it.unique) return 'That cannot be sold. You can leave it in the camp chest instead.';
  c.gold += Math.floor(it.price / 2);
  takeItem(u, slot);
  return null;
}

function copyBack(c: Campaign, b: BattleState) {
  for (const bu of b.units) {
    if (bu.side !== 'ally') continue;
    let r = c.roster.find((u) => u.id === bu.id);
    if (!r) { // recruited during the battle
      r = { ...structuredClone(bu) };
      c.roster.push(r);
      if (deployedCompanions(c).length < MAX_DEPLOY_COMPANIONS) c.deploy.push(r.id);
    }
    const fallen = !bu.alive;
    Object.assign(r, structuredClone(bu), { x: 0, y: 0, side: 'ally', alive: true, fallen: fallen && !bu.leader, joinRound: 0, alert: false, exposed: 0 });
    delete r.lastStand;
    r.hp = r.maxHp; r.mp = r.maxMp; // rest after every battle
  }
}

/** Commit permanent results from a battle (recruits, loot flags) as soon as they happen, so retries never duplicate them. */
export function commitPermanent(c: Campaign, b: BattleState) {
  for (const k of ['recruit_brann', 'found_ferryman', 'rescued_pell']) if (b.flags[k]) c.flags[k] = true;
  for (const f of b.opened) {
    if (c.flags[f]) continue;
    c.flags[f] = true;
    const stored = b.flags['stored:' + f]; // legacy (Chapter 1 builds): chest loot that went to camp
    if (typeof stored === 'string') c.storage.push(stored);
  }
  // finds and displaced gear sent to the shared camp chest; drained so it can never be added twice
  if (b.toStorage?.length) { c.storage.push(...b.toStorage); b.toStorage = []; }
}

export interface BattleResult { goldChange: number; message: string }

/** Bounty tiers by enemy kind: rank and file, specialists, captains, bosses. */
const BOUNTY_BASE: Record<string, number> = {
  soldier: 2, spearman: 2, archer: 2, hunter: 2, c2_pike: 2, c2_hound: 2, c2_archer: 2,
  acolyte: 3, warden: 3, c2_guard: 3, c2_medic: 3, c2_sapper: 3, c2_witch: 3,
  c2_captain: 8, extractor: 12, c2_warden: 12,
};
/** Gold from the foes actually defeated in a won story battle: tier + half the foe's level. */
export function spoils(b: BattleState): number {
  if (b.outcome !== 'victory' || b.defId.startsWith('tr_')) return 0;
  return b.units.filter((u) => u.side === 'enemy' && !u.alive).reduce((n, u) => n + (BOUNTY_BASE[u.key] ?? 2) + Math.floor(u.level / 2), 0);
}

/** End a training match: experience and gear changes are kept, nothing else (no gold, no loot, no Control). */
export function finishTraining(c: Campaign, b: BattleState): BattleResult {
  copyBack(c, b);
  for (const u of b.units) if (u.side === 'ally') { const r = c.roster.find((x) => x.id === u.id); if (r) r.fallen = false; }
  c.stats.turns += b.turnsTaken;
  const msg = b.outcome === 'victory' ? 'Training complete. Everyone rests; the experience stays with them.'
    : 'The sparring ends. No one is hurt for real, and the experience stays with them.';
  return { goldChange: 0, message: msg };
}

/**
 * Apply the end of a battle. Experience is always kept. Leader defeat halves carried gold and
 * returns everyone to the sanctuary; the retreat horn withdraws without losing gold.
 */
export function finishBattle(c: Campaign, b: BattleState, reward: number): BattleResult {
  commitPermanent(c, b);
  copyBack(c, b);
  // chest loot that went into storage because the carrier was full
  c.stats.turns += b.turnsTaken;
  if (b.outcome === 'victory') {
    c.gold += reward;
    // remember how Chapter 1's offer was answered (Chapter 2 opens with a line that depends on it)
    if (b.defId === 'b3' && !c.flags.ch1_offer) {
      if (b.flags.offerAccepted) c.flags.ch1_offer = 'accepted';
      else if (b.flags.offerRefused) c.flags.ch1_offer = 'refused';
    }
    // Brann catches up after Two Roads even if the party took the ford, so both routes stay viable.
    if (b.defId === 'b2' && !hasRecruit(c, 'brann')) { addRecruit(c, 'brann'); c.flags.recruit_brann = true; c.flags.brann_late = true; }
    if (b.defId === 'b2' && c.flags.found_ferryman && !hasRecruit(c, 'ivo')) { addRecruit(c, 'ivo'); c.flags.recruit_ivo = true; }
    if (!c.battlesWon.includes(b.defId)) c.battlesWon.push(b.defId);
    if (b.lucifer) c.lucifer = { ...b.lucifer };
    const bounty = spoils(b);
    c.gold += bounty;
    const total = reward + bounty;
    return { goldChange: total, message: `Victory! +${total} gold${bounty ? ` (${bounty} from the defeated foes)` : ''}.` };
  }
  if (b.outcome === 'defeat') {
    const lost = Math.floor(c.gold / 2);
    c.gold -= lost;
    c.stats.defeats++;
    // the battle resets on retry, and so does anything Lucifer gained in it (no farming Control by losing)
    return { goldChange: -lost, message: `${c.heroName} fell. The group wakes at the sanctuary. Half your gold is gone (${lost}). Experience is kept.` };
  }
  c.stats.retreats++;
  return { goldChange: 0, message: 'You withdrew to the sanctuary. Gold and experience are kept.' };
}

export { canPromote };
