# 2026-11-22 — Roadmap step 17: shared gauge walk (#115)

## In plain terms

The rotation checker (the warnings on the build page, the team page, the
optimizer's anchor gate and the benchmark) now counts gauges with the same
inputs the sim uses. Both take their gauge levels from one function, so they
cannot disagree. Before this, Denia at S3 held 5 Dark Cores in the sim but 2–3
in the checker (#45). No rotation's verdict changes: the warnings and the
"why is this legal" chips are identical on all 392 reference-rotation × chain
pairs (S0–S6; the 336 S1–S6 pairs from #45 included). The generated data is
unchanged.

## [Files Changed]

- `src/core/sim.js`: new exported `rotationWalkSetup` (plus the private
  `liberationCostOf`). `simulateRotation` reads its walk inputs from it, and the
  sim result now carries `resourceLevels`.
- `src/core/rotation-check.js` (new): `checkRotation({ build, dataset, rotation?,
  skillMap?, timingMode? })` is the one checker entry point. It returns
  `{ warnings, chips, resources }`.
- `src/core/rotation-graph.js`: `analyzeRotation` takes `opts.resources` (the
  gauge timeline) in place of `opts.resourceDefs`, and no longer walks gauges
  itself.
- `src/core/rotation-resources.js`: two comments made true (module header,
  `gaugeClock`).
- `src/ui/components/build-editor/rotation.js`,
  `src/ui/components/team-editor-v2.js`, `tools/optimize/reference-build.js`,
  `tools/benchmark-gap.mjs`: call `checkRotation` with the build the sim runs.
- `tests/shared-gauge-walk.test.mjs` (new); `tests/stage-grants.test.mjs`
  (passes `resources` instead of `resourceDefs`).
- Docs: `docs/ARCHITECTURE.md`, `docs/specs/ROADMAP.md`,
  `.claude/rules/invariants-resources.md`,
  `docs/history/rules/invariants-resources.md`.

## [Logic Altered]

- **One setup, two readers.** `rotationWalkSetup` builds the following, in this
  order: the chain-resolved rotation (`resolveChainLockedRotation`), the step
  clock (`computeStepTimes`), the state timeline, the chain-resolved gauge
  definitions (`resourceDefsForResonator(id, dataset, build.chain)`), the gauge
  context (`stepTimes`, `activeStates`, `tickPhases`), and
  `resourceLevels = computeResourceTimeline(...)`. The sim and `checkRotation`
  both read `resourceLevels` from it. The "can never disagree" claim now lives
  in its docstring, and it holds by construction.
- **Callers.**
  - The build editor passes `simBuild()`, the same build its sim runs.
  - The team editor passes the member's build and `api.timingMode`. Before, it
    used S0 definitions.
  - The benchmark passes the S0 `memberBuild` it sims with.
  - The optimizer's `rotationWarnings` checks the one reference rotation at
    every sequence level 0..6 that `referenceBuild` sims. It returns the
    warnings of the first level that has any. Before, it checked at S0 only.
- `computeResourceTimeline(rotation, defs, startLevels, context)` is unchanged.
- The checker's own state timeline still runs without step times. That is out
  of scope here: the issue covers gauges only.

## [Verification Method]

- **Test first.** `tests/shared-gauge-walk.test.mjs` failed against a
  `checkRotation` that used the old inputs (S0 definitions, no context):
  `Denia S3: checker [2,3,3,3,3,3,3,3,3,3,0,0], sim [5,5,5,5,5,5,5,5,5,5,0,0]`.
  Denia S3–S6 failed, 5 failures in all. After the change it passes 396/396:
  - Denia S3 opens on 5 Dark Cores in the sim, and the checker matches.
  - On every reference rotation and opener at S0–S6 (392 pairs), the checker's
    level for every gauge at every step equals the sim's `resourceLevels`.
- **Warnings and chips unchanged.** A scratch census ran `analyzeRotation` on
  all 392 pairs before the change (chain-resolved definitions, no context) and
  after it (`rotationWalkSetup` levels). Warnings: 0 before, 0 after. All 469
  chips are identical, so 0 pairs differ. `synthesizeReferenceRotation` is
  identical for all 60 resonators. `node tools/benchmark-gap.mjs` output is
  byte-identical before and after (stash comparison).
- **LOCK A.** `npm run data` differs only in `generatedAt` (wuwa-data.json,
  data-version.json). The worktree lacks the gitignored
  `data/bullet-timings.json`, which drops `chainExtraHits` at HEAD too. It was
  copied in from the main checkout for the run, then removed.
- **LOCK B.** `npm run meta`: `wuwa-meta.json` differs only in `engineHash`
  (b7c5dd16… → ef9d733d…, rebased on cb25894) and `generatedAt`; `data-version.json` differs only
  in its `meta` manifest hash. The regenerated meta is committed, so
  `meta-schema`'s engineHash check passes. The worktree needed an empty
  gitignored `docs/reports/` for the validation report write.
- `npm run sweep`, `npm run lint` (0 errors; no new warnings in changed files),
  `npm run smoke`, then `npm test` last.

## [Residual Risks]

- The team editor checks the first-pass sequence (Intro + rotation) as a single
  walk. The team sim runs the Intro as its own segment and carries levels and
  tick phase across, so a clock-filled gauge could differ there by how the
  segment clocks join. No legality rule reads such a gauge today.
- The checker's state timeline still has no step times, so a 'seconds' state
  never expires during a check. This is unchanged and out of scope.
- The optimizer now rejects a reference rotation that is illegal at any
  sequence level 0..6 (before: S0 only). This is zero-diff today, but stricter
  for future gauge-gated rules.

## [Updated Docs]

- `docs/specs/ROADMAP.md`: step 17 marked done.
- `docs/ARCHITECTURE.md`: `rotation-check.js` row added.
- `.claude/rules/invariants-resources.md`: the tick rule no longer says the
  checker runs an inert clock. The superseded sentence moved to
  `docs/history/rules/invariants-resources.md`.
