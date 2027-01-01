// src/core/sim.js
/**
 * Rotation simulator — pure, no DOM.
 *
 * Given a build (with its rotation array) + dataset + target, walks the
 * rotation in order and produces:
 *
 *   - per-step damage + cast duration
 *   - cumulative running totals
 *   - aggregate totals (damage, time, DPS, hit count)
 *
 * Linear cast sequence with per-skill cast times. Cooldowns are tracked as a
 * diagnostic overlay (annotateStepCooldowns — flags too-early re-casts, never
 * changes damage/time); no swap windows.
 *
 *   simulateRotation({ build, dataset, target }) -> SimResult
 *
 * Returns a SimResult even on empty input — callers always get a
 * stable shape and can render zeroed UI without branching.
 */

import { resolveTotalStats } from './stats.js';
import { annotateStepCooldowns } from './cooldowns.js';
import { resolveTimedSkill, resolveEchoSkill, resolveSupport, gameHitCount } from './skill.js';
import { effectiveSkillMap } from './skill-map.js';
import { amplifyScopesOf, staticHitInputs } from './static-hit-inputs.js';
import { unlockedEffects, effectsActiveAtStepDetailed, derivedSourcesAtStep, manualStacksFrom } from './buffs.js';
import { isActiveOnHit } from './hit-modifier.js';
import { computeTargetStackTimeline } from './target-stacks.js';
import { computeResourceConcerto, computeResourceConsumption, computeResourceEmptiedAt, computeResourceEndLedgers, computeResourceEndLevels, computeResourceOpenings, computeResourceTickPhases, computeResourceTimeline, pointsScalingRowsAt } from './rotation-resources.js';

import {
    computeBuffWindows, applyBuffsToSteps, windowStacksAtStep, stacksWithinLimit, windowOnSegmentTime, isStepStatWindow,
    deriveBuffWindows, deriveEffectWindows, deriveStateWindows,
} from './buffs/buff-windows.js';
import { derivedSourcesOf } from './buffs/external-buffs.js';

import { computeStateTimeline } from './rotation-state.js';
import { resolveChainLockedRotation, resourceDefsForResonator, stateDefsForResonator, targetStackDefsForResonator, timingVariantFor } from './rotation-rules.js';
import { fieldHitTimes } from './off-field.js';
import { damageHitsOf as landedHitsOf } from './buffs/weapon-team-windows.js';
import { applicationsFromSteps, realTimeAt, soloStatusDamage, statusAmplifyWindows, statusApplyRules, resolveTuneBreakStep, statusesInflictedBy } from './enemy-status.js';
import { TUNE_CONCORD_RESPONSE, resolveTuneStrain, tuneConcordResponses } from './tune-break.js';
import { hasRupturousTrail, rupturousTrail } from './rupturous-trail.js';
import { DEFAULT_RESONATOR_LEVEL } from './target.js';

// A rotation's hit total; one step of unknown count (null) makes it unknown.
const addHits = (total, hitCount) => (total == null || hitCount == null ? null : total + hitCount);

// P11 §3a — map a step's skillType to one of the seven display categories used
// by step bars, tooltips, legends, and the totals donut.
const SKILL_TYPE_TO_DMG_CATEGORY = Object.freeze({
    basic: 'basic', midair: 'basic', heavy: 'heavy',
    skill: 'skill', liberation: 'liberation',
    forte_basic: 'basic', forte_heavy: 'heavy', forte: 'skill',
    echo: 'echo', intro: 'intro', outro: 'outro',
    // Tune Break is its own category, not a Basic/Heavy variant: it runs on the
    // tune-bar formula (no ATK scaling, no crit) rather than on a character
    // multiplier, so folding it into any attack bucket would misreport what the
    // slice is made of.
    tuneBreak: 'tuneBreak',
});

const dmgCategoryFor = (skillType) => SKILL_TYPE_TO_DMG_CATEGORY[skillType] ?? 'skill';

// Phrase-types a cast step satisfies, for matching castMatch triggers
// ("after casting Resonance Skill" → 'skill'). A step may satisfy several
// (e.g. a forte step counts as both its node type and 'forte').
// The mechanical CAST phrase-types a step satisfies — the categories a
// `castMatch` trigger ("after casting a Resonance Liberation") can fire on.
// Deliberately MECHANICAL-only (reads the node skillType, NOT the damage
// formulaType): "casting X" is a mechanical cast event, distinct from the
// damage-bonus BUCKET a hit lands in. Folding formulaType in here (as this did
// before 2026-07-15) made a Basic Attack that deals a CONVERTED damage type
// falsely satisfy a cast-trigger for that type — e.g. Chisa's Basic "Death
// Snip" (skillType basic, formulaType liberation) wrongly fired the
// liberation cast-trigger of her inherent "All Ends Here", turning its Havoc
// buff on two steps before she actually cast her Liberation. formulaType stays
// authoritative for DMG-bonus matching (a per-hit mechanism), never for cast
// triggers.
// Exported (2026-07-15): team-sim.js reuses this to match a team-wide chain
// effect's castMatch trigger against team-time steps (chain-effect window
// derivation) — one mechanical-cast matcher, never re-derived.
export function phraseTypesForStep(skillType) {
    const type = skillType || '';
    const out = [];
    if (type.startsWith('basic') || type === 'midair') out.push('basic');
    if (type.includes('heavy')) out.push('heavy');
    if (type === 'skill') out.push('skill');
    if (type === 'liberation') out.push('liberation');
    if (type.startsWith('forte')) out.push('forte');
    if (type === 'intro') out.push('intro');
    if (type === 'outro') out.push('outro');
    // A Tune Break IS a cast, and several kits react to one ("After a Resonator
    // in the team deals Tune Break DMG …"). It satisfies only its own phrase —
    // it is not a Basic, a Heavy or anything else.
    if (type === 'tuneBreak') out.push('tuneBreak');
    return out;
}

// Whether an effect is unconditional (always-on) — always-on effects are baked
// into totals and are not buff-bar / window items.
function isUnconditionalEffect(effect) {
    return effect.window ? effect.window.type === 'always'
        : (effect.conditionKind ?? 'unconditional') === 'unconditional';
}

// De-duped display names of the CONDITIONAL effects in an active set (skips
// unconditional always-on effects — they are not buff-bar items).
function conditionalNamesOf(effects) {
    const out = [];
    const seen = new Set();
    for (const effect of effects) {
        if (isUnconditionalEffect(effect)) continue;
        const name = effect.condition || `${effect.stat} buff`;
        if (!seen.has(name)) { seen.add(name); out.push(name); }
    }
    return out;
}

// Special rotation step key for "cast equipped echo's active skill".
// Distinct from character skill keys so it can never collide.
export const ECHO_STEP_KEY = '__echo__';

export const ECHO_CAST_TIME = 1.20;   // typical echo-skill animation length

// Special rotation step key for "respond to the target's Tune Break".
// Every resonator can make this response — the game gives each one a Tune Break
// node (`resonator.tuneBreak`, named by weapon type) — so unlike a skill key it
// belongs to no skillMap and is offered to every build. It is MANUAL: nothing
// auto-inserts it, and slotting it is the player's assertion that the target's
// Off-Tune bar was full.
export const TUNE_BREAK_STEP_KEY = '__tunebreak__';

// FALLBACK only. Every resonator ships a MEASURED Tune Break animation
// (`resonator.tuneBreak.stepDuration`, route 'breakWeakness' in
// data/actionable-times.json — 56/56, all `extracted`), so this is reached only
// by a caller with no resonator in hand. It sits at the measured median.
export const TUNE_BREAK_CAST_TIME = 1.51;

/**
 * Timeline time a Tune Break response occupies, and the clock it stops.
 *
 * Both measured. The animation's own row is reached by trigger type rather than
 * by hit id — it declares `BreakWeaknessTrigger` and carries no damage ids at
 * all — which is why it needed its own route into the timing data.
 */
export function tuneBreakStepTimeOf(resonator) {
    const measured = resonator?.tuneBreak?.stepDuration;
    return measured > 0 ? measured : TUNE_BREAK_CAST_TIME;
}

// Fill an echo active-skill desc's {i} placeholders with its parameter values
// (max rank — builds equip max-rank echoes) for display, e.g. Bell-Borne
// Geochelone's full "…{3} DMG Boost for the current team members…" text. Kept
// on the echo step (step.echoDesc) so the rotation/step tooltip can show the
// real skill description (skillMap has no '__echo__' entry) — 2026-07-15.
export function fillEchoDesc(activeSkill) {
    if (!activeSkill?.desc) return null;
    const params = activeSkill.params?.[activeSkill.params.length - 1] ?? activeSkill.params?.[0];
    if (!Array.isArray(params)) return activeSkill.desc;
    return activeSkill.desc.replace(/\{(\d+)\}/g, (_, i) => params[Number(i)] ?? `{${i}}`);
}

// Fallback step durations when neither the skill nor data/_defaults provides
// one. Tuned to roughly match in-game animation lengths. Override per-skill in
// skill-map.json with `stepDuration`.
const HARDCODED_STEP_DURATIONS = Object.freeze({
    basic: 0.55,
    heavy: 1.40,
    skill: 1.30,
    liberation: 1.80,
    intro: 0.80,
    outro: 1.00,
    midair: 0.60,
    forte_basic: 0.80,
    forte_heavy: 1.60,
    echo: 1.20,
});

// Freeze fractions (× stepDuration) — the ESTIMATE used where no measured
// freeze exists, and the source of truth for which skill types can freeze the
// in-game clock at all. A Liberation freezes its whole animation (fraction 1) —
// maintainer-confirmed 2026-07-23 (docs/TIMING_MODEL.md). Most Liberations now
// carry a real measured window instead (preprocess.mjs stamps skillDef
// .freezeTime), so this covers the ones extraction could not reach. Lives in
// code (not skill-map.json) because the Node consumers (tests, optimize.mjs)
// load wuwa-data.json directly, which has no injected skillMap. A dataset can
// still override per-type via _defaults.freezeFractionBySkillType (see
// resolveFreezeTime) if a curated value is ever wanted.
const HARDCODED_FREEZE_FRACTIONS = Object.freeze({
    liberation: 1,
});

