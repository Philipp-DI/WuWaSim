# 2026-12-06: Roadmap step 13, per-hit times fed in (#111)

**In plain terms:** a buff is now judged when each hit lands, not when the cast starts. 669 abilities carry hit times from the game's bullet data (357 of the 719 multi-hit ones, 312 single-hit); the rest are judged at their step start and say "timing per step". 61 of 344 meta teams lose up to 1.88 %, none gain, and no rotation gets longer.

**[Files Changed]**
- `tools/extract/scan_bullet_timings.py`: schedules every damaging bullet, with `damageId` / `multiDamageIds` (the client's per-stage order). Every section step 11 reads is byte-identical.
- `tools/extract/hit-stop.mjs`: `recordDamageHits` runs the step-11 clock, recording each hit of the key's damage ids; MultiDamageId caps a bullet's hits. `map-timings.mjs`: `perHitTimes` / `perHitTimeReason` (`_meta.perHitTimeNote`).
- `tools/preprocess/hit-times.mjs` (new), `tools/rate-match.mjs`, `tools/preprocess/resonators.mjs`, `tools/preprocess.mjs`: `hitTimes: [{ at, share }]` (share = the instance's rate over the row's) or `hitTimeReason`. The Tune Break fold moved to `stampTuneBreakTiming` (no logic change; keeps `main` within its lint baseline).
- `src/core/skill.js` (`resolveTimedSkill`), `src/core/sim.js` (`effectsAtHitFor`, `hitTimingArgs`), `src/core/buffs.js` (`activeUntil`), `src/core/buffs/buff-windows.js` (`windowStacksOnHit`, `hitWindowTime`), `src/ui/tip-format.js` + `build-editor/rotation.js` ("Timing per step").
- Tests: `hit-stop` (recorder), `timing-model` (shares, windows, freeze, `seconds` gate, dataset, shared freeze), `tip-format`. Regenerated: `actionable-times.json`, `wuwa-data.json`, `wuwa-meta.json`, `data-version.json`.

**[Logic Altered]**
- Each timed row carries `instances`; windows are judged at `step.startTime + offset`, and a `seconds` effect that ran out before a hit no longer pays it. Stack-ramped windows keep their per-step count, cut at their end.
- A hit inside its step's freeze is judged at the step start (freeze placed at the step start: recorded simplification, cost unmeasured). Without it, Xuanling's Liberation lost a teammate's 6 % that cannot run out in a frozen clock.
- Timed per step: timing variants, and a step whose animation's freeze is paid on another step (Jinhsi's Stella Glamor after Solar Flare; maintainer, 2026-12-06).
- Deviations, maintainer-approved: 357 multi-hit keys, not 397 (45 `slowedBullet` refusals from #72, plus the child-bullet simulation); same-id hits at one instant collapse when that matches the tooltip count (38 keys, gated twin bullets; `perHitTimesCollapsed`); Changli's Liberation 0 %, not +10 %, since its hit lands inside its freeze. #46/#66 named Flaming Woolies Mortefi's; it is Encore's (1203).

**[Verification Method]**
- Tests first; each new assertion red before its code. Sanhua basic 3 lands at 0.299/0.399/0.499/0.599 s, #64's prediction.
- #46's probe re-run (+10 % amplify): Encore's Woolies ±4.76 % (exact); Changli's Liberation 0 %.
- LOCK A: only the new fields (semantic diff of every other value: 0). LOCK B: 61 of 344 teams down, max −1.88 % (Sanhua / Mornye / Camellya: Camellya's `forte_heavy_ephemeral` hit lands after a +10 % amplify ends), Suisui −6.7 % in Suisui / Mornye / Hiyuki (+15 % ATK window ends 0.58 s into her Intro, hit at 1.00 s). Team times unchanged. Xiangli Yao is the only resonator with a non-zero median (−0.37 %).
- `npm test` 106/106, sweep, lint 0 errors (no new warnings), `npm run smoke` PASS.

**[Residual Risks]**
- Optimizer phase 179 s (step 12) → 191–202 s (three runs), unconfirmed how much is noise.
- The smoke test does not open a step tooltip, so the "Timing per step" wording is only unit-tested.
- Freeze-at-step-start is unmeasured; `lateHit` also covers hits spawned by an untimed destroy (Encore's ground-detection basics).

**[Updated Docs]** `docs/specs/ROADMAP.md` (step 13 struck counts, proof, status), `docs/TIMING_MODEL.md`, `docs/ARCHITECTURE.md`, `docs/GLOSSARY.md`.
