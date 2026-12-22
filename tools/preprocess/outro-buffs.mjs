/**
 * What the sim credits of each Outro's grants, read from `data/outro-buffs.json`
 * (tools/extract/extract_outro_buffs.py, the #97 join). Replaces the regex over
 * the Outro description, which dropped Brant's and Cantarella's second grant,
 * took a heal's duration for the amplify's, stored Rebecca's per-stack value as
 * the whole grant, and missed Aemeath's, Cartethyia's and Shorekeeper's grants.
 *
 * Output per resonator, the shape team-sim reads:
 *   outroBuffs:        [{ scope: {type:'element', elementId|null} | {type:'skillType', skillType},
 *                         value, duration, maxStacks?, mode?, recipientRole?,
 *                         teamWide?, excludesGiver? }]
 *   outroBuffRefusals: [{ label, kind, value, duration, reason, buffId }]  read, not credited
 *                      (kind: 'amplify' on the holder's hits, 'targetAmplify' on the
 *                      enemy, 'attribute' a stat or resource)
 *   outroBuffReason:   why an Outro has neither (it grants nothing the tables state)
 *
 * WHAT IS CREDITED. An amplify (ExtraEffect 37) on the hits of its holder, whose
 * scope maps to a sim category and whose gates the sim can honour or treats as
 * satisfied. Every other grant is refused with a reason code, never widened.
 *
 * WHO RECEIVES IT (#91). A grant reaches the incoming member, unless its row
 * shares it with the team (`FormationPolicy` 1 or 5, CLAUDE.md, "`FormationPolicy`
 * is an ENUM, and two values mean team-wide") and no holder tag ends a copy:
 * `keptOnlyWithTags` (Rebecca's, kept only on the field) keeps it the incoming
 * member's, and an `ignoredOnHolders` tag the giver's own kit grants drops only
 * the giver's copy (`excludesGiver`: Aemeath's "except Aemeath"). An ignored tag
 * the giver does not grant is a condition the sim cannot name, so that grant is
 * not widened.
 *
 * The firing conditions the Outro lane has always credited as an UPPER BOUND are
 * still credited: a gate on the ENEMY's state (Hiyuki's Glacio Chafe, Zani's
 * Heliacal Ember, Cartethyia's negative statuses) and a grant behind a trigger
 * (Rover: Electro's Electro Core, Lucy's Hack - Shifting, Yangyang: Xuanling's
 * Havoc Bane). #126 defaults them off with a reason code; until then they are
 * credited to every recipient above for the grant's whole duration.
 * // Simplification (CLAUDE.md, "Effects exact, timing within budget"): an
 * // enemy-state or trigger-gated Outro grant is live for its whole duration.
 * // Cost: unmeasured.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RESONANCE_MODE_TAGS, modeKey } from '../resonance-modes.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// The game's damage-type tag (`skill.damage[*].type`, ExtraEffect requirement 12).
const SKILL_TYPE_BY_DAMAGE_TYPE = Object.freeze({
    0: 'basic', 1: 'heavy', 2: 'liberation', 3: 'intro', 4: 'skill', 5: 'echo', 7: 'outro',
});
// Requirement 14's RequireTargetType: 0 the holder, 1 the target. Hypothesis,
// unverified beyond the roster's cases: Denia's and Aemeath's own counters are 0,
// Hiyuki's Glacio Chafe (10011000) and Zani's Heliacal Ember are 1.
const STACK_GATE_ON_HOLDER = 0;
// "On field": the incoming member IS the active Resonator when the grant lands.
const ON_FIELD_TAG = '行为状态.逻辑状态.前台';
// A receiver tag the sim has a concept for. Hypothesis, unverified: the tag on
// Suoming's 25% Resonance Skill row is Unison Boon, which her Outro sentence
// names ("While having Unison Boon, they also gain 25% …"), and the Unison role
// tag marks the resonators who can hold it.
const RECIPIENT_ROLE_BY_TAG = Object.freeze({ '角色.Common.c12d1817.c6472d76': 'unison' });
const TEAM_FORMATION_POLICIES = new Set([1, 5]);

/** data/outro-buffs.json — required: without it every Outro would silently grant nothing. */
export function loadOutroBuffs(path = resolve(__dirname, '../../data/outro-buffs.json')) {
    return JSON.parse(readFileSync(path, 'utf8'));
}

