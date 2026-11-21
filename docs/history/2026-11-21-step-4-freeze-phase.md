# 2026-11-21 — Roadmap step 4: freeze phase (#102)

Shipped as two commits by maintainer decision: **4a** (freeze phase, shared
phase sequence, tombstones) and **4b** (skill-key rename + migration, closes
#73). This file records 4a; 4b appends its own section.

## In plain terms

Effect slots now get their final addresses at one named point in the data
build, and nothing after that point may add or remove an effect: it throws. An
effect switched off by a curated override now leaves an empty placeholder (a
**tombstone**) instead of disappearing, so the slots after it keep their keys.
The fingerprint test and the data build now run the same code, so reordering a
pass fails `npm test` at once instead of only after a data regen. No sim number
changes.

## Maintainer decisions (2026-11-21)

- Skill-key scheme for 4b: match the existing convention (`basic_3`, `heavy`,
  `intro_<name>`, `outro`).
- Extractor outputs in 4b: the current slim export is up to date with live; a
  full export can be provided if needed.
- Tombstones for **post-freeze removals only** (the override suppressions).
  The pre-freeze drops (`bindSkillScopes`' unscopable effects, unscoped
  skill-node `multiplierUp`) stay plain drops: they belong to the
  count-changing phase, and the fingerprint test guards them.
- Two commits.

## [Files Changed]

- `tools/preprocess/effect-freeze.mjs` (new): `freezeEffectSlots(resonators) -> FrozenEffectTable`, `requireFrozenTable`, `assertSlotsUnchanged` (names the resonator and node in the error).
- `tools/preprocess/effect-phases.mjs` (new): `runEffectPhases(resonators, { autoSkillMap, buffFacts }, { until })`. Phase 1 (count-changing): `applyBuffFacts`, `bindSkillScopes`, the state-gated skill-node scope, the unscoped skill-node `multiplierUp` drop (the last two moved out of `main()` verbatim). Then the freeze. Phase 2: `applyResonanceModesAndOverrides(frozen)`, `markSupersededInherents`, `assertSlotsUnchanged`.
- `tools/preprocess.mjs`: `main()` calls `runEffectPhases` once instead of the inline passes; `assertSlotsUnchanged` again just before the dataset is assembled.
- `tools/preprocess/effects.mjs`: `applyResonanceModesAndOverrides` takes the frozen table and refuses anything else.
- `tools/effect-overrides.js`: `applyEffectOverrides(frozen, overrides)`. `suppress` writes `{ tombstone: true }` into the slot. The `add` branch (a key past the node's end; 0 uses) is gone: it is now `bad`, because it would change the count after the freeze.
- `tools/effect-slot-pins.mjs`: the replay calls `runEffectPhases` (`until: 'freeze'` for override-target pins, to the end for the dataset comparison) instead of its own copy of the order. A tombstone pins as `tombstone`.
- `src/core/buffs.js` `unlockedEffects`, `tools/effect-audit.js` `iterResonatorEffects`: skip tombstones, keeping the index.
- `src/core/build-migrations.js` (new) + `src/core/build.js` `normalizeEffectStacks`: saved `effectStacks` keys moved by the tombstones are carried to their new slot.
- `tests/effect-freeze.test.mjs` (new), `tests/build-migrations.test.mjs` (new), `tests/effect-overrides.test.mjs` (tombstone + frozen-table semantics).
- `data/effect-overrides.json`: `deferred.1108.IH0.0` → `IH0.3`. The `deferred` map is keyed by SHIPPED slots (the audit reads the dataset), so it moves with the shift. Found by `tests/audit-effects.test.mjs` failing after the regen.
- `tests/fixtures/effect-slot-pins.json`: re-pinned (below).
- `data/wuwa-data.json`, `data/data-version.json`, `data/wuwa-meta.json`: regenerated.
- `CLAUDE.md`, `docs/history/rules/CLAUDE.md.md`, `docs/GLOSSARY.md`, `.claude/rules/invariants-effects.md` (`paths`).

## [Logic Altered]

- **The one-time slot shift.** The 6 override suppressions are now tombstones:
  Hiyuki (1108) IH0.0, IH0.1, IH0.2; Aemeath (1210) IH1.1, IH1.3; Phrolova
  (1608) S3.1. Keys that moved: **1108 `IH0.0` → `IH0.3`** (Snow Rust 3-stack
  amplify) and **1210 `IH1.1` → `IH1.2`** (Fusion Burst Crit DMG). Every
  other persisted key is unchanged. No override key moved: overrides read the
  pre-override slots, which did not change.
- **Saved builds.** `migrateEffectSlotKey` maps those two keys on load. Every
  "from" key is now a tombstone (no effect to stack), so the map is idempotent
  without a version stamp. That matters because share codes (`build-codec.js`)
  carry no version. `BUILD_VERSION` is unchanged.
- **Shipped-slot readers.** Two readers address shipped slots: saved
  `effectStacks` and `effect-overrides.json` `deferred`. Both moved. Override
  keys address pre-override slots and did not move.

## [Verification Method]

- **LOCK A:** `wuwa-data.json` gained exactly 6 `{ "tombstone": true }`
  entries, plus `generatedAt`. Nothing else changed.
- **LOCK B:** on the final tree, only `generatedAt` and `engineHash` changed.
  Every number is identical.
- **Re-pin diff** (`node tools/effect-slot-pins.mjs --write`): 1108 IH0.0–0.2
  and 1210 IH1.1, IH1.3 and 1608 S3.1 became `tombstone`; 1108 IH0.3 and 1210
  IH1.2 hold the fingerprints IH0.0 and IH1.1 held before (`c9644d99d7`,
  `fc1d83eb9e`). Override-target pins: no change.
- **Counterfactual, no regen:** swapping `applyBuffFacts` and `bindSkillScopes`
  inside `runEffectPhases` failed `tests/effect-slot-fingerprint.test.mjs`
  check 3 (20+ resonators listed). The file was restored from a byte copy
  (`diff -q` clean), and the test is green again.
- **Before the regen**, the same check failed on Hiyuki, Aemeath and Phrolova
  alone, which were exactly the tombstoned resonators.
- `tests/effect-freeze.test.mjs`: a dropped chain effect, an added inherent and
  a removed skill node after the freeze each throw, naming the resonator and
  slot. Both `main()` and the pin tool call `runEffectPhases` exactly once and
  no effect pass directly. The dataset's tombstones equal the suppressions.
- `tests/build-migrations.test.mjs`: the "from" keys are tombstones; the "to"
  keys hold the clauses the old keys held (cross-checked against the HEAD pins);
  old keys load as new; loading twice changes nothing; old- and new-key builds
  give the same sim totals.
- `npm run sweep`: 0 failed. `npm run lint`: 0 errors, 5,964 warnings (was
  5,970). `npm run smoke`: PASS (the build page loads Hiyuki). `npm test`: 95/95
  (run last, after both regens).

## [Residual Risks]

- **Neither moved slot is stackable**, so no saved build could hold a stack
  count on them, and the sim-total check passes trivially. The clause check is
  what confirms the mapping is right.
- **`SK` stacks are never persisted** (found, not fixed). `normalizeEffectStacks`
  accepts only `S…`/`IH…` keys (`EFFECT_SLOT_KEY_RE`), so a user's stack count
  on a skill-node effect is dropped on load. This is pre-existing and out of
  this step's scope. The freeze still covers `SK` counts.
- A tombstone is visible to any FUTURE reader that walks `effects` directly
  instead of through `unlockedEffects`/`iterResonatorEffects`. Today only
  preprocessing passes do, and they see tombstones only after the freeze (mode
  tagging and supersession read `condition`, which a tombstone lacks).
- **Finding, pre-existing, not fixed (it changes numbers):** Hiyuki's curated
  notes disagree with her slots. `overrides.1108.IH0.2` says it suppresses the
  "Snow Rust 3-stack tier", and `deferred.1108` says that tier is "Already
  SUPPRESSED … must never be applied twice". The replay at the freeze shows
  IH0.2 is the **2-stack** `multiplierUp` 1.02 ("each time she applies Glacio
  Chafe …"), while the 3-stack Glacio Bite amplify 0.3 is IH0.3 and ships
  **live**. `DISTINCT_APPLICATOR_TIERS[1108]` (conditional-buffs.js) also pays a
  3-stack amplify 0.3, so the tier may be paid twice and the 2-stack effect
  suppressed by mistake. The slot most likely shifted when the 2026-08-07
  buff-coverage pass parsed a new effect, which is the bug class this step
  closes. Step 4 preserves today's behaviour exactly; this needs its own
  issue and a measurement.
- An override `add` is no longer possible. None exist. A missed effect now
  belongs in the count-changing phase.

## [Updated Docs]

- `CLAUDE.md`: invariant "Effect-slot keys are FROZEN before anything reads
  them" rewritten to describe the phase. The old text is verbatim in
  `docs/history/rules/CLAUDE.md.md`.
- `docs/GLOSSARY.md`: **tombstone** implemented; the slot-key entry names the freeze.
- `.claude/rules/invariants-effects.md`: `paths` gains the new modules and tests.
