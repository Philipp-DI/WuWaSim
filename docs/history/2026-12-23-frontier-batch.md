# 2026-12-23: Eight frontier issues and six rotation drafts

**[Files Changed]**
- #119, #127: `tools/extract/extract_external_buffs.py`, `src/core/buffs/{external-buffs,conditional-buffs}.js`, `src/core/team-sim.js`.
- #121: `data/effect-overrides.json`, `conditional-buffs.js`, `team-sim.js`, `enemy-status.js`, `build-migrations.js`.
- #123: `tools/preprocess/skill-scope.mjs`. #128: `tools/extract/{skill-row-id,map-timings,build-skill-join}.mjs`. #41: `tools/rover-ids.mjs` (new), `tools/preprocess.mjs`, `map-timings.mjs`.
- #28, #29: `src/ui/list-navigation.js` (new), `src/data/storage.js`, build-editor and echo-picker components, `styles/build-v2.css`.
- `docs/specs/ROTATION-DRAFTS.md` (new): ungraded drafts for the six resonators without a reference rotation (#42). Not in the data.

**[Logic Altered]**
- Moongazer's Sigil pays one DEF ignore: the Shield buff is off while the Intro buff's tag is held (`inhibitedBy`, OngoingTagIgnores).
- A member holds one Kumokiri grant whatever the rank: ranks remove each other (`exclusiveGroup`, RemoveBuffWithTags). The last applied is paid, not the largest as #127 proposed. Simplification: "last applied" is slot order, own copy first. Cost: unmeasured.
- Hiyuki's Fine Snow (30 % + 30 %) amplifies Glacio Bite DMG only, no longer all her Glacio hits.
- Lucy's +270 % reaches Heavy Attack - Multi-threading only. It is still not gated on [SQL].
- A damage id with several prefix rows goes to the row whose genre is the key's type: Qingxiao's gauge spends, Lily's Basic 3 timing. Rover ids are pinned (no data change).
- The build page remembers the enemy level; its popovers take Arrow, Enter and Escape.

**[Verification Method]**
- Tests first for each fix. Three-agent verification for #119, #121 and #123; #127's rank rule rests on the buff tables (the prose alone can't settle it); Lily's timing rests on one agent.
- LOCK A: only Hiyuki IH0.3, Qingxiao `spendAll`, Lucy SK0.0's keys, Lily `basic_3` and the new weapon fields moved.
- LOCK B: 259 teams are in both files. 145 unchanged; 114 moved, each with Hiyuki, Lucy or a Moongazer wielder. The four rises (at most +2.6 %) all have Jianxin, whose rebuilt gear uses a new echo set. Hiyuki −9.9 to −23.0 %, Lucy up to −40.0 %, Moongazer down to −16.4 %. 88 teams left the list, 89 joined.

**[Residual Risks]**
- Two same-name wielders of an ordinary team weapon still stack (`mergeTeamBundles`): 18 of 347 teams before this batch.
- Not modelled: Fine Snow's 2-stack extra Glacio Bite instance (est. 1.1–1.7 %), Lucy S2's 560 %, her [SQL] gate.
- Lily's dodge counter still reads the wrong animation.

**[Updated Docs]** `.claude/rules/{invariant-rover,invariants-extraction,invariants-status,invariants-team-gear}.md` and their history, `docs/ARCHITECTURE.md`, ADR 0003.
