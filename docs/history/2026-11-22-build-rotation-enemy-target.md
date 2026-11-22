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
  **Maintainer sign-off (2026-11-22):** keep the measured pins (801,740 →
  708,517); the issue's 747,153 / 660,254 stay unreproduced.
- The issue's second claim ("Lv 100 / 40 % RES: the card stays at 32,325, it
  should be 21,181") **reproduces exactly**. The "card" is the ROTATION card
  on a bare Hiyuki build (`createBuild` + the resolved reference rotation, no
  weapon or echoes): 32,324.66 at the defaults, 21,181.05 at Lv 100 / 40 % RES
  after the fix (32,324.66 before it). Same method as above. It is pinned in
  the test too; both "follows the panel" pins fail when the rotation target is
  forced back to Lv 90 / 10 % RES.

## [Files Changed]

- `src/ui/components/build-editor/rotation.js`: `renderRotation` sims against
  `makeDmgTarget(api.build, api.dmgTarget)`; the `defaultSimTarget` import is gone.
- `src/ui/components/build-editor/bind.js`: `defaultSimTarget` deleted (its only caller was the line above).
- `src/ui/components/build-editor/shared.js`: `makeDmgTarget` comment trimmed to its constraint.
- `tests/build-editor-v2.test.mjs`: new block "#61" — through `renderRotation()`:
  Hiyuki fresh build at the panel defaults (801,740.33) and at Lv 100 / 20 % RES
  (708,517.08); Hiyuki bare build at the defaults (32,324.66) and at Lv 100 /
  40 % RES (21,181.05); relative tolerance 1e-6 (`withinOnePpm`). Plus the
  level-less build edge case (below). The block restores the module-level
  `api`. `wuwa-meta.json` is loaded once at module level (`wuwaMeta`) for it;
  the six older per-block loads are untouched.
- `tools/benchmark-gap.mjs`: `TARGET_APP` (a literal copy of `DEFAULT_TARGET`)
  is replaced by an import of `DEFAULT_TARGET` from `core/target.js`. Output of
  `--app-target` and `--variants` is byte-identical before and after.
- `tools/smoke-browser.mjs`: the build-page smoke now sets the enemy panel to
  Lv 100 / 20 % RES and fails if ROTATION DMG does not move.
- `docs/specs/ROADMAP.md`: #61 struck through under "Before Step 7".

## [Logic Altered]

- One target for the whole build page. `atkLv` is unchanged for every build
  that has a level (`createBuild` always sets one). Edge case: a build with no
  `level` now attacks at the panel's enemy level (`makeTarget`'s fallback)
  instead of the 90 `defaultSimTarget` hard-coded; tested at Lv 100 → 100.
- Visible change: the ROTATION card's total, DPS, donut and line chart now move
  with the enemy panel. At the defaults every number is identical.

## Grep check: no enemy-target literal outside `src/core/target.js`

`grep -rnE "resistances:\s*\{|atkLv:" src` (excluding `src/core/target.js`):
no target literal left in `src/`. Remaining hits are a JSDoc shape
(`formula.js:54`), call arguments (`enemy-status.js`, `team-sim.js`) and
`makeDmgTarget`'s call to `makeTarget`.

Outside `src/`:

- `tools/benchmark-gap.mjs` `TARGET_APP` was a literal copy of `DEFAULT_TARGET`;
  it now imports `DEFAULT_TARGET` (maintainer decision, 2026-11-22).
- Excluded on purpose (maintainer decision, 2026-11-22):
  - `tools/benchmark-gap.mjs` `TARGET_ZERO_RES` — the retired optimizer target
    (0 % RES), kept as a comparison point; it is not the app's enemy.
  - `tools/benchmark-gap.mjs` `TARGET_REFERENCE` — the external reference's own
    stated conditions (Lv 100, 20 % RES on elements 0–6, physical included, D7
    ruling); `makeTarget` cannot express it, since it pins physical RES at 0.
  - The fixture targets in 27 `tests/` files — each test states the enemy its
    expected values were measured against; importing the app default would
    move those pins whenever the default changed.

## [Verification Method]

- TDD: the new test failed on the old code (rotation total stayed 801,740.33 at
  Lv 100 / 20 % RES) and passes after the fix.
- `npm run smoke`: PASS; "ROTATION DMG 801,740 -> 708,517 at enemy Lv 100 / 20% RES".
  With `src/` stashed (old code) the new smoke check fails: "ROTATION DMG stayed at 801,740".
  The enemy values are named once (`HARDER_ENEMY`); the "total shows a digit"
  guard runs before the panel is touched.
- LOCK A / LOCK B: only `generatedAt` changed in `wuwa-data.json` and
  `wuwa-meta.json` (files restored). The worktree first lacked the gitignored
  `data/bullet-timings.json` and `docs/reports/`; with them absent LOCK A dropped
  `chainExtraHits` and LOCK B failed. Both were copied in from the main checkout
  before the clean run.
- `npm run sweep`: 75 imported, 0 failed. `npm run lint`: 0 errors; changed
  files 50 warnings before and after (no new ones).
- `npm test` (last): 96/96 test files passed.

## [Residual Risks]

- The issue's 747,153 / 660,254 remain unreproduced (maintainer accepted the
  measured pins); its 32,325 → 21,181 claim reproduces exactly.
- `TARGET_ZERO_RES`, `TARGET_REFERENCE` and the test fixtures keep their own
  target literals by decision (see the grep check).

## [Updated Docs]

- `docs/specs/ROADMAP.md` (#61 struck through). No instruction-file change: the
  invariant "Every surface measures against ONE enemy" already states the rule.
