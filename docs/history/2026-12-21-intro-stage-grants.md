# 2026-12-21: Intro → attack-chain stage grants (#77)

**[Files Changed]**
- `src/core/rotation-rules.js` `STAGE_GRANTS`: new entries for Jingran (1212), Hsin (1311) and Suoming (1312). Intro keys were added to the existing entries for Lucilla, Lupa, Aemeath, Cartethyia and Lucy. Rebecca's (1308) entry was removed.
- `tests/stage-grants.test.mjs`: 16 Intro → stage chains, each quoted from the Intro's own text, must be legal and show an `after` chip. Five casts whose text states no grant must still warn, Rebecca's two included.
- `data/wuwa-meta.json`, `data/data-version.json` (LOCK B, `engineHash` only), `docs/specs/ROADMAP.md` §5.

**[Logic Altered]**
- Each grant is keyed to the Intro variant that states it. Examples: Hsin's Unison Intro goes to Stage 3 and his Electro Flare Intro to Stage 4; Lupa's Try Focusing, Eh? Intro grants Mid-air 3, but Nowhere to Run! does not.
- Aemeath has no Form Switch key, so her "Form Switch → Stage 3 automatically" path reads as Intro → stage. Songs and Debut both reach Mech 3 and Aemeath 3.
- Jingran's Yin Vessel / Yang Font condition is not gated. The Basic family cast already names the state.
- Rebecca: the 3.5 refresh (`2bc11e0`) dropped the "[Basic Attack - Guts] Stage 2" sentence from both her Skill text and her Intro text (checked in `wuwa-data.json` and `extracted-nanoka/characters/1308.json`), so the whole entry goes, not only the Intro half.
- Luuk Herssen: no entry. His Mid-air Stage 2 keys are named Scythe variants with no trailing stage number, so the stage check never fires on them and Intro → Scythe 2 already validates clean. A comment records this.

**[Verification Method]**
- `tests/stage-grants.test.mjs` went red (32 failures), then green (395/0).
- LOCK B (`npm run meta`, run on `9587c90` and again after merging tip `6607516`) changed only `engineHash` and `data-version.json` `meta`. Not one per-resonator or team DPS moved. Grants affect only the rotation checker (warnings and chips) and the pruning of synthesized rotations. No curated reference rotation uses an Intro → stage skip, and in a synthesized rotation the Intro is never directly followed by a stage ≥ 2.

**[Residual Risks]**
- Grant conditions that depend on a state or mode (Lucy's Algorithm Compaction, Hsin's mode, Jingran's Yin/Yang) are not checked. Adjacency alone legalizes the chain, so a mismatched state is not flagged.
- Xiangli Yao's intro `技能ID.普攻1` tag is still ignored, because its meaning is unverified (ticket note).

**[Updated Docs]**
- `docs/specs/ROADMAP.md` §5: #77 struck through and marked done.
