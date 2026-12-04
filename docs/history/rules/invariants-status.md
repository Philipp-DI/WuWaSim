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
