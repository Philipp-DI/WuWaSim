// src/core/rupturous-trail.js
/**
 * Rupturous Trail (#136): Aemeath's mark on the target in Resonance Mode - Tune Rupture, the twin of
 * Fusion Trail (enemy-status.js AFFLICTION_TRIGGERS) and counted by the same `markEventsFor`.
 *
 *   "when Resonators in the team respond to [Tune Rupture - Interfered], inflict 10 of [Rupturous
 *    Trail] on the target for 30s, stacking up to 30 times."
 *
 * Game data: listener 1210072052 waits for any member's hit of DamageSubType 1201, which only the five
 * Tune Rupture responses carry, and adds 10 of 1210072001 (20 at S6: 1210072103 / 1210072105). A Duet
 * spends the stacks, except the first inside Stardust Resonance: Overdrive grants 1210074003, under
 * which the spend keeps them (1210072014), and each Duet's end removes it.
 */
import { applicationsFromSteps, markEventsFor, statusApplyRules, statusesInflictedBy } from './enemy-status.js';
import { CAST_EXTRA_HITS, onCastTrail } from './cast-extra-hits.js';
import { TUNE_RUPTURE_RESPONSE, tuneRuptureResponses } from './tune-break.js';

const [DUET_HITS] = CAST_EXTRA_HITS[1210];

const TRAIL_MARK = Object.freeze({
    name: 'Rupturous Trail', fromStatus: TUNE_RUPTURE_RESPONSE, seconds: 30, onCastKeys: DUET_HITS.keys,
});

/** Does this build put Rupturous Trail on the target? */
export function hasRupturousTrail(build) {
    return Number(build?.resonatorId) === 1210 && build.resonanceMode === DUET_HITS.mode;
}

/** What the team did before the segment when there is no team: nothing, by a roster of one. */
const soloHistory = (build) => ({
    members: [{ resonatorId: build.resonatorId, resonanceMode: build.resonanceMode }], applications: [], breaks: [], steps: [],
});

/** The mark's rule at this chain, in the shape `markEventsFor` reads. */
function trailEntry(chain) {
    const isMaxChain = chain >= 6;
    return { mark: TRAIL_MARK, markCap: isMaxChain ? 60 : 30, markPerApplication: isMaxChain ? 20 : 10,
        markOnCast: onCastTrail(DUET_HITS, chain),
        stardust: { keys: ['liberation_heavenfall_edict_overdrive'], seconds: 30 } };
}

/**
 * The mark over the casts given, or null when the build has none.
 *
 * @param {object} args.build, args.resonator, args.dataset
 * @param {Array<object>} args.steps — the build's casts this segment, on game time
 * @param {string} args.breakKey     — the Tune Break step's key
 * @param {{ members, applications, breaks, steps }|null} [args.history] — what the team did before this
 *        segment, on its clock (negative times): who is in the team, the Tune Shiftings, the Tune Breaks
 *        and this build's own earlier casts. Null solo.
 */
export function rupturousTrail({ build, resonator, dataset, steps, breakKey, history = null }) {
    if (!hasRupturousTrail(build)) return null;
    const { members, applications, breaks, steps: earlierSteps } = history ?? soloHistory(build);
    const mode = build.resonanceMode, chain = build.chain ?? 0;
    const ownApplications = applicationsFromSteps(steps, statusesInflictedBy(resonator, dataset, mode), resonator.id,
        build.level, statusApplyRules(resonator.id, mode, dataset, chain));
    const ownBreaks = steps.filter(step => step.skillKey === breakKey)
        .map(step => ({ start: step.startTime, end: step.endTime }));
    const responses = tuneRuptureResponses({
        members, applications: [...applications, ...ownApplications], breaks: [...breaks, ...ownBreaks],
    });
    const entry = trailEntry(chain);
    return { entry, mark: markEventsFor({ applications: responses }, [...earlierSteps, ...steps], entry, DUET_HITS.keys) };
}
