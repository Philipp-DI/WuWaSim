# 2026-12-30 — Freezes are team-wide, and Intro-triggered buffs reach the rotation (#62, #96, #37)

In plain terms: when one resonator's ultimate stops the clock, it stops for the whole team. And a resonator's own "after casting Intro Skill" buffs now work in team sims; before, they were lost when the Intro ended.

**[Files Changed]** `game-clock.js` (new), `team-sim.js`, `team-segment.js`, `ability-breakdown.js`; comments in `sim.js`, `cooldowns.js`, `team-editor-v2.js`; `effect-overrides.json`, `wuwa-data.json`, `wuwa-meta.json`; five test files, `effect-slot-pins.json`.

**[Logic Altered]**
- #62: `collectFreezes` / `gameTimeAt` are the one team-wide freeze clock, used by the cooldown overlay and the team page. The per-member clock is deleted.
- #37: the Intro reads and writes the fires carry, and the Outro reads it. A wielder's own copy of an Intro-triggered team buff now comes from that carry, so the timeline self-credits only Outro-triggered ones.
- #37: Chisa IH1.0 / IH1.1 start on her Intro as well as her Liberation (override; two slots newly pinned, no slot moved).
- #96: settled, not implemented. Off-field Outro heals fire healing sets and each tick refreshes the buff.

**[Verification Method]**
- #62 and #96: one research agent and two blind verifiers each; findings and methods on the issues.
- 346 distinct suggested teams, 3 team cycles. #62: DPS identical (4e-16), cooldown conflicts 462 → 787 in 60 teams. #37: 163 teams rise, none fall, 95 by more than 1 %, max +9.70 % (Mornye/Lynae/Jiyan).
- `benchmark-gap.mjs`: Chisa 1.349x → 1.293x, cycles 2–3 1.367x → 1.287x (expected about 1.28x). Denia and Aemeath unchanged.
- LOCK A: only Chisa's two effects. LOCK B: of 416 team entries 170 are the same, 195 up (max +21.2 %), 6 down (max −2.3 %), 45 replaced; 13 of 52 resonators got another top team.
- Gear: Verina moves to Rejuvenating Glow / Rime-Draped Sprouts, better in all 32 comparable teams (+7.4 to +14.8 %). Ciaccona moves to Gusts of Welkin, about 2 % worse in all 7 of hers.

**[Residual Risks]**
- Team buffs and enemy statuses still run down during freezes: up to +19 % team damage (#169). Self-stacking windows: up to −9.5 % (#170).
- Intro-triggered set bonuses are still cut (#171). Other two-cast triggers are still half read (#172).
- Ciaccona's set is picked on one context team (known one-build-per-character limit).
- The rest of Chisa's gap (1.29x) is unexplained. Server-side freeze behaviour is not visible in the client.

**[Updated Docs]** `TIMING_MODEL.md`, `GLOSSARY.md`, `ARCHITECTURE.md`, `specs/ROADMAP.md`.
