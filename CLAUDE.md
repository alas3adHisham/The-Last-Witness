# The Last Witness | Claude Code build brief

Build an original 16-bit fantasy tactical RPG for Android browsers. Treat this as the product specification. Start implementing immediately. Complete and test the opening chapter first, then expand in order. Keep a playable build at each milestone. Record progress and actual test results in BUILD.md. No publishing or external services.

## The defining experience

Every combatant takes a separate turn. The player studies a footbridge, a forest path and a shallow ford, then decides who can get where in time. A cavalry unit may be fastest on paper and still arrive last. Show the reason on the map. Use the original Genesis Shining Force as the reference for turn flow and combat pacing. Use wholly original layouts, interface artwork, characters, text, sounds, animations and maps. The tuning below is our own.

1. At round start, sort all living units on both sides by AGI plus a seeded integer from −2 through +2, descending. Break ties by seeded shuffle. Each acts once. Skip fallen units. Reinforcements join the next round. Never resolve the entire player army as one phase. Pan to the actor and flash their tile. No countdown.
2. Read battle.json. Use weighted shortest paths with four cardinal steps. Charge the destination tile's cost. Null means impassable. Allies may be crossed but never share a destination. Ground units cannot cross enemies. Flyers may cross enemies and water but cannot land on occupied squares, deep water or walls. A bridge counts as road. Show reachable tiles, path, movement remaining, terrain protection and a distinct attack overlay. Let players inspect any enemy's combined movement and threat before committing. Use the same rules for AI and previews.
3. Choose a destination or stand still. Open a four-command menu with Attack, Magic, Item and Stay. Back cancels targeting, then undoes uncommitted movement. Confirming one action ends that unit's turn. No extra move after attacking. Disable impossible actions with a reason. A physical attack uses Manhattan distance within the weapon's min/max range. No diagonal melee. A bow with minimum range 2 cannot shoot adjacent targets. Equipped spear reaches 1–2, lance reaches 1. Item allows use, equip, discard with confirmation or hand to an adjacent ally. Carry four items including equipment. Equipping before the final command is free.
4. Select spell, learned rank, legal center and confirm highlighted area. Rank I costs 2 MP and affects one target within 2 tiles. Rank II costs 5 and adds cardinal neighbors. Ember deals 6/9 before resistance, Mend restores 8/13 up to max HP, including self. Damage spells affect enemies only. Show MP and affected units first. No MP loss on cancel.
5. For each exchange, cut to a pixel-art close-up in the local terrain. Show attacker windup, impact, HP change, recoil, possible second strike, defeat and XP. Return directly to that tile. Allow tap to accelerate or skip. Resolve once into an event log before playing animation. Skipping must never reroll results.
6. Starting balance uses total ATK including gear. Physical damage = max(1, floor((ATK − DEF + random integer from −1 to 1) × (1 − cover))). Cover is 0 on roads and water, 0.15 on grass, 0.30 on woods and hills. Flyers ignore cover. Roll 5% dodge, 6% critical for 1.5× damage and 5% second strike per attack sequence if the target survives. No guaranteed retaliation. Show probable ordinary damage without revealing rolls.
7. Enemies use the same movement and combat rules. Guards hold choke points until threatened, hunters pursue vulnerable units, archers seek legal firing distance, medics save wounded allies. If out of reach, path toward a legal attack square. Never spend a turn repeatedly trying to enter an occupied tile.
8. Award individual XP immediately for effective damage, healing and support. Start at 10 per effective action plus 20 for a kill, adjust by 3 per target level difference, clamp to 1–49. Use caster level for heals. No farming full HP. At 100 XP level up with class-weighted growth. Offer promotion at level 10 through 20, restarting class level at 1 with stronger growth and advanced equipment. Preserve a benefit for waiting. Give every recruit distinct stat growth, movement, gear and spell progression.
9. Deploy the leader and up to 11 selected companions. Fallen allies remain out until revived at a sanctuary for 10 gold per level, with a free recovery if broke. Leader defeat ends the encounter immediately, returns the group to sanctuary and halves carried gold. Keep earned experience. Give the human leader a reusable retreat horn to withdraw without losing gold. Reset enemies and objectives on retry. Never duplicate permanent loot or recruitment rewards.

## Opening chapter • Small Change

Name the human lead and choose either warrior appearance. Start in a walkable market in Bellford. Let the player buy breakfast, talk to the baker and carry two hot parcels. A coin held between the lips gets swallowed after a collision and fall. Play it as a mundane joke. No glow, prophecy or mysterious camera linger.

The Veyran Empire invades. Its military orders predate breakfast by months. The Order of the Open Eye secretly wants to drain the prisoner beneath Bellford. When they break the seal, the swallowed safeguard draws Lucifer into the lead. The Order finds an empty prison. No one planned the transfer.

