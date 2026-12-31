# History — .claude/skills/update-game-version/SKILL.md

## The export

### 2026-12-20 — the FModel slim-root fallback was removed

`tools/export-game.mjs` exports headlessly from the real install; `tools/plan-export.mjs`
and the slim roots were deleted. The removed text, verbatim:

Fallback, the FModel GUI (print with the real names filled in):

1. Load the REAL install in FModel once, then close it: the planner reads
   FModel's newest log.
2. `node tools/plan-export.mjs --profile`, then `--profile --patch-only`
   (FModel closed).
3. `node tools/plan-export.mjs --link`, then `--link --patch-only`; paste the
   printed commands into PowerShell (Developer Mode or elevated).
4. `node tools/check-export.mjs --regex --dir <BodyType>/<Dir> …`, one `--dir`
   per new or changed resonator.
5. Pass 1 on the full slim root, then pass 2 on the patch root: Search, Regex
   on, paste, Enter, click a result, Ctrl+A, right-click > Export > Raw Data.
   Never pick between duplicates by hand; pass 2 overwrites them.

From "Traps this procedure has already hit", verbatim:

- Base paks are launch day; hotfixes are `_P` paks under
  `Client/Saved/Resources/<ver>/Resource/<hotfix>/`. A patch leaves the old
  `_P` links dangling, and FModel then mounts only 1 pak.

From "Never", verbatim: "pick FModel duplicates by hand;"

### 2026-12-31 — every body type is exported, not only changed resonators

Older files stayed in the export root and the 4.0 export left most of it at 3.8.
The replaced text, verbatim:

`node tools/export-game.mjs [--dir <BodyType>/<Dir> …] [--for <id>]`, one
`--dir` per new or changed resonator.

A list of body types misses a new folder (4.0: `Mech`, `Role_Low`). Replaced the
same day by `--dir "*"`, verbatim:

`node tools/export-game.mjs --dir <BodyType> … [--for <id>]`, one `--dir` per
folder under `Character/Role/` (plus any new one)
