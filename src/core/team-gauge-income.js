// src/core/team-gauge-income.js — gauge income a member earns from the whole
// team (roadmap step 21, #19).
//
// Some gauges fill when ANY member acts: Jinhsi's Incandescence on every
// member's damage, Galbrena's Afterflame and Sigrika's Soliskin Vitality on
// every member's Echo Skill cast. A member's own walk (rotation-resources.js)
// pays her own hits and casts; this module pays everything else, from each
// segment as the team sim records it, straight into the receiver's
// cross-segment carry (team-segment.js), so her next segment opens on it.
import { creditGaugeIncome } from './rotation-resources.js';
import { resourceDefsForResonator } from './rotation-rules.js';
import { ECHO_STEP_KEY } from './sim.js';
import { SEGMENT_KIND } from './team-segment.js';

const EMPTY_LEDGER = Object.freeze({ lastFiring: {}, fastUntil: null, echoNames: [] });

/** Per member, the chain-resolved gauges that take team income or clear on a swap. */
export function teamIncomeDefsOf(build, dataset) {
    return resourceDefsForResonator(build.resonatorId, dataset, build.chain ?? 0)
        .filter(def => def.onDamage || def.onEchoCast || def.clearedOnSwap);
}

/**
 * A segment's income events on the team clock: every damaging hit (element,
 * and whether it is a Coordinated Attack) and every Echo Skill cast (its name).
 * Simplification (CLAUDE.md, "Effects exact, timing within budget"): a hit lands
 * at its step's start, and an off-field action the sim prices without steps
 * spreads its hits evenly over the window. Cost: unmeasured.
 */
export function segmentIncomeEvents(segment) {
    const steps = segment.steps ?? [];
    return [...steps.flatMap(stepEvents), ...unsimulatedOffFieldEvents(segment)]
        .sort((left, right) => left.at - right.at);
}

function stepEvents(step) {
    const coordinated = step.offFieldAction?.type === 'coordinated';
    const hits = (step.resolved?.hits ?? []).filter(hit => hit.result?.expected > 0)
        .map(hit => ({ at: step.startTime, element: hit.skill.element, coordinated }));
    const isEchoCast = step.skillKey === ECHO_STEP_KEY && step.resolved;
    return isEchoCast ? [{ at: step.startTime, echoName: step.resolved.echoName }, ...hits] : hits;
}

/** An off-field action the team sim priced without steps (no skill key to simulate). */
function unsimulatedOffFieldEvents(segment) {
    const simulated = new Set((segment.steps ?? []).map(step => step.offFieldAction).filter(Boolean));
    const entries = (segment.offFieldActions ?? []).filter(entry => !simulated.has(entry.action));
    return offFieldActionEvents(entries, segment.startTime, segment.endTime);
}

/** Off-field actions' hits (computeOffFieldContribution entries), spread evenly over a window. */
export function offFieldActionEvents(entries, windowStart, windowEnd) {
    return entries.flatMap(entry => {
        const hits = Math.floor(entry.hits ?? 0);
        const spacing = hits > 0 ? (windowEnd - windowStart) / hits : 0;
        return Array.from({ length: hits }, (_, index) => ({ at: windowStart + index * spacing,
            element: entry.action.element, coordinated: entry.action.type === 'coordinated' }));
    });
}

/**
 * Credit one segment's events to every member's team-income gauges. Skipped
 * where the member's walk already paid them: her own Intro and rotation, and
 * the teammates' off-field hits over her own window (team-sim teammateHitsInWindow).
 */
export function creditTeamGaugeIncome(sim, segment) {
    const events = segmentIncomeEvents(segment);
    if (!events.length) return;
    sim.teamIncomeDefs.forEach((defs, memberIndex) => {
        const receiverId = sim.occupied[memberIndex].build.resonatorId;
        const isOwn = receiverId === segment.resonatorId;
        if (isOwn && (segment.kind === SEGMENT_KIND.INTRO || segment.kind === SEGMENT_KIND.ROTATION)) return;
        if (segment.onFieldResonatorId === receiverId) return;
        updateGauges(sim, memberIndex, (def, level, ledger) => creditGaugeIncome(def, level, ledger, events));
    });
}

/**
 * A member's Outro: it opens a faster income window (Jinhsi's Temporal Bender)
 * and resets an echo record the kit ties to it (Sigrika).
 */
export function outroCastGauges(sim, memberIndex, castTime) {
    updateGauges(sim, memberIndex, (def, level, ledger) => ({
        level,
        ledger: {
            ...ledger,
            fastUntil: def.fastAfterOutro ? castTime + def.fastAfterOutro.duration : ledger.fastUntil,
            echoNames: def.onEchoCast?.resetOn === 'outro' ? [] : ledger.echoNames,
        },
    }));
}

/**
 * A member's swap-out: a gauge the kit clears on leaving the field empties, and
 * so does the echo record tied to it (Galbrena: both reset "upon exiting
 * [Demon Hypostasis]").
 */
export function swapOutGauges(sim, memberIndex) {
    updateGauges(sim, memberIndex, (def, level, ledger) => ({
        level: def.clearedOnSwap ? 0 : level,
        ledger: def.onEchoCast?.resetOn === 'swap' ? { ...ledger, echoNames: [] } : ledger,
    }));
}

function updateGauges(sim, memberIndex, update) {
    const defs = sim.teamIncomeDefs[memberIndex];
    if (!defs.length) return;
    const carry = sim.memberCarry[memberIndex];
    const resources = new Map(carry.resources ?? []);
    const ledgers = new Map(carry.incomeLedgers ?? []);
    for (const def of defs) {
        const name = def.name.toLowerCase();
        const next = update(def, resources.get(name) ?? def.start ?? 0, ledgers.get(name) ?? EMPTY_LEDGER);
        resources.set(name, next.level);
        ledgers.set(name, next.ledger);
    }
    sim.memberCarry[memberIndex] = { ...carry, resources, incomeLedgers: ledgers };
}