/**
 * How many seconds of the timeline one rotation step occupies
 * (docs/TIMING_MODEL.md).
 *
 * Two quantities, and the LATER one wins:
 *
 *   1. The animation's own duration — the marker `stepDurationRule` names,
 *      normally `StateNextAtt`, which is when the next skill can be QUEUED.
 *      Lookup order: skillDef.stepDuration (measured, or a skill-map override)
 *      -> dataset.skillMap._defaults.stepDurationBySkillType[<type>]
 *      -> HARDCODED_STEP_DURATIONS[<type>] -> 1.0.
 *   2. `resolvesAt` — when this key's damage has finished landing.
 *
 * Taking the max is forced by how damage is credited: a key applies its FULL
 * kit multiplier every time it appears in a rotation. Camellya's Vining Waltz
 * is the clearest case — 20 damage instants at 0.12s spacing, `StateNextAtt`
 * open at 0.8s. Cancelling into Stage 5 at 0.8s lands 5 of the 20 hits, so
 * charging the rotation 0.8s while paying out all 20 credits damage nobody
 * waited for. Either the damage shrinks or the clock grows; the clock is the
 * side we can measure, so it grows.
 *
 * That makes "the action fully resolves" the default, which is what a player
 * who is not deliberately cancelling actually does. An EARLY cancel is a
 * different action and belongs in the rotation as its own explicit step —
 * that is where DT_SkillInfo.InterruptLevel earns its place, not here.
 *
 * 9 keys roster-wide have damage after their queue point; every other step is
 * numerically unchanged.
 */
export function resolveStepDuration(skillDef, dataset) {
    return Math.max(animationDurationOf(skillDef, dataset), skillDef?.resolvesAt ?? 0);
}

function animationDurationOf(skillDef, dataset) {
    if (typeof skillDef?.stepDuration === 'number' && skillDef.stepDuration > 0) {
        return skillDef.stepDuration;
    }
    const map = dataset?.skillMap || {};
    const fromDefaults = map._defaults?.stepDurationBySkillType?.[skillDef?.skillType];
    if (typeof fromDefaults === 'number' && fromDefaults > 0) return fromDefaults;
    const hard = HARDCODED_STEP_DURATIONS[skillDef?.skillType];
    if (typeof hard === 'number') return hard;
    return 1.0;
}

// ── Two-clock timing model (docs/TIMING_MODEL.md) ──────────────────────────
// gameTime advances by stepDuration - freezeTime; realTime (the `cursor` /
// step.startTime/endTime) advances by the full stepDuration. During a freeze
// window the in-game clock is paused: cooldowns AND buff/effect/state
// durations all stop, and the DPS denominator excludes it (the ToA-benchmark
// convention community DPS figures use). A Resonance Liberation freezes for
// its WHOLE animation (freezeFractionBySkillType.liberation = 1) —
// maintainer-confirmed 2026-07-23. Other casts freeze for their measured
// `freezeTime`. In a team, one member's freeze pauses everyone (team-sim.js).

/**
 * Resolve a skill's freeze window (seconds of stepDuration during which the
 * in-game clock — cooldowns + buff/effect/state durations — is paused).
 * Lookup order mirrors resolveStepDuration:
 *   1. skillDef.freezeTime                                        (per-skill absolute override)
 *   2. dataset.skillMap._defaults.freezeTimeBySkillType[<type>]         (absolute)
 *   3. (dataset.skillMap._defaults.freezeFractionBySkillType[<type>]
 *       ?? HARDCODED_FREEZE_FRACTIONS[<type>]) × stepDuration  — subject to the
 *       cinematic-Liberation gate below
 *   4. 0
 *
 * Path 1 is a MEASURED window (preprocess.mjs stamps the animation's own
 * TsAnimNotifyStateTimeStopRequest) and deliberately outranks the gate: real
 * data beats the heuristic that stands in for it, which is how a genuine
 * cinematic FINALE (Carlotta's Fatal Finale) freezes despite being a cost-free
 * continuation. Paths 2–3 are estimates and stay gated: only the resource-
 * consuming initial cast of an ENERGY ultimate freezes, so a continuation
 * (`consumesResource === false`) and any liberation-type step of a NON-energy
 * "ultimate" (`liberationCost` ≤ 0 / energyMax 0 — Lucilla, Phrolova, whose
 * liberation-tagged steps are enhanced on-field attacks) get 0 rather than
 * freezing once per step and collapsing gameTime toward 0. `liberationCost` is
 * the caster's energyMax (baseStats), passed by the sim.
 *
 * The result is CLAMPED to `stepDuration` when one is supplied: a measured
 * TimeStopRequest can outlast the cancel point (Carlotta's Liberation regains
 * control at 3.03s but stays frozen to 3.90s), i.e. the freeze spills into the
 * NEXT action — which a per-step model cannot represent. Left unclamped the
 * step advances gameTime by a negative amount and the clock runs backwards.
 * Clamping is also the conservative direction (never inflates DPS).
 *
 * Freeze is resolved per SKILL here; counting it once per ANIMATION across a
 * rotation is resolveFreezeSchedule's job (see there).
 */
export function resolveFreezeTime(skillDef, dataset, stepDuration = 0, liberationCost = null) {
    const clamp = (freeze) => stepDuration > 0 ? Math.min(freeze, stepDuration) : freeze;
    if (typeof skillDef?.freezeTime === 'number' && skillDef.freezeTime >= 0) {
        return clamp(skillDef.freezeTime);
    }
    const map = dataset?.skillMap || {};
    const fromDefaults = map._defaults?.freezeTimeBySkillType?.[skillDef?.skillType];
    if (typeof fromDefaults === 'number' && fromDefaults >= 0) return clamp(fromDefaults);
    const fraction = map._defaults?.freezeFractionBySkillType?.[skillDef?.skillType]
        ?? HARDCODED_FREEZE_FRACTIONS[skillDef?.skillType];
    if (typeof fraction !== 'number' || fraction < 0 || stepDuration <= 0) return 0;
    // Cinematic-Liberation gate (non-liberation freeze types, none today, skip it).
    if (skillDef?.skillType === 'liberation'
        && (skillDef.consumesResource === false || !(liberationCost > 0))) return 0;
    return stepDuration * fraction;
}

/**
 * Per-rotation-index freeze windows, with ONE ANIMATION'S FREEZE COUNTED ONCE.
 *
 * A measured freeze belongs to the animation that carries the notify, not to
 * the dataset key — and several keys routinely resolve to one animation, either
 * because one cast deals several named damage rows (Jinhsi's Incandescence
 * fires both Solar Flare and Stella Glamor off `AM_Skill02`) or because the
 * extraction's join is coarser than the kit. Charging each such step the full
 * freeze counts a single 2.2s animation as 4.4s of stopped clock, which
 * inflates DPS — the unsafe direction, since freeze SHRINKS the denominator.
 *
 * So a `freezeSource` (preprocess.mjs stamps the montage path / row id beside
 * the freeze) pays out once per rotation. A repeated key is a genuine RE-cast
 * and keeps freezing every time; it is only DIFFERENT keys sharing one source
 * that collapse. Over-counting realTime is left alone by contrast — it deflates
 * DPS, the safe direction.
 *
 * @returns {number[]} freeze seconds per rotation index (0 for echo/unknown steps)
 */
export function resolveFreezeSchedule(rotation, skillMap, dataset, liberationCost = null, resonator = null) {
    const creditedTo = new Map();   // freezeSource → the key that already paid it
    // Tune Break stops the combat clock for its whole animation — measured, not
    // inferred: every one of the 56 rows carries a TimeStopRequest window that
    // covers the animation, alongside a general-invincibility tag for the same
    // span and interrupt level 11. It is not in the skill map, so the schedule
    // reads it off the resonator's own node.
    // Clamped to the step's own length, exactly as resolveFreezeTime clamps
    // every other measured freeze: the TimeStopRequest window runs to the end of
    // the ANIMATION while the step ends at the actionable point, so the raw
    // value can exceed the step by ~15ms and drive gameTime negative.
    const tuneBreakFreeze = Math.min(
        resonator?.tuneBreak?.freezeTime ?? 0, tuneBreakStepTimeOf(resonator));
    return (rotation ?? []).map(key => {
        if (key === TUNE_BREAK_STEP_KEY) return tuneBreakFreeze > 0 ? tuneBreakFreeze : 0;
        const skillDef = skillMap?.[key];
        if (!skillDef) return 0;
        const freeze = resolveFreezeTime(skillDef, dataset, resolveStepDuration(skillDef, dataset), liberationCost);
        if (!(freeze > 0) || !skillDef.freezeSource) return freeze > 0 ? freeze : 0;
        if (!creditedTo.has(skillDef.freezeSource)) creditedTo.set(skillDef.freezeSource, key);
        return creditedTo.get(skillDef.freezeSource) === key ? freeze : 0;
    });
}

// Regex classifying an echo's active-skill by its description prefix
// (maintainer-verified in-game 2026-07-24): a "Transform" echo makes you BECOME
// and control the echo → it LOCKS the resonator for its animation, so its step
// occupies timeline time. Everything else — "Summon" (a helper that fights
// alongside while you keep acting) and direct-attack echoes — casts in PARALLEL
// (fact 3), contributing damage + energy at ZERO timeline time.
const ECHO_TRANSFORM_DESC = /^\s*transform/i;

/**
 * Timeline time an echo's `__echo__` step occupies. Transformation echoes (desc
 * starts with "Transform") LOCK the resonator → ECHO_CAST_TIME (the last
 * fabricated timing constant in the engine: echo animations live in the Monster
 * asset tree, which the resonator-timing extraction never covered, and the real
 * transform sequence is longer — so this under-counts, conservatively). All
 * other echoes are parallel → 0.
 *
 * Takes an echo DEFINITION so the sim and the opener classify identically —
 * they disagreed until 2026-07-30, the opener charging every echo the full
 * ECHO_CAST_TIME including the ~115 parallel ones.
 */
