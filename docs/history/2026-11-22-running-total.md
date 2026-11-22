# 2026-11-22 — Build page: "Running total" includes conditional windows (#87)

In plain terms: the build page prints `Step DMG … · Running total …` for every
rotation step. Step DMG included the conditional buff windows (sonata auras,
external/team windows), but the running total was the sum from before those
windows were applied. So with a +10 % window the running total came out about
10 % low. It is now the running sum of the step damage the page shows, and the
last step's running total equals the rotation's skill damage.

## What the issue said vs. what the code says

- **The named example is Encore, not Mortefi.** The #46 probe ran
  `['intro', 'skill_flaming_woolies_damage']`. Flaming Woolies is Encore's
  Resonance Skill (resonator 1203): the key exists only in
  `autoSkillMap['1203']`, and on Mortefi (1204) that rotation resolves to an
  unknown-key step with 0 damage. On Encore (`createBuild`, target Lv 90 /
  ATK Lv 90 / no RES, one external +10 % amplify window over both steps) the
  issue's numbers reproduce exactly: running total after Flaming Woolies
  **2,217.73 before, 2,439.51 after** (intro 543.20 → 597.52). The test pins
  the example on Encore. Method: direct core `simulateRotation`.
- **"The last step's value equals `totals.damage`"** holds only when the
  rotation dealt no status damage. `totals.damage` = skill damage + negative
  status damage (`soloStatusDamage`, which is deliberately not folded into any
  step). Steps can only add up to `totals.skillDamage`, so the test asserts
  `last == totals.skillDamage` always, and `last == totals.damage` whenever
  `totals.statusDamage === 0`. Flagged for the maintainer; the code was not
  changed to fold status damage into a step (out of scope: "any change to step
  damage or totals").

## [Files Changed]

- `src/core/sim.js` (`simulateRotation`): the pre-window running total is
  gone. `let cumulative` and its four `cumulative += …` lines in the step loop,
  and the five `cumulativeDamage: cumulative` fields on the step objects (Tune
  Break, Echo without echo, Echo, unknown key, normal skill), are removed. The
  recompute loop after `applyBuffsToSteps` now declares `cumulative` and writes
  `step.cumulativeDamage = cumulative` for every step.
- `tests/running-total.test.mjs` (new): (1) the Encore example (2,439.51);
  (2) every rotation in `data/reference-rotations.json` on a `createBuild`
  build at `DEFAULT_TARGET`, with and without a +10 % amplify window — each
  step's `cumulativeDamage` is the running sum of `stepDamage`, last ==
  `totals.skillDamage` (and `totals.damage` with no status damage); (3) a Tune
  Break resonator's rotation with an unknown key, an Echo step with no echo
  and a Tune Break step, same assertions.
- `docs/specs/ROADMAP.md`: #87 struck through under "Before Step 7".

## [Logic Altered]

- One owner for the running total: the post-window loop that already owned
  `totals.damage`/`skillDamage`. `stepDamage`, `totals` and DPS are unchanged
  (the recompute loop's sums are the same expressions as before).
- Visible change: the build page's "Running total" on a step covered by a
  conditional window (and every step after it). Measured: Encore example above,
  +10.00 % at the second step (2,439.51 / 2,217.73). Nothing else reads `cumulativeDamage`
  (`grep -rn cumulativeDamage src`: `sim.js`, `types.js` JSDoc, and
  `build-editor/rotation.js:285`). Team-sim step copies keep each segment's own
  running total, as before.

## [Verification Method]

- TDD: `node tests/running-total.test.mjs` on the old code: 160 passed, 162
  failed (the Encore pin "got 2217.73", every windowed reference rotation, the
  missing-data rotation). After the fix: 322 passed, 0 failed. Without a window
  the default reference builds already passed: no default build carries a
  window, which is why the bug only showed with gear or a team.
- LOCK A (`npm run data`): only `generatedAt` in `wuwa-data.json` and
  `data-version.json` (restored). LOCK B (`npm run meta`): only `generatedAt`
  and `engineHash` (d29418a3… → 541d3804…) in `wuwa-meta.json`, plus the
  `meta` hash in `data-version.json`; committed, because `sim.js` is in the
  engine graph. No number moved. The worktree lacked the gitignored `data/bullet-timings.json`
  and `docs/reports/`; both were copied in from the main checkout first, as in
  the #61 session.
- `npm run sweep`: 75 imported, 0 failed. `npm run lint`: 0 errors (1476
  warnings; `sim.js` 5 warnings before and after). `npm run smoke`: PASS.
  `npm test` (last): 97/97 test files passed.

## [Residual Risks]

- `totals.damage` vs. last-step running total differ by the status damage on
  rotations that apply a negative status; this is the existing split (status
  damage has no step), now stated in the test rather than assumed away.
- The per-row `resolved.hits[].result` values (the build page's "Hit
  breakdown", `live-weights.js`) still hold pre-window numbers (#46 claim 2);
  not in #87's scope.
- `totalCrit`/`totalNonCrit` are still summed in the step loop and then
  re-summed after the windows; the first sum is dead but harmless (it never
  reaches a step). Left alone to keep this change to the running total.

## [Updated Docs]

- `docs/specs/ROADMAP.md` (#87 struck through). No instruction-file change:
  no rule states the running total's source.
