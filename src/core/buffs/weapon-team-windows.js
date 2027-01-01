// src/core/buffs/weapon-team-windows.js
//
// WHEN a weapon's team grant is live (#8, #145). The game ships every trigger
// that applies a grant, and `data/external-buffs.json` carries them per grant as
// `firedBy`: a list of events, any of which opens the buff. An event may need
// other timed buffs to be held (`armedBy`, each with its own `firedBy`):
// Kumokiri's grant needs the wielder's own stack at 3.
//
// This module reads those lists against what the members did, in team time.
// team-sim collects the events and hands the windows to the members.

import { applicationsFromSteps } from '../enemy-status.js';
import { bucketForAttribute, FORMULA_BY_DAMAGE_TYPE } from './external-buffs.js';
import { hitWindowTime } from './buff-windows.js';
import { effectiveSkillMap } from '../skill-map.js';

const TIME_TOLERANCE = 1e-6;
// A status lands with its hit, so what it opens pays the hits after that one.
const AFTER_HIT_SECONDS = 1e-3;

// Only the genres whose casts map cleanly onto one skillType are read
// (CLAUDE.md, "`SkillGenre` is a THIRD enum").
const CAST_TYPE_BY_SKILL_GENRE = Object.freeze({ 3: 'liberation', 4: 'intro' });

/**
 * Which casts put a "Shifting" mark on the target that the engine keeps no
 * status for, quoted from the kits. tests/team-buffs.test.mjs fails
 * when another kit inflicts one.
 */
export const MARK_APPLY_RULES = Object.freeze({
    // "Rebecca inflicts [Hack - Shifting] upon dealing damage to the targets
    // through the following skills. The same skill can trigger this effect once every 3s"
    1308: [{ status: 'hack_shifting', stacks: 1, icdSeconds: 3, keys: [
        'intro_yo_it_s_big_boomin_time', 'intro_hey_leadhead_come_n_get_me',
        'forte_heavy_rat_tat_tat_huntress', 'forte_heavy_bang_bang_bang_guts', 'liberation_boom_fireworks'] }],
    // Lucy: Heavy Attack - Multi-threading, Resonance Skill - Payload and - Deadlock
    // are each "dealing Spectro DMG and inflicting [Hack - Shifting]".
    1511: [{ status: 'hack_shifting', stacks: 1, icdSeconds: 0, keys: [
        'heavy_multithreading', 'skill_payload_charge', 'skill_deadlock'] }],
    // "While in [Resonance Mode - Tune Concord], when [Intro Skill - Thornrose
    // Bloodrite], [Basic Attack - Crescent Moon Waltz Stage 3], [… Stage 4], … deals
    // DMG, Anna inflicts [Tune Concord - Shifting]"
    1213: [{ status: 'tune_concord', stacks: 1, icdSeconds: 0, mode: 'tune_concord', keys: [
        'intro', 'basic_crescent_moon_waltz_3', 'basic_crescent_moon_waltz_4', 'forte_heavy_pyre_of_desire',
        'skill_voracity_thorncage', 'forte_heavy_voracity_eclipse', 'forte_heavy_voracity_evernight', 'liberation'] }],
});

/** Can the engine time every trigger in this list for this wielder? */
function canTime(firedBy, wielderId) {
    return firedBy.every(fire => {
        if (!(fire.armedBy ?? []).every(arm => arm.seconds > 0 && canTime(arm.firedBy, wielderId))) return false;
        if (fire.event === 'cast') {
            return Boolean(fire.skillKeys) || (fire.genres ?? []).every(genre => CAST_TYPE_BY_SKILL_GENRE[genre]);
        }
        // Gaining Unison has no modelled time; a wielder who never gains it never fires.
        if (fire.event === 'unison') return !fire.resonatorIds.includes(wielderId);
        return ['heal', 'inflict', 'hit'].includes(fire.event);
    });
}

