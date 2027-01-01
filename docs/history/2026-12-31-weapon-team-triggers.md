# 2026-12-31 — A weapon's team buff is live only from its own trigger (#145, part 2)

In plain terms: teammates held most weapon team buffs for the whole fight. They now get one when the wielder really triggers it, for as long as the game says. A wielder whose kit cannot trigger it gives nothing.

**[Files Changed]** `tools/extract/extract_external_buffs.py` (`firedBy`, `onFieldOnly`), `tools/preprocess.mjs`, `tools/preprocess/{resonators,weapons}.mjs` (heal `damageType`, skill ids to keys), new `src/core/buffs/weapon-team-windows.js`, `conditional-buffs.js`, `external-buffs.js`, `team-sim.js`; `tests/team-buffs.test.mjs`, `tests/inflicter-team-grant.test.mjs`, `tests/provenance.test.mjs`; `data/external-buffs.json`, `data/wuwa-data.json` (LOCK A).

**[Logic Altered]**
- 12 of 13 team weapons carry every trigger the game ships, at all five ranks. Emerald Sentence moves onto the same path at an unchanged number.
- Kumokiri and Forged Dwarf Star open per recipient, on its own inflict, while the wielder's stacks hold; that member's rotation is simulated twice.
- Hack - Shifting and Tune Concord - Shifting casts are listed from the kit text (`MARK_APPLY_RULES`: Rebecca, Lucy, Anna); a roster test fails on a fourth kit.
- Bloodpact's Pledge and Lullaby pay no off-field hit (on-field tag on the row).

**[Verification Method]**
- `wuwa-data.json` diff: only `firedBy` (85), `onFieldOnly` (10), `damageType` (42) added.
- 352 suggested teams at fixed gear against part 1: 272 fall, 0 rise, median −3.95 %, worst −12.52 % (Mornye > Lynae > Hiyuki). Per weapon (teams, median, worst): Skull Thrasher 97, −5.42 %, −7.33 %; Stellar Symphony 79, −3.72 %, −4.29 %; Freeze Frame 89, −2.18 %, −5.03 %; Kumokiri 67, −4.25 %, −9.74 %; Unspoken Rue 4, −6.46 %, −6.77 %; Forged Dwarf Star 13, −0.09 %, −2.47 %; Wildfire Mark 3, −1.64 %, −5.66 %.

**[Residual Risks]**
- Still flat: Firstlight's Herald (`BuffAction` 15/117 undecoded) and Unspoken Rue on Suoming (Unison time and removal unmodelled). At most 6.73 % and 8.24 % of team DPS; no suggested team wields either.
- The wielder's own copy of a team grant stays at full uptime, also where its kit never fires it (Verina's own +14 % ATK).
- The teams were ranked with the old credit: `wuwa-meta.json` is stale until LOCK B, and support weapon picks will move.
- Suisui's and Lucielle's late Outro heals open no heal-triggered buff yet (#175).

**[Updated Docs]** `.claude/rules/invariants-team-gear.md` (new row, two rewritten), its history file, `docs/ARCHITECTURE.md`, `docs/specs/ROADMAP.md`.
