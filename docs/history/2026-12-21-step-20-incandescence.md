# 2026-12-21 — Roadmap step 20: Jinhsi's Incandescence (#95)

**[Files Changed]**
- `src/core/rotation-rules.js` (`RESOURCE_DEFS[1304]` Incandescence), `src/core/rotation-resources.js` (`onDamage` hit income, `damageIncomeOf`), `src/core/sim.js` (`damageHitsOf`, `pointsScalingRowsAt`), `src/core/skill.js` (`perPointCount`), `tools/preprocess/base-stats.mjs` (`perPointMultsOf`), `tools/preprocess.mjs`, `tests/rotation-resources.test.mjs`; regenerated `data/wuwa-data.json`, `data/wuwa-meta.json`, `data/data-version.json`.

**[Logic Altered]**
- Gauge: channel 1, cap 50. Income comes from DamageTrigger row 1304705001: +1 per Spectro hit, at most once every 3 s of her own gameTime, carried across segments. Stella Glamor `spendAll`s the gauge. Maintainer decision (2026-12-21): the 24 rows are Incandescence income. Only her own Spectro hits are visible within her segment. The other 5 elements, the +2 Coordinated Attack rows and the 1 s Outro rows are teammates' income (#19).
- Per-point multiplier: BinData FormulaType 1 instances carry `FormulaParam5` per level. Preprocess sums it over a row's hits into `perPointMults` (30 rows across 9 resonators). `resolveSkill` adds `perPointMults[level] × consumed` to the base multiplier before `multiplierUp`. Only gauges flagged `scalesDamageRows` feed this, which today means only Jinhsi's.

**[Verification Method]**
- Test first: the new blocks in `tests/rotation-resources.test.mjs` failed (no gauge, no `perPointMults`), then passed. The per-point value equals nanoka's "Additional multiplier per Incandescence" at all 19 levels. At S6 the multiplier reproduces BinData's own S6 row 1304310013 (5.0449 + 0.6458 per point).
- Reference rotation: Stella Glamor consumes 4 points on pass 1 and 5 on passes 2–3. Timing simplification (hits clipped to their step's gameTime end) costs 0.00 %: unclipped hits and hits placed at step start give the same counts.
- LOCK A: additions only (`perPointMults`). LOCK B, against `roadmap-frontier` 8ee1d93: only `characters.1304`, `sequenceEval.1304` and Jinhsi's 8 teams moved, all of them up and none re-ranked out: 1204>1206>1304 +2.42 %, 1606>1607>1304 +2.36 %, 1607>1509>1304 +2.27 %, 1204>1607>1304 +2.25 %, 1410>1607>1304 +2.20 %, 1206>1211>1304 +1.45 %, 1607>1211>1304 +1.43 %, 1410>1304>1507 +1.39 %. Her own damage in her top team went from 517388 to 544269 (+5.20 %). No other resonator moved.
- No size was stated in advance; the maintainer accepted the measured size on 2026-12-21.

**[Residual Risks]**
- The model understates Incandescence: teammates' income is absent (#19), and the echo step pays nothing.
- S2 "restores 50 Incandescence while staying out of combat for more than 4s" is not modelled. Whether a fight opens on 50 at S2 needs the maintainer's call.
- FormulaParam1 on these rows reads attribute 66 (SpecialEnergy3 in `gauge-income.json`'s map), while the income lands on SpecialEnergy1. This is a hypothesis and unverified. The bound count is the kit's ("consume up to 50 Incandescence").

**[Updated Docs]**
- `docs/specs/ROADMAP.md` step 20 Status; `.claude/rules/invariants-resources.md` (trigger-lane row rewritten, new per-point row); `docs/history/rules/invariants-resources.md`.
