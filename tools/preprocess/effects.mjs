// tools/preprocess/effects.mjs — chain/inherent effect parsing (trigger × window), resonance modes, role tags.
// Split from the monolithic preprocess.mjs (Simplification Plan S4.1);
// bodies moved verbatim — LOCK A (byte-identical wuwa-data.json) verifies.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { modesForResonator } from '../resonance-modes.js';
import { applyEffectOverrides } from '../effect-overrides.js';
import { requireFrozenTable } from './effect-freeze.mjs';
import { STATUS_KEYS, statusSpaceForm } from '../../src/core/enemy-status.js';
import { isTeamWideBuff } from '../../src/core/buffs.js';
import { ELEMENT_NAME_TO_ID } from './constants.mjs';
import { substituteParams } from './text.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));

export const SKILL_PHRASE_TO_TYPE = [
    [/basic\s+attack/i,         'basic'],
    [/heavy\s+attack/i,         'heavy'],
    [/resonance\s+skill/i,      'skill'],
    [/resonance\s+liberation/i, 'liberation'],
    [/forte\s+circuit/i,        'forte'],
    [/intro\s+skill/i,          'intro'],
    [/outro\s+skill/i,          'outro'],
];

// Stat phrases that name a SCOPE but are not a cast, so they belong to
// `detectSkillType` alone and must never reach `extractStructuralTrigger`:
// `phraseTypesForStep` emits no 'echo' or 'midair' phrase, so a trigger built
// from one would wait for a cast that can never satisfy it — Cantarella's
// "Casting Echo Skill gives 6% Havoc DMG Bonus" would go from firing to never
// firing. Each requires the following "DMG", which is what keeps it off the
// TRIGGER list a sentence often opens with ("When casting Mid-air Attack, …").
// The possessive is allowed because the game writes the scope both ways and the
// stat is what follows either: "Mid-air Attack DMG" and "Mid-air Attack's DMG
// Multiplier". Without it Brant's S6 read as scoped to NOTHING and its +30%
// multiplied every hit he lands — a bare category has no name for
// skill-scope.mjs to bind instead, so this phrase is its only scope.
const SCOPE_ONLY_PHRASE_TO_TYPE = [
    [/echo\s+skill\s+DMG/i,               'echo'],
    [/mid-?air\s+attack(?:'s|s')?\s+DMG/i, 'midair'],
    [/\bbasic\s+DMG\b/i,                  'basic'],   // Camellya's shorthand for Basic Attack DMG
];

// Deliberately NOT in the map above: 'tuneBreak'. That map is read by BOTH
// extractStructuralTrigger (which wants the TRIGGER's category) and
// detectSkillType (which wants the effect's SCOPE), and for a Tune Break the
// two are opposites — "After a Resonator in the team deals Tune Break DMG,
// all Resonators in the team deal 20% more DMG" is TRIGGERED by a Tune Break
// and applies to EVERYTHING. Listing it scoped Luuk Herssen's S4 to the one
// step type it is never meant to buff. The trigger reads it from its own
// branch in extractStructuralTrigger instead.

// Detect whether an effect is unconditional (always-on passive) vs conditional.
// Triggers: explicit conditions OR a duration ("for Ns") which implies a
// temporary buff window the user opts into.
export const CONDITION_RE = /\b(?:when|after|while|if|upon|during|every|once)\b|for\s+[\d.]+\s*s\b/i;

// Finer classification of *how* an effect is conditional, used to decide:
//   - whether the build page shows an "assume active" toggle, and its default
//   - whether the team simulator can auto-resolve the condition structurally
//
// conditionKind values:
//   'unconditional' — no trigger; always active once the node is unlocked.
//                     NO toggle on the build page (shown as a static badge).
//   'structural'    — "after casting X" / "while in Y state": resolvable from
//                     rotation order + state windows by the team simulator.
//   'duration'      — "for Ns": a timed buff window. High realistic uptime →
//                     build page toggle defaults ON.
//   'situational'   — depends on un-modeled combat state ("when HP<x", "when
//                     target has Z"). Build page toggle defaults OFF; team sim
//                     leaves OFF unless the user overrides.
//   'other'         — mechanic-specific gating we can't classify further;
//                     treated like 'situational' (default OFF, toggleable).
// `deals Tune Break DMG` is a cast trigger too: the game never says "casting"
// for a Tune Break, so without it the kits that react to one classify as plain
// 'duration' and their trigger resolves to `unknown` — which is where Luuk
// Herssen's S4 team buff was sitting.
export const COND_STRUCTURAL_RE  = /after\s+(?:casting|using)|upon\s+(?:casting|using)|while\s+in\b|deals?\s+tune\s+break\s+dmg/i;

export const COND_DURATION_RE    = /for\s+[\d.]+\s*s\b/i;

// `against targets with HP below 70%` states the same un-modelled combat state
// as "when HP is below 70%" without ever saying "when", so it has to be listed
// separately. It matters more than it looks: this is the shape the "DMG is
// increased by N%" branch below relies on to keep a conditional damage buff OFF
// by default — Sanhua S3 would otherwise read as an always-on +35%.
export const COND_SITUATIONAL_RE = /when.*(?:HP|health|enemy|target|below|above|exceed|not\s+in)|if.*(?:HP|health|enemy)|against\s+targets?\s+with\b|targets?\s+(?:with|whose)\s+HP/i;

// Broader: covers "each stack increases", "per stack", "every N stacks" (P10-3).
export const COND_STACK_RE       = /\beach\s+stack[s]?\b|per\s+stack[s]?\b|for\s+each\s+stack|every\s+\d+\s+stack[s]?/i;

// A value scaled per unit of a named RESOURCE the cast CONSUMES, rather than
// per "stack": "For each [Dark Core] consumed, the DMG Multiplier of the attack
// is increased by 150%." The game brackets its named gauges, so the resource is
// captured rather than guessed.
//
// The CONSUMED wording is required, and is what makes such an effect safe to
// ship without a skill scope: the count is what the step spends, which is zero
// on every cast that spends nothing (see rotation-resources.js
// computeResourceConsumption). A clause that scaled on the gauge merely HELD
// would need a real scope and is deliberately not matched here.
export const PER_RESOURCE_CONSUMED_RE = /for\s+each\s+\[([^\]]+)\]\s+consumed/i;

// The HELD twin of the clause above: a value scaled by how much of a gauge is
// currently held, rather than by what a cast spends. "While in [Demon
// Hypostasis], every point of [Afterflame] increases the DMG of [Basic Attack -
// Seraphic Execution], … by 1.5%, up to 60%" (Galbrena).
//
// THE BRACKET IS THE DISCRIMINATOR, and it is load-bearing. The game brackets its
// named gauges, which is what separates one from a plain STAT read the same way:
// "For every 1000 points of Max HP" (Jingran) and "every 10 points of Tune Break
// Boost" (Luuk x2) are attributes, not gauges, and neither is bracketed. Measured
// roster-wide: requiring the bracket matches exactly ONE clause, Galbrena's, and
// refuses all three stat clauses.
//
// Unlike the consumed shape this one is NOT self-scoping — a held level is
// non-zero on every step, so the effect needs a real scope and carries
// `needsScope` to get one (the same rule the DEF-ignore branch follows).
export const PER_RESOURCE_HELD_RE = /(?:every|each)\s+point\s+of\s+\[([^\]]{2,30})\]/i;

/**
 * The stack count a stated percentage CEILING implies, or null.
 *
 * "up to 60%" at 1.5% per point is 40 points — which is exactly Afterflame's cap,
 * so the kit states the same limit twice and the division is a cross-check rather
 * than a guess. Returned only when it divides EXACTLY: a ceiling that is not a
 * whole multiple of the per-unit value means one of the two was misread, and
 * guessing a count there would assert a cap the kit never stated.
 */
export function ceilingStacks(clause, perUnit) {
    if (!(perUnit > 0)) return null;
    const ceiling = /up\s+to\s+([\d.]+)\s*%/i.exec(String(clause ?? ''));
    if (!ceiling) return null;
    const count = (parseFloat(ceiling[1]) / 100) / perUnit;
    const rounded = Math.round(count);
    return Math.abs(count - rounded) < 1e-9 && rounded > 1 ? rounded : null;
}