- Battle 1, Market Steps. Four starters against three foot soldiers and an archer. Clear the square. Teach undo, range and healing one turn at a time. Unlock the sanctuary, equipment shop and reserve camp. Let the player return to the village between fights.
- Battle 2, Two Roads. Recruit a rider on the main route and an optional scout by finding a missing ferryman. Use a 16 by 12 map, coordinates from zero. River at x=8, road bridge at y=3, ford at y=9. Road across row 3, woods at x=3–7 and 9–11 on rows 7–10. Start west around (2,6). Place two spearmen at the bridge, two hunters by the ford and archers in the east. Reach (14,6) with the leader. Keep both routes viable. Place an optional chest beyond the ford.
- Battle 3, The Empty Cell. Defeat the Order's extractor before its guards overwhelm the party. A fleeing soldier opens a shortcut if rescued earlier. Offer Lucifer's help when cornered. Both accepting and refusing must be winnable. End on the discovery that the prison doors were designed to open from inside. Unlock chapter replay and a separate save slot.

Use starter foes with 10 HP, 8 ATK, 4 DEF, 6 AGI, foot movement 4. Archers trade 2 DEF for range 2–3. Give the extractor 28 HP, 11 ATK, 6 DEF and a telegraphed area spell. Playtest and tune the numbers.

## Story rules

Lucifer was the fallen angel celebrated under another name as humanity's ancient champion. He rebelled to protect humans from celestial extermination and gave them forbidden knowledge. Their exploitation and betrayal turned him cruel. He destroyed their civilization. His account is for the player to judge. He wants revenge on heaven and humanity but is bored enough to give mortals one final opportunity to surprise him. Keep his humor dry, observant and occasionally petty. Let him fall silent at genuine kindness.

At first contact use this exchange once in the entire script.

> Lucifer — Ten thousand years of imprisonment, and I've apparently been transferred to a smaller cell.
>
> Hero — Who are you?
>
> Lucifer — Someone who once loved your kind.
>
> Hero — What happened?
>
> Lucifer — Your kind.
>
> Hero — Why should I believe you?
>
> Lucifer — I never lie.

He can omit facts, decline to answer or let wrong assumptions stand. Never display a truth verdict or morality score. Keep a writers' ledger of what he knows. The ordinary human has no special ancestry, independent magic or divine destiny. Long before his corruption, Lucifer made a safeguard against himself and forgot it. After over 100 centuries of recycling metal, a fragment reached the coin by chance. Reveal this late.

Track Control from 0 to 100, seal integrity, Lucifer's interest and willingness separately. Only Control is visible. Unlock borrowed powers at 10, 25, 50, 75, 90 and 100. He always owns the power and can revoke it even at 100. Before the secret scene keep his veto hidden through apparent failed synchronization or declined requests for direct intervention. Voluntary possession lasts one activation. A broken seal can trigger one scripted involuntary activation. A refusal never consumes the human's action. Every required battle must be beatable with human tactics.

Only at 100 and only if the player boasts “I don't need your permission anymore” does he ask them to summon their wings. Give control back. Disable every borrowed skill while the gauge stays at 100. Keep swordsmanship and items working. After the attempt he says “You mastered every drop I let you touch. When did you decide it belonged to you?” Allow reconciliation later. Humble players can finish without ever seeing this scene.

## Campaign after the first playable build

Build eight chapters with three main battles each and optional routes, revisitable towns, secret recruits and a 24-person roster. Continue with the flooded border, the imperial foundry, a festival honoring the ancient champion, a celestial tribunal, the mint that recycled the safeguard, a siege of heaven's gate and the last judgment. Each chapter changes one familiar location on return. Let rescued enemies, exposed records and broken promises change who arrives at the finale. Possible outcomes include reconciliation, voluntary separation, renewed imprisonment or revenge. Resolve human and celestial accountability separately. Never award a perfect ending simply for agreeing with Lucifer.

## Assets and delivery

Use the supplied art as source material. Start with 01_Starter_Heroes in the Art and Project Pack. Check actual visual identity against the lineup before assigning characters. Prefer aligned v1.1 layers over old crop labels. Inspect head and hair seams. These are references and stills. Create missing original four-direction walk cycles, combat poses, portraits, enemy art, tiles, spell effects and audio. Keep source ZIPs and legacy documents outside the public build. Treat older LevelUp IRL product plans as historical references only.

Use Phaser 3, TypeScript and Vite. Keep the tactical simulation independent of rendering. Build a landscape-first Android PWA with touch, keyboard, safe areas, legible text, 48 CSS px touch targets, nearest-neighbor scaling, offline assets and relative deployment paths. Include a scoped service worker, versioned IndexedDB saves, three slots and suspend/resume with RNG and pending turn preserved. No backend. No Cursed Maze files or shared caches.

Run automated tests for initiative, movement, occupied tiles, range, action cancellation, spell costs, AI, defeat, resurrection, promotion, save round trips and both 100% dialogue branches. A rider with MOV 7 crosses seven road tiles but only two consecutive woods. A ranger with MOV 6 crosses six woods. Test on a landscape phone viewport, complete all three opening battles, reload offline and verify touch controls. Report any untested physical-device behavior honestly. Ship source, runnable build, README, asset credits and test results. Keep future chapters clearly marked until playable.
