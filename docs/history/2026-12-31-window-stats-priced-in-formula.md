# 2026-12-31 — Buff windows price ATK, Crit. DMG and amplify as the formula does (#145, part 1)

In plain terms: a timed "+15 % ATK" was paid as +15 % damage. In the game it adds 15 % of base ATK (character plus weapon, about 40 % of the total), so it was worth roughly double. It is now exact, and windows can also carry Crit. DMG, all-DMG and an amplify for one element.

**[Files Changed]** `src/core/formula.js` (`extraStatFactors`), `src/core/buffs/buff-windows.js`, `src/core/skill.js`, a call in `src/core/sim.js`; `tests/buff-timeline.test.mjs`, `tests/team-buffs.test.mjs`.

**[Logic Altered]**
- Every live window adds its stat into that stat's own bucket of the hit. This is the one window path, so it also corrects windows that existed before: set ATK (Rejuvenating Glow, Moonlit Clouds' kind), echo ATK, kit team ATK (Changli S4).
- Amplify windows (Bell-Borne Geochelone, kit team amplify) add to the hit's own amplify instead of multiplying it, as every other amplify source already did.
- A window that names no stat pays nothing; it was a whole-step multiplier. None exists today.

**[Verification Method]**
- Red then green: nine checks in `buff-timeline` compare a hit under a window with `computeDamage` holding the same stat.
- 54 suggested builds: a window open the whole rotation equals the same stat handed in as a team bundle to 4e-16 for ATK, Crit. DMG and all-DMG. Amplify differs only on Echo Skill hits, below.
- 352 suggested teams at fixed gear, 3 passes: all fall, median −9.45 %, worst −22.01 % (Rebecca > Verina > Lupa), least −0.69 %. The amplify half alone: 250 fall, median −1.35 %, worst −3.80 %. Solo, 13 of 54 builds fall, worst −10.05 % (Mornye).
- Benchmark team DPS gap 1.164x → 1.238x: the over-credit was hiding part of the gap.

**[Residual Risks]**
- Chain and inherent ATK% on the wearer (`skill.js scalingRatio`) still scales TOTAL ATK, the same error on another path. Not touched.
- An Echo Skill hit gets no amplify from Outros, gear or team bundles (`resolveEchoSkill` is given none), but does from a window. Not touched.
- LOCK B not run: `wuwa-meta.json` is stale until the merge.

**[Updated Docs]** `.claude/rules/invariants-damage.md` ("A buff WINDOW adds its stat into the formula").
