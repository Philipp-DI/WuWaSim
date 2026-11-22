# 2026-11-22 — Status-apply rules: Ciaccona's Green Tonic, Luuk's Aureole (#35)

## In plain terms

Two of the kit-derived "which casts inflict a status" rules were wrong in
opposite directions, and one fix in the derivation corrects both.

- **Ciaccona:** her Liberation cast was credited with the Green Tonic's
  Aero Erosion stack. Only the Tonic inflicts it.
- **Luuk Herssen:** his three Aureole of Execution forms were credited with
  nothing. Each one inflicts 1 Tune Strain - Shifting.

Three general rules in `tools/preprocess/status-apply.mjs` do this, with no
curated rule. Across the roster they change exactly these four key entries and
nothing else.

- **Reference rotations:** Ciaccona's Aero Erosion applications go 6 → 5, and
  Luuk's Tune Strain applications go 9 → 12.
- **Meta:** 3 of 345 teams move, all Ciaccona teams, each about −0.1 %. No Luuk
  team moves, because Tune Strain only gates on presence (whether it is on the
  target), not on how many times it was applied.

## Expected change (stated before implementing)

- Ciaccona's teams go down: one fewer Aero Erosion application per Liberation.
- Luuk is unchanged. Tune Strain - Shifting has no decay and no per-stack
  effect (`src/core/enemy-status.js:71`). The Tune Strain chain reads only
  whether he inflicts it (`statusesInflictedBy(...).has('tune_strain')`, in
  `src/core/sim.js:539-540` and `src/core/team-sim.js:278`), never how many
  applications he makes.

The issue's original "Luuk teams up" expectation was revised to this before the
change was implemented. Any other movement would have stopped the fix.

## Findings, and the method behind each

The findings come from three independent runs:

- one `research` agent, which traced the derivation, prototyped the rules and
  checked them roster-wide;
- one `verifier` agent working from kit text;
- one `verifier` agent working from game data.

All three agree on both keys. The research findings are posted on #35.

| Finding | Method | Evidence |
| --- | --- | --- |
| Only `liberation_symphonic_poem_tonic` inflicts Ciaccona's Green Tonic Aero Erosion: 1 stack, no ICD | Kit text | The Liberation lead says "dealing Aero DMG once … entering [Recital]", with no infliction. `## Symphonic Poem: Tonic` says "Green Tonic: … inflict a stack of [Aero Erosion]" (`data/wuwa-data.json`, the 1407 Liberation desc) |
| Game data cannot pick the key | Game tables | One applier buff for her, `14076660002`, at 1 stack (`data/status-appliers.json`). It is shared by every cast that inflicts, so it bounds the count but not the cast. Skill `1003403` holds both damage ids, and its `BuffList` is empty (`data/bindata/skill.json`) |
| Why both keys were listed | Trace of the running code | `splitSections` drops the text before the first `##` heading. With no move bucket for `liberation`, the cast key's tokens {improvised, symphonic, poem} score 2 against "Symphonic Poem: Tonic", so the picker hands it that section (`src/ui/tip-format.js`) |
| All three Aureole of Execution forms inflict 1 Tune Strain - Shifting, 25s, no ICD | Kit text | `## Aureole of Execution`: "…replaces [Resonance Skill] with [Aureole of Execution], which deals Basic Attack DMG and inflicts [Tune Strain - Shifting] on the target hit for 25s." The clause is in the Resonance Skill desc, not the Basic Attack desc as the issue said |
| The forms are the "Basic Attack DMG" the clause describes | Game tables | The form hits `151010401`, `151020401` and `151030402` are damage Type 0 (basic), under Resonance Skill row `1004702`. There is no Tune Strain applier table: the extractor reads only the six elemental statuses |
| Why the Aureole keys were missed | Trace of the running code | Two gates block the clause. First, each form key reads only `## Aureole of Execution: <Form>`, and no key reads the family section. Second, even with the family section read, `stagesInClause` gates on the "Stage 4" and "Stage 3" of the trigger casts named in the clause, and the form keys have no stage index |

## [Files Changed]

- `tools/preprocess/status-apply.mjs`: three new gates and helpers, described
  under Logic Altered. `deriveStatusApplyRules` is split into
  `collectClauses`, `clauseReachesKey` and the loop that remains; its
  complexity falls from 17 to 14. The docblock now describes three gates.
- `tests/status-apply.test.mjs`: new tests, which failed on cb25894 (9
  failures) and pass after the change:
  - Ciaccona's Green Tonic rule names exactly the Tonic key, and her
    Liberation cast inflicts nothing.
  - All three Aureole forms take 1 stack, with no ICD, from the family clause,
    and Golden Impale and Ichor Deposit take none.
  - Synthetic kits pin each rule on its own, including Lucilla's repeated
    clause shape.
  - The reference-rotation application counts: 5 for Ciaccona, 12 for Luuk.
- `data/wuwa-data.json`, `data/data-version.json`: regenerated (LOCK A).
- `data/wuwa-meta.json`: regenerated (LOCK B).
- `.claude/rules/invariants-status.md`: the "A status application is a NAMED
  cast" row now states the three gates and the family-section rule.
- `docs/history/rules/invariants-status.md` (new): the row's previous text,
  verbatim.
- `docs/specs/ROADMAP.md`: the #35 line in §5 is struck.

## [Logic Altered]

1. **Heading gate.** Some clauses are held by several keys. Such a clause now
   attaches only to the keys that carry every distinctive word of a heading it
   sits under, but only when at least one holder carries them. For a `P: C`
   heading, the words of `C` are enough.
   - Every heading a clause appears under is kept, not just the first.
     Lucilla's `## Clip It` and `## Clip It: Hard Cut` repeat one clause, and
     each of her intros carries a different one of the two headings.
