import { stateActive } from './rotation-state.js';

/**
 * Off-field damage model.
 *
 * "Off-field damage" means a resonator contributes damage while another
 * resonator is the active (on-field) character. The sim accounts for this
 * by computing each off-field resonator's contribution during every team
 * rotation window.
 *
 * Three distinct mechanics require different handling:
 *
 * ─────────────────────────────────────────────────────────────────────────
 * TYPE 1 — COORDINATED ATTACK
 *   Triggers on every on-field hit, rate-limited.
 *   Characters: Mortefi (lib), Jiyan (outro), Zhezhi (lib), Yuanwu (skill),
 *               Yinlin (forte), Verina (lib), Cantarella (lib/forte), Baizhi (lib)
 *   Modelled as: hitsPerSecond × multiplier × off-field char's ATK
 *   hitsPerSecond = 1 / cooldown
 *   Window: the off-field duration (time since the skill/outro that set it up)
 *
 * TYPE 2 — PERSISTENT SUMMON / TURRET
 *   Deployed entity deals damage on a fixed timer.
 *   Characters: Rebecca (turret), Rover:Havoc (outro field), Calcharo (phantom)
 *   Modelled as: hitsPerDuration × multiplier × off-field char's ATK
 *   hitsPerDuration = Math.floor(window / interval)
 *
 * TYPE 3 — OUTRO BURST (outgoing char fires once on switch-out)
 *   Only Galbrena has real outro DMG params in the dataset.
 *   Phrolova's Hecate is conditional on Maestro state — handled as a
 *   special note rather than auto-modelled (state tracking is Phase 10).
 *   Modelled as: single-shot damage at the outro transition moment.
 * ─────────────────────────────────────────────────────────────────────────
 *
 * Data source: `resonator.offFieldActions[]` projected by preprocess.mjs.
 *
 * OffFieldAction shape:
 *   {
 *     type:        'coordinated' | 'turret' | 'outroBurst'
 *     trigger:     'liberation' | 'outro' | 'skill' | 'forte'   (what sets it up)
 *     element:     number       (elementId of the damage)
 *     scaling:     'atk' | 'def' | 'hp'
 *     multiplier:  number       (fraction, e.g. 0.18 for 18% ATK)
 *     hitsPerCast: number | null (outroBurst: hits in the burst; coordinated: optional total-hit cap)
 *     cooldown:    number | null (seconds between coordinated/turret hits; null = no limit)
 *     duration:    number | null (how long the action is active, null = whole rotation)
 *     note:        string        (human-readable condition/caveat)
 *     requiresState?: string    (P10-2) optional — action is skipped unless this
 *                                state name appears in the memberStates set passed
 *                                to computeOffFieldContribution. Matched with the
 *                                same fuzzy logic as stateActive() in rotation-state.
 *   }
 */

// =============================================================================
// Damage computation
// =============================================================================

/**
 * Compute the total off-field damage a resonator deals during a given window.
 *
 * @param {object}   args
 * @param {object}   args.action          — OffFieldAction from resonator.offFieldActions
 * @param {object}   args.stats           — resolveTotalStats(build, dataset) of the off-field char
 * @param {number}   args.windowSeconds   — how long the on-field char's window lasts
 * @param {object}   args.target          — enemy parameters
 * @param {import('./formula.js').computeDamage} args.computeDamage
 * @param {(offset: number, hit: object) => number} [args.amplifyAt] — the amplify a hit
 *        landing `offset` seconds into the window meets (the live Outro grants, #147)
 * @returns {{ damage: number, hits: number, label: string, landings: Array<{offset: number, share: number}> }}
 */
export function computeOffFieldDamage({ action, stats, windowSeconds, target, computeDamage, amplifyAt = () => 0 }) {
    const { type, element, scaling, multiplier, hitsPerCast, cooldown, duration } = action;

    // Active window: the shorter of action.duration and the rotation window.
    // If duration is null, the action is assumed active for the whole window.
    const activeWindow = duration != null ? Math.min(duration, windowSeconds) : windowSeconds;

    let hits;
    switch (type) {
        case 'coordinated':
            // Rate-limited: one hit per `cooldown` seconds during the active window,
            // capped at `hitsPerCast` total when the kit caps total instances (e.g.
            // Cantarella's Diffusion: ≤1 Dreamweaver/s, ≤21 Dreamweavers total).
            hits = cooldown > 0 ? activeWindow / cooldown : 0;
            if (hitsPerCast != null) hits = Math.min(hits, hitsPerCast);
            break;
        case 'turret':
            // Periodic: floor(window / interval) hits.
            hits = cooldown > 0 ? Math.floor(activeWindow / cooldown) : 0;
            break;
        case 'outroBurst':
            // Single burst at the transition moment — hitsPerCast parallel hits.
            hits = hitsPerCast ?? 1;
            break;
        default:
            return { damage: 0, hits: 0, label: `Unknown type: ${type}`, landings: [] };
    }

    if (hits <= 0) return { damage: 0, hits: 0, label: action.note || action.type, landings: [] };

    const scalingKey = scaling ?? 'atk';

    // DMG-type bucket. Default 'basic' — the generic ATK bonus bucket — which is
    // right for an unremarkable coordinated hit and is what every action shipped
    // before this field existed. An action whose kit SAYS otherwise declares it:
    // Denia's Erosion Field is "considered [Resonance Liberation DMG]", and
    // typing it 'basic' silently drops the wielder's whole Liberation DMG bucket
    // from a lane that ticks for 30s. Same rule as the on-field formulaType —
    // the game states the type, so the type is stated here, not inferred.
    const skill = {
        skillType:  action.skillType ?? 'basic',
        multiplier: multiplier,
        scaling:    scalingKey,
        element:    element,
    };

    const landings = landingsOf(hits, cooldown);
    const perAmplify = new Map();
    const damageAt = (offset) => {
        const amplify = amplifyAt(offset, { element, dmgType: skill.skillType });
        if (!perAmplify.has(amplify)) perAmplify.set(amplify, computeDamage({ stats, skill, target, context: { amplify } }).expected);
        return perAmplify.get(amplify);
    };
    const totalDamage = landings.reduce((sum, { offset, share }) => sum + share * damageAt(offset), 0);

    return {
        landings,
        damage: totalDamage,
        hits:   Math.round(hits * 100) / 100,
        label:  action.note || `${type} × ${hits.toFixed(1)} hits`,
    };
}

