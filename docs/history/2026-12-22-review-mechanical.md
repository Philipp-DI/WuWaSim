# 2026-12-22 — Mechanical code-review fixes on roadmap-frontier

**[Files Changed]**
- `src/core/team-sim.js`, `sim.js`: `enemyTl`→`enemyTimeline`, `offReso`→`offFieldResonator`, `contrib`→`contribution`, `rotTime`→`segmentDuration`, `slot0`→`slotZeroEcho`; raw segment kinds → `SEGMENT_KIND` (also `team-gauge-income.js`); "(P10-2)" dropped (a retired plan id, no doc defines it); `sim.js` `stepHitAt` shared by `damageHitsOf` / `energyHitsOf`.
- `src/core/target.js` `DEFAULT_RESONATOR_LEVEL`; `enemy-status.js` `SAME_TIME_TOLERANCE` (1e-9), `JUST_BEFORE_SECONDS` (1e-6); `team-sim.js` `WINDOW_EDGE_TOLERANCE` (1e-6); `skill.js` `rowHitCount` inlined.
- `enemy-status.js`: `resolveEnemyStatusDamage` split into `stackHitInstances` / `tickAndBurstInstances` / `afflictionInstances` (same order); `tickLossWalk(events, def, capOf, until, { keepsStacks, includeTickAtUntil })`; headers cut to two lines.
- `rotation-rules.js` (Camellya, Jinhsi blocks; strikethroughs), `rotation-resources.js` and `team-sim.js` (strikethroughs), `buffs/conditional-buffs.js` (`weaponTeamWindowSpecs` residue cites #145).
- Docs: `docs/history/rules/invariants-resources.md` (one gauge-income section), seven session files trimmed, ROADMAP step 21, §2 records, `2026-12-22-stop-gate-size-rules.md`.

**[Logic Altered]** None: renames, constants of equal value, a helper with the same arithmetic, the same instances in the same order.
- Struck code text was checked against docs/history (archive included) and `docs/history/rules/`; the one fact recorded nowhere, moved here: Aemeath's Synchronization Rate HIT income was "NOT MODELLED" until #18's damage-row lane read it.
- Facts cut from the Camellya block: SpecialEnergy1Max 10000 (100 per point); her Intro's buff 1603600001 adds 10000 ("recovers 100"). Jinhsi's (SpecialEnergy1Max 50; rows `13047{element}00{n}`) are in the step 20/21 files.

**[Verification Method]**
- LOCK A (`npm run data`): only `generatedAt` moved (restored). LOCK B (`npm run meta`): only `generatedAt` and `engineHash` (with `data-version.json`'s meta hash).
- `npm run sweep`, `npm run lint` and `npm run smoke` (PASS); `npm test` last, see the commit message.
- ESLint per touched file: the same warning set before and after (no new warnings).

**[Residual Risks]**
- Strikethroughs remain in code outside the reviewed files (`opener.js`, `team-energy.js`, `tune-break.js`, `buffs/external-buffs.js`, three UI and seven `tools/` files); left for a pass that has to check each one against docs/history.

**[Updated Docs]** Listed under Files Changed.
