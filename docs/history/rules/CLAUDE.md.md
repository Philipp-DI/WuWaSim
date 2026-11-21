# CLAUDE.md — rule history

Superseded text of rules in the root `CLAUDE.md`. See `README.md` in this folder.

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
