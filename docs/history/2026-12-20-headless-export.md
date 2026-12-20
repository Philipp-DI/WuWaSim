# 2026-12-20 — Headless game-file export (replaces the FModel GUI step)

**[Files Changed]**
- `tools/ue-export/` (new): `UeExport.csproj` (net10.0 + RollForward, CUE4Parse 1.2.2.202612), `Program.cs`.
- `tools/export-game.mjs` (new): resolves install, hotfix lane, export root, selection regex; runs the exporter, then `check-export.mjs`.
- `tools/extract/export-selection.mjs`: gains `assetDirsFor` (moved from `tools/check-export.mjs`, which now imports it).
- `.gitignore`: `tools/ue-export/bin/`, `obj/`.
- `.claude/rules/data-pipeline.md`, `.claude/skills/update-game-version/SKILL.md`: headless export is the default, FModel GUI the fallback.

**[Logic Altered]**
- Mounts `Client/Content/Paks` + the newest `Saved/Resources/<v>/Resource/<hotfix>` with CUE4Parse (`GAME_WutheringWaves`), keys merged from every Wuthering Waves profile in FModel's `AppSettings.json` (conflicting keys for one GUID abort). Each selected path is written once, from the highest-read-order copy (`_P` wins), so the two-pass export and slim roots are not needed.
- Runs at below-normal priority; prints unmounted paks, per-pak file counts, time and peak memory.

**[Verification Method]**
- Real run against the 3.8.17 install into a scratch dir: 74/74 paks, 235 files / 25.9 MB, 7 s, peak 816 MB; with `--for 1102` (Sanhua) 1119 files / 64.9 MB, 4 s, 851 MB.
- `check-export.mjs`: 0 missing / empty / stale; BuildInfo `PatchVersion=3.8.17` matches the install's hotfix folder `3.8.17` `node tools/export-game.mjs --out <scratch>` end to end: "Export is sufficient", build 3.8.17 = 3.8.17.
- All 8 `db_*.db`: SQLite `integrity_check` ok, rows present. `extract_gauge_defs.py` parses the exported `DT_SpecialEnergyBarInfo` (60 resonators, 93 gauges vs 92 on the 3.7.15 FModel export). A JS diff against the 3.7.15 export shows a version change (`GetComponent(45)`→`46`), not corruption.

**[Residual Risks]**
- Not yet compared byte for byte with an FModel export of the SAME build (the only FModel export on disk is 3.7.15).
- The Steam install moved to Kuro's new launcher: the game now lives in `<Steam>/Wuthering Waves/Wuthering Waves Game` (local `installPath` updated; the outer folder holds a stale 3.7.19 lane).
- Keys still come from FModel's settings file: a new hotfix needing a new key shows up as NOT MOUNTED until the keys are refreshed.
- No automated test covers the C# exporter (needs the install).

**[Updated Docs]** `.claude/rules/data-pipeline.md`, `.claude/skills/update-game-version/SKILL.md`.
