# 2026-11-22 — Kumokiri's team grant gets its recipient gate (#93)

## In plain terms

Kumokiri says "when Resonators in the team inflict Negative Statuses, **they**
gain 24% All-Attribute DMG Bonus". The game gives that bonus to whoever
inflicted the status. The sim gave it to every teammate, and to the wielder,
whether or not they inflicted anything. Now a member gets it only if they
inflict one of the statuses the game's own trigger lists. For Kumokiri that is
the six element statuses (Glacio Chafe, Fusion Burst, Electro Flare, Aero
Erosion, Spectro Frazzle, Havoc Bane). Tune Rupture and Tune Strain do **not**
count. Forged Dwarf Star has the same shape. Its trigger lists Fusion Burst and
Tune Strain - Shifting, so a Tune Strain inflicter does get Forged Dwarf Star's
24% ATK.

Teams with members who inflict nothing lose damage. Mornye, who inflicts only
Tune statuses, loses Kumokiri entirely. The optimizer then re-gears seven
resonators away from Kumokiri, and two of them (Augusta, Jiyan) gain personal
damage from the switch. That is why 24 teams move **up**.

## Expectation (stated in advance, widened by the maintainer)

Drafted before the change: only Kumokiri or Forged Dwarf Star teams move, and
only down.

- Kumokiri wielders who inflict nothing (Lupa, Calcharo, Jinhsi, Augusta, Jiyan,
  Lumi, Taoqi) lose their own 24%.
- Teammates who inflict nothing lose about 10–11% of their damage.
- Teams where nobody inflicts (Baizhi>Youhu>Augusta, Baizhi>Youhu>Calcharo)
  lose about 11%.
- Teams where everyone qualifies, and teams without either weapon, do not move.

The first LOCK B run moved teams **up** (Augusta and Jiyan teams), which is
outside that statement, so the step stopped and was reported.

Maintainer decisions (2026-11-22):
1. **Widened:** teams whose carry the optimizer re-gears (Augusta and Jiyan →
   Thunderflare Dominion, etc.) may move up.
2. **Follow the data on Tune statuses.** Kumokiri's gate is its
   `TriggerPreset[1]` list as extracted, so Tune Strain and Tune Rupture do not
   qualify. Forged Dwarf Star keeps `['fusion_burst', 'tune_strain']`.
   **This supersedes the 2026-11-21 triage decision**, which had kept Tune
   statuses counting for Kumokiri as a hypothesis.
   - Evidence (ConfigDB `db_PassiveSkill`): Kumokiri's inflict triggers
     (`110036106`/`110036107` and their rank siblings, `BuffInstigatorTrigger` /
     `BuffAddFailureTrigger`, `InstigatorType: Attacker`) list
     `10011000#10021000#10031000#10041000#10051000#10061000`, the six element
     status buffs only.
   - Forged Dwarf Star's trigger (`110049103` and siblings) lists
     `10021000#3160` and so names Tune Strain - Shifting explicitly when the
     game wants it to count.

So the final expectation:

- Kumokiri and Forged Dwarf Star teams move down by the gated amount. That
  includes Mornye's own copy, and any second Kumokiri copy a teammate used to
  stack on her.
- Teams where the optimizer re-gears a former Kumokiri wielder may move either
  way.
- Every other team is byte-identical.

## Number-change proof (ROADMAP §2)

Baseline: `data/wuwa-meta.json` at `878fe51`. Its `engineHash` was checked
fresh against that tree. Earlier runs against `cb25894` and `70c68fd` gave the
same re-gear set and the same scope; the deltas against those runs are
explained under "Delta vs the 70c68fd run". "After" is this commit's regenerated meta.

### LOCK A

- `wuwa-data.json` gains only `recipientInflicts` on 35 grants: Kumokiri 6 × 5
  ranks, Forged Dwarf Star 1 × 5 ranks. `generatedAt` also changes.
- `external-buffs.json` has the same 35 additions. It was re-extracted from the
  3.7 export; a re-extraction before the change was byte-identical apart from
  `generatedAt`.

### LOCK B, summary

