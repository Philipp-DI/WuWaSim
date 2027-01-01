# 2027-01-01 — Skill rows, Lily, Lupa, Brant and Tune Concord (#149, #148, #163, #166, #164)

In plain terms: the reader dropped part of some animation lists and skipped some tables, so a few moves were timed from the wrong animation and two of Lupa's skills were swapped. Both are fixed at the source. Anna's and Lucielle's Tune Concord responses now deal damage.

**[Files Changed]** `tools/extract/{ue_header,ue_tagged,extract_timings,extract_gauge_defs}.py`, `tools/extract/{map-timings,build-skill-join}.mjs`, `tools/preprocess/{resonators,skill-rows,effects}.mjs`, `src/core/{tune-break,enemy-status,formula,sim,team-sim,triggerability}.js`, `src/core/buffs/{weapon-team-windows,conditional-buffs}.js`, 9 test files, regenerated data, LOCK B.

**[Logic Altered]**
- #149: natively serialized arrays and UTF-16 first names are read. No row fails silently: montages 1,598 → 2,259. A row keeps its list in order; nothing is merged.
- #148: Brant's Mid-air Attack 3 takes the row's first montage (0.4156 s → 0.9189 s, hit stop included). A plunge row is timed from its landing, as the bullet route does (Ciaccona, Cartethyia, Yangyang: Xuanling's Azure stance).
- #163: Lily's dodge counter has its own montage (0.4333 s); her bullets now pay her gauge.
- #166: a row whose animations fire only other keys' damage is joined by the animation (47 rows). A gauge hit is paid once per damage id, not once per bullet.
- #164: `tuneConcordResponses`; damage type 15 ignores DEF. A kit that only names a Tune status no longer satisfies an "inflicting" set or weapon.

**[Verification Method]**
- Every finding: one researcher and two verifiers, blind, on tables, prose and client code. Claims were batched per agent. The #164 researcher had seen the type-15 rule, so its DEF answer was not blind; both prose readings confirm it.
- Fixed gear, against HEAD: Brant −6.34 %, Ciaccona +0.92 %, Cartethyia +2.33 % at S0 and −1.4 to −2.1 % at S1–S6, Roccia S2+ −1.1 %; compared teams −1.78 % to +1.64 %. #164 moves no reference rotation.

**[Residual Risks]**
- Unverified: that Tune Concord DMG does not crit. Not modelled: Anna's Bloodthirst and Bloodbathed, Lucielle's Heartforge Synchrony, Hack displacing another Shifting, Brant's branches beyond 600 units.
- Thorns of Ambition is paid at every Outro; cost unmeasured (no reference rotation for Anna).
- Jianxin's Chi Parry no longer grants its 25 Chi: the row that states it joins two keys and is refused.
- Lupa's Climax is in her base kit (Burning Matchpoint), but `CHAIN_LOCKED_SKILLS` allows it from S6 only. Not changed.

**[Updated Docs]** `.claude/rules/invariants-{damage,extraction,resources,status}.md`, `docs/GLOSSARY.md`, `tools/extract/TIMING-EXTRACTION-HANDOVER.md`.
