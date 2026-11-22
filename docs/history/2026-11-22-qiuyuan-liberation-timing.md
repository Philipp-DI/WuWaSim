# 2026-11-22 — Qiuyuan's Liberation timing: the bullet chain follows damage dispatch (#78)

## In plain terms

Qiuyuan's Liberation was timed off the wrong animation, his hold-Skill landing
(0.15 s, no freeze). The game's Liberation bullet does not deal his Liberation
damage directly. It deals a "dispatcher" damage row whose `Condition` runs
`ExecDamage` on the real damage id, and the bullet chain did not follow that
hop. With no animation found, the skill-row fallback matched the damage id's
prefix against row ids and hit row `1411230`, his hold-Skill landing, by
coincidence. The chain now follows `ExecDamage`, the way the client does.
Qiuyuan's Liberation is `AM_Burst01`: a 3.8333 s step with a 3.8333 s freeze
and its hit at 3.5 s.

The rule is general, so it also re-times 31 other keys on 14 other resonators.
15 of those keys had no timing before and now do. Two maintainer decisions
come with it:
- A measured 0 s step now lasts until its damage has landed. Before, it fell
  to the per-type estimate.
- Thunder Bane is a proc that rides 19 animations, so it is refused instead of
  timed off any one of them.

225 of 416 ranked teams move against the #24 follow-up commit (0054dba), all within the accepted set below.

## Verification of the finding (CLAUDE.md, "Verified means independently derived")

Three blind runs, compared by the main session (coordinator):

1. **Research agent** (worktree `issue-78`). Census by experiment on the
   client export and the extraction artifacts. Verdict CONFIRMED.
   - The skill-row fallback picked row `1411230` because
     `resolveSkillId("1411230001")` takes the longest exact prefix.
   - The bullet chain found only the story bullet `1411910000`
     (【剧情】). Its montage `AM_JuQing_Burst01` is non-combat and is dropped.
   - The real chain is `AM_Burst01` → bullet `1411300001` 仇远-共鸣解放-伤害 →
     damage `14112300010`. That row's Condition runs `ExecDamage 1411230001`
     when the attacker lacks a tag, and `1411230011` when it has it.
   - `1411230001` is Sundering Strike, 400 % at level 1: BinData skill
     `1004103` (SkillType 3) DamageList, and nanoka's kit.
   - Client semantics: `BaseDamageComponent.ExecuteBulletDamage` →
     `ExpressionTreeModel.ExecDamage` re-enters with the same `BulletEntityId`.
2. **Verifier 1 and verifier 2.** Independent sources: client tables and
   JavaScript, the extracted timing JSON, the kit text. Both CONFIRMED.

No disagreement was left to settle.

## Census: skill-row entries whose row genre differs from the key's type

Committed artifact before the change: 173 skill-row entries, 86 of them with a
genre that differs from the key's type. Classes, from the research findings:

| Class | Count | What it means | Examples |
| --- | --- | --- | --- |
| A | 49 | The row is right. Only the genre label differs: the documented SkillGenre impurity (input vs mechanic) | forte, mid-air and dodge-counter keys |
| B | 6 | Wrong row; the bullet chain names the right one | 1411 `liberation` → `1411300`; 1208 `forte_basic_seraphic_execution_5` → `1208006`; 1208 `flamewing_verdict_1-3` → `1208020-022`; 1508 `sawring_blitz_2_discordance` → `1508412` |
| C | 1 | Wrong row by a longest-prefix tie | 1413 `basic_stringblade_1`, see Residual Risks |
| D | 4 | Right skill, but the row cites only the lead-in phase | |
| E | 3 | Undetermined | 1202 `heavy` ×2, 1412 `runic_outburst` |
| F | 23 | Consistent by name and id, but no bullet evidence | |

After the change, 56 skill-row entries remain and 26 of them have a genre that
differs from the key's type. Each one is listed with its reason in
`tests/skill-row-genre.test.mjs`, which fails on a new unexplained mismatch and
on a stale exception.

## The two values reviewed before landing

- **Chisa `forte_heavy_sawring_blitz_2_discordance` (1508): settled.**
  - Its ids `15084020020`/`15084020030` are dispatch targets of
    `1508402002`/`1508402003`. Those are bullets "[单次]电锯普攻2-开车甩尾" and
    "[2次]电锯普攻2-甩尾连锯", fired from `AM_Sp_Attack05_Ex`/`AM_Sp_Attack03_End`.
  - The DT_SkillInfo row is `1508412` 电锯第2段-开车甩尾.
  - The next skill can be queued at 0 s in that animation, and its damage has
    landed by 0.1333 s.
  - The old 0.5667 s came from `AM_Sp_Attack05`, which fires none of this
    key's damage.
  - Maintainer decision: a 0 s step lasts until its damage has landed, so the
    value is 0.1333 s.