export function echoStepTimeOf(echoDef) {
    return ECHO_TRANSFORM_DESC.test(echoDef?.activeSkill?.desc ?? '') ? ECHO_CAST_TIME : 0;
}

/** echoStepTimeOf for the build's slot-0 echo. */
export function resolveEchoStepTime(build, dataset) {
    const slotZeroEcho = build?.echoes?.[0];
    return echoStepTimeOf(slotZeroEcho ? dataset?.echoes?.find(echo => echo.id === slotZeroEcho.id) : null);
}

// The complete provenance vocabulary — one per pipeline tier
// (docs/TIMING_MODEL.md "The pipeline"). 'imported' (Maygi's sheets) and
// 'frame-counted' (yt-dlp/ffmpeg footage) were removed 2026-07-31 along with
// the sourcing ladder they belonged to: both would introduce a number nobody
// can re-derive, sitting indistinguishable beside extracted ones. Anything
// outside this set is rejected, not passed through.
const TIMING_SOURCES = new Set(['extracted', 'curated', 'estimated']);

/**
 * Resolve the provenance of a skill's timing data (stepDuration/freezeTime), per
 * docs/TIMING_MODEL.md's required `timingSource` field — so downstream UI/output
 * never presents a fabricated number as if it were measured. 'extracted' (read
 * from the game's own animation assets) covers most of the roster; 'curated' is
 * a maintainer pin in data/timing-overrides.json — a decision about WHICH
 * animation a key resolves to, never a hand-written time. Defaults to
 * 'estimated' — the per-type HARDCODED_STEP_DURATIONS fallback, still the
 * honest answer for the steps extraction could not reach (summon / DoT / field
 * damage with no player animation to measure).
 */
export function resolveTimingSource(skillDef, dataset) {
    if (TIMING_SOURCES.has(skillDef?.timingSource)) return skillDef.timingSource;
    const map = dataset?.skillMap || {};
    const fromDefaults = map._defaults?.timingSourceBySkillType?.[skillDef?.skillType];
    if (TIMING_SOURCES.has(fromDefaults)) return fromDefaults;
    return 'estimated';
}

/**
 * Stamp step.gameStartTime/step.gameEndTime from each step's realTime
 * (startTime/endTime) and freezeTime, in place. Must be called on steps in
 * ascending realTime order (the natural order they're simulated in).
 *
 * timingMode:
 *   'toa'  — ToA-benchmark convention (default): freezeTime is honored,
 *            gameTime pauses during a frozen animation.
 *   'open' — open-world / non-timed convention: freezeTime is ignored
 *            (per docs/TIMING_MODEL.md's scope note), gameTime === realTime.
 *
 * @returns {number} total freeze consumed (0 in 'open' mode; in 'toa' mode
 *   the summed Liberation-animation freeze).
 */
export function deriveGameTimes(steps, timingMode = 'toa') {
    let freezeSum = 0;
    for (const step of steps) {
        step.gameStartTime = step.startTime - freezeSum;
        if (timingMode === 'toa') freezeSum += step.freezeTime ?? 0;
        step.gameEndTime = step.endTime - freezeSum;
    }
    return freezeSum;
}

// Per-step real + game start/end times (seconds from rotation start), computed
// in a cheap upfront pass so computeStateTimeline can resolve exit.mode
// 'seconds' states (a real elapsed-time expiry, e.g. Cantarella's Mirage
// lasting 8s) BEFORE the main walk runs, and so the walk can decay effect
// 'seconds' windows against gameTime. Mirrors the stepDuration/freezeTime
// resolution the main walk applies per step kind — kept separate rather than
// fed back into the main loop to avoid touching its established branching.
// gameStart/gameEnd mirror deriveGameTimes exactly (a step's own freeze counts
// against its gameEnd, not its gameStart), so the two clocks agree per step.
// The returned `freeze` array is the once-per-animation schedule (see
// resolveFreezeSchedule) and is what the main walk stamps on each step, so the
// pre-pass and the walk can never disagree about a step's freeze.
function computeStepTimes(rotation, skillMap, dataset, timingMode = 'toa', liberationCost = null, echoStepDuration = 0, resonator = null, carryInStates = null) {
    const start = [], end = [], gameStart = [], gameEnd = [];
    const freeze = resolveFreezeSchedule(rotation, skillMap, dataset, liberationCost, resonator);
    const tuneBreakDuration = tuneBreakStepTimeOf(resonator);
    // A TIME-INDEPENDENT state pre-pass, for `whenState` timing-variant rules
    // only. The full timeline cannot be built here — it takes these very step
    // times as input, to expire a 'seconds' state — so this runs the SAME
    // function without them, which its docstring explicitly allows. That is
    // exact for the only exit modes a `whenState` rule may name
    // (TIME_INDEPENDENT_EXIT_MODES, asserted by tests/timing-variant.test.mjs),
    // so the answer here and the one the main walk reads off the full timeline
    // are the same answer, not two.
    const statesForTiming = computeStateTimeline(
        rotation, skillMap, stateDefsForResonator(resonator?.id), null, carryInStates).activeAt;
    let time = 0, freezeSum = 0;
    for (let i = 0; i < rotation.length; i++) {
        const key = rotation[i];
        // A key flagged needsStateModel (data/timing-overrides.json) carries
        // several measured candidates; TIMING_VARIANT_RULES picks the one its
        // rule matches — the PRECEDING step's skillType, or a live state. Every
        // other key is unaffected: timingVariantFor returns null without a rule.
        const variant = skillMap[key]
            ? timingVariantFor(resonator?.id, key, skillMap[key], rotation, i, skillMap, statesForTiming[i])
            : null;
        // Echo step time: 0 for parallel echoes, ECHO_CAST_TIME for a
        // transformation echo that locks the resonator (resolveEchoStepTime).
        const stepDuration = key === ECHO_STEP_KEY ? echoStepDuration
            : key === TUNE_BREAK_STEP_KEY ? tuneBreakDuration
            : variant ? Math.max(variant.stepDuration ?? 0, variant.resolvesAt ?? 0)
            : skillMap[key] ? resolveStepDuration(skillMap[key], dataset) : 0;
        start.push(time);
        gameStart.push(time - freezeSum);
        if (timingMode === 'toa') freezeSum += freeze[i];
        time += stepDuration;
        end.push(time);
        gameEnd.push(time - freezeSum);
    }
    return { start, end, gameStart, gameEnd, freeze };
}

/**
 * The chain/inherent effects live when a hit lands `offset` seconds into the
 * step (#111), or null when the step-start answer holds for every hit. Only a
 * 'seconds' window depends on the time, and inside a step it can only run out
 * (its trigger fired on an earlier step), so the answer is needed only when
 * one is live at the step start. Returns `stepEffects` itself while nothing
 * has changed, so resolveTimedSkill prices those hits once.
 *
 * Simplification (CLAUDE.md, "Effects exact, timing within budget"): the
 * step's freeze is placed at its start, so a hit's game time is
 * gameStart + max(0, offset − freeze) (buff-windows.js hitWindowTime reads
 * the same rule). Cost: unmeasured.
 *
 * @param {Array<{effect, key, activeUntil?}>} stepDetailed  effectsActiveAtStepDetailed at the step start
 */
export function effectsAtHitFor(skillDef, stepDetailed, gameStart, freezeTime) {
    if (!skillDef?.hitTimes || !stepDetailed.some(entry => entry.activeUntil != null)) return null;
    const stepEffects = stepDetailed.map(({ effect }) => effect);
    const byKeys = new Map();
    return offset => {
        const time = hitGameTime(gameStart, offset, freezeTime);
        const live = stepDetailed.filter(entry => entry.activeUntil == null
            || isActiveOnHit({ window: { start: -Infinity, end: entry.activeUntil } }, { time }));
        if (live.length === stepDetailed.length) return stepEffects;
        const keys = live.map(({ key }) => key).join('|');
        if (!byKeys.has(keys)) byKeys.set(keys, live.map(({ effect }) => effect));
        return byKeys.get(keys);
    };
}

/** The received crit / flat-ATK windows live at game time `time`, as step effects. */
function receivedStatEffectsAt(windows, time) {
    return windows.filter(window => isActiveOnHit({ window }, { time }))
        .map(window => ({ effect: { stat: window.bonusKind, value: window.bonusPct }, key: window.buffKey, activeUntil: window.end }));
}

function hitGameTime(gameStart, offset, freezeTime) {
    return gameStart + Math.max(0, offset - (freezeTime ?? 0));
}

/** The amplify entries live at game time `time`: one with `activeUntil` (an Outro grant, #90) ends there. */
function amplifyLiveAt(amplify, time) {
    const live = amplify.filter(entry => entry.activeUntil == null
        || isActiveOnHit({ window: { start: -Infinity, end: entry.activeUntil } }, { time }));
    return live.length === amplify.length ? amplify : live;
}

/**
 * The amplify entries live when a hit lands `offset` seconds into the step,
 * or null when none of them can run out. Entries only run out, so the live
 * set is fixed by its size; each set is built once.
 */
function amplifyAtHitFor(skillDef, stepAmplify, gameStart, freezeTime) {
    if (!skillDef?.hitTimes || !stepAmplify.some(entry => entry.activeUntil != null)) return null;
    const bySize = new Map([[stepAmplify.length, stepAmplify]]);
    return offset => {
        const live = amplifyLiveAt(stepAmplify, hitGameTime(gameStart, offset, freezeTime));
        if (!bySize.has(live.length)) bySize.set(live.length, live);
        return bySize.get(live.length);
    };
}

