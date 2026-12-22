# 2026-12-21 — Team-wide lane 2: cast-timed weapon team grants windowed (#8, partial)

**Advance statement (written before LOCK B ran).** Only Emerald Sentence's team grant qualifies (Intro cast, 30s, Echo DMG). Its flat credit is the upper bound on the drop. Measured at fixed builds, with all of lane 2 switched off, the 27 meta teams that have an Emerald Sentence wielder (Qiuyuan, Danjin, Yangyang: Xuanling) lose 0.06–14.09% team DPS (Suisui > Qiuyuan > Sigrika is the top, ≤ 0.35% where Danjin holds it). In teams that also hold another lane-2 weapon, that figure includes the other weapon's credit, so the bound is loose there. No team rises. A team without a wielder moves only if a representative build is re-picked, and each such case is named below.

**[Files Changed]** Commit 7f2c458: `tools/extract/extract_external_buffs.py` → `data/external-buffs.json`, `data/wuwa-data.json` (each weapon grant carries its passive's `triggerType`, as sonatas did; a grant behind an AddBuffTrigger event 2 chain gated only on `SkillGenres` also carries `triggerEvent` and `triggerSkillGenres`); `src/core/buffs/external-buffs.js` (`teamCastWindowOf`), `src/core/buffs/conditional-buffs.js` (`weaponTeamWindowSpecs`, teamWide fold), `src/core/team-sim.js` (window specs, cast-start fires), `src/core/buffs.js` (manifest); `tests/team-buffs.test.mjs`, `tests/provenance.test.mjs` (`SKILL_CAST_EVENT`); LOCK B.

**[Logic Altered]**
- Event 2 is a cast: `BaseSkillComponent` calls `BuffComp.TriggerEvents(2, …, {SkillId, SkillGenres})` when a skill begins. A team grant with SkillGenre 3 (Liberation) or 4 (Intro), a duration, and an element or skill-type DMG bucket leaves the flat bundle for a team-time window opening at the cast's start. The wielder's own copy is unchanged.
- The rest of lane 2 stays flat (Simplification in `weaponTeamWindowSpecs`; remainder filed as #145): crit, ATK and scoped amplify grants, plus inflict, heal, Unison, nested Heavy-extension and skill-id triggers.

**[Verification Method]**
- Red then green in `tests/team-buffs.test.mjs` (Hiyuki > Qiuyuan > Camellya): Hiyuki plays before the Intro and is unchanged; Camellya's Echo falls inside the 30s and gains. LOCK A: with the three new fields stripped, `wuwa-data.json` equals the old file as JSON.
- LOCK B (against roadmap-frontier ba311ca), within the bound: 25 of 351 teams fall, none rise, every one with an Emerald Sentence wielder; `memberBuilds` unchanged. Largest: Qiuyuan > Mornye > Sigrika −4.26 % (Sigrika −5.99 %), Baizhi > Qiuyuan > Sigrika −0.93 %, Buling > Qiuyuan > Sigrika −0.66 %, Brant > Qiuyuan > Sigrika −0.65 %.
- Every Danjin and Yangyang team moves ≤ 0.33 %; they drop only where the other also wields Emerald Sentence (≤ 0.36 %). Qiuyuan's own damage 0.00 %; her list has Youhu > Qiuyuan > Sigrika in place of Qiuyuan > Verina > Sigrika (re-ranked). `sequenceEval` moves only for Qiuyuan, Sigrika, Galbrena, Danjin and Yangyang: Xuanling, whose evaluation teams hold a wielder.

**[Residual Risks]**
- Genre-to-type mapping: genre `intro` matches 42 of 44 keys and `liberation` 55 of 58 (CLAUDE.md, "`SkillGenre` is a THIRD enum").
- The wielder's own copy is still credited for the whole rotation.

**[Updated Docs]** `docs/ARCHITECTURE.md` lane 2, `src/core/buffs.js` manifest, ROADMAP §5 (#8 partial).