// Captures N in "stacking up to N time(s)" or "up to N stacks".
// A per-stack value and its cap stated in ONE breath, with no "each stack" /
// "per stack" wording: "gives 6% Havoc DMG Bonus for 10s, stacking up to 2
// times". The value IS per stack. A clause that GRANTS a named stack ("gains one
// stack of X, stacking up to 4 times") says the same words about the stack, not
// about a value, and is excluded where this is read (STACK_GAIN_RE).
export const STACKING_CAP_RE     = /\bstack(?:ing|able)\s+up\s+to\s+\d+\s+time/i;

export const MAX_STACKS_RE       = /(?:stacking\s+)?up\s+to\s+(\d+)\s+(?:time[s]?|stack[s]?)/i;

// Captures N in "The max stack of [Crown of Wills] is increased to N" — a chain
// node RAISING an existing cap rather than declaring one (Augusta S1).
export const MAX_STACKS_ALT_RE   = /max\s+stack[s]?\s+(?:of\s+[^.]{0,40}?\s+)?is\s+increased\s+to\s+(\d+)/i;

// The sentence that GRANTS a stack, as opposed to the one that states its per-
// stack value: "gain 1 stack of Sky Blue", "Jinhsi gains one stack of …",
// "1 stack of Fated End is inflicted on the target". Must name a stack, so a
// generic "gains 20% ATK" clause never qualifies.
export const STACK_GAIN_RE       = /\b(?:gains?|obtains?|grants?|acquires?)\s+(?:\d+|a|one|another)?\s*stack(?:\(s\))?[s]?\s+of\b|\b\d+\s+stack[s]?\s+of\s+[^.]{0,60}?\s+is\s+inflicted\b/i;

// The wielder is not the actor: the stack comes from TEAMMATES acting
// (Sigrika's Blessing of Runes, Hiyuki's Snow Rust). Those are team-composition
// counters, not the wielder's own casts — never resolve them as a self trigger.
// The recipient is the resonator SWITCHING IN, not the wielder. Such a clause is
// the OUTRO lane's ("An Outro Skill has NO level curve" — `outroBuffs` carries
// the grant, routed to the incoming member at the hand-off), and parsing it a
// second time as a self-buff is the "two paths, one cast" error. Measured: all
// four roster clauses of this shape are already carried by their own
// resonator's `outroBuffs` at the same value and the same 14s.
// A NEGATIVE STATUS'S OWN DAMAGE is not the wielder's damage. "Glacio Chafe
// DMG", "Fusion Burst DMG", "Aero Erosion DMG" and the rest open with an element
// or a mechanic but name the STATUS, whose damage has its own formula (no crit,
// no gear stat — `enemy-status.js`). A clause amplifying one is therefore not a
// wielder buff at all, and reading it as one is INFLATION: measured, Denia's S6
// "The Fusion Burst DMG triggered gains a 200% DMG Multiplier increase" shipped
// as an UNSCOPED multiplierUp of 2.0 with an `always` window and inflated her
// whole kit by +73.72% at S6.
//
// The name must be followed IMMEDIATELY by "DMG", which is what keeps "60%
// Fusion DMG Bonus" (a real element bucket, two lines above Denia's clause in
// the same node) out of this. Same rule the outro scope map already uses.
//
// Mirrors NEGATIVE_STATUS_DEFS in src/core/enemy-status.js; a tools/ module does
// not import from src/core, so `tests/status-grant.test.mjs` asserts the two
// lists stay identical rather than trusting them to.
export const NEGATIVE_STATUS_NAMES = Object.freeze({
    'Glacio Chafe': 'glacio_chafe',
    'Fusion Burst': 'fusion_burst',
    'Aero Erosion': 'aero_erosion',
    'Electro Flare': 'electro_flare',
    'Spectro Frazzle': 'spectro_frazzle',
    'Havoc Bane': 'havoc_bane',
    'Tune Rupture': 'tune_rupture',
    'Tune Strain': 'tune_strain',
    'Tune Concord': 'tune_concord',
});

// A status named behind a DEALING verb is the TRIGGER, not the grant's subject —
// the same distinction CLAUDE.md draws twice already ("A sentence's leading
// TRIGGER is not the effect's SCOPE", "A list of casts that FIRE an effect is not
// its scope"). Aemeath's S3 and IH1 grant HER Crit DMG and amplify "when
// Resonators in the team ... deal Tune Rupture DMG", and skipping those would
// DELETE real kit; her S6 "Aemeath's Tune Rupture DMG can critically hit" and
// Denia's "The Fusion Burst DMG triggered gains ..." are grants to the status
// itself. Measured on the first draft without this test: 11 clauses marked where
// only 8 are grants, and 3 of the 11 would have lost a live wielder buff.
const DEALS_STATUS = /\b(?:deal|deals|dealt|dealing|inflict|inflicts|inflicted|inflicting)\s+(?:\S+\s+){0,2}$/i;

/**
 * WHO a clause's effects buff, decided once: `appliesTo` names a recipient lane
 * other than the wielder (absent = the wielder), and `unlockedEffects` serves
 * each consumer one lane, the wielder's by default.
 *
 * Marked, never dropped: removing an effect would change its node's effect
 * COUNT and re-slot every `S{level}.{index}` after it, which is how a curated
 * override once silently moved onto a different effect (CLAUDE.md,
 * "Effect-slot keys are FROZEN"). `statusGrant` keeps WHICH status, so a
 * future producer can read it: the lane's consumer exists
 * (`computeNegativeStatusDamage({ amplify })`) and has no producer, and paying
 * it to the wielder is inflation. An incoming-Resonator clause belongs to the
 * Outro lane whatever it grants, so it outranks a status grant.
 */
function recipientFieldsOf(clause) {
    const statusGrant = statusGrantIn(clause);
    const statusFields = statusGrant ? { statusGrant } : {};
    if (INCOMING_RECIPIENT_RE.test(clause)) return { recipient: 'incoming', ...statusFields, appliesTo: 'incoming' };
    return statusGrant ? { ...statusFields, appliesTo: 'status' } : {};
}

/**
 * The negative status whose OWN damage this clause grants to, or null.
 *
 * A clause may mention one status as a trigger and grant to another, so every
 * occurrence is tested and the first that is NOT behind a dealing verb wins.
 */
export function statusGrantIn(clause) {
    const text = String(clause ?? '');
    for (const [name, key] of Object.entries(NEGATIVE_STATUS_NAMES)) {
        const needle = `${name} DMG`;
        let found = text.indexOf(needle);
        while (found !== -1) {
            if (!DEALS_STATUS.test(text.slice(Math.max(0, found - 30), found))) return key;
            found = text.indexOf(needle, found + 1);
        }
    }
    return null;
}

export const INCOMING_RECIPIENT_RE = /\b(?:next\s+)?incoming\s+resonator\b/i;

export const TEAM_ACTOR_RE       = /\b(?:resonators?|characters?|members?)\s+in\s+the\s+team\b|\bteam\s+members?\b|\bnearby\s+resonators?\b/i;

// Cast/action-gerund triggers ("Casting X …", "Performing X …") that CONDITION_RE
// (after/upon/while/when/…) does not catch on its own.
export const CAST_TRIGGER_RE     = /\b(?:casting|performing|unleashing|releasing)\b/i;

// Resonance-Mode / state gating (resolved per docs/history/archive/RESONANCE-MODE-SPEC.md, not here).
export const COND_MODE_RE        = /resonance\s+mode|instant\s+response|combat\s+state/i;

// Any mention of stacks marks a stack-gated clause (broader than COND_STACK_RE,
// which is specifically for emitting stackable metadata): "with N stacks", etc.
export const STACK_PRESENCE_RE   = /\bstack[s]?\b/i;

// Classify a clause's condition — PER CLAUSE, on its own text only.
//
// A clause is unconditional unless IT carries a trigger/condition: a
// CONDITION_RE keyword (when/after/while/if/upon/during/every/once/"for Ns"),
// a cast gerund (Casting/Performing X), Resonance-Mode/state gating, or stacks.
// We deliberately do NOT inherit a sibling clause's condition: an independent
// "The DMG Multiplier of X is increased by N%" sentence is unconditional even
// when a neighbouring sentence is gated (the Aemeath S2/S3 bug — P11-ADDENDUM
// §A2/§A3). Genuinely ambiguous cases get an effect-overrides.json entry rather
// than a looser parser that mislabels real conditionals.
export function classifyCondition(clause) {
    // COND_SITUATIONAL_RE is part of the GATE, not only of the classification
    // below it: "against targets with HP below 70%" carries no when/after/while
    // keyword, so a clause gated only that way used to fall through as
    // unconditional and default ON. Sanhua S3's +35% was reading as permanent.
    const conditional = CONDITION_RE.test(clause)
        || CAST_TRIGGER_RE.test(clause)
        || COND_MODE_RE.test(clause)
        || COND_SITUATIONAL_RE.test(clause)
        || STACK_PRESENCE_RE.test(clause);
    if (!conditional) return 'unconditional';
    if (COND_STACK_RE.test(clause))       return 'situational';   // per-stack (stackable metadata emitted separately)
    if (COND_STRUCTURAL_RE.test(clause))  return 'structural';    // after casting X / while in Y
    if (COND_MODE_RE.test(clause))        return 'situational';   // Resonance Mode / state — trigger unknown until RESONANCE-MODE-SPEC
    if (COND_SITUATIONAL_RE.test(clause)) return 'situational';
    if (COND_DURATION_RE.test(clause))    return 'duration';
    return 'other';
}

