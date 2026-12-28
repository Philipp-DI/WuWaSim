# 2026-12-28 — Damage rows whose name lacks "DMG" (#143, closes two cases of #38)

**[Files Changed]**
- `tools/preprocess/{skill-rows,resonators}.mjs`, `tools/rate-match.mjs`; `data/effect-overrides.json` and `src/core/rotation-rules.js` (Galbrena's key lists).
- Regenerated: `hit-map`, `actionable-times`, `forte-data`, `buff-facts`, `skill-join`, `gauge-defs`, `wuwa-data`, `wuwa-meta`.
- Tests: `row-hit-ownership`, `dmg-of-clause`, `multiplier-scope`, `target-stacks`, `rotation-resources`.

**[Logic Altered]**
- A row the name cannot classify is a damage row when it matches a damage instance with a non-zero element. 28 new skill keys on 12 resonators: Carlotta 2, Suisui 1, Encore 1, Changli 3, Lupa 1, Galbrena 1, Calcharo 5, Aalto 1, Cartethyia 4, Iuno 2, Lumi 3, Lynae 4.
- Equal-rate instances in equally many ID blocks go to the type the row's category states (never on Forte rows). It moves one row: Aalto's Mid-air Attack reads 1403060001 (空中攻击1), not his Mist Avatar's 1403020001 (分身散射1-1).
- Suisui S5.0 binds her Drizzle Stance Heavy instead of `skill_drizzle_stance`. Galbrena's Purgatory Scourge joins S6.0, both Liberation/Forte clauses, S1.0, S6.1, IH0.0 and the Fated End Dodge Counter group.
- Lynae S1's +120 % is for Polychrome Leap only. It paid every Basic-type hit, because the Leaps had no key.

**[Verification Method]**
- Three blind agents (research, game tables, kit prose) reached the same 28 rows; the table check found the Aalto mismatch. The prose check rates Lumi's Glitter as automatic fire, not a direct cast.
- LOCK A: every change belongs to those 28 keys, their stamina-cost labels, gauges or scopes.
- LOCK B: no suggested team, weight or build moves. Only Lynae's sequence values change (S1 team gain +29.4 % → 0 %, full chain own gain +225 % → +117 %): her reference rotation casts no Leap.

**[Residual Risks]**
- No timing data for Cartethyia's four Mid-air rows and Lumi's Yellow Light Basic: they use the default step length.
- Calcharo's Hounds Roar can be placed without his Liberation first; nothing enforces Deathblade Gear.
- Reference rotations do not use the new keys yet (Calcharo's casts plain Basics inside Deathblade Gear).
- Rebecca S3.0 stays open in #38 (waits on #144).

**[Updated Docs]** `.claude/rules/invariants-{damage,effects,resources}.md`, `docs/history/rules/`, `docs/specs/ROADMAP.md`.
