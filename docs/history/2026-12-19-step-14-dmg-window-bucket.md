# 2026-12-19: Roadmap step 14, DMG% window adds into the bucket (#112)

**In plain terms:** a timed element or DMG-type bonus now adds to the hit's other DMG bonuses, as in the game, instead of multiplying the finished damage. With the same builds, 343 of 351 meta teams fall (median −7.7 %) and none rise.

**[Files Changed]**
- `src/core/buffs/buff-windows.js`: `windowMultiplier(live, step, hit, hitDmgBonus)` returns `(1 + ATK + windows / (1 + hitDmgBonus)) × (1 + amplify)`. `applyBuffsToSteps` passes the row's `breakdown.dmgBonus`, or the hit's own value on a row split by hit time.
- `src/core/skill.js`: each timed hit (`timedInstances`) records its own `dmgBonus`.
- Tests: `buff-timeline` (element and DMG-type windows give 1.32/1.12, amplify gives 1.20, a split row reads each hit's own bonus); `build-editor-v2` Hiyuki fresh-build pins re-measured (561,459 → 589,230; 496,074 → 520,630, from the meta's gear re-pick).
- Regenerated: `data/wuwa-meta.json`, `data/data-version.json`.

**[Logic Altered]**
- Element and DMG-type windows join the additive DMG bucket. Amplify windows still multiply. ATK windows still add beside the DMG windows, unchanged (`sim.js` names that approximation).

**[Verification Method]**
- Test first: 3 of 4 new assertions failed before the change; the amplify case already passed.
- Same builds, old vs new, over all 351 meta teams from after #141 (the old path reproduced every shipped `teamDps`): 343 fall, 0 rise, team times unchanged. Median −7.70 %, worst −18.03 % (Zhezhi / Suisui / Carlotta). Per resonator: Carlotta −16.9 %, Lynae −13.4 %, Lupa −12.2 %, Aemeath −11.4 %, Verina −11.3 %, Xuanling −11.2 %. Nine resonators don't move.
- Outside the prediction (Mortefi −1.82 %, at a 12 % DMG bonus): meta hits carry 40–180 %. Accepted by the maintainer.
- LOCK B (builds re-picked): 332 of 340 matched teams move (74 up, 258 down, median −6.2 %); 76 teams swap in or out.
- Benchmark (pre-#141 baseline): Aemeath −8.3 %, Denia −3.6 %, Chisa 0 %.
- sweep, lint 0 errors, `npm test` 106/106.

**[Residual Risks]**
- ATK windows still add beside DMG windows instead of multiplying (a separate approximation, not measured here).
- `npm run smoke` not run (no UI code changed).

**[Updated Docs]** `docs/specs/ROADMAP.md` (step 14 measurement and status).
