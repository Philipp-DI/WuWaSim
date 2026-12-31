# 2026-12-31 — Denia inflicts with her eleven listed skills (#137)

In plain terms: every damaging hit of Denia added one stack of Fusion Burst. Her kit names eleven skills: five add 2 stacks, six add 1, each at most once every 2 s. The sim now follows that list.

**[Files Changed]** `status-apply.mjs`, `extract_status_appliers.py`, `export-manifest.json`, `enemy-status.js`; `status-appliers.json`, `wuwa-data.json`; `status-apply.test.mjs`, `status-damage-reference.json`.

**[Logic Altered]**
- `deriveListedRules` reads "when the following skills deal damage … once every Ns: <list>": stacks, cooldown per skill, the section's Resonance Mode, and the listed names over the whole skill map. A name that resolves to no key drops the clause.
- Derived rules can carry a `mode`, so in Tune Strain mode she no longer adds Fusion Burst, and the reverse.
- The stack-count guard also reads `db_PassiveSkill` rows that add a status buff (`passives`). Denia has no applier buff for 2 stacks; her passives add the status themselves.
- The issue said 2 stacks for every listed skill. The text and the passives both say 2 for five and 1 for six.

**[Verification Method]**
- `db_PassiveSkill` 1211703011–1211703019, 1211703115, 1211703117: one passive per listed skill, 2 s each, two status ids on five of them and one on six. Same for Tune Strain in 1211703021–1211703127.
- Fixed gear, 59 solo runs: only Denia moves, −4.06 % (12 → 9 stacks, one short of the burst at 10). 352 suggested teams: 17 up, none down, max +1.03 % (Chisa/Denia/Aemeath).
- LOCK A: only the 1211 block. The new tests fail on b951e33.

**[Residual Risks]**
- Aemeath in Tune Rupture mode still uses the every-hit fallback: her list has this shape, but she is curated for Fusion Burst mode only.
- Anna and Hsin name their skills inside the clause itself; the derivation still misses both.
- Hiyuki, Rover: Spectro, Phoebe and Yangyang: Xuanling say "applies" instead of "inflicts" and the derivation does not read that verb.

**[Updated Docs]** `.claude/rules/invariants-status.md`.
