---
paths:
  - "tools/preprocess.mjs"
  - "tools/preprocess/**"
  - "tools/extract/**"
  - "tools/extract-forte.mjs"
  - "update-game-version/**"
  - "tools/gen-manifest.mjs"
  - "data/**"
---

# Data pipeline


```text
data/extracted-nanoka/characters/*.json   ← source (67 files → 63 resonators, schema v9)
data/patch.json                           ← manual overrides (hand-edit OK)
data/reference-rotations.json             ← curated reference rotations (hand-edit OK)
data/effect-overrides.json                ← curated effect triggers/windows (hand-edit OK)
data/forte-data.json                      ← committed Forte extraction (tools/extract-forte.mjs)
data/buff-facts.json                      ← the game's own bucket per value (extract_buff_facts.py)
data/extra-effects.json                   ← the game's ExtraEffect enum (extract_extra_effects.py)
data/outro-buffs.json                     ← every Outro's grants (extract_outro_buffs.py); `outroBuffs` and `outroHealTicks` read it
data/gauge-defs.json                      ← every resonator's SpecialEnergy gauges (extract_gauge_defs.py); `resonator.gauges` reads it
          ↓ node tools/preprocess.mjs
data/wuwa-data.json                       ← compiled output used by all sim code
data/data-version.json                    ← content-hash manifest (cache-buster)
          ↓ node tools/optimize.mjs
data/wuwa-meta.json                       ← P12/P13 weights + suggested builds/teams
docs/reports/meta-validation.md           ← generated QA report (local, gitignored)
```

Re-run `npm run data` (preprocess) whenever source data or a curated input
changes, then `npm run meta` (optimize) to refresh the meta.

**The upstream version is PINNED** (`data/game-version.json`, read by
`tools/preprocess.mjs` as `PINNED_REF`; currently `4.0`, adopted 2026-12-28 through `update-game-version/`). `resolveRef()` asks GitHub for the default branch, which
tracks the LIVE game — so a bare `npm run data` used to be a function of the
calendar, not of the checkout, and it silently rewrote 63,091 lines when
upstream moved to 3.6 during an unrelated engine change. That is
indistinguishable from a regression in the LOCK A diff. `--ref` still overrides,
so probing costs nothing: `node tools/preprocess.mjs --ref 3.6 --out /tmp/x.json`.

