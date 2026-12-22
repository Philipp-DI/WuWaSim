# 2026-12-22: Rebecca's mode carries between team segments (#33, partial)

**In plain terms:** In team runs Rebecca forgot the mode her Intro left her in. Her rotation restarted in Huntress, so her Guts basics got Huntress's +30% Crit. DMG instead of Guts's 15% DEF ignore. Her mode now carries from Intro to rotation to her next Intro, and that mode picks which Intro she casts. Only her 11 teams move, all up by at most 0.02%.

**[Files Changed]**
- `src/core/rotation-state.js`: new `carriesAcrossSegments` and `castsIntro` def fields; `computeStateTimeline` takes `carriedStates` and returns `endStates`; new `introKeyForStates`.
- `src/core/sim.js`: `carryInStates` reaches both state walks (the timing pre-pass too); `simulateRotation` returns `stateEndActive`.
- `src/core/team-segment.js`: a `states` carry for Intro and rotation segments; `introKeyFor` takes the carried state's Intro over the authored one.
- `src/core/rotation-rules.js`: `STATE_DEFS[1308]` flags; Zhezhi's airborne entry now carries a Simplification note (cost 0 % on her reference rotation).
- `data/timing-overrides.json`: dropped 1308's two `needsStateModel` entries (the key choice is now modelled). Regenerated `actionable-times.json`, `wuwa-data.json`, `data-version.json`, `wuwa-meta.json`.
- `tests/rotation-state.test.mjs`: 5 team asserts on Rebecca, plus a guard that only time-independent states carry. `tests/team-segment.test.mjs`: the carry-table pins now include `states` for Intro and rotation.

**[Logic Altered]**
- The carried mode wins over the Intro the rotation names (maintainer, 2026-12-22). Before her first segment she starts in Huntress (`initiallyActive`).
- Relation to #134: this carries only the states flagged `carriesAcrossSegments` (Rebecca's two modes). It carries no timer, so a timed state may not set the flag; the test enforces that. Timed states (Taoqi's shield and the others #134 lists) still reset every segment.
- Come 'n' Get Me still reads Huntress: by the existing state-walk convention, a switching cast sees the state it enters.

**[Verification Method]**
- Tests first: 4 of the 5 Rebecca asserts were red before the change; 109/109 pass after.
- Advance statement (before LOCK B, from a solo probe of her rotation with and without the Intro): only Rebecca teams move, up. Her Guts steps gain the DEF ignore (+8.1%) and lose the Crit. DMG (about +7.6% at her meta crit), so her own damage rises by about +0.1% and the team by about +0.01% (ungeared upper bound +1% own).
- LOCK A: only 1308's two Intro keys lose `timingProvisional: 'state'` and `variants`.
- LOCK B (against the merged tip `feed633`; identical against `6607516`): 11 of 351 teams move, all with Rebecca, all up, no reorder; `characters` identical. Rebecca's own damage rose +0.027–0.127 %. The 5 largest team moves: 1308/1209/1511 +0.0195 %, 1307/1308/1306 +0.0169 %, 1308/1209/1108 +0.0131 %, 1206/1308/1306 +0.0118 %, 1206/1308/1511 +0.0102 %. Top team 1308/1410/1306 +0.0075 %. `sequenceEval` moved only for anchors 1306/1308/1410/1511, whose teams include her. Three teams' relative `score` moved by 0.001.

**[Residual Risks]**
- As slot 0 in team cycle 1 she has no Intro, so she casts Guts basics in Huntress. That is mode-incoherent, unchanged, and a separate opener question.
- Brant's montage choice moved to #148/#149 and Hot Hand to #150; Zhezhi was accepted as is.

**[Updated Docs]** `docs/specs/ROADMAP.md` §5 (#33 marked partial).
