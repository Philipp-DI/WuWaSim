# 2026-11-21 — Roadmap step 3: kitMeasure consumes the kit view (#101)

## In plain terms

When a build has no rotation that deals damage, the live substat weights rank
stats against the kit's average damage per hit. That average was still priced
without the weapon's amplify and target effects, so after step 2 it no longer
matched the top strip's OVERALL AVG. It now reads the same `kitView` the strip
reads, so the two are equal again. For Frostburn Hiyuki the base rises 33.1 %;
the ranking order does not change.

## [Files Changed]

- `src/core/live-weights.js`: `kitMeasure` reads `kitView({ build, dataset, target })`; the `effectiveSkillMap`, `resolveTotalStats` and `resolveSkill` imports are gone.
- `tests/live-weights.test.mjs`: kit base equals the `kitView` mean per hit for Carlotta (no rotation), Hiyuki + Frostburn (amplify), Yuanwu + Moongazer's Sigil (DEF ignore) and Hsin + Blooming Jadehaven (RES shred).
- `tests/build-editor-v2.test.mjs`: the existing "kit fallback IS the top strip's OVERALL AVG" identity block also covers the same three geared builds, compared against the real `abilityAverages().overall`.
- `.claude/rules/invariants-optimizer.md`, `docs/history/rules/invariants-optimizer.md` (new), `docs/GLOSSARY.md`, `docs/ARCHITECTURE.md`, `docs/specs/ROADMAP.md`.

## [Logic Altered]

- `kitMeasure`: the source of each ability's `resolved` is `kitView`, which passes the gear's static hit inputs (`amplifyContext`, `targetContext`) to `resolveSkill`. The reduction is the same as before (mean `hit.result.expected` over every hit of every ability with a non-null `resolved`, 0 when there are none or `kitView` returns null), and so is the `{ measure: 'kit', value, hits }` shape.
- The rotation measure, `critCappedShare`, the substat set and the roll values are unchanged.

## [Verification Method]

- Tests first: the 4 new `live-weights` checks and the 3 new `build-editor-v2` checks failed on the old `kitMeasure` (stashed for the run, then restored) and pass with the change.
- **Before/after ranking**, Hiyuki + Frostburn, `createBuild` defaults, empty rotation, `DEFAULT_TARGET`, `statRanges` loaded (scratch probe, not committed):

  | Stat | Before gain | Before norm | After gain | After norm |
  | --- | --- | --- | --- | --- |
  | (base) | 1,586.21 | | 2,110.46 | |
  | ATK% | 115.13 | 100.0 | 153.18 | 100.0 |
  | Liberation DMG | 107.03 | 93.0 | 144.20 | 94.1 |
  | Crit DMG | 83.77 | 72.8 | 111.46 | 72.8 |
  | Crit Rate | 56.15 | 48.8 | 74.71 | 48.8 |
  | Skill DMG | 20.34 | 17.7 | 26.03 | 17.0 |
  | Basic DMG | 15.40 | 13.4 | 19.71 | 12.9 |
  | HP%, DEF%, Heavy DMG, Energy Regen | 0 | 0 | 0 | 0 |

  Size: base +33.1 %; normalized weights move by at most 1.1 points; order unchanged. The after base (2,110.46) is the issue's measured OVERALL AVG (2,110.5).
- **Contradiction with the issue's "before":** the triage ranking lists Crit Rate 52.3 and Crit DMG 39.0 (so Crit Rate above Crit DMG). The probe measures Crit DMG 72.8 and Crit Rate 48.8 on the old code, with the same base (1,586.2) and the same ATK%, Liberation, Skill and Basic values. Hypothesis, unverified: the triage run did not load `data/stat-ranges.json`, so `rollValueOf` used different crit roll sizes. Both are recorded; the table above is the measured one.
- Rotation measure byte-identical: `JSON.stringify(liveSubstatValues(...))` for the 6 `wuwa-meta.json` reference-rotation builds was identical before and after (`cmp`), all measured on `'rotation'`.
- LOCK A and LOCK B: `generatedAt` only (`engineHash` did not move: `live-weights.js` is not in the optimizer's import graph); data files restored with `git checkout`.
- `npm run sweep` (74 imported, 0 failed), `npm run lint` (0 errors; 53 warnings in the changed files before and after), `npm test`.

## [Residual Risks]

- The kit fallback inherits `kitView`'s known deviations: abilities that open their own buff windows are priced cold, and Moongazer's Sigil's DEF ignore is paid twice (#119), so the Yuanwu check pins equality with the strip, not correctness.
- `npm run smoke` not run: no UI file changed; the panel's numbers move only for kit-fallback builds with gear that has static hit inputs.

## [Updated Docs]

- `.claude/rules/invariants-optimizer.md` "Live weights fall back to the KIT": names `kitMeasure` and `kitView` as the shared source; the old clause moved to `docs/history/rules/invariants-optimizer.md`.
- `docs/GLOSSARY.md` **kit view**: lists the live weights' kit fallback as a reader.
- `docs/ARCHITECTURE.md`: `live-weights.js` row names both measures.
- `docs/specs/ROADMAP.md` step 3: measured size (old "Size unmeasured." struck through) and status done.
- `src/core/live-weights.js` `kitMeasure` comment names `kitView`.
