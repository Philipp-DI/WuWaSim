# 2026-12-15: chain-locked cards (#120), Kumokiri same-name grants (#127)

**In plain terms:** Lupa's build page no longer shows her S6-only Climax card on builds below S6. A second Kumokiri wielder on a team no longer gives a member a second copy of the 24 % All-Attribute DMG Bonus that member already holds.

**[Files Changed]**
- `src/core/kit-view.js`: skips a `CHAIN_LOCKED_SKILLS` key below its `minChain`. `tests/kit-view.test.mjs`: Lupa S0/S5/S6 block.
- `src/core/buffs/conditional-buffs.js`: `teammateInflicterGrantBundle` replaces `inflicterGrantBundle` (no other caller). `src/core/team-sim.js` `externalTeamBuffs` uses it. `tests/inflicter-team-grant.test.mjs`: #127 block. Regenerated: `wuwa-meta.json`, `data-version.json`.

**[Logic Altered]**
- #120: the sim substitutes the fallback for a locked key, and the fallback already has its own card, so the locked key gets none. `live-weights.js` also reads `kitView`, so Lupa's in-app KIT weight below S6 no longer averages in Climax. `kit-view.js` is not in the optimizer graph (`engineFiles`).
- #127: a member receives each inflicter-gated buff id once. A teammate's copy is skipped when the member's own weapon already reaches it, and two teammates with the same id pay one copy. Different ids (Kumokiri at different refinement ranks) still add.

**[Verification Method]**
- Tests first: #120's 2 asserts and #127's team assert were red before the change (Chisa 424,078 vs 467,646, +10.3 %, matching the issue).
- LOCK B after #120: only `generatedAt`. After #127: 415 of 416 shared teams byte-identical; Chisa>Lynae>Calcharo (Chisa and Calcharo both on Kumokiri, the only meta team with two wielders) fell out of Calcharo's 8th slot, replaced by Mortefi>Changli>Calcharo. No top team, `characters` or `sequenceEval` change.
- Not run through "Verified means independently derived": the rule rests on the tooltip ("Effects of the same name cannot be stacked") and buff-id identity. Running it needs `db_buff`, which this cloud session lacks.

**[Residual Risks]**
- #127's open question stands: whether "same name" spans refinement ranks (`1100361xx` vs `1100362xx`). Pinned as "still adds".
- `npm run smoke` not run: this session cannot download Playwright's Chromium. The #120 change reaches the build page's cards.
- #119 and #128 not started: both need the local ConfigDB / `timing-data.json` export.

**[Updated Docs]** none.