// Extract a structural trigger descriptor from a clause, for the team sim's
// auto-resolver. Returns { type, skillType?|state? } or null.
//   "after casting Resonance Liberation" → { type:'afterCast', skillType:'liberation' }
//   "while in Twilight Tango"            → { type:'inState', state:'twilight tango' }
export function extractStructuralTrigger(clause) {
    // Checked first: the Tune Break form names its own ACTOR ("a Resonator in
    // the team"), which the generic afterCast branch would read as the skill.
    if (/deals?\s+tune\s+break\s+dmg/i.test(clause)) {
        return { type: 'afterCast', skillType: 'tuneBreak' };
    }
    const after = clause.match(/(?:after|upon)\s+(?:casting|using)\s+([^.,;]+)/i);
    if (after) {
        const phrase = after[1];
        for (const [re_, type] of SKILL_PHRASE_TO_TYPE) if (re_.test(phrase)) return { type: 'afterCast', skillType: type };
        return { type: 'afterCast', skillType: null, phrase: phrase.trim().slice(0, 40) };
    }
    const inState = clause.match(/while\s+in\s+(?:the\s+)?([^.,;]+?)(?:\s+state)?[.,;]/i);
    if (inState) return { type: 'inState', state: inState[1].trim().toLowerCase().slice(0, 40) };
    return null;
}

// ── Desc-scoped stack metadata (2026-07-31) ──────────────────────────────────
// The game authors a stack's CAP and its GAIN TRIGGER in the sentence that
// grants the stack, while the per-stack VALUE lives in a later "Each stack …"
// sentence:
//
//   "When casting Resonance Skill Antique Appraisal, gain 1 stack of Sky Blue,
//    stackable up to 4 times, lasting for 7s. Each stack increases Youhu's
//    Crit. DMG by 15%."
//
// Reading either from the value clause alone loses both — which is why 11 of 14
// stackable effects parsed with `maxStacks: null` and 13 with an `unknown`
// stackTrigger. These two helpers look across the WHOLE description; both
// refuse to guess when the description is ambiguous, since a wrong cap silently
// scales a buff (Lynae is 55% per stack).

/**
 * The stack cap stated anywhere in a description, or null.
 * Ambiguity (two different caps in one description) returns null rather than
 * picking one — no description in the current dataset is ambiguous, and a
 * future one that is should surface as unknown, not as a guess.
 *
 * @param {string[]} clauses — the description's clauses, as split by the caller
 * @returns {number|null}
 */
export function descStackCap(clauses) {
    for (const pattern of [MAX_STACKS_RE, MAX_STACKS_ALT_RE]) {
        const found = new Set();
        for (const clause of clauses) {
            const match = clause.match(pattern);
            if (match) found.add(parseInt(match[1], 10));
        }
        if (found.size === 1) return [...found][0];
        if (found.size > 1) return null;      // ambiguous — never pick one
    }
    return null;
}

/**
 * The stack GAIN trigger stated anywhere in a description, as a castMatch
 * skillType, or null. Deliberately strict — it accepts only the case where the
 * wielder's OWN cast of ONE identifiable skill type grants the stack:
 *
 *   - exactly one granting clause (Lynae states two income rates → null)
 *   - it reads as a cast ("when casting X" / "after casting X")
 *   - exactly one skill phrase in it (Galbrena lists eleven → null)
 *   - the actor is not the team (Sigrika's teammates cast it → null)
 *
 * Everything it rejects is a real stack source the sim cannot yet derive; those
 * keep `{ type: 'unknown' }` and surface as stacks-unknown downstream.
 *
 * @param {string[]} clauses
 * @returns {{ skillType: string, seconds: number|null }|null}
 */
export function descStackGain(clauses) {
    const granting = clauses.filter(clause => STACK_GAIN_RE.test(clause) && !COND_STACK_RE.test(clause));
    if (granting.length !== 1) return null;
    const clause = granting[0];
    if (TEAM_ACTOR_RE.test(clause)) return null;
    if (!CAST_TRIGGER_RE.test(clause) && !COND_STRUCTURAL_RE.test(clause)) return null;
    const types = new Set();
    for (const [phrase, type] of SKILL_PHRASE_TO_TYPE) if (phrase.test(clause)) types.add(type);
    if (types.size !== 1) return null;
    return { skillType: [...types][0], seconds: extractDurationSeconds(clause) };
}

/**
 * The gauge a clause's stack count reads, as a `resource` stackTrigger, or null.
 *
 * Three shapes, tightest first. "For each [X] consumed" counts what the cast
 * SPENDS. "Every point of [X]" counts what is HELD. A one-breath "…by 25%,
 * stacking up to 3 times" names no gauge at all: Luuk Herssen's Forte states it
 * under the heading "## Endnotes on the Endgame", and another section says
 * "grants 1 of [Endnotes on the Endgame]". The heading is the gauge only when
 * the same text GRANTS it by that bracketed name; otherwise it is a section title.
 */
function namedGaugeStack(clause, desc, heading, oneBreath) {
    const consumed = clause.match(PER_RESOURCE_CONSUMED_RE);
    if (consumed) return { type: 'resource', resource: consumed[1].trim(), consumed: true };
    const held = clause.match(PER_RESOURCE_HELD_RE);
    if (held) return { type: 'resource', resource: held[1].trim() };
    if (oneBreath && grantsNamedGauge(desc, heading)) return { type: 'resource', resource: heading };
    return null;
}

/** True when `desc` grants a count of the bracketed gauge `name` ("grants 1 of [X]", "gain 2 stacks of [X]"). */
function grantsNamedGauge(desc, name) {
    if (!name) return false;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(String.raw`\b(?:grants?|gains?|obtains?)\s+(?:\d+|a|one)\s+(?:stacks?\s+)?of\s+\[` + escaped + String.raw`\]`, 'i').test(desc);
}

// Default "assume active" value for the build page, by condition kind.
//   unconditional → always active (no toggle anyway)
//   duration      → ON  (high realistic uptime in a damage window)
//   structural    → ON  (the rotation typically satisfies it)
//   situational   → OFF (depends on un-modeled state)
//   other         → OFF (unknown gating, conservative)
export function defaultAssumeFor(kind) {
    return kind === 'unconditional' || kind === 'duration' || kind === 'structural';
}

// ── Unified trigger × window taxonomy (P11 §A) ───────────────────────────────
// Every effect reduces to a `trigger` (what turns it on) and a `window` (how
// long it stays on). The step-aware sim resolver (P11 §A4.2) reads these:
//   trigger: { type:'none' }                       — unconditional
//            { type:'castMatch', skillType, phrase} — a skill (type/phrase) is cast
//            { type:'stateEnter', state }           — a character state becomes active
//            { type:'unknown' }                     — unextractable → resolves OFF
//   window:  { type:'always' }                      — always on once unlocked
//            { type:'persist' }                     — until end of rotation, from trigger
//            { type:'seconds', seconds:N }          — N seconds from trigger
//            { type:'stateBound', state }           — while the state is active
// These are ADDITIVE; the legacy conditionKind/structuralTrigger/defaultAssume
// fields are retained during the transition (A4.1).
export function extractDurationSeconds(clause) {
    const match = clause.match(/for\s+([\d.]+)\s*s\b/i);
    return match ? parseFloat(match[1]) : null;
}

