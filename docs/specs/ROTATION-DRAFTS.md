# Rotation drafts for the six resonators without one (review, 2026-12-23)

**Status: DRAFT, ungraded.** Nothing here is in `data/reference-rotations.json`, and no sim number uses it yet.
Closes the rotation half of [#42](https://github.com/Philipp-DI/WuWaSim/issues/42) once graded.

## How to grade

Give each draft one letter, plus a corrected order where you have one:

- **A**: how I would play it; ship it.
- **B**: right plan, wrong detail (say which step).
- **C**: wrong plan (say what the kit is really built around).

Each draft ends with the questions only play can answer. Those answers are what the drafter skill learns from.

## What backs these drafts

- **Order and gates**: the kit text (`data/extracted-nanoka/characters/<id>.json`), S0, one enemy, Liberation charged.
- **Gauge totals**: the game's own per-cast and per-hit values (`gauge-defs.json`, `gauge-income.json`, `forte-data.json`, `bindata/damage.json`).
- **DPS**: solo sim, template build, S0, no echo damage. Use it to compare two orders of one kit, never two resonators.
- **Stage warnings**: the validator still prints "Stage N-1 should come first" on some drafts. In each case the kit text
  grants the jump and `STAGE_GRANTS` lacks the entry. The quote is given.
- **No prerequisite rules exist in the engine for any of the six**, so "no warnings" proves little. The gauge totals are the real check.

---

## 1. Jingran (1212)

| # | Key | Why here |
| --- | --- | --- |
| 1 | `intro` | Qi 100; turns Ghost Shroud into Fusion DMG for 15 s |
| 2 | `__echo__` | Before the burst window opens |
| 3 | `liberation_burial_of_thousand_souls` | Qi 300; 100 Fire of Life; 3 Wayfarer's Marks; Yinghuo 15 s |
| 4 | `forte_heavy_stardome_meander` | Heavy 1, Yang to Yin, 200 Qi back |
| 5–6 | `skill_encroaching_yin`, `skill_netherworld_traverse` | +100 Qi in the shortest time |
| 7 | `forte_heavy_soul_raid` | Heavy 2, Yin to Yang, 200 Qi back |
| 8–10 | `basic_devil_s_bane_2`, `_3`, `_4` | +100 Qi |
| 11 | `forte_heavy_stardome_meander` | Heavy 3, 200 Qi back (last Mark) |
| 12–14 | `basic_drink_soul_2`, `_3`, `_4` | +100 Qi |
| 15 | `forte_heavy_soul_raid` | Heavy 4, spends the last Fire of Life |

- **Engine:** Fire of Life pays for exactly 4 empowered heavies (25 each), and 3 Marks refund Qi. So the plan is 4 heavies inside Yinghuo.
- **Gauge:** Qi is exactly 300 before each heavy. The four heavies take about 12.2 s of the 15 s.
- **Concerto:** 114.7 of 100.
- **Compared:** 14,270 DPS, against 13,733 with the Skill pair in the Yang half and 13,092 with one heavy built before the Liberation.
- **Stage warnings:** "Normal Attack shortly after casting this skill to cast … Stage 2" is stated for both heavies.
- **Not priced by the sim:** the Max HP scaling on the heavies, ATK and Fusion DMG (unknown trigger), and Chimei Wangliang.

**Grade:** ___
**Questions:** (a) Do all 4 heavies really fit in Yinghuo? (b) Is the airborne Skill follow-up as quick as the data says (0.23 s)? (c) Is the Shield / Ghost Shroud setup a teammate's job, so nothing to do here?

---

## 2. Rover: Electro (1309)

| # | Key | Why here |
| --- | --- | --- |
| 1 | `intro` | Electric Surge 53 |
| 2–3 | `skill`, `skill_repel` | Surge 78.7 |
| 4–7 | `basic_1` to `basic_4` | Surge 125.6 of 120 |
| 8 | `__echo__` | Before the buff window |
| 9 | `forte_heavy_overshock` (hold) | Costs 60 Concerto; +20 % Skill DMG for 20 s; enters Apex Resonance |
| 10–12 | `forte_heavy_thrum_of_all_sounds_spectro_1` to `_3` | Thrum chain |
| 13–15 | `forte_heavy_thrum_of_all_sounds_havoc_1` to `_3` | Thrum chain |
| 16 | `forte_heavy_thrum_of_all_sounds_silencing_blade` | Biggest Thrum |
| 17 | `liberation` | Fills Concerto for the Outro |

- **Gauge:** the build phase gives 65.0 Concerto, just over the 60 that a held Overshock costs. That fit suggests this is the intended route.
- **Thunder Rage:** the ground chain drains about 62 and restores about 73, so it doesn't run dry.
- **Concerto:** 162.8 generated less 60 spent is 102.8 of 100.
- **Compared:** 25,538 DPS, against 25,358 with the Liberation before Overshock.
- **Not priced by the sim:** Thunder Bane (every Thrum hit triggers it), so the Thrum phase is understated.

**Grade:** ___
**Questions:** (a) Is the ground chain better than the airborne one (hold Skill, then the mid-air chain with healing)? (b) As a support, should he tap Overshock for the team ATK buff instead? (c) Would you run a second Thrum chain before leaving?

---

## 3. Hsin (1311): two modes, two drafts

### 3a. Electro Flare mode

| # | Key | Why here |
| --- | --- | --- |
| 1 | `intro_answering_form_dmg_in_resonance_mode_electro_flare` | Answering Heart full at once (60 + 71.8) |
| 2 | `basic_answering_form_4` | Free chain after the Intro; +7.9 Concerto |
| 3 | `forte_heavy_answering_form_realm_protector` | Unlocks Formshift |
| – | *Formshift* | **No key exists** (it deals no damage). It must happen here |
| 4–5 | `basic_illumining_form_1`, `basic_illumining_form_modular_heartlock` | The Heartlock collapse gives +150 Illumining Heart |
| 6 | `skill_illumining_form` | Collapses the Heartlock; Heart full |
| 7 | `forte_heavy_illumining_form_pillars_aligned` | Enters Mechanism Dominion |
| 8–10 | `basic_illumining_form_pillars_aligned_1` to `_3` | Three hits empty the 300 Heart (421); two don't (275) |
| 11 | `forte_heavy_illumining_form_stilling_all_horizons` | Unlocks Pillars Across Heaven |
| 12 | `__echo__` | |
| 13 | `liberation_pillars_across_heaven` | Biggest hit; back to Answering Form |

- **Concerto:** 82.5, plus whatever Formshift gives. If that is the usual 20 for a Liberation, it is 102.5.
- **Compared:** skipping step 2 sims higher (47,701 against 43,412 DPS), but leaves Concerto about 5 short.

**Grade:** ___

### 3b. Unison mode: two field visits

- **Visit 1:** `intro_answering_form_manifold_unison`, `basic_answering_form_3`, `basic_answering_form_4`,
  `forte_heavy_answering_form_realm_protector`, then Formshift, which grants Unison for 5 s: swap out.
- **Visit 2:** `intro_illumining_form_manifold_unison` (enters Mechanism Dominion with 300 Heart),
  `basic_illumining_form_pillars_aligned_1` to `_3`, `forte_heavy_illumining_form_stilling_all_horizons`, `__echo__`,
  `liberation_pillars_across_heaven`.

- **Why:** the Unison Intros replace the whole Heart build, so splitting the visits beats staying (62,927 against 36,075 DPS).
- **Problem:** `reference-rotations.json` holds one visit per resonator. This plan needs a two-visit format, or it can't be simulated.

**Grade:** ___
**Questions:** (a) Is the split how Unison Hsin is really played? (b) Which mode should be the default? (c) Does Formshift give 20 Concerto?

---

## 4. Suoming (1312)

| # | Key | Why here |
| --- | --- | --- |
| 1 | `intro_furled_canopy_flash_rift` | Enters Deep Mind; +50 % Electro DMG for 15 s |
| 2–3 | `basic_unfurled_canopy_1`, `_2` | Delusion 281 |
| 4–5 | `basic_unfurled_canopy_whirling_thunder_1`, `_2` | Delusion 642 |
| 6 | `__echo__` | |
| 7 | `liberation_umbral_canopy_miasma_lock` | Delusion 842 of 800; grants Unison for 5 s |
| 8 | `forte_heavy_unfurled_canopy_unforsaken_mind` | Opens Engraved Heart |
| 9 | `forte_basic_umbral_canopy_engraved_heart_dmg_hold` | Payoff; then swap at once |

- **Engine:** leave while Unison is up. That triggers the Outro, Thunder Crest and Aligned Seals (up to +70 % Electro DMG for the next member).
- **Rule for the player:** never cast Rift Cleaver after the Liberation. It eats Unison and switches her to the selfish Seal Master mode.
- **Concerto:** 88.9, which is enough because Unison replaces the full gauge.
- **Compared:** 20,762 DPS, against 19,755 with the plain four-stage chain.

**Grade:** ___
**Questions:** (a) Does Unison (5 s) survive steps 8 and 9? If not, the Liberation has to come last. (b) Is Seal Master a real on-field build that needs its own draft?

---

## 5. Qingxiao (1413)

| # | Key | Why here |
| --- | --- | --- |
| 1 | `intro` | Sword Cadence 30; airborne (Sword Flight) |
| 2–4 | `midair_stringblade_1` to `_3` | Cadence 91 |
| 5 | `basic_stringblade_3` | Cadence 110 of 100 |
| 6 | `basic_stringblade_4` | Qin Heart 35 |
| 7 | `skill_judgement` | Qin Heart 110 of 100 (45, plus 30 from the Intro) |
| 8 | `__echo__` | |
| 9 | `heavy_stringblade` | Enters Ephemeral Transcendence; 3 Mindlock; doubles step 14 |
| 10–13 | `forte_basic_ephemeral_transcendence_1` to `_4` | Heart Sword Intent 116 of 100 |
| 14 | `forte_heavy_heaven_s_reckoning_ephemeral_transcendence` | Main payoff; removes Heaven's Clarity |
| 15 | `liberation` | Hits into Mindlock and restores Heaven's Clarity for the next visit |

- **Why the Liberation is last:** Clarity doubles gauge gain. Without it, step 5 ends on Cadence 70 instead of 110, and the loop fails.
- **Concerto:** 107.9 of 100.
- **Compared:** 25,983 DPS, against 21,525 on the ground route. The sim can't separate Liberation before or after Reckoning, because it doesn't model Clarity.
- **Stage warning:** "After landing from Mid-air Attack - Stringblade Stage 3 … cast Basic Attack - Stringblade Stage 3."
- **Known errors in her numbers:** Mindlock isn't modelled, and her two +100 % clauses are scoped wrongly.

**Grade:** ___
**Questions:** (a) Does the Intro leave her airborne, so step 2 comes out directly? (b) Is there a reason to save the Liberation for the Tune Break window?

---

## 6. Lily (1512)

| # | Key | Why here |
| --- | --- | --- |
| 1 | `intro_eternal_bloom` | Dream Perfume 130 (needs a Liberation on the previous visit) |
| 2–3 | `basic_3`, `basic_4` | Perfume 242 |
| 4 | `__echo__` | |
| 5 | `skill_nightmare_blend` | Perfume 372 of 300; switches the heavy to Phantasm |
| 6 | `forte_heavy_woven_phantasm` | Pull, heal, Concerto up to 30 |
| 7 | `forte_heavy_phantasm_s_end` | Sillage for 6 s; +15 Concerto |
| 8 | `liberation_dreambind_continuous` | Slumberland keeps healing after she leaves; then swap |

- **First visit only:** `intro_first_bloom`, `basic_3`, `basic_4`, `basic_1`, `basic_2`, `__echo__`, `skill_nightmare_blend`, then steps 6 to 8 (Perfume 379).
- **Alternation:** each visit flips the heavy. The next one is `skill_reverie_blend`, `forte_heavy_woven_fairytale`, `forte_heavy_fairytale_s_finale`.
- **Concerto:** about 103 of 100 by the kit text. The dataset sees only 48.9, because the Intro, passive and channelled gains aren't extracted.
- **No order comparison:** the heavies, finishers and Liberation use placeholder step times (Phantasm 4.5 s, Fairytale 1.6 s), so her DPS means nothing yet.
- **Stage warning:** "Normal Attack shortly after casting this skill to cast Basic Attack Stage 3" (both Intros).

**Grade:** ___
**Questions:** (a) Is the Liberation last, inside the 6 s Sillage window, or right after the Intro? (b) Do you hold the heavy to the end or cut it at 300 Chime?

---

## What drafting these showed about the skill

To fix together with your grades, not before:

1. **It never checks gauges.** The data to do so exists (listed above), but the skill doesn't mention it.
2. **"Zero warnings" is a weak gate** for a kit without rules, and a false alarm where a stage grant is missing (4 of 6 here).
3. **The mode list is out of date.** It says exactly four resonators have modes; Hsin is a fifth.
4. **It has no scoring script**, so "compare 2–3 orders" was rebuilt from scratch.
5. **It assumes one visit per loop.** Unison Hsin and alternating Lily don't fit.

## Proposal: measure the skill instead of trusting it

arabwuwa was valuable because it was tested by hand. We can't replace that, but we can measure how close the skill gets:

1. **Blind benchmark.** The 55 rotations already in `reference-rotations.json` are graded answers. Hide them, let the skill draft
   those kits, and score each draft on: payoff casts present, gauges legal, buff before payoff, sim DPS against the curated one.
2. **Split the set.** Refine on about two thirds and keep one third unseen, so the skill can't just learn the answers.
3. **Your grades are the second test set.** These six are kits no guide covered, which is the case we need it for.
4. **Ship by rule.** A new resonator gets a skill draft marked `source: "drafted, graded <date>"`, and never enters the data ungraded.
