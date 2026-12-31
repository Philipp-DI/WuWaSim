# 2026-12-30 — The team timeline runs on game time (#169)

In plain terms: when an ultimate stops the clock, team buffs, enemy statuses, fields and gauges now stop with it. Before, only cooldowns did, so most teams lost buff time they have in game.

**[Files Changed]** `team-sim.js`, `buff-windows.js`, `buff-timeline.js`, `ability-breakdown.js`, `off-field.js`, `sim.js`, `team-editor-v2.js`; `game-clock.js` deleted; comments in `cooldowns.js`, `types.js`, `hit-modifier.js` (export only); seven test files; `wuwa-meta.json`.

**[Logic Altered]**
- `sim.cursor` is game time; `sim.realCursor` only labels segments and steps for the page. The page no longer converts any time.
- A teammate's buff window is mapped onto the segment's own freezes (`windowOnSegmentTime`).
- Benched teammates' hits are counted over game time. A field spawned inside a freeze counts no frozen seconds.

**[Verification Method]**
- Freeze scope: #62. Off-field hits: two blind verifiers (client code, game data). Both PARTIALLY CONFIRMED / REFUTED as an absolute rule: buff ticks and cooldowns pause and live bullets are held, but one triggered hit per freeze and 8.2 % of the frozen time get through. Upper bound +3.4 %, filed as #174.
- 341 suggested teams, 3 team cycles: 257 up, 74 down, −9.6 % to +22.4 %, median +1.3 %. Cooldown conflicts unchanged at 805.
- `benchmark-gap.mjs`: team DPS gap 1.277x → 1.154x; Chisa 1.293x → 1.284x, Denia 1.147x → 1.074x, Aemeath 1.187x → 1.050x.
- New tests in `team-buffs`, `team-sim` and `off-field-state` fail on the previous commit.
- LOCK B: 32 of 52 resonators got another top team; Suisui and Chisa move to Rejuvenating Glow, Ciaccona back to Windward Pilgrimage.

**[Residual Risks]**
- ~~The new suggested teams are not trustworthy until #170~~ Fixed in the same commit (`2026-12-30-refreshed-buffs-pay-once.md`), which rebuilt them; the LOCK B numbers above are from before it. A refreshed buff still stacked with itself, and longer buffs overlap more. One copy per wielder would lower 125 of 342 teams by more than 1 % (worst −11.9 %), one copy per set 167 (worst −21.4 %).
- ~~The solo build page still ticks enemy statuses through freezes (#173).~~ Fixed: `2026-12-31-solo-status-game-time.md`.

**[Updated Docs]** `TIMING_MODEL.md`, `GLOSSARY.md`, `ARCHITECTURE.md`, `specs/ROADMAP.md`.
