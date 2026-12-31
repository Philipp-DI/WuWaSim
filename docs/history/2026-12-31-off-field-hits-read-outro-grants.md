# 2026-12-31 — Outro casts and off-field hits read the Outro grants (#147)

In plain terms: damage a character deals from the bench, and its Outro, now gets the team buffs the game leaves on it there. Buffs the game takes away when you swap out still do not count.

**[Files Changed]** `team-sim.js`, `team-segment.js`, `off-field.js`, `skill.js`, `team-gauge-income.js`, comment in `buffs.js`; `extract_outro_buffs.py`, `preprocess/outro-buffs.mjs`, `outro-buffs.json`, `wuwa-data.json`; tests `team-segment`, `outro-buffs`, `off-field-state`, `team-buffs`.

**[Logic Altered]**
- New dataset flag `outroBuffs[*].paysOffField`: a stated duration and no on-field holder tag. The extractor now also reads `OngoingTagRequirements` (`activeOnlyWithTags`: Cartethyia, one Suoming row).
- Each off-field hit is priced at its own game time; a grant that expires mid-window stops there. Hits used to be spread evenly over the window.
- The Outro reads the live team-wide grants, and the incoming grant its caster still holds. Only Baizhi's survives the swap.
- Maintainer decision: "follow the game's tags" (`docs/adr/0005`).

**[Verification Method]**
- 352 suggested teams, 3 team cycles: 213 up, none down, median +0.43 %, 39 above +1 %, max +2.87 % (Suisui/Changli/Calcharo).
- Solo reference totals unchanged (pinned in `enemy-status.test.mjs`).

**[Residual Risks]**
- Baizhi's Outro re-grants its 15 % every 3 s to whoever is on the field; the sim gives it once.
- Yangyang: Xuanling's grant has no duration (#159), so it pays nothing off the field.
- No shipped off-field action names a `skillKey`, so all of them take the bare formula: Outro amplify now, but no team or gear buff.
- `wuwa-meta.json` is stale until the next `npm run meta`.

**[Updated Docs]** `adr/0005`, `ARCHITECTURE.md`, `.claude/rules/invariants-team-gear.md`.
