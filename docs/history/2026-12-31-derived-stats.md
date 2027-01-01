# 2026-12-31 — Kit buffs that scale off Energy Regen or Crit. Rate are paid (#142)

In plain terms: "for every 1% of Energy Regen over 100%, …" now gives the real bonus. Before, the sim held only the per-1% coefficient, switched off, or paid that coefficient to teammates.

**[Files Changed]** `extract_buff_facts.py`, `buff-facts.json` (`derived`); `preprocess/derived-buffs.mjs` (new), `skill-scope.mjs`, `effects.mjs`, `effect-phases.mjs`, `effect-slot-pins.mjs`; `buffs.js`, `external-buffs.js`, `buff-windows.js`, `sim.js`, `team-sim.js`, `skill.js`, `formula.js`, `stats.js`; build page rotation and stats panels; `effect-overrides.json`, `wuwa-data.json`; `derived-stats.test.mjs` (new), `external-buffs`, `provenance`, `skill-node-effects`, `stackable-effects` tests, slot pins.

**[Logic Altered]**
- `derivedGrantValue` also reads mode 2 (flat add). Gear still refuses it: Vow for Tomorrow stays unpaid.
- ON: Lily SK1.0–1, SK2.0–3; Mornye SK0.0–1; Sigrika IH1.2; Lucielle SK1.0–1, S5.0–1, S6.1; Augusta S2.1, S6.0; Roccia SK0.0; Qiuyuan SK0.0.
- Value right, OFF: Lily SK0.0, SK2.4–6; Mornye S2.0; Shorekeeper SK0.0–1; Lucielle SK2.0–1, S2.0.
- Lily's two identical clauses bind to one finale each. Lucielle's Spectro DMG halves got slots (SK1.1, S5.1).
- Flat ATK is added after the ATK ratio. Unconditional kit Energy Regen (Mornye +10 %, Rover: Spectro S3 +20 %) is in the stat.

**[Verification Method]**
- New tests fail on the previous code. 54 solo builds: 2 move (Mornye +4.68 %, Qiuyuan +4.38 %). 352 suggested teams: 95 move, −0.01 % to +8.73 %.
- `npm test`: only the stale engineHash and the worktree-only eslint path check fail. The always-on test admits a slot only through an `alwaysOn` row of `buff-facts.json`.
- `wuwa-data.json` diff: only the slots above. Regenerating `facts` left it unchanged.

**[Residual Risks]**
- Shorekeeper's Stellarealm crit at full uptime would be worth +7.8 % to +19.6 % on her 32 teams (upper bound).
- Brant's ATK from Energy Regen (db_buff 1206000400/401) and Jingran's Max HP formulas are still unread.
- `wuwa-meta.json` is not regenerated.

**[Updated Docs]** `.claude/rules/invariants-{effects,extraction}.md`, `data-pipeline.md`, `ARCHITECTURE.md`.