- **Team builds re-picked (`memberBuilds`):**

  | Resonator | Weapon |
  | --- | --- |
  | Lupa | Kumokiri → Wildfire Mark |
  | Mornye | Kumokiri → Starfield Calibrator |
  | Jinhsi | Kumokiri → Ages of Harvest |
  | Augusta | Kumokiri → Thunderflare Dominion |
  | Jiyan | Kumokiri → Thunderflare Dominion |
  | Taoqi | Kumokiri → Wildfire Mark |
  | Calcharo, Lumi | keep Kumokiri (other build fields changed) |

- **`characters`:** only Jinhsi changes. Her reference and suggested weapon go
  from Kumokiri to Ages of Harvest (361 leaves).
- **`sequenceEval`:** 805 leaves across 33 resonators.
- **Team rows:**
  - 140 teams present before and after changed DPS: 114 down, 26 up.
  - All 26 up-movers contain Augusta or Jiyan, each re-geared to Thunderflare
    Dominion.
  - 39 rows left the rankings and 40 entered; 52 anchors' orders changed.
  - **Scope check (scripted):** 177 team rows changed their member damage, and
    every one contains a Kumokiri or Forged Dwarf Star wielder or a re-geared
    member. None falls outside.
- **Largest team drops:**

  | Team | Change | Members |
  | --- | --- | --- |
  | Taoqi>Jinhsi>Zani | −18.43% | Taoqi −26.9%, Jinhsi −16.1%, Zani −17.4% |
  | Taoqi>Carlotta>Lumi | −18.42% | Taoqi −27.0%, Carlotta −16.7%, Lumi −20.7% |
  | Taoqi>Cantarella>Jinhsi | −17.45% | Taoqi −26.4%, Cantarella −14.7%, Jinhsi −16.7% |
  | Taoqi>Changli>Calcharo | −15.32% | |
  | Mornye>Lynae>Calcharo | −14.96% | Mornye −41.5% |
  | Mornye>Carlotta>Lumi | −14.64% | |
  | Baizhi>Youhu>Calcharo | −11.70% | Baizhi −9.9%, Youhu −11.5%, Calcharo −11.8% |

- **Largest rises:**

  | Team | Change | Members |
  | --- | --- | --- |
  | Youhu>Verina>Augusta | +9.40% | |
  | Buling>Rebecca>Augusta | +9.09% | |
  | Youhu>Mortefi>Augusta | +9.05% | |
  | Baizhi>Youhu>Augusta | +7.96% | Augusta +13.6% on Thunderflare; Baizhi −9.8%, Youhu −11.5% |

### Delta vs the 70c68fd run

- **Re-gear set:** identical (the same 8 `memberBuilds`).
- **Scope:** unchanged.
- **Why some percentages moved:** main's #35 (status apply), #113 (Outro
  extractor) and #24 (matchRowHits) changed the baseline itself.
  - Absolute DPS moved, so a fixed 24% bonus is a different share of a
    member's damage. Jinhsi's mean baseline rose from 11,839 to 12,890, and her
    mean change shrank from −11.77% to −10.64%.
  - The rankings now hold slightly different team sets, so per-resonator team
    counts differ: Mornye 49 → 46, Carlotta 21 → 27, Iuno 43 → 36.
  - Mornye>Lumi>Lucy is no longer ranked at all.
- **Counts:** up-movers 24 → 26 (Buling>Rebecca>Augusta is new; still all
  Augusta or Jiyan).
- **Not a new mover:** Shorekeeper now appears among the unchanged. She enters
  main's rankings between `70c68fd` and `878fe51` (0 → 1 team row); which of
  the three commits added her was not traced.

### Per-resonator before/after

Mean member DPS over every team present in both metas. Resonators that are
unchanged in every shared team are omitted.