/** When each hit lands, in seconds into the window: one per `interval` from its start, the last one possibly a part of a hit. */
function landingsOf(hits, interval) {
    return Array.from({ length: Math.ceil(hits) }, (_, index) => ({ offset: index * (interval ?? 0), share: Math.min(1, hits - index) }));
}

// =============================================================================
// Off-field contribution across a whole member window
// =============================================================================

/**
 * Compute the total off-field damage contribution of one resonator over a
 * window in which another resonator is on-field.
 *
 * Called by team-sim for each (off-field resonator, window) pair.
 *
 * @param {object}       args
 * @param {object}       args.build           — off-field resonator's build
 * @param {object}       args.dataset
 * @param {object}       args.stats           — pre-resolved stats for this build
 * @param {number}       args.windowSeconds   — the on-field member's window duration
 * @param {object}       args.target
 * @param {import('./formula.js').computeDamage} args.computeDamage
 * @param {Set<string>}  [args.memberStates]  — (P10-2) states ever active in the
 *                                              off-field member's rotation, used to
 *                                              gate actions with requiresState
 * @param {Set<string>}  [args.firedTriggers] — (2026-07-11) trigger categories
 *                                              ('liberation'|'outro'|'skill'|'forte')
 *                                              the off-field member has actually cast
 *                                              so far in the team rotation — an action
 *                                              is skipped until its OWN trigger has
 *                                              fired at least once (the mechanic must
 *                                              be set up, e.g. by a real Liberation
 *                                              cast; merely having taken a turn
 *                                              on-field isn't sufficient)
 * @param {Function}     [args.amplifyAt]     — see computeOffFieldDamage
 * @returns {{ totalDamage: number, actions: Array<{action, damage, hits, label}> }}
 */
/**
 * True when an action can be simulated as REAL STEPS instead of priced by the
 * bare formula above: it names a `skillKey` that exists in the resonator's own
 * skill map, so the full pipeline (buff windows, conditional effects, status
 * application, dmg-type buckets) can resolve it exactly as an on-field cast.
 * Off-field damage is ordinary damage that happens to land while its owner is
 * benched — it takes the same buffs and can drive the same triggers — so the
 * only thing that should distinguish it is the `offField` flag and the fact
 * that it costs no on-field time.
 *
 * Actions WITHOUT a skillKey (a curated multiplier with no damage row behind
 * it) keep the bare path; there is nothing for the pipeline to resolve.
 */
export function offFieldActionIsSimulable(action, skillMap) {
    return !!(action?.skillKey && skillMap && skillMap[action.skillKey]);
}

export function computeOffFieldContribution({
    build, dataset, stats, windowSeconds, target, computeDamage, memberStates = null, firedTriggers = null, amplifyAt,
}) {
    const resonator = dataset.resonators?.find(resonator => resonator.id === build.resonatorId);
    const actions = resonator?.offFieldActions ?? [];

    if (actions.length === 0) return { totalDamage: 0, actions: [] };

    const results = [];
    for (const action of actions) {
        // Skip state-gated actions when the required state was never active.
        if (action.requiresState && memberStates != null &&
            !stateActive(memberStates, action.requiresState)) continue;
        // Skip actions whose setup cast hasn't actually happened yet.
        if (action.trigger && firedTriggers != null && !firedTriggers.has(action.trigger)) continue;
        const result = computeOffFieldDamage({ action, stats, windowSeconds, target, computeDamage, amplifyAt });
        results.push({ action, ...result });
    }

    return {
        totalDamage: results.reduce((sum, result) => sum + result.damage, 0),
        actions: results,
    };
}

// =============================================================================
// Fields: hits timed from the cast that spawns them (#21)
// =============================================================================

