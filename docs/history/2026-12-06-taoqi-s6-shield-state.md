# 2026-12-06: Taoqi S6.0, the Rocksteady Shield state (#23)

**In plain terms:** Taoqi's S6 (+40% Basic and Heavy damage while her shield holds) used to do nothing. It now works whenever her rotation casts Resonance Skill before the Basics and Heavies it should boost. Her reference rotation casts Skill second-to-last, and states do not carry into her next turn (#134), so the meta does not move.

**[Files Changed]**
- `src/core/rotation-rules.js`: `STATE_DEFS[1601]` `Rocksteady Shield`: entered by `skill`, `secondsOrConsumedBy` 30 s or `basic_4`.
- `data/effect-overrides.json`: `1601.S6.0`, now an additive `skillTypeBonus` 0.4 on her 11 Basic- and Heavy-DMG keys, `stateEnter`/`stateBound` on that state.
- `tests/rotation-state.test.mjs`: Taoqi block (8 asserts). `tests/fixtures/effect-slot-pins.json` re-pinned: `1601.S6.0` is a new override target and its persisted fingerprint moved from multiplierUp to skillTypeBonus. It is the same clause in the same slot, so saved `effectStacks` still address it. Regenerated: `wuwa-data.json`, `wuwa-meta.json`, `data-version.json`.

**[Logic Altered]**
- Data, not text: the game ships S6 as `db_buff` 1601030029 (attr 17, Basic DMG Bonus) and 1601030028 (attr 18, Heavy DMG Bonus), 4000 each, with `OngoingTagRequirements` on the shield state tag. The client adds an attack-type bonus inside the `(1 + …)` factor and picks it per hit by the damage row's `Type`. So the stat is additive, not the parsed `multiplierUp`.
- Scope: every key whose formulaType is basic or heavy, Timed Counters included (`damage.json` Type 0, "considered as Basic Attack DMG"), minus `heavy_dmg_reduction` (a 35% damage-taken row, not a hit). Her Skill row 1601030001 is Type 4, so S6 correctly skips it.
- State timer: 12 s base (1601030002), 30 s at S3 (1601030022). The def takes 30 because the game applies the S6 buffs only on the S3 branch (1601030021). The exit "the holder takes 3 hits" is absent (enemy attacks are not modelled).

**[Verification Method]**
- Test first: 3 asserts red before the change, 103/103 after. LOCK A: only `S6.0`. LOCK B: only `generatedAt`/`engineHash`; 0 teams and 0 sequenceEval rows. Direct sim, S6 vs S5: reference rotation ×1.0000; with `skill` moved first, ×1.1613.
- Independent check (CLAUDE.md, "Verified means independently derived"): one blind research agent (comment on #23) and two verifiers, one on the game tables and one on kit text plus client JS (`CharacterDamageCalculations.js`, `Protocol.js`). All three agree on the bucket, the per-hit `Type` pick, the state gate, entry by Skill, 30 s at S3 and the hits-taken exit. 12 s base and the Basic Attack 4 shatter come from tables plus text (bullet 1601004010 "自身触发碎盾" applies remover 1601030020; the data verifier rates that structural only). Two agents flagged `heavy_dmg_reduction`, so it was removed.

**[Residual Risks]**
- States do not carry across segments (#134). In game the shield follows the active character on swap-out (`FormationPolicy 3`), so S6 returns with it if it survives her off-field time.
- Unmodelled Type 0 rows (1601030301 on Skill cast, S4's 1601952004, 1601021002–004, 1601020010) map to no skill key. Their damage, and S6 on it, is absent. That gap predates this change.
- Six 20% Basic/Heavy buffs (1601030006–009, 026, 027) are referenced by nothing; they are probably leftovers (hypothesis, unverified).
- Whether `basic_4`'s own hit still sees the shield is unverified (same frame; the sim says it does not). At S0–S2 the UI shows a 30 s state where the game gives 12 s; no effect reads it there.

**[Updated Docs]** `docs/specs/ROADMAP.md` §5 (struck).
