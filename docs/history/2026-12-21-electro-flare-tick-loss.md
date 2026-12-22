# 2026-12-21 — Electro Flare half-stack loss and Electro Rage overflow (#36)

**[Files Changed]**

- `tools/extract/extract_status_damage.py`, `data/status-damage.json`, `data/wuwa-data.json` (LOCK A: +`tickStackLoss` 0.5 and `overflow` {10035000, cap 10, loss 1.0} on `electro_flare`, nothing else).
- `src/core/enemy-status.js` (`NEGATIVE_STATUS_DEFS.electro_flare`, `tickLossWalk`, `ticksUntil`, `STATUS_TICK_KEEPERS`/`tickStackKeepers`), `src/core/team-sim.js` (presence timeline gets the keepers), `tests/enemy-status.test.mjs`, `docs/NEGATIVE-STATUS-REFERENCE.md` §4, `data/wuwa-meta.json` (LOCK B).

**[Logic Altered]**

- Source: the client's tick handler `ExtraEffectAbnormal.js` class `AbnormalThunder` (buff 10031000, params `5000, 10000, 10035000`): the tick deals damage, then removes `ceil(stacks × 0.5)` Flare and `ceil(rage × 1.0)` Electro Rage; a stack past the cap overflows into Rage (buff 10035000, cap 10, raised with Flare's by Suisui/Chisa).
- Ticks of Electro Flare are now walked with the applications; an emptied target restarts the tick clock. Ticks carry `overflow` (Rage held). Hsin in Electro Flare mode keeps stacks on tick (her kit; the handler's tag check).
- Rage is counted but NOT priced: its damage boost is computed server-side; the client data does not state it.

**[Verification Method]**

- New `enemy-status.test.mjs` block: 10 → 5 → 2 → 1 → gone, Rage 2 consumed, Rage cap 10 / 13 under a raise, Hsin keep. Defs asserted equal to `status-damage.json`. Solo pinned totals unchanged (Buling's solo rotation ends before the first tick).
- LOCK B: every Buling team falls 1.51–4.02 % teamDps (largest: 1105/1307/1104 22989 → 22065, 1307/1404/1409 −3.34 %, 1307/1506/1507 −3.24 %); 4 Buling teams leave rankings (1108, 1208, 1210, 1402 anchors). No non-Buling team moves except score renormalisation.
- Own DPS per resonator, summed over the 344 teams matched in `data/wuwa-meta.json` at ce17c62^1 vs ce17c62 (scratch script; 25 teams moved, 7 left, 6 entered):

  | Resonator | Teams | Own DPS before | After | Δ | Worst team |
  | --- | --- | --- | --- | --- | --- |
  | Buling (1307) | 25 | 69002 | 39831 | −42.28 % | −50.25 % (1307>1511>1603) |

  The other 52 resonators are unmoved; Buling's mildest team is 1307>1509>1301 −35.69 %.
- Accepted by the maintainer 2026-12-21: the Buling teams fall 1.5–4.0 % against the ticket's "understatement only" prediction, because the game's tick handler removes stacks the sim kept; Rage left unpriced.

**[Residual Risks]**

- Electro Rage's boost is unpriced (#146; would offset part of the drop); the existing 1-stack-per-15s decay model is unchanged (hypothesis, unverified: buff 10031000 has `StackExpirationRemoveNumber` 0, which may mean all stacks drop 15s after the last refresh).

**[Updated Docs]** `docs/NEGATIVE-STATUS-REFERENCE.md` §4 (struck the TBD note, recorded the handler); `docs/specs/ROADMAP.md` §5 (#36 struck, done).
