# 2026-12-28 — A clause that names a skill node binds its default version (#144, closes #38's Rebecca S3.0)

**[Files Changed]**
- `tools/preprocess/{skill-scope,effect-phases}.mjs`, `tools/preprocess.mjs`, `tools/effect-slot-pins.mjs`.
- Regenerated: `wuwa-data`, `wuwa-meta`, `data-version`; one slot pinned (`1209.S6.0`).
- Tests: `multiplier-scope`, `conditional-effects` (Lupa S6 binds three skills, not two).

**[Logic Altered]**
- A name that matches no skill key falls back on the skill node it names: `defaultKeysBySkillName` maps the node name to its moves, minus those with their own `## Heading` in the node text. A node with only headed moves names no default. Not shipped in the dataset.
- Scope changes with several moves: Carlotta S3.0 + `skill`; Carlotta SK0.0 + `liberation`; Lupa S6.0 + `liberation_skill_damage` (not Foebreaker); Rebecca S3.0 + three HMG keys; Jianxin IH0.0 both Force Field keys. Luuk Herssen S5.0 + `intro`.
- New effect: Mornye S6.0, +400 % DMG Bonus on Critical Protocol, was dropped as unscopable.
- 17 more clauses go from their category to the one key they name: Mornye S5.0, Anna S5.0, Jinhsi S5.0 and IH1.0, Rover: Electro S4.0, Yangyang S5.0, Jiyan SK0.0, Rover: Aero S5.0, Qiuyuan S3.0, Sigrika S5.0, Lumi S3.0, Luuk Herssen S2.0 and SK0.0, Lucielle S6.0 and S6.1, Camellya S3.0 and S5.0. Lucielle S6.1 (Crit. DMG) had no category.

**[Verification Method]**
- Three blind agents on the five multi-move scopes: client tables (research) and kit prose confirm all five; the second table check confirms four and leaves Carlotta SK0.0 undetermined. Not tested in game.
- LOCK A: only those 24 effects change.
- LOCK B: 28 of 412 kept teams move, all with Carlotta, +2.72 % to +4.47 %, none fall; 4 of 416 suggestions are replaced by Carlotta teams. Sequence values move for Carlotta, Lupa, Mornye (S6 team gain +1.6 % → +12.3 %), Rebecca, Lumi, Luuk Herssen and Cantarella (new team).

**[Residual Risks]**
- Final Bow is still armed by the Imminent Oblivion cast and never ends, not by full Substance and Twilight Tango; the +80 % now also reaches Era of New Wave through it.
- Lingyang IH0.0, Changli S3.0 and Jianxin S4.0 use sentence forms the binder does not read and stay on their category.
- `skill-join.json` appears to swap Lupa's skills 1207612 and 1207513 (Dance With the Wolf / Climax); found by the research agent, not fixed here.

**[Updated Docs]** `.claude/rules/invariants-effects.md`, `docs/history/rules/invariants-effects.md`, `docs/specs/ROADMAP.md`.
