# 2026-12-04: Roadmap step 8, one enemy timeline (#106)

**[Files Changed]**
- `src/core/enemy-status.js`: new `resolveEnemyStatusDamage`; `soloStatusDamage` calls it with a roster of one.
- `src/core/sim.js`: `simulateRotation({ sharedEnemy })`. When it is set, `statusDamage` and `totals.statusDamage` are `null` and `totals.damage` is skill damage.
- `src/core/team-segment.js`: `runSegment` sets `sharedEnemy: true` on every segment kind.
- `src/core/team-sim.js`: `accrueStatusDamage` became `appendToEnemyTimeline`, which records and prices nothing. Status damage is priced once, after the last team cycle. Unused imports removed.
- `tests/team-segment.test.mjs`: the source-grep pin became a behaviour pin: no segment kind prices status damage. `tests/enemy-status.test.mjs` plus `tests/fixtures/status-damage-reference.json`: every reference rotation's solo `statusDamage.total`, captured before the change.
- Docs: see [Updated Docs].

**[Logic Altered]**
- One pricing function covers stack hits, ticks and bursts, and kit afflictions. Burst rules come from the whole roster and afflictions from each member's steps, as team-sim did before.
- Quirks kept on purpose. A team stack hit carries `stackPricing: { target, capRaiseCount }`: it is priced at the stack count the timeline held when it was appended (the applications before it plus the first `capRaiseCount` raises), against its segment's target. Without that field (solo), it reads the finished timeline and the plain target. Ticks and afflictions read the plain target in both.
- Deviation from #63's wording: "segments return applications and cap raises". Team-sim still derives them from the steps each segment returns, because off-field steps are re-timed by team-sim before they apply. #63's "removes the per-application rebuild" is not realised: reproducing the append-time stack count, which is required for zero-diff, needs it. It moved into `resolveEnemyStatusDamage` and costs the same.

**[Verification Method]**
- Full-output snapshot before and after: 348 meta teams × 3 team cycles, openers on, `enforceConcerto` off and on (696 runs), plus 55 solo reference rotations. Solo: 55 of 55 byte-identical. Team: every field byte-identical except `damage`/`dps` sums in 84 runs, which differ by at most 9.3e-9 absolute (2e-15 relative). Status damage is now added to `memberAcc.damage` after the run instead of interleaved with skill damage, so only the floating-point summation order changed. `statusDmg` is identical in all 696 runs.
- The new solo pin passes on the old engine and on the new one. The team-segment pin failed before the change (5 assertions) and passes after it.
- LOCK A: `generatedAt` only (reverted). LOCK B: `generatedAt`, `engineHash` and the manifest hash only; no meta number moved.

**[Residual Risks]**
- The solo fixture pins numbers. A data update that moves a status total fails it, and it then has to be re-captured.
- The snapshot covers chain-0 representative builds. Chain-gated cap raises and afflictions run through the same code, but no snapshot input exercised them.

**[Updated Docs]** `.claude/rules/invariants-status.md` (row rewritten and renamed "Status damage is priced once, on one enemy timeline"; old text in `docs/history/rules/invariants-status.md`), `docs/GLOSSARY.md` (**enemy timeline**), `docs/ARCHITECTURE.md`, `docs/specs/ROADMAP.md` (step 8 status).
