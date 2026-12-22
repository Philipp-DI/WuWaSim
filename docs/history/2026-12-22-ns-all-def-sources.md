# 2026-12-22 — Status damage reads every DEF-ignore and RES-shred source of its owner (#71 follow-up)

**[Files Changed]**
- `src/core/enemy-status.js`: `withOwnerTargetMods` + `ownerStepAt`; `resolveEnemyStatusDamage` prices every stack hit, tick, burst and affliction with `targetAt`'s enemy plus the owner's own sources at its step in force.
- `src/core/sim.js`: each step carries `targetContext` (gear target modifiers, the list its regular hits read) and `targetEffects` (active kit `defIgnore` / `resReduce` clauses).
- `tests/enemy-status.test.mjs`: scoped-source block in the #71 section, plus a solo Phoebe + Lux & Umbra check.
- `data/wuwa-meta.json` (LOCK B); `.claude/rules/invariants-status.md` + `docs/history/rules/invariants-status.md`; `docs/NEGATIVE-STATUS-REFERENCE.md` §2d; `docs/specs/ROADMAP.md` §5; `docs/history/2026-12-22-ns-def-consistency.md` (residual risk struck).

**[Logic Altered]**
- Settled rule (same Resistances as regular damage; maintainer 2026-12-22: fix on this branch): weapon target modifiers and kit clauses reach the owner's status instances, team and solo, each by its own scope, folded with the same functions skill.js uses (`targetModApplies`, `resolveChainInherentContext`). A status hit carries damage type `negativeStatus`, so Liberation/Heavy/Skill-scoped or named-skill sources never reach it; unscoped and element-matching ones do. RES shred lowers the status element's resistance.
- Simplification (timing): kit clauses come from the owner's latest step starting at or before the instance. Cost 0.00 % today: the only windowed kit source (Rebecca's [Guts] ignore) belongs to a member who inflicts no negative status.

**[Verification Method]**
- Test first: the new #71 assertions failed (4), then passed.
- Advance statement (before LOCK B): only teams whose status OWNER holds an unscoped or element-matching source rise (Lux & Umbra 8 %, Solsworn Ciphers' Aero 10 % on Aero Erosion, Lupa's Fusion RES shred), ≤ ~+1 % team; nothing falls; solo fixture unchanged.
- LOCK B on roadmap-frontier a5d1ce9 (tip unchanged; `fix/review-mechanical` had no commits to merge yet): 2 teams move, both up, both via Ciaccona's reference weapon Lux & Umbra on her Aero Erosion: Iuno>Ciaccona>Cartethyia +0.53 % (Ciaccona +1.37 %), Rover: Aero>Iuno>Ciaccona +0.37 % (Ciaccona +0.90 %). Other members 0.00 %. Solo characters and `status-damage-reference.json` unchanged.

**[Residual Risks]**
- Owner and live reading stay hypotheses (server-side), as in the #71 file.
- Sonata DEF ignore (`contribution.defIgnore`) reaches neither regular hits nor status damage; unchanged here.
- A gear grant whose damage tags all fail to map has an empty `skillTypes` list, which reads as "any" for regular hits and now for status hits too.

**[Updated Docs]** `.claude/rules/invariants-status.md`, `docs/NEGATIVE-STATUS-REFERENCE.md`, `docs/specs/ROADMAP.md`.
