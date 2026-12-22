# 2026-12-22 — Roadmap step 19 (#18): gauge income on a bullet hit

**[Files Changed]**
- `tools/extract/extract_gauge_income.py` (new `bullets` lane), `tools/extract/extract_gauge_defs.py` (bullet → key join, `hitGains` / `chainHitGains` / `hitRefused`), `tools/extract/export-manifest.json`
- `data/gauge-income.json`, `data/gauge-defs.json`, `data/wuwa-data.json`, `data/data-version.json`, `data/wuwa-meta.json` (regenerated)
- `tools/preprocess.mjs` (stamps the hit fields), `src/core/rotation-resources.js` (walk pays `hitGains`), `src/core/rotation-rules.js` (`resourceDefsForResonator` merges hit grants; Changli's curated True Sight gains removed)
- `tests/rotation-resources.test.mjs`, `tests/gauge-income.test.mjs`

**[Logic Altered]**
- A bullet's `执行逻辑.能量恢复类GE数组的Id` (once per stage) and `命中后对攻击者应用GE的Id` (once per victim per hit) SpecialEnergy buffs are extracted: 678 moves on 423 bullets, matching the research count (`research-18`, verified per CLAUDE.md "Verified means independently derived" in the coordinator session).
- Join by montage identity, never `skill-join.json`: hits of the bullet's own damage ids in the key's hit-map list, else (one-stage bullet, no damage id) the single key its montage's damage siblings name. 418 rows joined; 260 refused with a reason (shared damage id, damage id in no key, state-tag gate, no montage, multi-stage without damage id). Tag `…共鸣.共鸣N` gates from chain N (Lupa `120760201`, S6).
- The walk pays `hitGains` per cast with the cast grant; a negative one is a spend. Curated entries take their channel's hit grants, so Changli's +1 per True Sight Conquest/Charge is read from bullets `1205005011`/`1205005110` (buff `1205104003`).

**[Verification Method]**
- Test-first: walk, Changli merge and Lupa chain gate red, then green. Changli's reference rotation reproduces its levels with the dataset.
- LOCK B: no team moves (351 teams); diff is `generatedAt` + `engineHash` only. Changli is one-for-one; every other joined grant is on an extracted channel no effect reads.
- `gauge-income.json` cast/trigger lanes byte-equal to before (added: `bullets`, `source.bulletTablesFailed`; `_doc` reworded).

**[Residual Risks]**
- Lili's bullet table does not parse (3.8 resonator): her bullet lane is unread. SpecialEnergy5 (attr 45) is not read (no bullet row uses it).
- A montage notify gated by stance (`SkillBehavior`) is counted as firing; hit counts come from nanoka's hit-map lists.
- `resourceDefsForResonator(1205)` without a dataset no longer has Changli's True Sight income (only the offline fallback; sim and UI pass the dataset).
- Not read: the damage-table `SpecialEnergy1..5` lane (Camellya, Roccia), montage/GA buffs (Changli's Liberation +4 stays curated).

**[Updated Docs]**
- `.claude/rules/invariants-resources.md` (row retitled "Gauge income is read on a CAST and on a BULLET HIT"; extracted-gauge row), `docs/history/rules/invariants-resources.md`, `docs/specs/ROADMAP.md` step 19.
