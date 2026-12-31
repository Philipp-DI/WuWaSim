# History — .claude/rules/data-pipeline.md

## Game-file export

### 2026-12-20 — the headless exporter replaced the FModel slim-root flow

`tools/export-game.mjs` (CUE4Parse, headless) mounts the real install, so the
slim roots, `tools/plan-export.mjs` and the two-pass FModel export were removed.
The two paragraphs before, verbatim:

**Headless export (default).** `node tools/export-game.mjs` replaces the FModel
GUI: `tools/ue-export` (C#, CUE4Parse, the reader FModel is built on) mounts the
install's `Content/Paks` plus the newest hotfix lane, writes exactly what the
manifest selects (`selectionRegex`, the same pattern FModel's Search box gets)
to `exportRoot`, and runs `check-export.mjs`. A path both a base pak and its
`_P` pak ship is written once, from the `_P` copy (CUE4Parse mounts `_P` with a
higher read order), so there is no second pass and no slim root. Measured
2026-12-20 on 3.8.17: 74/74 paks mounted, 235 files / 25.9 MB in 7 s, peak
816 MB (851 MB with one resonator's assets), BuildInfo 3.8.17 = install hotfix. Keys are read from FModel's
`AppSettings.json` at run time (`--keys` for another file) and never written.

**Targeted FModel export (fallback).** Three steps, none of which need the whole client:
`node tools/plan-export.mjs --link` reads FModel's own log for each pak's MOUNT
POINT and resolves the smallest set that can hold what we need — **8 paks of
101, 3.35 GB of 89.5 GB**: 4 base plus their 4 hotfix patches — emitting
symlinks for a slim game root (FModel resolves `<GameDirectory>/Client/Content/
Paks`, so the tree must mirror that shape, and each pak's `.sig` travels with
it). It then lists the folders to export. **THE BASE PAKS ARE NOT THE LIVE
GAME.** `Content/Paks` holds the client as INSTALLED (`BuildInfo.txt` said
3.6.0); every hotfix since arrives as `_P` patch paks under
`Client/Saved/Resources/<version>/Resource/<hotfix>/` (46 paks, 9 GB, at 3.6.15)
which the client mounts OVER the base. That is why a full-root FModel load reads
248 paks when `Content/Paks` holds 55. ~~"The log is history, the disk is now":
a `_P` pak the log names but `Content/Paks` lacks was dropped as stale.~~ It was
never stale — it was in the other directory — and the export built without it
was launch day's data. The planner now resolves each chosen base pak's `_P`
sibling in the NEWEST hotfix lane and sources from the REAL install (not
FModel's current Game Directory, which is the slim root itself once in use).
Re-run after every hotfix, not just every patch. Symlinks need Developer Mode OR elevation;
the emitted commands leave errors VISIBLE (`| Out-Null` is what hid the failure
the first time). Re-run after every patch. **FModel keys the AES keys AND the UE
version to the exact GameDirectory path**, so pointing it at the slim root makes
a fresh default profile — one key, stock UE 4.26 — and saving that setting reset
the ORIGINAL profile too (`Mounted: 26/248`, 468 `ArgumentOutOfRangeException`
in `MountTo`: Kuro's pak format parsed as stock 4.26). That looked exactly like
expired keys and was not — the same morning's first load read `AES: 39/39`.
`node tools/plan-export.mjs --profile` (FModel CLOSED, it rewrites the file on
exit) clones the game's profile onto the slim root and restores `UeVersion`
68812811 (`0x041A0000` GAME_UE4_26 + 11 = the Wuthering Waves entry) on both. The paks are AES-encrypted (main key plus ~450
per-chunk dynamic keys) and Oodle-compressed, so reading them directly would mean
reimplementing CUE4Parse — the mount point is the cheap lever instead. Content is
chunked BY FOLDER, so the MOST SPECIFIC mount covering a path is the chunk that
holds it; a plain prefix test is useless because the bulk chunks mount at
`Client/Content/` and match everything (it selects 69 of 81 GB). That is a
heuristic about Kuro's chunking, which is why the flow ends at the verifier.

## The upstream version is PINNED

### 2026-10-19 — 3.7 adopted

The pin sentence before 3.7 was installed, verbatim:

**The upstream version is PINNED** (`data/game-version.json`, read by
`tools/preprocess.mjs` as `PINNED_REF`; currently `3.6`, bumped from 3.5 on 2026-09-08).

### 2026-10-18 — the pin moved to data/game-version.json

The version-update folder (`update-game-version/`) made `data/game-version.json`
the one place both halves' versions live. The sentence before, verbatim:

**The upstream version is PINNED** (`PINNED_REF` in `tools/preprocess.mjs`,
currently `3.6`, bumped from 3.5 on 2026-09-08).

## Bump the version only through update-game-version/

### 2026-10-18 — the three nanoka fetchers merged into update-game-version/fetch-nanoka.mjs

`tools/fetch-nanoka-{chars,echoes,weapons}.mjs` were replaced by the staged
fetcher, which pins the target version and never reads `manifest.ww.latest`.
The sentence before, verbatim:

Bump `PINNED_REF` only together with the nanoka refresh (`fetch-nanoka-*.mjs`,
whose index files must be refreshed from `ww/<version>/<type>.json` — note NO
`/en/` in that path, and that the fetchers read `manifest.ww.latest`, which can
run AHEAD of `live`) and the derived tables keyed by id.

## Pipeline diagram

### 2026-11-16 — docs/reports/ made local only

`docs/reports/` became gitignored (generated, regenerable, not needed for the
repo to work). The diagram line before, verbatim:

    docs/reports/meta-validation.md           ← generated QA report (tracked)

## The engine-hash file list is derived

Until 2026-11-17 the hashed file set was two hand-maintained `ENGINE_FILES`
lists. They had drifted: 27 `src/` files were hashed, while the optimizer
actually loads 43 modules (16 unhashed, including `build.js`, `echo-rules.js`,
`rotation-graph.js`, `substat-allocate.js`, `team.js`, `tools/optimize.mjs` and
all ten `tools/optimize/*.js`), and none of the four data files it reads. Fixed
by `tools/engine-hash.mjs` (wayfinder ticket #54; decision #52). The rule
before, verbatim, from this file:

    generated files directly. When an engine file changes, keep the `ENGINE_FILES`
    lists in `tools/optimize.mjs` and `tests/meta-schema.test.mjs` in sync.

and the same rule in `CLAUDE.md` (PROJECT ORIENTATION), verbatim, removed:

    When an engine file changes, keep the `ENGINE_FILES` lists in `tools/optimize.mjs` and `tests/meta-schema.test.mjs` in sync.

## `outroBuffs` left the nanoka kit half

On 2026-11-22 (roadmap step 15, #113) `outroBuffs` stopped being parsed from the
nanoka Outro text and is read from `data/outro-buffs.json`, a client-export
extraction. The kit-half list before, verbatim:

    KIT half — `inherentSkills`, `resonanceChain`, `outroBuffs`, `skillTreeBonuses`,

## The client's JavaScript is gone (4.0)

4.0 ships its logic as C# assemblies only, so the schema source moved from the
JavaScript accessors to `tools/client-schema` on 2026-12-28. The sentences
before, verbatim:

    `tools/preprocess.mjs` as `PINNED_REF`; currently `3.8`, adopted 2026-12-20 through `update-game-version/`).
    lane, writes raw files to `exportRoot`, and runs `check-export.mjs`.
    read **8 of them plus a handful of small JavaScript files — ~22 MB**.

### 2026-12-31 — `--dir "*"` replaces the list of body types

A list of body types missed two new 4.0 folders (`Mech`, `Role_Low`). Verbatim:

extraction export passes each body type (`--dir FemaleM --dir MaleXL …`; a body
type alone selects all its folders). … before a scan, export every body type or
use an empty root.
