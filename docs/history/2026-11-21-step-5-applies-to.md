# 2026-11-21 — Roadmap step 5: one recipient verdict per effect (#103)

In plain terms: whether a kit effect buffs its own wielder is now decided once,
when the data is built, and every engine consumer reads that one answer.
Before, only the per-hit resolver checked it, and the team-wide lanes and the
stack-stepper list never did.

## What the issue said vs. what the code says

- The issue counted **four** skip markers (`buffs.js:313, 322, 447, 455`). Two
  of them (`replacedByChain`, `supersededByChain`) depend on the build's
  sequence level: Aemeath's "Between the Stars" applies at S0–S2 and must not
  at S3+, and Luuk Herssen's IH1.0 stops at S2. One dataset serves every
  sequence level, so no build-time verdict can hold them. They already sit in
  `unlockedEffects`, which all six consumers go through. Maintainer decision:
  leave them there.
- Every `afflictionCritRate` / `afflictionCritDmg` effect (Aemeath S6.1–6.4,
  Hsin S6.1–6.2) also carries `statusGrant`. A boolean "not the wielder's"
  filter in `unlockedEffects` would have zeroed their fixed status crit
  (x2.4 → x1 for an S6 Aemeath). Maintainer decision: a recipient **lane**
  (`appliesTo: 'incoming' | 'status'`, absent = wielder) instead of the
  `appliesToWielder` boolean the spec named. `afflictionCritMultiplier` asks
  for the `'status'` lane.

## [Files Changed]

- `tools/preprocess/effects.mjs`: stamps `appliesTo` beside `recipient` / `statusGrant`.
- `src/core/buffs.js`: `unlockedEffects(build, resonator, appliesTo = 'wielder')`
  filters by lane; the two skips in `resolveChainInherentContext` are removed.
- `src/core/enemy-status.js`: `afflictionCritMultiplier` reads the `'status'` lane.
- `tests/applies-to.test.mjs` (new), `tests/incoming-recipient.test.mjs`,
  `tests/status-grant.test.mjs`: the skip assertions now go through `unlockedEffects`.
- `tests/resonance-mode.test.mjs`, `tests/rotation-state.test.mjs`: retargeted
  (maintainer decision). They read status-lane effects through wielder-lane
  outputs. resonance-mode now checks the per-mode copies through the status lane
  and `afflictionCritMultiplier` (x2.4 per mode, x1 with no mode). rotation-state
  checks Lucilla's real Clear As Day timing and 30s grace on `steps[i].states`.
  Its mode-gate assertion became a data check (S2.0 carries
  `mode: 'glacio_chafe'` in the status lane), because no consumer of that lane
  reads the gate yet, plus a new assertion that the grant is no wielder buff label.
- `data/wuwa-data.json`, `data/data-version.json`, `data/wuwa-meta.json`: regenerated.
- Docs: `.claude/rules/invariants-effects.md` (two rows),
  `docs/history/rules/invariants-effects.md`, `docs/specs/ROADMAP.md`, `docs/GLOSSARY.md`.

## [Logic Altered]

- Six consumers of `unlockedEffects` (per-step resolver in `sim.js`,
  `collectActiveEffects`, `underivableStacks`, `teamWideContribution`,
  `teamWideWindowSpecs`, `afflictionCritMultiplier`) now see one lane each.
  The wielder lane excludes 3 incoming and 10 status effects.
- Visible changes (labels only, no number): Suoming's two incoming grants
  (S2.1, IH1.0) no longer show a stack stepper on the build page, which did
  nothing for her. The per-step buff labels (`activeBuffNames`, the team page's
  "Buffs:" line) no longer list effects that never paid the wielder: Lucilla
  S2.0, Aemeath S2.2/S6.1–6.4, Denia S6.2, Hsin S6.1–6.2, Cartethyia SK0.0 and
  Lynae S2.1. "Zero-diff" holds for every number, not for these labels.
- No marked effect is team-wide (census of all 13), so no team number moves.

## [Verification Method]

- TDD: `tests/applies-to.test.mjs` failed 9/16 before the change and passes 16/16 after.
- `afflictionCritMultiplier` probe before and after: S6 Aemeath x2.4 in both modes,
  S6 Hsin x2.04 (Electro Flare), every S0 x1, unchanged.
- LOCK A: exactly 13 added `"appliesTo"` lines (3 `incoming`, 10 `status`)
  plus `generatedAt`. LOCK B: only `generatedAt` and `engineHash`.
- The rewritten marker tests keep their assertion counts (22 and 28); the
  retargeted ones grew (resonance-mode 27 → 30, rotation-state 93 → 94).
- `npm run sweep`, `npm run lint` (0 errors; per changed file, no warning
  beyond HEAD's, checked by diffing ESLint messages against `git show HEAD:`),
  `npm run smoke` PASS, `npm test` 96/96.

## [Residual Risks]

- `appliesTo` is derived from `recipient` / `statusGrant`, so three fields carry
  one fact; `tests/applies-to.test.mjs` asserts they agree on every effect.
- A future effect source that bypasses `effects.mjs` `push` (none today) would
  need to stamp `appliesTo` itself.
- Lucilla S2.0's mode gate has no end-to-end test until a status-lane consumer
  reads it; today only its data shape is asserted.
- The status lane still has no amplify producer (Lucilla S2.0 and Cartethyia
  SK0.0 stay unpaid). That's unchanged, and the lane is where it would go.

## [Updated Docs]

ROADMAP step 5 (goal corrected with strikethrough, status done), the glossary
term "recipient lane", and the two invariant rows with their superseded text in
`docs/history/rules/invariants-effects.md`.