2. **Family sections.** A key whose own section is `## P: C` also reads the
   clauses of `## P`.
3. **Trigger stages do not gate.** Once a clause's named subjects are resolved,
   stage numbers inside any other bracketed name are ignored by the stage gate.
   A stage inside the subject's own bracket still gates, for example
   "[Basic Attack Stage 4] inflicts …".

The roster-wide diff of `statusApplyRules` against the shipped table has
exactly 4 rows:

- −1407 `liberation_improvised_symphonic_poem_skill`
- +1510 `skill_aureole_of_execution_ring`
- +1510 `skill_aureole_of_execution_breach`
- +1510 `skill_aureole_of_execution_glare`

## Number-change proof

### LOCK A (`npm run data`)

Baseline: on cb25894 with no code change, only the `generatedAt` lines changed (the baseline was not re-run on 70c68fd, which changes no preprocessing). After rebasing onto 70c68fd, the change gives the same diff.
After the change, `data/wuwa-data.json` has these differences:

```
@@ statusApplyRules["1407"], Green Tonic rule
-          "liberation_improvised_symphonic_poem_skill",
@@ statusApplyRules["1510"]
+      { "status": "tune_strain", "stacks": 1, "icdSeconds": 0,
+        "keys": ["skill_aureole_of_execution_ring", "skill_aureole_of_execution_breach",
+                 "skill_aureole_of_execution_glare"],
+        "derivedFrom": "Casting [Basic Attack Stage 4] or [Mid-air Attack Stage 3] replaces [Resonance Skill] with [Aureole of Execution], which deals Basic Attack DMG and inflicts [Tune Strain - Shifting] on the target hit for 25s." },
```

`data/data-version.json` changes only its `data` hash and `generatedAt`.
Re-running the data step after the complexity refactor gave a file identical
apart from `generatedAt`.

### LOCK B (`npm run meta`)

50 lines changed: `generatedAt`, `engineHash` (because `wuwa-data.json` is an
engine data file), and the rows of three teams. The check against main's meta
(70c68fd, after rebasing; the same result as against cb25894) found:

- 3 of 345 distinct teams moved;
- 0 changes in rank order;
- 0 `characters` entries moved;
- 0 `sequenceEval` entries moved.

None of the 8 Luuk teams moved.

| Team | Team DPS before → after | Ciaccona DPS before → after | Others |
| --- | --- | --- | --- |
| Rover: Aero / Ciaccona / Augusta | 19,538 → 19,516 (**−0.11 %**) | 6,815 → 6,793 | unchanged |
| Rover: Aero / Ciaccona / Calcharo | 22,311 → 22,289 (−0.10 %) | 6,655 → 6,634 | unchanged |
| Rover: Aero / Ciaccona / Lucy | 23,366 → 23,345 (−0.09 %) | 5,948 → 5,928 | unchanged |

The largest mover is Rover: Aero / Ciaccona / Augusta at −0.11 %. Two team
`score` values also drop, from 0.742 to 0.741.

The other 5 Ciaccona teams do not move. A likely cause, not yet checked: in
those teams Rover: Aero already holds Aero Erosion at its cap of 3 stacks when
Ciaccona's Liberation lands, so one fewer application changes nothing.

### Applications on the reference rotations

Measured with `simulateRotation` and `applicationsFromSteps`, chain 0, on a bare
build:

| Resonator | Before | After | Which casts |
| --- | --- | --- | --- |
| Ciaccona (1407) | 6 Aero Erosion | 5 | intro, `basic_4` ×2, `skill`, Downbeat Notes. The Liberation cast no longer inflicts |
| Luuk Herssen (1510) | 9 Tune Strain | 12 | +1 each for Ring, Breach and Glare |

## [Verification Method]

- **Tests first.** The new `status-apply` tests failed on cb25894 (61 passed,
  9 failed) and pass after the change (70 passed).
- **Roster-wide check.** Before and after the change, `buildStatusApplyRules`
  was re-run over every resonator, with only the four intended rows differing.
  Unchanged code reproduced the shipped table.
- **Locks.** LOCK A and LOCK B were run as above, and the meta diff was checked
  by a scratch script, not committed.
- **Effect slots.** `tests/effect-slot-fingerprint.test.mjs` passes: no pin
  changed, so nothing was re-pinned.
- **Checks.** `npm run sweep`, `npm run lint` and `npm test` were run; the
  results are in the commit message.

## [Residual Risks]

- **No game table to check against.** Both key decisions rest on the kit text.
  The game's applier table cannot name casts, and it has no Tune Strain entry at
  all.
- **Few resonators exercise the new rules.** Only 7 resonators derive rules
  today, and the census can only show that those 7 are unaffected. A future kit
  with a `P: C` heading, or a stage inside a trigger bracket, will go through
  the new rules untested.
- **Ciaccona now under-applies.** Her Recital Tonics are not modelled
  anywhere. The Tonic key is not in her reference rotation, and there is no
  off-field Tonic. After this fix her Liberation phase inflicts 0 Aero Erosion,
  where the game generates at least one green Tonic on switch-out. This is to
  be filed as its own issue.
- **Luuk's mid-air rule probably over-applies (hypothesis, unverified).** The
  rule credits `midair_mid_air_attack_1`, both Dissection stages and Stage 4,
  but the kit reads as Resection-only. It does not change DPS today, because
  Tune Strain only gates on presence. This is to be filed as its own issue.

## [Updated Docs]

- `.claude/rules/invariants-status.md`: the rule row is rewritten, and its
  previous text has moved verbatim to `docs/history/rules/invariants-status.md`
  (new).
- `docs/specs/ROADMAP.md` §5: #35 is struck and marked done.
- The `tools/preprocess/status-apply.mjs` docblock now describes three gates
  and the family-section rule.
