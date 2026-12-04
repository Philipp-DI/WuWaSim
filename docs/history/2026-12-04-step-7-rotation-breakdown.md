# 2026-12-04: Roadmap step 7, rotation breakdown and team clock stamps (#105)

**[Files Changed]**
- `src/core/ability-breakdown.js` (new): `abilityBreakdown(teamResult)`.
- `src/ui/components/team-editor-v2.js`: `displayClock` / `collectFreezePoints` / `clockFor` / `onClock` and the per-member DPS division deleted; the page reads the breakdown.
- `tests/ability-breakdown.test.mjs` (new); `tests/team-editor-v2.test.mjs` (`clockFor` block replaced by a mounted named example).
- `docs/GLOSSARY.md` (**rotation breakdown**), `docs/ARCHITECTURE.md` (module row), `docs/specs/ROADMAP.md` (step 7 status).

**[Logic Altered]**
- Core stamps every segment and buff window (window and stack samples) on its member's DPS clock, derived from the engine's own step stamps (`gameStartTime`/`gameEndTime`, `team-sim.js annotateTeamCooldowns`). Per member: `seconds`, `gameSeconds` (on-field minus own freeze) and `dps`. `span` = latest segment end.
- Per-member freeze model, as decided in #59 until #62 settles it. Timeline axis = latest stamp (maintainer, 2026-12-04), so it can run past `totals.gameTime`.
- `simulateTeamRotation` and `simulateRotation` are untouched.

**[Verification Method]**
- UI number change. Named example: Hiyuki/Sanhua/Baizhi, 1 team cycle, ToA. Sanhua's skill moves from **13.39 s → 25.89 s** on the page. The issue's 13.29 / 25.79 was measured before #24 (878fe51/0054dba). The same probe at `878fe51~1` gives exactly 13.29 / 25.79, so the 12.50 s shift is as stated.
- Member DPS unchanged (2759.8 / 852.8 / 318.9 before and after). Team totals unchanged. Under REAL TIME, span = `totals.time` (39.39 s, 120.18 s at 3 team cycles); under GAME TIME, span 37.59 s vs `gameTime` 23.59 s.
- LOCK A / LOCK B: only `generatedAt` (and `data-version.json` hashes) churned; reverted. `npm run smoke` PASS; screenshot checked.

**[Residual Risks]**
- Buff stack bands are now fractions of game time, not real time. Only a strip that spans a freeze draws differently.
- The energy chart and cooldown-conflict times were not part of `clockFor` and are unchanged.
- The stale freezeTime comments in `team-sim.js` / `sim.js` (#58 finding 3) were left alone to keep LOCK B's `engineHash` still.

**[Updated Docs]** GLOSSARY, ARCHITECTURE, ROADMAP (above).
