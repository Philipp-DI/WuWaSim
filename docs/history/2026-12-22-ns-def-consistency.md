# 2026-12-22 — Negative-status damage meets the enemy as it lands (#71)

**[Files Changed]**
- `src/core/enemy-status.js`: `instanceOwnerAt` replaces `lastApplicatorAt`; `resolveEnemyStatusDamage` takes `targetAt(ownerId, t)`; `burstInstants` credits the cycle's first applicator (or the kit's `reseedBy`); afflictions pass their cast time.
- `src/core/team-sim.js`: pricing passes `targetAt` → `memberTargetAt` on the final enemy timeline; `stackPricing` keeps only `capRaiseCount`; `appendToEnemyTimeline` drops its target parameter.
- `tests/enemy-status.test.mjs`: #71 block (first-applicator owner, live shred and ignore on ticks, stack hits, bursts and afflictions).
- `data/wuwa-meta.json`, `data/data-version.json` (LOCK B); `.claude/rules/invariants-status.md` + `docs/history/rules/invariants-status.md`; `docs/NEGATIVE-STATUS-REFERENCE.md` §2d, §4; `docs/specs/ROADMAP.md` §5.

**[Logic Altered]**
- Every status instance (stack hit, tick, burst, kit affliction) is priced with the enemy's Havoc Bane shred and its owner's DEF ignore at the instant it lands. Before, team stack hits used their segment's start-sampled target, and ticks, bursts and afflictions used the clean target. Settled: data plus the maintainer (2026-12-22, wiki Negative Status and Damage pages, client formula 1001). Live reading is a hypothesis (server-side).
- Owner = FIRST applicator since the status was last absent (StackingType 2, instigator written once at creation; research in the session scratchpad `research-71-q1..q3.md`). Hypothesis, unverified (server-side); the wiki's "appears to scale with the last stack" contradicts it, and the maintainer chose the client model. An affliction belongs to its caster. Solo is unchanged (plain target, one member).

**[Verification Method]**
- Test first: the #71 block failed (`instanceOwnerAt is not a function`), then passed.
- Advance statement: only teams with a tick, burst or affliction status alongside Havoc Bane or a member DEF ignore rise, ≤ ~+3 %; Glacio Chafe stack-hit teams may move slightly either way; solo zero.
- LOCK B on the roadmap-frontier tip b2b80fa (same movement on dd2d8ae, 3b1c106 and 64e18b9): 17 distinct teams moved, all with Chisa's Thread of Bane, plus one Xuanling team. 13 rose, max +2.22 % (Suisui>Chisa>Aemeath); 4 fell, max −0.18 % (Chisa>Yangyang>Hiyuki; all four are Hiyuki Glacio Chafe teams. Likely cause, not traced: stack hits landing after the 15 s ignore window, which the segment-start sample had counted as inside it). Member credit moves to the first applicator: Denia −12.33 % / Aemeath +6.08 %, Zani −7.71 % / Phoebe +8.55 %, Rover: Aero −8.21 % / Cartethyia +4.33 %. The solo fixture (`status-damage-reference.json`) is unchanged. The maintainer accepted the totals and the member credit shifts (2026-12-22).
- The advance statement above covered team totals only, not the member-credit shifts; the maintainer accepted those on 2026-12-22.

**[Residual Risks]**
- Who owns an instance, and whether stats are read live, are server-side and unverified; an in-game test would settle them (`research-71-q2.md`, "What remains open").
- ~~Only `defIgnoreForMemberAt` grants (Thread of Bane) reach status damage. Other unscoped DEF-ignore sources on a member do not.~~ Fixed on this branch line: `docs/history/2026-12-22-ns-all-def-sources.md`.
- The presence timeline does not clear Glacio Chafe at max, so its owner persists past a clear on overflow.

**[Updated Docs]** `.claude/rules/invariants-status.md`, `docs/NEGATIVE-STATUS-REFERENCE.md`, `docs/specs/ROADMAP.md`.
