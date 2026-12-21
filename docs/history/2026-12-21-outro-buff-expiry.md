# 2026-12-21: Outro buffs expire after their duration (#90)

**In plain terms:** an Outro buff that should last 10 or 14 s used to cover the whole of the next member's turn. It now ends after its duration on the game clock, counted from the swap, and the clock pauses during a freeze. 58 of 344 meta teams fall and none rise. The largest drop is −9.74 %.

**[Files Changed]**
- `src/core/team-sim.js`: `outroBuffsInMode` stamps `activeUntil = duration` on each grant. `outroBuffsAfter` moves the grant onto the rotation's clock once the Intro's `gameTime` has passed, and drops it if it has expired.
- `src/core/sim.js`: each step reads the amplify entries live at its game start (`amplifyLiveAt`). For timed hits, `amplifyAtHitFor` drops an entry when the hit lands after it ends; it uses the freeze rule of `effectsAtHitFor` (shared `hitGameTime`).
- `src/core/skill.js`: `resolveTimedSkill` / `timedInstances` split a row by the (effects, amplify) pair live at each hit.
- `tests/outro.test.mjs`: Baizhi's 6 s grant to a Sanhua Basic chain, compared against a permanent grant and against no grant.
- `data/wuwa-meta.json`, `data/data-version.json`: regenerated on `roadmap-frontier` 5bbd074; the summary matches the run on b302416 line for line. `docs/specs/ROADMAP.md`: §5 line struck.

**[Logic Altered]** Before this change the Outro amplify reached every step of the receiver's Intro and rotation. Now a grant reaches only hits that land before `duration` game seconds after the swap. A grant without a duration (only Yangyang: Xuanling's, `durationSeconds: null`) still lasts the whole turn.

**[Verification Method]**
- Test first: 1 of 55 `outro` assertions failed before the fix; 56/56 pass after it.
- LOCK B, same builds (memberBuilds 0/53 changed): 344 matched teams; 58 down, 286 same, 0 up. Median of the movers −1.56 %, max −9.74 %. In every team only the receiver moves. Solo `characters` entries are unchanged. 7 teams left the lists and 7 entered.
- Largest team movers: Chisa/Changli/Aemeath −9.74 %, Taoqi/Changli/Aemeath −9.70 %, Suisui/Changli/Aemeath −9.54 %, Mornye/Changli/Aemeath −9.16 %, Brant/Changli/Aemeath −8.33 %, Baizhi/Lucy/Camellya −5.94 %, Mornye/Lynae/Luuk Herssen −4.31 %.
- Per resonator, own DPS summed over teams: Camellya −3.19 %, Jinhsi −3.16 %, Aemeath −1.77 % (worst −14.13 %), Luuk Herssen −1.45 %, Yinlin −1.27 %, Youhu −0.90 %. 35 of 53 resonators are unmoved.
- Against the advance figures (ticket and #81 claim 4), team share:
  - Above the bound: Chisa −9.74 % vs 7.6–9.0; Taoqi −9.70 % vs 7.4–8.7; Mornye/Lynae/Luuk −4.31 % vs 3.0–3.4.
  - Inside: Mornye/Changli −9.16 % vs 7.8–9.2.
- Receiver share:
  - Inside the bound: Aemeath −13.69 / −13.60 / −14.13 % vs 12.5–14.7 / 11.7–13.7 / 12.4–14.6; Camellya −4.15 % vs 3.9–7.4 and −3.88 % vs 2.1–4.0; Youhu ≤ −2.62 % vs 1.8–3.7 (claim 3).
  - Above: Luuk −7.35 % vs 6.3–7.1.
- The maintainer accepted the measured size on 2026-12-21.
- Explanation, hypothesis, unverified: the receivers' share of team damage grew after #81 was measured, through steps 12–16 and the 3.8 data (Aemeath is now 70.5 % of the Chisa team). The same per-receiver cut is therefore a larger share of the team.
- sweep 0 failed, lint 0 errors, `npm test` 106/106.

**[Residual Risks]**
- Yangyang: Xuanling's grant has no duration in the game row, so it lasts the whole turn.
- Rebecca's stacking grant is still credited at its cap from the swap (existing simplification).
- Rows without per-hit times are judged at the step start.
- Echo-slot casts still get no Outro amplify (`resolveEchoSkill`); this predates the change.

**[Updated Docs]** `docs/specs/ROADMAP.md` §5.
