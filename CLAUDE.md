# CLAUDE.md — WuWaSim

Browser-based team DPS simulator: pure-math engine in `src/core/` (no network at sim time), UI in `index.html` + `src/ui/`. This file states what IS; `docs/history/` records what HAPPENED.

- Background, on demand: `docs/ARCHITECTURE.md`, `docs/GLOSSARY.md` (one concept, one name), `docs/adr/`, `docs/PRINCIPLES.md` (incidents behind each rule), `docs/specs/`. Open work: GitHub Issues.
- `docs/history/archive/` (~1 MB): grep it, never read it whole; in a clone, `git show archive-2026-11:docs/history/archive/<file>`.
- `data/wuwa-data.json` is generated (200k+ lines): never hand-edit, never read whole; grep specific patterns or ask `data-scout`.
- The mattpocock skills read `docs/agents/` (issue tracker, triage labels, domain).

## Goal

Mirror in-game behaviour (self-consistent is not done), data-driven wherever possible, minimal regex in parsers, app code a junior dev can follow (maintainer, 2026-07-31).

## PRINCIPLES

- **Data first.** Read the field the game ships (BinData, nanoka per-instance fields) before parsing kit text; prefer a build-time `tools/` extractor with committed output over runtime parsing in `src/`. A surviving regex is a narrow fallback that refuses to guess: a null the UI can show beats a plausible wrong number. A gap in an old source is a data gap, never a curated exception.
- **Contradictions are findings.** When data contradicts an instruction (the maintainer's included), report the measurement and ask; never execute it quietly, refuse it, or split the difference. Data plus maintainer confirmation is settled: record it (invariant, test or `source` note). With neither, the number is unknown.
- **Tooltip and data disagree: show both.** The sim uses the tooltip value unless a stat-sheet reading settled it; the UI shows both numbers, never a silent correction (maintainer, 2026-12-29; `docs/PRINCIPLES.md`).
- **In-game tests are a last resort.** Only a stat-sheet reading is a reasonable ask, and only if the maintainer has the item. Damage, DPS, buff times and resources cannot be read reliably in game: settle them from data, client code and text, else mark them unverified.
- **Inferred is not verified.** An undocumented field's meaning is "hypothesis, unverified" in code and docs until checked (several examples, structural evidence). Asked how something works, trace the running code through a concrete example.
- **Effects exact, timing within budget.** Every effect, condition, value and stack is exact; only *when* an event lands may be simplified, marked `// Simplification (CLAUDE.md, "Effects exact, timing within budget"): <what>. Cost: <measured % on which rotation> | unmeasured.` A measured cost above 1 % of DPS on any reference rotation (worst-case member) is a bug: file it and model the timing (maintainer, 2026-11-17).
- **No silent zeros.** Core returns a reason code for a legitimate zero or "can't compute yet"; the UI words it. Never swallow an exception into an empty state; fall back to a measure that always exists and label it.
- **Verified means independently derived.** Before an investigative finding is marked done, three agents work it blind to each other: one `research`-skill agent per question (isolated worktree; findings posted as a collapsed `<details>` comment on the ticket, else in the session's `docs/history/` file, never a `research/*` branch), and two read-only `verifier` subagents per claim, each deriving it from a source independent for that claim (a generated field is not independent of its generator), answering CONFIRMED / PARTIALLY CONFIRMED / REFUTED / UNDETERMINED with `file:line` evidence. Only the main session compares them, runs any check needing a modified tree (listing every change and confirming the restore), settles or files each disagreement, names each finding's method, and opens with "In plain terms".

## CRITICAL INVARIANTS — NEVER VIOLATE

Cross-cutting only; area invariants live in `.claude/rules/` (below). Code cites them as `CLAUDE.md, "<title>"`: grep the title here and in `.claude/rules/`.

| Invariant | Detail |
| --- | --- |
| Effect-slot key format | `S{level}.{index}` for chain effects, `IH{node}.{index}` for inherent effects, `SK{node}.{index}` for skill-node effects. Used by `effect-overrides.json`, `build.effectStacks`, and every effect-keyed UI strip. History: `docs/history/rules/CLAUDE.md.md` |
| `multiplierUp` matches NODE skillType | e.g. a `forte_heavy` node uses `'heavy'` for multiplierUp matching |
| DMG bonus matches FORMULA type | `dmgBonusBySkillType` keys match the `skillType` field in formula.js skill objects (fed `formulaType`, NOT the node skillType) |
| Stat nodes authoritative source | Per-node `skillTreeBonuses` (col/tier) is authoritative; `dataset.skillTree` aggregated table is fallback only |
| Element DMG node mapping | `propId 22–27` → `elementId 1–6` (do not offset or reorder) |
| Conditional effects default OFF | Any effect whose condition text contains `when / after / while / upon / duration` is modelled if possible; if not, it defaults to OFF |
| Abilities always hit | Every resonator ability lands; there is no miss, range or accuracy model. "on hit" / "within a certain range" / "nearby" are FIRING conditions that are always satisfied: model the effect, drop the qualifier, don't hedge it. Enemy attacks are not modelled: an effect that needs the wielder to be hit or take damage is a user toggle, OFF by default. |
| `build.rotation` is linear | Graph is built at sim time via `fromLinear()` — never persisted |

## Area rules

`.claude/rules/*.md` load when you Read, Edit or Write a file matching their `paths:`; when planning an area without opening its files, read its rules file first. New area-specific rules go there, not here. `tests/instruction-files.test.mjs` caps this file at 100 lines / 8 KB.

## Commands

```bash
npm test        # every tests/*.test.mjs
npm run sweep   # imports every src module (catches parse errors, broken imports; skips src/ui/app.js)
npm run lint    # ESLint; correctness rules are errors
npm run smoke   # Playwright, build + team pages: after UI changes (else list under Residual Risks)
```

- The Stop hook runs sweep, lint and `npm test` before you can finish; run the suite up front only when you need a baseline. Never work around a hook; when its fix needs the user's decision, ask.
- `npm test` runs LAST: verifiers, stashes and `npm run data`/`meta` rewrite engine bytes.
- Generated-data locks (LOCK A `npm run data`, LOCK B `npm run meta`): `.claude/rules/generated-data-locks.md`.
- Subagents: `data-scout` for lookups in `data/wuwa-data.json` and `data/bindata/`; `verifier` only within "Verified means independently derived". Their models are fixed in `.claude/agents/`.

## Conventions

- **Session history:** a session that changed code, data or rules writes `docs/history/YYYY-MM-DD-<topic>.md`: at most ~25 lines of bullets under **[Files Changed]**, **[Logic Altered]**, **[Verification Method]**, **[Residual Risks]**, **[Updated Docs]**; cite commits/issues instead of restating them. Never append to the archive.
- **Docs match reality:** ordinary docs strike through superseded text. Instruction files (`CLAUDE.md`, `.claude/`) state current truth only: rewrite the rule, move the superseded text verbatim into `docs/history/rules/<file>.md` (one `## <title>` section per rule), and leave a `History:` pointer.
- **Commits** (only when asked; never push unless told): trunk-based on the current branch, `main` included; branch only when asked or for a substantial feature, rework or new topic. Verify first, `git add -A`, then `[scope]: imperative subject`, a 1–2 sentence summary, **Verification**, **References**, and **Notes** only for deviations or deferred items (`git commit -F <tempfile>`).
