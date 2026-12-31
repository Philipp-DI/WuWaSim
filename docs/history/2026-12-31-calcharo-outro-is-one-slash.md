# 2026-12-31 — Calcharo's Outro is one slash (#174)

In plain terms: Calcharo's Outro summons a Phantom that slashes once. The sim let it hit every second for 14 seconds, so every team with him was too high.

**[Files Changed]** `tools/preprocess/resonators.mjs`, `wuwa-data.json`, comment in `off-field.js`; test `outro`.

**[Logic Altered]**
- "Phantom" no longer marks a turret. The 14 s and 1 s were code defaults; no source states them.
- The Outro is now an ordinary Outro row, 587.94 % of ATK, paid once per swap.

**[Verification Method]**
- Kit text ("with a slash", 195.98 % + 391.96 %), rows 1301610001 / 1301610002 (19598, 39196) and the bullet schedule (1301600005 spawns them once, at 0.35 s and 0.7 s) agree.
- 352 suggested teams: only his 10 move, all down, -5.4 % to -20.6 % (Rover: Aero/Ciaccona/Calcharo).

**[Residual Risks]**
- Rover: Havoc's field is left as it was: the text says every 2 s for 6 s, the bullet data 5 hits 1 s apart. Not settled.
- Galbrena's `outroBurst` is paid in both teammates' windows, so twice per swap. Found here, not fixed.

**[Updated Docs]** `.claude/rules/invariants-effects.md`.
