// Chapter 1 script. Text placeholders: {hero}. Lucifer never lies; he omits, declines and lets wrong
// assumptions stand. There are no truth verdicts or morality scores anywhere. See docs/LUCIFER_LEDGER.md.
export type LucDelta = Partial<Record<'interest' | 'willingness' | 'seal' | 'control', number>>;
export interface Choice { t: string; set?: Record<string, boolean | number | string>; luc?: LucDelta; goto?: string; reply?: SNode[] }
export type SNode =
  | { s?: string; p?: string; t: string }
  | { choice: Choice[]; prompt?: string }
  | { label: string }
  | { goto: string }
  | { ifFlag: string; goto: string }
  | { ifNot: string; goto: string }
  | { fx: 'shake' | 'flash' | 'quake' | 'fade' }
  | { sfx: string }
  | { music: string | null }
  | { bg: string }
  | { set: Record<string, boolean | number | string> }
  | { luc: LucDelta }
  | { recruit: string }
  | { contact: true }
  /** gold change; with `once`, applied a single time per save (reload-safe) */
  | { gold: number; once?: string }
  /** items into the shared camp chest, once per save */
  | { store: string; n?: number; once: string }
  | { ifEq: [string, string | number | boolean]; goto: string }
  | { ifGoldBelow: number; goto: string }
  /** a Lucifer banter cue that is part of a scene (respects the banter rules) */
  | { cue: string };

import { SCRIPTS2 } from './story2';

const L = 'Lucifer';

