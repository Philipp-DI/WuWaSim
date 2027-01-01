# 2027-01-01 — Kit fixes: 16 issues (#161, #162, #167, #168, #172, #135, #134, #136, #156, #159, #150, #152, #153, #154, #176, #139)

In plain terms: sixteen kit effects the sim missed or held too long are now paid as the game data states them.

**[Files Changed]** `src/core/` (`rupturous-trail.js` (new), sim, team-sim, team-segment, enemy-status, tune-break, triggerability, static-hit-inputs, cast-extra-hits, buffs, rotation-{resources,rules,state}, skill), the rotation donut, `tools/preprocess/cast-triggers.mjs` (new) and its callers, four extractors, `data/`, 16 test files and 2 fixtures.

**[Logic Altered]**
- #168/#162/#167/#172/#176: timed buffs open on the casts the game lists (`castTriggers`); effects the parser misses are curated under `additions`.
- #134: timed states carry between a member's segments. #152: Taoqi's DEF. #153: Xiangli S3 stops after 5 casts. #154: Aalto's Gate raises ATK 10 %. #159: Tonal Switch ends after 20 s.
- #139: solo prices a field's hits (Denia x1.06 to x1.12). #135: Cartethyia's Mandate pays Aero Erosion +50 % at half the interval.
- #156: Camellya's Buds pay +5 % each on Sweet Dream (solo x1.11 at S0), 4 Concerto each, and Budding Mode ends at 0 Pistils. The issue expected a drop at S3+; there is none, her rotation empties the gauge on its last hit.
- #150: Rebecca's Hot Hand gauge and window (solo x1.17, x1.28 at S4+). #161: Hiyuki's extra Glacio Bite (teams x1.01 to x1.02 at S0, x1.04 to x1.07 at S6).
- #136: in Tune Rupture mode Aemeath's Duets are paid for Rupturous Trail: 10 per Tune Rupture response in the team (20 at S6), from a Tune Break on Tune Rupture - Shifting. No reference rotation slots a Tune Break, so no reference number moves.
- Found with #136: a kit that only names a Shifting counted as inflicting it (Mornye, Lucielle, and Lynae/Denia/Anna in their other mode), and Aemeath in Tune Rupture mode (her default) was paid Fusion Burst damage she does not inflict there (solo status 11,581 → 0).
- Reference rotations held keys that did not exist or were not castable: Lucy `skill_payload_1`, Buling `heavy_thunder_over_mountain`, Cartethyia's first Fleurdelys move before she transforms.

**[Verification Method]**
- 477 solo and team runs compared at fixed gear as each change went in.
- Blind verifiers on the investigative claims (not #139, #152, #176), one on game tables, one on kit text and client code. They corrected two things: #136's Shifting buff ids (3159 and 3160, two of four kinds that replace each other), and that a changed tick period lands one interval late (Cartethyia solo −1 to −2 %).
- LOCK B: the best team of 52 anchors moves from −1.7 % to +15.9 % (median +0.2 %); three anchors (1102, 1601, 1607) get another best team.

**[Residual Risks]**
- Unverified: effect 121 runs on the server; that S6's 25 % adds to Hiyuki's two 30 % rather than multiplying; Rebecca's gauge income per heavy.
- #136: two listeners add the same Trail buffs; which one the game wires is inferred from the kit text ("respond to"). Response damage is still a hand-slotted step.
- Not modelled: a teammate's Hack or Tune Concord - Shifting displacing Tune Rupture (#136), Hiyuki S6 +40 % Crit. DMG, Cartethyia's Blade +20 % per removed stack and her Shadow across a swap, Aalto's Gate on teammates' bullets, Tonal Switch on the third member, Buds across segments.

**[Updated Docs]** `.claude/rules/invariants-{effects,resources,status}.md`, `docs/history/rules/invariants-status.md`.
