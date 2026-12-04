---
paths:
  - "src/**/*.js"
  - "tools/**/*.{js,mjs}"
  - "tests/**/*.mjs"
---

# Code style

## Structure

- **DRY:** extract shared logic into neutral `src/core/` modules; never import one feature module's internals from another.
- **Complete migrations:** update all imports and remove old shims in the same change. On any file move, re-check `__dirname`/`import.meta.url` relative paths.

## Naming (Simplification Plan S3.1)

1. **Write words out.** `resonator` not `reso`; `weaponConditional` not `wcond`; `segment` not `seg`; `level`/`index`/`current` not `lv`/`idx`/`cur`.
2. **Sanctioned short names** (complete list): `i`/`j`/`k` for loop indices in loops ≤ 5 lines; `x`/`y` coordinates; `id`; `el` for a DOM element in UI code only. Everything else: ≥ 3 characters and a real word.
3. **Scope rule:** the farther a name travels, the more descriptive it must be. Destructured one-liners may stay terse; anything crossing ~10 lines or a function boundary gets a full name.
4. **One concept, one name**, fixed by `docs/GLOSSARY.md`; never `reso`/`char`/`member` for the same thing in different files.
5. Comments state constraints the code can't show: not what the next line does, not why a change is correct.
6. **No warning sweeps.** The remaining id-length warnings (`tests/`, `src/ui/`, `docs/*.mjs`) get renamed when a file is next decomposed, never in a standalone pass.
