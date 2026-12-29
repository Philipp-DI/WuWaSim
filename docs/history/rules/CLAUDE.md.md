# CLAUDE.md — rule history

Superseded text of rules in the root `CLAUDE.md`. See `README.md` in this folder.

## 2026-12-04 rewrite (190 lines / 14.9 KB → ≤ 100 lines / 8 KB)

The whole file was rewritten with the maintainer (`docs/history/2026-12-04-claude-md-trim.md`).
The previous text, verbatim: `git show a8c348b:CLAUDE.md`. Cut: the persona, the generic
architecture bullets, the cognitive workflow and tools sections, the layout orientation, the
rules-file table and the hook mechanics. Moved: "Honesty over results", "be concise" and the
summary format to the maintainer's global `~/.claude/CLAUDE.md`; naming, DRY and "Complete
migrations" to `.claude/rules/code-style.md`; "Effect-slot keys are FROZEN before anything
reads them" to `.claude/rules/invariants-effects.md`. Changed: tests run up front only when a
baseline is needed (the Stop hook runs them after); subagents only for data lookups and the
Verified protocol; history files only for sessions that changed something, ~25 lines;
commit messages drop the Files changed / Files NOT touched sections.

## Effect-slot key format

Superseded 2026-12-06 by #20 (`docs/history/2026-12-06-stacking-clauses-sk-slots.md`):
roadmap step 4 had already added and frozen the `SK{node}.{index}` namespace,
but `effect-overrides.json` and `build.effectStacks` could not address it. Verbatim:

> | Effect-slot key format | `S{level}.{index}` for chain effects, `IH{node}.{index}` for inherent effects. Used by `effect-overrides.json`, `build.effectStacks`, and every effect-keyed UI strip |

## Effect-slot keys are FROZEN before anything reads them

Superseded 2026-11-21 by roadmap step 4 (#102, `docs/history/2026-11-21-step-4-freeze-phase.md`):
the rule was enforced only by the order of passes inside `main()`, and the
fingerprint replay kept its own copy of that order, so a reorder failed only
after `npm run data`. Override suppressions removed effects and renumbered the
slots after them. Verbatim:

> | Effect-slot keys are FROZEN before anything reads them | `S{level}.{index}` addresses effects from `effect-overrides.json` AND from a saved build's `effectStacks`, so any preprocess pass that changes an effect COUNT must run BEFORE the overrides. `bindSkillScopes` drops what it cannot scope; ordered after the overrides it silently moved Luuk Herssen's curated S6.0 patch onto a different effect. Guarded by `tests/effect-slot-fingerprint.test.mjs` (re-pin: `node tools/effect-slot-pins.mjs --write`) |

## TEST COMMANDS — browser smoke test

Superseded 2026-11-21, when `tools/smoke-browser.mjs` (`npm run smoke`) was
committed. Earlier sessions ran Playwright through throwaway scripts in
`C:\tmp`, so a fresh session did not know a browser check was available
(`docs/history/2026-11-21-smoke-script.md`). Verbatim:

> After UI-touching changes, also smoke-test the build and team pages in a browser;
> without a browser tool, list that under **[Residual Risks]**.

## PRINCIPLES — Inferred is not verified

2026-12-29: in-game tests became a last resort (maintainer), so they left the list
of ordinary checks. Verbatim:

> An undocumented field's meaning is "hypothesis, unverified" in code and docs until checked (several examples, structural evidence, in-game test).
