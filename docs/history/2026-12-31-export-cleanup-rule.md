# 2026-12-31 — version updates overwrite the export and clean up after themselves

**[Files Changed]**
- `.claude/skills/update-game-version/SKILL.md`, `update-game-version/README.md`, `docs/history/rules/update-game-version-SKILL.md`.

**[Logic Altered]**
- Each version exports every body type into the same export root.
- After a green verify and a written record, data older than the update is deleted (counted first).

**[Verification Method]**
- `node tools/export-game.mjs` with all 13 `Character/Role` folders at 4.0.12: 79,749 files, 3.6 GB, check-export passed.
- update-game-version, instruction-files and privacy tests pass.

**[Residual Risks]**
- The cleanup is a written rule, not an orchestrator step; nothing enforces it.
- The export root still holds the 2026-12-20 (3.8) full dump outside what was re-exported; not deleted.

**[Updated Docs]** the three files above.
