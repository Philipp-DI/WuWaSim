# 2026-12-30 — Gear is judged in several full teams, wearing real echoes (#177)

In plain terms: the optimizer keeps one build per character. It used to try gear in one short team, without echoes. Now it tries gear in up to three of the character's best teams, with the echoes the build will really wear.

**[Files Changed]** `tools/optimize/team-rank.js`, `tools/optimize/synergy-hints.js` (`contextTeammatesFor` deleted), `src/core/substat-allocate.js`, `src/core/triggerability.js`, `data/wuwa-meta.json`, `data/data-version.json`, `tests/team-rank.test.mjs`, `tests/substat-allocate.test.mjs`.

**[Logic Altered]**
- `probeTeamsFor`: up to three full candidate teams, of any anchor, that share no other teammate, best stand-in DPS first. Stand-ins now run their curated resonance mode.
- `withEchoes`: trials, stand-ins and the result wear the same real echoes. Trials used `id: null`, so the main echo's own buff was never counted.
- `allocationToEchoSubstats` dropped rolls when six stats were used (Sanhua and Rover: Aero had 24 of 25). It now fits every roll.
- `inflictsStatus` is cached: its text scan was a quarter of the search's time. Results are unchanged.

**[Verification Method]**
- Options compared at fixed teams (369 suggested teams, real builds): #96 gear = 0; the three best teams, teammates may repeat, +1.66 %; three teams without a shared teammate +2.75 % (179 up, 91 down). Best-affinity or evenly spaced teams without real echoes were worse than before (−0.51 %, −2.74 %).
- LOCK B against #96: best team per anchor 27 up, 7 down, mean +1.43 % (−5.96 % Rover: Aero … +8.71 % Roccia). Verina and Buling are back on Rejuvenating Glow.
- The new tests fail on a09cd03.

**[Residual Risks]**
- One build per character stays a compromise: Rover: Aero −5.96 %, Yinlin −3.12 %, Aalto −2.52 %, Yangyang −1.16 % on their best team.
- Sanhua, Mortefi, Aalto, Jianxin, Taoqi and Roccia wear Rejuvenating Glow without healing: only its main echo's team buff (Bell-Borne Geochelone) pays, not the set.
- The build page's six solo suggestions (`suggested-build.js`) still try gear without echoes.
- `npm run meta` took 13 min.

**[Updated Docs]** `.claude/rules/invariants-optimizer.md`, `docs/history/rules/invariants-optimizer.md`.
