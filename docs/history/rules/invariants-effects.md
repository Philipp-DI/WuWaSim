# History — .claude/rules/invariants-effects.md

## "The incoming Resonator gains …" is the OUTRO lane's, and the second copy is MARKED not dropped

### 2026-11-22 — Outro grants read from the game's buff tables (roadmap step 15, #113)

The Outro text regex in `tools/preprocess/resonators.mjs` was replaced by `tools/extract/extract_outro_buffs.py` and `tools/preprocess/outro-buffs.mjs`. The row's Detail before this change, verbatim:

An Outro Skill's grant goes to the member switching IN, and `outroBuffs` carries it. TWO LANES. An Outro node's OWN text is not read into `skillNodeEffects` when `outroBuffs` carries its grants (`tools/preprocess.mjs`): that second, self-targeted copy was live on Hsin (an always-on team Electro amplify, in mode). A chain or inherent clause naming the incoming Resonator is stamped `recipient: 'incoming'` (`INCOMING_RECIPIENT_RE`) and `appliesTo: 'incoming'`, and `unlockedEffects` serves it to no consumer that reads the default wielder lane — all six, team-wide lanes and stack steppers included. **MARKED, NEVER DROPPED** — deleting an effect changes its node's effect COUNT and re-slots every `S{level}.{index}` after it (Lynae's curated `S3.1` sits directly after one at `S2.1`); dropping the Outro NODE renumbers nothing because it was the last skill node on all seven. Three such clauses: Lynae S2.1 is a DUPLICATE of her `outroBuffs`; Suoming S2.1 and IH1.0 are DISTINCT grants with no producer (chain-gated; Unison-gated), so skipping them UNDERSTATES. `tests/incoming-recipient.test.mjs` holds the list. History: `docs/history/rules/invariants-effects.md`

### 2026-11-21 — The skip moved from `resolveChainInherentContext` to `unlockedEffects` (roadmap step 5, #103)

