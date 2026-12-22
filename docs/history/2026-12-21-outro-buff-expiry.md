# 2026-12-21: Outro buffs expire after their duration (#90)

**In plain terms:** an Outro buff that should last 10 or 14 s used to cover the whole of the next member's turn. It now ends after its duration on the game clock, counted from the swap, and the clock pauses during a freeze. 58 of 344 meta teams fall and none rise. The largest drop is −9.74 %.

**[Files Changed]** Commit ba311ca: `src/core/team-sim.js` (`outroBuffsInMode` stamps `activeUntil = duration`; `outroBuffsAfter` moves the grant onto the rotation's clock once the Intro's `gameTime` has passed, and drops it when expired); `src/core/sim.js` (`amplifyLiveAt` per step; `amplifyAtHitFor` drops an entry a timed hit lands after, with `effectsAtHitFor`'s freeze rule via shared `hitGameTime`); `src/core/skill.js` (`resolveTimedSkill` / `timedInstances` split a row by the (effects, amplify) pair live at each hit); `tests/outro.test.mjs` (Baizhi's 6 s grant to a Sanhua Basic chain vs a permanent grant and no grant); LOCK B regenerated on `roadmap-frontier` 5bbd074 (summary matches b302416 line for line); ROADMAP §5.

**[Logic Altered]** Before, the Outro amplify reached every step of the receiver's Intro and rotation. Now a grant reaches only hits landing before `duration` game seconds after the swap. A grant without a duration (only Yangyang: Xuanling's, `durationSeconds: null`) still lasts the whole turn.

**[Verification Method]**
- Test first: 1 of 55 `outro` assertions failed before; 56/56 after. sweep 0 failed, lint 0 errors, `npm test` 106/106.
- LOCK B, same builds (memberBuilds 0/53 changed): 344 matched teams, 58 down, 286 same, 0 up; movers median −1.56 %, max −9.74 %; only the receiver moves in each team; solo `characters` unchanged; 7 teams left the lists, 7 entered.
- Largest: Chisa/Changli/Aemeath −9.74 %, Taoqi/Changli/Aemeath −9.70 %, Suisui/Changli/Aemeath −9.54 %, Mornye/Changli/Aemeath −9.16 %, Brant/Changli/Aemeath −8.33 %, Baizhi/Lucy/Camellya −5.94 %, Mornye/Lynae/Luuk Herssen −4.31 %.
- Own DPS summed over teams: Camellya −3.19 %, Jinhsi −3.16 %, Aemeath −1.77 % (worst −14.13 %), Luuk Herssen −1.45 %, Yinlin −1.27 %, Youhu −0.90 %; 35 of 53 unmoved.
- Against the advance figures (ticket, #81 claim 4), team share: above the bound Chisa −9.74 % vs 7.6–9.0, Taoqi −9.70 % vs 7.4–8.7, Mornye/Lynae/Luuk −4.31 % vs 3.0–3.4; inside Mornye/Changli −9.16 % vs 7.8–9.2. Receiver share: inside Aemeath −13.69 / −13.60 / −14.13 % vs 12.5–14.7 / 11.7–13.7 / 12.4–14.6, Camellya −4.15 % vs 3.9–7.4 and −3.88 % vs 2.1–4.0, Youhu ≤ −2.62 % vs 1.8–3.7 (claim 3); above Luuk −7.35 % vs 6.3–7.1.
- The maintainer accepted the measured size on 2026-12-21. Explanation, hypothesis, unverified: receivers' share of team damage grew after #81 was measured (steps 12–16, 3.8 data; Aemeath is now 70.5 % of the Chisa team), so the same per-receiver cut is a larger team share.

**[Residual Risks]**
- Yangyang: Xuanling's grant has no duration in the game row, so it lasts the whole turn. Rebecca's stacking grant is still credited at its cap from the swap (existing simplification).
- Rows without per-hit times are judged at the step start. Echo-slot casts get no Outro amplify (`resolveEchoSkill`; predates the change).

**[Updated Docs]** `docs/specs/ROADMAP.md` §5.