| Resonator | Teams | DPS before → after | Mean | Min | Max | Worst team |
| --- | --- | --- | --- | --- | --- | --- |
| **Mornye** | 46 | 3399 → 2171 | −35.84% | −41.80% | −32.82% | Mortefi>Mornye>Augusta |
| **Taoqi** | 11 | 5767 → 4523 | −21.71% | −26.98% | −18.73% | Taoqi>Carlotta>Lumi |
| **Lumi** | 7 | 8174 → 7031 | −14.00% | −20.65% | −12.35% | Taoqi>Carlotta>Lumi |
| **Calcharo** | 10 | 39513 → 34608 | −12.50% | −16.79% | −10.81% | Taoqi>Changli>Calcharo |
| **Jinhsi** | 7 | 12890 → 11507 | −10.64% | −16.74% | −7.75% | Taoqi>Cantarella>Jinhsi |
| Aalto | 8 | 5525 → 4988 | −9.74% | −13.98% | −8.82% | Aalto>Mornye>Jiyan |
| Lupa | 9 | 10380 → 9435 | −9.12% | −15.99% | −7.63% | Lupa>Chisa>Aemeath |
| Cartethyia | 15 | 12488 → 11691 | −6.35% | −14.53% | 0.00% | Mornye>Jiyan>Cartethyia |
| Rebecca | 15 | 11098 → 10468 | −4.96% | −12.66% | 0.00% | Rebecca>Mornye>Augusta |
| Lynae | 37 | 15950 → 15051 | −4.86% | −18.66% | 0.00% | Chisa>Lynae>Calcharo |
| Carlotta | 27 | 44200 → 42207 | −4.48% | −16.65% | 0.00% | Taoqi>Carlotta>Lumi |
| Yinlin | 9 | 4367 → 4184 | −4.22% | −10.71% | 0.00% | Yinlin>Iuno>Augusta |
| Iuno | 36 | 17744 → 16856 | −4.18% | −10.28% | 0.00% | Iuno>Lynae>Calcharo |
| Jianxin | 7 | 3492 → 3383 | −3.25% | −11.31% | 0.00% | Jianxin>Chisa>Hiyuki |
| Zani | 21 | 18322 → 17778 | −2.99% | −17.42% | 0.00% | Taoqi>Jinhsi>Zani |
| Zhezhi | 19 | 6861 → 6672 | −2.75% | −9.22% | 0.00% | Zhezhi>Chisa>Hiyuki |
| Luuk Herssen | 6 | 11746 → 11421 | −2.71% | −4.18% | 0.00% | Mornye>Denia>Luuk Herssen |
| Phrolova | 8 | 18057 → 17593 | −2.67% | −8.63% | 0.00% | Taoqi>Phrolova>Yangyang: Xuanling |
| Cantarella | 44 | 17677 → 17231 | −2.55% | −14.68% | 0.00% | Taoqi>Cantarella>Jinhsi |
| Baizhi | 8 | 2257 → 2194 | −2.47% | −9.90% | 0.00% | Baizhi>Youhu>Calcharo |
| Changli | 20 | 20674 → 20153 | −2.45% | −10.16% | 0.00% | Chisa>Changli>Aemeath |
| Brant | 39 | 8875 → 8656 | −2.35% | −9.12% | 0.00% | Brant>Lynae>Calcharo |
| Yangyang | 7 | 7195 → 7042 | −2.08% | −9.88% | 0.00% | Chisa>Yangyang>Hiyuki |
| Danjin | 8 | 5705 → 5599 | −2.03% | −10.53% | 0.00% | Chisa>Danjin>Yangyang: Xuanling |
| Youhu | 30 | 4313 → 4207 | −1.96% | −11.96% | 0.00% | Youhu>Mortefi>Augusta |
| Roccia | 14 | 12102 → 11917 | −1.75% | −9.89% | 0.00% | Chisa>Roccia>Hiyuki |
| Chixia | 7 | 11775 → 11559 | −1.68% | −6.42% | 0.00% | Brant>Denia>Chixia |
| Lingyang | 8 | 16570 → 16309 | −1.63% | −9.22% | 0.00% | Zhezhi>Chisa>Lingyang |
| Verina | 26 | 3668 → 3600 | −1.60% | −7.37% | 0.00% | Verina>Lynae>Calcharo |
| Buling | 33 | 2931 → 2878 | −1.54% | −7.69% | 0.00% | Buling>Rebecca>Augusta |
| Mortefi | 16 | 11504 → 11338 | −1.38% | −7.02% | 0.00% | Mortefi>Mornye>Augusta |
| Lucy | 39 | 38315 → 37715 | −1.35% | −10.41% | 0.00% | Chisa>Zani>Lucy |
| Hiyuki | 47 | 52733 → 52009 | −1.21% | −11.70% | 0.00% | Taoqi>Hiyuki>Changli |
| Rover: Aero | 16 | 3988 → 3933 | −1.21% | −9.69% | 0.00% | Rover: Aero>Jiyan>Cartethyia |
| Chisa | 27 | 10134 → 10008 | −1.17% | −9.65% | 0.00% | Lupa>Chisa>Aemeath |
| Yuanwu | 7 | 3786 → 3733 | −1.16% | −8.12% | 0.00% | Youhu>Yuanwu>Augusta |
| Xiangli Yao | 16 | 42703 → 42224 | −1.14% | −10.10% | 0.00% | Taoqi>Changli>Xiangli Yao |
| Galbrena | 6 | 25479 → 25183 | −1.14% | −6.85% | 0.00% | Mornye>Changli>Galbrena |
| Ciaccona | 8 | 6291 → 6216 | −1.11% | −8.86% | 0.00% | Rover: Aero>Ciaccona>Augusta |
| Sanhua | 8 | 3503 → 3472 | −0.79% | −6.34% | 0.00% | Sanhua>Mornye>Camellya |
| Denia | 10 | 19951 → 19790 | −0.75% | −3.80% | 0.00% | Mornye>Denia>Luuk Herssen |
| Suisui | 30 | 2887 → 2864 | −0.71% | −5.27% | 0.00% | Suisui>Aalto>Jiyan |
| Yangyang: Xuanling | 37 | 40681 → 40378 | −0.68% | −9.06% | 0.00% | Taoqi>Phrolova>Yangyang: Xuanling |
| Sigrika | 9 | 27869 → 27645 | −0.64% | −5.79% | 0.00% | Qiuyuan>Mornye>Sigrika |
| Lucilla | 8 | 8445 → 8386 | −0.63% | −5.01% | 0.00% | Lucilla>Mornye>Hiyuki |
| Encore | 9 | 13694 → 13604 | −0.54% | −4.83% | 0.00% | Mornye>Encore>Lucy |
| Aemeath | 34 | 44237 → 43964 | −0.49% | −3.89% | 0.00% | Mornye>Changli>Aemeath |
| Phoebe | 8 | 16401 → 16301 | −0.47% | −3.80% | 0.00% | Mornye>Phoebe>Zani |
| Camellya | 12 | 22999 → 22883 | −0.42% | −2.57% | 0.00% | Sanhua>Mornye>Camellya |
| Qiuyuan | 10 | 13449 → 13409 | −0.30% | −3.04% | 0.00% | Qiuyuan>Mornye>Sigrika |
| **Jiyan** | 21 | 30886 → 33275 | +7.57% | −3.03% | +10.08% | Chisa>Jiyan>Cartethyia |
| **Augusta** | 16 | 37950 → 43109 | +13.84% | +9.29% | +15.83% | Rebecca>Mornye>Augusta |

