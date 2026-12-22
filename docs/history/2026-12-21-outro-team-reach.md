# 2026-12-21: Team-wide Outro grants reach the whole team (#91)

**In plain terms:** eleven Outros buff the whole team for 20 or 30 seconds, but the sim gave the buff only to the next character. Now every member who comes on the field inside the window gets it. The giver gets it too, unless the game drops her copy ("except Aemeath"). 165 of 303 matched meta teams rise and none fall. The largest rise is +16.92 %.

**[Files Changed]**
- `tools/extract/extract_outro_buffs.py` → `data/outro-buffs.json`: each grant also carries its holder tags (`ignoredOnHolders` from OngoingTagIgnores + RemovalTagRequirements, `keptOnlyWithTags` from RemovalTagIgnores). Each role carries `ownTags`, the tags among them that a buff in its own id range grants. Nothing else in the file moved.
- `tools/preprocess/outro-buffs.mjs` → `data/wuwa-data.json`: `outroBuffs[*].teamWide` for FormationPolicy 1/5 with no `keptOnlyWithTags`, and `excludesGiver` when an ignored tag is the giver's own. LOCK A moved only these 11 resonators' entries.
- `src/core/team-sim.js`: `sim.gameClock` and `sim.teamOutroGrants`; `amplifyFor` serves each Intro and rotation segment the incoming grants plus every live team grant.
- `tests/outro-buffs.test.mjs`, `tests/outro.test.mjs`; `.claude/rules/invariants-team-gear.md` (new row); `src/core/buffs.js` manifest; `docs/ARCHITECTURE.md`.

**[Logic Altered]** Before: an Outro grant reached only the incoming member's Intro and rotation. Now a team grant reaches every member's Intro and rotation segment that starts before it runs out on the game clock. A re-cast by the same giver replaces her earlier grant. Recipients come from the data: Suisui, Mornye, Lily, Buling, Verina and Shorekeeper reach the whole team. Aemeath (10 %), Hiyuki, Hsin, Zani and Cartethyia skip the giver. Rebecca's grants and every policy-0 grant stay the incoming member's: their copy is removed when the holder leaves the field.

**[Verification Method]**
- Test first: 12 `outro-buffs` and 2 `outro` assertions failed before the fix. After it, 276/276 and 61/61 pass.
- Exclusion tags: each one is granted by a buff in the giver's own id range (Aemeath 1210011030, Hiyuki 1108101107, Zani 1507000001, Hsin 1311400000, Cartethyia 1409001003/1409001093), and each giver's text names the exclusion. Hypothesis, unverified: that the tag marks the giver.
- LOCK B, regenerated on ba311ca: 303 matched teams; 165 up, 138 same, 0 down. Movers: median +3.79 %, max +16.92 %. 44 teams entered the lists and 48 left. `characters` is unchanged; `sequenceEval` moved. One memberBuild changed: Shorekeeper's (now Stringmaster / Rite of Gilded Revelation).
- Largest team movers: Suisui/Aalto/Jiyan +16.92 %, Mornye/Yangyang/Aemeath +16.54 %, Mornye/Lynae/Augusta +15.86 %, Suisui/Lumi/Lucy +15.55 %, Mornye/Lumi/Lucy +15.14 %.
- Per resonator, own damage summed over teams: Suisui +17.53 % (worst +37.57 %), Mornye +10.93 %, Lucilla +9.81 %, Phoebe +8.67 %, Phrolova +8.40 %. 44 of 53 resonators moved.
- Against the ticket's figure (third member's missing share 1.4–14.5 %): the third slot's share reaches 15.32 % and is above 14.5 % in 5 teams. The team total adds the giver's own copy (≤ 2.2 pp) and Aemeath's grant, which no earlier run measured.
- The maintainer accepted the measured size on 2026-12-21: max +16.92 % against the ticket's 1.4–14.5 %. Reasons for the overshoot: the giver's own copy on her next turn, and Aemeath's grant now reaching others (neither was in the ticket's measurement). A third, hypothesis, unverified: receivers' share of team damage grew after the ticket was measured (#90, steps 12–16, 3.8 data). The giver-tag reading stays unverified.

**[Residual Risks]**
- Outro segments and off-field hits (actions, field summons) read no Outro amplify, whether incoming or team-wide. This predates the change.
- Conditional team grants (Hiyuki, Zani, Cartethyia) are now credited to more members, unconditionally, until #126.
- The holder-tag reading is a hypothesis, unverified (see above).

**[Updated Docs]** `.claude/rules/invariants-team-gear.md`, `docs/ARCHITECTURE.md`, `src/core/buffs.js` manifest, `docs/specs/ROADMAP.md` §5.
