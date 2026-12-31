# 2026-12-31 — Intros inflict on the team's enemy (#130)

In plain terms: in a team, a status stack from an Intro was lost. Teammates did not see it and it never paid damage. Intros whose kit says so now add their stacks.

**[Files Changed]** `team-sim.js`; `tests/status-apply.test.mjs`.

**[Logic Altered]**
- Intro and Outro segments go through `appendToEnemyTimeline`. The Outro is added first, at the swap; the Intro it overlaps follows. The team already strips an authored Intro from the rotation, so it counts once.
- They inflict only by a rule (`statusApplyRules`), never by the every-damaging-step fallback.
- A cap raise or gate keyed on an Intro is now armed in a team too (Yangyang: Xuanling S3).

**Kit clause or fallback, per resonator on the issue**
- Clause, now paid: Denia (2), Cartethyia (2, marking Intro only), Suisui, Lucilla, Ciaccona, Luuk (1), Aemeath in Fusion Burst mode (1).
- Fallback only, not paid: Mornye, Zani, Phoebe, Chisa Intros; Yangyang: Xuanling, Lynae, Zani, Phoebe Outros. Chisa's stack comes from her Unseen Snare mark, not from the Intro.
- The kit grants it, still not paid because no rule derives it: Yangyang: Xuanling ("applies 1 stack"), Lynae (through Photochromic Flux), Aemeath in Tune Rupture mode. Not on the issue: Hiyuki, Hsin, Anna.

**[Verification Method]**
- Fixed gear against the #137 commit: 352 suggested teams, 178 up, none down, median +0.18 %, max +1.88 % (Lucilla/Suisui/Hiyuki). 59 solo runs unchanged.
- Letting the fallback through would raise 57 teams further, up to +1.78 %, on stacks mostly not granted.
- Two of the new checks fail without the wiring, a third fails when the fallback is let through.

**[Residual Risks]**
- The missing rules above. A prototype that reads "applies" lifts Hiyuki's teams by up to +10.1 %.
- No shipped Outro inflicts by a rule, so that path is tested with a made-up one.

**[Updated Docs]** `.claude/rules/invariants-status.md`.
