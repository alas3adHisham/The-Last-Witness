// Lucifer's state. Only Control is ever shown to the player. Seal integrity, interest and
// willingness are tracked separately and stay hidden. He always owns the power: every borrowed
// skill is a request he can refuse, even at 100. No truth verdicts, no morality score.
import { type RngState, next } from './rng';

export interface LuciferState {
  control: number;      // 0..100, visible
  seal: number;         // 0..100, hidden: integrity of the swallowed safeguard's hold
  interest: number;     // 0..100, hidden: how much the mortal currently entertains him
  willingness: number;  // 0..100, hidden: how inclined he is to lend power right now
  contacted: boolean;   // first-contact exchange has played (it plays exactly once)
  vetoRevealed: boolean; // the secret scene has happened; refusals no longer pose as sync failures
  boasted: boolean;     // the "I don't need your permission anymore" scene has played
  reconciled: boolean;
  involuntaryUsed: boolean; // a broken seal may force one scripted involuntary activation, once
  activations: number;
}

export const newLucifer = (): LuciferState => ({
  control: 0, seal: 100, interest: 20, willingness: 35, contacted: false, vetoRevealed: false,
  boasted: false, reconciled: false, involuntaryUsed: false, activations: 0,
});

export interface Power { at: number; id: string; name: string; desc: string; chapter: number }
export const POWERS: Power[] = [
  { at: 10, id: 'cinder_edge', name: 'Cinder Edge', desc: 'Borrowed. One strike at +5 ATK that ignores cover.', chapter: 1 },
  { at: 25, id: 'ashen_ward', name: 'Ashen Ward', desc: 'Borrowed. Heal 12 HP and steady your nerves.', chapter: 1 },
  { at: 50, id: 'black_flame', name: 'Black Flame', desc: 'Borrowed. 12 damage in a cross. (Chapter 3+)', chapter: 3 },
  { at: 75, id: 'fallen_step', name: 'Fallen Step', desc: 'Borrowed. Step through shadow to any empty tile. (Chapter 5+)', chapter: 5 },
  { at: 90, id: 'dread', name: 'Dread', desc: 'Borrowed. Nearby foes lose their next turn. (Chapter 7+)', chapter: 7 },
  { at: 100, id: 'morningstar', name: 'Morningstar', desc: 'Borrowed. You know what this is. (Chapter 8)', chapter: 8 },
];
export const THRESHOLDS = POWERS.map((p) => p.at);

/** Borrowed skills are disabled entirely while the gauge stays at 100 after the boast. */
export function powersDisabled(l: LuciferState): boolean { return l.boasted && !l.reconciled && l.control >= 100; }

export function unlockedPowers(l: LuciferState, chapter = 1): Power[] {
  if (powersDisabled(l)) return [];
  return POWERS.filter((p) => p.at <= l.control && p.chapter <= chapter);
}

/** Raise/lower Control; returns powers newly unlocked by this change. */
export function addControl(l: LuciferState, n: number): Power[] {
  const before = l.control;
  l.control = Math.max(0, Math.min(100, l.control + n));
  return POWERS.filter((p) => p.at > before && p.at <= l.control);
}

export const clampHidden = (l: LuciferState) => {
  for (const k of ['seal', 'interest', 'willingness'] as const) l[k] = Math.max(0, Math.min(100, l[k]));
};

export interface PowerAnswer { granted: boolean; speaker: string; line: string }

const SYNC_FAIL = [
  'The warmth in your chest flickers and goes out. Synchronization failed.',
  'Something answers, then thinks better of it. Synchronization failed.',
  'You reach for the power and find the door politely closed. Synchronization failed.',
];
const OPEN_REFUSALS = ['No.', 'Not for this.', 'Ask me again when it matters.'];
const GRANTS = ['Fine. Try not to waste it.', 'One drop. Mind the floor.', 'If you insist on surviving.'];

/**
 * Ask Lucifer to lend a power. He decides; he can refuse at any Control, including 100.
 * Before the secret scene a refusal looks like a failed synchronization. A refusal never costs the action.
 */
export function requestPower(l: LuciferState, powerId: string, rng: RngState, chapter = 1): PowerAnswer {
  const p = unlockedPowers(l, chapter).find((x) => x.id === powerId);
  if (!p) return { granted: false, speaker: '', line: 'That power is not yours to ask for.' };
  // Interest and willingness both feed the decision; Control only measures how much he has let you touch.
  const odds = Math.min(0.95, 0.25 + l.willingness / 160 + l.interest / 400);
  const roll = next(rng);
  const pick = (a: string[]) => a[Math.floor(next(rng) * a.length)];
  if (roll < odds) {
    l.activations++;
    l.willingness -= 6; // he tires of being asked
    l.interest += 2;
    clampHidden(l);
    return { granted: true, speaker: 'Lucifer', line: pick(GRANTS) };
  }
  l.willingness += 4; // he is not unreasonable, merely in charge
  clampHidden(l);
  return l.vetoRevealed
    ? { granted: false, speaker: 'Lucifer', line: pick(OPEN_REFUSALS) }
    : { granted: false, speaker: '', line: pick(SYNC_FAIL) };
}

/** The boast is only possible at exactly 100, once, and only if the player chooses to say it. */
export function canBoast(l: LuciferState): boolean { return l.control >= 100 && !l.boasted; }

export const BOAST_LINE = "I don't need your permission anymore.";
export const AFTER_WINGS_LINE = 'You mastered every drop I let you touch. When did you decide it belonged to you?';

export interface Line { s: string; t: string }

/**
 * Branch A (boast): he asks for wings, gives control back, every borrowed skill goes dark while the
 * gauge stays at 100. Swordsmanship and items keep working. Branch B (humble): nothing happens; the
 * scene simply never exists for this player.
 */
export function boastScene(l: LuciferState, hero: string): Line[] {
  if (!canBoast(l)) throw new Error('boast not available');
  l.boasted = true;
  l.vetoRevealed = true;
  l.interest += 10;
  l.willingness = 0;
  clampHidden(l);
  return [
    { s: hero, t: BOAST_LINE },
    { s: 'Lucifer', t: 'Then summon your wings.' },
    { s: '', t: 'You reach for the place where the power always waited. There is nothing there. There never was.' },
    { s: 'Lucifer', t: 'Control returned. Every drop of it. Go on, it is all yours.' },
    { s: '', t: 'The gauge reads 100. Not one borrowed skill answers.' },
    { s: 'Lucifer', t: AFTER_WINGS_LINE },
  ];
}

export function humbleChoice(l: LuciferState, hero: string): Line[] {
  l.interest += 3;
  l.willingness += 5;
  clampHidden(l);
  return [{ s: hero, t: 'Thank you for lending it. All of it.' }, { s: 'Lucifer', t: '...' }];
}

/** Reconciliation (later chapters): borrowed skills return, he lowers the gauge himself. */
export function reconcile(l: LuciferState): void {
  if (!l.boasted) return;
  l.reconciled = true;
  l.control = 90;
  l.willingness = 40;
}
