# 2026-12-28: thirty effects with an unknown trigger resolved (#31)

**[Files Changed]**
- `data/effect-overrides.json` (30 slots, 19 resonators), `src/core/{buffs,sim,rotation-rules}.js`, `docs/ARCHITECTURE.md`
- Tests: `effect-windows`, `rotation-resources`, `stack-metadata`, `team-buffs`, `effect-slot-pins.json`; regenerated `wuwa-data.json`, `wuwa-meta.json`

**[Logic Altered]**
- Recount: 149 of 503 chain, inherent and skill-node effects had `trigger: unknown`; 119 remain.
- `untilConsumed` windows take `seconds` and `includesTriggerCast`; a resolved `__echo__` step registers as a cast, so triggers can name it.
- New gauge Momentum (Jiyan, `minChain: 6`) and state Lunar Cycle (Iuno, 15 s).
- Baizhi S6 is a 20 s window from her Resonance Skill, no longer flat for teammates; Lupa's Pack Hunt pays the team.
- Youhu S6 no longer counts Scroll Divination as a stack: one stack, reported unknown.

**[Verification Method]**
- Blind check: one research agent and two verifiers (game tables, kit prose). It corrected Brant's inherent (permanent, not mid-air only), Yinlin's mark (Punishment Mark counts), Momentum income (Lance of Qingloong) and the kit moves that count as Echo Skill casts.
- LOCK A: exactly 30 slots moved. LOCK B: of 322 teams in both files 154 moved, all up (max +14.0 %) and all holding a touched resonator; 24 teams new, 2 best teams changed.

**[Residual Risks]**
- Galbrena S4 sees only her own Echo Skill. Iuno S6 re-entering Lunar Cycle and Lupa's Nowhere to Run ending Pack Hunt are not modelled.
- Xuanling's 25 s cooldowns are not modelled; her top teams cycle in 28 s or more, so they do not bind there.
- Yuanwu S5 follows the kit (Wedge on field); the game row shows no such check.
- 119 effects still unknown: ER/stat-scaled (#142), Unison (#117), SQL (#162), status-gated (#135), unmodelled gauges and HP gates.

**[Updated Docs]** `docs/ARCHITECTURE.md`
