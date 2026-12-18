# Writers' ledger: what Lucifer knows

Internal document for writers. Never shown in game. Lucifer never lies: he omits, declines, or lets a
wrong assumption stand. There is no truth verdict or morality score anywhere in the game.
Hidden state (seal, interest, willingness) is tracked in `src/sim/lucifer.ts`; only Control is visible.

## Facts and who knows them (as of the end of Chapter 1)

| Fact | Lucifer knows? | Hero knows? | Notes for writers |
|---|---|---|---|
| He was imprisoned for over 10,000 years beneath Bellford's town hall. | Yes | Yes (he says so) | First contact, `seal` script. |
| He now resides inside the hero, transferred when the Open Eye broke the seal. | Yes | Yes | He calls it "a smaller cell". |
| The transfer was nobody's plan: the hero swallowed a coin by accident. | Suspects the coin; does not know why it worked | Knows they swallowed a coin; no idea it matters | Keep it mundane. Biscuit the hen is not a plot point. |
| Long before his corruption he made a safeguard against himself, then forgot it. | **No** (forgotten) | No | Reveal late (Chapter 6, the mint). |
| After 100+ centuries of recycled metal, a fragment of that safeguard ended up in the hero's copper by chance. | No | No | Same reveal. The hero is still not chosen or special. |
| The cell's doors were designed to open from inside. | Yes. He has known for a very long time. | Learns at the end of Chapter 1 | He changes the subject ("Let's go. I've seen this room."). He never explains why he stayed. Do not resolve before the tribunal chapter. |
| He destroyed a civilization. | Yes | Told "Yes" if they ask (`luc_talk`) | He gives context but no excuse and no verdict. Let players draw conclusions. |
| He gave humanity fire, letters and medicine. | Yes | If asked | Stated as fact, not as a defence. |
| The hero has no ancestry, magic or destiny. | Yes | Told directly if they ask "Why me?" | Never contradict this later. |
| Order of the Open Eye wanted to "drink" his power. | Yes | Saw the Extractor | Their records can be exposed in later chapters. |
| His veto over borrowed powers. | Yes | **No** until the secret scene | Before the secret scene a refusal is shown as "Synchronization failed" (`SYNC_FAIL` lines). He is choosing. |

## Lines that must stay exact

* First contact (plays exactly once, `lucifer.contacted`): "Ten thousand years of imprisonment, and I've
  apparently been transferred to a smaller cell." / "Who are you?" / "Someone who once loved your kind." /
  "What happened?" / "Your kind." / "Why should I believe you?" / "I never lie."
* Boast (only at Control 100, only if the player chooses to say it): "I don't need your permission anymore."
* After the wings attempt: "You mastered every drop I let you touch. When did you decide it belonged to you?"

## Mechanics promises

* He owns every borrowed power and may refuse at any Control, including 100.
* A refusal never consumes the hero's action. One request per power per turn (asking again that turn gets silence).
* Voluntary possession ("Let him in") lasts exactly one activation (Battle 3 offer).
* A broken seal may trigger one scripted involuntary activation (not used in Chapter 1).
* Powers unlock at Control 10 / 25 / 50 / 75 / 90 / 100 (later ones are chapter-gated and still marked "in development").
* Every required battle is winnable without him: Battle 3 is tested with the offer both accepted and refused.

## Chapter 1 choices that move hidden values

| Choice | interest | willingness | Control |
|---|---|---|---|
| "Get out of me." | +2 | | |
| "Are you hurt?" | +6 | +6 | |
| "What do you want?" | +4 | | |
| Thanking him (town talk) | +3 | +4 | |
| Giving the hungry boy your parcel | +4 | +5 | |
| Accepting the Battle 3 offer | +6 | | +10 |
| Refusing the Battle 3 offer | +10 | +5 | |
| Asking for a power: granted | +2 | −6 | |
| Asking for a power: refused | | +4 | |

## Chapter 2 • Writers only (never shown in game)

* **The second seal.** Lucifer knew that opening the prison door himself would trip a second seal. That is
  why he stays inside the hero and leaves the door to them. The game never says so; his line "Have you seen
  what was waiting outside?" is true and incomplete on purpose.
* **The safeguard and the limits of Control stay secret.** Nothing in Chapter 2 explains what Control
  cannot do, or what protects the hero from him. No UI text, tip, banter line or menu may hint at either.
* **Opening callback to Chapter 1.** Accepted possession in Battle 3 → "Your left knee clicks. Have that
  looked at." Refused → "You did admirably. I particularly enjoyed the part where you nearly died." Saves
  made before this build never recorded the answer, so for them both lines are omitted (as the brief allows).
  New saves record `flags.ch1_offer` = `accepted` / `refused` when Battle 3 is won.
* **He speaks privately.** Banter captions are labelled "only you hear him"; no ally reacts to them.
  Authored scene dialogue is separate from banter and is not counted against the banter limits.
* **The wheel hint (Which Bank?).** Asking "You could help." uses the existing willingness system once per
  battle (odds rise with willingness and interest; never shown). If he agrees, the safest reachable path to
  an unturned wheel is drawn for the selected unit. Otherwise: "Ask the boatwright. Water and I have a
  complicated history." No action cost, no hidden stats displayed.
* **His first-meeting promise remains unique to Chapter 1.** Chapter 2 never repeats it.