/**
 * The bonus a team grant adds while it is live, with its triggers, or null for
 * a grant that stays flat for the whole rotation: an unreadable trigger, or a
 * stat no buff window prices.
 */
export function teamWindowOf(grant, wielderId) {
    if (!grant?.teamWide || grant.derived || !grant.firedBy || !(grant.durationSeconds > 0)) return null;
    if ((grant.stackLimit ?? 1) > 1 || !(grant.value > 0) || !canTime(grant.firedBy, wielderId)) return null;
    const lane = windowLaneOf(grant);
    return lane && {
        element: null, dmgType: null, ...lane,
        bonusPct: Number(grant.value), seconds: grant.durationSeconds, firedBy: grant.firedBy,
        recipientInflicts: grant.recipientInflicts ?? null, onFieldOnly: Boolean(grant.onFieldOnly),
    };
}

// The buff-window kind (buff-windows.js windowLane) a grant's attribute lands in.
function windowLaneOf(grant) {
    const route = bucketForAttribute(grant.attribute);
    if (route?.bucket === 'amplifyAll') {
        const { elementTypes, damageTypes } = grant.scope ?? {};
        if (damageTypes || elementTypes?.length > 1) return null;
        return { bonusKind: 'amplify', element: elementTypes?.[0] ?? null };
    }
    if (grant.scope) return null;
    if (route?.bucket === 'dmgByElement') return { bonusKind: 'element', element: Number(route.key) };
    if (route?.bucket === 'dmgBySkillType') return { bonusKind: 'unknown', dmgType: route.key };
    if (route?.bucket === 'atkRatio') return { bonusKind: 'atk' };
    if (route?.bucket === 'critDmg') return { bonusKind: 'critDmg' };
    if (route?.bucket === 'dmgAll') return { bonusKind: 'dmgAll' };
    return null;
}

/**
 * What one member did that a weapon trigger can listen for, in team time.
 * `inflictsOf` turns steps into its status applications (enemy-status.js applicationsFromSteps).
 *
 * Simplification (CLAUDE.md, "Effects exact, timing within budget"): a heal counts at the end
 * of its cast and an inflict at the cast's first hit. Cost: heal 0.00 % (at the cast's start
 * instead), inflict 0.52 % (at its last hit; Lucilla/Chisa/Denia), 352 suggested teams.
 */
export function triggerEventsOf({ build, dataset, segments, inflictsOf }) {
    const resonatorId = build.resonatorId;
    const steps = segments.flatMap(segment => segment.steps ?? []);
    const casts = steps.filter(step => !step.offField);
    const markRules = (MARK_APPLY_RULES[resonatorId] ?? []).filter(rule => !rule.mode || rule.mode === build.resonanceMode);
    const landing = steps.map(step => ({ ...step, startTime: firstHitTimeOf(step) + AFTER_HIT_SECONDS }));
    const applications = [
        ...inflictsOf(landing),
        ...(markRules.length ? applicationsFromSteps(landing, null, resonatorId, build.level, markRules) : []),
    ];
    return {
        casts: casts.map(step => ({ time: step.startTime, skillKey: step.skillKey, type: step.skillType, resonatorId })),
        hits: steps.flatMap(damageHitsOf),
        heals: [
            ...steps.filter(step => step.stepHeal > 0)
                .map(step => ({ time: step.endTime, damageTypes: healTypesOf(step, resonatorId, dataset) })),
            // The Outro heals tick as damage type 0 (db_damage: Baizhi, Verina, Buling, Suisui).
            ...segments.flatMap(segment => (segment.healTicks ?? []).map(tick => ({ time: segment.startTime + tick, damageTypes: [0] }))),
        ],
        inflicts: applications.map(({ t, status }) => ({ time: t, status })),
    };
}

