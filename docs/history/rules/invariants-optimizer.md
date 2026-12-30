# invariants-optimizer.md — rule history

## Live weights fall back to the KIT, and a stand-in must be INERT

2026-11-21 (roadmap step 3, #101): `kitMeasure` now reads `kitView`, so the kit
base includes the gear's static hit inputs and equals the strip's OVERALL AVG
again (step 2 had moved the strip to `kitView` first). The clause before,
verbatim:

    With an empty or flawed rotation, `live-weights.js` measures the resonator's basic kit — mean expected damage per hit across every curated ability, the OVERALL AVG reading of `strips.js abilityAverages()` — not a curated reference rotation

## A pre-sim cut never splits a tie, and the weapon pool is not cut at all

2026-12-20 (3.8 adoption): the default 30-team cap on `generateCandidates` was removed after it dropped seven of Zani's top eight teams. The clause before, verbatim:

    A pool cut BEFORE the sim decides on a proxy, and where the proxy ties, array order decides. Both cuts did this at 3.7. A base-ATK top-8 dropped Stringmaster from the rectifier pool the day Blooming Jadehaven arrived, because seven rectifiers tie at 500 base ATK. A 30-team affinity cut dropped Ciaccona's best team (Rover: Aero + Ciaccona + Hiyuki), 31st of 71 on an id-text tie-break, when Suoming added a candidate ahead of it: −16.3% on her card. So `candidateWeaponsFor` is every 4★ and 5★ weapon of the type (maintainer, 2026-10-19), and `generateCandidates` never cuts inside an affinity tie: 4,636 team candidates simulated where 1,692 were. Lifting the weapon cap is not neutral: the member-build search then picks weapons that score worse in teams, so its own criterion and the team score disagree

Superseded 2026-12-30 (#177): "Lifting the weapon cap is not neutral: the member-build search then picks weapons that score worse in teams, so its own criterion and the team score disagree."
