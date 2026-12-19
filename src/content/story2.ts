// Chapter 2 • The Flooded Border. Same rules as Chapter 1: Lucifer never lies, there are no truth verdicts
// and no morality score. He speaks privately; companions never hear him. See docs/LUCIFER_LEDGER.md.
import type { SNode } from './story';

const L = 'Lucifer';
const H = '{hero}';
const hero = (t: string): SNode => ({ s: H, p: 'hero', t });
const luc = (t: string): SNode => ({ s: L, p: 'lucifer', t });

export const SCRIPTS2: Record<string, SNode[]> = {
  // ------------------------------------------------------------ the opened door
  c2_open: [
    { music: 'night' }, { bg: 'cellar' },
    { t: 'Chapter 2 • The Flooded Border' },
    { t: 'The prison door under Bellford stands open. On its inside face, at the height of a hand, someone fixed a brass plate.' },
    { t: 'The middle of it is polished to a mirror by one thumb. Not pressed. Considered, for a very long time.' },
    hero('You could have opened it?'),
    luc('From the inside, yes.'),
    hero('Then why stay?'),
    luc("Have you seen what was waiting outside? I've been here a day and we've already been invaded."),
    { ifEq: ['ch1_offer', 'accepted'], goto: 'accepted' },
    { ifEq: ['ch1_offer', 'refused'], goto: 'refused' },
    { goto: 'road' },
    { label: 'accepted' }, luc('Your left knee clicks. Have that looked at.'), { goto: 'road' },
    { label: 'refused' }, luc('You did admirably. I particularly enjoyed the part where you nearly died.'),
    { label: 'road' },
    luc('Do get your affairs in order first. The flood will wait. Floods are patient like that.'),
  ],

  // Played when the party leaves Bellford by the east gate for the first time.
  c2_road: [
    { music: 'town' }, { bg: 'river' },
    { t: 'Two days west, the lowland road goes into the river and does not come out. A road sign sticks up out of the water. Someone has scratched out the word "High".' },
    { s: 'Nera', p: 'nera', t: "Soldiers on the causeway. They're taking every ferry that floats." },
    hero('How do you suggest we get across?'),
    luc("I had wings. You've made several different arrangements."),
  ],

  c2_after01: [
    { music: 'town' }, { bg: 'river' },
    { s: 'Ferryman', p: 'ferryman', t: "You cleared the causeway? Then you'd better have this. They handed one to everybody they didn't drown." },
    { t: "A toll slip, stamped PAID. The evacuation date on it is tomorrow's." },
    { ifNot: 'recruit_ivo', goto: 'noivo' },
    { s: 'Ivo', p: 'ivo', t: 'I know that hand. Warden Olt. He signs every licence on this river, and he makes you wait while he does it.' },
    { goto: 'slip' },
    { label: 'noivo' },
    { s: 'Ferryman', p: 'ferryman', t: 'Signed by Warden Olt. He opened the sluices, and then he sold us the way out.' },
    { label: 'slip' },
    { t: 'Highwater: a market on stilts and planks, built in a week above roofs that used to be a town.' },
  ],

  c2_arrive: [
    { s: 'Nera', p: 'nera', t: 'How deep is it?' },
    { s: 'Ferryman', p: 'ferryman', t: 'See that weather vane?' },
    { s: 'Nera', p: 'nera', t: 'The one on the little shed?' },
    { s: 'Ferryman', p: 'ferryman', t: 'Cathedral.' },
    { t: '...' },
    { s: 'Tip', t: 'Highwater is your hub. The boat at the chapel steeple heals and revives. The board at the bell posts contracts. The camp chest is by the ferry. The old rail platform leads to the next battle.' },
  ],

  // ------------------------------------------------------------ 02
  c2_pre02: [
    { t: 'The causeway toll booth. An imperial captain is charging a family for the crossing they already paid for this morning.' },
    { s: 'Refugee', p: 'villager', t: 'We paid! He wrote it down himself!' },
  ],
  c2_after02: [
    { t: "In the captain's strongbox: a purse of confiscated fares, and his accounts." },
    { t: 'The accounts list ferries carrying people inland. Not one entry has a return trip.' },
    { s: 'Sela', p: 'sela', t: 'Those families are camped on the market planks with nothing.' },
    { s: 'Nera', p: 'nera', t: 'And we are walking into a war with what we have in our pockets.' },
    {
      choice: [
        { t: 'Return the purse to the families.', set: { purseReturned: true, purseKept: false } },
        { t: 'Fund the expedition.', set: { purseKept: true, purseReturned: false } },
      ],
    },
    { ifFlag: 'purseKept', goto: 'kept' },
    { s: 'Refugee', p: 'villager', t: 'Two healing herbs. It is what we have. Take them.' },
    { store: 'herb', n: 2, once: 'c2_purse_paid' },
    { t: 'Two healing herbs go into the camp chest.' },
    { goto: 'end' },
    { label: 'kept' },
    { gold: 90, once: 'c2_purse_paid' },
    { t: '+90 gold. Nobody stops you. Somebody writes it down.' },
    { label: 'end' },
    { set: { c2_ledger: true } },
    { t: 'The Highwater ledger records the purse. A new contract is posted at the bell: A Very Small Navy.' },
  ],

  // ------------------------------------------------------------ A
  c2_preA: [
    { t: 'A man stands in a washbasin, in the river, with an oar.' },
    { s: 'Pip', p: 'pip', t: 'Pip. Boatwright. The customs men have two floating cages of folk out past the reeds.' },
    { s: 'Pip', p: 'pip', t: 'She seats four.' },
    hero("That's a bathtub."),
    { s: 'Pip', p: 'pip', t: 'Five if nobody brings an opinion.' },
    luc("I like him. We're keeping him."),
  ],
  c2_afterA: [
    { s: 'Pip', p: 'pip', t: "Everybody's aboard and nobody's sunk. I'll moor at your camp. A navy needs a dock." },
    { s: 'Mara', p: 'mara', t: "Mara. I read the fords from here to the sea. You're short a guide; I'm short a reason to stay." },
    { ifNot: 'recruit_ivo', goto: 'end' },
    { s: 'Mara', p: 'mara', t: "Ivo. I'm the woman who taught you to swim." },
    { s: 'Ivo', p: 'ivo', t: 'I never needed lessons.' },
    { s: 'Mara', p: 'mara', t: 'You still owe me for three.' },
    { label: 'end' },
    { s: 'Tip', t: 'Mara: once per turn, the first ford she enters costs no movement.' },
  ],

  // ------------------------------------------------------------ 03
  c2_pre03: [
    { t: 'The Order signals the pumps with three bells. The bellkeeper is deaf; she does not need to hear them to know they are wrong.' },
    { s: 'Bellkeeper', p: 'bellkeeper', t: '(She chalks three symbols on her slate, in order: ① LOW, ② HIGH, ③ HOME.)' },
  ],
  c2_after03: [
    { t: 'The third note rolls out. For one breath the pumps run backwards, the street drains, and steel rails shine under the water.' },
    { s: 'Orren', p: 'orren', t: 'Those tracks go straight back to Bellford.' },
    hero('What did they take from the prison?'),
    luc('Well, we can account for one inmate.'),
    { s: 'Child', p: 'child', t: "That's the all-clear! That's the one that means you can go home!" },
    { s: 'Bellkeeper', p: 'bellkeeper', t: '(She wipes the slate furiously with her sleeve and writes, in capitals: THEY CHANGED IT.)' },
    { t: 'From now on the board at the Highwater bell translates the signals for anyone passing through.' },
  ],

  // ------------------------------------------------------------ 04
  c2_pre04: [
    { t: "The old mill on the dry ridge holds the valley's last grain. Two sappers with torches are already walking toward its stores." },
  ],
  c2_after04: [
    { s: 'Mill hand', p: 'villager', t: 'The grain ledger. Read it. Then tell me I am mad.' },
    { s: 'Baker', p: 'hwbaker', t: "My husband's been dead six years. Apparently he collected his flour on Tuesday." },
    { s: 'Sela', p: 'sela', t: 'How many dead people are drawing rations?' },
    { s: 'Baker', p: 'hwbaker', t: 'Three hundred and twelve. And they all work the night shift at the foundry.' },
    { ifEq: ['c2_stores', 2], goto: 'both' },
    { ifEq: ['c2_stores', 1], goto: 'one' },
    { t: 'The stores are ash. The grain is lost.' },
    { s: 'Sela', p: 'sela', t: "Then we pool what's left and cook it all in one pot. Everyone eats or nobody does. The sanctuary stays open." },
    { goto: 'end' },
    { label: 'both' },
    { t: 'Both stores are saved. By evening Highwater smells of bread. (4 herbs in the camp chest.)' },
    { goto: 'end' },
    { label: 'one' },
    { t: 'One store is saved. A ration queue forms along the planks. (2 herbs in the camp chest.)' },
    { label: 'end' },
    { set: { c2_luc_bread: 'pending' } },
    { t: 'A new contract is posted at the bell: Borrowed Names.' },
  ],

  // ------------------------------------------------------------ B
  c2_preB: [
    { t: 'At the chapel, a clerk is feeding employment rolls to a brazier, one page at a time, very neatly.' },
    { s: 'Clerk', p: 'clerk', t: 'Orders! Everything goes. Everything!' },
  ],
  c2_afterB: [
    { ifNot: 'c2_register', goto: 'lost' },
    { s: 'Edda', p: 'edda', t: 'That register. My sister is in it. Under somebody else’s name.' },
    { s: 'Edda', p: 'edda', t: 'You expect me to desert?' },
    hero('Your commanding officer signed your death certificate.'),
    { s: 'Edda', p: 'edda', t: "I'd like to see him refuse my resignation now." },
    { t: "The register shows why the dead draw rations: living workers are using dead people's names to stay out of the conscription lists." },
    { t: 'You keep the list closed. Nobody else will read it.' },
    { s: 'Tip', t: "Edda knows Mend I and II. Once per battle, her first heal that restores HP also cures poison." },
    { goto: 'end' },
    { label: 'lost' },
    { s: 'Edda', p: 'edda', t: "The register's gone, then. I'm staying here. Someone has to put names back on the survivors." },
    { label: 'end' },
  ],

  // ------------------------------------------------------------ 05
  c2_pre05: [
    { t: 'At the fork the flood is rising toward two districts: the north infirmary and the south machine shop.' },
    { t: 'Two sluice wheels. Each one saves one bank. The other bank is evacuated, but loses its building.' },
  ],
  c2_luc05a: [
    hero('You could help.'),
    luc('Yes.'),
    hero("That's all?"),
    luc('You asked a very short question.'),
  ],
  c2_luc05no: [luc('Ask the boatwright. Water and I have a complicated history.')],
  c2_luc05yes: [luc('If you insist on getting wet, go this way.')],
  c2_after05: [
    { ifFlag: 'c2_footbridge', goto: 'both' },
    { ifFlag: 'c2_north', goto: 'north' },
    { t: 'The south machine shop stands. The north infirmary is evacuated; the water takes the building.' },
    { t: 'The forge in the machine shop will temper one weapon for free.' },
    { goto: 'end' },
    { label: 'north' },
    { t: 'The north infirmary stands. The south machine shop is evacuated; the water takes the building.' },
    { t: 'The infirmary sends two field tonics.' },
    { goto: 'end' },
    { label: 'both' },
    { t: "With Pip's raft bracing the first wheel, both banks hold. The infirmary sends tonics, the forge offers a temper, and the carpenters lay a new footbridge across the market." },
    { label: 'end' },
  ],

  // ------------------------------------------------------------ 06
  c2_pre06: [
    { music: 'boss' },
    { t: 'The tunnel is dry. A train is already moving in it, carrying the prison door itself toward the Imperial Foundry.' },
    { t: 'Warden Olt stands on the sluice platform, buying it time.' },
  ],
  c2_after06: [
    { t: 'Olt drops to one knee. The signed orders slide out of his coat. Down the tunnel, the train is gone.' },
    { t: 'The evacuation order is dated the morning AFTER the sluices opened. A receipt from the Order is pinned behind it, paid in advance.' },
    {
      choice: [
        { t: 'Hold a public hearing in Highwater.', set: { c2_hearing: true, c2_trade: false } },
        { t: 'Trade Olt for the tunnel route.', set: { c2_trade: true, c2_hearing: false } },
      ],
    },
    { ifFlag: 'c2_trade', goto: 'trade' },
    { t: 'At the hearing, Highwater reads the unaltered toll ledger aloud, every line, including yours.' },
    { ifFlag: 'purseKept', goto: 'demand' },
    { s: 'Refugee', p: 'villager', t: "This one gave our fares back when nobody was watching. We'll vouch for them anywhere." },
    { set: { c2_vouched: true } },
    { goto: 'evidence' },
    { label: 'demand' },
    { s: 'Refugee', p: 'villager', t: 'And this one kept our ninety gold. We want it back.' },
    { ifFlag: 'purseRepaid', goto: 'paid' },
    { ifGoldBelow: 90, goto: 'later' },
    {
      choice: [
        { t: 'Repay the 90 gold now.', set: { c2_repay_now: true } },
        { t: "Promise to repay it later (the ledger will say so).", set: { c2_repay_now: false } },
      ],
    },
    { ifNot: 'c2_repay_now', goto: 'later' },
    { gold: -90, once: 'purseRepaid' },
    { t: 'You count out ninety gold. The ledger records it.' },
    { goto: 'evidence' },
    { label: 'later' },
    { t: 'The ledger records the debt. You can repay it at the Highwater ledger at any time.' },
    { goto: 'evidence' },
    { label: 'paid' },
    { t: 'The ledger already shows it repaid. The refugees nod, and that is all.' },
    { goto: 'evidence' },
    { label: 'trade' },
    { t: 'Olt leaves under guard. In exchange he draws the tunnel route, and hands over a maintenance key.' },
    { set: { c2_key: true } },
    { label: 'evidence' },
    { s: 'Sela', p: 'sela', t: 'I will keep the orders and the receipt. Whatever happens next, the evidence stays here.' },
    { set: { c2_evidence_sela: true } },
  ],

  c2_closing: [
    { music: 'town' },
    { t: 'Back at the jetty, the waterline has fallen. The planks stand on legs again, and the roofs are only roofs.' },
    { t: 'A girl kneels in the mud and draws her old street with a stick, house by house.' },
    { s: 'Tip', t: 'For the first time you can walk across the rooftops and down to the front doors. Visit, then board the handcar on the rail platform.' },
  ],
  c2_handcar: [
    { s: 'Nera', p: 'nera', t: 'An entire valley underwater. All that for a door?' },
    luc('Turn the drawing over.'),
    hero("There's writing on the back."),
    luc('Read the bottom line.'),
    hero('"Casting order. Quantity..." Twelve?'),
    luc("I'd like to get on the train now."),
    { music: null },
    { t: 'Far down the valley, at the edge of hearing, a foundry press comes down.' },
    { sfx: 'thud' }, { fx: 'quake' },
    { t: 'Chapter 2 • The Flooded Border • Complete' },
  ],

  // Lucifer, quietly, on leaving after the mill (no further explanation)
  c2_luc_bread: [luc('I knew a man who kept setting a place for his son. Fifty years.')],

  // the Bellford baker visits a Highwater with bread
  c2_marta_visit: [
    { s: 'Marta', p: 'baker', t: "{hero}! I heard Highwater has flour again, so I walked. Sit down, you look thin. Breakfast is on me." },
    { t: 'She presses a warm roll and a copper of change into your hand. You put the change carefully in a pocket.' },
  ],
};