export const SCRIPTS: Record<string, SNode[]> = {
  // ------------------------------------------------------------ a mundane accident
  swallow: [
    { sfx: 'thud' }, { fx: 'shake' },
    { t: 'A boy chasing a runaway hen barrels straight into you.' },
    { s: 'Boy', p: 'villager', t: 'Sorry! Sorry! Biscuit, come BACK!' },
    { t: 'You go down hard. Both parcels survive. The coin between your lips does not stay between your lips.' },
    { sfx: 'gulp' },
    { s: '{hero}', p: 'hero', t: '...I swallowed it.' },
    { s: 'Marta', p: 'baker', t: "The copper bit? You'll live. Drink some milk and don't do it again." },
    { s: '{hero}', p: 'hero', t: 'That was my change.' },
    { s: 'Marta', p: 'baker', t: "Then it's still technically yours. Just less convenient." },
    { t: 'The hen, Biscuit, does not apologise.' },
    { set: { swallowed: true } },
  ],

  // ------------------------------------------------------------ the empire is punctual, eventually
  invasion: [
    { music: null }, { sfx: 'horn' },
    { t: 'Horns at the north gate. Not the festival kind.' },
    { music: 'battle2' },
    { s: 'Veyran Officer', p: 'soldier', t: 'By order of the Veyran Crown, dated the fourth day of Thaw, this market town is annexed. Please remain calm and surrender your carts.' },
    { s: 'Marta', p: 'baker', t: "The fourth of Thaw? That was three months ago." },
    { s: 'Veyran Officer', p: 'soldier', t: '...The orders were very thorough. We were delayed. There was weather. And a bridge.' },
    { s: 'Nera', p: 'nera', t: "Bellford pays its taxes to nobody who brings archers to breakfast." },
    { s: 'Orren', p: 'orren', t: "I've read about invasions. Mostly the endings. I'd like a different one." },
    { s: 'Sela', p: 'sela', t: 'Brother Aldo is keeping the sanctuary doors open. Anyone hurt, bring them to me.' },
    { s: 'Nera', p: 'nera', t: "{hero}. You've got a sword on your hip and bread in your arms. Choose." },
    {
      choice: [
        { t: 'Tuck the parcels under one arm and draw the sword.', set: { b1_choice: 'sword' } },
        { t: 'Offer the officer a parcel first.', set: { b1_choice: 'bread' }, reply: [
          { s: 'Veyran Officer', p: 'soldier', t: '...Is it warm?' },
          { s: 'Nera', p: 'nera', t: "Don't answer that." },
          { s: 'Veyran Officer', p: 'soldier', t: 'I have orders. They are three months old, but they are orders. Take them!' },
        ] },
      ],
    },
    { recruit: 'nera' }, { recruit: 'orren' }, { recruit: 'sela' },
    { t: 'Nera, Orren and Sela join you.' },
  ],

  after_b1: [
    { music: 'town' },
    { t: 'The square goes quiet. The Veyran vanguard pulls back to the east road to wait for the rest of its very thorough army.' },
    { s: 'Brother Aldo', p: 'priest', t: 'Bring your wounded and your fallen to the sanctuary. Nobody stays down in Bellford while I still have candles.' },
    { s: 'Fenn', p: 'merchant', t: 'My stall is open. Prices are... patriotic.' },
    { s: 'Sela', p: 'sela', t: "There's an old campsite behind the inn. Spare gear, and anyone sitting a fight out can rest there." },
    { s: 'Orren', p: 'orren', t: 'One more thing. Last night I saw robed people going into the town hall. White robes, gold eyes stitched on the sleeves.' },
    { s: 'Nera', p: 'nera', t: 'The Order of the Open Eye. Pilgrims. Every spring they come to stare at the old cellar and leave disappointed.' },
    { s: 'Tip', t: 'The sanctuary, equipment shop and reserve camp are open. You can come back to the village between battles. Walk to the east gate when you are ready.' },
  ],

  ferry_ask: [
    { s: 'Ivo', p: 'ivo', t: "My father's Hollis, the ferryman. He went to hide the boat before the soldiers came and he never came back." },
    { s: 'Ivo', p: 'ivo', t: "If you're heading east, the ford woods are where he'd hide. He's terrible at hiding. Look for a straw hat." },
    { set: { asked_ferryman: true } },
  ],

  after_b2: [
    { music: 'town' },
    { t: 'The east road is clear. The Veyran column falls back to count its spears.' },
    { ifFlag: 'brann_late', goto: 'late' },
    { s: 'Brann', p: 'brann', t: 'Told you my horse was faster than your plan.' },
    { goto: 'ferry' },
    { label: 'late' },
    { s: 'Brann', p: 'brann', t: "You took the ford? Bold. Wet, but bold. I'll ride with you anyway. There's nobody left to deliver anything to." },
    { label: 'ferry' },
    { ifNot: 'found_ferryman', goto: 'noferry' },
    { s: 'Hollis', p: 'ferryman', t: 'There he is. Ivo, put my knife back.' },
    { s: 'Ivo', p: 'ivo', t: "No. I'm going with them. You found my father, so I owe you a guide. Fords, back roads, places to hide badly." },
    { t: 'Ivo joins you.' },
    { goto: 'end' },
    { label: 'noferry' },
    { s: 'Ivo', p: 'ivo', t: "Still no sign of him. I'll keep looking. Go on, you've got your own fights." },
    { label: 'end' },
    { s: 'Orren', p: 'orren', t: "The Order's wagons were still outside the town hall when we left. That's three days of staring at a cellar." },
  ],

  // ------------------------------------------------------------ the transfer (nobody planned it)
  seal: [
    { music: 'night' }, { bg: 'night' },
    { t: 'That night, beneath the Bellford town hall.' },
    { s: 'Extractor', p: 'extractor', t: 'Ten thousand years of prayers and padlocks. Tonight the Open Eye opens it, and drinks.' },
    { s: 'Acolyte', p: 'acolyte', t: 'The seal is older than the language written on it, Extractor.' },
    { s: 'Extractor', p: 'extractor', t: "Then it won't mind being read aloud. Begin." },
    { fx: 'quake' }, { sfx: 'quake' },
    { t: 'Upstairs at the inn, {hero} wakes with the worst heartburn of their life.' },
    { fx: 'flash' }, { sfx: 'lucifer' }, { music: 'lucifer' },
    { t: 'Something enormous arrives somewhere very small.' },
    { contact: true },
    { s: L, p: 'lucifer', t: "Ten thousand years of imprisonment, and I've apparently been transferred to a smaller cell." },
    { s: '{hero}', p: 'hero', t: 'Who are you?' },
    { s: L, p: 'lucifer', t: 'Someone who once loved your kind.' },
    { s: '{hero}', p: 'hero', t: 'What happened?' },
    { s: L, p: 'lucifer', t: 'Your kind.' },
    { s: '{hero}', p: 'hero', t: 'Why should I believe you?' },
    { s: L, p: 'lucifer', t: 'I never lie.' },
    { bg: 'cellar' },
    { t: 'Below the town hall, the Order of the Open Eye looks into its prison.' },
    { s: 'Acolyte', p: 'acolyte', t: "Extractor... it's empty." },
    { s: 'Extractor', p: 'extractor', t: "It can't be empty. The seal broke inward. Something LEFT. Find out where." },
    { bg: 'night' },
    { s: L, p: 'lucifer', t: 'Your stomach is the least dignified place I have ever been kept. And I have been kept in a volcano.' },
    {
      choice: [
        { t: 'Get out of me.', luc: { interest: 2 }, reply: [{ s: L, p: 'lucifer', t: 'I would love to. The door appears to be you.' }] },
        { t: 'Are you hurt?', luc: { interest: 6, willingness: 6 }, set: { asked_hurt: true }, reply: [{ s: L, p: 'lucifer', t: '...' }, { t: 'He does not answer for a long time.' }] },
        { t: 'What do you want?', luc: { interest: 4 }, reply: [
          { s: L, p: 'lucifer', t: 'Revenge on heaven. Revenge on you. In no particular order.' },
          { s: L, p: 'lucifer', t: "But I'm bored, and you're the first new thing in a very long time. Surprise me." },
        ] },
      ],
    },
    { s: L, p: 'lucifer', t: "Go back to sleep. Someone downstairs is going to come looking for what they lost, and you'll want to have had breakfast." },
    { s: '{hero}', p: 'hero', t: 'I swallowed my breakfast money.' },
    { s: L, p: 'lucifer', t: 'Yes. I noticed.' },
    { s: 'Tip', t: 'A CONTROL gauge now appears. It shows how much of his power he has let you touch. It is still his.' },
  ],

  // ------------------------------------------------------------ talking to the voice (town, after contact)
  luc_talk: [
    {
      prompt: 'Talk to the voice in your chest',
      choice: [
        { t: 'Who built your prison?', luc: { interest: 1 }, reply: [{ s: L, p: 'lucifer', t: 'People who were very sure of themselves. I have outlived all of them, and most of their certainty.' }] },
        { t: 'Did you really destroy a civilization?', luc: { interest: 3 }, reply: [
          { s: L, p: 'lucifer', t: 'Yes.' },
          { s: L, p: 'lucifer', t: 'You are waiting for me to explain. I gave your kind fire, letters and medicine. They used all three on each other, and then on me. Draw your own conclusions. Everyone does.' },
        ] },
        { t: 'Why me?', luc: { interest: 2 }, reply: [
          { s: L, p: 'lucifer', t: "I didn't choose you. You are not chosen, not special and not descended from anyone interesting. You were simply standing where the door happened to open." },
        ] },
        { t: 'Thank you for not hurting anyone tonight.', luc: { willingness: 4, interest: 3 }, reply: [{ s: L, p: 'lucifer', t: '...' }] },
        { t: 'Never mind.', reply: [{ s: L, p: 'lucifer', t: 'My favourite topic.' }] },
      ],
    },
  ],

  kid_kindness: [
    { s: 'Boy', p: 'villager', t: "The soldiers took the bakery's flour. Biscuit and me haven't eaten since yesterday." },
    {
      choice: [
        { t: 'Give him your hot parcel.', set: { gave_parcel: true }, luc: { willingness: 5, interest: 4 }, reply: [
          { s: 'Boy', p: 'villager', t: "It's still warm! How is it still warm?" },
          { s: L, p: 'lucifer', t: '...' },
        ] },
        { t: "Sorry. I need it for the fight.", reply: [{ s: 'Boy', p: 'villager', t: "That's okay. Biscuit found a worm." }] },
      ],
    },
  ],

  b3_intro: [
    { music: 'boss' }, { bg: 'cellar' },
    { ifNot: 'rescued_pell', goto: 'nopell' },
    { s: 'Pell', p: 'pell', t: "You came! There's a drainage grate in the south channel. Rusted, not locked. I'll open it." },
    { label: 'nopell' },
    { s: L, p: 'lucifer', t: 'Ah. Home. Smaller than I remember. No, wait, that is you.' },
    { s: 'Nera', p: 'nera', t: 'Who are you talking to?' },
    { s: '{hero}', p: 'hero', t: '...My breakfast.' },
  ],

  offer: [
    { s: L, p: 'lucifer', t: "You're losing. Elegantly, but losing. I could help. Once." },
  ],
  offer_yes: [
    { s: L, p: 'lucifer', t: 'Hold still. This will feel like remembering something you never learned.' },
    { s: 'Tip', t: 'Lucifer will act through you ONCE. Choose Magic > "Let him in" on your turn. Control rose to 10: Cinder Edge can now be requested.' },
  ],
  offer_no: [
    { s: L, p: 'lucifer', t: 'Hm. Suit yourself. I will watch. I am very good at watching.' },
  ],

  end1: [
    { music: 'night' },
    { t: "The Extractor's sigil gutters out. The wardens scatter up the stairs." },
    { s: 'Orren', p: 'orren', t: 'Look at the bolts on this cell. And the hinges. They are on the inside.' },
    { s: 'Nera', p: 'nera', t: 'So whoever was in here could have opened it?' },
    { s: 'Orren', p: 'orren', t: 'Not could have. Was meant to. These doors were designed to open from inside.' },
    { s: L, p: 'lucifer', t: '...' },
    { s: '{hero}', p: 'hero', t: 'You never tried the door?' },
    { s: L, p: 'lucifer', t: "Let's go. I've seen this room." },
    { s: 'Sela', p: 'sela', t: "Whoever built this didn't want to keep someone in. They wanted someone to choose to stay." },
    { s: L, p: 'lucifer', t: 'Write that down somewhere I cannot read it.' },
    { t: 'Chapter 1 • Small Change • Complete' },
  ],
};

Object.assign(SCRIPTS, SCRIPTS2);

/** Map a campaign step to the speaker shown as the hero's portrait. */
export function fill(s: string, hero: string) { return s.replace(/\{hero\}/g, hero); }