**Game-file export.** `node tools/export-game.mjs` (`--for <id>` / `--dir
<BodyType>/<Dir>` add a resonator's assets, `--all` exports every file):
`tools/ue-export` (C#, CUE4Parse; .NET 10+ SDK) mounts the install's
`Client/Content/Paks` plus the newest `Client/Saved/Resources/<v>/Resource/<hotfix>/`
lane, writes raw files to `exportRoot`, reads the client's C# scripts into
`client-schema.json` there (below), and runs `check-export.mjs`. **The base
paks are not the live game**: they are the client as installed, every hotfix is
a `_P` pak in that lane, and a path both ship is written once, from the `_P`
copy (higher read order). AES keys are read from FModel's `AppSettings.json` at
run time (`--keys` for another file) and never written; a pak printed NOT
MOUNTED means stale keys. Measured 2026-12-20 on 3.8.17: the manifest selection
is 235 files / 25.9 MB in 7 s, peak 816 MB; `--all` is 1,333,347 files /
58.4 GB in 90 min, peak 6.5 GB (two 1.4 GB shader archives are read whole).
A full Client export is ~1 GB of ConfigDB alone (486 `db_*.db`); the extractors
read **8 of them plus three C# script assemblies**. The client ships no
JavaScript since 4.0: `tools/client-schema` (C#) reads `Aki.Generated.dll`,
`Aki.Game.dll` and `Aki.Protocol.dll` for every table's field offsets, the
attribute enum, the ExtraEffect dispatch and the notify classes, and fails on a
shape it does not know. A client `.js` file or function named in a rule was read
at 3.8 or earlier. The asset scanners need EVERY resonator's folder, so an
extraction export passes each body type (`--dir FemaleM --dir MaleXL …`; a body
type alone selects all its folders). Four hit-stop curves live outside
`Character/Role` and are listed as the manifest group `hitStopCurves`;
`_meta.hit_stop_curves_undecoded` in `bullet-timings.json` must stay empty.
`scan_bullet_timings.py` also reads the `fightEnums` and `bulletLogic` groups. A
Blueprint enumerator's NAME (`NewEnumerator4`) is not its value: read the enum
asset's table (`read_user_defined_enum`). An export writes only what it selects
and leaves older files in place, and `check-export.mjs` does not check
`Character/Role`: before a scan, export every body type or use an empty root.
`tools/extract/export-manifest.json` is the list and
`node tools/check-export.mjs <root>` proves an export satisfies it
(`--list` prints the selection, `--for <id>` adds one resonator's asset
dir, read from `timing-data.json`'s own `source_table`). VERIFY BEFORE
EXTRACTING: a missing table does not fail loudly — the extractor writes a smaller
JSON and a buff quietly stops existing. A ZERO-BYTE file is the nastier form and
the shipped export already carries two, so size is checked, not just existence.
`tests/export-manifest.test.mjs` greps the extractors for `db_*` names and fails
if the manifest omits one — it caught `db_property` and `db_resonate_chain`
missing on the first draft. `data/bindata/*` and `data/extracted-nanoka/**` come
from Arikatsu and nanoka and need NO client export at all, which is why most of a
version bump is cheap. History: `docs/history/rules/data-pipeline.md`.

Adopting a version is gated on MORE than the Arikatsu branch existing. Arikatsu
supplies the BinData half (stats, damage rows, weapon conf, growth curves); the
KIT half — `inherentSkills`, `resonanceChain`, `skillTreeBonuses`,
`statNodeBonuses`, `specialEnergyCaps`, `tuneBreak`, `roles` — comes from the
nanoka export in `data/extracted-nanoka/`, and inclusion is driven by Arikatsu's
`roleinfo` with no completeness filter. A resonator in one and not the other
ships as a **shell**: an id, a name and an element with no kit to cast. ~~Measured
for 3.6 (2026-09-03): existing content is byte-identical … both shells, nanoka is
still on 3.5.~~ nanoka published 3.6 (its manifest reads `live: 3.6`,
`latest: 3.7.0`) and **3.6 was adopted on 2026-09-08**. What the two halves
actually said, measured: the ARIKATSU half is byte-identical for existing content
(0 of 56 resonators, 0 of 89 weapons, 0 of 180 echoes, 0 of 34 sonatas; all 9,697
common `damage` rows differ only by a new `ExecutionTiming` field), but the
NANOKA half is NOT — 8 character files and 28 echo files changed, mostly typos
and icon paths but three of them semantic (Yangyang: Xuanling S6 rewords
"DMG is increased by" to "targets take … more DMG", her Forte gains ", considered
Heavy Attack DMG", and Rover: Electro's Basic drops a param). **Check both
halves; the Arikatsu diff alone will tell you a patch changed nothing.**
The seven id-keyed artifacts that lagged 3.6 (`external-buffs`,
`gauge-income`, `status-appliers`, `buff-facts`, `skill-join`, `timing-data`,
`actionable-times`) were closed on 2026-09-15 by re-running every extractor
against the 3.6 slim-root export — additive for the new content (+2 resonators,
+2 weapons, +1 echo passive, +1 applier) with the only existing-content changes
on the three resonators whose nanoka text had already changed (Rover: Electro's
Basic rework shows in the animation assets too: `sequence_length_s` 1.0s → 11.7s,
`AM_Attack04_Loop` gone), and LOCK B moved ZERO teams because none of those
steps is in a reference rotation. `timing-data.json` and `bullet-timings.json`
are GITIGNORED (11 MB + 5 MB, regenerable); a test that needs coverage reads
the committed `actionable-times.json`, never those. ~~**One data-vs-tooltip contradiction to verify in game:** Thousandfold
Deliverance's Crit DMG row is `[600]` … where the tooltip says "4%, up to 24%"
… Data outranks tooltip and the sim credits 36%.~~ **Resolved, and the lesson
is the one above.** The maintainer measured 24% at 6 stacks in game; the 600
was the launch-day row and the 3.6.15 hotfix re-shipped `db_buff` with
400/500/600/700/800 — tooltip, table and stat sheet all agree. No override was
needed and none was written: a data-vs-behaviour mismatch is the worst case and
this was not one, it was a stale export. The hotfix changed exactly three sim
inputs — that weapon, Phrolova's gauge triggers (deduplicated, same grants) and
Qingxiao's 40% amplify scope (20 keys → 4 named skills). Re-read the client's
own code before believing a mismatch: `ActiveBuff.p__` applies
`GetLevelValue(ModifierMagnitude, level) × StackCount` with no other input, so
when that arithmetic disagrees with the stat sheet, the ROW is wrong — and the
first question is which version of the row you are holding. **The tooltip is a
separately-authored string and can be wrong in EITHER direction.** The client
builds it from `WeaponConf.DescParams[].ArrayString[rank-1]`
(`WeaponModel.GetWeaponConfigDescParams`), literal text substituted into the
sentence; nothing reads `db_buff` to produce it. Thousandfold Deliverance was
the tooltip right and the row stale; **Novaburst is the row right and the
tooltip stale** — `[300]`, policy `[1]`, 3 stacks says 3% of base per stack, the
tooltip says 4%, and the maintainer's stat-sheet measurement (2026-09-16, Aalto
lv1 base 54 and Chixia lv15 base 85, floors at 0–3 stacks) admits ONLY 3%: 4% is
arithmetically impossible on both. So neither the row nor the tooltip is an
oracle; the STAT SHEET is, and a disagreement is a measurement to take, not a
number to pick. Two facts from that measurement, both read back out of the
client: `CalculationPolicy [1]` really does scale BASE ATK (the sim's
`atk = atkBase × (1 + Σ atkRatio) + atkFlat` already does — it reproduced both
characters to the integer), and the stat sheet FLOORS (`AttributeModel.js`,
`Math.floor` for flats, floor-to-one-decimal for percentages) while
`CharacterDamageCalculations.js` keeps every attribute as a FLOAT and applies
`Math.ceil` to the final damage only — so a displayed "+7" is not the number the
formula used. Bump the version only through `update-game-version/` (its README is the
runbook): `install` writes both halves into `data/game-version.json` at once,
after the review gate, and the derived tables keyed by id follow in its
export and extract steps. History: `docs/history/rules/data-pipeline.md`. Those extractors DO live
in this repo (`tools/extract/`); what they need is a client export, per the
targeted-export note above. Never edit the
generated files directly. The meta's `engineHash` file set is derived, not
listed: `tools/engine-hash.mjs` walks the optimizer's import graph and adds the
data files it reads (`ENGINE_DATA_FILES`, guarded by `tests/engine-hash.test.mjs`).

**Source-swap checklist** (lessons of the 2026-07-23 Dimbreath → Arikatsu
migration; added 2026-10-05):
- After any upstream source or table-shape swap, verify stat-neutrality: ATK, HP,
  DEF, Crit Rate, Crit DMG and ER identical before and after. The migration
  silently zeroed every base DEF (Taoqi, a DEF scaler, went from 1802 to 0
  damage) until `base-stats.mjs` read `property.Def ?? property.Def_ ?? 0`.
- Audit every underscore-renamed field when a table swaps; `Def_` was the only
  one a projection read at the time.
- Arikatsu ships TextMap as a list of `{Id, Content, RedirectDbIndex}`, not a flat
  map; `download.mjs` adapts it with `flattenTextMap()`.
