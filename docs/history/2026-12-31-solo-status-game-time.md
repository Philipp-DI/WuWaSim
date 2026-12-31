# 2026-12-31 — The build page's enemy statuses run on game time (#173)

In plain terms: on the build page, an ultimate that stops the clock now also stops Spectro Frazzle, Aero Erosion and the other enemy statuses. Before, they kept ticking for free.

**[Files Changed]** `enemy-status.js`, `team-sim.js`; `enemy-status.test.mjs`, `status-apply.test.mjs`, `fixtures/status-damage-reference.json`; `wuwa-meta.json`.

**[Logic Altered]**
- `soloStatusDamage` prices on `gameStartTime` / `gameEndTime` and returns instances and lanes in real time (`realTimeAt`), the build page's axis. A gap's reason names game time.
- `statusAmplifyWindows` reads a state window's `gameStart` / `gameEnd` itself; team-sim no longer converts first.

**[Verification Method]**
- 55 solo reference rotations: 5 change, as #173 predicted: Rover: Spectro −17.70 %, Zani −15.37 %, Cartethyia −7.98 %, Ciaccona −1.98 %, Phoebe −1.79 %. Skill damage unchanged.
- The new freeze and amplify assertions fail on the previous code.
- Buling's array: 6 → 2 applications, because 3.8 s of its 4.1 s cast are frozen. It still deals no status damage.
- Smoke passes. LOCK B: only `engineHash` and `generatedAt` moved; no suggested team, build or weight changed. 106 of 106 test files pass.

**[Residual Risks]**
- A fully frozen cast and the cast after it share one game instant, so the lane's stack count during the freeze already includes the next cast's stack (Aemeath, Lynae, Phoebe, Rover: Spectro, Zani). Display only on every reference rotation. A Glacio Chafe applier with that shape would price the earlier hit one stack high; none does today.

**[Updated Docs]** `TIMING_MODEL.md`, `.claude/rules/invariants-status.md`, `2026-12-30-team-clock-is-game-time.md`.
