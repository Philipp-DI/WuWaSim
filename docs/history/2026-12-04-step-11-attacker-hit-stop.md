# 2026-12-04: Roadmap step 11, attacker hit-stop extractor (#109)

**In plain terms:** when an attack lands, the game slows the attacker's animation for a moment, so every later hit and the point where the next action can start come later than the animation asset says. The timing pipeline now adds that delay when it builds `actionable-times.json`. Reference rotations gain 41.8 s over 704.9 s of mapped step time (5.93 %), and all 331 comparable meta teams lose DPS (median −7.31 %).

**[Files Changed]**
- `tools/extract/ue_tagged.py`: decodes `FRichCurveKey` arrays natively (27-byte records, refused unless they fill the tag exactly).
- `tools/extract/scan_bullet_timings.py`: adds `bulletHitSchedules` (#72 hit schedule, `攻击顿帧`, `是否跟随攻击者顿帧`, `共享父子弹次数`, child spawns with their `召唤触发`), `hitStopCurves` (all 73 decode) and `montageMeta[*].freeze_windows`. Every pre-existing section is byte-identical.
- `tools/extract/hit-stop.mjs` (new): the montage → world-time mapping (top-entry rule, curve depth, freeze windows, child triggers 0/1/4 and the trigger-3 cap rule). `tools/extract/map-timings.mjs` applies it (`withHitStop`, `variantWithHitStop`, `_meta.hitStopNote`).
- Regenerated: `data/actionable-times.json`, `data/wuwa-data.json`, `data/data-version.json`, `data/wuwa-meta.json`; gitignored `data/bullet-timings.json`.
- Tests: `tests/hit-stop.test.mjs` (new); re-pinned with #109 notes: `damage-dispatch`, `timing-model`, `timing-variant`, `status-apply`, `fixtures/status-damage-reference.json`.

**[Logic Altered]**
- `stepDuration`, `nextAttAt`, `skillEndAt`, `hitTimes`, `damageAt`, `firstDamageAt` and `resolvesAt` are in world time. `montageTimes` keeps the old inputs, and `variants` are mapped through their own montages. Skill-row and Tune Break entries get `null` + `noMontage` (116); 10 get `noHitTimes`; 0 get `childBulletUntimed`.
- Trigger-3 children spawn only when `0 < 总作用次数限制` on the counting bullet (`BulletHitCountUtil.CheckHitCountTotal`). Every reference case has −1, so they never spawn; this removed 25 reference nulls.
- Spill on a step that ends on its last hit is not charged (`hitStopSpillUncharged`; maintainer, 2026-12-04): 0.28 s on 8 keys, 0.08 s in the reference rotations.

**[Verification Method]**
- Tests first: the unit half of `hit-stop.test.mjs` failed before the module existed; its proof half failed before regeneration.
- Agreement with #74's independent census on its worst steps: Xuanling 0.543 (0.543), Lupa 0.506 (0.503), Changli 0.491 (0.489), Danjin 0.401 (0.398), Buling 0.391/0.382 (same). Under the census's own rules (no children, no spill), the rate is 5.59 %, the same as #75's.
- Proof rebased by the maintainer: rate 5.6 % ± 15 % instead of the 34.7 s total (572 steps map now, against 514), and DPS −7.31 % instead of "about −5.6 %" (team time is game time: 41.8 s is 8.12 % of the 514.6 s unfrozen). `engineHash` moves, as on every `wuwa-data.json` change.
- LOCK A: only `stepDuration`, `nextAttAt`, `resolvesAt` and `firstDamageAt` lines change (717/629/344/29). LOCK B: 331 of 331 teams down, 17 teams leave the ranking and 13 enter, median team time +7.95 %.

**[Residual Risks]**
- Hypothesis, unverified: native `FRichCurve::Eval` (34 curves with weighted tangents are solved numerically) and the montage hop in C++ (#74).
- Not counted: hits a bullet lands after its step ends, hit-stop in a lead-in phase, weak-point hit-stop, and the bullet-side slow of `攻击顿帧忽略攻击者`.
- Status damage falls with longer rotations, on Spectro Frazzle carriers only: Phoebe −6.76 %, Rover: Spectro −4.61 %, Zani −2.36 % (cause not traced past "timeline moved").

**[Updated Docs]** `docs/TIMING_MODEL.md` (hit-stop now modelled), `docs/specs/ROADMAP.md` (step 11 goal, proof struck and rebased, status).