Only the per-hit resolver honoured the mark, so `teamWideContribution`, `teamWideWindowSpecs` and `underivableStacks` read these clauses as wielder buffs (no marked clause is team-wide, so no number moved; Suoming's two showed a stack stepper that did nothing). The superseded sentence of the row, verbatim:

A chain or inherent clause naming the incoming Resonator is stamped `recipient: 'incoming'` (`INCOMING_RECIPIENT_RE`) and `resolveChainInherentContext` skips it.

### 2026-10-19 — Outro-node copies no longer emitted; Suoming's two are distinct grants

At 3.7 the skill-node pass stopped reading an Outro node whose grants `outroBuffs` carries, which removed the SN copies of Iuno, Qiuyuan, Lynae, Zani, Yangyang: Xuanling and Hsin, and Suoming added two incoming clauses with no `outroBuffs` twin. The row's full Detail text before this change, verbatim:

An Outro Skill's grant goes to the member switching IN and `outroBuffs` already carries it, but the same sentence also reaches the ordinary effect parser, which knew only "the wielder" or "the team" — so it emitted a SECOND copy as a SELF buff. Measured: exactly **4 clauses** on the roster say this (Iuno, Qiuyuan, Lynae ×2) and every one is already in its own `outroBuffs` at the same value and the same 14s; none is a distinct grant. None was paying, but three were LATENT: Iuno's trigger fires and its window opens, with only a dead scope stopping it, so repairing that scope would have switched on a 50% self-amplify. `effects.mjs` stamps `recipient: 'incoming'` (`INCOMING_RECIPIENT_RE`) and `resolveChainInherentContext` skips it. **MARKED, NEVER DROPPED** — deleting an effect changes its node's effect COUNT and re-slots every `S{level}.{index}` after it, and Lynae carries a curated override at `S3.1` directly after one of these at `S2.1`. `tests/dead-scope.test.mjs` exempts the flag for the same reason it exempts `teamWide`: the WIELDER'S kit is the wrong kit to ask of a buff paid to someone else

## A NEGATIVE STATUS'S OWN DAMAGE is not the wielder's, and reading it as such INFLATES

### 2026-11-21 — The skip moved from `resolveChainInherentContext` to `unlockedEffects` (roadmap step 5, #103)

The mark now names a recipient lane (`appliesTo: 'status'`), the default wielder lane of `unlockedEffects` excludes it, and `afflictionCritMultiplier` reads the `'status'` lane — every `afflictionCrit*` effect carries `statusGrant`, so excluding the mark from every consumer would have zeroed Aemeath's and Hsin's S6 fixed status crit (x2.4 and x2.04 at S6). The superseded clause of the row, verbatim:

`effects.mjs` stamps `statusGrant` (`statusGrantIn`) and `resolveChainInherentContext` skips it;



### 2026-12-06 — a second status-lane consumer (#22)

Superseded phrase, verbatim: "and `afflictionCritMultiplier` is the one consumer that asks for the `'status'` lane (every `afflictionCrit*` effect is a status grant);"

Why it changed: `statusAmplifyWindows` (`enemy-status.js`) also reads the `'status'` lane now, to pay Lucilla S2.0's Glacio Chafe amplify.

### 2026-12-06 — producers for Denia's and Aemeath's grants (#21)

Superseded text, verbatim:

"Skipping UNDERSTATES, which is the safe direction, and is temporary: the value is recorded for a producer that does not exist yet. VALIDATED EXTERNALLY, and the validation says she is now UNDER: arabwuwa puts Denia's S6 at 339% of S0 in Fusion Burst mode, the sim was 598% before and is 294% after, so the 2.0 was over-compensating for her Erosion Field -> Fusion Burst chain, which is modelled NOT AT ALL (her S4 scores a gain of exactly zero where the reference has +6%). Its real home is an `AFFLICTION_TRIGGERS` entry: the 2.0 applies only to the Fusion Burst instance triggered by Erosion Field DMG, with its own internal cooldown (maintainer, 2026-10-03)."

"two consumers ask for the `'status'` lane: `afflictionCritMultiplier` (every `afflictionCrit*` effect is a status grant) and `statusAmplifyWindows` (a state-bound status amplify, `invariants-status.md`);"

Why it changed: Denia S6's Erosion Field trigger has an `AFFLICTION_TRIGGERS` entry and Erosion Field is a timed field; Aemeath S2's ramp is read by `cast-extra-hits.js`; `afflictionCritMultiplier` became a wrapper over `afflictionFixedCrit`.

## A mode-gated outro is a MENU, not one grant

### 2026-11-22 — Outro grants read from the game's buff tables (roadmap step 15, #113)

The Outro text regex in `tools/preprocess/resonators.mjs` was replaced by `tools/extract/extract_outro_buffs.py` and `tools/preprocess/outro-buffs.mjs`. The row's Detail before this change, verbatim:

"When in Resonance Mode - A, …. When in Resonance Mode - B, …" is two grants with their own values AND their own durations, of which exactly one is live. Read flat, Denia's outro took the value from one branch and the duration from the other and handed the mix to every build. Branches carry `outroBuffs[*].mode`, filtered at the hand-off against the OUTGOING member's `build.resonanceMode`. A grant can also be gated on the RECIPIENT: one whose own sentence names Unison carries `recipientRole: 'unison'` and reaches only an incoming resonator whose `roles` hold that category (Suoming's "While having Unison Boon, they also gain 25%…"; Unison Boon goes only to Resonators who can trigger Unison Response). Hypothesis, unverified: that the game's Unison role tag marks exactly those resonators

## An element word before "DMG" may name a STATUS

### 2026-11-22 — Outro grants read from the game's buff tables (roadmap step 15, #113)

The Outro text regex in `tools/preprocess/resonators.mjs` was replaced by `tools/extract/extract_outro_buffs.py` and `tools/preprocess/outro-buffs.mjs`. The row's Detail before this change, verbatim:

"Fusion Burst DMG", "Glacio Chafe DMG" and "Aero Erosion DMG" open with an element but mean the negative status's own damage — a separate formula with no crit and no gear stat. The outro scope map matches the element only with "DMG" IMMEDIATELY after it, which is what keeps Denia's, Lucilla's and Ciaccona's outros out of the wielder's amplify bucket

## An unresolved Outro scope is REFUSED, never widened

### 2026-11-22 — Outro grants read from the game's buff tables (roadmap step 15, #113)

The Outro text regex in `tools/preprocess/resonators.mjs` was replaced by `tools/extract/extract_outro_buffs.py` and `tools/preprocess/outro-buffs.mjs`. The row's Detail before this change, verbatim:

The Outro parser's Pattern D reads a bare "DMG Amplified by X%" as All DMG, and it runs only when no scoped pattern MATCHED in the segment — placed or refused. A matched label that maps to no sim scope lands in `outroBuffRefusals` with reason `outroScopeUnmapped` and is paid nowhere. Youhu's "Coordinated Attack DMG Amplified by 100%" fell through to Pattern D as All DMG and doubled every hit of the incoming member (57 meta teams, median 25.2 %, max 45.0 % of team damage; #88). Two refuse today: Youhu (Coordinated Attacks are off-field actions, no formula skill type) and Aemeath (her "All-DMG" label cleans to "All- DMG"; #91, roadmap step 15). A refused grant is still the outro lane's, so the Outro node's text stays out of `skillNodeEffects`

## A clause that NAMES its skills is scoped by the NAMES

### 2026-12-06 — Tune Rupture DMG is a seventh attribution (#21)

Superseded phrase, verbatim: "it is not an attribution tag (the game ships exactly basic/heavy/liberation/intro/skill/echo)"

Why it changed: rows whose every instance carries game type 12 (Tune Rupture DMG: Mornye's, Lynae's and Aemeath's responses, and Aemeath's Seraphic Duet extra instances) are attributed `tune_rupture`, which reads no attack-type bucket (`tools/preprocess/skill-rows.mjs resolveInstanceFormula`).

### 2026-12-28 — A skill's own name resolves through its node (#144)

Superseded phrase, verbatim: "The binder cannot reach the key and that is ROSTER-WIDE: **30 resonators key their main Liberation as bare `liberation`** though its row label carries the skill's own name, so such a name has no token to match and `resolveNameToKeys` is structurally blind to all 30. Renaming the key is not the fix — it is the persisted `build.rotation` format."

## A mode-gated outro is a MENU, not one grant (4.0)

4.0 (2026-12-28) showed a second place for the gate, `BuffAction`, and that
Lucilla's row carries one. The sentences before, verbatim:

    In the game's rows a branch is a SOURCE-TAG gate: the grant requires one of two shared mode tags on its holder (`角色.Common.6b6d870a.8b3e624b` / `…2ad9d3e9`), and which mode
    Lucilla's Echo 50% carries NO mode gate in the rows although her text gates it on Echo mode; the data is followed (#113).

## A LABEL'S LEADING CATEGORY is the move's KIND, and that is what resolves a category list

### 2026-12-28 — Purgatory Scourge has a key (#143)

Superseded phrase, verbatim: "and admitting the other 21."

## An Outro Skill has NO level curve

2026-12-31 (#174): Calcharo left the list of off-field Outros; his Phantom is one slash. Superseded, verbatim: "(Galbrena, Calcharo, Rover: Havoc)".
