# 2026-12-22 — Size warnings no longer block the stop gate

**[Files Changed]** Commit 94ea62a (merged in a0b9fcb): `tools/hooks/hook-lib.mjs` (`NON_BLOCKING_RULES` in `addedWarnings`), `tests/hooks.test.mjs` (size-rule assertions).

**[Logic Altered]**
- Maintainer decision 2026-12-22: growth in `complexity` and `max-lines-per-function` warnings no longer counts as a new warning, so it does not block the stop gate. Both stay ESLint warnings.
- `id-length` and every other rule still block when they grow.

**[Verification Method]**
- Test first: the new size-rule assertions in `tests/hooks.test.mjs` failed (3), then 57/57 passed; eslint on both files clean.
- Merge a0b9fcb: tools/hooks and tests only, so no LOCK change; `node tests/hooks.test.mjs` 57/57, `npm test` 106/106.

**[Residual Risks]**
- A function can now grow in size or complexity without any gate noticing; only review catches it.

**[Updated Docs]** None (the gate's behaviour is documented in `tools/hooks/hook-lib.mjs`).