- **Rover: Electro `forte_heavy_thunder_bane` (1309): refused.**
  - The kit text says it triggers "each time [Thrum of All Sounds] hits".
  - Its damage `13091110500` is reached through dispatch row `1309111050`.
    That row is a child bullet summoned by 37 parent bullets across 19 Thrum
    animations on 16 DT_SkillInfo rows.
  - Every candidate animation would be a guess. The old 2.0333 s came from
    `AM_Skill02_Ground`, which fires none of it.
  - Refused through `timing-overrides.json` `noOwnAnimation`. The key now uses
    its per-type estimate (1.6 s), and the reason is printed in the
    timing-gaps report.

## Accepted expectation (maintainer, 2026-11-22)

The rule is general, and the maintainer accepted the widened scope:
- the 32 keys whose effective step changes, on 15 resonators (Qiuyuan's
  Liberation included);
- three Chisa keys whose effective step moves only because the bullet chain
  now supplies when their damage lands: `sawring_blitz_2` 0.5667 → 0.8565,
  `sawring_blitz_3_hold` 0.777 → 1.04,
  `chainsaw_mode_dodge_counter_hold` 0.5667 → 0.8565;
- the new freezes, including Shorekeeper's `illumining_form` ×2 at 2.5 s.
  That freeze used to be dropped by the shared-skill-row rule. It now comes
  from the animation `AM_Skill02`.
- the 0 s step rule.

In total: 21 resonators' data and 225 ranked teams (226 when first measured against 70c68fd).

**0 s step rule, before → after (`wuwa-data.json` `stepDuration`):**

| Key | Before | After |
| --- | --- | --- |
| 1508 `forte_heavy_sawring_blitz_2_discordance` | 0.5667 extracted (wrong montage) | 0.1333 (`resolvesAt`) |
| 1308 `heavy_huntress` | 1.4 estimate | 0.5336 (`resolvesAt`) |
| 1308 `basic_tactical_dodge_huntress` | 0.55 estimate | 0.3 (`resolvesAt`) |
| 1103 `heavy` | 1.4 estimate | 1.4 estimate: its damage lands at 0 s, so there is no landing time to use |

None of these four keys is in a reference rotation, so the meta does not move
for them.

**Effective step, before → after, every changed key** (max of step and
damage-landing time):

| Resonator | Key | Before → after |
| --- | --- | --- |
| 1108 | `heavy_fore` | 1.3333 → 0.3333 |
| 1108 | `midair_plunging_fore` | 0.6 → 0.3 (new extraction) |
| 1108 | `skill_petalfall` | 0.5 → 0.6 |
| 1109 | `liberation_clear_as_day` | 1.8 → 4.4333, freeze 4.4333 (new) |
| 1109 | `liberation_letting_it_go` | 1.8 → 0.9675 (new) |
| 1109 | `forte_heavy_oblivion` | 1.6 → 2.0333 (new) |
| 1208 | `liberation_hellfire_absolution` | 1.8 → 3.2577, freeze 3.5 (new) |
| 1208 | `forte_basic_seraphic_execution_5` | 0.8995 → 1.2175 |
| 1208 | `forte_heavy_flamewing_verdict_2` | 0.4863 → 0.2655 |
| 1208 | `forte_heavy_flamewing_verdict_3` | 0.4863 → 1.1663 |
| 1208 | `hellsent_barrage_plunging_attack` | 1.6 → 0.1014 (new) |
| 1208 | `hellsent_barrage_sustained_fire` | 1.6 → 1.8 (new) |
| 1210 | `forte_heavy_seraphic_duet_encore` | 1.6 → 2.41, freeze 1.08 (new) |
| 1210 | `forte_heavy_seraphic_duet_overture` | 1.6 → 2.41, freeze 1.08 (new) |
| 1211 | `skill_banish_breakdown_form_1` | 1.3 → 0.8718 (new) |
| 1211 | `liberation_final_act_breakdown_form` | 1.8 → 2.8555, freeze 2.19 (new) |
| 1212 | `skill_netherworld_traverse` | 1 → 0.2333 |
| 1212 | `skill_afterlife_s_guide` | 1.1 → 0.1667 |
| 1306 | `liberation_sublime_is_the_sun_everbright_protector` | 0.5333 → 3.6667, freeze 3.6667 |
| 1306 | `forte_heavy_undying_sunlight_plunge` | 0.9333 → 1.2333 |
| 1309 | `thrum_of_all_sounds_aero_plunging_attack` | 0.5667 → 0.2039 |
| 1309 | `forte_heavy_thunder_bane` | 2.0333 → 1.6 estimate (refused) |
| 1311 | `answering_form_realm_wanderer` | 1.6 → 1.9 (new) |
| 1311 | `answering_form_realm_protector` | 1.6 → 1.9 (new) |
| 1311 | `illumining_form` ×2 | step unchanged, freeze → 2.5 |
| 1312 | `intro_unfurled_canopy_whirling_thunder_unison` | 1.6789 → 1.3762 |
| **1411** | **`liberation`** | **0.1542 → 3.8333, freeze none → 3.8333, hit at 3.5** |
| 1508 | `sawring_blitz_2_discordance` | 0.5667 → 0.1333 |
| 1508 | the three landing-time keys above | |
| 1509 | `forte_basic_iridescent_splash` | 0.6 → 0.2036 |
| 1509 | `forte_basic_visual_impact` | 0.6129 → 0.8787 |
| 1511 | `liberation_netrunner_override` | 1.8 → 1 (new) |
| 1511 | `liberation_old_net_deep_dive_override` | 1.8 → 1 (new) |
| 1610 | `midair_feather_sword_stance` | 0.5333 → 0.3 |