Shorekeeper, Rover: Havoc are unchanged in every shared team.

Jiyan and Augusta rise because of the Thunderflare Dominion re-gear. Jiyan's
worst case is Chisa>Jiyan>Cartethyia (−3.03%): he inflicts nothing, so he now
also loses Chisa's Kumokiri copy there.

Largest movers:

- **Mornye (−36%).** Decomposed on Mornye>Lumi>Lucy (3 passes, measured on the
  70c68fd tree; that team is no longer ranked at 878fe51):

  | Run | Mornye damage | Change |
  | --- | --- | --- |
  | Old builds, ungated | 306,734 | |
  | Old builds, gated | 237,974 | −22.4% |
  | New builds, gated | 179,611 | −24.5% more |

  - The −22.4% is the gate itself: Mornye inflicts only Tune statuses, so she
    loses her own 24% and also the second copy from teammate Lumi's Kumokiri.
    That copy had been double-stacked (see Residual Risks).
  - The further −24.5% is the optimizer trading her personal damage for
    Starfield Calibrator's team Crit DMG. Team damage rises 4.67M → 4.84M.
- **Taoqi (−22%), Lumi, Calcharo, Jinhsi:** non-inflicting Kumokiri wielders who
  lost their own copy, plus teammates' copies where two wielders shared a team.

## [Files Changed]

- `tools/extract/extract_external_buffs.py`: emits `recipientInflicts` per grant.
  - Source: 'Attacker' team passives with `BuffInstigatorTrigger` /
    `BuffAddFailureTrigger`; the statuses come from `TriggerPreset[1]`, read
    through `STATUS_KEY_BY_BUFF`.
  - An unknown status id stops the extraction.
- `data/external-buffs.json`, `data/wuwa-data.json`, `data/data-version.json`,
  `data/wuwa-meta.json`: regenerated.