export function deriveTriggerWindow(condKind, structuralTrigger, clause, durationSeconds) {
    if (condKind === 'unconditional') {
        return { trigger: { type: 'none' }, window: { type: 'always' } };
    }
    if (condKind === 'structural' && structuralTrigger) {
        if (structuralTrigger.type === 'afterCast') {
            return {
                trigger: { type: 'castMatch', skillType: structuralTrigger.skillType ?? null,
                           phrase: structuralTrigger.phrase ?? null },
                window:  durationSeconds != null ? { type: 'seconds', seconds: durationSeconds }
                                                 : { type: 'persist' },
            };
        }
        if (structuralTrigger.type === 'inState') {
            return {
                trigger: { type: 'stateEnter', state: structuralTrigger.state },
                window:  { type: 'stateBound', state: structuralTrigger.state },
            };
        }
    }
    if (condKind === 'duration') {
        // A timed buff granted by a cast; recover the granting skill phrase.
        const skillType = detectSkillType(clause);
        return {
            trigger: skillType ? { type: 'castMatch', skillType: skillType } : { type: 'unknown' },
            window:  durationSeconds != null ? { type: 'seconds', seconds: durationSeconds }
                                             : { type: 'persist' },
        };
    }
    // situational / other → unknown trigger (conservatively OFF in the sim).
    return {
        trigger: { type: 'unknown' },
        window:  durationSeconds != null ? { type: 'seconds', seconds: durationSeconds } : { type: 'persist' },
    };
}

export function detectSkillType(text) {
    // Scope-only phrases first: they are anchored on the stat's own "… DMG", so
    // where one matches it is the scope, even if the sentence also opens with a
    // trigger list the general map would read instead.
    for (const [re_, type] of SCOPE_ONLY_PHRASE_TO_TYPE) if (re_.test(text)) return type;
    for (const [re_, type] of SKILL_PHRASE_TO_TYPE) if (re_.test(text)) return type;
    return null;
}

/**
 * The skill type of the segment that OWNS the damage, rather than of the whole
 * clause. The game routinely opens a grant sentence with the cast that TRIGGERS
 * it — "After casting Intro Skill Applaud for Me! …, Brant's DMG dealt is
 * increased by 20%" — and `detectSkillType` over the whole clause reads that
 * trigger, shrinking a buff on ALL of Brant's damage down to his Intro Skill.
 * The owner is the last comma-free run before the verb, which is where English
 * puts the subject. Returns null when that run names no category, i.e. when the
 * buff really is unscoped.
 */
export function ownerSkillType(clause, verbRe) {
    const verbAt = String(clause).search(verbRe);
    const before = verbAt > 0 ? clause.slice(0, verbAt) : clause;
    return detectSkillType(before.split(/[,;]/).pop());
}

/**
 * The skill type a STAT PHRASE carries, read from the words right in front of
 * it — "Resonance Liberation DMG Bonus" — rather than from the whole clause.
 *
 * Same trigger-poisoning problem as `ownerSkillType`, in the branch where the
 * stat names its own scope: "Casting Heavy Attack Mercy gives Calcharo 10%
 * Resonance Liberation DMG Bonus" read 'heavy' off the trigger, because
 * SKILL_PHRASE_TO_TYPE is ordered and heavy precedes liberation. Falls back to
 * the whole clause, where the game puts the scope AFTER the stat instead
 * ("a 25% DMG Bonus to all team members' Resonance Liberation").
 */
export function statScopeSkillType(clause, statRe) {
    const match = String(clause).match(statRe);
    if (!match) return detectSkillType(clause);
    const window = clause.slice(Math.max(0, match.index - 40), match.index);
    return detectSkillType(window) ?? detectSkillType(clause);
}

export function detectElement(text) {
    const match = text.match(/\b(Glacio|Fusion|Electro|Aero|Spectro|Havoc)\b/i);
    return match ? ELEMENT_NAME_TO_ID[match[1].toLowerCase()] : null;
}

// Parse a clause like "...increases X by 15%..." → numeric fraction.
// Returns the FIRST percentage found near the effect keyword.
export function pctNear(text, keywordRe) {
    // Find keyword position, then look for the nearest % value after it
    const match = text.match(keywordRe);
    if (!match) return null;
    const after = text.slice(match.index);
    const pctM = after.match(/([\d.]+)\s*%/);
    return pctM ? parseFloat(pctM[1]) / 100 : null;
}

/**
 * The percentage a clause attaches to a STAT NAME, in either of the two word
 * orders the game writes:
 *
 *   forward    "Fusion DMG Bonus is increased by 30%"      (value AFTER)
 *   backward   "All Resonators in the team gain 30% Fusion DMG Bonus"  (BEFORE)
 *
 * `pctNear` only ever looks forward, and backward is the game's COMMONER order
 * for a grant — 41 DMG-Bonus clauses and 10 Amplification clauses roster-wide
 * parsed to nothing for want of it, among them Denia's team-wide +30% Fusion
 * DMG Bonus, the single largest missing buff in the Aemeath benchmark team.
 *
 * Forward wins when both are present, so every clause the old reader handled
 * reads identically. The backward gap is bounded and may contain no digit and
 * no second percent sign, which is what stops it reaching back past a qualifier
 * run ("30% Echo Skill DMG Amplification") into an unrelated earlier number.
 *
 * ONLY for keywords that ARE the stat ("DMG Bonus", "Amplif", "Crit. DMG"). A
 * keyword that is a VERB ("increased by") must stay forward-only — `pctNear` —
 * because the value always follows the verb and whatever precedes it belongs to
 * a different effect in the same sentence.
 */
/**
 * Is this stat the clause's INPUT rather than its grant?
 *
 *   "For every 1% of Crit. Rate over 150%, Augusta gains 2% Crit. DMG increase"
 *
 * The 150% is a THRESHOLD the wielder has to already be past — it is not a buff,
 * and Crit. Rate is what the clause READS. Emitted as a grant it became a live
 * +150% Crit Rate (and +100% on her S2), i.e. a free permanent crit-rate cap
 * for anyone at S2 or above. Caught by reconciling against the game's own buff
 * table, which lists no such modifier; nothing in the kit text could have
 * distinguished it, because the number is really there in the sentence.
 */
export function isThresholdInput(text, keywordSource) {
    return new RegExp(String.raw`for\s+every\s+[\d.]+\s*%\s+of\s+[^,.]{0,30}?${keywordSource}`, 'i')
        .test(String(text));
}

export function pctFor(text, keywordRe) {
    const match = String(text).match(keywordRe);
    if (!match) return null;
    const after = text.slice(match.index + match[0].length);
    const backward = /([\d.]+)\s*%([^%\d]{0,40})$/.exec(text.slice(0, match.index));
    // Forward only when a LINKING VERB introduces the value ("… DMG Bonus is
    // increased by 30%"). Without one, the next percentage in the sentence
    // belongs to a DIFFERENT effect — Changli's "gives 20% Fusion DMG Bonus and
    // ignores 15% of the target's DEF" was reading the DEF-ignore as the bonus,
    // and the game files those as two separate buffs (1205301002 elementBonus
    // 0.20, 1205301003 attribute 10 at -0.15) which is what proves it.
    // `of` counts as a link: the game states a FIXED value that way ("fixed
    // Crit. DMG of 275%"), and reading that one backwards picks up the Crit.
    // Rate stated earlier in the same sentence. "fixed at" is the same statement
    // in Hsin's S6 ("Crit. Rate fixed at 80% and Crit. DMG fixed at 230%").
    const linked = /^\s*(?:of\s+\w+\s+)?(?:is\s+|are\s+)?(?:increased\s+|raised\s+|boosted\s+)?(?:by|to|of)\b/i.test(after)
        || /^\s*fixed\s+at\b/i.test(after);
    if (!linked && backward) return parseFloat(backward[1]) / 100;
    // Skipping any "up to N%" — that is the CEILING of a per-stack value, never
    // the value. Sigrika S6's "…15% DMG Amplification, up to 60%" otherwise
    // reads 60% per stack, i.e. the whole cap on the first stack.
    //
    // "instead of N%" is skipped for the MIRROR reason: it names the value the
    // clause REPLACES, so it is the one number in the sentence that is
    // certainly not the grant. Both roster sentences using it are chain nodes
    // restating an earlier value, and they need opposite halves of this loop —
    // Phoebe's "increases DMG Multiplier by 480% instead of 255%" grants the
    // 480 (unprefixed, so it still wins on the first iteration), while Luuk
    // Herssen's "increases the DMG Amplification up to 60% instead of 30%" has
    // EVERY number behind a cap word and therefore grants nothing at all.
    // Reading its 30% shipped an unconditional, always-on +30% amplify across
    // his whole kit at S2+ — measured x1.3000 on every hit he lands.
    for (const found of after.matchAll(/(up\s+to\s+|instead\s+of\s+)?([\d.]+)\s*%/gi)) {
        if (!found[1]) return parseFloat(found[2]) / 100;
    }
    return backward ? parseFloat(backward[1]) / 100 : null;
}

