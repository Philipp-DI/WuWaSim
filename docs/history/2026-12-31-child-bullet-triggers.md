# 2026-12-31 — Child bullets spawn when the game spawns them (#138, #157)

In plain terms: many attacks fire a carrier bullet that spawns the bullet that hits. The extractor misread when that second bullet spawns, on all 1,806 links. Hits and hit-stop now follow the game's own trigger values.

**[Files Changed]** `scan_bullet_timings.py`, `ue_asset.py`, `hit-stop.mjs`, `map-timings.mjs`, `export-manifest.json`, `export-selection.mjs`, `check-export.mjs`; `actionable-times.json`, `wuwa-data.json`, `data-version.json`, `wuwa-meta.json`; tests `hit-stop`, `status-apply`, `export-manifest`.

**[Logic Altered]**
- `trigger` is the enum asset's value, not the number in the enumerator's name (`NewEnumerator4` = 0, timed). The scan stops on a missing asset or unknown name.
- New `destroyedOnHit` (297 rows), from the bullet's logic preset: its first hit ends the bullet, so the "no target" twin (obstacle / expiry child) does not spawn. The wrong triggers hid this gap; without the rule Hiyuki's arrows cost their hit-stop twice.
- The manifest lists the enum and the presets; an entry ending in `/` selects a folder.
- The hit-stop pin (5.6 % ± 15 %) is measured without child bullets, as #75 counted (maintainer, 2026-12-31): `hitStopSecondsWithoutChildren`.

**[Verification Method]**
- Against the previous 4.0.12 scan, only `trigger` and `destroyedOnHit` differ. The trigger and expiry rules were read in the 3.8 client code (`BulletActionChild`, `BulletActionSummonBullet`, `BulletActionDestroyBullet`).
- 76 steps change length; 764 keys have per-hit times (705 before); 2 more steps lose their hit-stop value. Reference rotations: 6.47 % hit-stop (5.92 % before), 5.62 % without child bullets.
- LOCK A: timing fields only.
- LOCK B, 328 suggested teams in both versions (24 replaced): 273 moved, median -0.51 % `teamDps`, 47 by more than 3 %. Ends of the range: Verina / Roccia / Phrolova -20.1 %, Sanhua / Brant / Encore +8.3 %. Seven resonators have another top team.
- Two causes, each reproduced on a fixed build. (1) Three gear picks flipped, in 24 of the 47: Roccia to Midnight Veil, Brant to Red Spring, Zhezhi to Flaming Clawprint. (2) Phrolova's Maestro (+120 % ATK, 24 s from her Liberation) carries into her next turn; her Movement of Fate and Finality is 0.29 s longer, three times a pass, so the leftover no longer covers her last Basic 3 and Movement (Verina / Taoqi / Phrolova -10.5 % with the same gear).

**[Residual Risks]**
- Outside the size stated in advance (±3 % team DPS); the maintainer approved the rule and the pin before the causes above were traced. The other same-gear teams past 3 % were not traced one by one.
- The 4.0 client's C# was not decompiled; the destroy rule is read from 3.8 code and 4.0 data.
- `.exported_game_files` holds 3.8 character folders except Anna and Lucielle; this scan used the 4.0 session export.

**[Updated Docs]** `docs/TIMING_MODEL.md`, `docs/specs/ROADMAP.md` (step 11 proof), `.claude/rules/data-pipeline.md`.