## Number-change proof

### LOCK A (`npm run data`)

- `data/wuwa-data.json` changes only `autoSkillMap` timing fields:
  `stepDuration`, `stepDurationRule`, `resolvesAt`, `firstDamageAt`,
  `damageCount`, `damageBeforeNextAtt`, `nextAttAt`, `freezeTime`,
  `freezeSource`, `interruptLevel`, `staminaCost`, `switchBehavior`,
  `timingSource`.
- Every key that changed belongs to one of the 21 resonators above.
- No other top-level section changes.
- `data/hit-map.json` differed only in line endings and was restored.

### LOCK B (`npm run meta`, against 0054dba)

The baseline is 0054dba ("Data/#24 follow-up"): main at a7da82d plus #24's
missed regeneration. Against it, this change alone moves:

- Changed: `generatedAt`, `engineHash`, `teams` and `sequenceEval`.
  `engineHash` moves because `data/wuwa-data.json` is an engine data file.
  `characters`: 0 changed.
- Teams: 225 of 416 ranked teams change DPS, 13 teams enter and 13 leave the
  rankings, and 24 of 52 sequence evaluations change.
- Every moved team contains one of the accepted 21 resonators. Checked: 0 moved
  teams without one.

**Why these numbers differ from the first table** (taken against 70c68fd):
main's #35, #113, #93 and #24 changed team buffs and timings underneath, so
the same timing changes now move teams by different amounts. Denia's
largest single-team gain, for example, went from +9.30 % to +14.40 %. The
#24-only part is recorded in `2026-11-22-row-hit-overreach.md`, under
"Follow-up".

### Per-resonator before / after

Each resonator's own DPS in its top-ranked team, 0054dba → this change. Rows
that move more than 0.6 %:

| Resonator | Top team | Own DPS | Team DPS |
| --- | --- | --- | --- |
| Denia (1211) | 1508-1211-1210 | 19,265 → 20,971 (+8.86 %) | 81,483 → 85,742 (+5.23 %) |
| Brant (1206) | 1206-1211-1210 | 8,559 → 9,273 (+8.34 %) | 75,218 → 79,221 (+5.32 %), new top team |
| Chisa (1508) | 1508-1211-1210 | 9,349 → 10,046 (+7.46 %) | +5.23 % |
| Jianxin (1405) | 1405-1211-1210 | 3,219 → 3,415 (+6.09 %) | 53,305 → 56,918 (+6.78 %), new top team |
| Sigrika (1412) | 1307-1411-1412 | 35,384 → 33,317 (−5.84 %) | 54,130 → 52,195 (−3.57 %) |
| Aemeath (1210) | 1508-1211-1210 | 53,592 → 55,502 (+3.56 %) | +5.23 % |
| Lucy (1511) | 1308-1209-1511 | 60,015 → 61,542 (+2.54 %) | +2.11 %, new top team |
| Galbrena (1208) | 1206-1205-1208 | 21,808 → 21,259 (−2.52 %) | −2.38 % |
| Xiangli Yao (1305) | 1209-1509-1305 | 61,439 → 59,918 (−2.48 %) | −2.14 % |
| Lucilla (1109) | 1508-1109-1108 | 8,480 → 8,664 (+2.17 %) | +2.16 % |
| Hiyuki (1108) | 1508-1109-1108 | 60,911 → 62,228 (+2.16 %) | +2.16 % |
| Taoqi (1601) | 1601-1205-1210 | +1.92 % | +1.92 % |
| Mortefi (1204) | 1204-1307-1511 | −1.68 % | +1.64 % |
| Lupa (1207) | 1207-1209-1210 | +1.63 % | +2.26 % |
| Suisui (1110) | 1110-1509-1108 | −1.52 % | −1.54 % |
| Chixia (1202) | 1206-1509-1202 | −1.50 % | −1.50 % |
| Luuk Herssen (1510) | 1209-1509-1510 | −1.37 % | −1.08 % |
| Calcharo (1301) | 1209-1509-1301 | −1.32 % | −1.28 % |
| Iuno (1410) | 1308-1410-1306 | +0.83 % | +0.48 % |
| Augusta (1306) | 1307-1308-1306 | +0.81 % | +0.34 % |
| Mornye (1209) | 1209-1509-1510 | −0.79 % | −1.08 % |
| Lynae (1509) | 1209-1509-1510 | −0.78 % | −1.08 % |
| Yangyang (1402) | 1508-1402-1108 | −0.68 % | −0.69 % |
| Yinlin (1302) | 1302-1508-1108 | −0.63 % | −0.64 % |
| **Qiuyuan (1411)** | 1307-1411-1412 | **17,836 → 17,836 (0.00 %)** | **54,130 → 52,195 (−3.57 %)** |

Largest single-team movers:

| Member | Change | Team |
| --- | --- | --- |
| Denia | +14.40 % | 1110-1211-1210 |
| Buling | +13.54 % | 1307-1211-1210 |
| Mortefi | +12.87 % | 1106-1204-1306 |
| Verina | +11.93 % | 1503-1211-1210 |
| Suisui | +9.07 % | 1110-1211-1210 |
| Mornye | +8.90 % | 1209-1211-1210 |
| Aemeath | +8.64 % | 1307-1211-1210 |
| Brant | +8.34 % | 1206-1211-1210 |
| Cantarella | +8.18 % | 1607-1211-1210 |
| Iuno | +7.59 % | 1410-1211-1210 |
| Chisa | +7.46 % | 1508-1211-1210 |
| Chixia | +7.35 % | 1206-1211-1202 |
| Qiuyuan | −2.36 % (his worst) | 1410-1411-1208 |

**Qiuyuan:** step 0.1542 → 3.8333 s, freeze none → 3.8333 s. In his top team
his own DPS does not move. His whole Liberation is frozen, so the longer step
costs no in-game time; this is a hypothesis, unverified. His teammates
lose DPS (Sigrika −5.84 %, team −3.57 %), and the cause of that is not traced.

## [Files Changed]

- `tools/extract/damage-dispatch.mjs` (new): reads each damage row's
  `ExecDamage` targets and closes a bullet's damage ids over them.
- `tools/extract/skill-genre.mjs` (new): the SkillGenre table, moved out of
  `build-skill-join.mjs`.
- `tools/extract/map-timings.mjs`:
  - uses the closed bullet → damage map (comment: why it is not in the scanner);
  - stamps `sourceSkillGenre` on skill-row entries;
  - honours `noOwnAnimation`;
  - lists refusals in the gaps report.
- `tools/extract/build-skill-join.mjs`: imports the genre table.
- `tools/preprocess.mjs`: a 0 s measured step takes `resolvesAt`, with
  `stepDurationRule: 'resolvesAt'`.
- `data/timing-overrides.json`: adds the `noOwnAnimation` section (Thunder
  Bane) and updates its `_doc`.
- Regenerated: `data/actionable-times.json`, `data/skill-join.json`,
  `data/wuwa-data.json`, `data/data-version.json`, `data/wuwa-meta.json`.