/**
 * resolveTimedSkill's per-hit arguments for one step (#111); `freezeTime`
 * counts only where the clock honours it. Timed per step instead:
 *   - a timing variant: another animation than the one the hit times were
 *     measured on;
 *   - a step whose animation's freeze was paid on another step
 *     (resolveFreezeSchedule: one animation freezes once). Its hits land inside
 *     that freeze in the game, where no buff runs out, but the step has no
 *     freeze to place them in (Jinhsi's Stella Glamor after Solar Flare; data
 *     plus maintainer observation, 2026-12-06).
 */
function hitTimingArgs(skillDef, timingVariant, stepDetailed, stepAmplify, gameStart, freezeTime, timingMode) {
    const freezePaidElsewhere = skillDef.freezeTime > 0 && !(freezeTime > 0);
    const timedDef = (timingVariant || freezePaidElsewhere) && skillDef.hitTimes ? { ...skillDef, hitTimes: undefined } : skillDef;
    const frozen = timingMode === 'toa' ? freezeTime : 0;
    return { skillDef: timedDef, effectsAtHit: effectsAtHitFor(timedDef, stepDetailed, gameStart, frozen),
             amplifyAtHit: amplifyAtHitFor(timedDef, stepAmplify, gameStart, frozen) };
}

/** A damaging step whose hits carry no times is timed per step, and says so (#111). */
function hitTimingReasonOf(step) {
    return step.resolved?.hits.length && !step.resolved.hits.some(hit => hit.instances) ? 'noPerHitTime' : undefined;
}

// Liberation cost comes from the legacy RoleInfo-sourced baseStats table —
// `null` when unknown for this resonator (a data gap), never fabricated.
function liberationCostOf(resonatorId, dataset) {
    return dataset?.baseStats?.[String(resonatorId)]?.energyMax ?? null;
}

/**
 * The inputs every walk over one build's rotation shares: the rotation as the
 * game plays it, its step clock, its state timeline and its gauge levels.
 *
 * simulateRotation reads its walk from here, and so does the rotation checker
 * (rotation-check.js). The two therefore hold the same gauge level at every
 * step by construction: same chain-resolved definitions, same start levels,
 * same step times and live states for a gauge that fills on a clock.
 *
 * @param {object} args
 * @param {object} args.build
 * @param {object} args.dataset
 * @param {string[]} [args.rotation] — the steps to walk; build.rotation by default
 * @param {'toa'|'open'} [args.timingMode]
 * @param {Map<string, number>|null} [args.carryInResources] — gauge levels held already
 * @param {Map<string, number>|null} [args.carryInResourceTicks] — tick clock run already
 * @param {Map<string, object>|null} [args.carryInStates] — carried states held already (#33, #134)
 * @param {Map<string, object>|null} [args.carryInIncomeLedgers] — team-wide income ledgers (rotation-resources.js)
 * @param {Array<object>|null} [args.teamHits] — teammates' hits over this rotation, segment clock (team-sim)
 */
export function rotationWalkSetup({ build, dataset, rotation: authored = build?.rotation, timingMode, carryInResources, carryInResourceTicks, carryInStates = null, carryInIncomeLedgers, teamHits = null }) {
    const resonatorId = build?.resonatorId;
    const chainLevel = build?.chain ?? 0;
    // A step can name a skill the build's chain level has not created — Lupa's
    // reference rotation casts her S6-only "Dance With the Wolf: Climax", which
    // inflated an S0 run of it by 8.13%. Substitute rather than drop: the player
    // presses the same input and the game decides which move comes out.
    const { rotation, substitutions: chainLockedSubstitutions } =
        resolveChainLockedRotation(Array.isArray(authored) ? authored : [], resonatorId, chainLevel);
    const skillMap = effectiveSkillMap(dataset, resonatorId) ?? {};
    const resonator = dataset?.resonators?.find(entry => entry.id === resonatorId) ?? null;
    const liberationCost = liberationCostOf(resonatorId, dataset);
    const echoStepDuration = resolveEchoStepTime(build, dataset);
    const stepTimes = computeStepTimes(rotation, skillMap, dataset, timingMode, liberationCost, echoStepDuration, resonator, carryInStates);
    const stateDefs = stateDefsForResonator(resonatorId, chainLevel);
    let stateTimeline = computeStateTimeline(rotation, skillMap, stateDefs, stepTimes, carryInStates);
    // Curated non-energy gauges (Changli's Enflamement, Sigrika's Full Stop).
    const resourceDefs = resourceDefsForResonator(resonatorId, dataset, chainLevel);
    // `carryInResources` is what these gauges already held — a member's turn is
    // simulated as several rotations (team-sim runs the auto-injected Intro as
    // its own segment) and a gauge does not reset between them.
    // A gauge can also fill on a CLOCK (Denia's inherent restores Dark Core and
    // Void Particle every 12s). The walk needs the same two things the state
    // walk needed — per-step gameTime, and which states are live — plus how far
    // this member's ticker already ran in earlier segments of the fight.
    const resourceContext = {
        stepTimes,
        activeStates: stateTimeline.activeAt,
        tickPhases: carryInResourceTicks,
        incomeLedgers: carryInIncomeLedgers,
        ownEchoName: equippedEchoName(build, dataset),
        damageHits: withTeamHits(damageHitsOf(rotation, skillMap, dataset, resonatorId, stepTimes), teamHits, stepTimes),
        energyHits: energyHitsOf(rotation, skillMap, stepTimes),
    };
    // A state a gauge opens (Rebecca's A Girl Gets What She Wants!) or ends (Camellya's
    // Budding Mode) is known only once that gauge is walked.
    if (stateDefs.some(def => def.exit?.onGaugeEmpty || def.enter?.onGaugeFull)) {
        stateTimeline = computeStateTimeline(rotation, skillMap, stateDefs, stepTimes, carryInStates, {
            gaugeEmptiedAt: computeResourceEmptiedAt(rotation, resourceDefs, carryInResources, resourceContext),
            gaugeOpenings: computeResourceOpenings(rotation, resourceDefs, carryInResources, resourceContext),
        });
        resourceContext.activeStates = stateTimeline.activeAt;
    }
    return {
        rotation, chainLockedSubstitutions, skillMap, resonator, liberationCost,
        echoStepDuration, stepTimes, stateDefs, stateTimeline, resourceDefs, resourceContext,
        resourceLevels: computeResourceTimeline(rotation, resourceDefs, carryInResources, resourceContext),
    };
}

/**
 * The rotation's negative-status lane. A status runs on its own formula and
 * fires off the enemy timeline, not on any one step, so it is its own block
 * rather than folded into stepDamage, which must stay the sum of that cast's
 * hits. Solo, the rotation builds its own enemy timeline and the total counts
 * it. Inside a team (`sharedEnemy`) the team owns the one enemy timeline and
 * prices it once when the run ends, so a segment prices none (CLAUDE.md,
 * "Status damage is priced once, on one enemy timeline").
 */
function statusLaneOf({ sharedEnemy, steps, fieldSteps, build, resonator, dataset, target, stateWindows, trail }, hitDamage) {
    if (sharedEnemy) return { statusDamage: null, statusTotal: null, totalDamage: hitDamage };
    const statusDamage = soloStatusDamage({ steps, fieldSteps, build, resonator, dataset, target, trail,
        amplifies: statusAmplifyWindows(stateWindows, build, resonator) });
    return { statusDamage, statusTotal: statusDamage.total, totalDamage: hitDamage + statusDamage.total };
}

/**
 * The hits beside the rotation that land before it ends: those of a field its own casts spawn
 * (`fieldSummons`, off-field.js fieldHitTimes) and its Tune Concord responses. Each is its own step and
 * takes no time. Inside a team (`sharedEnemy`) team-sim prices them on the team's clock, so a segment prices none.
 * Simplification (CLAUDE.md, "Effects exact, timing within budget"): a hit reads buffs, states and gauges
 * as they stand at the end of the cast it lands in. Cost: 0.00 % on Denia's reference rotation (S0-S6, against reading them at the cast's start).
 */
function fieldStepsOf(simulation, { steps, rotation, resonator, tuneStrain }) {
    const { build, sharedEnemy } = simulation;
    if (sharedEnemy || !steps.length) return [];
    const casts = steps.map(step => ({ skillKey: step.skillKey, bulletHold: 0,
        startTime: step.gameStartTime, endTime: step.gameEndTime, realStartTime: step.startTime, realEndTime: step.endTime }));
    const end = steps[steps.length - 1].gameEndTime;
    const fieldHits = (resonator?.fieldSummons ?? []).flatMap(field => fieldHitTimes(casts, field, build.chain ?? 0)
        .map(hit => ({ time: hit.time, skillKey: hit.skillKey ?? field.skillKey, name: field.name })));
    const responses = soloConcordResponses(simulation, { steps, resonator })
        .map(response => ({ ...response, name: TUNE_CONCORD_RESPONSE }));
    return [...fieldHits, ...responses].filter(hit => hit.time < end).map(({ time, skillKey, name }) => {
        const castCount = steps.findIndex(step => step.gameEndTime > time) + 1;
        const priced = simulateRotation({ ...simulation, sharedEnemy: true, tuneStrainAmplify: tuneStrain,
            build: { ...build, rotation: [...rotation.slice(0, castCount), skillKey],
                rotationMeta: [...(build.rotationMeta ?? []).slice(0, castCount), {}] } });
        const realTime = realTimeAt(steps, time);
        return { ...priced.steps[castCount], startTime: realTime, endTime: realTime,
            gameStartTime: time, gameEndTime: time, stepDuration: 0, freezeTime: 0,
            offField: true, fieldSummon: name };
    });
}

