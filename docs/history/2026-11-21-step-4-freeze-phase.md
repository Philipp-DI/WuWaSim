# 2026-11-21 — Roadmap step 4: freeze phase (#102)

Shipped as two commits by maintainer decision: **4a** (freeze phase, shared
phase sequence, tombstones) and **4b** (skill-key rename + migration, which
closes #73). This file records 4a; 4b appends its own section.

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

---

# Step 4b: skill-key rename (#73)

## In plain terms

Generated skill keys no longer repeat their type: `basic_basic_attack_3` is
now `basic_3`, `heavy_heavy_attack` is `heavy`, `intro_intro_skill_<name>` is
`intro_<name>` and `outro_outro_skill` is `outro`. This matches the convention
the rest of the roster already used. Saved builds and share codes carry the old
names over on load. No sim number changes on any reference rotation or meta team.

## [Files Changed]

- `tools/preprocess/skill-rows.mjs` `generateSkillKey`: a name whose first word is the type's own word drops it, plus a following "Attack"/"Skill" (punctuation allowed: "Heavy Attack: Frostfall").
- `src/core/build-migrations.js`: `SKILL_KEY_RENAMES` (39 strings, 108 keys across 45 resonators) and `migrateSkillKey`. `src/core/build.js` `normalizeBuild` maps `rotation` and `openerRotation` through it.
- Renamed, token-exact: `data/reference-rotations.json` (34), `data/effect-overrides.json` (13), `data/timing-overrides.json` (1), `src/core/rotation-rules.js` (34), 14 test files, comments in `tools/preprocess.mjs`, `tools/extract/build-skill-join.mjs`, `tools/extract/map-timings.mjs`, `.claude/rules/invariants-damage.md`, `docs/TIMING_MODEL.md`. `tests/target-stacks.test.mjs`: one regex.
- Extractor outputs re-run from the current slim export (`G:/Software/fmodel/Output/Exports/Client`): `data/skill-join.json`, `data/actionable-times.json`, `data/forte-data.json`, `data/buff-facts.json`.
- Regenerated: `data/wuwa-data.json`, `data/hit-map.json`, `data/data-version.json`, `data/wuwa-meta.json`.
- `tests/build-migrations.test.mjs`: parts 4–6. `docs/specs/ROADMAP.md`: step 4 status.
- Not renamed: `docs/specs/ROADMAP.md` and `docs/history/` (they quote #73 by its old key).

## [Logic Altered]

- The old→new map was derived, not written by hand. Preprocessing ran into a
  scratch file and every `autoSkillMap` entry was matched across the two by its
  `damageIds`, `supportIds`, `skillType` and `label`. Every resonator kept its
  key count, every entry matched, and each old string maps to exactly one new
  key on every resonator. So one global token map is exact, and the migration
  needs no resonator id. The generator emits no old key any more, so loading
  twice changes nothing.
- **One scope moved, and it is not a rename.** Lucy (1511)'s skill-node
  `multiplierUp` 2.7 ("[SQL] can be consumed for a 270% increase in this
  attack's DMG Multiplier") is name-scoped through the garbage name
  `"in   attack's"`. The binder's loosest match depends on key tokens, so the
  rename dropped `intro_outdated_hallucination` from its ~20-key list. Her
  reference rotation measures identical at chain 0 and 6 (23,314.76 and
  29,497.04), because it never casts that Intro. A user rotation that does
  cast it after the SQL trigger loses a spurious +270%. The scope itself is
  wrong (it misses `heavy_multithreading`, the skill the clause means): filed
  as #123.

## [Verification Method]

- **LOCK A**, checked by applying the token map to HEAD's file and comparing
  bytes (`generatedAt` blanked): `hit-map.json` identical. `wuwa-data.json`
  identical except the one Lucy line above. `data-version.json` changed only
  its content hash.
- **LOCK B**, the same way: `wuwa-meta.json` identical after the rename
  (`engineHash` and `generatedAt` blanked). Every number is the same.
- **Extractors reproduce the renamed files.** `map-timings.mjs`,
  `extract-forte.mjs` and `extract_buff_facts.py` (against the export) wrote
  bytes identical to the token-renamed committed files. `build-skill-join.mjs`
  differs in two inert ways. One row's `keys` sorts differently, because
  `heavy` now sorts before `heavy_full_charge_heavy_attack`; only
  `tests/skill-join.test.mjs` reads the file. And `_doc` names
  `docs/reports/skill-join-report.md`, because the committed file predated
  that path move. The regenerated outputs are kept.
- A second `npm run data` on the final inputs is byte-stable.
- `tests/build-migrations.test.mjs` (79 checks):
  - no dataset key repeats its type;
  - every new key exists;
  - no pre-rename key survives in the dataset, the hit map, the curated files,
    the extractor outputs or `rotation-rules.js`;
  - every reference rotation using a renamed key, saved with the old keys,
    loads to the new rotation and opener and gives the identical sim total at
    chain 6.
- Fingerprint pins: unchanged (516 pass). A fingerprint is `stat|condition`,
  and no skill key enters it.
- `npm run sweep` 0 failed; `npm run lint` 0 errors (5,963 warnings);
  `npm run smoke` PASS; `npm test` 95/95 (run last).

## [Residual Risks]

- Lucy's scope (#123): the one non-rename line. It is measured zero on her
  reference rotation and is a reduction of an inflation elsewhere.
- A skill key held anywhere this session did not search would stay old: a
  user's own exported JSON outside `normalizeBuild`, or an external tool. Every
  in-app load path (`storage.js`, `build-codec.js`) goes through
  `normalizeBuild`.
- Saved builds only migrate when they are loaded, so a build never reopened
  keeps its old keys in localStorage. That is harmless: it migrates on its
  next load.

## [Updated Docs]

- `docs/specs/ROADMAP.md`: step 4 marked done.
- `.claude/rules/invariants-damage.md`, `docs/TIMING_MODEL.md`: key names updated in place (a name, not a rule change).
- Issues filed this session: #121 (Hiyuki Snow Rust slots), #122 (SK stacks not persisted), #123 (Lucy SQL scope).
