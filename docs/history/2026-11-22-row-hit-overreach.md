# 2026-11-22 — Damage rows resolve their own instances (#24)

In plain terms: each kit display row (for example Carlotta's "Heavy Attack DMG
11.48%*2+11.48%*2+30.60%") is mapped to the game's damage instances by rate
vector. When two instances had the same rates, the matcher always took the
one with the lowest ID. Sometimes that instance belonged to another row. Hit
counts and multipliers were never wrong. What moved was the instance's
damage-type tag and its energy, so the wrong DMG bucket and wrong energy
could reach a row. Now a row picks the same-rate instance that sits next to
its own other hits, and one-term rows pick after rows with more terms.
13 keys change, on six resonators. The ambiguous-row log goes from 7 rows
to 1.

## The finding (three independent runs)

- **Research run** (matcher replay against BinData `skill.json` DamageList,
  `damage.json` and kit text; findings posted on #24): all four suspect rows
  are same-rate swaps, not extra hits. The same bug also hits 9 more keys the
  log can't see (same type tags), including Aemeath's two "mode branch" rows.
- **Verifier A** (matcher code + BinData tables): CONFIRMED all four as
  same-rate swaps.
- **Verifier B** (kit display multipliers and hit counts) objected on energy.
  The objection was set aside because it rested on the generated `energyGen`,
  which comes from the same matcher and so is not an independent source.
- Maintainer decision: land Rule A + Rule B for all 13 keys; accept Yuanwu's
  tie-break (kit text "considered as Basic Attack DMG" and DamageList
  `[18..20]` confirm it); correct the Aemeath mode-branch reading.

## Ambiguous rows (`npm run data` log)

Before: **7**: Carlotta `heavy`, Aemeath `skill_sync_strike_armament_merge`,
Aemeath `skill_mech_4`, Denia `heavy_mid_air_heavy_attack_breakdown_form`,
Yuanwu `forte_heavy_thunderweaver_damage`, Rover: Havoc
`forte_heavy_umbra_thwackblade_damage`, Rover: Havoc
`forte_heavy_umbra_lifetaker_damage`.
After: **1**: Denia `heavy_mid_air_heavy_attack_breakdown_form` (two
adjacent instances `1211100081/082`; not a swap; untouched).

## [Files Changed]

- `tools/rate-match.mjs`: `pickHitCluster` replaced by `candidateClusters`
  (every candidate cluster, lowest ID first, shadow clusters last-resort as
  before). `matchRowHits` now searches its terms' cluster choices together.
  New `idBlockCount`, `percentTerms` and `matchNodeRows`.
- `tools/preprocess/resonators.mjs`: a node's rows are matched in one
  `matchNodeRows` call before the row loop. The loop reads
  `rowHitMatches[rowIndex]`. Header comment names the two refinements.
- `tests/row-hit-ownership.test.mjs` (new): the 13 keys pinned to exact IDs,
  plus Lucy's payload pair and Brant's three Flip rows (unchanged). For each:
  hit count = kit's, and each hit's rate = its kit term at L1 and L10. Also
  the ambiguous log is exactly Denia's row, and `data/hit-map.json` matches.
  Watched red first: 15 failures on the old matcher.
- `tests/dmg-attribution.test.mjs` (§3): this test pinned the old behaviour
  ("all 7 ambiguous keys … keep a row that states nothing"). It now pins
  Denia's row as the only one that states nothing, and checks that the six
  former rows each state their single type (Carlotta heavy, Aemeath
  skill/basic, Yuanwu Thunderweaver basic, Rover Thwackblade heavy, Lifetaker
  skill).
- `tests/energy-per-hit.test.mjs`: Rover: Havoc Thwackblade energy re-pinned
  5.24 → 1.24 (its own 5 % hits carry energy 0). Lifetaker 12 added.
- `data/hit-map.json`, `data/forte-data.json`, `data/wuwa-data.json`,
  `data/data-version.json`, `data/wuwa-meta.json`: regenerated.
- `.claude/rules/invariants-damage.md`, `docs/history/rules/invariants-damage.md`
  (new), `docs/specs/ROADMAP.md`: see [Updated Docs].

## [Logic Altered]

- **Rule A (per row).** A row's hits are ID-adjacent across its terms, not
  only within one term. For every term the matcher lists each candidate
  cluster. It then takes the combination whose hits span the fewest ID
  blocks (gap > `HIT_CLUSTER_GAP` = 10). A tie keeps the old lowest-ID
  choice, so a one-term row behaves exactly as before. The score is block
  count, not ID distance: Brant's three Flip rows share the far finisher
  `1206505000`, and distance to it swapped Flip 1 and Flip 3 in the
  prototype.
- **Rule B (per node).** Rows with two or more percentage terms match first,
  then one-term rows, each group in display order. A one-term row has no ID
  evidence of its own. Yuanwu's Lightning Infused Heavy (one term) took
  `1303100002`, the head of Thunderweaver's run `100002–004`. Ordering every
  row by term count was tried and rejected: it reversed Lucy's payload pair.

## [Verification Method]

**LOCK A — resolved instance IDs (`data/hit-map.json`)**: 13 of 1161 keys
changed, no others.

| Resonator / key | Before → after |
|---|---|
| 1107 Carlotta `heavy` | …,`110700502` → …,`110706003` |
| 1210 Aemeath `skill_sync_strike_armament_merge` | `1210210401,1210200401,1210210403` → `1210210401,1210210402,1210210403` |
| 1210 Aemeath `skill_mech_4` | `1210210402,1210200402` → `1210200401,1210200402` |
| 1210 Aemeath `forte_heavy_seraphic_duet_overture` | head `12101105090` → `12102105010` (rest unchanged) |
| 1303 Yuanwu `forte_heavy_lightning_infused_heavy_attack` | `1303100002` → `1303100011` |
| 1303 Yuanwu `forte_heavy_thunderweaver_damage` | `1303100011,…003,…004` → `1303100002,…003,…004` |
| 1308 Rebecca `skill_it_s_big_boomin_time` | `1308021001,021003,021004,121001,121005–008` → `1308121001–008` |
| 1308 Rebecca `skill_come_n_get_me` | `1308121002,021002,121003,121004,021005–007` → `1308021001–007` |
| 1308 Rebecca `intro_yo_it_s_big_boomin_time` | 7th hit `1308501004` → `1308511007` |
| 1308 Rebecca `intro_hey_leadhead_come_n_get_me` | `…,1308511007` → `1308501002–007` |
| 1508 Chisa `basic_dodge_counter` | `1508003013,011002,011003` → `1508011001,011002,011003` |
| 1604 Rover: Havoc `forte_heavy_umbra_thwackblade_damage` | `1604007002,1604005010×4` → `1604007002,7007,7008,7010,7011` |
| 1604 Rover: Havoc `forte_heavy_umbra_lifetaker_damage` | `1604004011,4012,7007,7008,7010,7011` → `1604004011,4012,1604005010×4` |

In every changed key the after-set is one contiguous run of its skill's
DamageList (roster census: 1099 → 1111 contiguous keys, none lost).

**`data/forte-data.json`** (`tools/extract-forte.mjs` joins hit-map IDs):
Aemeath `skill_sync_strike_armament_merge` 1979 → 1829, `skill_mech_4`
2178 → 2328 (sum conserved). No other change.

**LOCK A — `data/wuwa-data.json`** (leaf diff; `hitIds` and `generatedAt`
left out):
`dmgTypes` become readable on Carlotta heavy (`heavy`), Aemeath armament merge
(`skill`) and mech 4 (`basic`), Yuanwu Thunderweaver (`basic`; LI heavy
`basic`→`heavy`), Rover Thwackblade (`heavy`) and Lifetaker (`skill`).
`formulaType`: Aemeath `skill_mech_4` skill→basic, Yuanwu LI heavy
basic→heavy, Thunderweaver heavy→basic, Rover Lifetaker heavy→skill.
`energyGen`: Rebecca intro rows 10.5/9.5 → 10/10, Rover Thwackblade
5.24 → 1.24, Lifetaker 8 → 12. `forteGen`: the two Aemeath rows above. Energy
and Forte totals are conserved within each pair. `concertoGen` and the rate
vectors don't change anywhere. Carlotta's numbers don't move.

**LOCK B — `data/wuwa-meta.json`**, against main's committed meta at `dcb80cd`
(final rebase). There are 453 changed values. All of them are in teams
containing Aemeath, Rebecca or Rover: Havoc. A script check confirmed:
- every changed team and every changed `appearsIn` entry contains one of the
  six allowed resonators;
- `characters` and `memberBuilds` don't change;
- `sequenceEval` changes only for Rover: Havoc.

Team DPS movers:

| Team | teamDps before → after | Δ |
|---|---|---|
| Buling / Cantarella / Rover: Havoc | 46,437 → 46,794 | +0.77 % (Rover 20,846 → 21,203) |
| Roccia / Cantarella / Rover: Havoc | 53,784 → 54,130 | +0.64 % (Rover 18,925 → 19,271) |
| Suisui / Lupa / Aemeath | 67,826 → 68,114 | +0.42 % (Aemeath 53,834 → 54,122) |
| Brant / Lupa / Aemeath | 67,283 → 67,555 | +0.40 % (Aemeath 46,957 → 47,229) |
| Lupa / Cantarella / Aemeath | 61,430 → 61,211 | −0.36 % (Aemeath 32,781 → 32,561) |
| 32 more team entries (27 with Rebecca, 5 with Rover: Havoc, counted once per anchor) | unchanged | 0.00 % (ER targets / opener `requiredEr` move only) |

Rover: Havoc's anchor list re-ranks. Its 8th slot changes from
Brant / Roccia / Rover: Havoc (46,009) to Lupa / Cantarella / Rover: Havoc
(46,055), and the relative scores shift with it.

All of the Cantarella-team moves come from her Outro, which grants +25 %
Resonance Skill DMG (`outroBuffs` credited since #113). Lifetaker now counts
as Skill DMG, so it gains that bonus. Aemeath's Mech Stage 4 now counts as
Basic, so it loses it. The other Aemeath teams go up because Mech Stage 4
reads Basic bonuses and gets more Sync Rate.

Rover: Havoc `sequenceEval` (chain nodes reading Skill DMG now reach
Lifetaker): node 0/1 own gain 0.0167 → 0.0333, team gain 0.0059 → 0.0119.
Yuanwu and Carlotta are in no meta team, so nothing moves for them in the
meta. Rebecca changes only in ER targets.

Earlier runs, kept for comparison. Against `cb25894` and `70c68fd` (before
#113 credited Cantarella's Outro), the table was: Suisui / Lupa / Aemeath
+0.43 %, Brant / Lupa / Aemeath +0.41 %, Rover: Havoc teams 0.00 %, 301
changed values.

Checks: `npm run sweep`, `npm run lint`, `npm test` (run last). Results are
in the commit message.

## [Residual Risks]

- Yuanwu's Thunderweaver is settled by the lowest-ID tie-break after Rule B
  orders it first: under Rule A both `{100002,003,004}` and
  `{100011,003,004}` are one ID block. The kit text and DamageList confirm
  the result, but the matcher can't prove it.
- Rule A enumerates cluster combinations per row (product of per-term
  cluster counts). The full roster runs at normal speed. There is no cap, so
  a future kit with many multi-cluster terms could be slow.
- Chisa `basic_hanging_finality` still repeats `1508003002` for its second
  12 %. Its own instance is `1508003013`, 11 IDs away, one past the gap. The
  numbers are identical, but the ID list differs from the game's.
- 50 keys are still not one contiguous DamageList run. Most interleave
  `x01/x11` variants or gather several rows under one key. They were not
  examined (for example Jiyan's `liberation_lance_of_qingloong_1/2/3`).
- No in-game check of the DPS moves. The Aemeath +0.4 % / −0.36 % and the Rover: Havoc +0.6–0.8 % are from the sim.

## [Updated Docs]

- `.claude/rules/invariants-damage.md`, "A row tagged two ways is a MODE
  BRANCH, not a mixture": the "7 further rows" sentence now states the
  current truth. One row (Denia) spans two types, and Aemeath's pair was a
  swap, not a mode branch. It gains a `History:` pointer.
- `docs/history/rules/invariants-damage.md` (new): the previous row,
  verbatim.
- `docs/specs/ROADMAP.md` §5: the #24 line is struck through and points here.

## Follow-up (2026-11-22, during #78)

**Root cause:** #24 regenerated `data/hit-map.json` but not the output of
`tools/extract/map-timings.mjs`, which joins timings onto that hit map. The
committed `data/actionable-times.json` therefore kept the old joins. Main's own
`map-timings.mjs`, run on main's own inputs at a7da82d, changes 12 keys:

- 1107 `heavy`
- 1210 `skill_sync_strike_armament_merge`, `skill_mech_4`
- 1303 `forte_heavy_lightning_infused_heavy_attack` and
  `forte_heavy_thunderweaver_damage` (the two swap montages)
- 1308 `skill_it_s_big_boomin_time`, `skill_come_n_get_me`,
  `intro_yo_it_s_big_boomin_time`, `intro_hey_leadhead_come_n_get_me`
- 1508 `basic_dodge_counter`
- 1604 `forte_heavy_umbra_thwackblade_damage`, `forte_heavy_umbra_lifetaker_damage`
  (variant lists only)

The follow-up commit regenerates `actionable-times.json`, `skill-join.json`,
`wuwa-data.json`, `data-version.json` and `wuwa-meta.json` with main's code.

**LOCK B against a7da82d:**

| Resonators whose timings change | Teams moved (of 416) | Teams entering | Sequence evals changed | Moved teams without a changed resonator |
| --- | --- | --- | --- | --- |
| 1107, 1210, 1303, 1308, 1508 | 29 | 1 | 3 | 0 |

- Largest movers: Buling +1.93 %, Jiyan −1.73 %, Augusta −0.78 %.
- Aemeath's `forte_heavy_seraphic_duet_overture` timing moves from 2.41 s with a
  1.08 s freeze to 3 s with a 1.68 s freeze. It shows only once #78's dispatch
  hop makes that key resolvable; on main's code the key is still unresolved.

**Guard:** `map-timings.mjs` now stamps `_meta.hitMapHash`, a fingerprint of the
hit map it joined, using `tools/extract/hit-map-hash.mjs`.
`tests/actionable-times-fresh.test.mjs` fails when the committed `hit-map.json`
no longer matches it. CI cannot re-run the join itself, because its inputs
(`timing-data.json`, `bullet-timings.json`) are gitignored. The test was
watched failing on the stale file.