/** The Tune Concord responses a rotation triggers on its own (#164), on game time. */
function soloConcordResponses({ build, dataset }, { steps, resonator }) {
    const gameSteps = steps.map(step => ({ ...step, startTime: step.gameStartTime, endTime: step.gameEndTime }));
    const breaks = gameSteps.filter(step => step.skillKey === TUNE_BREAK_STEP_KEY)
        .map(({ startTime, endTime }) => ({ start: startTime, end: endTime }));
    if (!breaks.length) return [];
    const { resonatorId, resonanceMode = null, chain = 0, level } = build;
    return tuneConcordResponses({
        members: [{ resonatorId, resonanceMode }], breaks,
        applications: applicationsFromSteps(gameSteps, statusesInflictedBy(resonator, dataset, resonanceMode), resonatorId,
            level, statusApplyRules(resonatorId, resonanceMode, dataset, chain)),
        hits: gameSteps.flatMap(landedHitsOf).map(hit => ({ ...hit, resonatorId })),
    });
}

/** A hit `offset` seconds into step `stepIndex`, on segment gameTime, clipped to the step's gameTime end. */
function stepHitAt(stepTimes, stepIndex, offset) {
    const start = stepTimes.gameStart[stepIndex];
    return Math.min(start + offset, Math.max(start, stepTimes.gameEnd[stepIndex]));
}

/**
 * Each step's damage hits as `{ at, element }` on segment gameTime, for gauge
 * income paid on a hit. A row with per-hit times lands on them; otherwise the
 * step's rows land at its first damage. A frozen (Liberation) step lands at its start.
 * Simplification (CLAUDE.md, "Effects exact, timing within budget"): a hit is clipped to its
 * step's gameTime end. Cost: 0.00% on Jinhsi's reference rotation (passes 1-3; unclipped and
 * all-at-step-start give the same Incandescence at Stella Glamor).
 */
function damageHitsOf(rotation, skillMap, dataset, resonatorId, stepTimes) {
    const damageRows = dataset?.damageTable?.[String(resonatorId)];
    return rotation.map((key, i) => {
        const rows = (skillMap[key]?.damageIds ?? [])
            .map(id => damageRows?.find(row => row.id === id)).filter(Boolean);
        if (!rows.length) return [];
        const offsets = rows.length === 1 && skillMap[key].hitTimes
            ? skillMap[key].hitTimes.map(hit => hit.at) : [skillMap[key].firstDamageAt ?? 0];
        return rows.flatMap(row => offsets.map(offset => ({ at: stepHitAt(stepTimes, i, offset), element: row.element, skillKey: key })));
    });
}

/**
 * Teammates' hits (segment clock) added to the step they land during, at that
 * step's gameTime start, ahead of the step's own hits.
 */
function withTeamHits(damageHits, teamHits, stepTimes) {
    if (!teamHits?.length || !damageHits.length) return damageHits;
    const merged = damageHits.map(hits => [...hits]);
    for (const hit of teamHits) {
        let index = 0;
        while (index + 1 < merged.length && stepTimes.gameStart[index + 1] <= hit.at) index++;
        merged[index].unshift({ ...hit, at: stepTimes.gameStart[index] });
    }
    return merged;
}

/** The name of the echo an `__echo__` step casts (slot 0), or null when the step casts nothing (resolveEchoSkill). */
function equippedEchoName(build, dataset) {
    const slotZeroEcho = build?.echoes?.[0];
    const echoDef = slotZeroEcho ? dataset?.echoes?.find(echo => echo.id === slotZeroEcho.id) : null;
    return echoDef?.activeSkill?.rateByLevel?.length ? echoDef.name : null;
}

/**
 * Each step's damage instances that move a gauge, as `{ at, energy }` on segment
 * gameTime (`hitEnergy`, one per hit-map instance). An instance lands on its
 * own hit time when the key's `hitTimes` count its instances one for one.
 * Simplification (CLAUDE.md, "Effects exact, timing within budget"): otherwise every
 * instance lands at the step's first damage, clipped to the step's gameTime end.
 * Cost: 0.00% on every reference rotation (no effect reads a gauge these hits move; measured 2026-12-22).
 */
function energyHitsOf(rotation, skillMap, stepTimes) {
    return rotation.map((key, i) => {
        const hitEnergy = skillMap[key]?.hitEnergy;
        if (!hitEnergy) return [];
        const hitTimes = skillMap[key].hitTimes;
        const offsetOf = (k) => (hitTimes?.length === hitEnergy.length ? hitTimes[k].at : skillMap[key].firstDamageAt ?? 0);
        return hitEnergy.flatMap((energy, k) => (energy ? [{ at: stepHitAt(stepTimes, i, offsetOf(k)), energy }] : []));
    });
}

/**
 * Walk the build's rotation and produce a step-by-step damage breakdown.
 *
 * @param {object} args
 * @param {object} args.build
 * @param {object} args.dataset    - loaded dataset (includes skillMap)
 * @param {object} args.target     - { level, atkLv, resistances }
 * @returns {SimResult}
 *
 * SimResult shape:
 *   {
 *     steps: [{
 *       index, skillKey, label, skillType,
 *       stepDuration,                 // seconds
 *       startTime, endTime,       // seconds from rotation start
 *       stepDamage,               // expected damage for this step
 *       stepCrit, stepNonCrit,
 *       hitCount,                 // game hits landed (#94); null when a row's count is unknown
 *       cumulativeDamage,         // running total after this step
 *       resolved,                 // full ResolvedSkill from skill.js
 *       missing,                  // true if the skill key isn't in skillMap
 *     }],
 *     fieldSteps,                 // one step per hit of a field the casts spawned, outside `steps`
 *     statusDamage,               // solo enemy timeline's lane; null when sharedEnemy
 *     totals: {
 *       damage, crit, nonCrit,     // damage = skillDamage + fieldDamage + statusDamage
 *       fieldDamage,              // hits of a field the casts spawned (fieldSteps); 0 when sharedEnemy
 *       skillDamage, statusDamage, // statusDamage null when sharedEnemy
 *       time,                     // sum of actionable-at times in seconds
 *       dps,                      // damage / time (0 when time is 0)
 *       hits,                     // game hits across all steps; null when any step's is unknown
 *       stepCount,                // number of rotation steps simulated
 *       missingSteps,             // count of rotation steps with no skill data
 *     },
 *     stats,                       // resolveTotalStats(build, dataset) snapshot
 *     energyTrace: [{              // P11.5 — informational only, never gates stepDamage
 *       stepIndex, energyBefore, energyAfter,
 *       liberationCastable,        // bool at a liberation step, else null (n/a)
 *       rawGen,                    // base (pre-ER) energy generated by this step
 *       rawConcertoGen,            // base Concerto (swap gauge) generated by this step
 *       isLiberation,              // true at a liberation cast (even if cost unknown)
 *     }],
 *   }
 */
