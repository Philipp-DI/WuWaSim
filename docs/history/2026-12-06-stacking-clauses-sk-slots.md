# 2026-12-06: "stacking up to N times" reads per stack; SK slots addressable (#20)

**In plain terms:** a clause like "+6% for 10s, stacking up to 2 times" now counts its stacks instead of paying one flat 6%. Luuk Herssen's Forte clause now reads his Endnotes gauge, which its section heading names, so his Liberation pays 3 × 25% instead of 25% (+13.05% on his solo S0 rotation). Skill-node effects (`SK` keys) can now be patched by `effect-overrides.json` and stepped in the build editor.

**[Files Changed]**
- `tools/effect-overrides.js` (`effectSlot` reads `SK`), `src/core/build.js` (`EFFECT_SLOT_KEY_RE`), `src/core/types.js`, `CLAUDE.md` (invariant "Effect-slot key format").
- `tools/preprocess/effects.mjs`: `STACKING_CAP_RE`, `namedGaugeStack`, `grantsNamedGauge`, heading tracking in `parseEffectsFromDesc`. `tools/preprocess.mjs`: `skillNodeWindow`.
- `src/core/buffs.js` (`windowSpecStacking`, `slotLabel`), `src/core/team-sim.js` (`mergeFireWindows`).
- Tests: `effect-overrides`, `stackable-effects`, `stack-metadata`, `team-buffs`, `dead-scope` (`SN0.2` → `SK0.2`). Pins re-stated, not loosened: the roster stackable count went 27 → 39; Mortefi IH1.0 is now "stackable, unknown source, never 50" instead of "not stackable"; the always-on-stackable probe skips status-lane grants. Regenerated: `wuwa-data.json`, `wuwa-meta.json`, `data-version.json`.

**[Logic Altered]**
- One-breath clauses are stackable: 15 slots changed, 0 added or removed (no slot moved). The stack count comes from the clause's own trigger, else stays unknown at 1 stack.
- A `## Heading` names the stack gauge only when the same text grants `[Heading]`: Luuk SK0.0 (curated, now `persist`) and Iuno SK0.0 (uncurated, still unknown at 1 stack).
- A team-wide window that stacks on its own trigger now counts its fires per merged window, capped at its stack limit. Without this the widening paid Lupa's S2 to teammates at 0 stacks.

**[Verification Method]**
- Each new assertion failed before its code.
- Solo reference rotations at S0 and S6, before vs after: only Luuk moved (Liberation ×1.400 = 1.75/1.25).
- LOCK B: 10 of 416 teams moved, all of them Luuk teams (+3.79 to +5.79%), and no top team changed. `sequenceEval`: Lupa's S2 team gain went from +12.33% to +22.35% (2 stacks), and the Luuk-team baselines rose.
- Refactor re-run: data identical, meta identical apart from `engineHash`.

**[Residual Risks]**
- New `Simplification` marker in `mergeFireWindows`: a re-trigger refreshes every stack's duration. Cost unmeasured.
- The wielder's own fire-counted stacks are cumulative and never decay (pre-existing, unmarked). Cost 0 on the reference rotations, where each trigger fires at most once before the buffed hits.
- Lupa's stack trigger is the category 'heavy', broader than the four casts her kit names.
- Sigrika SK0.2 is now addressable but stays dead: the Innate Gift? gauge is the remaining blocker.

**[Updated Docs]** `CLAUDE.md`, `docs/history/rules/CLAUDE.md.md`, `.claude/rules/invariants-effects.md`.