function scopeOf(scope) {
    const { elementTypes, damageTypes, damageSubTypes } = scope ?? {};
    if (damageSubTypes) return null;
    if (elementTypes && damageTypes) return null;
    if (elementTypes) return elementTypes.length === 1 ? { type: 'element', elementId: elementTypes[0] } : null;
    if (damageTypes) {
        const skillType = damageTypes.length === 1 ? SKILL_TYPE_BY_DAMAGE_TYPE[damageTypes[0]] : null;
        return skillType ? { type: 'skillType', skillType } : null;
    }
    return { type: 'element', elementId: null };
}

/** The first route whose tags the sim can honour, as { mode?, recipientRole? }, or null. */
function honouredRoute(grant, resonatorId) {
    const modeTags = RESONANCE_MODE_TAGS[resonatorId] ?? {};
    for (const route of grant.routes) {
        const roles = [];
        const receiverOk = (route.receiverTags ?? []).every(tag => {
            if (tag === ON_FIELD_TAG) return true;
            if (RECIPIENT_ROLE_BY_TAG[tag]) { roles.push(RECIPIENT_ROLE_BY_TAG[tag]); return true; }
            return false;
        });
        const modes = (route.sourceTags ?? []).map(tag => modeTags[tag]);
        if (!receiverOk || modes.some(mode => !mode) || modes.length > 1 || roles.length > 1) continue;
        return { ...(modes.length ? { mode: modeKey(modes[0]) } : {}), ...(roles.length ? { recipientRole: roles[0] } : {}) };
    }
    return null;
}

function refusalReason(grant, resonatorId) {
    if (grant.kind === 'attribute') return 'outroAttributeGrant';
    if (grant.kind !== 'amplify' || !scopeOf(grant.scope)) return 'outroScopeUnmapped';
    const unmodelled = (grant.gates ?? []).some(gate => gate.kind === 'requirement'
        || (gate.kind === 'stack' && gate.targetType === STACK_GATE_ON_HOLDER && gate.minStack > 0));
    if (unmodelled) return 'outroConditionUnmodelled';
    if (!honouredRoute(grant, resonatorId)) return 'outroGateUnmapped';
    return null;
}

/** { teamWide, excludesGiver? } when the row shares the grant with the team, else {}. */
function recipientsOf(grant, ownTags) {
    const ignored = grant.ignoredOnHolders ?? [];
    const shared = TEAM_FORMATION_POLICIES.has(grant.formationPolicy) && !grant.keptOnlyWithTags
        && ignored.every(tag => ownTags.includes(tag));
    if (!shared) return {};
    return { teamWide: true, ...(ignored.length ? { excludesGiver: true } : {}) };
}

function labelOf(grant) {
    const scope = Object.entries(grant.scope ?? {}).map(([key, value]) => `${key} ${JSON.stringify(value)}`);
    return `${grant.kind}${grant.attribute ? ` attribute ${grant.attribute}` : ''}${scope.length ? ` (${scope.join(', ')})` : ''}`;
}

/** { outroBuffs?, outroBuffRefusals?, outroBuffReason? } for one dataset resonator. */
export function outroBuffsFor(outroData, resonatorId) {
    const entry = outroData.resonators[String(resonatorId)];
    if (!entry) return { outroBuffReason: 'outroUnreached' };
    const outroBuffs = [];
    const outroBuffRefusals = [];
    for (const grant of entry.grants) {
        const duration = grant.durationSeconds;
        const reason = refusalReason(grant, resonatorId);
        if (reason) {
            outroBuffRefusals.push({ label: labelOf(grant), kind: grant.kind, value: grant.value, duration, reason, buffId: grant.buffId });
            continue;
        }
        outroBuffs.push({
            scope: scopeOf(grant.scope),
            value: grant.value,
            duration,
            ...(grant.stackLimit > 1 ? { maxStacks: grant.stackLimit } : {}),
            ...honouredRoute(grant, resonatorId),
            ...recipientsOf(grant, entry.ownTags ?? []),
        });
    }
    const out = {};
    if (outroBuffs.length) out.outroBuffs = outroBuffs;
    if (outroBuffRefusals.length) out.outroBuffRefusals = outroBuffRefusals;
    if (!outroBuffs.length && !outroBuffRefusals.length) out.outroBuffReason = 'outroGrantsNone';
    return out;
}
