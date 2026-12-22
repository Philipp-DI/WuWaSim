# 2026-12-22: Conditional Outro grants pay only when their condition holds (#126)

**[Files Changed]**
- `tools/extract/extract_outro_buffs.py`: each route now carries `triggers`, the passive triggers that must fire for it to be taken. A passive edge (EE35) records its passive's trigger. A premature-expiry edge records what removes the row (EE5 GoalType 2 removers, via the passives that add them). A `targetTags` gate also carries `targetType`, `isExist` and `grantedBy`, the buffs granting each tag or one of its children. `data/outro-buffs.json` was regenerated: additions only, and the existing fields didn't change.
- `tools/preprocess/outro-buffs.mjs`: emits `enemyStatusGate` / `inflictGate`, reading status ids against `data/status-damage.json`. Adds two new refusal reasons, `outroEnemyStateUnmodelled` and `outroTriggerUnmodelled`.
- `src/core/team-sim.js`: adds `outroGateOpen`. Both `amplifyFor` callers pass `enemyStatuses`.
- `tests/outro-buffs.test.mjs` and `tests/outro.test.mjs`: new #126 sections.
- `data/wuwa-data.json` (LOCK A) and `data/wuwa-meta.json` (LOCK B).
- `.claude/rules/invariants-team-gear.md` and `docs/ARCHITECTURE.md`.

**[Logic Altered]**
- Hiyuki's 20 % Glacio needs Glacio Chafe on the enemy (stack gate on 10011000). Cartethyia's 17.5 % Aero needs any of the six statuses (requirement 9, HasAnyTag, read from ExtraEffectLibrary/Base.js case 9).
- Rover: Electro's 25 % needs the incoming member to inflict one of the six. Electro Core 1309800010 is removed by 2002204804, which passives 2002204802/03 add when their holder applies one of the six (BuffInstigator/BuffAddFailure triggers, Owner).
- Yangyang: Xuanling's 20 % Havoc needs the incoming member to inflict Havoc Bane (passive 2002205003).
- Two grants are refused (CLAUDE.md, "Conditional effects default OFF"):
  - Zani: Heliacal Ember 150721020 has no timeline in the sim.
  - Lucy: Hack - Shifting is buff 3180, which the sim doesn't track, and its trigger formula tests an owner tag.
- Simplification (timing): a gate is decided once, at the segment's start. The enemy-status set is "present then" plus the member's own inflicts. An inflict gate opens at the swap. Cost: unmeasured.

**[Verification Method]**
- Tests were written first. The preprocess pins failed (8), as did the two negative team-sim pins. After the change, both pass.
- LOCK A: only the six resonators' `outroBuffs` / `outroBuffRefusals` changed.
- Advance statement, written before LOCK B: no team rises. Zani and Lucy teams fall 0–8 %. Rover: Electro and Yangyang: Xuanling teams fall 0–8 % where the incoming member inflicts no listed status. Hiyuki and Cartethyia teams fall 0–1 %. Solo is unchanged.
- LOCK B on roadmap-frontier 62f1d4b: 62 teams fall and none rise. The numbers match the earlier runs on a5d1ce9 and be9782a exactly. Solo `characters` didn't change.
  - Worst: Iuno>Zani>Lucy −8.83 % (Lucy −13.68 %, Iuno −11.72 %). This is **outside the stated 0–8 %**; the maintainer accepted it on 2026-12-22.
  - Lucy>Camellya teams fall up to −5.39 %. Phoebe>Zani teams fall up to −4.56 % (Phoebe −6.3 to −8.2 %). Yangyang: Xuanling teams fall up to −2.19 % (Roccia and Danjin inflict no Havoc Bane).
  - Hiyuki and Cartethyia teams: 0.00 %. Rover: Electro is in no meta team.
  - Six suggested teams were replaced. In `sequenceEval`, the best teams for 1506 and 1608 changed.

**[Residual Risks]**
- Yangyang: Xuanling's grant has no duration of its own. It likely ends with its 20 s parent (BuffAction `111#2002205003`, undecoded), so the sim still credits it for the whole turn.
- Rover: Electro's inflict must land within the Core's 20 s, and his 14 s runs from the inflict, not from the swap.
- The 1310 copy (female table) isn't in the dataset.

**[Updated Docs]** `.claude/rules/invariants-team-gear.md`, `docs/ARCHITECTURE.md`.