export function simulateRotation(simulation) {
    const { build, dataset, target, amplifyContext = null, enemyStatuses = null, teamBuffs = null, externalBuffWindows = null, timingMode = 'toa', carryInFires = null, carryInResources = null, carryInResourceTicks = null, carryInStates = null, carryInIncomeLedgers = null, teamHits = null, tuneStrainAmplify = null, tuneHistory = null, sharedEnemy } = simulation;
    const stats = resolveTotalStats(build, dataset, enemyStatuses, teamBuffs);

    // Gear's per-hit amplify and target modifiers (static-hit-inputs.js): the
    // stat / DMG-bonus parts already applied in resolveTotalStats; amplify is
    // applied per hit so it only multiplies the matching element / type. Outro
    // amplify comes first and team-wide amplify (L3) after, on the same path.
    const gearInputs = staticHitInputs({ build, dataset, enemyStatuses });
    const effectiveAmplify = [...(amplifyContext ?? []), ...gearInputs.amplify, ...amplifyScopesOf(teamBuffs ?? {})];
    const externalTargetContext = gearInputs.targetMods;
    const wResonator = dataset?.resonators?.find(resonator => resonator.id === build?.resonatorId);

    // The rotation as the game plays it, its clock, its states and its gauges:
    // the rotation checker reads the same object (rotation-check.js).
    const {
        rotation, chainLockedSubstitutions, skillMap, resonator, liberationCost,
        echoStepDuration, stepTimes, stateDefs, stateTimeline, resourceDefs, resourceContext, resourceLevels,
    } = rotationWalkSetup({ build, dataset, timingMode, carryInResources, carryInResourceTicks, carryInStates, carryInIncomeLedgers, teamHits });

    // ── Tune Strain chain (src/core/tune-break.js) ───────────────────────────
    // A Tune Break on a target carrying Tune Strain - Shifting makes it
    // Interfered, and a responder's Tune Break Boost then pays out per stack.
    // Solo, the team is one member: the cap is its own +1, and both the mark and
    // the Tune Break have to come from this rotation. `tuneStrainAmplify` lets
    // team-sim hand in the team-wide result instead of re-deriving it here.
    const tuneStrainChain = tuneStrainAmplify != null ? null : resolveTuneStrain({
        members: [{ resonatorId: build?.resonatorId, chain: build?.chain ?? 0,
            resonanceMode: build?.resonanceMode ?? null, rotation }],
        dataset,
        tuneBreaks: rotation.filter(key => key === TUNE_BREAK_STEP_KEY).length,
        shifting: !!wResonator && statusesInflictedBy(wResonator, dataset, build?.resonanceMode ?? null)
            .has('tune_strain'),
    });
    const tuneStrain = tuneStrainAmplify
        ?? tuneStrainChain?.perMember.get(build?.resonatorId)?.amplify ?? 0;
    if (tuneStrain > 0) {
        // "increases X's total DMG against the target" — total is total, so it
        // enters the same All-DMG amplify bucket an Outro uses.
        effectiveAmplify.push({ scope: { type: 'element', elementId: null }, value: tuneStrain });
    }

    const steps = [];
    // Aemeath's Rupturous Trail as the first `castCount` casts leave it (#136).
    const trailAfter = (castCount) => (hasRupturousTrail(build) ? rupturousTrail({ build, resonator, dataset, history: tuneHistory,
        breakKey: TUNE_BREAK_STEP_KEY, steps: rotation.slice(0, castCount).map((skillKey, index) => ({ ...steps[index], skillKey,
            startTime: stepTimes.gameStart[index], endTime: stepTimes.gameEnd[index] })) }) : null);
    let cursor = 0;
    let totalCrit = 0;
    let totalNonCrit = 0;
    let totalHits = 0;
    let missingSteps = 0;

    // ── P11.5 — energy trace (P12 prerequisite) ────────────────────────────────
    // Purely informational: tracks whether the rotation, as authored, had
    // enough energy for each Liberation cast. Never gates stepDamage — see
    // docs/history/archive/P12-PREREQ-ENERGY-CHECK.md §3b. Starting energy is 0 (documented
    // cold-start convention). `liberationCost` comes from rotationWalkSetup.
    let energyCursor = 0;
    const energyTrace = [];

    // ── Per-step chain/inherent effect resolution (P11 §A) ────────────────────
    // Effects resolve from the rotation via trigger × window — one path for the
    // build and team sims. Precompute the state timeline (for stateBound windows)
    // and the unlocked effect pool, then track trigger fires AS WE WALK so each
    // step sees only buffs granted by EARLIER casts (a cast never buffs its own
    // step — the documented approximation). The state timeline comes from
    // rotationWalkSetup.
    const unlocked = unlockedEffects(build, resonator);
    // User-supplied stack counts for effects whose count the rotation cannot
    // describe (enemy-status counts, team-composition counters, uncurated
    // gauges). Constant across the rotation, so it is resolved once.
    const manualStacks = manualStacksFrom(build);
    // What each step SPENDS, for a "for each [X] consumed" multiplier. Separate
    // from the level series because the two answer different questions on the
    // same step — see computeResourceConsumption.
    const resourceConsumed = computeResourceConsumption(rotation, resourceDefs, carryInResources, resourceContext);
    const gaugeConcerto = computeResourceConcerto(rotation, resourceDefs, carryInResources, resourceContext);

    // Stacks a kit inflicts on the TARGET whose applications are rate-limited
    // per source skill (Galbrena's Fated End: one per listed skill every 5s,
    // cap 4, 5.5s each). Not a gauge — it decays, and the limit is per SOURCE,
    // so neither RESOURCE_DEFS nor a castMatch count can express it. Keyed on
    // gameTime like everything else, so a Liberation freeze pauses both clocks.
    const targetStacks = computeTargetStackTimeline(
        rotation, targetStackDefsForResonator(build?.resonatorId), stepTimes);

    // Trigger-fire tracking, keyed by phrase-type. Updated after each step.
    //
    // `carryInFires` seeds these with fires that happened BEFORE this rotation
    // started, at NEGATIVE local times (team-sim: a member's previous pass).
    // A 'seconds' window is evaluated from when its trigger last fired, so
    // seeding the ledger is all it takes for a buff to still be running when a
    // member swaps back in — no window has to be forced open, and the freeze-
    // aware gameTime semantics keep working unchanged. Only the last-fire times
    // carry: fire COUNTS deliberately do not, because "the Nth cast" triggers
    // would then read a different number on every pass.
    const firedTypes = new Set();
    const lastFireEndByType = new Map(carryInFires?.types ?? []);
    const fireCountByType = new Map();
    // Same tracking, keyed by the EXACT rotation step key (not the broad
    // skillType category) — for triggers that must distinguish between sibling
    // moves sharing a category (e.g. Changli's True Sight Conquest/Charge vs.
    // her base True Sight Capture, all skillType:'skill'). See trigger.skillKeys
    // in buffs.js's castMatch resolution.
    const firedKeys = new Set();
    const lastFireEndByKey = new Map(carryInFires?.keys ?? []);
    const fireCountByKey = new Map();
    // Records a cast so LATER steps' triggers see it. `endTime` is the freeze-aware
    // gameEnd, so a 'seconds' window decays on the in-game clock.
    const registerFire = (skillKey, phraseTypes, endTime) => {
        for (const phraseType of phraseTypes) {
            firedTypes.add(phraseType);
            lastFireEndByType.set(phraseType, endTime);
            fireCountByType.set(phraseType, (fireCountByType.get(phraseType) ?? 0) + 1);
        }
        firedKeys.add(skillKey);
        lastFireEndByKey.set(skillKey, endTime);
        fireCountByKey.set(skillKey, (fireCountByKey.get(skillKey) ?? 0) + 1);
    };
    const derivedSources = derivedSourcesOf(stats);
    const derivedSourcesByFireEnd = new Map();   // cast end → the stats a snapshotting grant took there
    const derivedValues = new Map();   // slot key → a derived effect with its value, for the effect windows
    const receivedStatWindows = (externalBuffWindows ?? []).filter(isStepStatWindow);
    const condNamesByStep = [];   // conditional buff names active at each step index
    // per step: the ACTIVE kit DEF-ignore / RES-shred clauses, for the status lane
    const targetEffectsByStep = [];
    const effectKeysByStep = [];  // per step: Set of ACTIVE conditional effect slot keys (for effect windows)

    for (let i = 0; i < rotation.length; i++) {
        const skillKey = rotation[i];

        // Resolve which chain/inherent effects are active at THIS step (trigger ×
        // window, from earlier casts + the state timeline), scaled by stacks.
        // Evaluated for EVERY step — echo/missing steps too — so effect windows
        // and the buff timeline don't artificially break across steps that skip
        // damage resolution (a timed buff is still ticking during an Echo cast).
        const effectContext = {
            // gameTime (freeze-aware): effect 'seconds' windows pause during a
            // Liberation, like every other in-game timer. Equals cursor when no
            // earlier Liberation froze the clock.
            startTime: stepTimes.gameStart[i],
            activeStates: stateTimeline.activeAt[i] ?? new Set(),
            resonanceMode: build?.resonanceMode ?? null,
            firedTypes, lastFireEndByType, fireCountByType,
            firedKeys, lastFireEndByKey, fireCountByKey,
            manualStacks, resourceLevels, resourceConsumed, targetStacks, stepIndex: i,
            // This step's own identity, for a 'thisCast' window (a buff that
            // applies to the triggering cast itself rather than to later steps).
            stepKey: skillKey,
            // The Tune Break step has no skillMap entry, so its phrase-type comes
            // from the key itself — otherwise a kit reacting to a Tune Break never
            // sees one fire.
            stepTypes: phraseTypesForStep(skillKey === TUNE_BREAK_STEP_KEY
                ? 'tuneBreak' : skillMap?.[skillKey]?.skillType),
            derivedSources, derivedSourcesByFireEnd,
        };
        const kitDetailed = effectsActiveAtStepDetailed(unlocked, effectContext);
        const stepDetailed = [...kitDetailed, ...receivedStatEffectsAt(receivedStatWindows, stepTimes.gameStart[i])];
        const stepActiveEffects = stepDetailed.map(x => x.effect);
        targetEffectsByStep[i] = stepActiveEffects.filter(effect => effect.stat === 'defIgnore' || effect.stat === 'resReduce');
        // The named states standing at this cast, carried on the step itself so
        // consumers outside the effect pipeline can gate on them — a status
        // APPLIER the kit scopes to a state (Aemeath's Heavy Attack, live only
        // in [Instant Response]) is resolved from the step list, long after the
        // state timeline has gone out of scope.
        const stepStates = [...(stateTimeline.activeAt[i] ?? [])];
        for (const { effect, key } of kitDetailed) {
            // An always-on derived effect is shown too: its value is the build's, not the text's.
            if (!isUnconditionalEffect(effect) || effect.derived) (effectKeysByStep[i] ??= new Set()).add(key);
            if (effect.derived) derivedValues.set(key, effect);
        }
        condNamesByStep[i] = conditionalNamesOf(kitDetailed.map(entry => entry.effect));

        // Special step: cast the equipped slot-0 echo's active skill.
        // Resolved against the echo's own multiplier table, not the
        // character damageTable.
        // Special step: respond to the target's Tune Break. Priced by the
        // tune-bar mechanic's own formula (enemy-status.js), which takes no ATK,
        // no gear stat and no crit — so unlike every other step this one reads
        // nothing from `stats` and nothing from the effect pipeline.
        if (skillKey === TUNE_BREAK_STEP_KEY) {
            const { damage, element, enemyType } = resolveTuneBreakStep({
                resonator, level: build.level ?? DEFAULT_RESONATOR_LEVEL, target });
            const node = resonator?.tuneBreak ?? {};
            const stepDuration = tuneBreakStepTimeOf(resonator);
            totalNonCrit += damage;
            totalCrit += damage;      // it cannot crit — both branches are the one value
            totalHits = addHits(totalHits, 1);
            steps.push({
                index: i, skillKey,
                label: node.name || 'Tune Break',
                skillType: 'tuneBreak',
                stepDuration,
                startTime: cursor, endTime: cursor + stepDuration,
                // Measured, and the same value the freeze SCHEDULE already
                // charged this step (resolveFreezeSchedule) — the two must agree
                // or the clock and the step disagree about the same animation.
                freezeTime: stepTimes.freeze[i],
                timingSource: node.timingSource ?? 'estimated',
                stepDamage: damage, stepCrit: damage, stepNonCrit: damage, hitCount: 1,
                // The animation is uninterruptible and un-swappable for its whole
                // length: interrupt level 11 (a Basic is 2), a general-invincibility
                // tag, and a `cannotSwitch` window — all measured.
                interruptLevel: node.interruptLevel ?? null,
                tuneBreak: { element, enemyType },
                resolved: null, missing: false, states: stepStates,
            });
            // No Resonance Energy and no Concerto: the Tune Break node carries
            // no gauge data at all, and inventing a gain would change which
            // Liberations the rotation can legally cast.
            energyTrace.push({ stepIndex: i, energyBefore: energyCursor, energyAfter: energyCursor,
                liberationCastable: null, rawGen: 0, rawConcertoGen: 0, isLiberation: false });
            // Register the cast so LATER steps see it: several kits react to a
            // Tune Break ("After a Resonator in the team deals Tune Break DMG,
            // all Resonators in the team deal 20% more DMG for 20s" — Luuk
            // Herssen S4, the only team-wide buff a Tune Break grants). Uses
            // gameEnd like every other fire, so the window decays on the same
            // clock this step just stopped.
            registerFire(skillKey, phraseTypesForStep('tuneBreak'), stepTimes.gameEnd[i]);
            cursor += stepDuration;
            continue;
        }

        if (skillKey === ECHO_STEP_KEY) {
            const slotZeroEcho = build.echoes?.[0];
            const echoDef = slotZeroEcho ? dataset.echoes?.find(echo => echo.id === slotZeroEcho.id) : null;
            const resolved = slotZeroEcho
                ? resolveEchoSkill({ echo: slotZeroEcho, dataset, stats, target })
                : null;
            // Echo step time (resolveEchoStepTime, computed once above): 0 for a
            // parallel echo (Summon / direct attack — fact 3), ECHO_CAST_TIME for
            // a transformation echo that LOCKS the resonator (fact 4). (The
            // opener's own ECHO_CAST_TIME scheduling heuristic is unchanged.)
            const stepDuration = echoStepDuration;

            if (!resolved) {
                // No echo equipped, or echo has no active skill — show the step
                // at zero so the user can see it's not contributing.
                steps.push({
                    index: i, skillKey, label: 'Echo Skill (no echo equipped)',
                    skillType: 'echo', stepDuration, startTime: cursor, endTime: cursor + stepDuration,
                    freezeTime: 0, timingSource: 'estimated',
                    stepDamage: 0, stepCrit: 0, stepNonCrit: 0, hitCount: 0,
                    resolved: null, missing: !slotZeroEcho, states: stepStates,
                });
                // No echo equipped / no active skill → no cast, no energy.
                // (Equipped echoes DO generate energy — see the resolved
                // branch below; the former P11.5 gap closed 2026-07-12.)
                energyTrace.push({ stepIndex: i, energyBefore: energyCursor, energyAfter: energyCursor, liberationCastable: null, rawGen: 0, rawConcertoGen: 0, isLiberation: false });
                cursor += stepDuration;
                continue;
            }

            // An Echo Skill has no phrase type, so a trigger names it by step key.
            registerFire(skillKey, [], stepTimes.gameEnd[i]);

            const stepDamage = resolved.totalExpected ?? 0;
            totalCrit += resolved.totalCrit ?? 0;
            totalNonCrit += resolved.totalNonCrit ?? 0;
            totalHits = addHits(totalHits, gameHitCount(resolved));

            steps.push({
                index: i, skillKey,
                label: `Echo Skill: ${resolved.echoName}`,
                skillType: 'echo',
                stepDuration, startTime: cursor, endTime: cursor + stepDuration,
                freezeTime: 0, timingSource: 'estimated',
                stepDamage,
                stepCrit: resolved.totalCrit ?? 0,
                stepNonCrit: resolved.totalNonCrit ?? 0,
                hitCount: gameHitCount(resolved),
                echoDesc: fillEchoDesc(echoDef?.activeSkill),
                resolved, missing: false, states: stepStates,
            });
            // Echo Skill Resonance Energy (2026-07-12, closing the P11.5 gap):
            // the echo's own damage instance carries a base `energy` value
            // (extracted ÷100 as activeSkill.energyGain), accumulated exactly
            // like a character cast. Concerto stays 0 — echo element_power is
            // zero across all 163 echoes (data-verified).
            {
                const energyBefore = energyCursor;
                const rawGen = echoDef?.activeSkill?.energyGain ?? 0;
                energyCursor += rawGen * stats.energyRegen;
                if (liberationCost != null) energyCursor = Math.min(energyCursor, liberationCost);
                energyTrace.push({ stepIndex: i, energyBefore, energyAfter: energyCursor, liberationCastable: null, rawGen, rawConcertoGen: 0, isLiberation: false });
            }
            cursor += stepDuration;
            continue;
        }

        const skillDef = skillMap[skillKey];

        if (!skillDef) {
            // Unknown skill key — keep the step visible at zero damage so
            // the user can spot and remove it instead of it silently
            // vanishing on load.
            missingSteps++;
            steps.push({
                index: i, skillKey, label: skillKey, skillType: 'unknown',
                stepDuration: 0, startTime: cursor, endTime: cursor,
                freezeTime: 0, timingSource: 'estimated',
                stepDamage: 0, stepCrit: 0, stepNonCrit: 0, hitCount: 0,
                resolved: null, missing: true, states: stepStates,
            });
            energyTrace.push({ stepIndex: i, energyBefore: energyCursor, energyAfter: energyCursor, liberationCastable: null, rawGen: 0, rawConcertoGen: 0, isLiberation: false });
            continue;
        }

        // TIMING_VARIANT_RULES: substitute the matching candidate's timing when
        // this key carries one and the preceding step's skillType matches its
        // rule (rotation-rules.js) — must agree with the SAME substitution in
        // computeStepTimes' pre-pass, or this step's own numbers would disagree
        // with the gameTime/state timeline already built from it.
        const timingVariant = timingVariantFor(resonator?.id, skillKey, skillDef, rotation, i, skillMap,
            stateTimeline.activeAt[i]);
        const stepDuration = timingVariant
            ? Math.max(timingVariant.stepDuration ?? 0, timingVariant.resolvesAt ?? 0)
            : resolveStepDuration(skillDef, dataset);
        // Once-per-animation freeze, precomputed for the whole rotation so this
        // step and the computeStepTimes pre-pass agree (resolveFreezeSchedule).
        const freezeTime = stepTimes.freeze[i];
        const timingSource = resolveTimingSource(skillDef, dataset);
        const stepAmplify = amplifyLiveAt(effectiveAmplify, stepTimes.gameStart[i]);
        const resolved = resolveTimedSkill({ skillDef, build, dataset, stats, target, amplifyContext: stepAmplify,
                                        activeEffects: stepActiveEffects, skillKey, targetContext: externalTargetContext, states: stepStates,
                                        trailStacks: trailAfter(i + 1)?.mark.stacksAt(stepTimes.gameEnd[i]) ?? null,
                                        perPointCount: pointsScalingRowsAt(resourceDefs, resourceLevels, resourceConsumed, i),
                                        ...hitTimingArgs(skillDef, timingVariant, stepDetailed, stepAmplify, stepTimes.gameStart[i], freezeTime, timingMode) });

        const stepDamage  = resolved?.totalExpected ?? 0;
        const stepCrit    = resolved?.totalCrit     ?? 0;
        const stepNonCrit = resolved?.totalNonCrit  ?? 0;
        const hitCount    = resolved ? gameHitCount(resolved) : 0;

        // Aggregate heal + shield from the skill's support rows (if any).
        const support = resolved?.supportOutput ?? null;
        const stepHeal   = support ? support.filter(row => row.rowType === 'heal')  .reduce((total, row) => total + row.value, 0) : 0;
        const stepShield = support ? support.filter(row => row.rowType === 'shield').reduce((total, row) => total + row.value, 0) : 0;

        // For pure-support steps (no damage rows, only heal/shield), also try
        // resolving support directly when resolveSkill returned null.
        let effectiveSupport = support;
        if (!resolved && skillDef.supportIds?.length) {
            effectiveSupport = resolveSupport({ skillDef, build, dataset, stats });
        }
        const finalHeal   = effectiveSupport ? effectiveSupport.filter(row => row.rowType === 'heal')  .reduce((total, row) => total + row.value, 0) : stepHeal;
        const finalShield = effectiveSupport ? effectiveSupport.filter(row => row.rowType === 'shield').reduce((total, row) => total + row.value, 0) : stepShield;

        totalCrit    += stepCrit;
        totalNonCrit += stepNonCrit;
        totalHits    = addHits(totalHits, hitCount);

        steps.push({
            index: i, skillKey,
            label:     skillDef.label || skillKey,
            skillType: skillDef.skillType,
            stepDuration,
            startTime: cursor,
            endTime:   cursor + stepDuration,
            freezeTime, timingSource,
            // 'state' | 'phaseOnly' — set by preprocess.mjs on a measured time
            // known to be conditional or understated; absent when it isn't.
            timingProvisional: skillDef.timingProvisional ?? null,
            stepDamage, stepCrit, stepNonCrit, hitCount,
            stepHeal:   finalHeal,
            stepShield: finalShield,
            supportOutput: effectiveSupport,
            resolved,
            missing: false,
            states: stepStates,
            // What a team grant cast here reads off this resonator (team-sim.js).
            derivedSources: derivedSourcesAtStep(unlocked, effectContext),
        });
        derivedSourcesByFireEnd.set(stepTimes.gameEnd[i], steps.at(-1).derivedSources);

        // P11.5 — energy accumulator. Castability is checked against
        // energyBefore (energy available BEFORE this step's own generation,
        // matching "was enough energy available at the moment it was cast").
        // A scripted Liberation cast always fully consumes the gauge (resets
        // to 0) once its cost is known — the rotation is authored as
        // something the player actually executes, so downstream steps assume
        // it happened, regardless of whether the built ER met the cost at
        // that point. `liberationCastable` is the separate legitimacy flag
        // for that question (maintainer-directed 2026-07-12, superseding the
        // narrower 2026-07-10 "only spend when castable" rule).
        // `consumesResource === false` marks a multi-stage Liberation's free
        // continuation/alt-resource stage (e.g. Augusta's "Sublime is the
        // Sun" follow-up, which costs Majesty stacks, not Resonance Energy)
        // — mechanically still a Liberation-category cast, but not a
        // gauge-consuming one.
        const isCostConsuming = skillDef.skillType === 'liberation' && skillDef.consumesResource !== false;
        const energyBefore = energyCursor;
        let liberationCastable = null;
        if (isCostConsuming) {
            liberationCastable = liberationCost == null ? null : energyBefore >= liberationCost;
            if (liberationCost != null) energyCursor = 0;
        }
        const rawGen = skillDef.energyGen ?? 0;
        energyCursor += rawGen * stats.energyRegen;
        // Resonance Energy is a real, non-negative quantity capped at the
        // Liberation cost (a resonator can never bank more than one cast's
        // worth) — same invariant as team-energy.js's accumulateEnergy.
        if (liberationCost != null) energyCursor = Math.min(energyCursor, liberationCost);
        energyCursor = Math.max(energyCursor, 0);
        energyTrace.push({
            stepIndex: i, energyBefore, energyAfter: energyCursor, liberationCastable,
            // Base (pre-ER) generation + liberation marker — the team-energy
            // layer (P13) re-accumulates these under other members' ER values
            // (off-field 50% rule) without re-running the sim.
            // rawConcertoGen: per-cast Concerto (swap gauge, max 100) — the
            // team sim owns the gauge; solo rotations never swap.
            rawGen, rawConcertoGen: (skillDef.concertoGen ?? 0) + gaugeConcerto[i],
            isLiberation: isCostConsuming,
        });

        // Register this step's trigger fires so LATER steps can see them. Uses
        // gameEnd (freeze-aware) so a cast's 'seconds' window decays against the
        // in-game clock — matching the gameTime ctx.startTime above.
        registerFire(skillKey, phraseTypesForStep(skillDef.skillType), stepTimes.gameEnd[i]);
        // A trigger can name a state's entry (`state:<name>`) where no cast alone tells it.
        for (const name of stateTimeline.enteredByStep[i]) registerFire(`state:${name}`, [], stepTimes.gameEnd[i]);
        cursor += stepDuration;
    }

    const time = cursor;

    // §3a — attach the display damage category to every step.
    for (const step of steps) Object.assign(step, { damageCategory: dmgCategoryFor(step.skillType), hitTimingReason: hitTimingReasonOf(step) });
    // The target modifiers this step's regular hits read (gear, and the kit's
    // active clauses), so the status lane prices this member's status
    // instances against the same ones (enemy-status.js withOwnerTargetMods, #71).
    for (const step of steps) Object.assign(step, { targetContext: externalTargetContext, targetEffects: targetEffectsByStep[step.index] ?? [] });

    // Two-clock model (docs/TIMING_MODEL.md): stamp step.gameStartTime/
    // gameEndTime NOW, before buff windows + cooldowns are computed, so sonata
    // stack timelines, effect/state windows, and cooldowns all decay against
    // gameTime — durations freeze during a Liberation animation. A no-op
    // (gameTime === realTime) for any rotation without a Liberation.
    const totalFreeze = deriveGameTimes(steps, timingMode);

    // Compute conditional sonata buff active-windows over the rotation.
    // Own conditional-buff windows PLUS any received team-wide buff windows
    // (team-sim.js's team-buff timeline, already shifted to this rotation's
    // local time and marked `external: true`). Externals participate in
    // damage scaling (applyBuffsToSteps) and per-step buff names EXACTLY like
    // own windows — literal team-time overlap, maintainer-directed 2026-07-15 —
    // but are skipped by team-sim's display extraction (the granting member's
    // segment already renders them in the team-wide lane).
    // Received windows come first: they opened earlier, and a refreshed buff
    // keeps its first applier's value.
    const buffWindows = [
        ...(externalBuffWindows ?? []).map(window => windowOnSegmentTime(window, steps)),
        ...computeBuffWindows(build, dataset, steps, enemyStatuses, derivedSources, carryInFires?.casts),
    ];

    // Apply conditional buffs to step damage. A buff window affects a step if
    // the step's start time falls within [window.start, window.end), and adds
    // its stat to each matching hit as the damage formula would.
    applyBuffsToSteps(steps, buffWindows, stats);

    // Totals and each step's running total come from the FINAL (possibly
    // buffed) per-step values, so the running total after the last step is
    // the rotation's skill damage.
    let cumulative = 0;
    totalCrit = 0; totalNonCrit = 0;
    let totalHeal = 0, totalShield = 0;
    for (const step of steps) {
        cumulative += step.stepDamage;
        step.cumulativeDamage = cumulative;
        totalCrit += step.stepCrit;
        totalNonCrit += step.stepNonCrit;
        totalHeal += step.stepHeal ?? 0;
        totalShield += step.stepShield ?? 0;
    }

    // §3b — per-step active conditional buff names: sonata windows covering the
    // step plus the conditional chain/inherent effects resolved for that step
    // (now properly per-step windowed via the §A trigger × window model).
    for (const step of steps) {
        const names = [];
        const paidStacks = new Map();
        for (const window of buffWindows) {
            if (window.bonusPct > 0 && stacksWithinLimit(paidStacks, window, windowStacksAtStep(window, step)) > 0) {
                names.push(window.label || window.sonataName || 'Buff');
            }
        }
        for (const name of (condNamesByStep[step.index] ?? [])) names.push(name);
        step.activeBuffNames = names;
    }

    // §3c — contiguous display windows derived from the per-step buff names.
    const buffTimeline = deriveBuffWindows(steps);

    // Transparency windows (2026-07-05): per-effect windows for conditional
    // chain/inherent effects, and state windows with their closers, so the
    // build page can SHOW every condition/state and what consumed/ended it.
    const effectWindows = deriveEffectWindows(
        unlocked.map(entry => (derivedValues.has(entry.key) ? { ...entry, effect: derivedValues.get(entry.key) } : entry)),
        effectKeysByStep, steps);
    const stateWindows = deriveStateWindows(stateTimeline, stateDefs, rotation, skillMap, steps);

    // Cooldown overlay (2026-07-12): flags re-casts of a skill/echo group
    // before its data-reported cooldown is ready. Purely diagnostic — the
    // rotation is authored as executed; damage/time never change. The team
    // sim RE-annotates its step copies in team time so timers persist across
    // passes/segments (this single-rotation pass can't see those gaps).
    // Cooldowns tick against gameStartTime (stamped above) — the ToA-benchmark
    // convention where a Liberation animation freezes cooldown progress.
    const slot0Echo = build.echoes?.[0];
    const slot0EchoDef = slot0Echo ? dataset.echoes?.find(echo => echo.id === slot0Echo.id) : null;
    const cooldownViolations = annotateStepCooldowns(steps, {
        skillMap,
        echoCooldown: slot0EchoDef?.activeSkill?.cooldown ?? null,
        timeKey: 'gameStartTime',
    });

    const gameTime = time - totalFreeze;
    const dpsTime = timingMode === 'toa' ? gameTime : time;

    const fieldSteps = fieldStepsOf(simulation, { steps, rotation, resonator, tuneStrain });
    const fieldDamage = fieldSteps.reduce((sum, step) => sum + step.stepDamage, 0);
    const { statusDamage, statusTotal, totalDamage } = statusLaneOf(
        { sharedEnemy, steps, fieldSteps, build, resonator, dataset, target, stateWindows, trail: trailAfter(rotation.length) }, cumulative + fieldDamage);

    return {
        steps,
        fieldSteps,
        buffWindows,
        buffTimeline,
        effectWindows,
        stateWindows,
        energyTrace,
        cooldownViolations,
        statusDamage,
        // The Tune Strain chain this rotation produced, so the UI can explain a
        // responder's amplify (cap, stacks, Boost points) rather than showing an
        // unattributed damage bump. Null when team-sim supplied the value — the
        // team owns the chain there and reports it itself.
        tuneStrain: tuneStrainChain
            ? {
                cap: tuneStrainChain.cap,
                stacks: tuneStrainChain.stacks,
                ...(tuneStrainChain.perMember.get(build?.resonatorId) ?? {}),
            }
            : null,
        // The trigger-fire ledger this rotation ENDS with, in local gameTime, so
        // a caller running consecutive segments (team-sim's passes) can hand it
        // back as `carryInFires` shifted into the next segment's frame.
        // `casts` lists every cast, because a set's stacks are counted from each
        // cast and heal, not from the last one (buff-timeline.js, #171).
        fires: {
            types: [...lastFireEndByType], keys: [...lastFireEndByKey],
            casts: [...(carryInFires?.casts ?? []),
                ...steps.map(({ skillType, gameEndTime, stepHeal }) => ({ skillType, gameEndTime, stepHeal }))],
        },
        // The gauge levels this rotation ENDS holding, for the same reason:
        // the caller hands them to the next segment as `carryInResources`.
        // Unlike `fires` these carry no timestamps, so nothing has to be
        // shifted between the segment's frame and the team's.
        // Steps the build's chain level could not cast, swapped for what the same
        // input actually produces. Reported rather than applied silently — the
        // timeline already shows the substituted skill's own name, and a caller
        // that wants to say WHY needs the pair.
        chainLockedSubstitutions,
        // The gauge level entering each step, as the effects above read it.
        resourceLevels,
        resourceEndLevels: computeResourceEndLevels(rotation, resourceDefs, carryInResources, resourceContext),
        // The tick clock's counterpart: a gauge tick belongs to the FIGHT, so
        // without carrying this every segment re-fires the opening tick.
        resourceEndTickPhases: computeResourceTickPhases(rotation, resourceDefs, carryInResources, resourceContext),
        // The carried states this rotation ends in, with their running timers:
        // the character keeps them into her next segment (#33, #134).
        stateEndActive: stateTimeline.endStates,
        // Team-wide income's ledger (when each rule last paid, echo names paid), segment clock.
        resourceEndLedgers: computeResourceEndLedgers(rotation, resourceDefs, carryInResources, resourceContext),
        totals: {
            damage: totalDamage,
            skillDamage: cumulative,
            fieldDamage,
            statusDamage: statusTotal,
            crit: totalCrit,
            nonCrit: totalNonCrit,
            heal: totalHeal,
            shield: totalShield,
            time,
            gameTime,
            dps: dpsTime > 0 ? totalDamage / dpsTime : 0,
            hits: totalHits,
            stepCount: rotation.length,
            missingSteps,
        },
        stats,
    };
}

