# 2026-12-19: Stacking sonata buffs counted their stacks twice (#141)

**In plain terms:** Havoc Eclipse paid up to +120 % Havoc DMG and Freezing Frost +90 % Glacio; the game gives 30 % each. A sonata grant read from the game's tables now builds up stack by stack to its own stack limit, counted once. 270 of 343 meta teams fall, each one holding a wielder of an affected set, and nothing else moves.

**[Files Changed]**
- `src/core/buffs/external-buffs.js`: `perStackValue` / `stackLimitOf` split out of `grantValue`. `sonataWindowGrants` returns the per-stack value with `stacks: stackLimit`, and counts rows that differ only in `buffId` as extra stacks (`isSameWindowGrant`).
- `src/core/buffs/sonata-buffs.js`: a data grant keeps the stack count from the data; the text's "stacks up to N" now applies to text-parsed buffs only.
- `src/core/buffs/buff-timeline.js`, `.claude/rules/invariants-team-gear.md` ("A tier's SECOND grant needs its own group key"): the Void Thunder wording, with history.
- Tests: `sonata-buffs` (six grants: per-stack value × stack count); `buff-timeline` (Void Thunder comment); `build-editor-v2` Hiyuki fresh-build pins re-measured (801,740 → 561,459; 708,517 → 496,074), a Freezing Frost wielder.
- Regenerated: `data/wuwa-meta.json`, `data/data-version.json`.

**[Logic Altered]**
- Value at cap: Havoc Eclipse 1.20 → 0.30, Freezing Frost 0.90 → 0.30, Frosty Resolve Skill DMG 0.72 → 0.36 and Glacio 0.45 → 0.225 (that stack count came from the other clause's text). Void Thunder stays at 2 × 15 %, now counted from its two rows.
- Not in the issue's prediction: Rite of Gilded Revelation's 30 % (10 % × 3) used to apply in full from its first trigger. It now builds up per Basic Attack and drops off after 5 s, as the data says.

**[Verification Method]**
- Test first: 5 of 6 new assertions failed before the fix; Void Thunder already passed.
- Same builds, old vs new (all 343 HEAD meta teams; the old path reproduced every shipped `teamDps`): 270 fall and 0 rise. Every one of the 270 holds a Havoc Eclipse / Freezing Frost / Frosty Resolve / Rite wielder, and no team with such a wielder is left unchanged. Team times unchanged. Median −11.75 %, worst −36.97 % (Chisa / Cantarella / Yangyang: Xuanling).
- Per resonator (median of their teams): Xuanling −37.9 %, Taoqi −34.1 %, Cantarella −33.4 %, Chisa −32.5 % (Havoc Eclipse); Hiyuki −29.8 %, Baizhi −27.6 %, Zhezhi −23.6 % (Freezing Frost); Carlotta −22.7 %, Youhu −18.1 %, Changli −15.1 % (Frosty Resolve); Lynae −8.6 % (Rite).
- LOCK B (`npm run meta`, the optimizer re-picks builds): 220 of 311 matched teams move (39 up, 181 down; median −2.07 %); 105 teams swap in or out; team time changes in 73. The rises come from re-picked gear.
- sweep, lint 0 errors, `npm test` 106/106.

**[Residual Risks]**
- Window labels now show the per-stack value ("+7.5% Havoc DMG"); `npm run smoke` not run (no UI code changed).
- Roadmap step 14 (#112) is stashed and gets re-measured on top of this.

**[Updated Docs]** `.claude/rules/invariants-team-gear.md`, `docs/history/rules/invariants-team-gear.md`.
