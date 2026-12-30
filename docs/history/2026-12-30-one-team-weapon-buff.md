# 2026-12-30 — Two wielders of one team weapon grant it once (#160)

In plain terms: team weapons say "effects of the same name cannot be stacked". The sim added every wielder's copy; now each member holds one.

**[Files Changed]** `conditional-buffs.js`, `stats.js`, `team-sim.js`, a comment in `buffs.js`; `tests/team-buffs.test.mjs`; `wuwa-meta.json`.

**[Logic Altered]**
- `stats.js` hands out the weapon half (`weaponTeamWide`) apart from the set half (`sonataTeamWide`); `weaponSonataTeamWide` and its merging are gone.
- A member holds one flat bundle per weapon: its own, else the most recent teammate's (`teammateWeaponBundles`).
- Emerald Sentence's window: a later one ends the earlier one, and a wielder never receives a teammate's copy.

**[Verification Method]**
- All 14 team weapons read: each either says so in its tooltip or its ranks remove each other's tag in `db_buff`; every row is `StackingType` 2, limit 1.
- 339 suggested teams at fixed gear: exactly the 7 with two Freeze Frame or two Skull Thrasher wielders fall (-6.04 % to -7.54 %); no other team moves.
- Four of the five new checks fail on 94d4647. `benchmark-gap.mjs` unchanged (1.154x).
- LOCK B: 407 of 416 team entries are the same, 7 fall, 2 are new; no top team and no gear changed.

**[Residual Risks]**
- Wildfire Mark, Lullaby and Firstlight's Herald at two different RANKS: the data would let both hold, the tooltip forbids it. The tooltip is followed; the page doesn't show the conflict.
- "The last one applied" is taken from turn order, not from when each grant fires. It matters only for two different ranks. Unmeasured.

**[Updated Docs]** `.claude/rules/invariants-team-gear.md` ("A member holds one team buff per WEAPON NAME"), `ARCHITECTURE.md`.