// A NEGATIVE STATUS's damage does not crit. It runs on its own formula
// (src/core/enemy-status.js) which has no crit term at all, and no amount of
// Crit Rate on the wielder gives it one. A kit may grant it explicitly — and
// when it does, the numbers are FIXED, replacing the wielder's crit rather
// than adding to it:
//
//   "Aemeath's Tune Rupture DMG can critically hit, with a fixed Crit. Rate of
//    80%, and fixed Crit. DMG of 275%."   (S6, once per Resonance Mode)
//
// Read as ordinary critRate/critDmg those put +80%/+275% on every hit she
// landed and pushed the build past the Crit Rate cap, which is exactly
// backwards. Recognised from the shared status vocabulary (STATUS_KEYS) rather
// than a per-character rule, so any kit using the game's standard phrasing
// lands on the affliction lane automatically.
// Element name -> elementId, the same 1..6 ordering the dataset uses.
const ELEMENT_IDS = Object.freeze({ glacio: 1, fusion: 2, electro: 3, aero: 4, spectro: 5, havoc: 6 });

const CRITS_EXPLICITLY_RE = /can\s+(?:critically\s+hit|be\s+critical)/i;
const STATUS_DMG_RES = STATUS_KEYS.map(key => new RegExp(`${statusSpaceForm(key)}\\s+DMG`, 'i'));

function afflictionCritClause(clause) {
    return CRITS_EXPLICITLY_RE.test(clause) && STATUS_DMG_RES.some(pattern => pattern.test(clause));
}

// "Targets take 40% more Resonance Liberation DMG from Aemeath." — the same
// DMG-amplification bucket as an `amplify` clause, phrased from the TARGET's
// side, which is why a branch keyed on the word "amplif" never saw it. Six such
// clauses exist roster-wide and all six parsed to nothing.
//
// SCOPE comes from the actor named after "from": the clause only covers that
// actor's damage. Emitted when it names the resonator herself, or names nobody
// (then it is her own damage by context). A clause crediting only a summon or an
// alternate form — Cartethyia's "The targets take 40% more DMG from Fleurdelys"
// — is SKIPPED rather than spread across all her damage, which would overstate
// every hit she lands outside that form. Stack-gated variants still resolve OFF
// on their own, via the stack-presence rule in classifyCondition.
const DMG_TAKEN_RE = /\btakes?\s+(?:an\s+additional\s+)?([\d.]+)\s*%\s*more\s+([^.]*?)\bDMG\b/i;
const DMG_TAKEN_ACTOR_RE = /\bDMG\s+from\s+([^.,;]+)/i;

export function dmgTakenEffect(clause, resonatorName) {
    const match = clause.match(DMG_TAKEN_RE);
    if (!match) return null;
    const actor = clause.match(DMG_TAKEN_ACTOR_RE)?.[1] ?? null;
    if (actor && resonatorName && !actor.toLowerCase().includes(resonatorName.toLowerCase())) return null;
    const value = parseFloat(match[1]) / 100;
    if (!(value > 0) || value >= 3) return null;
    const scope = match[2];
    return { stat: 'amplify', value, element: detectElement(scope), skillType: detectSkillType(scope) };
}

/**
 * Split a description into the clauses the parser reads one at a time.
 *
 * A clause is the unit this file scopes element / skill type / condition
 * detection to, so anything asking "did this clause parse?" — the coverage
 * guardrail in tests/effect-coverage.test.mjs — has to cut the text the same
 * way. Splitting on a bare `.` outside here reported 20 phantom gaps: it severed
 * "Crit. DMG is increased by 30%" into "Crit." plus a subjectless fragment and
 * then found no effect for the fragment. The split point also allows an
 * optional closing quote between the punctuation and the whitespace — see the
 * comment inline below.
 */