- `tests/damage-dispatch.test.mjs`, `tests/skill-row-genre.test.mjs` (new).
- `tests/target-stacks.test.mjs`: "her Liberation freezes the clock" now
  compares to 1e-9 s instead of with `===`. Galbrena's Liberation took its
  measured 3.2577 s step and full freeze, and `deriveGameTimes` (`endTime`
  minus the running freeze sum) lands it one float ulp off its `gameStart`
  (4.907599999999999 vs 4.9075999999999995). The step is fully frozen, so
  the claim still holds.
- `docs/TIMING_MODEL.md`, `docs/specs/ROADMAP.md`, this file.

## [Logic Altered]

- **Bullet chain.** A bullet now also applies the targets of every dispatcher
  damage row it deals (exact ids from `data/bindata/damage.json`).
  Route counts: bullet chain 947 → 1,078, skill row 173 → 56.
- **Refusal.** A curated `noOwnAnimation` key is refused by both routes.
- **0 s steps.** In preprocessing, a measured 0 s step falls back to the key's
  damage-landing time. When there is none, the per-type estimate stays.
- **Skill join.** It now joins `1411300 → liberation` (montage route, which
  carries the Liberation's Energy spend). 30 row joins change in total: gauge
  cast rows resolved 188 → 192, five joins dropped.

## [Verification Method]

- Tests first: `tests/damage-dispatch.test.mjs` and
  `tests/skill-row-genre.test.mjs` were watched failing against the committed
  data (9 and 321 failures), and the 0 s pins failed before the preprocess
  change. All pass after regeneration.
- Experiment reproduction: an unmodified `map-timings.mjs` reproduces the
  committed `actionable-times.json` exactly, apart from `generatedAt`.
- The full checks (sweep, `npm run lint`, `npm test` last) are recorded in the
  commit message.

## [Residual Risks]

- **The dispatch edge is applied only in `map-timings.mjs`.**
  `chain-extra-hits` (preprocess) and `extract_buff_facts.py` still read the
  unclosed `bulletDamageIds`. A bullet-scoped buff or extra hit that resolves
  through a dispatcher may still miss its key. That would be a separate
  number-changing step and is unmeasured.
- **`1411230 → liberation` is still joined** by build-skill-join's damage-id
  prefix route. It is harmless to gauge income today (the row has no gauge
  rows), but it is a wrong statement.
- **Five skill-join rows lost their join and need review:** Denia `1211053`
  (genreSingleton), `1312041`, `1510602`, `1109103`, `12102103`.
- **The S3 variant is not modelled.** `1411230011` (900 %, gated by an
  attacker tag) is probably S3 "O Blade, I, Who Save No More"; this is a
  hypothesis, unverified. No hit-map key carries it.
- **Class E entries stay undetermined:** 1202 `heavy` ×2 and 1412
  `runic_outburst`.
- **To be filed:** the issue draft below.

> **Qingxiao `basic_stringblade_1` takes her Heavy Attack 2 timing**
>
> **Category:** bug.
>
> **Current behavior:** in `data/actionable-times.json`,
> `1413.basic_stringblade_1` uses the skill-row route with
> `sourceSkillId 14130100` (重击2, genre heavy, `AM_Skill02`), `stepDuration 3`
> and `freezeTime 3`. Its hit ids are `1413010010`/`1413010011`, and two rows
> are prefixes of them:
> - `1413010` 普攻1: genre basic, `AM_Attack01`, 2 hits at 0.2467/0.3475 s,
>   next skill at 0.4333 s, no freeze;
> - `14130100`.
>
> `resolveSkillId` (`tools/extract/skill-row-id.mjs`) prefers the longer
> prefix. The key label "Basic Attack: Stringblade Stage 1", the BinData
> skill-tree SkillType 1 and the damage Type 0 all say Basic.
> `forte_heavy_heaven_s_reckoning_ephemeral_transcendence` (11-digit ids
> `14130100xxx`) is correctly on `14130100`.
>
> **Desired:** a general tie rule. When more than one row is a prefix, prefer
> the row whose genre or hit count agrees with the key, otherwise refuse.
> Measure it across the skill-row route and build-skill-join's damage-id
> route, then remove the exception in `tests/skill-row-genre.test.mjs`.
> This is a number change for Qingxiao only: Basic 1 goes from 3 s plus a 3 s
> freeze to about 0.43 s. Found in the #78 census.

## [Updated Docs]

- `docs/TIMING_MODEL.md`:
  - new paragraph "Dispatch is the chain's last hop (#78)", covering the
    refusal and the 0 s step rule;
  - route counts struck and updated (883 → 1,078, 141 → 56).
- `docs/specs/ROADMAP.md` §5: the #78 line struck and marked done.
