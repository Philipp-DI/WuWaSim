# 2026-12-22 — Roadmap step 21: team-wide gauge income (#19)

**[Files Changed]** Commit 481846e (merged in 64e18b9): new `src/core/team-gauge-income.js`; `rotation-resources.js` (`incomeTracker`, `creditGaugeIncome`, `computeResourceEndLedgers`; the walk no longer reads `clearedOnSwap`), `rotation-rules.js` (Jinhsi, Galbrena, new Sigrika gauge), `sim.js` (`teamHits`, `ownEchoName`, `resourceEndLedgers`), `team-segment.js` (`incomeLedgers` carry, `teamHits` input), `team-sim.js` (crediting hooks, `offFieldContributionOf`, `teammateHitsInWindow`); tests `rotation-resources`, `team-segment`; LOCK B.

**[Logic Altered]**
- Each segment's damaging hits (element, Coordinated Attack or not) and Echo Skill casts (echo name) go into the other members' carry on the team clock; a member's own Intro and rotation stay paid by her own walk. `incomeLedgers` carries per-element cooldowns, the Outro window and the echo-name record.
- Jinhsi: all 24 DamageTrigger rows `13047{element}00{n}`: per element +1 every 3 s (n=1), +2 every 3 s on a Coordinated Attack (n=3, DamageSubType 0), both every 1 s for 20 s after her Outro (Temporal Bender, n=2/n=4). Benched teammates' off-field hits in her window feed her walk via `teamHits` (her segment runs twice); crediting them after the segment measured 2.55 % low on 1204>1206>1304.
- Galbrena: +8 per distinct echo name (row 1208003101); Afterflame and the name record clear at her swap-out.
- Sigrika: new gauge Soliskin Vitality (channel 3, cap 60): +10 per distinct echo name (row 1412999995), her Outro resets the record, each Schemata/Runic cast spends 30 (or all if she holds less).

**[Verification Method]**
- Test first (`rotation-resources`): per-element cooldowns, coordinated hits, Outro window, echo-name record, defs against the trigger rows, three team runs opening on teammates' income; `team-segment` pins the ledger crossing the clock. LOCK A: `generatedAt` only.
- LOCK B, branch base 6607516: only `sequenceEval.1208/1304` and Jinhsi's and Galbrena's teams moved, all up. Jinhsi 1204>1607>1304 +20.13 %, 1204>1206>1304 +19.60 %, 1607>1509>1304 +18.08 %, 1606>1607>1304 +17.47 %, 1410>1607>1304 +16.78 %, 1607>1211>1304 +12.29 % (own +36.6–45.2 %; Stella Glamor at 30 in cycle 1, the cap of 50 from cycle 2). Galbrena 1410>1509>1208 +2.54 % to 1206>1211>1208 +0.99 % (own +5.5 %). 3 teams entered the ranking, 3 left; Sigrika's 0.00 %.
- Merged tip (64e18b9 commit message, against 3b1c106): Jinhsi's teams +16.78–20.13 %, Galbrena's +1.24–3.14 % (top 1110>1410>1208 carries a #91 team-wide Outro giver).
- No size was stated in advance; the maintainer accepted the measured size on 2026-12-22.

**[Residual Risks]**
- Sigrika's gauge has no consumer (SN0.0/SN0.1 wait on #20; Innate Gift? has no stack source); listener row 1412003994 (+60) is unexplained, not modelled.
- DamageSubType 0 = "Coordinated Attack" is from kit text only (hypothesis, unverified); the DamageType 5/6 exclusion is unread; status damage never feeds the gauge.
- Timing: a teammate's hit lands at its step's start; in Jinhsi's window, at the gameTime start of the step it falls in, so hits over a Liberation freeze collapse to one instant. Cost: unmeasured.
- Galbrena's Threshold State gate is unmodelled; her own echo, cast inside Demon Hypostasis, still pays.

**[Updated Docs]** `docs/specs/ROADMAP.md` steps 20–21; `.claude/rules/invariants-resources.md` (three rows rewritten, new row "A team-wide gauge fills from EVERY member's segment", source glob); `docs/history/rules/invariants-resources.md`.
