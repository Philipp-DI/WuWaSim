# 2026-12-20 — Roadmap step 18: gauge definitions for all resonators (#39)

**[Files Changed]**
- New: `tools/extract/extract_gauge_defs.py`, `data/gauge-defs.json`.
- `tools/extract/ue_tagged.py` (decodes struct-keyed maps), `tools/extract/export-manifest.json`, `tools/preprocess.mjs` (`stampExtractedGauges`; the Forte overlay moved out of `main` into `stampForteOverlay` + `stampGameCapsAndBoost`, LOCK A unchanged), `src/core/rotation-rules.js` (`resourceDefsForResonator` merge), `tests/rotation-resources.test.mjs`, regenerated `data/wuwa-data.json` / `data/wuwa-meta.json`.

**[Logic Altered]**
- Maintainer decisions (#39): extractor output in `data/gauge-defs.json`, and `RESOURCE_DEFS` stays in code as the overlay. A gauge is a SpecialEnergy channel that a `DT_SpecialEnergyBarInfo` bar shows or that a cast moves. Logic uses the id and the name is only for display.
- 93 gauges across 59 of 60 resonators, and every resonator has its bars (107: 60 through `roleinfo`, 47 through `idPrefix`). Buling (1307) has none: her bar has no attribute and no cast moves a channel. Casts join through `skill-join.json`. 49 rows are refused with a reason (29 unjoined, 18 multi-key, 1 fraction of another attribute, 1 `set`).
- `resourceDefsForResonator` appends each extracted channel that no curated entry claims, named `SpecialEnergy{N}`, with its cap from `specialEnergyCaps`.
- Cross-check: the extracted Denia gains on channels 1 and 2 equal her curated ones key for key.

**[Verification Method]**
- Test first: the new block in `tests/rotation-resources.test.mjs` failed 4 of its asserts, then passed.
- LOCK A: additions only (`gauges`). LOCK B: only `engineHash` moved, so the step changes no number. Re-checked after the re-export: `check-export` passes, the gauge-defs diff touches only the four resonators above, and LOCK B is again limited to `engineHash`.

**[Residual Risks]**
- Mixed builds: the bar table was re-exported from 3.8.17 (`.exported_game_files/`), while `gauge-income`, `skill-join` and `forte-data` are still 3.7 (pinned). The re-export only added data: bars for 1212, 1311, 1312 and 1413, plus Qingxiao's channel 3 (no moves). No resonator that already had bars changed. 3.8-only resonators are skipped because the roster is 3.7. Bars on attribute 0 (Buling, two of Qingxiao's) have no channel.
- The bar `idPrefix` link is a hypothesis and has not been verified.
- No gauge name comes from the game: the bar row has no text id. Gauges therefore move no damage until a curated entry claims their channel.
- Sigrika and Luuk Herssen have curated entries with no channel, so their channels also appear as extracted gauges.

**[Updated Docs]**
- `.claude/rules/invariants-resources.md` (new invariant, paths), `.claude/rules/data-pipeline.md`, `docs/ARCHITECTURE.md`, `docs/specs/ROADMAP.md` step 18.
