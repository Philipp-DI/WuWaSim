# 2026-12-04: Roadmap step 10, Intro and Outro get the teammates' DEF target (#108)

**In plain terms:** Intro and Outro hits were priced against the bare enemy, without the Havoc Bane DEF shred or Thread-of-Bane DEF ignore the rotation already saw. They now read the same target, sampled at their own cast. 63 of 348 meta teams rise, none falls; the largest is +0.575 %.

**Expected change (stated before implementing).** Census on HEAD b5ef595 (scratch script): only teams with Chisa or a Havoc Bane inflicter can move, 63 of 348; only upward; only the Intro and Outro lanes. Per-hit bound +16.2 % (18 % ignore, 6 stacks of shred, L90 vs L90), so team damage ≤ +0.79 % (Chisa / Phoebe / Zani). Status damage unchanged. Measured: exactly those 63 teams, max +0.56 % (3-pass sum), status/rotation/off-field lanes identical in all 348.

**[Files Changed]**
- `src/core/team-sim.js`: new `memberTargetAt(sim, memberIndex, time)` (the rotation's former inline shred + ignore block). Intro, rotation and Outro all call it at their own `sim.cursor`.
- `src/core/team-segment.js`, `tests/team-segment.test.mjs`: header notes on the remaining gap (team buffs, step 16).
- `tests/thread-of-bane.test.mjs`: Chisa's and Denia's Intro hits ignore 18 % DEF; Xuanling's Outro and Suisui's following Intro see 6 % shred.
- `data/wuwa-meta.json`, `data/data-version.json`: regenerated.

**[Logic Altered]**
- Intro and Outro pass `memberTargetAt(...)` instead of `sim.target`. The Outro is sampled before its own Thread-of-Bane gate is pushed, as the rotation is sampled before its own applications land.
- Deviation from #108/#63: "status damage changes too" does not hold. Intro and Outro steps are never appended to the enemy timeline, so no stack hit is priced at their target. Roadmap Goal line struck through.

**[Verification Method]**
- Tests first: the 4 new assertions failed on b5ef595 and pass after.
- Before/after snapshot of all 348 meta teams (HEAD in a temp worktree, since removed, vs working tree): 63 up, 0 down; top: Chisa / Phoebe / Zani +0.56 %, Rover: Aero / Chisa / Cartethyia +0.28 %, Chisa / Zani / Lucy +0.21 %. Largest member rises: Suisui +1.12 %, Phoebe +1.00 % (Outro 86,468 → 97,660, +12.9 % = 18 % ignore with 3 stacks).
- LOCK B: 63 team DPS up (max +0.575 %), 0 down. Four `byCharacter` lists swap adjacent entries (Phoebe, Luuk Herssen, Cantarella, Yangyang: Xuanling). `sequenceEval` falls only for Phoebe, whose evaluation team moved from Mornye / Phoebe / Zani to Chisa / Phoebe / Zani. A second `npm run meta` matched the first except the stamps. LOCK A untouched.

**[Residual Risks]**
- Intro and Outro status applications still never reach the enemy timeline (pre-existing; #130, 221 of 348 meta teams affected).
- Point sampling at the cast: a stack or gate landing during a 1.5 s Intro counts from the next segment (unmeasured, same convention as the rotation).

**[Updated Docs]** `docs/specs/ROADMAP.md` (step 10 status, size, struck Goal clause).
