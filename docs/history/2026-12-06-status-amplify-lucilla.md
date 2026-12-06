# 2026-12-06 — Lucilla S2.0: status amplify gets a producer (#22)

**[Files Changed]**
- `src/core/enemy-status.js`: new `statusAmplifyWindows`, `statusAmplifyAt`; `resolveEnemyStatusDamage({ amplifies })`; `soloStatusDamage({ amplifies })`; tick/burst `damageOf` receives the instance time.
- `src/core/rotation-state.js`: `computeStateTimeline` returns `expiresAtByStep` (step-4 recording extracted to `recordActiveStates`). `src/core/buffs/buff-windows.js`: state windows carry `expiresAt`.
- `src/core/sim.js`, `src/core/team-sim.js`: solo and team wiring (`sim.statusAmplifies`).
- `tests/enemy-status.test.mjs` (new block), `tests/dead-scope.test.mjs` (incoming and status lanes skipped by `appliesTo`; `1109.S2.0` allow-list entry removed), `tests/status-grant.test.mjs` (comment).
- `data/wuwa-meta.json`, `data/data-version.json`: regenerated (LOCK B).

**[Logic Altered]**
- A state-bound status-lane amplify becomes a window on the shared enemy timeline. It pays every member's instances of that status, per the maintainer's 2026-10-03 decision.
- The window runs to the state's own timer, so Lucilla's 30s grace after Letting It Go outlives her segment (maintainer, 2026-12-06).
- Cartethyia SK0.0 is excluded (it's gated on Mandate of Divinity, which isn't modelled) and filed as #135.

**[Verification Method]**
- New tests went red (missing export), then green. Full `npm test`, `npm run sweep` and `npm run lint` pass.
- LOCK B: only 1109's sequence rows S2–S6 moved: team [Chisa, Lucilla, Hiyuki] +22,886 team damage (+0.98% of baseline); her own damage is unchanged. No reference solo total moved (fixture pinned).

**[Residual Risks]**
- If she swaps out still in Reminiscence (no Letting It Go yet), the window ends at her last step. The state's real end in that case is unverified.
- The 80% is added to any other status amplify by source; no second source exists to test that stacking against.
- Pre-existing, untouched: `team-sim.js` pushes `capRaiseWindowsFromSteps` twice per rotation segment (harmless; each source counts once).

**[Updated Docs]**
- `.claude/rules/invariants-status.md` row rewritten; `.claude/rules/invariants-effects.md` phrase updated; superseded text in `docs/history/rules/`.
