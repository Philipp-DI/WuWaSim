# History — .claude/rules/invariants-resources.md

## A CHAIN NODE CAN ADD A SPENDER, and gauge income is a CAST not a BUCKET

Superseded 2026-12-31 (#31): `chainOverrides` merges cap/start/tick AND `spendAll`/`spend`; a spender list is REPLACED rather than merged, because it is a complete statement of who drains a gauge.

### 2026-10-07 — condensed to current truth

The row's full Detail text before condensation, verbatim (it holds the superseded and struck-through text, measurements, dated corrections and discovery narrative that left the row):

`chainOverrides` merged only cap/start/tick, so a curated chain-gated `spendAll` was SILENTLY IGNORED — the entry looked right and did nothing. It now merges `spendAll`/`spend` too, REPLACED rather than merged, because a spender list is a complete statement of who drains a gauge. Galbrena's Afterflame needs it: only her S6 says Ascent of Malice consumes it (\"for every 1 point of Afterflame consumed\"), while her base kit's own uses read the level HELD, so an unconditional spend would silently zero them. **THE INCOME IS A MECHANICAL CAST, NOT AN ATTRIBUTION.** \"Galbrena recovers 8 points of [Afterflame] when Resonators in the nearby team cast Echo Skill\" — her Basic Attack Stage 4 DEALS Echo Skill DMG (`dmgTypes: [\"echo\"]`) and grants nothing, because the bucket is not a cast; solo she gains 8, not 16 (maintainer, 2026-10-04). Exactly 2 kits convert a CAST (Lucilla's \"Each cast of [Oblivion] is considered as casting a different Echo Skill\", Roccia's \"considered Echo Skill\") and the synthetic `__echo__` step is a legal `gains` key even though it has no `autoSkillMap` entry. UNDERSTATES BY CONSTRUCTION: the income is ANY member's cast while `rotation-resources.js` walks one member's own rotation, so Galbrena reads 8 of 40 and Sigrika's Soliskin Vitality never reaches its 30 threshold — team-wide gauge income is one feature with two concrete consumers

### 2026-12-22 — team-wide gauge income (#19)

Superseded sentence, verbatim: "UNDERSTATES BY CONSTRUCTION: the income is ANY member's cast while `rotation-resources.js` walks one member's own rotation: Galbrena's Afterflame counts only her own echo cast, and Sigrika's Soliskin Vitality, fed the same way, has no gauge until team-wide gauge income exists."

## A gauge does not necessarily START empty, and a chain node moves start and cap TOGETHER

### 2026-10-07 — condensed to current truth

The row's full Detail text before condensation, verbatim (it holds the superseded and struck-through text, measurements, dated corrections and discovery narrative that left the row):

`walkResource` opened every fight at 0, which is wrong wherever a kit restores a gauge on entering combat. Denia's inherent Vestiges of Falsehood — "restore Dark Cores to 2 if she has fewer than 2" — means her Banish Stage 2 consumed **1** core where the game gives **3**, feeding her "+150% per Dark Core consumed" ×2.5 instead of ×5.5 (measured **2.20× understated at S0–S2, 3.40× at S3+**, on her single biggest cast). `RESOURCE_DEFS.start` is the level the FIGHT opens on and `chainOverrides` the per-chain edit: S3 raises her limit to 5 AND enhances the inherent to "restored to the max", so the two must move together — an S3 build opens 5/5 and its Intro grant overflows, while at S0 the same grant is needed. A CARRIED level OUTRANKS `start` (`startLevels ?? def.start ?? 0`), because `start` is what entering the FIGHT gives, not each segment: re-reading it per segment refills the gauge for free. Only the S3 branch is in the data (trigger row `1211700101`, cd 12.0, +100% of `SpecialEnergy2Max`); the base floor and the 3→5 bump appear nowhere in `gauge-income.json` — no `isCap` row exists for her — so those two numbers are the kit's, validated by the sim now reproducing the game's own pre-multiplied THREE-core row. ~~Modelled at fight start only: the kit's "once every 12s" also refills on a later swap-in, which the per-cast model has no trigger for.~~ It is a CYCLE — see the tick invariant below

## A gauge tick is a CLOCK, and the gate withholds the EFFECT not the CLOCK

### 2026-10-07 — condensed to current truth

The row's full Detail text before condensation, verbatim (it holds the superseded and struck-through text, measurements, dated corrections and discovery narrative that left the row):

"This effect can be triggered once every 12s" is a rate limit on a passive that re-checks its condition, not a one-shot: `RESOURCE_DEFS.tick` fires at elapsed 0 and every `period` after, on **gameTime**, so it freezes during a Liberation animation like every other in-game timer. `refillTo` RAISES to a floor and never lowers (what "restore to 2 if she has fewer than 2" means); `amount` is the additive shape; `refillTo: 'cap'` names the gauge's own limit rather than repeating a number, so a chain node that raises the cap raises the floor with it. A FORM decides how far a firing refills, NOT whether it fires: `byState` varies the VALUE while the count of firings still advances, so a form that lowers the value cannot push the next firing later. ~~A `state` gate withholds the PAYOUT.~~ Read as a gate on Stagecraft Form, Denia's Breakdown Form branch paid NOTHING — her passive stops at 2 Dark Cores in Stagecraft and is UNLIMITED in Breakdown, one timer with two ceilings, while the CAP is 3 in both forms (maintainer, 2026-09-02; only the Stagecraft half is in the kit text and neither half is in `gauge-income.json`). A firing landing exactly on step i's start belongs to the step already IN PROGRESS, so it reads step i-1's states — the same rule that credits the t=0 firing before step 0 reads its level. The phase CARRIES across segments (`resourceEndTickPhases` -> `carryInResourceTicks`, threaded exactly like the levels), because a gauge tick belongs to the FIGHT: restarted per segment it re-fires its opening tick on every swap-in, which is free income. Counting FIRINGS (`floor(T / period) + 1`) rather than tracking a next-timestamp is what makes that carry exact with no "already fired at 0" special case. A caller with no `stepTimes` (rotation-graph legality) gets an INERT clock, never a guessed schedule. Denia's two 12s rows are the only wired case and her own rotation is 9.8s — SHORTER than one period — so her reference run exercises the t=0 firing alone and proves none of the cycle: the unit tests do. Measured: 1 pass identical, 3 passes +1.02%, and roster-wide 26 of 416 meta teams moved, all containing Denia, all UP, zero down, zero non-Denia teams touched

### 2026-11-22 — the rotation checker walks with the clock (Roadmap step 17, #115)

Superseded sentence, verbatim: "No `stepTimes` (rotation-graph legality) means an INERT clock, never a guessed schedule." The rotation checker (`checkRotation`, `src/core/rotation-check.js`) now takes its gauge levels from `rotationWalkSetup` in `sim.js`, the same call the sim uses, so it walks with the step times, live states and chain-resolved definitions. Measured in #45 before the change: Denia S3 Dark Core was 2–3 in the checker and 5 in the sim. History file: `docs/history/2026-11-22-step-17-shared-gauge-walk.md`.

## A chain node can CREATE the skill a rotation step names

### 2026-10-07 — condensed to current truth

The row's full Detail text before condensation, verbatim (it holds the superseded and struck-through text, measurements, dated corrections and discovery narrative that left the row):

Lupa S6: "Forte Circuit Dance With the Wolf is replaced with Dance With the Wolf: Climax". The game ships BOTH as damage rows (12070007001, 12070007002), so both resolve as ordinary skill keys and nothing stopped an S0 build from casting the S6 one — her own REFERENCE ROTATION does, inflating that step 1.35x and her whole rotation **8.13%**, in every meta team (`team-rank.js` builds members at chain 0). `CHAIN_LOCKED_SKILLS` + `resolveChainLockedRotation` SUBSTITUTE rather than drop, because the player presses the same input either way and the game decides which move comes out; dropping the step would understate by removing a cast that happens. The pair is reported as `chainLockedSubstitutions` rather than applied silently. A lock is only expressible when BOTH keys exist — Qiuyuan S3's Straw Cape in Drizzly Rain and Camellya S6's Perennial have NO rows at all, so those are missing-damage gaps (understating) and cannot be written as locks. Measured: 17 of 416 meta teams moved, all containing Lupa, all DOWN (-1.42%..-5.37%), zero non-Lupa teams touched

## Gauge income is read on a CAST and on a BULLET HIT

Titled "Gauge income is readable ON A CAST, and only there" until 2026-12-22 (#18).

### 2026-10-07 — condensed to current truth

The row's full Detail text before condensation, verbatim (it holds the superseded and struck-through text, measurements, dated corrections and discovery narrative that left the row):

~~Gauge INCOME is NOT in the dumps and stays curated~~ — that held only for the four `data/bindata/` tables (Changli's 40 damage instances all read `SpecialEnergy 0`). The grant is not on the damage instance, it is on the CAST: `DT_SkillInfo` row → `SkillBuff`/`SkillStartBuff`/`SkillEndBuff` → `db_buff.GameAttributeID` ∈ `Proto_(Special)Energy*` (`data/gauge-income.json` ← `extract_gauge_income.py`, 50 resonators). Denia's three gauges reproduce her kit to the digit with no text parsing — cap 3/100/100 and +1/+25/+40. What it CANNOT see is income earned on a HIT: that lives in `db_PassiveSkill` (`DamageTrigger`, with its own CD) behind ExtraEffect chains, which is why Changli's Enflamement and Camellya's Crimson Bud show nothing in the cast lane and stay curated. The trigger lane is extracted but NOT wired — `rotation-resources.js` is per-cast by construction. Read the magnitude through `CalculationPolicy` (`ActiveBuff.ModifyStateAttribute`): **0** flat add, **1** scale base (`-10000` ⇒ zeroed), **2/4/9** fraction of `policy[1]`, **3** override (`0` ⇒ zeroed). Draining a gauge by its own full size is a flat `add` of `-cap`, NOT a `spendAll` shape — a reader that looks only for `spendAll` misses half the roster's spends

### 2026-12-21 — trigger lane wired for Jinhsi (#95)

Superseded sentence, verbatim: "The trigger lane is extracted but NOT wired — `rotation-resources.js` is per-cast by construction."

### 2026-12-22 — teammates' rows wired (#19)

Superseded text, verbatim: "Jinhsi's Incandescence, from her own Spectro hits within her segment (row `1304705001`); teammates' rows wait for team-wide income (#19)."

### 2026-12-22 — bullet lane wired (#18); retitled from "Gauge income is readable ON A CAST, and only there"

The DamageTrigger lane held no Changli or Camellya row (24 of its 26 rows are Jinhsi's); the income is on the bullet table. The row before this change, verbatim:

| Gauge income is readable ON A CAST, and only there | Where a gauge's income is not on its damage instances (Changli's 40 all read `SpecialEnergy 0`), it is on the CAST: `DT_SkillInfo` row → `SkillBuff`/`SkillStartBuff`/`SkillEndBuff` → `db_buff.GameAttributeID` ∈ `Proto_(Special)Energy*` (`data/gauge-income.json` ← `extract_gauge_income.py`). What it CANNOT see is income earned on a HIT: that lives in `db_PassiveSkill` (`DamageTrigger`, with its own CD) behind ExtraEffect chains, which is why Changli's Enflamement and Camellya's Crimson Bud show nothing in the cast lane and stay curated. The trigger lane is extracted and wired only where a curated entry states it as `onDamage` (`{ element, amount, cooldown }`, paid on the walk's per-step `damageHits`): Jinhsi's Incandescence, from her own Spectro hits within her segment (row `1304705001`); teammates' rows wait for team-wide income (#19). Read the magnitude through `CalculationPolicy` (`ActiveBuff.ModifyStateAttribute`): **0** flat add, **1** scale base (`-10000` ⇒ zeroed), **2/4/9** fraction of `policy[1]`, **3** override (`0` ⇒ zeroed). Draining a gauge by its own full size is a flat `add` of `-cap`, NOT a `spendAll` shape — a reader that looks only for `spendAll` misses half the roster's spends. History: `docs/history/rules/invariants-resources.md` |

Condensed out of the row (now in `tools/extract/extract_gauge_defs.py`'s docstring): the join is one grant per hit of the bullet's own damage ids in the key's hit-map list, else, for a one-stage bullet with no damage id, the damage its montage's other bullets apply must name exactly one key that only montages firing it cast; a shared damage id, an ambiguous montage or a state-tag gate is refused with its reason; a buff gated on tag `…共鸣.共鸣N` counts from chain N (`chainHitGains`). `skill-join.json` row `1205005` names both True Sight keys.

### 2026-12-22 — damage-table lane and Camellya's Crimson Bud wired (#18)

The row before this change, verbatim:

| Gauge income is read on a CAST and on a BULLET HIT | `data/gauge-income.json` (`extract_gauge_income.py`) reads three lanes. **Cast:** `DT_SkillInfo` `SkillBuff`/`SkillStartBuff`/`SkillEndBuff` → `db_buff.GameAttributeID` ∈ `Proto_(Special)Energy*`. **Bullet hit** (#18): `DT_ReBulletDataMain` `执行逻辑.能量恢复类GE数组的Id` applies each buff to the attacker once per bullet STAGE, however many targets (`AllowedAddEnergyBuff`); `命中后对攻击者应用GE的Id` once per victim per hit. Only SpecialEnergy rows count (Changli's S2 Crit. Rate `1205900201` shares the list). `extract_gauge_defs.py` joins bullets to keys by montage identity, never `skill-join.json`, and lists what it cannot join exactly under `hitRefused`; the walk pays `hitGains` per cast (negative = spend), merged into the curated entry claiming the channel. **Trigger:** `db_PassiveSkill`, wired only as a curated `onDamage` (Jinhsi, row `1304705001`; teammates' rows wait for #19). NOT read yet: damage-table `SpecialEnergy1..5` columns (Camellya) and montage/GA buffs (Changli's Liberation +4, curated). Magnitude by `CalculationPolicy` (`ActiveBuff.ModifyStateAttribute`): **0** flat add, **1** scale base (`-10000` ⇒ zeroed), **2/4/9** fraction of `policy[1]`, **3** override (`0` ⇒ zeroed). Draining by the gauge's own size is a flat `add` of `-cap`, NOT `spendAll`. History: `docs/history/rules/invariants-resources.md` |

### 2026-12-22 — merged onto #19's tip

#19's teammate wiring replaces the branch's "teammates wait for #19". The row on the tip before this merge was the bullet-lane entry's row above, with #19's sentence (entry "teammates' rows wired") already in place; the only difference, verbatim: "Jinhsi's Incandescence (her 24 rows `13047{element}00{n}`; see "A team-wide gauge fills from EVERY member's segment")." in place of "Jinhsi's Incandescence, from her own Spectro hits within her segment (row `1304705001`); teammates' rows wait for team-wide income (#19)."

Superseded phrase, verbatim (2026-12-31, #175): "no bullet or a `Condition` ⇒ `damageEnergyRefused`."

### 2027-01-01 — sentence moved out for length (#166)

Verbatim; the row "A gauge can open, close and feed a state, or refill on its own clock" states the same:

`fromConsumed` + `stackSeconds`: a gauge fed by another's spend (Camellya's Crimson Bud).

## A missing STATE is not one missing clause, and an aggregate is not a cause

### 2026-10-07 — condensed to current truth

The row's full Detail text before condensation, verbatim (it holds the superseded and struck-through text, measurements, dated corrections and discovery narrative that left the row):

A kit gated on a named state resolves OFF entirely without a `STATE_DEFS` entry, so the cost of not modelling one is EVERY clause that names it — and the total then looks like a single effect's worth. Galbrena's [Demon Hypostasis] was held back because enabling it raised her own damage **30.66%** in her geared meta team, which I read as "the Afterflame gauge must be sitting at its cap of 40" and refused to ship. INSTRUMENTED (a trace on `computeResourceTimeline` across every segment of that team's scoring run): the gauge peaks at **8 in 1,673 of 1,682 segments and 0 in the other 9**, never once higher — `clearedOnSwap` plus one member's own income cannot reach more. The inference was unfounded and the hold was withholding kit. DECOMPOSED by stripping each effect in turn, which is the measurement that should have come first: SN0.0's flat **+85% DMG Multiplier** on four named Forte moves is **+26.62%**, the Afterflame clause **+2.18%**, both +30.66%. 87% of the number had nothing to do with the gauge I was worried about. The ENTRY is derived, because her text never states it: her S1 node grants, "when casting Resonance Skill - Ascent of Malice", a buff "removed upon exiting Demon Hypostasis", and a cast whose grant dies with the state starts it. The Liberation is NOT an entry though it carries the 85% — its own node says "While in [Demon Hypostasis], cast [Seraphic Execution Stage 2] instead", presupposing the state. EXIT takes the kit's 50s rather than `persist`; the real limiter is Purging Flame depleting, which is unmodelled, so 50s is the longer bound and overstates where a fight ends the state early — it cannot bite today (her rotation is 12.16s and re-enters every pass). A clause stating BOTH a duration and a state ("for 14s while in [Demon Hypostasis]") keeps only the state half in the parser, measured as a non-difference: `stateBound`, a 14s window on the Liberation cast, and that window with no state gate all score her at 527,185 to the digit. Measured roster-wide: **7 of 315 meta teams moved, all 7 containing her, all up, zero without her**

### 2026-12-22 — Afterflame clears at the swap-out (#19)

Superseded sentence, verbatim: "In her shipped rotation Afterflame never exceeds one echo cast's worth (`clearedOnSwap` plus one member's income)." `clearedOnSwap` was read in `walkResource` as "ignore the carried level"; it is now applied by team-sim at her swap-out, so teammates' income while she is benched carries in.

### 2026-12-28 — Purgatory Scourge has a row (#143)

Superseded parenthetical, verbatim: "(Purgatory Scourge has no row)".

## A fight starts on a FULL Resonance meter, and a curated rotation is performed AS AUTHORED

### 2026-10-07 — condensed to current truth

The row's full Detail text before condensation, verbatim (it holds the superseded and struck-through text, measurements, dated corrections and discovery narrative that left the row):

Maintainer-directed 2026-08-14, modelled on the Tower of Adversity start state (`team-energy.js`, `team-sim.js`: "STARTS FULL"). Resonance Energy starts FULL (`baseStats.energyMax`) for every resonator; Concerto and Forte/SpecialEnergy start EMPTY; overcap is impossible (the gauge clamps at the cost, and the cost IS the meter). Generation spilled before the first Liberation is fine: a Liberation is placed for its BUFF WINDOW, not its energy efficiency. The engine may neither splice filler into a curated rotation nor drop a cast from it; a short gauge is a BUILD problem, so report the shortfall and the ER that fixes it (derived padding and gating are retired). Pass 1 is the WEAKEST pass (empty Concerto, no buffs ramped); the ER target binds from the SECOND pass.

### 2026-12-22 — Jinhsi S2+ opens on 50 Incandescence (maintainer decision)

Superseded clause, verbatim: "Concerto and Forte/SpecialEnergy start EMPTY;"

## paths frontmatter (team-er globs)

### 2026-11-17 — `team-er` dropped from the globs (#67)

`src/core/team-er.js` and `tests/team-er.test.mjs` were deleted (decided in #53: nothing rendered the ER target it resolved). The two globs before the change, verbatim:

```
  - "src/core/{opener,cooldowns,off-field,triggerability,team-energy,team-er,sim,team-sim}.js"
  - "tests/{rotation-resources,rotation-state,rotation-triggers,rotation-validation,gauge-income,energy-per-hit,energy-trace,team-energy,team-er,opener,cooldowns,off-field-state,stage-grants,resonance-mode,triggerability,timing-model}.test.mjs"
```

### 2026-12-22 — `team-gauge-income` added to the globs (#19)

The source glob before the change, verbatim:

```
  - "src/core/{opener,cooldowns,off-field,triggerability,team-energy,sim,team-sim}.js"
```

## An extracted gauge is a CHANNEL; a curated entry NAMES it

### 2026-12-22 — a bullet hit also makes a channel a gauge (#18)

Superseded phrase, verbatim: "the battle UI shows (`DT_SpecialEnergyBarInfo`) or a cast moves (`gauge-income.json` joined through `skill-join.json`)"

## A per-point multiplier lives on the damage ROW

Superseded 2026-12-31 (#31): The count is what the step CONSUMES from a curated gauge flagged `scalesDamageRows`; which attribute `FormulaParam1` names is a hypothesis, unverified, so a row bound to no such gauge pays its base only
