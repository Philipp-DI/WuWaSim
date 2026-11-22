# History — .claude/rules/invariants-damage.md

## A row tagged two ways is a MODE BRANCH, not a mixture

### 2026-11-22 — the ambiguous-row count fell from 7 to 1 (#24)

`matchRowHits` swapped same-rate instances between rows, so 6 of the 7 logged rows were matcher errors, not mixtures (`docs/history/2026-11-22-row-hit-overreach.md`). Aemeath's two rows had been read as mode branches (#24's brief) and were a swap too. The row before the change, verbatim:

| A row tagged two ways is a MODE BRANCH, not a mixture | `dmgTypes` on a damage row records what the instance tags said, and two members means the game ships one instance per branch — never a hit that reads both. Lucilla's [Letting It Go] carries `1109014011` (Type 0) and `1109014012` (Type 5) with identical RateLv, element and energy, because her Resonance MODE decides which fires: the skill is Basic Attack DMG in Resonance Mode - Glacio Chafe and Echo Skill DMG in Resonance Mode - Echo. A mode is a build-level toggle locked for the fight, so `build.resonanceMode` resolves it (`attributionOf`), and a branch that cannot be resolved falls back to `formulaType` rather than guessing a half. 7 further rows span >1 non-echo type and state NO attribution — preprocess logs them and applies nothing, which is unchanged |
