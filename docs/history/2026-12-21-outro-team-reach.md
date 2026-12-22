# 2026-12-21: Team-wide Outro grants reach the whole team (#91)

**In plain terms:** eleven Outros buff the whole team for 20 or 30 seconds, but the sim gave the buff only to the next character. Now every member who comes on the field inside the window gets it. The giver gets it too, unless the game drops her copy ("except Aemeath"). 165 of 303 matched meta teams rise and none fall. The largest rise is +16.92 %.

**[Files Changed]** Commit 778624d: `tools/extract/extract_outro_buffs.py` → `data/outro-buffs.json` (each grant carries holder tags: `ignoredOnHolders` from OngoingTagIgnores + RemovalTagRequirements, `keptOnlyWithTags` from RemovalTagIgnores; each role carries `ownTags`, those a buff in its own id range grants; nothing else moved); `tools/preprocess/outro-buffs.mjs` → `data/wuwa-data.json` (`outroBuffs[*].teamWide` for FormationPolicy 1/5 with no `keptOnlyWithTags`, `excludesGiver` when an ignored tag is the giver's own; LOCK A moved only these 11 resonators); `src/core/team-sim.js` (`sim.gameClock`, `sim.teamOutroGrants`; `amplifyFor` serves each Intro and rotation segment the incoming grants plus every live team grant); tests `outro-buffs`, `outro`; `.claude/rules/invariants-team-gear.md` (new row); `src/core/buffs.js` manifest; `docs/ARCHITECTURE.md`.

**[Logic Altered]** Before, an Outro grant reached only the incoming member's Intro and rotation. Now a team grant reaches every member's Intro and rotation segment that starts before it runs out on the game clock; a re-cast by the same giver replaces her earlier grant. Recipients come from the data: Suisui, Mornye, Lily, Buling, Verina and Shorekeeper reach the whole team; Aemeath (10 %), Hiyuki, Hsin, Zani and Cartethyia skip the giver. Rebecca's grants and every policy-0 grant stay the incoming member's (removed when the holder leaves the field).

**[Verification Method]**
- Test first: 12 `outro-buffs` and 2 `outro` assertions failed before; 276/276 and 61/61 after.
- Exclusion tags: each is granted by a buff in the giver's own id range (Aemeath 1210011030, Hiyuki 1108101107, Zani 1507000001, Hsin 1311400000, Cartethyia 1409001003/1409001093), and each giver's text names the exclusion. Hypothesis, unverified: that the tag marks the giver.
- LOCK B on ba311ca: 303 matched teams, 165 up, 138 same, 0 down; movers median +3.79 %, max +16.92 %; 44 entered the lists, 48 left; `characters` unchanged, `sequenceEval` moved; one memberBuild changed (Shorekeeper: Stringmaster / Rite of Gilded Revelation).
- Largest: Suisui/Aalto/Jiyan +16.92 %, Mornye/Yangyang/Aemeath +16.54 %, Mornye/Lynae/Augusta +15.86 %, Suisui/Lumi/Lucy +15.55 %, Mornye/Lumi/Lucy +15.14 %. Own damage over teams: Suisui +17.53 % (worst +37.57 %), Mornye +10.93 %, Lucilla +9.81 %, Phoebe +8.67 %, Phrolova +8.40 %; 44 of 53 moved.
- Against the ticket (third member's missing share 1.4–14.5 %): the third slot's share reaches 15.32 %, above 14.5 % in 5 teams. The team total adds the giver's own copy (≤ 2.2 pp) and Aemeath's grant, which no earlier run measured.
- The maintainer accepted the measured size on 2026-12-21 (max +16.92 % vs 1.4–14.5 %). Overshoot: the giver's own copy on her next turn and Aemeath's grant reaching others (neither in the ticket's measurement); hypothesis, unverified: receivers' share of team damage grew after the ticket was measured (#90, steps 12–16, 3.8 data).

**[Residual Risks]**
- Outro segments and off-field hits (actions, field summons) read no Outro amplify, incoming or team-wide (predates the change).
- Conditional team grants (Hiyuki, Zani, Cartethyia) are now credited to more members, unconditionally, until #126. The holder-tag reading is a hypothesis, unverified.

**[Updated Docs]** `.claude/rules/invariants-team-gear.md`, `docs/ARCHITECTURE.md`, `src/core/buffs.js` manifest, `docs/specs/ROADMAP.md` §5.
