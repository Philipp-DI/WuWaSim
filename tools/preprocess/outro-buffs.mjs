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
 *                         teamWide?, excludesGiver?, paysOffField?, enemyStatusGate?, inflictGate? }]
 *   outroBuffRefusals: [{ label, kind, value, duration, reason, buffId }]  read, not credited
 *                      (kind: 'amplify' on the holder's hits, 'targetAmplify' on the
 *                      enemy, 'attribute' a stat or resource)
 *   outroBuffReason:   why an Outro has neither (it grants nothing the tables state)
 *   outroHealTicks:    seconds after the Outro at which it heals (Baizhi, Verina, Buling, Suisui)
 *   outroHealGate:     { channel, floors } the gauge each tick needs at the swap (Suisui)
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
 * WHILE THE HOLDER IS OFF THE FIELD (#147). `paysOffField` marks a timed grant whose
 * row neither ends (`keptOnlyWithTags`) nor pauses (`activeOnlyWithTags`) on a tag its
 * holder can lose: Verina's 30s does, Sanhua's 14s (ends) and Cartethyia's 20s
 * (pauses) do not.
 *
 * CONDITIONS (#126, CLAUDE.md, "Conditional effects default OFF"). A grant gated
 * on the ENEMY's state carries `enemyStatusGate`: the statuses, any of which on
 * the target pays it (Hiyuki's stack gate on Glacio Chafe 10011000, Cartethyia's
 * six status tags). A grant reached only through an INFLICT trigger carries
 * `inflictGate`: the statuses, any of which its holder must inflict (Rover:
 * Electro's Electro Core, removed when its holder inflicts one of the six;
 * Yangyang: Xuanling's passive on Havoc Bane). Status ids are read against
 * data/status-damage.json, the system buff that IS each status. A gate on
 * anything else (Zani's Heliacal Ember, Lucy's Hack - Shifting) is refused with
 * a reason code: the sim has no timeline for it.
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
// The two trigger types that fire on APPLYING a status buff (extract_external_buffs.py,
// INFLICT_TRIGGER_TYPES): BuffInstigatorTrigger on applying it, BuffAddFailureTrigger
// on an application that fails (at its stack cap).
const INFLICT_TRIGGER_TYPES = new Set(['BuffInstigatorTrigger', 'BuffAddFailureTrigger']);
// TriggerPreset[0] '0': only the passive's owner fires it; with InstigatorType
// 'Owner' the owner also receives what it adds (extract_external_buffs.py).
const OWNER_FIRES = '0';

/** buff id -> engine status key, from data/status-damage.json (required). */
const STATUSES = JSON.parse(readFileSync(resolve(__dirname, '../../data/status-damage.json'), 'utf8')).statuses;
const STATUS_KEY_BY_BUFF = new Map(Object.entries(STATUSES).map(([key, status]) => [status.buffId, key]));
// A stack gate is a presence gate only when its upper bound is past every stack
// count a status can reach (its table runs past the base cap for cap raises).
const MAX_STATUS_STACKS = Math.max(...Object.values(STATUSES).flatMap(status => Object.keys(status.byStacks).map(Number)));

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

// Requirement 14's / 9's RequireTargetType for the TARGET (see STACK_GATE_ON_HOLDER).
const GATE_ON_TARGET = 1;

/** The statuses one passive trigger fires on, or null when the sim cannot honour
 * it: an inflict by the holder itself, on status buffs the sim tracks, with no
 * further formula. */
function inflictStatusesOf(trigger) {
    if (!INFLICT_TRIGGER_TYPES.has(trigger.type) || trigger.instigatorType !== 'Owner'
        || trigger.preset?.[0] !== OWNER_FIRES || trigger.formula !== 'TRUE') return null;
    const keys = String(trigger.preset[1] ?? '').split('#').filter(Boolean).map(id => STATUS_KEY_BY_BUFF.get(Number(id)));
    return keys.length && keys.every(Boolean) ? keys : null;
}

/** A route's trigger conditions as `inflictGate` statuses ([] when it has none), or
 * null when one cannot be honoured. A removal condition also expires its row when
 * the holder loses a kept-only tag; that expiry pays nothing only when the grant
 * itself is kept on the same tags (Rover: Electro's Electro Core and its 25%,
 * both kept only on the field). */
function inflictGateOf(route, grant) {
    const conditions = route.triggers ?? [];
    if (conditions.length > 1) return null;
    if (!conditions.length) return [];
    const [condition] = conditions;
    if (condition.via === 'removal' && (condition.removalTagRequirements.length
        || !condition.removalTagIgnores.every(tag => (grant.keptOnlyWithTags ?? []).includes(tag)))) return null;
    const statuses = condition.anyOf.map(inflictStatusesOf);
    return statuses.every(Boolean) ? [...new Set(statuses.flat())].sort() : null;
}

/** A route's receiver and source tags, with the mode tags the giver must keep, as
 * { mode?, recipientRole? }, or null when the sim cannot honour them. */
function honouredTags(route, modeTags, giverTags) {
    const roles = [];
    const receiverOk = (route.receiverTags ?? []).every(tag => {
        if (tag === ON_FIELD_TAG) return true;
        if (RECIPIENT_ROLE_BY_TAG[tag]) { roles.push(RECIPIENT_ROLE_BY_TAG[tag]); return true; }
        return false;
    });
    const keptModes = giverTags.map(tag => modeTags[tag]).filter(Boolean);
    const modes = [...new Set([...(route.sourceTags ?? []).map(tag => modeTags[tag]), ...keptModes])];
    if (!receiverOk || modes.some(mode => !mode) || modes.length > 1 || roles.length > 1) return null;
    return { ...(modes.length ? { mode: modeKey(modes[0]) } : {}), ...(roles.length ? { recipientRole: roles[0] } : {}) };
}

/** The first route whose tags and triggers the sim can honour, as
 * { mode?, recipientRole?, inflictGate? }, or null. */
function honouredRoute(grant, resonatorId) {
    const modeTags = RESONANCE_MODE_TAGS[resonatorId] ?? {};
    for (const route of grant.routes) {
        const tags = honouredTags(route, modeTags, grant.keptOnlyWithGiverTags ?? []);
        const inflictGate = inflictGateOf(route, grant);
        if (tags && inflictGate) return { ...tags, ...(inflictGate.length ? { inflictGate } : {}) };
    }
    return null;
}

/** The statuses a gate on the TARGET asks for, any of which pays (null: not a
 * target-state gate, false: one the sim cannot honour). Stack gates read the
 * status buff's total stacks (ExtraEffectBase.js case 14); a tag gate matches a
 * status whose system buff grants the tag or a child of it (case 9, HasAnyTag). */
function enemyStatusesOf(gate) {
    if (gate.kind === 'stack' && gate.targetType === GATE_ON_TARGET && gate.minStack > 0) {
        const key = STATUS_KEY_BY_BUFF.get(gate.buffId);
        return key && gate.minStack === 1 && gate.maxStack >= MAX_STATUS_STACKS ? [key] : false;
    }
    if (gate.kind === 'targetTags') {
        if (gate.targetType !== GATE_ON_TARGET || gate.isExist !== true) return false;
        const perTag = gate.tags.map(tag => (gate.grantedBy?.[tag] ?? [])
            .map(id => STATUS_KEY_BY_BUFF.get(id)).filter(Boolean));
        return perTag.every(keys => keys.length) ? [...new Set(perTag.flat())].sort() : false;
    }
    return null;
}

/** `enemyStatusGate` statuses ([] when ungated), or false when a target gate cannot be honoured. */
function enemyStatusGateOf(grant) {
    const gates = (grant.gates ?? []).map(enemyStatusesOf).filter(statuses => statuses !== null);
    if (gates.some(statuses => statuses === false) || gates.length > 1) return false;
    return gates[0] ?? [];
}

function refusalReason(grant, resonatorId) {
    if (grant.kind === 'attribute') return 'outroAttributeGrant';
    if (grant.kind !== 'amplify' || !scopeOf(grant.scope)) return 'outroScopeUnmapped';
    const unmodelled = (grant.gates ?? []).some(gate => gate.kind === 'requirement'
        || (gate.kind === 'stack' && gate.targetType === STACK_GATE_ON_HOLDER && gate.minStack > 0));
    if (unmodelled) return 'outroConditionUnmodelled';
    if (enemyStatusGateOf(grant) === false) return 'outroEnemyStateUnmodelled';
    if (!honouredRoute(grant, resonatorId)) {
        const tagsAlone = honouredRoute({ ...grant, routes: grant.routes.map(({ triggers, ...route }) => route) }, resonatorId);
        return tagsAlone ? 'outroTriggerUnmodelled' : 'outroGateUnmapped';
    }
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

function paysOffField(grant) {
    return grant.durationSeconds > 0 && !grant.keptOnlyWithTags && !grant.activeOnlyWithTags;
}

function labelOf(grant) {
    const scope = Object.entries(grant.scope ?? {}).map(([key, value]) => `${key} ${JSON.stringify(value)}`);
    return `${grant.kind}${grant.attribute ? ` attribute ${grant.attribute}` : ''}${scope.length ? ` (${scope.join(', ')})` : ''}`;
}

/** { outroBuffs?, outroBuffRefusals?, outroBuffReason?, outroHealTicks?, outroHealGate? } for one dataset resonator. */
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
            ...(enemyStatusGateOf(grant).length ? { enemyStatusGate: enemyStatusGateOf(grant) } : {}),
            ...recipientsOf(grant, entry.ownTags ?? []),
            ...(paysOffField(grant) ? { paysOffField: true } : {}),
        });
    }
    const out = {};
    if (entry.healTicks) out.outroHealTicks = entry.healTicks;
    if (entry.healGate) out.outroHealGate = { channel: entry.healGate.channel, floors: entry.healGate.floors };
    if (outroBuffs.length) out.outroBuffs = outroBuffs;
    if (outroBuffRefusals.length) out.outroBuffRefusals = outroBuffRefusals;
    if (!outroBuffs.length && !outroBuffRefusals.length) out.outroBuffReason = 'outroGrantsNone';
    return out;
}
