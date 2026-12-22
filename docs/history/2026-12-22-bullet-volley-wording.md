# 2026-12-22: the hover box names its count "bullet volleys" (#94, second count)

**In plain terms:** the hover box said Sanhua's Heavy Attack resolves in "2 hits"; it lands 5 hits in 2 bullet volleys. The box now says "2 bullet volleys", and the cancel warning uses the same word. No count or logic changes.

**[Files Changed]**
- `src/ui/tip-format.js`: "Fully resolves at … (N bullet volleys)", "⚠ Acting there lands only k of N bullet volleys" / "loses all N bullet volleys" / "loses its 1 bullet volley".
- `tests/tip-format.test.mjs`: wording assertions updated; new named example (Sanhua heavy: `damageCount` 2, worded as volleys, no "hit" in the block).
- `docs/GLOSSARY.md`: **bullet volley**.

**[Logic Altered]**
- None. `damageCount` is the number of distinct bullet fire instants in the chosen animation (`map-timings.mjs` `damageInstants`), so "volley" names that unit; the maintainer chose to reword rather than recount (2026-12-22).

**[Verification Method]**
- New and changed assertions red before the edit. `src/ui/tip-format.js` is not in `engineFiles()`, so LOCK A/B cannot move (no regen needed). `npm run smoke`, sweep, lint, `npm test`.

**[Residual Risks]**
- The smoke test does not open a hover box, so the wording is only unit-tested.
- Whether the warning's k (volleys before `nextAttAt`) is right for multi-hit bullets is still unverified (#94 hypothesis).

**[Updated Docs]** `docs/GLOSSARY.md`.
