# 2026-12-21: Luuk Herssen S3.1 "Mid-Attack" scope (#38, partial)

**[Files Changed]**
- `tools/preprocess/skill-scope.mjs`: `PROSE_CATEGORY` reads `mid-?(?:air\s*)?attack`.
- `tests/multiplier-scope.test.mjs`: "Mid-Attack - Gavel of Earthshaker" resolves to `forte_heavy_gavel_of_earthshaker`.
- `data/wuwa-data.json` (LOCK A), `data/wuwa-meta.json` (LOCK B, `engineHash` only), `docs/specs/ROADMAP.md` §5.

**[Logic Altered]**
- Luuk S3.1 writes "Mid-Attack", the game's typo for the "Mid-air Attack - Gavel of Earthshaker" his own Forte text names. The category stripper now reads it, so the effect binds Gavel of Earthshaker as well as Ichor Deposit.

**[Verification Method]**
- The test went red, then green.
- LOCK A changed one line: Luuk S3.1 `skillKeys` gains `forte_heavy_gavel_of_earthshaker`.
- LOCK B changed only `engineHash`. Every per-resonator DPS is unchanged, because the effect is `trigger: unknown` and off by default. No team moved, which matches the expectation.
- The worktree had no gitignored `bullet-timings.json`/`timing-data.json`, so the first `npm run data` emptied `chainExtraHits`. Both files were copied from the main checkout and the run was repeated.

**[Residual Risks]**
- Suisui S5.0 and Galbrena S6.0 wait on #143: rows whose names lack "DMG" are dropped as non-damage, so those moves have no key. Suisui S5.0 still over-binds `skill_drizzle_stance`.
- Rebecca S3.0 is held. Resolving a node's own name generically re-scopes about 30 clauses across about 25 resonators, which is beyond #38. Her final scope is the same four liberation keys under either reading, because the clause also names BOOM! Fireworks!.

**[Updated Docs]**
- `docs/specs/ROADMAP.md` §5: #38 marked partial.
