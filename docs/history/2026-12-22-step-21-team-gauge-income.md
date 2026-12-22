# 2026-12-22 — Roadmap step 21: team-wide gauge income (#19)

**[Files Changed]**
- New `src/core/team-gauge-income.js`. Changed: `src/core/rotation-resources.js` (`incomeTracker`, `creditGaugeIncome`, `computeResourceEndLedgers`; `clearedOnSwap` no longer read in the walk), `src/core/rotation-rules.js` (Jinhsi, Galbrena, new Sigrika gauge), `src/core/sim.js` (`teamHits`, `ownEchoName`, `resourceEndLedgers`), `src/core/team-segment.js` (`incomeLedgers` carry, `teamHits` input), `src/core/team-sim.js` (crediting hooks, `offFieldContributionOf`, `teammateHitsInWindow`), `tests/rotation-resources.test.mjs`, `tests/team-segment.test.mjs`. Regenerated `data/wuwa-meta.json` and `data/data-version.json`.

**[Logic Altered]**
- Every segment's events go into the other members' carry on the team clock: damaging hits (element, plus whether the hit is a Coordinated Attack) and Echo Skill casts (by echo name). A member's own Intro and rotation are still paid by her own walk. A new `incomeLedgers` carry holds per-element cooldowns, the Outro window and the echo-name record.
- Jinhsi: all 24 DamageTrigger rows. Each element pays +1 every 3 s, and a Coordinated Attack of each element pays +2 every 3 s. For 20 s after her Outro both run every 1 s (Temporal Bender, rows x002/x004). Benched teammates' off-field hits during her own window feed her walk through `teamHits`, so her segment is run twice. Crediting them after the segment instead measured 2.55 % low on 1204>1206>1304.
- Galbrena: +8 per distinct echo name (row 1208003101). Afterflame and the name record clear at her swap-out.
- Sigrika: new gauge Soliskin Vitality on channel 3, cap 60. It pays +10 per distinct echo name (row 1412999995), her Outro resets the name record, and each Schemata/Runic cast spends 30, or everything if she holds less.

**[Verification Method]**
- Test first: new blocks in `tests/rotation-resources.test.mjs` failed, then passed:
  - per-element cooldowns, coordinated hits, the Outro window and the echo-name record;
  - the defs checked against the trigger rows;
  - three team runs (Galbrena, Sigrika, Jinhsi) that open on teammates' income.
- `tests/team-segment.test.mjs` pins the ledger crossing the clock.
- LOCK A: only `generatedAt` changed.
- LOCK B against `roadmap-frontier` 6607516: only `sequenceEval.1208/1304` and Jinhsi's and Galbrena's teams moved, all of them up.
  - Jinhsi: 1204>1607>1304 +20.13 %, 1204>1206>1304 +19.60 %, 1607>1509>1304 +18.08 %, 1606>1607>1304 +17.47 %, 1410>1607>1304 +16.78 %, 1607>1211>1304 +12.29 %. Her own damage rose 36.6–45.2 %. She enters Stella Glamor holding 30 in team cycle 1 and the cap of 50 from cycle 2.
  - Galbrena: 1410>1509>1208 +2.54 % down to 1206>1211>1208 +0.99 % (her own damage +5.5 %).
  - Re-ranked: 3 teams entered the ranking and 3 left it. Sigrika's teams show 0.00 %.
- Size accepted by the maintainer 2026-12-22. No size was stated in advance. Measured: Jinhsi's teams +12–20 %, her own damage +36–45 %; Galbrena's teams +1.0–2.5 %; Sigrika's 0.

**[Residual Risks]**
- Sigrika's gauge has no consumer yet. SN0.0/SN0.1 wait on #20, and Innate Gift? has no stack source. A second listener row, 1412003994 (+60), is unexplained and is not modelled.
- The DamageSubType 0 gate is read as "Coordinated Attack" from kit text only (hypothesis, unverified). The DamageType 5/6 exclusion is unread; status damage never feeds the gauge.
- Timing: a teammate's hit lands at its step's start. Within Jinhsi's window it lands at the gameTime start of the step it falls in, so hits spread over a Liberation freeze collapse onto one instant. Cost: unmeasured.
- Galbrena's Threshold State gate stays unmodelled. Her own echo, cast inside Demon Hypostasis, still pays.

**[Updated Docs]**
- `docs/specs/ROADMAP.md` (step 20 and step 21 status lines). `.claude/rules/invariants-resources.md`: three rows rewritten, a new row "A team-wide gauge fills from EVERY member's segment", and the source glob. `docs/history/rules/invariants-resources.md`.
