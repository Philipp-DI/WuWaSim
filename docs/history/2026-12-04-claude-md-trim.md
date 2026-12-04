# 2026-12-04 — CLAUDE.md trim

**[Files Changed]**
- `CLAUDE.md`: rewritten, 190 lines / 14.9 KB → ≤ 100 lines / 8 KB (decisions grilled with the maintainer).
- `.claude/rules/code-style.md` (new): naming, DRY, "Complete migrations"; loads with JS files.
- `.claude/rules/invariants-effects.md`: gains "Effect-slot keys are FROZEN before anything reads them".
- `tests/instruction-files.test.mjs`: root budget 200 / 15000 → 100 / 8000.
- `docs/history/rules/CLAUDE.md.md`: pointer to the old text (`git show a8c348b:CLAUDE.md`).
- Outside the repo: `~/.claude/CLAUDE.md` reduced to universal preferences; `~/.claude/agents/general-code-gen.md` deleted.

**[Logic Altered]**
- None in code. Every cited title still resolves (instruction-files test).

**[Verification Method]**
- `npm test`, `npm run sweep`, `npm run lint`.

**[Residual Risks]**
- Rules cut as "generic" now rely on the global file or model defaults; watch for regressions in naming and in the test discipline.

**[Updated Docs]**
- `docs/history/rules/CLAUDE.md.md`.
