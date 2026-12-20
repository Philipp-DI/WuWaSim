# 2026-12-20: Roadmap step 16, Intro and Outro team buffs (#114)

**In plain terms:** team buffs (teammates' team-wide gear and kit grants, the previous member's incoming transfer, the member's own distinct-applicator tier) now reach Intro and Outro hits like any other hit. 289 of 347 matched meta teams rise, none falls; median +0.25 %, max +1.75 %.

**Expected change (issue, measured before step 14):** segments +4–100 %, team DPS median +0.35 %, max +1.85 %. Measured is a little lower at the low end because step 14 put DMG% into a bucket already holding 40–180 %. Accepted by the maintainer, 2026-12-20.

**[Files Changed]**
- `src/core/team-sim.js`: new `memberTeamBuffsAt(sim, turn, time)` (the rotation's former inline merge of external bundles, incoming transfer and own tier); Intro, rotation and Outro call it at their own cast time.
- `src/core/team-segment.js`: `TEAM_INPUTS_READ` adds `teamBuffs` to Intro and Outro.
- `tests/team-segment.test.mjs`: input table, plus All-DMG / ATK apply, Liberation-scoped does not, own-type-named applies, for both kinds.
- `data/wuwa-meta.json`, `data/data-version.json`: regenerated.
- `docs/specs/ROADMAP.md`: step 16 measurement and status.

**[Logic Altered]** `runSegment` copies `teamContext.teamBuffs` into `simulateRotation` for Intro and Outro; the per-hit scope match decides what pays. Enemy statuses and the previous member's Outro amplify still do not reach the Outro.

**[Verification Method]**
- Test first: 8 of 35 `team-segment` assertions failed before the change.
- Same builds, HEAD vs change, 348 meta teams (3 passes, derived openers): Intro 610 of 1,044 move (+1.8 % to +106 %, median +9.9 %), Outro 181 of 281 (+2.0 % to +49.8 %, median +8.3 %); rotation and off-field 0 moved; team times unchanged; team DPS 278 up, 0 down, median +0.24 % (all) / +0.30 % (moved), max +1.72 % (Zhezhi / Suisui / Lingyang). Largest segment: Hiyuki's Intro in Chisa / Lucilla / Hiyuki +106 %.
- LOCK B: 347 matched teams, 289 up, 58 same, 0 down, median +0.246 %, max +1.746 %; 1 team left the lists, 2 entered.
- Benchmark (`tools/benchmark-gap.mjs`, HEAD vs change): Aemeath 1.268x → 1.261x, team DPS 1.307x → 1.301x, Denia 1.017x → 1.015x.
- sweep 0 failed, lint 0 errors, `npm test` 106/106.

**[Residual Risks]**
- In-game application of team buffs to Intro/Outro rests on the maintainer's 2026-11-16 confirmation (#50), not a capture.
- Hiyuki's Intro now inherits #121 (her Snow Rust 3-stack amplify may be paid twice): her +106 % is partly that.
- Intro and Outro status applications still never reach the enemy timeline (#130).
- `npm run smoke` not run (no UI code changed).

**[Updated Docs]** `docs/specs/ROADMAP.md`.
