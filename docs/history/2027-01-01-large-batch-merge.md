# 2027-01-01 — The roster-wide batch together (#173, #137, #130, #171, #147, #174, #175, #145, #142)

In plain terms: nine issues were solved on separate branches and merged one by one. Each has its own entry of 2026-12-31; this one holds what only the merge shows. Team numbers fall, because the sim credited weapon and ATK buffs too much.

**[Files Changed]** See the nine entries. Merge-only: `src/core/team-sim.js`, `src/core/buffs/{weapon-team-windows,buff-windows}.js`, `tests/team-buffs.test.mjs`, `tests/derived-stats.test.mjs`, `docs/TIMING_MODEL.md`, `data/wuwa-meta.json` (LOCK B).

**[Logic Altered]**
- An earned Plume Step (#175) opens heal-triggered weapon buffs (#145), at its own time; an unearned one opens none.
- An Intro or Outro applies a status only by a kit rule (#130), also where that status would trigger a weapon (#145).
- A Crit. DMG window from a derived stat (#142) is priced per hit, as every other window (#145). Crit. Rate and flat ATK windows still fold into the step.
- A derived grant that needs its holder on the field skips off-field hits (#147).

**[Verification Method]**
- Blind verifiers, one from tables and client code and one from kit text where both exist, for #137, #130, #171, #174, #175, #145 and #142. Their corrections are in the code or below.
- 352 suggested teams at fixed gear: all move, 4 up, median −12.33 %, from −33.74 % (Rover: Aero, Ciaccona, Calcharo, whose Outro is now one slash) to +0.99 % (Iuno, Qiuyuan, Galbrena). Solo: 261 of 2,200 runs move.
- LOCK B, re-geared: the best team of 52 anchors falls by a median 9.9 % (0.6 % to 23.1 %), and 15 anchors get another best team. The 6 suggested builds are unchanged.
- Benchmark team DPS gap: 1.164x → 1.222x. The old credit was hiding part of the gap.

**[Residual Risks]**
- Unverified: a teammate's Intro also holds the field of a benched member. If not, 34 of 352 teams move, at most +1.83 %.
- Unverified: that attribute 95 and effect 37 (amplify) add up. The server computes damage, so the client cannot show it.
- #145 stays open for Firstlight's Herald and for Unspoken Rue on Suoming.
- Mortefi's Marcato interval may be 0.384 s instead of 0.35 s (row timings, unverified).

**[Updated Docs]** `docs/TIMING_MODEL.md`, `.claude/rules/invariants-effects.md`.
