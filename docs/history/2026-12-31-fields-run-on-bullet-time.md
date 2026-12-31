# 2026-12-31 — Fields run on their bullets' own clock (#174)

In plain terms: a field left on the ground (Denia, Encore, Rebecca) now stops exactly when the game stops it: while a teammate's cinematic holds it, not while the fight timer is paused. The extra "one hit per freeze" the issue expected for Zhezhi and Cantarella does not exist in the data.

**[Files Changed]** `off-field.js`, `team-sim.js`, `types.js` (comment), `map-timings.mjs`, `preprocess.mjs`, `actionable-times.json`, `wuwa-data.json`; tests `off-field-state`, `team-buffs`.

**[Logic Altered]**
- New `bulletHoldTime` per key: the union of the montage's `AbsoluteTimeStop` windows (164 keys, 78 Intros).
- `fieldTimeToTeamTime`: a field runs on real time minus other members' holds. It hits again after a hold ends inside a freeze, runs through its owner's own freeze, and waits during a teammate's Intro.
- Not modelled, on purpose: the hit a freeze could trigger. Zhezhi 1105040013 and Cantarella 1607301304 are 3 s buffs ticking every 1 s, which hits only refresh, and buff ticks pause. Yinlin, Verina, Yuanwu and Mortefi do fire on a hit.

**[Verification Method]**
- 352 suggested teams, 3 team cycles: 28 move, 20 down, 8 up, median -0.11 %, -1.55 % (Rover: Aero/Denia/Cartethyia) to +1.46 % (Brant/Denia/Chixia). Holds in Intros cost Denia more ticks than the gaps give back.
- Hit-triggered actions replayed on the real hit times of the member on the field, with and without the hits inside freezes: at most +0.24 % (Mortefi/Shorekeeper/Jiyan).
- The new wiring test fails on the previous engine.

**[Residual Risks]**
- The same replay shows a larger, older error: hit-triggered actions are assumed to fire at every cooldown. Mortefi's needs Basic or Heavy Attack hits (1204070003/07/08), so 16 of 88 teams are too high by more than 1 %, worst -11.1 % (Mortefi/Cantarella/Jinhsi). Not filed yet.
- That benched members are among the characters a hold stops is read from the client's managed code; the entity query itself is native and unread.
- A Tune Break has no recorded hold; it is taken to last as long as its freeze.
- `wuwa-meta.json` is stale until the next `npm run meta`.

**[Updated Docs]** `TIMING_MODEL.md`.
