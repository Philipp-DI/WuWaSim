# 2026-11-22 — Build page: the rotation total follows the enemy panel (#61)

In plain terms: the build page's ROTATION card now simulates against the enemy
set in the panel (level, RES), like the ability cards, the HUD strip and stat
priority already did. Before, it always used a hand-written Lv 90 / 10 % RES
copy (`defaultSimTarget`), so editing the panel moved the cards about 12 % and
left the rotation total where it was. At the panel defaults nothing changes.

## What the issue said vs. what the code says

- The issue's numbers (747,153 → 660,254, measured for #58 on 2026-11-16) do
  not reproduce for the build the page actually opens. Hiyuki's fresh
  build-page build (`#new/1108`, `defaultFreshBuild`) measures **801,740.33**
  at the defaults and **708,517.08** at Lv 100 / 20 % RES, at HEAD and also at
  the commit current when #58 was measured (1650155). The ratio matches the
  issue's within 0.003 % (0.88372 vs 0.88369), so the same effect was measured
  on a different build (unidentified; three other variants tried: bare build +
  reference rotation, + signature weapon, solo suggestion — none matches). The
  test pins the measured numbers of the build the page renders, not the
  issue's literals. Method: direct core `simulateRotation` against
  `core/target.js` `makeTarget`, independent of the UI wiring under test.

## [Files Changed]

- `src/ui/components/build-editor/rotation.js`: `renderRotation` sims against
  `makeDmgTarget(api.build, api.dmgTarget)`; the `defaultSimTarget` import is gone.
- `src/ui/components/build-editor/bind.js`: `defaultSimTarget` deleted (its only caller was the line above).
- `src/ui/components/build-editor/shared.js`: `makeDmgTarget` comment names every build-page consumer.
- `tests/build-editor-v2.test.mjs`: new block "#61" — Hiyuki fresh build through
  `renderRotation()` at the panel defaults (801,740.33) and at Lv 100 / 20 % RES
  (708,517.08), relative tolerance 1e-6.
- `tools/smoke-browser.mjs`: the build-page smoke now sets the enemy panel to
  Lv 100 / 20 % RES and fails if ROTATION DMG does not move.
- `docs/specs/ROADMAP.md`: #61 struck through under "Before Step 7".

## [Logic Altered]

- One target for the whole build page. `atkLv` is unchanged in practice:
  `defaultSimTarget` used `build.level ?? 90`, `makeTarget` uses `build.level`
  and falls back to the enemy level (90 at the defaults).
- Visible change: the ROTATION card's total, DPS, donut and line chart now move
  with the enemy panel. At the defaults every number is identical.

## Grep check: no enemy-target literal outside `src/core/target.js`

`grep -rnE "resistances:\s*\{|atkLv:" src` (excluding `src/core/target.js`):
no target literal left in `src/`. Remaining hits are a JSDoc shape
(`formula.js:54`), call arguments (`enemy-status.js`, `team-sim.js`) and
`makeDmgTarget`'s call to `makeTarget`.

Outside `src/` (not changed here, reported for a decision):

- `tools/benchmark-gap.mjs:317` `TARGET_APP` is a literal copy of `DEFAULT_TARGET`.
- `tools/benchmark-gap.mjs:319` `TARGET_ZERO_RES` and `:326` `TARGET_REFERENCE`
  (Lv 100, 20 % RES on elements 0–6, physical included) are deliberate benchmark
  targets; `makeTarget` cannot express the physical-RES one.
- 27 files in `tests/` build fixture targets inline.

## [Verification Method]

- TDD: the new test failed on the old code (rotation total stayed 801,740.33 at
  Lv 100 / 20 % RES) and passes after the fix.
- `npm run smoke`: PASS; "ROTATION DMG 801,740 -> 708,517 at enemy Lv 100 / 20% RES".
  With `src/` stashed (old code) the new smoke check fails: "ROTATION DMG stayed at 801,740".
- LOCK A / LOCK B: only `generatedAt` changed in `wuwa-data.json` and
  `wuwa-meta.json` (files restored). The worktree first lacked the gitignored
  `data/bullet-timings.json` and `docs/reports/`; with them absent LOCK A dropped
  `chainExtraHits` and LOCK B failed. Both were copied in from the main checkout
  before the clean run.
- `npm run sweep`: 75 imported, 0 failed. `npm run lint`: 0 errors; changed
  files 50 warnings before and after (no new ones).
- `npm test` (last): 96/96 test files passed.

## [Residual Risks]

- The issue's absolute numbers (747,153 / 660,254) were not reproduced; see above.
- `tools/benchmark-gap.mjs` still defines its own targets (acceptance criterion
  "no code outside `core/target.js`" holds for `src/` only).

## [Updated Docs]

- `docs/specs/ROADMAP.md` (#61 struck through). No instruction-file change: the
  invariant "Every surface measures against ONE enemy" already states the rule.
