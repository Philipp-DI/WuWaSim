# 2026-12-30 — A buff applied again is refreshed, not doubled (#170)

In plain terms: when a healer triggers a team buff twice, or two members wear the same set, the team now gets it once, as in game. Before, both copies paid.

**[Files Changed]** `buff-windows.js`, `sonata-buffs.js`, `buffs.js`, `sim.js`, `team-sim.js`; `tests/team-buffs.test.mjs`; `wuwa-meta.json`.

**[Logic Altered]**
- Every set, echo and kit team window carries a `buffKey` and a `stackLimit`. `stacksWithinLimit` pays the limit once per hit and names the buff once per step: across segments, across wearers, and between a wearer's own window and a teammate's.
- Received windows are read before a member's own: the first applier's value is kept.
- Sanhua S6 and Roccia S2 keep their own caps of 2 and 3 across windows.

**[Verification Method]**
- Two blind verifiers. Client code: `StackingType` 2 finds the buff by id whoever applied it, caps the stacks, restarts the timer and keeps the first applier's magnitude; PARTIALLY CONFIRMED because `BDenyOverflowApplication` and `BClearStackOnOverflow` could change it. Both are 0 on the rows used (checked in the main session; one of set 40's six element rows read). Raw tables: CONFIRMED for all ten team-wide sets and both echoes, no counterexample.
- 342 suggested teams at fixed gear: 263 down, none up, 173 by more than 1 %, median -1.09 %, worst -24.82 % (Baizhi/Iuno/Jiyan: two Rejuvenating Glow and two Bell-Borne Geochelone).
- `benchmark-gap.mjs` unchanged (team DPS 1.154x).
- New tests: 4 of 7 checks fail with the limit switched off.
- LOCK B, against the commit before #169: 30 of 52 resonators got another top team. Entries with two Rejuvenating Glow wearers: 46 before #169, 96 with #169 alone, 52 now. Suisui is still in 28 top teams (7 before #169, 33 with #169 alone).

**[Residual Risks]**
- Two wielders of the same team weapon still stack (#160).
- The optimizer keeps one build per resonator, so 52 of 416 team entries hold two wearers of set 7, whose second copy is worth little.

**[Updated Docs]** `.claude/rules/invariants-team-gear.md` ("A buff applied again is refreshed, never doubled"), `ARCHITECTURE.md`, `specs/ROADMAP.md`.
