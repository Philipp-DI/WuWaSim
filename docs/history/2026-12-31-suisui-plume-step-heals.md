# 2026-12-31 — Suisui's Plume Steps open healing sets (#175)

In plain terms: after her Outro, Suisui heals the active teammate 6, 12 and 18 s later, one heal per 200 Floral Epistle she saved up in Drizzle Stance, if her Liberation's field is up. The sim now does this. No suggested team changes, because her suggested rotation never enters Drizzle Stance and saves nothing. Lucielle's heal stays unpaid: the client files do not say whether it counts as hers.

**[Files Changed]** `extract_outro_buffs.py`, `extract_gauge_defs.py`, `preprocess/outro-buffs.mjs`, `rotation-rules.js`, `team-sim.js`; `outro-buffs.json`, `gauge-defs.json`, `wuwa-data.json`, `data-version.json`; `tests/outro-buffs.test.mjs`, `tests/team-buffs.test.mjs`.

**[Logic Altered]**
- The extractor follows the Outro's periodic buff (1110001049 / 048 / 044) through its tag cue to the healing bullet, and reads the 200/400/600 floors from the Outro ability's bytecode: `healTicks`, `healGate`.
- The team sim pays tick i only from floor i at the swap and while the Landscape is up (`paidOutroHealTicks`).
- Gauge energy on a damage id reached through `(ExecDamage <id>)` counts as bullet-applied. 11 resonators gain `hitEnergy`; Suisui's fills Floral Epistle.

**[Verification Method]**
- Blueprint bytecode, buff, bullet and damage tables; the tests check ticks and floors against the Outro text and fail on b951e33.
- LOCK A: only `hitEnergy` on 11 resonators and Suisui's two Outro fields.
- 352 suggested teams and 162 solo runs: none move. With a Drizzle rotation: 7 of 91 Suisui teams rise, none fall, at most +3.84 % (1110+1211+1510).

**[Residual Risks]**
- Her Liberation step still carries the Plume Step heal (`supportIds`), like Buling in #176. Removing it lowers 14 of 352 teams, at most −6.52 % (1110+1405+1108). Not fixed here.
- Her suggested rotation casts Zephyr moves after an Intro that enters Drizzle Stance in game.
- S3's +350 Floral Epistle and Drizzle's 15 s limit are not modelled. Drizzle Stage 2's last two hits are mapped to the S5 rows (34 points short).
- Lucielle: ExtraEffect 142 has no client code, and her Watch gauge is not modelled.

**[Updated Docs]** `.claude/rules/invariants-team-gear.md`, `.claude/rules/invariants-resources.md`, both rule histories.