- `src/core/enemy-status.js`: `inflicterGrantReaches(recipientInflicts, inflicts)`.
- `src/core/buffs/conditional-buffs.js`:
  - `weaponConditionalContribution(…, ownInflicts)` credits the wielder's copy
    only if the wielder qualifies, and returns the gated grants as
    `inflicterGated`.
  - `inflicterGrantBundle(gatedGrants, inflicts)`.
- `src/core/stats.js`:
  - passes the wielder's mode-aware inflicts;
  - exposes `inflicterGatedTeamWide`;
  - comment fix.
- `src/core/team-sim.js`: `externalTeamBuffs(i)` adds a teammate's gated grants
  only when member i qualifies.
- `tests/inflicter-team-grant.test.mjs` (new). `tests/conditional-buffs.test.mjs`:
  the Kumokiri team-half assertion moved from `teamWide` to `inflicterGated`.
  It checks the same 6 grants at the same value.
  `tests/build-editor-v2.test.mjs`: its "signature differs from the optimizer's
  pick" discriminator moved from Jinhsi to Cantarella. Jinhsi's pick converged
  on her signature (Ages of Harvest); the guard is unchanged.
- `.claude/rules/invariants-team-gear.md` (new row),
  `docs/history/rules/invariants-team-gear.md` (new), `docs/specs/ROADMAP.md`
  (§5 #93 struck).

## [Logic Altered]

- **Before:** the team half of Kumokiri and Forged Dwarf Star went through the
  flat `teamWide` bundle to every other member, and the wielder always kept
  their own copy (the text condition "inflict Negative Statuses" names no
  status, so it always passed).
- **Now:** both halves are gated per member on that member's own inflicts
  (`statusesInflictedBy`, the same set as team-sim's `memberInflicts`) against
  the grant's data list.

Other team grants with the same shape: none. Only Kumokiri (ranks 1–5) and
Forged Dwarf Star (ranks 1–5) carry an Attacker + inflict trigger among
weapons, sonatas and echoes. The other team-wide gear grants reach the team
through `FormationPolicy` 1/5 and are not inflict-gated.

## [Verification Method]

- **Tests first.** `tests/inflicter-team-grant.test.mjs` failed on the old
  engine (9 failures). It now passes. Each team is simulated with and without
  the gated grants:
  - non-qualifying members deal exactly equal damage both ways;
  - qualifying members deal more with the grant.
- **Teams covered:**
  - Baizhi>Youhu>Augusta and Baizhi>Youhu>Calcharo: all members unchanged.
  - Zhezhi/Chisa/Hiyuki: Zhezhi unchanged; Chisa and Hiyuki keep the grant.
  - Chisa(Kumokiri)/Luuk/Baizhi: Luuk Herssen, Tune Strain only, gets nothing.
  - Denia(Forged Dwarf Star)/Luuk/Baizhi: Luuk gets the ATK grant.
  - Non-inflicting wielder (Jinhsi): no copy; her Liberation stack is untouched.
- **LOCK A/B** as above. The baseline meta's `engineHash` was verified fresh at
  `878fe51`.
- `npm run sweep`, `npm run lint` (0 errors, no new warnings), `npm test`
  (run last).

## [Residual Risks]

- **Double-stacking bug (pre-existing, unfixed; issue text drafted, not filed).**
  "Effects of the same name cannot be stacked", but two Kumokiri wielders in one
  team still give an inflicting member both copies (48%). Measured on
  Zhezhi/Chisa/Hiyuki (1 pass): with Hiyuki also on Kumokiri, Chisa's damage
  rises +10.28% (423,618 → 467,186).
- **Timing not modelled:** the 15 s window is credited for the whole rotation
  (#8, out of scope), and so is the 3-stack ramp.
- **Status-damage trigger:** Kumokiri also reaches its grant through a
  DamageTrigger on status damage (DamageSubType 1001–1006). It is treated as the
  same inflicter by the game's damage attribution. Hypothesis, unverified.
- **No three-agent verification:** the "Verified means independently derived"
  protocol was not run for the TriggerPreset reading. The evidence is the
  ConfigDB rows quoted above plus the maintainer's confirmation.

## [Updated Docs]

`.claude/rules/invariants-team-gear.md` (new rule row with a History: pointer),
`docs/history/rules/invariants-team-gear.md`, `docs/specs/ROADMAP.md` §5,
this file.
