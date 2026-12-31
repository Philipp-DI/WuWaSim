# 2026-12-31 — Kit effects that never switched on, second batch (#31)

In plain terms: 19 kit effects on ten resonators were parsed but never paid; they now pay when the game pays them. One Roccia buff was read as +50 % ATK for the whole team and is no longer paid. 100 of 503 effects still have an unknown trigger (119 before).

**[Files Changed]** `effect-overrides.json`, `rotation-rules.js`, `rotation-resources.js`, `sim.js`, `buffs.js`, `skill.js`, `kit-view.js`; tests `rotation-resources`, `effect-windows`, `team-buffs`, `stack-metadata`, `dead-scope`, `skill-node-effects`, `effect-slot-pins.json`; `wuwa-data.json`, `wuwa-meta.json`.

**[Logic Altered]**
- New gauges: Aftersound (Phrolova), Innate Gift? and Blessing of Runes (Sigrika), Crown of Wills (Augusta), Conviction (Cartethyia), Resolution (Jiyan S5), Lost Lamb (Encore S6). New states: Qingloong Mode (Jiyan), Red Light Mode (Lumi). Cast triggers: Ciaccona S2, Chisa S1, Roccia S2, Phrolova S6.
- A gauge can be granted as a cast starts (`gainsAtStart`, `gainOnSpend`), by named skills' hits (`onDamage.skillKeys`), and can scale a damage row by what is held (`scalesDamageRows: 'held'`). A `chainOverrides` entry replaces any field it names.
- Ability cards read gauges as one cast at the start of a fight, as the sim does.
- Roccia SK0.0 is flat ATK from her own Crit. Rate (db_buff 1606009907): visible, unpaid until #142.

**[Verification Method]**
- One research pass over the client code, two blind verifiers (game tables; kit text). CONFIRMED by both verifiers: Jiyan, Sigrika's Innate Gift? and Soliskin bands, Augusta, Encore. Confirmed by tables and client, silent in the text: Scarlet Coda reads its own +14; Cartethyia's Crit. DMG covers Blade of Howling Squall. Refuted and corrected: Blessing of Runes does not reset on Outro, only on a lineup change.
- Settled in the main session: Roccia's buff is team-wide (the tables verifier left `FormationPolicy` 5 open; client code and text agree).
- Solo reference rotations, old engine against new: Phrolova +34 % S0, +93 % S2, +101 % S6; Augusta +12 % S1, +23 % S2, +37 % S6; Cartethyia +23 to +26 % from S1; Jiyan +1 % S0, +33 % S5; Encore +21 % S6; Ciaccona +6 to +7 % from S2; Lumi +2 %; Roccia +2 % from S2. Sigrika is unchanged alone (her gauges need teammates' Echo casts).
- LOCK B, 361 suggested teams in both versions: 143 moved. 100 hold a changed resonator (Roccia teams about -10 to -13 % unless Phrolova is in them, Phrolova teams +5 to +19 %, Sigrika about +3 %, Jiyan about +1 %). The other 43 all hold Brant or Mornye, the only two whose suggested weapon changed (Unspoken Rue, Kumokiri). 9 resonators got another top team.

**[Residual Risks]**
- Understated: Phrolova's off-field Hecate stacks and Crit. DMG past 24, Augusta's 15 % Electro per Crown and the Crown from a teammate's Outro, Sigrika's Echo Skill DMG halves and the active teammate's copy.
- Unverified: whether Red Spotlight counts as Red Light Mode (Lumi). The tables' tag is shared; the text names two modes.
- Left: #117, #135, #142, #162, #167, "any member casts" triggers, HP gates.

**[Updated Docs]** `.claude/rules/invariants-resources.md` (per-point rows, chain overrides).
