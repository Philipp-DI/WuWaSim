# 2026-12-06 — Denia S6 + Erosion Field, Aemeath Tune Rupture instances (#21)

**[Files Changed]**
- `data/patch.json`: Denia's Erosion Field is a `fieldSummons` entry; her turret `offFieldActions` is removed.
- `src/core/off-field.js` (`fieldHitTimes`) and `src/core/team-sim.js` (`runFieldSummons`, `priceFieldHits`): field hits timed from the cast.
- `src/core/enemy-status.js`: Denia's `AFFLICTION_TRIGGERS` entry, `rearmedTriggers`, `minChain`, `afflictionFixedCrit`.
- `src/core/cast-extra-hits.js` (new), `src/core/skill.js` and `src/core/sim.js` (states passed in): Seraphic Duet's extra instances.
- `tools/preprocess/skill-rows.mjs` (type 12 → `tune_rupture`) and `src/core/formula.js` (`fixedCrit`, Tune Rupture DMG never crits).
- Tests: `dmg-attribution`, `enemy-status`, `off-field-state`, `status-grant`, `thread-of-bane`, `dead-scope`.
- Data: `wuwa-data.json` (LOCK A, 4 rows) and `wuwa-meta.json` (LOCK B).

**[Logic Altered]**
- Erosion Field: 8 hits at cast + 2.41 + 0.2 + 4k s (S4: 10 hits every 3s), on-field or off. A recast cuts the field and adds one hit; hits past the fight's end are dropped.
- Denia S6: the first field hit after each Final Act: Breakdown Form (re-armed 1.6316s into the cast, ≤ once per 2s), on a target holding Fusion Burst, bursts at cap value × 3.0.
- Aemeath, Tune Rupture mode: each Seraphic Duet adds 5 instances (10 in Stardust) of row 12100007004, scaled (1 + 0.04·Trail) × (1 + 0.2·min(k, 5)). Trail comes only from S6's +10.
- Every all-type-12 row (Mornye, Lynae, Aemeath) reads no attack-type bucket and never crits on the wielder's stats; Aemeath S6's fixed 80% / 275% replaces the crit term.
- Maintainer rulings (2026-12-06): ×3.0 on the cap value; Stardust 10 in total; the two multipliers multiply; type 12 roster-wide; no crit before S6.

**[Verification Method]**
- Each new test went red, then green. Three research agents and six blind verifiers, compared in the #21 comment.
- LOCK A: 4 type-12 rows gain `dmgTypes`. LOCK B: 15 of 343 teams moved, all containing Denia; one team swapped into a top-N list.
- Denia's sequence row reads 109 / 132 / 168 / 175 / 187 / 300% of S0, against arabwuwa's 107 / 125 / 200 / 206 / 208 / 339%.
- Lint warnings stay at the 5,963 baseline.

**[Residual Risks]**
- Aemeath's burst pricing is sensitive to field timing. With 3s spacing at S4, the last field hit inside Chisa's Outro gate (t 9.07–29.07) lands 0.8s too early for its 15s cap raise to cover her second Duet. Her value can swing on sub-second timing.
- The field clock is wall time (no freeze pause): cost unmeasured. A solo build has no Erosion Field (#139).
- Rupturous Trail's response source is missing (#136). Denia's Fusion Burst application is still the 1-stack-per-step fallback; her kit says 2 stacks with a 2s cooldown (#137). The bullet-timing extractor misreads one enum value (#138).

**[Updated Docs]**
- `.claude/rules/invariants-effects.md`, `invariants-damage.md` and `engine-data-shapes.md`, with superseded rule text moved to `docs/history/rules/invariants-effects.md`; `docs/GLOSSARY.md`.
