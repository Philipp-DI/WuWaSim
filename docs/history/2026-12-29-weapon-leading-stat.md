# 2026-12-29 — Where a weapon's always-on stat comes from

In plain terms: the game client never works out a weapon's always-on bonus. It shows totals the server sends, and carries the bonus only as tooltip text.

**[Files Changed]** `weapon-buffs.js`, `tools/preprocess/weapon-tooltip-values.mjs` (new), `preprocess.mjs`, `weapon-picker.js`, `compare-v2.js`, `tests/weapon-buffs.test.mjs`, `data/wuwa-data.json`; rules, principles and their history.

**[Logic Altered]**
- The guess "most likely lives in the ability blueprints" is withdrawn.
- "Gain {0} Attribute DMG Bonus" is read: Verity's Handle gets its 12 %.
- `applyTooltipValues` compares every weapon row with the tooltip. Where they differ the tooltip value is used and `weapon.valueConflicts` lets the UI show both. Found: Dauntless Evernight, Commando of Conviction (ranks 2-4, tooltip used), Novaburst (data kept, stat sheet).
- A weapon whose text reads as nothing must be on a hand-checked list, else the test fails.

**[Verification Method]** Two research agents and two blind verifiers per claim, on the 4.0 export:
- No grant row for any weapon that opens with an unconditional stat. Raw tables, two verifiers: 0 of 68 and 0 of 65 (the second left out 21010114, 21030086 and 21050126, whose text it found empty). CONFIRMED twice. 15 weapons have an empty `Effect` at every rank.
- The client applies no such stat; totals come from the server. Decompiled C#, two verifiers: CONFIRMED twice. `CharacterAttributeComponent.InitFromPbData`, `RoleInstance.RefreshRoleAttr`, `BaseAttributeComponent.IsWritableAttribute` / `AddModifier` (guard re-read in the main session).
- Same path for base stats, weapon main and secondary stat, echo stats, skill-tree nodes and sonata sets: CONFIRMED by one verifier and one researcher. Those ship a readable copy (`phantomfetter.AddProp`, `skilltree.Property`, ...); `WeaponReson` has no such column.

**[Residual Risks]**
- That the server adds the stat is by elimination: no server code, traffic, encrypted native code or full blueprint search.
- Why only this stat lacks a readable copy is unknown. "Only triggered effects ship as buffs" fails: echo main-slot bonuses are permanent buff rows.
- The value rests on the tooltip, which has been wrong before (Novaburst). Not measured on the stat sheet.

**[Follow-up, same day]**
- `weaponPassiveStats` rewritten as one strict sentence shape plus exact stat names. The old reader also paid conditional openers as always-on, so 26 weapons got a bonus twice, or a wrong one (Healing Bonus as skill DMG). Of 97 weapons: 26 drop the false bonus, Verity's Handle gains its own, 70 identical. The Lumingloss "Skill DMG passive" test asserted the bug and is deleted.
- LOCK A: only the three weapons with a tooltip conflict moved. LOCK B: 119 of 416 team entries moved (-2.7 % to +2.5 % `teamDps`), 8 replaced, 6 resonators got another top team. Verity's Handle replaces Moongazer's Sigil on Jianxin, Iuno and Youhu.
- Weapon selection fixed. `team-rank.js` compared weapons without substats, `suggested-build.js` with one shared set, and both tuned only the winner. Iuno: Verity's Handle led by 0.13 % untuned; tuned, Moongazer's Sigil wins by 1.2 %, also in all eight of her suggested teams. Both now use `tools/optimize/gear-search.js`: tune each sonata's leader, then the winning sonata's weapons within 10 %. Tuning every close pair instead agreed on 53 of 54 resonators (Cartethyia 0.13 % better) and took the team-rank test from 312 s to 490 s.
- LOCK B again: 9 of 54 resonators changed gear (Iuno and Jianxin to Moongazer's Sigil). Of 416 team entries 259 are the same, 141 moved (-0.05 % to +14.2 %, one down), 16 replaced; 7 resonators got another top team. The six suggested builds did not move.
- Iuno's Moongazer DEF ignore reaches only her Liberation-type hits (+22.0 % each); 0 % on her Basic, Skill, Intro, Outro and on teammates. Each such move's rate equals, or sums from, type 2 rows of the game's damage table.
- Shorekeeper keeps Stringmaster. She has no practice teammates, so she is judged on her own damage; her party Crit buff is #142.
- Rule "Delete first" added to `.claude/rules/code-style.md` (maintainer).
- Two maintainer rules recorded: "Tooltip and data disagree: show both", "In-game tests are a last resort".

**[Updated Docs]** `CLAUDE.md`, `docs/PRINCIPLES.md`; the weapon rule row; its old text is in `docs/history/rules/`.
