# History — .claude/rules/invariants-status.md

## A status application is a NAMED cast, and its scope is the clause

### 2026-11-22 — heading gate, family sections and trigger stages (#35)

The row's full Detail text before this change, verbatim:

Not every damaging step inflicts. The kit says which casts do and how many stacks (`tools/preprocess/status-apply.mjs` → `dataset.statusApplyRules`); a kit that says nothing keeps the every-damaging-step fallback. A description section is the whole FAMILY, so a clause must be gated by the **stage** it names (a "Stage 4" clause is otherwise inherited by stages 1–3) and by the **skill** it names, resolved only among the keys whose own section carries that clause. Four clause shapes mention a status without applying one: negations, conversions, cap raises, and a teammate's infliction the kit reacts to. The game's own applier buffs (`data/status-appliers.json` ← `extract_status_appliers.py`) bound the counts, but they cannot supply the skill list — `db_skill` holds 562 exploration rows and a sweep of all 482 `db_*.db` finds each applier referenced only from `db_buff`; the grant lives in the ability blueprints. A SEQUENCE NODE can grant a second applier the Forte's own list never mentions (Aemeath S3's Heavy Attacks, in `Instant Response`), so a curated rule carries the `minChain`/`state` gates its kit states

Why it changed (`docs/history/2026-11-22-status-apply-ciaccona-luuk.md`): the two gates (stage, named skill) let Ciaccona's Liberation cast inherit the Green Tonic's Aero Erosion clause (the cast's own lead text sits before the first heading, so the section picker handed it the Tonic section), and dropped Luuk Herssen's Aureole of Execution clause twice: it lives in the family section `## Aureole of Execution`, which no form key reads, and its "[Basic Attack Stage 4]" names the trigger, not the subject. The applier-buff sweep detail that left the row ("`db_skill` holds 562 exploration rows and a sweep of all 482 `db_*.db` finds each applier referenced only from `db_buff`; the grant lives in the ability blueprints") is kept in the module docblocks of `tools/preprocess/status-apply.mjs` and `tools/extract/extract_status_appliers.py`.

## Status damage is priced once, on one enemy timeline

### 2026-12-04 — one enemy timeline (#106, roadmap step 8; decided in #63)

Titled "Status damage: solo builds its OWN enemy, teams SHARE one" before this change. The row's full Detail text before this change, verbatim:

`simulateRotation` resolves its own negative-status lane (`soloStatusDamage` → `totals.statusDamage`), so the build page counts it. `team-sim.js` must read `totals.skillDamage` per segment — a team has ONE enemy where stacks, cap raises and attribution cross members, and its own shared-timeline accrual owns that lane. Reading `totals.damage` there double-counts

Why it changed (`docs/history/2026-12-04-step-8-one-enemy-timeline.md`): the rule that team-sim must read `totals.skillDamage` held only because a comment said so. Segments now price no status damage inside a team, and solo and team call the same pricing function.

### 2026-12-22 — every instance meets the enemy as it lands (#71)

The sentence replaced in the row's Detail, verbatim:

Two quirks are kept on purpose (#106): a team stack hit is priced at the stack count held when it was appended, against its segment's target (`stackPricing`); ticks and afflictions read the plain target.

Why it changed (`docs/history/2026-12-22-ns-def-consistency.md`): within one team run the same status was priced against two enemies. The maintainer settled that every instance takes the regular Resistances (DEF shred and the owner's DEF ignore) read when it lands, owned by the first applicator (2026-12-22).

### 2026-12-22 — every DEF-ignore and RES-shred source the owner's hits see (#71 follow-up)

The sentence replaced in the row's Detail, verbatim:

Every instance meets the enemy AS IT LANDS (#71): `targetAt(ownerId, t)` gives the enemy's Havoc Bane shred and the owner's DEF ignore at that instant (team-sim's `memberTargetAt`; solo, the plain target).

Why it changed (`docs/history/2026-12-22-ns-all-def-sources.md`): only the team's Thread of Bane grant reached status instances, while the settled rule is the regular hits' Resistances; weapon and kit DEF ignore and RES shred on the owner were dropped, team and solo (maintainer, 2026-12-22: fix on the #71 branch).

## A status-specific AMPLIFY is a window on the ENEMY, and it pays every member

### 2026-12-06 — the producer is built (#22)

The row was titled "A status-specific AMPLIFY has a consumer and no producer". Its full Detail text before this change, verbatim:

`computeNegativeStatusDamage({ amplify })` exists and its docblock is explicit that generic DMG bonus/amplify must not flow in — but **no caller passes it**, in `enemy-status.js` or `team-sim.js`, so it is always 0. The mirror image of "DEF-ignore and RES-shred had no consumer". That is where a kit clause amplifying a STATUS'S OWN damage belongs: Lucilla S2.0's "Glacio Chafe DMG … is Amplified by 80%" is not a wielder buff and not a scoping bug, it is a grant with nowhere to go. Before building the producer, settle whether such a clause amplifies the status inflicted by ANY member (the enemy lane is shared) or only the granter's own — it decides whether the value lives on the member or on the shared timeline

Why it changed (`docs/history/2026-12-06-status-amplify-lucilla.md`): `statusAmplifyWindows` now produces the amplify and `resolveEnemyStatusDamage` passes it, so the row stated a gap that no longer exists. The design question it posed was settled by the maintainer on 2026-10-03 (the shared timeline).

### 2026-12-23: Fine Snow's tiers join the lane (#121)

The sentence before this change, verbatim: "Only a STATE-bound grant is produced: Cartethyia SK0.0's Aero Erosion amplify is gated on Mandate of Divinity, which is not modelled, and stays unpaid until it is (maintainer, 2026-12-06)."

Why it changed (`docs/history/2026-12-23-frontier-batch.md`): the applicator-tier table paid Hiyuki's 30 % + 30 % on all her Glacio hits, while the kit text and buffs 1108501122 / 1108501142 name Glacio Bite DMG only.

Until 2027-01-01 (#135): From parsed effects only a STATE-bound grant is produced: Cartethyia SK0.0's Aero Erosion amplify is gated on Mandate of Divinity, which is not modelled, and stays unpaid until it is (maintainer, 2026-12-06).
