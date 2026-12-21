# 2026-12-21 — Kit view: no card for a key the build's chain has not created (#120)

**[Files Changed]**
- `src/core/rotation-rules.js` (new `unmetChainLock`, now also used by `resolveChainLockedRotation`), `src/core/kit-view.js`, `tests/kit-view.test.mjs`, `docs/GLOSSARY.md`, regenerated `data/wuwa-meta.json` (`engineHash` only) and `data/data-version.json` (`meta` hash).

**[Logic Altered]**
- `kitView` now skips any key whose `CHAIN_LOCKED_SKILLS` entry needs a higher chain than `build.chain`. At S0, Lupa has no `forte_heavy_dance_with_the_wolf_climax` card (it was 5,215.7). The sim casts `forte_heavy_dance_with_the_wolf` for that input, and that key already has its own card (3,863.6). At S6 the Climax card comes back.
- The ticket allowed either no card or the substituted base move. I chose no card: the substituted card would only repeat the base move's card.
- The kit fallback in live weights (`kitMeasure`) reads `kitView`, so for an S0 Lupa with no usable rotation it no longer averages in the Climax hits.

**[Verification Method]**
- Test first: the new #120 block and the roster-wide check in `tests/kit-view.test.mjs` failed (1 of 1,210 cards was a key the sim substitutes), then passed (23/23). The roster check no longer exempts chain-locked substitutions. A card for a substituted key now counts as unexplained.
- LOCK B (`npm run meta`, on the merged `roadmap-frontier` tip 5bbd074, with the gitignored timing inputs copied in): only `engineHash` moved, so no DPS number changed. That is expected, because the optimizer ranks on rotations and not on kit cards.
- `npm run smoke`, `npm run sweep`, `npm run lint` (0 errors), `npm test`.

**[Residual Risks]**
- None found. A related tooling note: `npm run meta` crashes in a fresh worktree after it writes `wuwa-meta.json`, because the gitignored `docs/reports/` folder is missing.

**[Updated Docs]**
- `docs/GLOSSARY.md` **kit view**: added the chain-locked rule.
