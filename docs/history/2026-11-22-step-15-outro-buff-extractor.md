# 2026-11-22 — Roadmap step 15: Outro buff extractor (#113)

## In plain terms

What each Outro grants (value, scope, duration, stacks) is now read from the
game's own buff tables instead of being guessed from the Outro description. A
new extractor follows each resonator's Outro skill row to the gameplay ability
it runs, reads the buff ids that ability adds, and walks the buff table from
there. All 60 Outros are covered: 37 have grants the sim credits, 6 have only
refused grants (each with a reason code), and 17 grant nothing the tables state
(damage or mechanic only). The text regex and its fallback patterns are gone.

The number change: Brant's and Cantarella's second grant (25% Resonance Skill)
now pays, Rebecca's Overlimit now pays at its 35% cap (it paid 0.5%), and three
grants the regex could not read now pay: Aemeath 10% All DMG, Cartethyia 17.5%
Aero DMG, Shorekeeper 15% All DMG. No team lost damage.

**Maintainer decision (2026-11-22): the widened expectation is accepted.**
Cantarella's largest mover (+14.55 %, Youhu > Cantarella > Carlotta) is above
#89's stated maximum (+12.39 %) because of a sample difference: #89's own
maximum team, Roccia > Cantarella > Carlotta, re-measures at +12.26 %. Aemeath,
Cartethyia, Rebecca and Shorekeeper move because the data states grants the
regex missed. Every move is upward.

## Expected change, drafted before the preprocessing switch

Baseline from #89, plus what the extraction showed when diffed against the
regex output:

- Brant teams: median +0.47 %, max +5.84 % (25 % Resonance Skill, #89).
- Cantarella teams: median +0.60 %, max +12.39 % (same grant, #89).
- Rebecca: the incoming member's Heavy hits rise from 0.5 % to 35 % at cap
  (size not measured by #89).
- Lingering Tunes: expected **0**. Tag 7 is mapped to `outro`, but the sonata
  window lane skips every SCOPED grant (`sonataWindowGrants`), and its 60 %
  Outro DMG is scoped `damageTypes:[7]`. The text fallback reads only the 5 %
  ATK clause. Making it pay needs the window lane to place a scoped DMG grant
  without losing the text-only ATK stacks. That is a separate change.
- Durations (Baizhi 30 → 6 s, Verina 6 → 30 s, Buling 16 → 30 s, Rover:
  Electro 20 → 14 s, Lucy 14 → 25 s, Yangyang: Xuanling 20 s → until removed):
  **0**. No Outro buff expires yet (#90).
- Beyond the #89 baseline, from the data: Aemeath +10 % All DMG (both modes),
  Cartethyia +17.5 % Aero DMG, Shorekeeper +15 % All DMG, and Lucilla's Echo
  50 % loses its mode gate (moves only Lucilla builds in Glacio Chafe mode).

## Measured (LOCK B)

Measured against main at ae64a5d (after steps 9 and 17, #107 and #115, and
#35's status-apply scoping): the team census and every per-team delta below are
identical to the runs against 45c18bf and 70c68fd (0 of the common teams'
step-15 deltas differ by more than 0.005 pp, Ciaccona's teams included).

328 teams are common to both metas. 223 are unchanged, 105 changed, and **every
changed team holds an expected mover** (0 outside). No team decreased. The team
ranking reshuffled: 19 teams entered the lists and 17 left. 17 of 52
`sequenceEval` entries changed (their teams hold a mover). The `characters`
section (solo reference rotations) is byte-identical.

| Mover (in team) | Teams | Changed | Median | Max | Largest team | vs expectation |
| --- | --- | --- | --- | --- | --- | --- |
| Brant | 34 | 32 | +0.55 % | +5.70 % | Brant > Changli > Aemeath | inside (#89: +0.47 % / +5.84 %) |
| Cantarella | 42 | 34 | +0.90 % | **+14.55 %** | Youhu > Cantarella > Carlotta | **max outside** (#89: +0.60 % / +12.39 %) |
| Rebecca | 10 | 6 | +0.15 % | +10.53 % | Buling > Rebecca > Lucy | expected, unsized |
| Aemeath | 33 | 33 | +0.60 % | +5.91 % (+1.31 % alone) | Cantarella > Changli > Aemeath | beyond #89 |
| Cartethyia | 16 | 11 | +1.41 % | +6.29 % | Rover: Aero > Cartethyia > Sigrika | beyond #89 |
| Lucilla | 8 | 2 | 0.00 % | +1.26 % | only with Brant/Cantarella present | own effect 0 |
| Shorekeeper | 0 | 0 | — | — | in no meta team | 0 |
| Lingering Tunes | — | — | — | — | — | 0, as predicted |
| Duration-only changes | — | — | — | — | every changed team holds a value mover | 0 |

#89's Roccia > Cantarella > Carlotta re-measures at +12.26 % (it said +12.39 %).
The +14.55 % team is Youhu > Cantarella > Carlotta, probably absent from #89's
set (step 0 re-ranked the Youhu teams after #89). Hypothesis, unverified.

Per-member before/after (team DPS of the member, the largest mover per
resonator; recipients of an Outro are the member after the mover):

| Member | Teams | Changed | Largest (before → after) | In team |
| --- | --- | --- | --- | --- |
| Carlotta | 21 | 2 | 36031 → 44449 (+23.36 %) | Roccia > Cantarella > Carlotta |
| Changli | 22 | 4 | 13495 → 16227 (+20.24 %) | Cantarella > Changli > Aemeath |
| Phrolova | 8 | 2 | 14745 → 17418 (+18.13 %) | Brant > Phrolova > Yangyang: Xuanling |
| Lucy | 41 | 3 | 52059 → 58977 (+13.29 %) | Buling > Rebecca > Lucy |
| Jinhsi | 8 | 6 | 11996 → 13488 (+12.44 %) | Brant > Jinhsi > Zani |
| Sigrika | 11 | 1 | 18130 → 20150 (+11.14 %) | Rover: Aero > Cartethyia > Sigrika |
| Iuno | 40 | 2 | 16568 → 18318 (+10.56 %) | Iuno > Jiyan > Cartethyia |
| Rover: Aero | 17 | 8 | 6823 → 7495 (+9.85 %) | Rover: Aero > Mornye > Cartethyia |
| Chixia | 8 | 3 | 9849 → 10807 (+9.73 %) | Lupa > Cantarella > Chixia |
| Suisui | 29 | 3 | 2527 → 2738 (+8.35 %) | Suisui > Changli > Aemeath |
| Lupa | 12 | 8 | 8171 → 8746 (+7.04 %) | Lupa > Iuno > Aemeath |
| Youhu | 32 | 2 | 4615 → 4935 (+6.93 %) | Youhu > Yuanwu > Aemeath |
| Brant | 34 | 4 | 9084 → 9713 (+6.92 %) | Brant > Lupa > Aemeath |

The remaining 24 changed members move +0.41 % to +6.68 %.

## Youhu's tag, for #116

Youhu's Outro grant is `1106200101`: ExtraEffect 37, +100 %, 28 s,
FormationPolicy 0. Its requirement list is `[17]` with para `0#0`, i.e.
`DamageSubTypes` (IncludeType 0, SubType 0). It has **no** requirement 12
(`DamageTypes`) at all. So the Coordinated Attack category is not a `Type`
value of the `damage.json` 0–12 enum on this row. It is SubType 0 of the
sub-type enum (hypothesis per #97: SubType 0 = Coordinated Attack; it also sits
on Jiyan's and Zhezhi's coordinated rows). #116's hypothesis ("a DamageTypes
entry carrying that tag") is refuted for Youhu's buff. The producers' damage
rows still need their `SubType` read.

## Coverage (60 Outros)

- **37 credited** (`outroBuffs`): Sanhua, Baizhi, Zhezhi, Hiyuki, Lucilla,
  Suisui, Mortefi, Changli, Brant, Lupa, Mornye, Aemeath, Denia, Yinlin,
  Augusta, Buling, Rebecca, Rover: Electro, Hsin, Suoming, Aalto, Jianxin,
  Cartethyia, Iuno, Qiuyuan, Verina, Lumi, Shorekeeper, Zani, Lynae, Lucy,
  Taoqi, Danjin, Roccia, Cantarella, Phrolova, Yangyang: Xuanling. Some of
  these also refuse a second row.
- **6 refused only** (`outroBuffRefusals`, no credit): Youhu
  (`outroScopeUnmapped`, Coordinated Attack sub-type), Ciaccona and Phoebe
  (`outroScopeUnmapped`, an enemy-side amplify on Aero Erosion / Spectro
  Frazzle), Lingyang, Calcharo, Yangyang (`outroAttributeGrant`: a stat or
  energy row).
- **17 with no grant stated** (`outroBuffReason: 'outroGrantsNone'`, damage or
  mechanic only): Carlotta, Chixia, Encore, Galbrena, Jingran, Yuanwu, Jinhsi,
  Xiangli Yao, Jiyan, Rover: Aero, Sigrika, Qingxiao, Rover: Spectro, Chisa,
  Luuk Herssen, Camellya, Rover: Havoc.
- Amplify rows refused beside a credit: Aemeath 20 % and Denia 40 %
  (`outroConditionUnmodelled`, the upgrade after inflicting a Shifting), Lynae
  25 % (`outroGateUnmapped`, a source tag the sim cannot name).
- Never credited: `NN19` (`2002201910/11`, no Outro reaches the family) and the
  59 unreached rows inside reached families, NN51's 5102–5106 among them
  (`data/outro-buffs.json` `unreached`).

The counts are pinned in `tests/outro-buffs.test.mjs` (coverage over all 60).

## Findings

- **Lucilla: data and text disagree.** Her Echo 50 % row (`2002204403`) has no
  mode gate, and her GA adds its shell with no branch. Her text grants it "When
  in Resonance Mode - Echo". The data is followed: the grant is mode-less now.
  The meta moved 0 from this (no meta Lucilla build is in Glacio Chafe mode and
  unaffected by another mover). The question needs an in-game check.
- **The mode tags are per resonator.** The rows gate a mode branch on one of two
  shared source tags (granted by buffs `1001009001` / `1001009002`). Denia's
  Tune Strain and Hsin's Electro Flare share one tag, so the tags are no fixed
  mode order. `RESONANCE_MODE_TAGS` records the two resonators that need it,
  each witnessed by its mode's sentence in the test.
- **Several credited Outro grants are conditional in the data**, credited as an
  upper bound like before: Hiyuki and Zani (enemy-state stack gate),
  Cartethyia (negative status on the target), Rover: Electro (after consuming
  Electro Core), Lucy (after Hack - Shifting), Yangyang: Xuanling (after Havoc
  Bane). The regex credited the same ones unconditionally. Under "Conditional
  effects default OFF" they should be modelled or off; that is a separate
  number change.
- `RelatedExtraEffectBuffId` is an edge: the client merges the related row's
  config into the holder (`BuffExtraEffectLibrary.vQo`). Baizhi's 6 s amplify
  is reachable only through it.
- EE5 `ExecuteBulletOrBuff` param 0 is a goal: 0 adds buffs, 1 spawns bullets,
  2 REMOVES buffs (`ExtraExecutionEffect.js`). A remove-goal id is not an edge.
- Lingyang's Outro row `SkillStartBuff` adds `1104004002`, a 20 % Glacio DMG
  Bonus, 30 s, FormationPolicy 1, that his text does not mention. Refused
  (`outroAttributeGrant`). Not investigated.

## [Files Changed]

- `tools/extract/extract_outro_buffs.py` (new): the #97 join. Outro rows by
  SkillTag, role by table majority prefix, int64 literals passed to a buff-add
  call, SkillStartBuff, and a walk on the client's own edge layouts. Every
  route is kept; an unknown routing effect fails the run.
- `data/outro-buffs.json` (new, committed output).
- `tools/preprocess/outro-buffs.mjs` (new): the crediting policy and reason codes.
- `tools/preprocess/resonators.mjs`: the Outro regex block (Patterns A–D,
  scope maps, mode segmentation, `outroRecipientRole`) deleted.
- `tools/preprocess.mjs`: reads `data/outro-buffs.json`. `skillNodeDesc` skips
  the Outro node only for credited or refused AMPLIFY rows (keeps Phoebe's
  Absolution multiplier, which an enemy-side refusal would otherwise have removed).
- `tools/resonance-modes.js`: `RESONANCE_MODE_TAGS` (Denia, Hsin).
- `src/core/team-sim.js`: `outroBuffsInMode` folds `maxStacks` (Rebecca) at cap.
- `src/core/buffs/external-buffs.js`: damage tag 7 → `outro`.
- `src/core/buffs.js`: dead `outroBuffsToEffects` removed (no caller).
- `tests/instruction-files.test.mjs`: a citation may name a CLAUDE.md
  PRINCIPLES bullet title as well as an invariant title, so the prescribed
  marker `// Simplification (CLAUDE.md, "Effects exact, timing within budget"): …`
  resolves (maintainer decision 2026-11-22; it failed the citation check before).
- `tools/extract/export-manifest.json`: the extractor in `neededBy`, the run
  order and the GA asset note.
- Tests: `tests/outro-buffs.test.mjs` (new). `tests/outro-scope-refusal.test.mjs`
  now reads the data path; its roster pin is the four refused amplify rows.
  `tests/external-buffs.test.mjs`'s "unmapped tag" example moves from 7 (now
  mapped) to 6. `tests/export-manifest.test.mjs` requires the extractor in the
  run order.
- `data/wuwa-data.json`, `data/data-version.json`, `data/wuwa-meta.json`: regenerated.

## [Logic Altered]

- `outroBuffs` keeps its shape (`scope`, `value`, `duration`, `mode?`,
  `recipientRole?`) and gains `maxStacks?`. `duration` is `null` for a grant
  that lasts until removed (Yangyang: Xuanling). No reader of `duration` exists
  (#90).
- `outroBuffRefusals` entries are `{ label, kind, value, duration, reason, buffId }`.
  The `label` is the data's scope, no longer the text's words.
- New field `outroBuffReason` when an Outro states no grant.
- LOCK A: only `outroBuffs` (15 resonators: 7 value or grant changes, the rest
  durations or Hsin's order), `outroBuffRefusals` (16) and `outroBuffReason`
  (17) move, plus `generatedAt`. No effect slot moved.
  `tests/effect-slot-fingerprint.test.mjs` passes with no re-pin.

## [Verification Method]

- `node tools/check-export.mjs G:/Software/fmodel/Output/Exports/Client`: the
  export is sufficient. DT_SkillInfo and the Outro GA assets are present for
  every role.
- Extractor run: 64 roles with an Outro row (60 + four other Rover genders),
  44 with a grant.
- `tests/outro-buffs.test.mjs`: the seven own-range Outros and #89's cases
  against the game text's params, the 60-Outro coverage, unreached rows, seed
  attribution (Hsin's RemoveBuffById literal, Sigrika's SkillStartBuff,
  Calcharo's table) and the mode-tag witnesses.
- LOCK A path census (above), LOCK B team census (above).
- `npm run sweep`, `npm run lint`, `npm test`: see the session report.
- The two gitignored timing inputs (`data/timing-data.json`,
  `data/bullet-timings.json`) were copied from the main checkout into the
  worktree. Without them `chainExtraHits` comes out empty and LOCK A shows a
  false diff.

## [Residual Risks]

- Conditional Outro grants stay credited unconditionally, as before
  (maintainer decision 2026-11-22), **to be filed as a separate issue**:
  Hiyuki and Zani (an enemy-state stack gate), Cartethyia (a negative status on
  the target), Rover: Electro (after consuming Electro Core), Lucy (after
  Hack - Shifting), Yangyang: Xuanling (after Havoc Bane). Cost unmeasured.
- Rebecca's 35 % is credited from the swap. In game it builds 1 stack per 0.2 s
  over 14 s. Cost unmeasured (marked in `team-sim.js`).
- The mode-tag and Unison-tag mappings are curated pairings of hashed tags,
  witnessed by text in tests, not read from data. RequireTargetType 0/1 =
  holder/target is a hypothesis from four rows.
- Seed attribution takes the nearest preceding named call in the bytecode. It
  is correct on all 64 GAs checked, but a GA that passes an inner call between
  the add call and its literal would mis-attribute.
- Lucilla's mode gate: data vs text, unresolved (see Findings).
- Lingering Tunes' 60 % Outro DMG still pays nothing (see the expectation).
- No browser smoke test (no UI file changed).

## [Updated Docs]

- `.claude/rules/invariants-effects.md`: four Outro rows rewritten to the data
  path. The old text is in `docs/history/rules/invariants-effects.md`.
- `.claude/rules/invariants-extraction.md`: new row, "An Outro's grants are
  joined by STRUCTURE, keyed by its table".
- `.claude/rules/data-pipeline.md`: `outroBuffs` left the nanoka kit half, and
  `data/outro-buffs.json` is in the pipeline diagram. History in
  `docs/history/rules/data-pipeline.md`.
- `docs/specs/ROADMAP.md`: step 15 status.
