# 2026-12-22 — Roadmap step 19 (#18): gauge income on a bullet hit and on a damage instance

**[Files Changed]**
- `tools/extract/extract_gauge_income.py` (`bullets` lane), `tools/extract/extract_gauge_defs.py` (bullet join `hitGains`/`chainHitGains`/`hitRefused`; `damageEnergy`/`damageEnergyRefused`), `tools/extract/export-manifest.json`, `tools/preprocess.mjs` (stamps hit fields, `hitEnergy`)
- `src/core/rotation-resources.js` (`hitGains`, per-instance `energyHits`, `fromConsumed` gauges with per-stack expiry), `src/core/sim.js` (`energyHitsOf`), `src/core/rotation-rules.js` (hit-grant merge; Changli's True Sight gains removed; Camellya's Crimson Pistil + Crimson Bud)
- Regenerated: `data/gauge-income.json`, `data/gauge-defs.json`, `data/wuwa-data.json`, `data/data-version.json`, `data/wuwa-meta.json`. Tests: `tests/rotation-resources.test.mjs`, `tests/gauge-income.test.mjs`

**[Logic Altered]**
- Bullet lane (commit 1): `能量恢复类GE数组的Id` (per stage) / `命中后对攻击者应用GE的Id` (per victim per hit) SpecialEnergy buffs, 678 moves on 423 bullets; joined by montage identity, 418 joined / 260 refused with reasons; `…共鸣.共鸣N` gates from chain N. Changli's +1 per True Sight Conquest/Charge is read from bullets `1205005011`/`1205005110`.
- Damage lane (commit 2): each bullet-applied damage instance adds its row's signed `SpecialEnergy1..5`, clamped 0..cap, at its hit time (446 ids, 22 resonators); 186 ids refused because no bullet applies them (mostly 11-digit ids on 1108/1309/1312/1413/1508/1610).
- Camellya: Crimson Pistil (ch1, 100 per point; Intro and Ephemeral +100) is spent by her hits; Crimson Bud gains 1 per 10 Pistils consumed, 15 s each, cap 10, none in Budding Mode, all spent by Ephemeral. All three facts were verified per CLAUDE.md "Verified means independently derived" in the coordinator session.

**[Verification Method]**
- Test-first both commits (walk units, Changli merge, Lupa S6 gate, damage-instance clamp/consumed, Bud conversion/expiry/block/spendAll, data pins).
- Commit 1 (6f457c0): No size was stated in advance; the maintainer accepted the measured size on 2026-12-22.
- LOCK B, both commits: 0 of 351 teams move (diff `generatedAt` + `engineHash`). Commit 2's zero was predicted before measuring: no effect reads Pistil, Bud, Imagination, Void Particle, Conformal Charge, Synchronization Rate or an extracted channel.

**[Residual Risks]**
- Not wired: the +4 Concerto per 10 Pistils (1603906030); "Budding Mode ends when all Crimson Pistils are consumed"; "+5% Sweet Dream per Bud consumed" (no effect entry); 81603001004 (no referrer). Listener installer unverified; Budding Mode = tag 强化状态 is a hypothesis; Bud threshold is modelled as 1 per 1000 SE2 (listeners fire at 999+1000k).
- Buds and the unconverted remainder do not carry across segments (understates). A key whose `hitTimes` do not count its instances lands them at first damage.
- Lili's bullet table does not parse; SpecialEnergy5 not read; stance-gated notifies count as fires; SpecialEnergyModifier (ExtraEffect 87) is not applied.

**[Updated Docs]**
- `.claude/rules/invariants-resources.md` (row retitled "Gauge income is read on a CAST and on a BULLET HIT"), `docs/history/rules/invariants-resources.md`, `docs/specs/ROADMAP.md` step 19.