function healTypesOf(step, resonatorId, dataset) {
    const ids = effectiveSkillMap(dataset, resonatorId)?.[step.skillKey]?.supportIds ?? [];
    return (dataset.supportTable?.[String(resonatorId)] ?? [])
        .filter(row => ids.includes(row.id) && row.rowType === 'heal').map(row => row.damageType);
}

// Steps on the team clock carry game times as startTime/endTime (stepsOnTeamClock).
function damageHitsOf(step) {
    const onGameClock = { ...step, gameStartTime: step.startTime, gameEndTime: step.endTime };
    return (step.resolved?.hits ?? []).flatMap(hit => (hit.instances ?? [{ offset: 0 }]).map(instance => ({
        time: hitWindowTime(onGameClock, instance.offset), dmgType: hit.skill?.dmgType ?? hit.skill?.skillType,
    })));
}

const firstHitTimeOf = step => {
    const times = damageHitsOf(step).map(hit => hit.time);
    return times.length ? Math.min(...times) : step.startTime;
};

function eventTimes(fire, events) {
    switch (fire.event) {
        case 'cast': return events.casts.filter(cast => (fire.skillKeys
            ? fire.skillKeys[cast.resonatorId]?.includes(cast.skillKey)
            : fire.genres.some(genre => CAST_TYPE_BY_SKILL_GENRE[genre] === cast.type))).map(cast => cast.time);
        case 'hit': return events.hits.filter(hit => fire.damageTypes
            .some(type => FORMULA_BY_DAMAGE_TYPE[type] === hit.dmgType)).map(hit => hit.time);
        case 'heal': return events.heals.filter(heal => fire.damageType == null
            || heal.damageTypes.includes(fire.damageType)).map(heal => heal.time);
        case 'inflict': return events.inflicts.filter(inflict => fire.statuses.includes(inflict.status))
            .map(inflict => inflict.time);
        default: return [];
    }
}

/**
 * The times a trigger list fires, in order. `actorEvents` are the events of the
 * member who fires it, `wielderEvents` those of the member whose own buffs arm it.
 */
export function fireTimes(firedBy, wielderEvents, actorEvents = wielderEvents) {
    return firedBy.flatMap(fire => {
        const arms = (fire.armedBy ?? []).map(arm => ({ ...arm, times: fireTimes(arm.firedBy, wielderEvents) }));
        const fired = [];
        for (const time of eventTimes(fire, actorEvents).sort((first, second) => first - second)) {
            const previous = fired.at(-1) ?? -Infinity;
            if (time < previous + (fire.cooldownSeconds ?? 0) - TIME_TOLERANCE) continue;
            if (arms.every(arm => isArmed(arm, time, previous))) fired.push(time);
        }
        return fired;
    }).sort((first, second) => first - second);
}

/** Is a timed buff held at its stack count at `time`? A `spent` one goes when its trigger fires. */
function isArmed({ times, seconds, stacks, spent }, time, lastFired) {
    let held = 0, end = -Infinity;
    for (const applied of times) {
        if (applied > time + TIME_TOLERANCE) break;
        if (spent && applied <= lastFired + TIME_TOLERANCE) continue;
        held = applied <= end + TIME_TOLERANCE ? Math.min(stacks, held + 1) : 1;
        end = applied + seconds;
    }
    return held >= stacks && time <= end + TIME_TOLERANCE;
}

/**
 * The windows one team buff holds, from every fire of every wielder: a wielder's
 * own refresh extends it, another wielder's fire replaces it (#160).
 * @param {Array<{time: number, spec: object}>} fires
 */
export function refreshedWindows(fires) {
    const windows = [];
    for (const { time, spec } of [...fires].sort((first, second) => first.time - second.time)) {
        const last = windows.at(-1);
        if (last?.spec === spec && time <= last.end + TIME_TOLERANCE) {
            last.end = time + spec.seconds;
            continue;
        }
        if (last) last.end = Math.min(last.end, time);
        windows.push({ start: time, end: time + spec.seconds, spec });
    }
    return windows.filter(window => window.end > window.start);
}
