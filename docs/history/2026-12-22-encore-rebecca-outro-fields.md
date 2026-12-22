# 2026-12-22: Encore's and Rebecca's Outro damage lands as fields (#92)

**In plain terms:** Encore's Thermal Field and Rebecca's turret deal damage after their Outro, but the sim scored both as 0. Now each is a field the Outro swap spawns, and each hit lands at its own time with its owner's buffs then. The game data settles the size. Encore's teams rise 2.65–4.09 %, inside the ticket's disputed range. Rebecca's rise 0.70–1.56 %, above the ticket's guess (her shot rate is now read from the data), and the maintainer accepted that size.

**[Files Changed]** Commit b2b80fa: new `tools/preprocess/outro-summon-rows.mjs` (from `tools/preprocess.mjs`) adds keys `outro_thermal_field` (row 1203602001), `outro_preem_choom_turret` (13080009001), `outro_preem_choom_turret_overload` (13080009002), typed Outro, kept out of the palette, each row's one rate repeated over the 20 levels (LOCK A moved only these keys, their rows and `data/hit-map.json`); `data/patch.json` `fieldSummons` for 1203 and 1308 (spawn key `@outroSwap`; Rebecca's has an `overload`), Denia's gains `recastHit: true`; `src/core/off-field.js` `fieldHitTimes` (`OUTRO_SWAP` spawn, overload; the recast hit fires only with `recastHit`); `team-segment.js` (`outroPaidOffField`, so the Outro is not cast twice); `team-sim.js` `runFieldSummons` (Outro swaps spawn fields, the overloading member's Intros reach the field, a hit may name its own key); tests `off-field-state`, `team-segment`, `outro` (20 Outro rows); `data/actionable-times.json` restamped (new hit-map hash, no timing moved).

**[Logic Altered]** The size, settled from the data (the ticket disputed it):
- Encore: Outro buff 2002201111 (ExtraEffect 29) spawns bullet 1203601005 (6 s life); timed child 1203601006 (delay 0, every 1.5 s, count 5) carries row 1203602001 at 176.76 %. The 5th child is due on the frame `BulletActionUpdateLiveTime` destroys the parent, so 4 ticks: 0, 1.5, 3, 4.5 s.
- Rebecca: `GA_Rebecca_ExitSkill` enables entity 13080009 (`Monster/Summon/R2T1RebeccaMd10011_Jiqiangta`), a structural row link, not the ticket's arithmetic match. Montage `AM_Burst01_Sp`: 70 shots of 2.5 %, every 0.2 s from 0.2 s. Lucy's Intro while it stands switches to `AM_Burst01_Sp02`: 21 shots of 8.75 % every 0.2 s from 0 s, then the turret leaves.
- The ticket's model dispute (off-field vs Outro key, ~1.8 points apart) is settled by neither: each hit is its own off-field cast at its own time.

**[Verification Method]**
- Test first: 2 `off-field-state` assertions and the new `team-segment` ones failed before the fix.
- LOCK B on 24854ac: 24 matched teams rise, none fall, each with Encore or Rebecca; Rebecca/Mortefi/Jinhsi replaces 1503/Mortefi/Jinhsi in Jinhsi's list; `characters` unchanged, `sequenceEval` moved. Largest: Sanhua/Mortefi/Encore +4.09 %, 1307/Encore/Lucy +3.22 %, 1503/Encore/Lucy +3.08 %, Rebecca/1209/Lucy +1.56 %. Own damage over matched teams: Encore +9.92 % (worst +12.35 %), Rebecca +6.21 % (worst +9.08 %); no other resonator moved.
- Against the ticket: Encore +2.65–4.09 % is inside its runs (2.0–4.6 %, "~3–5 %"). Rebecca +0.70–1.56 % is above its +0.12–0.58 %, set before the 0.2 s interval was known; with Lucy right after her (overload) +0.77–0.95 %. The maintainer accepted Rebecca's size on 2026-12-22.
- Rebecca turret link verified 2026-12-22 by two blind verifiers (game assets + kit text); see the #92 comment. The Lucy-overload montage branch is decoded only structurally.

**[Residual Risks]**
- Simplification (CLAUDE.md, "Effects exact, timing within budget"), cost unmeasured: each field spawns at the swap and the overload fires at the start of Lucy's Intro (neither delay extracted); each montage's last shot sits on the 0.2 s grid (14.0 s, 4.0 s vs montage lengths 13.99 s, 3.99 s).
- Field hits read no Outro amplify (predates the change, #91). Jiyan's and Xiangli Yao's Outro damage is still missing (same class, not this ticket).
- `scan_bullet_timings.py` misreads `EBulletChildrenType` values (filed separately); the patch values above were read from the enum asset directly.

**[Updated Docs]** `docs/specs/ROADMAP.md` §5.
