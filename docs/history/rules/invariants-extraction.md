# Rule history: invariants-extraction.md

## The DT_SkillInfo id space is not the damage id space

### 2026-12-23: a prefix tie is settled by genre, not length (#128)

The sentence before this change, verbatim: "A damage id is USUALLY its owning skill row's id plus a hit index (`1508404` → `15084040010`), which is what makes `resolveSkillId`'s longest-exact-prefix match exact at both ends."

Why it changed (`docs/history/2026-12-23-frontier-batch.md`): the longest prefix gave Qingxiao's Basic 1 to her Heavy Attack 2 row (1413010 and 14130100 both prefix 1413010010), and Lily's Basic 3 to a dodge-counter row. Seven ids on four keys have more than one prefix row.

### 2027-01-01 — the animation outranks a crossed prefix (#166)

Superseded sentences, verbatim:

A montage is NOT a safe substitute for the id: it is many-to-one against skill rows, and on the six rows both routes reached it was wrong all six times, swapping Lupa's `1207513`/`1207612`. It is the fallback only, and only when it lands on exactly one key.

Why it changed: three blind derivations (the move names, the skill rates and the notify -> bullet -> damage chain) agree that the montage was right and the prefix wrong for Lupa.
