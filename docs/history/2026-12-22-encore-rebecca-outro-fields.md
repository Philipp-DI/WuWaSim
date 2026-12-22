# 2026-12-22: Encore's and Rebecca's Outro damage lands as fields (#92)

**In plain terms:** Encore's Thermal Field and Rebecca's turret deal damage after their Outro, but the sim scored both as 0. Now each is a field the Outro swap spawns, and each hit lands at its own time with its owner's buffs then. The game data settles the size. Encore's teams rise 2.65–4.09 %, inside the ticket's disputed range. Rebecca's rise 0.70–1.56 %, above the ticket's guess (her shot rate is now read from the data), and the maintainer accepted that size.

**[Files Changed]**
- `tools/preprocess/outro-summon-rows.mjs` (new), called from `tools/preprocess.mjs`: adds keys `outro_thermal_field` (row 1203602001), `outro_preem_choom_turret` (13080009001) and `outro_preem_choom_turret_overload` (13080009002), typed Outro and kept out of the palette. Each row's one rate is repeated across the 20 levels. LOCK A moved only these keys, their rows and `data/hit-map.json`.
- `data/patch.json`: `fieldSummons` for 1203 and 1308 (spawn key `@outroSwap`; Rebecca's has an `overload` entry). Denia's entry gains `recastHit: true`.
- `src/core/off-field.js` `fieldHitTimes`: adds the `OUTRO_SWAP` spawn and the overload. The extra hit on a recast now fires only for fields with `recastHit`.
- `src/core/team-segment.js`: an Outro whose swap spawns a field reports `outroPaidOffField`, so it is not cast twice. `src/core/team-sim.js` `runFieldSummons`: Outro swaps spawn fields, the overloading member's Intros reach the field, and each hit may name its own key.
- `tests/off-field-state.test.mjs`, `tests/team-segment.test.mjs`; `tests/outro.test.mjs` (20 Outro rows); `data/actionable-times.json` restamped by `tools/extract/map-timings.mjs` (new hit-map hash; no timing moved).

**[Logic Altered]** How the size was settled from the data (the ticket disputed it):
- Encore: Outro buff 2002201111 (ExtraEffect 29) spawns bullet 1203601005, which lives 6 s. Its timed child 1203601006 (delay 0, every 1.5 s, count 5) carries row 1203602001 at 176.76 %. The 5th child is due on the frame `BulletActionUpdateLiveTime` destroys the parent, so it never spawns: 4 ticks, at 0, 1.5, 3 and 4.5 s.
- Rebecca: `GA_Rebecca_ExitSkill` enables entity 13080009 (`Monster/Summon/R2T1RebeccaMd10011_Jiqiangta`). That row link is structural, not the ticket's arithmetic match. Its montage `AM_Burst01_Sp` fires 70 shots of 2.5 %, every 0.2 s from 0.2 s. Lucy's Intro while the turret stands switches it to `AM_Burst01_Sp02`: 21 shots of 8.75 % every 0.2 s from 0 s, then the turret leaves.
- The ticket's model dispute (off-field vs Outro key, about 1.8 points apart) is settled by neither: each hit is its own off-field cast at its own time.

**[Verification Method]**
- Test first: 2 assertions in `off-field-state` and the new `team-segment` assertions failed before the fix.
- LOCK B, regenerated on 24854ac: 24 matched teams rise and none fall; every one holds Encore or Rebecca. One list swap: Rebecca/Mortefi/Jinhsi enters Jinhsi's list in place of 1503/Mortefi/Jinhsi. `characters` is unchanged; `sequenceEval` moved.
- Largest movers: Sanhua/Mortefi/Encore +4.09 %, 1307/Encore/Lucy +3.22 %, 1503/Encore/Lucy +3.08 %, Rebecca/1209/Lucy +1.56 %. Per resonator, own damage summed over the matched teams: Encore +9.92 % (worst team +12.35 %), Rebecca +6.21 % (worst +9.08 %). No other resonator moved.
- Size against the ticket:
  - Encore's +2.65–4.09 % is inside its runs (2.0–4.6 %, "~3–5 %").
  - Rebecca's +0.70–1.56 % is above its +0.12–0.58 % bracket. That bracket was set before the 0.2 s interval was known. With Lucy right after Rebecca, the overload applies and the gain is +0.77–0.95 %.
  - The maintainer accepted Rebecca's size on 2026-12-22.

**[Residual Risks]**
- Simplification (CLAUDE.md, "Effects exact, timing within budget"), cost unmeasured: each field spawns at the swap, and the overload fires at the start of Lucy's Intro; neither delay is extracted. Each montage's last shot sits on the 0.2 s grid (14.0 s and 4.0 s; the montages have 13.99 s and 3.99 s).
- Field hits read no Outro amplify (predates the change, #91).
- Jiyan's and Xiangli Yao's Outro damage is still missing (same class, not in this ticket).
- `scan_bullet_timings.py` reads `EBulletChildrenType` values wrongly (found here, filed separately). The patch values above were read from the enum asset directly.

**[Updated Docs]** `docs/specs/ROADMAP.md` §5.