export function splitClauses(desc) {
    // Protect abbreviation periods ("Crit.", "ResO.", etc.) from being treated
    // as sentence boundaries by temporarily masking them.
    const masked = String(desc ?? '')
        .replace(/Crit\./gi, 'Crit\u0001')
        .replace(/Max\./gi, 'Max\u0001')
        .replace(/Res\./gi, 'Res\u0001');
    // A sentence-ending period is regularly followed by a closing quote mark
    // before the whitespace ("…fixed DMG Multiplier." At 2 stacks…") — the
    // split point must allow one, or the quoted sentence fuses onto the next.
    // That silently merged Hiyuki S6.2's "Crit. DMG is increased by 40%" onto
    // the unrelated Glacio Bite scope-change sentence before it, and the
    // merged clause then matched a SECOND, spurious pattern ("…DMG Multiplier"
    // + "increased", read from the fused text) alongside the correct
    // `critDmg` reading — a real +40% DMG multiplier on top of the intended
    // Crit. DMG bonus. Roster-wide this pattern is rare (checked every chain,
    // inherent and skill-node description: 3 of 632 total), so the fix is
    // narrow by measurement, not by assumption.
    return masked.split(/(?<=[.;]"?)\s+|\n+/)
        .map(clause => clause.replace(/\u0001/g, '.').trim())
        .filter(Boolean);
}

/**
 * Parse structured buff effects from a chain/inherent description.
 * @param {string} desc   — param-substituted, tag-stripped description text
 * @param {string} resonatorName — for actor-scoped clauses (dmgTakenEffect)
 * @returns {Array<object>} effects (may be empty)
 */
export function parseEffectsFromDesc(desc, resonatorName = null) {
    if (!desc) return [];
    const effects = [];
    const clauses = splitClauses(desc);

    // Stack cap and gain trigger are description-scoped, not clause-scoped —
    // see descStackCap/descStackGain. A clause that states its own cap still
    // wins; these only fill in what the value clause never carried.
    const descCap  = descStackCap(clauses);
    const descGain = descStackGain(clauses);
    // The `## Heading` a skill node's section opens with (splitClauses keeps it
    // as its own clause). Chain and inherent descriptions have none.
    let heading = null;

    for (const clause of clauses) {
        const headingMatch = clause.match(/^##\s+(.+)$/);
        if (headingMatch) { heading = headingMatch[1].trim(); continue; }
        const elem      = detectElement(clause);
        const skillType = detectSkillType(clause);
        const condKind  = classifyCondition(clause);
        const structuralTrigger = condKind === 'structural' ? extractStructuralTrigger(clause) : null;
        const defaultAssume = defaultAssumeFor(condKind);

        // Helper: attach the full condition metadata to every emitted effect.
        //   conditionKind   — unconditional | structural | duration | situational | other
        //   structuralTrigger — for the team sim auto-resolver (afterCast / inState)
        //   defaultAssume   — build-page "assume active" default (unconditional always true)
        // Detect per-stack patterns (P10-3): emit stackable metadata so the UI
        // can show a stepper instead of a checkbox and the resolver can scale.
        const oneBreath = STACKING_CAP_RE.test(clause) && !STACK_GAIN_RE.test(clause);
        const gaugeStack = namedGaugeStack(clause, desc, heading, oneBreath);
        const isPerStack = COND_STACK_RE.test(clause) || oneBreath || gaugeStack != null;
        const maxStacksMatch = isPerStack ? clause.match(MAX_STACKS_RE) : null;

        // Unified trigger × window (P11 §A) — additive alongside the legacy fields.
        const durationSeconds = extractDurationSeconds(clause);
        const { trigger, window } = deriveTriggerWindow(condKind, structuralTrigger, clause, durationSeconds);
        // A stackable effect accrues a stack each time its stacking trigger
        // fires. In the common case that is the effect's own trigger; failing
        // that, the description's granting clause (descStackGain); failing both,
        // unknown — the resolver then reports the count as underivable rather
        // than silently picking one.
        const ownStackTrigger = trigger.type === 'castMatch' || trigger.type === 'stateEnter' ? trigger : null;
        // A named resource wins over the cast trigger: the count IS the gauge,
        // and the clause states which one. Nothing else can answer it — the
        // effect's own castMatch trigger would count casts, not cores.
        const stackTrigger = !isPerStack ? undefined
            : gaugeStack ?? ownStackTrigger ?? (descGain
                ? { type: 'castMatch', skillType: descGain.skillType, phrase: null }
                : { type: 'unknown' });
        // How long ONE stack lives, so the sim can decay a stack count instead
        // of treating every past cast as still standing. Stated on whichever
        // clause carries it — the granting one ("lasting for 7s") or the value
        // one ("stacking up to 2 time(s) and lasting for 20s").
        const stackSeconds = isPerStack ? (durationSeconds ?? descGain?.seconds ?? null) : null;

        // The stored `condition` is truncated for DISPLAY, and the recipient
        // phrase is usually the LAST thing a grant sentence says — so deciding
        // team-wideness from it downstream silently mis-scoped 5 effects to
        // self-only, including two of Verina's. Decide it HERE, where the whole
        // clause is still in hand, and store the answer.
        const recipient = recipientFieldsOf(clause);
        const push = (effect) => effects.push({
            ...effect,
            teamWide:        isTeamWideBuff(clause),
            ...recipient,
            condition:       clause.trim().slice(0, 120),
            conditionKind:   condKind,
            structuralTrigger,
            defaultAssume,
            // Back-compat: `defaultActive` retained == "applies with no user action".
            // Unconditional effects are always active; conditional effects follow
            // their assume-default. Consumers that predate conditionKind still work.
            defaultActive:   condKind === 'unconditional' ? true : defaultAssume,
            // P11 §A unified taxonomy (additive; step-aware resolver reads these).
            trigger,
            window,
            ...(durationSeconds != null ? { durationSeconds } : {}),
            // Stackable metadata: only present when per-stack patterns are detected.
            ...(isPerStack ? {
                stackable: true,
                perStack:  effect.value,
                // A percentage CEILING implies a count when it divides exactly —
                // "up to 60%" at 1.5% per point is 40, which is Afterflame's own
                // cap, so the kit states the same limit twice. Last, after the
                // explicit "up to N times" and the description's own cap.
                //
                // ONLY FOR A RESOURCE SHAPE, and exact division is NOT enough on
                // its own: the ceiling has to bound the SAME accumulation the
                // per-unit value multiplies. Jingran's "For every 1000 points of
                // Max HP … 0.05% …, up to 2.5% FOR EACH STACK of [Fortune in
                // Disguise]" divides to a tidy 50, and 50 is not a stack count at
                // all — it is how many 1000-HP units fit under a PER-STACK
                // ceiling. Measured: the unrestricted version set his cap to 50.
                // When the counted thing is the gauge the clause itself names,
                // the two quantities are the same one and the division holds.
                maxStacks: maxStacksMatch ? parseInt(maxStacksMatch[1], 10)
                    : descCap ?? (gaugeStack
                        ? ceilingStacks(clause, effect.value) : null),
                stackTrigger,
                ...(stackSeconds != null ? { stackSeconds } : {}),
            } : {}),
        });

        // Which crit LANE this clause is talking about — the wielder's own
        // stats, or a negative status's separate damage formula (see below).
        const critLane = afflictionCritClause(clause);
        // — Crit Rate —
        if (/Crit\.?\s*Rate/i.test(clause) && !isThresholdInput(clause, String.raw`Crit\.?\s*Rate`)) {
            const value = pctFor(clause, /Crit\.?\s*Rate/i);
            if (value != null && value > 0 && value < 2) {
                push({ stat: critLane ? 'afflictionCritRate' : 'critRate', value: value, element: null, skillType: null });
            }
        }
        // — Crit DMG —
        // Bounded at 10 since 2026-08-07. Three clauses state 500% (Hiyuki S6,
        // Suisui S6, Shorekeeper S6) and the bound used to hold them out, because
        // an unscoped +500% Crit. DMG lands on every hit its wielder throws and
        // nothing could scope them: their kit names share no token with their
        // keys ("Foreclaiming: Inward Vision" → `liberation_inward_vision`).
        // The game states the scope directly — ExtraEffectRequirements type 1, an
        // explicit skill-id list — so buff-facts.mjs now fills it in and the
        // number is safe to read. `needsScope` keeps the safety net: a clause this
        // size that still resolves to no skills is dropped rather than applied.
        if (/Crit\.?\s*DMG/i.test(clause) && !isThresholdInput(clause, String.raw`Crit\.?\s*DMG`)) {
            const value = pctFor(clause, /Crit\.?\s*DMG/i);   // "gain 300% Crit. DMG increase"
            if (value != null && value > 0 && value < 10) {
                push({ stat: critLane ? 'afflictionCritDmg' : 'critDmg', value: value, element: null, skillType: null,
                    // Above the ordinary bound the effect is only safe scoped.
                    ...(value >= 5 ? { needsScope: true } : {}) });
            }
        }
        // — ALL-ATTRIBUTE DMG Bonus (e.g. "gain 20% All-Attribute DMG Bonus for 30s") —
        // The game's phrase for a bonus scoped to NOTHING: every element, every
        // skill type. It has to be tested BEFORE the two scoped branches and to
        // exclude them, because the sentence that grants it usually also names
        // the casts that trigger it ("When casting … Resonance Skill Seraphic
        // Duet, Resonators in the team gain 20% All-Attribute DMG Bonus"), and
        // `detectSkillType` reads 'skill' out of that trigger list — which would
        // shrink a bonus on EVERYTHING down to one category. Aemeath S4, Chisa,
        // Galbrena, Rebecca and Lucy all state it; none of them parsed at all
        // before, because neither scoped branch matches an unscoped bonus.
        const allAttribute = /(?:All[-\s]?)?Attribute\s+DMG\s*Bonus/i.test(clause);
        if (allAttribute) {
            const value = pctFor(clause, /(?:All[-\s]?)?Attribute\s+DMG\s*Bonus/i)
                ?? pctNear(clause, /gains?|increased?/i);
            if (value != null && value > 0 && value < 3) push({ stat: 'dmgBonus', value: value, element: null, skillType: null });
        }
        // — Element-specific DMG Bonus (e.g. "Glacio DMG Bonus by 15%") —
        else if (elem != null && /DMG\s*Bonus/i.test(clause)) {
            const value = pctFor(clause, /DMG\s*Bonus/i);
            if (value != null && value > 0 && value < 3) push({ stat: 'elementBonus', value: value, element: elem, skillType: null });
        }
        // — Skill-type DMG Bonus (e.g. "Resonance Skill DMG Bonus is increased by 30%") —
        else if (skillType != null && /DMG\s*Bonus/i.test(clause)) {
            const value = pctFor(clause, /DMG\s*Bonus/i);
            const scoped = statScopeSkillType(clause, /DMG\s*Bonus/i);
            if (value != null && value > 0 && value < 3) push({ stat: 'skillTypeBonus', value: value, element: null, skillType: scoped });
        }
        // — DMG Multiplier increase (e.g. "DMG Multiplier of Fatal Finale is increased by 126%") —
        // Must explicitly mention "DMG Multiplier" — excludes "Healing multiplier"
        // and Changli S5's bare "Flaming Sacrifice's Multiplier", which the
        // DMG-increase branch below reads from the same sentence's second half.
        //
        // The value is read off the STAT NAME rather than the verb, because the
        // game writes this one in every order there is: "…of X increases by 100%"
        // (Lupa), "Increase the DMG Multiplier of X by 42%" (Shorekeeper), and
        // "gain 600% DMG Multiplier increase" (Qiuyuan) — the last of which no
        // forward reader can see. `increased to` is excluded: that is a SET to an
        // absolute value (Camellya S6), not an increment this bucket can hold.
        // "equal to 8% of the skill's DMG Multiplier" is a FRACTION OF a
        // multiplier — Xiangli Yao S1's six extra instances, each worth 8% of the
        // parent skill — not an 8% increase to one. Read as an increase it became
        // a permanent +8% on every Resonance Skill he casts.
        const multiplierFraction = /[\d.]+\s*%\s+of\s+[^.]{0,30}?DMG\s*Multiplier/i.test(clause);
        const multiplierIncrease = /DMG\s*Multiplier/i.test(clause)
            && /increas(?:e|es|ed|ing)|gains?\b|additional|provides?\b/i.test(clause)
            && !/increased?\s+to\b/i.test(clause)
            && !multiplierFraction;
        if (multiplierIncrease) {
            const value = pctFor(clause, /DMG\s*Multiplier/i);
            if (value != null && value > 0) push({ stat: 'multiplierUp', value: value, element: null, skillType: detectSkillType(clause) });
        }
        // — "The DMG of X is increased by N%" (the same bucket, without the word
        //   "Multiplier") —
        // 29 clauses roster-wide state a damage increase this way and NONE of
        // them parsed: no "DMG Bonus", no "Amplif", no "DMG Multiplier", so every
        // branch above skips them. It IS a multiplier increase — the game raises
        // the skill's own rate — so it lands in `multiplierUp` next to its
        // better-worded twin and inherits that bucket's name binding.
        //
        // Four exclusions, each a clause that says "increased by N%" about
        // something this bucket must not hold:
        //   - "by 20% of Yuanwu's DEF"  — a stat-scaled FLAT add, not a rate
        //   - "DMG taken by targets"    — the target's side (dmgTakenEffect's)
        //   - "increased to"            — a SET, as above
        //   - a clause one of the branches above already read
        const dmgIncrease = /(?:DMG|damage)[^.]{0,90}?\b(?:is\s+)?(?:additionally\s+)?increased\s+by\s+[\d.]+\s*%/i;
        const alreadyRead = /DMG\s*Bonus|amplif|DMG\s*Multiplier|Crit\.?\s*(?:Rate|DMG)/i.test(clause);
        if (!alreadyRead && dmgIncrease.test(clause)
            && !/increased\s+by\s+[\d.]+\s*%\s+of\s+/i.test(clause)
            && !/DMG\s+taken\b|\btaken\s+by\b/i.test(clause)
            && !/increased?\s+to\b/i.test(clause)) {
            const value = pctNear(clause, /increased\s+by/i);
            // "Danjin's damage dealt … is increased": everything she deals, which
            // is the additive DMG Bonus (attribute 15), not one skill's rate.
            const everythingDealt = new RegExp(`${resonatorName}['’]s\\s+(?:DMG|damage)\\s+dealt\\b`, 'i').test(clause);
            if (value != null && value > 0 && value < 10) {
                push(everythingDealt ? { stat: 'dmgBonus', value, element: null, skillType: null } : { stat: 'multiplierUp', value: value, element: null,
                    skillType: ownerSkillType(clause, /\bincreased\s+by/i) });
            }
        }
        // — ATK% buff (e.g. "ATK is increased by 10%") —
        if (/\bATK\b.*(?:increased?|by)/i.test(clause) && !/DMG/i.test(clause.split(/\bATK\b/)[0] ?? '')) {
            const value = pctFor(clause, /ATK/i);
            if (value != null && value > 0 && value < 2) push({ stat: 'atkRatio', value: value, element: null, skillType: null });
        }
        // — DMG taken (the target's side of the amplify bucket) —
        const taken = dmgTakenEffect(clause, resonatorName);
        if (taken) push(taken);
        // — Amplify / Deepen (DMG taken/dealt amplified) —
        // Read in order of specificity. The bare "by" is a last resort and was
        // reading the WRONG number wherever a clause states two effects at once:
        // Aemeath S3's "Crit. DMG is increased by 60%, and … Finale DMG is now
        // Amplified by 25%" gave the amplify 60% — the crit's value — because
        // "by" matches the earlier phrase first.
        if (/amplif/i.test(clause)) {
            const value = pctNear(clause, /amplif\w*\s+(?:to|by)/i)
                ?? pctFor(clause, /Amplif/i)
                ?? pctNear(clause, /by/i);
            if (value != null && value > 0 && value < 3) push({ stat: 'amplify', value: value, element: elem, skillType });
        }
        // — "X deals N% more DMG" (the DEALER's side of the amplify bucket) —
        // The mirror of dmgTakenEffect's "Targets take N% more DMG from X",
        // which is the same mechanic phrased from the target's side. Eight
        // clauses roster-wide state it and NONE of them parsed at all: no
        // "amplif" for the amplify branch, no "DMG Bonus" for the bonus ones.
        // Six name their own skills and are scoped by skill-scope.mjs; the two
        // that do not are Luuk Herssen's, and his S4 is the only team-wide
        // effect any Tune Break grants.
        const dealsMore = /deals?\s+([\d.]+)%\s+more\s+DMG/i.exec(clause);
        if (dealsMore) {
            const value = parseFloat(dealsMore[1]) / 100;
            // Bounded looser than the other amplify branch on purpose: Mornye's
            // S6 states 400%, and it is stated, not inferred.
            // `needsScope` is stripped by skill-scope.mjs, which DROPS the effect
            // unless the clause either names the skills it applies to or grants to
            // the whole team. Both unscoped survivors would otherwise be
            // catastrophic: this phrasing carries its condition in prose the clause
            // classifier does not read ("to targets whose HP is below 50%"), so
            // Chixia's +40% and Mornye's +400% would land on every hit, always.
            if (value > 0 && value < 5) {
                push({ stat: 'amplify', value, element: elem, skillType, needsScope: true });
            }
        }
        // — "increases the DMG of X by N%" (the TARGET form of the same bucket) —
        // The third phrasing of a DMG increase, and it parsed to NOTHING: no
        // "amplif", no "DMG Bonus", and not the "deals N% more DMG" shape above.
        // Three clauses roster-wide state it and all three were unread, the
        // largest being Xiangli Yao S3's +63% on four named Resonance Skill moves
        // — whose node held zero effects while the game's own ConfigDB already
        // filed both its bucket (`additive`) and its exact four-key scope under
        // the value 0.63, one of the orphaned scopes nothing joined.
        //
        // `dmgBonus` is the DEFAULT, not a reading of the sentence: which bucket a
        // value lands in is not recoverable from wording, so buff-facts.mjs — which
        // runs BEFORE bindSkillScopes — corrects it from the game's own tables and
        // supplies the scope at the same time. `needsScope` then makes the binder
        // the last gate: an unscoped, always-on DMG bonus is inflation, and these
        // clauses carry their conditions in prose the classifier does not read.
        //
        // "the DMG Multiplier of X" cannot reach here — `the DMG of` requires DMG
        // and `of` to be adjacent — which keeps the multiplierUp lane separate.
        const increasesDmgOf = /increases?\s+the\s+DMG\s+of\s+[^.]{3,200}?\s+by\s+([\d.]+)\s*%/i.exec(clause);
        if (increasesDmgOf) {
            const value = parseFloat(increasesDmgOf[1]) / 100;
            if (value > 0 && value < 5) {
                push({ stat: 'dmgBonus', value, element: null, skillType, needsScope: true });
            }
        }
        // — DEF ignore / RES shred (TARGET-side, per hit) —
        // "Qiuyuan now ignores 15% of the target's DEF when dealing damage."
        // "Ignore 10% of the target's Havoc RES when dealing damage."
        //
        // These reach the formula through `context.defIgnore` / `context.resReduce`
        // and, until now, only GEAR produced them (external-buffs.js targetMods)
        // plus one curated kit entry. A resonator's OWN kit clause was parsed by
        // nothing at all: 12 of them exist across 9 resonators and every one was
        // missing damage, up to Ciaccona S4's 45% (x1.29 at level 90 vs 90).
        //
        // Emitting them as ordinary effects buys the whole existing pipeline —
        // conditional gating (a triggered clause resolves OFF by itself), stack
        // scaling, chain gating, and above all skill-name SCOPING via
        // skill-scope.mjs, which binds every stat. That scoping is why this is
        // not a curated table: Lupa's clause names three skills and two of her
        // Liberation keys are generically named, so hand-picking them would have
        // been a guess where the binder is exact.
        //
        // A RES shred names the ELEMENT whose resistance it removes, and the game
        // writes it in both orders ("ignore 15% Fusion RES", "ignore 3% of the
        // target's Fusion RES"), so the element is read from the clause itself
        // rather than from detectElement's broader scope.
        const ignores = /ignores?\s+([\d.]+)\s*%\s*(?:of\s+)?(?:the\s+)?(?:targets?['’]?s?\s+)?(?:(Glacio|Fusion|Electro|Aero|Spectro|Havoc)\s+)?(DEF|RES)\b/i
            .exec(clause);
        if (ignores) {
            const value = parseFloat(ignores[1]) / 100;
            const shredElement = ignores[2] ? ELEMENT_IDS[ignores[2].toLowerCase()] ?? null : null;
            if (value > 0 && value < 1) {
                // `needsScope` for the same reason the "deals N% more DMG"
                // branch carries it: unscoped and always-on, a DEF ignore is
                // pure inflation, and these clauses hide their conditions in
                // prose the classifier does not read. Half of them NAME the
                // skills they cover ("Energized Pounce and Energized Rebound
                // ignore 20%"), so skill-scope.mjs binds those and DROPS the
                // rest — leaving the understatement that exists today rather
                // than replacing it with an overstatement.
                push(ignores[3].toUpperCase() === 'DEF'
                    ? { stat: 'defIgnore', value, element: null, skillType, needsScope: true }
                    : { stat: 'resReduce', value, element: shredElement, skillType, needsScope: true });
            }
        }

        // — Energy Regen, unconditional only (Mornye's inherent, Rover: Spectro S3) —
        const ownEnergyRegen = /^[^,]+['’]s Energy Regen is increased by ([\d.]+)%\.?$/i.exec(clause);
        if (ownEnergyRegen) push({ stat: 'energyRegen', value: parseFloat(ownEnergyRegen[1]) / 100, element: null, skillType: null });

        // — Healing Bonus —
        if (/Healing\s*Bonus/i.test(clause)) {
            const value = pctFor(clause, /Healing\s*Bonus/i);
            if (value != null && value > 0 && value < 2) push({ stat: 'healingBonus', value: value, element: null, skillType: null });
        }
    }

    return effects;
}

// =============================================================================
// Resonance Mode tagging + effect-overrides merge (post-pass)
// docs/history/archive/RESONANCE-MODE-SPEC.md §2/§3 + docs/history/archive/PRE-P12-DATA-QUALITY.md §3. Runs after every
// resonator is projected.
// =============================================================================

// Tag effects whose condition text names one of this resonator's modes with a
// build-level `mode` gate. A mode-as-state misparse collapses into a clean
// modeMatch (active whenever in that mode); a real timed/cast window is kept so
// the mode composes with it (docs/history/archive/RESONANCE-MODE-SPEC.md §3).
export function tagModeGatedEffects(resonator, modes) {
    const tag = (effects) => {
        for (const effect of effects ?? []) {
            const cond = (effect.condition ?? '').toLowerCase();
            const hit = modes.find(mode => cond.includes(mode.name.toLowerCase()));
            if (!hit) continue;
            effect.mode = hit.key;
            const windowed = effect.trigger?.type === 'castMatch' && effect.window?.type === 'seconds';
            if (!windowed) {
                effect.trigger = { type: 'modeMatch', mode: hit.key };
                effect.window  = { type: 'always' };
            }
        }
    };
    for (const chainNode of resonator.resonanceChain ?? []) tag(chainNode.effects);
    for (const inherent of resonator.inherentSkills ?? []) tag(inherent.effects);
}

// In-game "Resonance Mode - X" branch description for one mode, read directly
// from the resonator's raw extracted-nanoka character JSON (independent of
// whether that resonator's stats were projected from Dimbreath or nanoka —
// Aemeath/Lynae are Dimbreath-projected but still have a nanoka JSON file on
// disk with this flavor text, so we read it directly rather than threading it
// through whichever projection pipeline happened to run).
export function loadModeBranchDescs(resonatorId) {
    const path = resolve(__dirname, '../../data/extracted-nanoka/characters', `${resonatorId}.json`);
    if (!existsSync(path)) return {};
    let nChar;
    try { nChar = JSON.parse(readFileSync(path, 'utf8')); } catch { return {}; }
    const descs = {};
    for (const branch of Object.values(nChar.skill_branches ?? {})) {
        if (!/^Resonance Mode - /.test(branch.name ?? '')) continue;
        const rawDesc    = (branch.desc ?? '').replace(/<[^>]+>/g, '').trim();
        const withParams = substituteParams(rawDesc, branch.param ?? []);
        descs[branch.name] = withParams.replace(/\{[A-Za-z][^}]*\}/g, '').replace(/\s+/g, ' ').trim();
    }
    return descs;
}

/** @param {import('./effect-freeze.mjs').FrozenEffectTable} frozen */
export function applyResonanceModesAndOverrides(frozen) {
    requireFrozenTable(frozen, 'applyResonanceModesAndOverrides');
    const { resonators } = frozen;
    // 1. Project mode pairs + tag mode-gated effects.
    for (const resonator of resonators) {
        const modes = modesForResonator(resonator.id);
        if (modes.length === 0) continue;
        const branchDescs = loadModeBranchDescs(resonator.id);
        for (const mode of modes) {
            const desc = branchDescs[`Resonance Mode - ${mode.name}`];
            if (desc) mode.desc = desc;
        }
        resonator.resonanceModes = modes;
        tagModeGatedEffects(resonator, modes);
    }

    // 2. Surgical per-effect overrides (data/effect-overrides.json).
    let overrides = {};
    const ovPath = resolve(__dirname, '../../data/effect-overrides.json');
    if (existsSync(ovPath)) {
        try { overrides = JSON.parse(readFileSync(ovPath, 'utf8')).overrides ?? {}; }
        catch (error) { process.stderr.write(`  effect-overrides.json parse error: ${error.message}\n`); }
    }
    const overrideResult = applyEffectOverrides(frozen, overrides);
    const modeCount = resonators.filter(resonator => resonator.resonanceModes).length;
    process.stderr.write(`  resonance modes: ${modeCount} resonators; overrides: ${overrideResult.patched} patched, ${overrideResult.suppressed} suppressed (tombstoned)${overrideResult.bad ? `, ${overrideResult.bad} BAD` : ''}\n`);
}

// =============================================================================
// Resonator role tags — the game's own in-game "role label" system, read
// directly from raw nanoka character JSON (`tag`), same discipline as
// loadModeBranchDescs above: no text-parsing, just reading an authoritative
// field. Each resonator carries 1-6 tags; icon paths group them into stable
// game-native buckets (RoleLabelA = core role, B = damage focus, C = utility,
// D = team amplification, E = negative-status specialist, G/H/I = Tune Break
// + misc). `category` below curates that grouping from the tags' own NAME
// text (classification of already-clean in-game labels, not kit prose).
// =============================================================================

export const ROLE_TAG_CATEGORY = {
    1: 'primary', 2: 'primary', 3: 'primary',                          // Support and Healer, Main Damage Dealer, Concerto Efficiency
    4: 'damageFocus', 5: 'damageFocus', 6: 'damageFocus', 7: 'damageFocus', 37: 'damageFocus',
    8: 'utility', 9: 'utility', 10: 'utility', 11: 'utility', 12: 'utility', 30: 'utility',
    13: 'amplify', 14: 'amplify', 15: 'amplify', 16: 'amplify', 17: 'amplify', 18: 'amplify',
    19: 'amplify', 20: 'amplify', 21: 'amplify', 22: 'amplify', 23: 'amplify', 31: 'amplify', 32: 'amplify',
    24: 'negativeStatus', 25: 'negativeStatus', 26: 'negativeStatus', 27: 'negativeStatus', 28: 'negativeStatus', 29: 'negativeStatus',
    33: 'tuneBreak', 34: 'tuneBreak', 35: 'tuneBreak', 36: 'tuneBreak',
    38: 'hackResponse',                                                // Hack Response (collab: Rebecca, Lucy)
    39: 'unison',                                                      // Unison (3.7)
};

export function loadCharacterTags(resonatorId) {
    const path = resolve(__dirname, '../../data/extracted-nanoka/characters', `${resonatorId}.json`);
    if (!existsSync(path)) return {};
    try { return JSON.parse(readFileSync(path, 'utf8')).tag ?? {}; }
    catch { return {}; }
}

// Projects `resonator.roles` from raw tag data and returns the deduped
// catalogue (one entry per distinct role id across the whole roster) for the
// dataset's top-level `roles` array.
export function applyResonatorRoles(resonators) {
    const catalogue = new Map();
    let uncategorized = 0;
    for (const resonator of resonators) {
        const raw = loadCharacterTags(resonator.id);
        resonator.roles = Object.keys(raw)
            .map(Number)
            .filter(id => {
                if (!raw[id]?.name) return false;
                if (!ROLE_TAG_CATEGORY[id]) { uncategorized++; return false; }
                return true;
            })
            .sort((idA, idB) => idA - idB)
            .map(id => {
                const entry = raw[id];
                const role = { id, name: entry.name, desc: entry.desc ?? '', color: entry.color ?? '', category: ROLE_TAG_CATEGORY[id] };
                if (!catalogue.has(id)) catalogue.set(id, role);
                return role;
            });
    }
    if (uncategorized) process.stderr.write(`  WARNING: ${uncategorized} role-tag instance(s) found with no ROLE_TAG_CATEGORY entry — add them to preprocess.mjs\n`);
    return [...catalogue.values()].sort((entryA, entryB) => entryA.id - entryB.id);
}
