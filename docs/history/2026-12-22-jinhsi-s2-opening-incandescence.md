# 2026-12-22 — Jinhsi S2+ opens the fight on 50 Incandescence

**[Files Changed]**
- `src/core/rotation-rules.js` (`RESOURCE_DEFS[1304]` gets `chainOverrides: { 2: { start: 50 } }`). `tests/rotation-resources.test.mjs`: new opening-level checks, and the S6 answer-key tolerance now scales with the points held. Regenerated `data/wuwa-meta.json` and `data/data-version.json`.

**[Logic Altered]**
- Her S2 reads "restores 50 Incandescence while staying out of combat for more than 4s". Maintainer decision 2026-12-22: an S2+ build starts the fight on 50. Earlier segments still carry their own level, so `start` is read only at fight start.
- This is an exception to "Forte/SpecialEnergy start EMPTY" (`.claude/rules/invariants-resources.md`, the "FULL Resonance meter" row).

**[Verification Method]**
- Test first: "S2 and above open it on 50" failed, then passed. S0 and S1 still open on 0.
- The S6 answer key (BinData 1304310013: 5.0449 + 0.6458 per point) is rounded to 4 decimals. At 50 points that rounding error passed the old fixed 1e-3 bound: measured 37.3363 against 37.3349. The bound is now half a unit per point held.
- LOCK B against 481846e (#19): no team moved (the meta runs S0). Only `characters.1304.bySequence` S2–S6 and `sequenceEval.1304` changed. In the sequenceEval team 1606>1607>1304, S2 went from +0.00 % to +4.21 % team (+7.7 % own) and S6 from +27.49 % to +34.07 %. Only team cycle 1 gains, because from cycle 2 teammates' income already fills the gauge (#19).
- No size was stated in advance; the maintainer accepted the measured size on 2026-12-22.

**[Residual Risks]**
- The out-of-combat restore is modelled only at fight start. The sim has no out-of-combat phase between team cycles, so a later restore cannot happen there.

**[Updated Docs]**
- `.claude/rules/invariants-resources.md` (the "FULL Resonance meter" row) and `docs/history/rules/invariants-resources.md`.
