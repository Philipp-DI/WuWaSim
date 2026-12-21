# 2026-12-21: "N hits" counts the game's hits, not damage rows (#94)

**In plain terms:** the build page said Sanhua's third basic attack hits once; it hits four times. The label and the hit breakdown now count the game's hits. No damage number changes.

**[Files Changed]**
- `tools/preprocess.mjs`: each kit damage row carries `hitCount`, the game instances its multiplier sums (the row's `hitIds`, as `data/hit-map.json` lists them); absent when none matched. Regenerated `wuwa-data.json`, `data-version.json`.
- `src/core/skill.js`: each hit carries its row's `hitCount` (a chain-added row is 1 per instance; an echo active skill is null); `gameHitCount(resolved)` sums them, null when any is unknown. `src/core/sim.js`: `step.hitCount` and `totals.hits` use it.
- `src/ui/tip-format.js`: `formatHitCount` ("4 hits", "Hit count not in the data"), `hitBreakdown` (a timed row splits into its game hits; an untimed row is one "Hits a–b" line; with a count unknown, lines are "Row i"). `build-editor/rotation.js` (chip line, expand toggle, breakdown panel), `build-editor/ability-overview.js` (card label, breakdown).
- Tests: `timing-model` (Sanhua basic 3 = 4, Detonate = 2, Lingyang's Outro = null), `tip-format` (wording, breakdown).

**[Logic Altered]**
- Measured on the dataset: of 1,210 damaging keys, 724 now show a different count than their row count, 451 are unchanged, 35 show "Hit count not in the data" (no matched instance on a row). Timed keys: `hitTimes` length equals the hit-map count on all 670.
- The rotation chip printed the hit line twice for every non-Tune-Break step; it prints it once.

**[Verification Method]**
- Tests first; each new assertion red before its code. LOCK A: only the added `hitCount` on 1,177 of 4,737 rows, plus `generatedAt`. LOCK B: only `generatedAt` and `engineHash` (zero teams moved, as #94 expected; `npm run data` needs the gitignored `bullet-timings.json`, without which `chainExtraHits` drops Xiangli Yao).
- `npm run smoke` PASS, `npm run sweep`, lint 0 errors (warnings on touched files unchanged), `npm test`.

**[Residual Risks]**
- Out of scope, still on the bullet-instant unit (`damageCount`): the hover box's "(N hits)" and the cancel warning "lands only k of N hits" (#94's second count). Rewording the first alone would contradict the second in the same box; the warning's unit is an unverified hypothesis in #94.
- `kitMeasure` (`live-weights.js`) still divides by rows (#94 hypothesis; a number change, not done here).
- An echo step now reads "Hit count not in the data" (was "1 hit"): its active skill ships no per-hit count.

**[Updated Docs]** `docs/specs/ROADMAP.md` §5 (#94 struck).
