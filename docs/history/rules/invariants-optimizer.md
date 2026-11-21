# invariants-optimizer.md — rule history

## Live weights fall back to the KIT, and a stand-in must be INERT

2026-11-21 (roadmap step 3, #101): `kitMeasure` now reads `kitView`, so the kit
base includes the gear's static hit inputs and equals the strip's OVERALL AVG
again (step 2 had moved the strip to `kitView` first). The clause before,
verbatim:

    With an empty or flawed rotation, `live-weights.js` measures the resonator's basic kit — mean expected damage per hit across every curated ability, the OVERALL AVG reading of `strips.js abilityAverages()` — not a curated reference rotation
