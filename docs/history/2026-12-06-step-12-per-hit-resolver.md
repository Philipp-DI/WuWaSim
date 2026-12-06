# 2026-12-06: Roadmap step 12, per-hit resolver, every hit at step start (#110)

**In plain terms:** one function now decides whether a buff applies to a hit. The five places that each answered that question, plus the two time checks, ask it instead. No number changes.

**[Files Changed]**
- `src/core/hit-modifier.js` (new): `isActiveOnHit(modifier, hit)` checks scope (named skill keys, element/element list, attribution/attribution list, node type) and window (`start` inclusive, `end` exclusive, 1e-6 s tolerance). `nodeTypeMatches` moved here from `buffs.js`.
- `src/core/formula.js`: the element, DMG-type and per-type crit buckets are read through the resolver (`bucketOnHit`), one scoped modifier per key (maintainer's choice, 2026-12-06).
- `src/core/buffs.js`: `resolveChainInherentContext` keeps its signature and maps each stat to the part of the scope it honours (`chainEffectScope`) and to its bucket. The `seconds` window gate calls the resolver. Dead `resolveBuffContext` deleted.
- `src/core/skill.js`: amplify scopes are matched through `amplifyModifierScope` and the resolver. `src/core/buffs/external-buffs.js`: `targetModApplies` delegates to the resolver.
- `src/core/buffs/buff-windows.js`: `applyBuffsToSteps` sums element, DMG-type, flat and amplify windows per hit through the resolver (`windowLane`). `windowStacksAtStep`'s time test calls it.
- Tests: `tests/dmg-attribution.test.mjs` §6 (new); `dead-scope`, `node-type-match` import `nodeTypeMatches` from its new home; `provenance` registers `TIME_EPSILON` as technical.
- Docs: `ARCHITECTURE.md` §4, §6, §8; `GLOSSARY.md` (hit modifier); `ROADMAP.md` step 12 status.

**[Logic Altered]**
- None intended. Summation order is the same in every lane, so each float matches the old one exactly.
- Spec deviation (maintainer, 2026-12-06): no `teamContext` parameter. Nothing in scope or time reads team state yet, so the first step that needs it adds it.

**[Verification Method]**
- LOCK A: only `generatedAt` changed (discarded). LOCK B: only `generatedAt`, the meta hash and `engineHash` (engine files changed).
- Time gates probed old-vs-new during a full `npm run meta`: 3,356,396 window-gate and 1,160,053 `seconds`-gate evaluations, 0 disagreements. The probes were removed and LOCK B rerun clean.
- §6 mutation-checked: an inclusive window end fails one assertion, and a window lane reading `skillType` instead of the attribution fails one.
- `npm run sweep`, lint 0 errors (warnings on touched files 25 → 24), `npm test`.

**[Residual Risks]**
- Optimizer time 170.6 s → 179.0 s (+4.9 %), one run each. Probably `formula.js` iterating bucket maps per hit. Unconfirmed whether this is noise.
- "Target" scope in the goal has no field: one enemy, so nothing scopes by target yet.
- `npm run smoke` not run (no UI code changed).

**[Updated Docs]** `docs/ARCHITECTURE.md`, `docs/GLOSSARY.md`, `docs/specs/ROADMAP.md`.
