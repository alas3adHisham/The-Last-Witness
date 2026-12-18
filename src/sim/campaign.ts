// Campaign state: roster, gold, story flags, Lucifer, and what happens between battles.
// Pure and serializable; the save system stores this object as-is.
import { HEROES, ITEMS, MAX_DEPLOY_COMPANIONS, MAX_ITEMS } from './data';
import { type Unit, unitFromTemplate, canPromote, promote, autoEquip } from './units';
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
}

export function newCampaign(heroName: string, look: 'male' | 'female'): Campaign {
  const lead = unitFromTemplate(HEROES.lead, 'lead', 'ally', 1, {
    name: heroName, leader: true, sprite: look === 'male' ? 'lead_m' : 'lead_f', portrait: look === 'male' ? 'lead_m' : 'lead_f',
  });
  lead.items.push('retreat_horn');
  return {
    heroName, look, chapter: 1, step: 'market', gold: 12, roster: [lead], deploy: [], storage: [],
    flags: {}, lucifer: newLucifer(), battlesWon: [], stats: { defeats: 0, retreats: 0, turns: 0 },
  };
}

export function hasRecruit(c: Campaign, key: string) { return c.roster.some((u) => u.key === key); }

/** Recruitment is permanent and can never be duplicated (retries, replays, reloads). */
export function addRecruit(c: Campaign, key: string): Unit | null {
  if (hasRecruit(c, key)) return null;
  const u = unitFromTemplate(HEROES[key], key, 'ally', 1);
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
  if (!it || it.bound) return 'That cannot be sold.';
  c.gold += Math.floor(it.price / 2);
  u.items.splice(slot, 1);
  if (u.equipped === slot) u.equipped = -1; else if (u.equipped > slot) u.equipped--;
  autoEquip(u);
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
    Object.assign(r, structuredClone(bu), { x: 0, y: 0, side: 'ally', alive: true, fallen: fallen && !bu.leader, joinRound: 0, alert: false });
    r.hp = r.maxHp; r.mp = r.maxMp; // rest after every battle
  }
}

/** Commit permanent results from a battle (recruits, loot flags) as soon as they happen, so retries never duplicate them. */
export function commitPermanent(c: Campaign, b: BattleState) {
  for (const k of ['recruit_brann', 'found_ferryman', 'rescued_pell']) if (b.flags[k]) c.flags[k] = true;
  for (const f of b.opened) {
    if (c.flags[f]) continue;
    c.flags[f] = true;
    const stored = b.flags['stored:' + f]; // chest loot that went to the reserve camp because hands were full
    if (typeof stored === 'string') c.storage.push(stored);
  }
}

export interface BattleResult { goldChange: number; message: string }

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
    // Brann catches up after Two Roads even if the party took the ford, so both routes stay viable.
    if (b.defId === 'b2' && !hasRecruit(c, 'brann')) { addRecruit(c, 'brann'); c.flags.recruit_brann = true; c.flags.brann_late = true; }
    if (b.defId === 'b2' && c.flags.found_ferryman && !hasRecruit(c, 'ivo')) { addRecruit(c, 'ivo'); c.flags.recruit_ivo = true; }
    if (!c.battlesWon.includes(b.defId)) c.battlesWon.push(b.defId);
    if (b.lucifer) c.lucifer = { ...b.lucifer };
    return { goldChange: reward, message: `Victory! +${reward} gold.` };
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
