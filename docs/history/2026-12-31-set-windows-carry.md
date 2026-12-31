# 2026-12-31 — A wearer's set bonuses survive the swap (#171)

In plain terms: Sierra Gale and Celestial Light give +30 % element DMG for 15 s after the Intro. In a team the wearer now gets it. Every other timed set bonus also runs on into the wearer's next turn instead of being cut at the end of the segment.

**[Files Changed]** `buff-timeline.js`, `buff-windows.js`, `sim.js`, `team-segment.js`, `team-sim.js`; `buff-timeline.test.mjs`, `team-segment.test.mjs`, `team-buffs.test.mjs`.

**[Logic Altered]**
- The fires carry (#37) also lists every cast with its end and heal (`casts`). `stackTimeline` counts the ones still running, each with its own lifetime. Intro, rotation, Outro and off-field hits read it.
- Outro heal ticks (#96) join the wearer's carry, so she keeps her own copy too.
- Echo auras (Fallacy of No Return) use the same windows and carry over too. Weapon buffs of the wielder are flat, so none was cut.
- UI strips start at their segment and end at the buff's real end, not at the end of the cast it runs out in.

**[Verification Method]**
- The new tests failed before the fix. 352 suggested teams, 3 cycles: 287 rise, none fall, 25 by more than 1 %, max +2.73 % (Suisui/Brant/Chixia). Solo is unchanged.
- Wearing set 4 or 5 in those teams, 18 Aero and Spectro members gain 3.4 to 20.6 % own damage from the fix (Jiyan 9.8 to 12.8 %, Jinhsi 7.7 to 9.8 %).
- Optimizer search, 18 Aero and Spectro members: Jinhsi and Lucy move from Gilded Revelation to Celestial Light, by 1.5 % and 0.2 %. The rest keep their set. For Jiyan, Sierra Gale is now 0.2 % behind set 29 (was 9.3 %).
- Client tables: the self set buffs carry no tag that ends them on a swap.

**[Residual Risks]**
- The game opens these windows as the cast begins, the sim at its end: up to 8.3 % solo (Chixia) and 1.94 % team DPS (Lupa/Jianxin/Aemeath). Not filed yet.
- The tables refresh all stacks together; the sim expires each alone (#133). Gilded Revelation is up to 2.0 % of team DPS low on Jinhsi, which leaves her set choice within 0.3 %.
- `wuwa-meta.json` is stale until LOCK B runs.

**[Updated Docs]** `ARCHITECTURE.md`, `.claude/rules/invariants-team-gear.md`.
