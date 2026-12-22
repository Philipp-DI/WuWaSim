# 2026-12-22: Buffs whose timer slows during hit-stop (#80), closed as a no-op with a guard

**In plain terms:** the game lets 20 resonator buffs run slower while their holder's attacks freeze the animation. The sim times none of them, so there was nothing to stretch. A test now fails if one of them ever becomes a timed window or state before the hit-stop clock handles it.

**[Files Changed]**
- `tests/hit-stop.test.mjs`: a #80 guard section with the 20 ids cited (no committed extract carries the flag) and 4 assertions. `docs/specs/ROADMAP.md` §5: #80 struck.

**[Logic Altered]** None (zero-diff; no engine, data or rules change).
- Census: 3.8 `db_buff`, field `bDurationAffectedByBulletTime` (slot 16 in `Core/Define/Config/Buff.js`): 53 of 28,012 rows, 20 with a resonator id. That matches #75 (53 and 20, out of 27,394 rows in 3.7). Read twice: with `tools/extract/configdb.py` and with a separate raw FlatBuffers decode via `node:sqlite`. Same 53 ids. Both reads were by one agent, so this is not the three-agent protocol.
- Why none is timed in the sim:
  - Xiangli Yao 1305073002 is the 1.5 s per-move child; S3.0 models its unflagged 24 s parent 1305073003.
  - Aalto's Gate bonus 1403080001 and Danjin's enchanting 1602100002/003 are not modelled. Danjin's RES-shred mark 1602201010 has no reader (S1/S2 are `unknown`, so off). Her dual-blade form 1602301001 has no end time.
  - Taoqi's flagged 12 s base 1601030002 is unused: `Rocksteady Shield` takes the unflagged 30 s S3 buff 1601030022. Inherent 1 (DEF +15 %) is not modelled.
  - Camellya 1603905001–003 (10 s demon-form start) is not Budding Mode, which is the 1603906xxx chain, none flagged.
  - Rebecca, Lynae, Rover (Spectro) and 1413: dodge invulnerability, which affects no damage.

**[Verification Method]**
- Guard green on the tip (42/42). Three temporary mutations each turned one assertion red (39/42):
  - an outro `buffId` set to 1403080001;
  - a `db_buff 1602100002` citation in `rotation-rules.js`;
  - Taoqi's shield set to 12 s.
- Both files were restored from copies, and `git status` showed only the test changed.
- sweep 0 failed, lint 0 errors, `npm test` 106/106.

**[Residual Risks]**
- The citation scan reads 8–11-digit numbers in `src/core` and `effect-overrides.json`. Buff ids share number space with damage ids, so a hit must be read before it is allowed. A window tied to a flagged buff without citing it is not caught.
- Not traced: who holds Danjin's mark, and whether the server expires buffs on the same clock (#75). The four unmodelled effects are being filed as separate tickets.

**[Updated Docs]** `docs/specs/ROADMAP.md` §5.
