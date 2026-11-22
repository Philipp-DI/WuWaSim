# 2026-11-22 — Roadmap step 9: Intro and Outro get Tune Strain (#107)

## In plain terms

A team's Tune Strain chain (a Tune Break on a target carrying Tune Strain -
Shifting, paid out by each responder's Tune Break Boost) amplifies a member's
total damage. Until now only that member's rotation and off-field hits got the
amplify; the Intro and Outro hits re-derived a solo Tune Strain from a one-cast
rotation, found no Tune Break, and applied 0. They now read the team's value.
In the Denia / Luuk Herssen / Lynae S6 test team, Luuk's Intro rises 47 %, his
Outro 54 %, and the team total 0.87 %. No published meta number moves, because
no reference rotation contains a Tune Break.

## Expected change (stated before implementing)

No meta team moves. The team amplify is non-zero only when a member's rotation
contains a Tune Break step (`__tunebreak__`), and none of
`data/reference-rotations.json` does (0 occurrences). Census on the committed
`data/wuwa-meta.json` at 45c18bf: all 345 distinct teams in
`teams.byCharacter`, run as `scoreTeam` runs them (representative builds,
3 passes, derived openers), report 0 Tune Strain stacks and a 0 amplify for
every member. Any LOCK B line other than `generatedAt` / `engineHash` would stop
the step.

## [Files Changed]

- `src/core/team-segment.js`: `TEAM_INPUTS_READ` adds `tuneStrainAmplify` to
  INTRO and OUTRO; the header note on the reproduced gaps now names only
  steps 10 and 16.
- `src/core/team-sim.js`: the Intro and Outro `runSegment` calls pass
  `tuneStrainAmplify`. The four call sites (rotation, off-field, Intro, Outro)
  share one helper, `teamTuneStrainAmplify(sim, resonatorId)`, which carries the
  "TEAM fact, never re-derived" note that sat on the rotation call.
- `tests/team-segment.test.mjs`: the input-table checks match the new table;
  the "unread input does not reach the Outro" check now uses `amplifyContext`
  alone (Tune Strain is read now); new checks that `tuneStrainAmplify` reaches
  the Outro (x1.5 for 0.5, exact, Carlotta) and the Intro.
- `tests/tune-strain.test.mjs`: the team fixture takes a pass count; new checks
  on the #44 fixture at S6, 3 passes: Luuk's amplify is 0.544, each Intro and
  Outro segment takes the team's value (`simResult.tuneStrain === null`), and
  each rises by the #44 measurement within 1 % (Intro 1019/692, Outro
  3833/2482.5).
- `data/wuwa-meta.json`: regenerated (see LOCK B below).
- `docs/specs/ROADMAP.md`: step 9 marked done, team-DPS size recorded.

## [Logic Altered]

`runSegment` copies `teamContext.tuneStrainAmplify` into `simulateRotation`'s
params for Intro and Outro. A non-null `tuneStrainAmplify` skips the solo
`resolveTuneStrain` and pushes the value into the All-DMG amplify bucket
(`sim.js:534-548`), as for the rotation. The Outro has no other amplify, so it
rises by exactly the amplify; the Intro shares the bucket with
`amplifyContext`, so it rises less.

No other input changes for Intro or Outro (the DEF target is step 10, team
buffs step 16).

## Number-change proof

### LOCK B (`npm run meta`)

Within the stated expectation: 2 lines changed, both bookkeeping. 0 teams,
0 characters and 0 sequence evaluations moved.

```
-  "generatedAt": "2026-11-21T21:28:21.963Z",
-  "engineHash": "d29418a353f7087acbd32ab4a140c10cfdf66fea647a420f2236ec4297e7a962",
+  "generatedAt": "2026-11-22T11:12:50.932Z",
+  "engineHash": "d3ca1dddcc2e6fadb3f08a75def4510453d5782dd2c95cb9616089d6ec8ddfdf",
```

`engineHash` moves because `team-sim.js` and `team-segment.js` are engine
files. LOCK A is untouched (no preprocessing or data change).

### Per-resonator before / after

The meta does not exercise the change, so the table is measured on the #44
fixture: Denia / Luuk Herssen / Lynae, `tune_strain` mode, one Tune Break on
Denia, level-90 0 %-RES target, 3 passes (`tests/tune-strain.test.mjs`).
Before = main at 45c18bf, after = this change; damage summed over the 3 passes.

| Chain | Member | Team amplify | Intro | Outro | All segments |
| --- | --- | --- | --- | --- | --- |
| S6 | **Luuk Herssen** | 0.544 | 2,074.7 → 3,056.0 (+47.30 %) | 7,447.5 → 11,499.0 (+54.40 %) | 133,837.0 → 138,869.9 (+3.76 %) |
| S6 | Lynae | 0.144 | 2,262.4 → 2,523.1 (+11.52 %) | 671.0 → 748.2 (+11.52 %) | 80,415.9 → 80,753.8 (+0.42 %) |
| S6 | Denia | 0.144 | 600.2 → 675.3 (+12.52 %) | no Outro row | 373,619.1 → 373,694.2 (+0.02 %) |
| S6 | **Team** | | | | 626,475.1 → 631,921.0 (**+0.87 %**) |
| S0 | Luuk Herssen | 0.172 | 2,074.7 → 2,384.9 (+14.96 %) | 4,137.5 → 4,849.2 (+17.20 %) | 45,491.8 → 46,513.7 (+2.25 %) |
| S0 | Lynae | 0.072 | 1,508.3 → 1,616.9 (+7.20 %) | 447.3 → 479.5 (+7.20 %) | 24,032.2 → 24,173.0 (+0.59 %) |
| S0 | Denia | 0.072 | 591.6 → 628.6 (+6.26 %) | no Outro row | 276,792.5 → 276,829.6 (+0.01 %) |
| S0 | **Team** | | | | 384,919.6 → 386,119.4 (+0.31 %) |

Largest mover: Luuk Herssen at S6, Outro +54.4 % and Intro +47.3 % per cast
(691.6 → 1,018.7 and 2,482.5 → 3,833.0), matching #44 (692 → 1019,
2482.5 → 3833). The S6 team total, +0.87 %, matches #44's Intro (+0.21 %) plus
Outro (+0.66 %) measurements.

## [Verification Method]

- Tests first: the new `team-segment` (4) and `tune-strain` (4) assertions
  failed on 45c18bf and pass after the change.
- Meta census script (scratch, not committed) for the expected-change
  statement; baseline `npm run meta` at 45c18bf reproduced the committed meta
  (only `generatedAt` differed).
- Before/after table: the same fixture run against main (45c18bf) and the
  worktree.
- `npm run sweep`, `npm run lint`, `npm test` (results in the commit message).

## [Residual Risks]

- The size of the change in real play is unmeasured on the meta: no reference
  rotation casts a Tune Break, so the published rankings never exercise it.
- That Intro and Outro hits receive the team's Tune Strain amplify in game
  rests on the kit wording ("total DMG against the target") and on #44/#50's
  decision, not on an in-game measurement.

## [Updated Docs]

- `docs/specs/ROADMAP.md`: step 9 status done; team-DPS size recorded
  (strikethrough on "unmeasured").
- No rules file states the Intro/Outro Tune Strain gap, so none changes.
