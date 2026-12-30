# 2026-12-30 — Outro heals open healing sets (#96)

In plain terms: Baizhi, Verina and Buling keep healing after they swap out. Each of those heals now restarts the team buff of the healing set they wear, as in game.

**[Files Changed]** `extract_outro_buffs.py`, `preprocess/outro-buffs.mjs`, `team-sim.js`; `outro-buffs.json`, `wuwa-data.json`, `wuwa-meta.json`; `tests/outro-buffs.test.mjs`, `tests/team-buffs.test.mjs`.

**[Logic Altered]**
- The extractor reads each Outro's heal times from the game's buff rows (`healTicks`): Baizhi 3–27 s, Verina 0–5 s, Buling 1–16 s.
- The team sim opens the wearer's heal-triggered team buffs at those times (`accrueOutroHealWindows`).

**[Verification Method]**
- The rule was settled on #96 (research plus two blind verifiers). The extracted times equal the ones they derived, and the tests check them against the Outro text.
- LOCK A: only `outroHealTicks` on the three resonators.
- 340 suggested teams at fixed gear: 7 up, none down, max +3.36 % (Buling/Phoebe/Zani). The prototype on #96 predicted +3.24 %.
- `benchmark-gap.mjs` unchanged (1.154x). The new team tests fail on 9b7b9f6.
- LOCK B: of 416 suggestions 333 are the same, 40 lower, none higher, 43 new; five anchors change top team (1503, 1602, 1604, 1606, 1610).

**[Residual Risks]**
- The rebuilt gear for Verina and Buling (set 7 → 25) is worse in 49 of 49 and 17 of 20 suggested teams, down to −19.3 %: the gear search judges it in one short probe team (#177).
- Suisui's and Lucielle's off-field heals are still missing: at most +3.49 % (#175).
- Buling's Basic Attack 1 heals in the sim but not in game: at most 1.16 % too high (#176).
- Whether Baizhi's tick at exactly 30 s fires, and whether a heal on a full-HP target counts, is unknown. The first is left out, the second is assumed to count.

**[Updated Docs]** `.claude/rules/invariants-team-gear.md`, `.claude/rules/data-pipeline.md`, `specs/ROADMAP.md`.