/**
 * Every hit a FIELD summon lands, in team time. A field is spawned by a named
 * cast and hits on its own clock, on-field or off, until it expires or a recast
 * replaces it — unlike a turret, it is not spread across teammates' windows.
 *
 * Denia's Erosion Field is the one case (data/patch.json `fieldSummons`,
 * bullets 1211990001 / 1211990002): spawned `spawnDelay` into Final Act:
 * Breakdown Form, it hits `firstHit` after spawning and every `interval` after
 * that, `count` times; S4 shortens the interval (`byChain`). The recast's
 * montage destroys the live field at its first frame with "spawn child
 * bullets" set (TsAnimNotifyDestroySpecBullet), which fires ONE extra hit then.
 *
 * The field runs on its bullets' own clock (`fieldTimeToTeamTime`): the bullet
 * hold of another member's cast stops it, a frozen game clock does not (#174).
 *
 * A field whose `spawnKey` is OUTRO_SWAP is spawned by its owner's Outro (#92):
 * the caller passes each Outro swap as a step with that key. Only a field with
 * `recastHit` fires the extra hit on a recast (Denia's montage destroys hers
 * with "spawn child bullets" set); any other field is simply cut.
 *
 * `overload` (Rebecca's turret, #92): a cast in `overloadCasts` while the field
 * stands ends its own hits there and starts the overload's shape (own
 * `skillKey`), after which the field is gone.
 *
 * @param {Array<{skillKey: string, startTime: number}>} steps — the owner's casts, team time
 * @param {object} field — a `fieldSummons` entry
 * @param {number} chainLevel
 * @param {Array} [overloadCasts] — the casts that overload the field
 * @param {Array} [teamCasts] — every member's casts in team-time order, each with
 *        its `bulletHold`: the seconds it stops this field's bullets
 * @returns {Array<{time: number, recast: boolean, skillKey?: string}>} sorted by time
 */
export function fieldHitTimes(steps, field, chainLevel = 0, overloadCasts = [], teamCasts = steps) {
    const levels = Object.keys(field.byChain ?? {}).map(Number).filter(level => level <= chainLevel);
    const shape = { ...field, ...(levels.length ? field.byChain[Math.max(...levels)] : {}) };
    const spawns = steps.filter(step => step.skillKey === field.spawnKey)
        .sort((left, right) => left.startTime - right.startTime);
    const hits = [];
    const timed = (spawnCast, delay, form, end, extra) => {
        for (let hit = 0; hit < form.count; hit++) {
            const age = form.firstHit + form.interval * hit;
            const time = fieldTimeToTeamTime(teamCasts, spawnCast, delay + age);
            if (age > form.duration + 1e-9 || time >= end - 1e-9) break;
            hits.push({ time, recast: false, ...extra });
        }
    };
    spawns.forEach((cast, index) => {
        const spawn = fieldTimeToTeamTime(teamCasts, cast, shape.spawnDelay);
        const expiry = fieldTimeToTeamTime(teamCasts, cast, shape.spawnDelay + shape.duration);
        const nextCast = spawns[index + 1]?.startTime ?? Infinity;
        const overloadCast = field.overload ? overloadCasts.find(({ startTime }) =>
            startTime >= spawn && startTime <= expiry && startTime < nextCast) : undefined;
        if (overloadCast) {
            timed(cast, shape.spawnDelay, shape, overloadCast.startTime, {});
            timed(overloadCast, 0, field.overload, nextCast, { skillKey: field.overload.skillKey });
            return;
        }
        timed(cast, shape.spawnDelay, shape, nextCast, {});
        if (shape.recastHit && nextCast < expiry) hits.push({ time: nextCast, recast: true });
    });
    return hits.sort((left, right) => left.time - right.time);
}

/**
 * The team time at which a field spawned by the cast `spawn` has run `seconds`.
 * A cast's freeze and its hold both start with its animation. A hold already
 * running when the field spawns misses it; a cast without a recorded hold is
 * taken to hold for as long as it freezes.
 */
function fieldTimeToTeamTime(teamCasts, spawn, seconds) {
    const realStart = realStartOf(spawn);
    let from = spawn.startTime, left = seconds;
    for (const cast of teamCasts) {
        if (cast.realEndTime == null || realStartOf(cast) < realStart - 1e-9) continue;
        const running = cast.startTime - from;
        if (left <= running) break;
        left -= running;
        const realSeconds = cast.realEndTime - cast.realStartTime;
        const frozen = realSeconds - (cast.endTime - cast.startTime);
        const spawnsHere = realStartOf(cast) <= realStart + 1e-9;
        const held = spawnsHere ? 0 : Math.min(realSeconds, cast.bulletHold ?? frozen);
        if (left <= realSeconds - held) return cast.startTime + Math.max(0, held + left - frozen);
        left -= realSeconds - held;
        from = cast.endTime;
    }
    return from + left;
}

function realStartOf(cast) {
    return cast.realStartTime ?? cast.startTime;
}

/** The `spawnKey` of a field its owner's Outro swap spawns (#92). */
export const OUTRO_SWAP = '@outroSwap';
