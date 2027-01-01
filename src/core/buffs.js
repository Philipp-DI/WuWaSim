/**
 * Unified buff model for WuWa Sim.
 *
 * Every source of damage-relevant buffs in the game maps to a BuffEffect:
 *
 *   BuffEffect {
 *     owner:   BuffOwner   — what produced this buff
 *     scope:   BuffScope   — who it applies to
 *     stat:    BuffStat    — which stat (or damage bucket) it modifies
 *     value:   number      — the amount (fraction for %, e.g. 0.10 = +10%)
 *     label?:  string      — human-readable description (for UI tooltips)
 *   }
 *
 * Owner taxonomy (matches thewuwacalculator.com's internal model):
 *   'resonator'  — character passive / inherent skill / sequence node
 *   'weapon'     — weapon passive
 *   'echo'       — single-echo active skill or echo stat
 *   'echoSet'    — sonata 2pc / 5pc set bonus
 *   'outro'      — outro skill buff granted to the incoming resonator
 *   'team'       — party-wide buff (e.g. Verina's Outro, Mornye's Outro)
 *
 * Scope taxonomy:
 *   'self'              — applies only to the resonator that produced it
 *   'active'            — applies to the currently on-field resonator
 *   'teamWide'          — applies to all resonators simultaneously
 *   'incomingResonator' — applies specifically to the resonator switching in
 *
 * Stat taxonomy — maps directly to formula.js context keys and stats keys:
 *   additive DMG bonus (formula.js dmgBonus bucket, additive):
 *     'dmgBonus'      — generic DMG% (stacks with element/type)
 *     'elementBonus'  — element-specific DMG% (payload carries elementId)
 *     'skillTypeBonus'— skill-type DMG% (payload carries skillType)
 *   separate multiplicative buckets:
 *     'amplify'       — Outro amplify bucket: × (1 + amplify)
 *     'deepen'        — deepen bucket: × (1 + deepen)
 *   stat bonuses (fold into resolveTotalStats):
 *     'atkRatio'      — ATK% (multiplicative with base ATK)
 *     'atkFlat'       — flat ATK addition
 *     'hpRatio'       — HP%
 *     'defRatio'      — DEF%
 *     'critRate'      — Crit Rate (additive)
 *     'critDmg'       — Crit DMG (additive)
 *     'healingBonus'  — Healing Bonus (additive)
 *     'energyRegen'   — Energy Regen (additive)
 *
 * Usage: modules that produce buffs (sonataContribution, etc.)
 * emit BuffEffect[]. Consumers (team-sim, future weapon-passive layer, future
 * chain-effect layer) receive the same shape regardless of source.
 * The formula and stats engine accept buffs through existing context/stat
 * parameters; whether a modifier applies to a given hit is answered by
 * hit-modifier.js isActiveOnHit.
 *
 * ═══════════════════════════════════════════════════════════════════════════
 * THE BUFF-PATH MANIFEST (S5 — mirrors docs/ARCHITECTURE.md §4)
 * ═══════════════════════════════════════════════════════════════════════════
 * A buff flows through exactly ONE application path — the paths are disjoint
 * BY CONSTRUCTION (CLAUDE.md invariant). Adding a buff source means picking
 * its one path below, never duplicating across two.
 *
 * Solo paths (single-resonator sim):
 *   constant   — weapon secondary/passive, echo stats, sonata always-on,
 *                stat nodes, satisfied weapon/sonata conditional clauses
 *                → stats.js resolveTotalStats (buffs/weapon-buffs.js,
 *                  buffs/conditional-buffs.js feed it)
 *   windowed   — chain/inherent effects (trigger × window, THIS module) and
 *                sonata 5pc window buffs + echo auras
 *                (buffs/sonata-buffs.js parse → buffs/buff-windows.js
 *                 computeBuffWindows/applyBuffsToSteps, stack ramps from
 *                 buffs/buff-timeline.js)
 *
 * Team-wide lanes (recipient = whole team; all three disjoint):
 *   LANE 1 — chain/inherent team effects (THIS module):
 *            teamWideWindowSpecs() → windowed via team-sim's
 *            accrueChainEffectWindowsToTimeline (cast events, team time);
 *            teamWideContribution() → the honest FLAT residue for effects
 *            with no derivable timing. One effect appears in exactly one of
 *            the two (partition, never both).
 *   LANE 2 — weapon/sonata conditional clauses with a team recipient:
 *            stats.js weaponTeamWide / sonataTeamWide → team-sim's flat
 *            mergeTeamBundles, one bundle per weapon name (#160),
 *            except a weapon grant whose triggers the data states
 *            (`firedBy`): conditional-buffs.js weaponTeamWindowSpecs →
 *            team-sim weaponTeamRuns → timelineWindowsFor (#8, #145).
 *   LANE 3 — window-path sonata buffs + echo auras:
 *            the wielder's own sim windows are accrued onto team-sim's
 *            team-buff timeline (accrueSegmentWindowsToTimeline) and later
 *            segments receive them by literal team-time overlap
 *            (timelineWindowsFor → externalBuffWindows).
 *
 * Targeted (NOT team-wide): the Outro→Intro incoming-resonator transfer —
 *   buffs/conditional-buffs.js incomingResonatorContribution, applied flat to
 *   the receiving member's segment only.
 *
 * Outro amplify grants (`resonator.outroBuffs`) are their own lane, outside the
 *   three: team-sim `amplifyFor` hands the incoming member its grants and every
 *   member the `teamWide` ones still live (#91), as `amplifyContext`. Outro casts
 *   and off-field hits read the `paysOffField` ones (`offFieldAmplifyAt`, #147).
 */

import { isActiveOnHit } from './hit-modifier.js';
import { derivedGrantValue, derivedSourcesOf, snapshotsSource, DERIVED_SOURCE } from './buffs/external-buffs.js';
import { stateActive } from './rotation-state.js';
import { computeResourceTimeline, resourceConsumedAt, resourceLevelAt } from './rotation-resources.js';
import { resourceDefsForResonator } from './rotation-rules.js';
import { targetStackAt } from './target-stacks.js';

// =============================================================================
// Type constants (plain strings — no enum overhead in JS)
// =============================================================================

export const BuffOwner = Object.freeze({
    RESONATOR: 'resonator',
    WEAPON: 'weapon',
    ECHO: 'echo',
    ECHO_SET: 'echoSet',
    OUTRO: 'outro',
    TEAM: 'team',
});

export const BuffScope = Object.freeze({
    SELF: 'self',
    ACTIVE: 'active',
    TEAM_WIDE: 'teamWide',
    INCOMING_RESONATOR: 'incomingResonator',
});

export const BuffStat = Object.freeze({
    // DMG bonus bucket (additive within the bucket)
    DMG_BONUS: 'dmgBonus',
    ELEMENT_BONUS: 'elementBonus',
    SKILL_TYPE_BONUS: 'skillTypeBonus',
    // Separate multiplicative buckets
    AMPLIFY: 'amplify',
    DEEPEN: 'deepen',
    // Stat bonuses
    ATK_RATIO: 'atkRatio',
    ATK_FLAT: 'atkFlat',
    HP_RATIO: 'hpRatio',
    DEF_RATIO: 'defRatio',
    CRIT_RATE: 'critRate',
    CRIT_DMG: 'critDmg',
    HEALING_BONUS: 'healingBonus',
    ENERGY_REGEN: 'energyRegen',
});

// =============================================================================
// Factory
// =============================================================================

/**
 * Create a BuffEffect. All fields are validated; throws on bad input so
 * callers catch schema mistakes at definition time, not silently at runtime.
 *
 * @param {object} args
 * @param {string} args.owner    — BuffOwner constant
 * @param {string} args.scope    — BuffScope constant
 * @param {string} args.stat     — BuffStat constant
 * @param {number} args.value    — numeric amount (fraction for % stats)
 * @param {object} [args.payload]— stat-specific extra data:
 *   elementBonus    → { elementId: number }
 *   skillTypeBonus  → { skillType: string }
 * @param {string} [args.label]  — human-readable description for UI
 * @returns {BuffEffect}
 */
export function makeBuffEffect({ owner, scope, stat, value, payload = {}, label = '' }) {
    if (!Object.values(BuffOwner).includes(owner)) throw new Error(`Invalid BuffOwner: ${owner}`);
    if (!Object.values(BuffScope).includes(scope)) throw new Error(`Invalid BuffScope: ${scope}`);
    if (!Object.values(BuffStat).includes(stat)) throw new Error(`Invalid BuffStat: ${stat}`);
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`BuffEffect value must be a finite number, got ${value}`);
    return Object.freeze({ owner, scope, stat, value, payload, label });
}

// =============================================================================
// Resonance Chain & Inherent Skill effects
// =============================================================================
//
// These come from preprocess as plain effect objects:
//   { stat, value, element|null, skillType|null, condition, defaultActive }
// where stat ∈ {dmgBonus, elementBonus, skillTypeBonus, amplify, deepen,
//               atkRatio, critRate, critDmg, healingBonus, multiplierUp}
//
// resolveChainInherentContext() folds a list of ACTIVE effects into the
// per-hit context buckets that computeDamage understands. It is hit-aware:
// element-/skillType-scoped effects only apply to matching hits.
//
// Stat-type effects (atkRatio, critRate, critDmg, healingBonus) are returned
// separately so the caller can add them at the stats layer or as context
// bonuses. We surface them as context bonuses (critRateBonus, critDmgBonus,
// scalingRatio for atkRatio) since they apply per-skill in the damage panel.

/**
 * Fold active chain/inherent effects into context contributions for one hit.
 *
 * @param {Array<object>} effects — active effect objects (already filtered to active)
 * @param {{ element:number, skillType:string }} hit
 * @returns {{
 *   dmgBonus:number, amplify:number, deepen:number,
 *   critRateBonus:number, critDmgBonus:number, atkRatio:number, atkFlat:number, defRatio:number,
 *   healingBonus:number, multiplierUp:number
 * }}
 */
// Which part of a clause's scope its stat honours. A clause that NAMES its
// skills binds to those keys and nothing else (preprocess/skill-scope.mjs),
// whatever stat it grants. The category is the fallback for clauses naming no
// skill — on its own it both stacks sibling clauses onto each other and sprays
// them across the whole category (Aemeath S2 gave +200% to four Mech steps and
// nothing to the two Seraphic Duets it names; her S1 gave +300% Crit. DMG to
// every hit she lands rather than to the two Heavy Attacks it names).
// Once the NAMES have matched they ARE the scope — the category read off the
// same clause is the weaker restatement of it, and can contradict it outright:
// Aemeath's Heavy Attacks are "considered Resonance Liberation DMG", so a
// clause naming them parses `skillType: 'heavy'` while their hits carry
// 'liberation', and both gates together match nothing.
// A stat not listed below honours no category: only the names scope it.
function chainEffectScope(effect) {
    if (Array.isArray(effect.skillKeys)) return { skillKeys: effect.skillKeys };
    switch (effect.stat) {
        // A shred names the element whose RESISTANCE it removes, so it only
        // helps hits of that element — the same gate elementBonus uses.
        case 'elementBonus':
        case 'resReduce':
            return { element: effect.element };
        case 'skillTypeBonus':
        case 'critRate':
        case 'critDmg':
            return { dmgType: effect.skillType };
        case 'amplify':
            return { element: effect.element, dmgType: effect.skillType };
        case 'multiplierUp':
            return { nodeType: effect.skillType };
        default:
            return null;
    }
}

// The context bucket each stat adds into.
const CHAIN_EFFECT_BUCKET = Object.freeze({
    dmgBonus: 'dmgBonus', elementBonus: 'dmgBonus', skillTypeBonus: 'dmgBonus',
    defIgnore: 'defIgnore', resReduce: 'resReduce',
    amplify: 'amplify', deepen: 'deepen',
    critRate: 'critRateBonus', critDmg: 'critDmgBonus',
    atkRatio: 'atkRatio', atkFlat: 'atkFlat', defRatio: 'defRatio', healingBonus: 'healingBonus', multiplierUp: 'multiplierUp',
});

export function resolveChainInherentContext(effects, hit) {
    const out = {
        dmgBonus: 0, amplify: 0, deepen: 0,
        critRateBonus: 0, critDmgBonus: 0, atkRatio: 0, atkFlat: 0, defRatio: 0,
        healingBonus: 0, multiplierUp: 0,
        // TARGET-side, per hit. Gear has produced these since the external-buff
        // lanes landed; a resonator's OWN kit clause reached nothing at all.
        defIgnore: 0, resReduce: 0,
    };
    if (!effects?.length) return out;

    // `hit.skillType` is the caller's chosen lens (skill.js passes the
    // attribution for the formula buckets and the node type for multiplierUp),
    // so it stands for both readings here.
    const lensHit = { element: hit.element, dmgType: hit.skillType, nodeType: hit.skillType, skillKey: hit.skillKey };
    for (const effect of effects) {
        const bucket = CHAIN_EFFECT_BUCKET[effect.stat];
        if (!bucket) continue;
        if (!isActiveOnHit({ scope: chainEffectScope(effect) }, lensHit)) continue;
        out[bucket] += effect.value;
    }
    return out;
}

// =============================================================================
// P11 §A — unified trigger × window resolution
//
// Every effect carries (from the parser):
//   trigger: { type:'none' | 'castMatch'(skillType?,phrase?) | 'stateEnter'(state) | 'unknown' }
//   window:  { type:'always' | 'persist' | 'seconds'(seconds) | 'stateBound'(state) }
//   plus, for stackables: stackable / perStack / maxStacks / stackTrigger
//
// Resolution is STEP-AWARE and identical for the build-page and team sims:
//   none/always   — active whenever the node is unlocked
//   castMatch      — window opens at the END of the triggering step; a step
//                    benefits if its startTime is inside an open window.
//                    persist → until rotation end; seconds(N) → N s from the
//                    most recent fire (re-triggering refreshes).
//   stateEnter     — active for steps where the bound state is active (state
//                    timeline from rotation-state.js).
//   unknown        — OFF, conservatively (flagged for the PRE-P12 override table;
//                    a silent wrong-ON is worse than a visible OFF).
//
// Effects with no rotation context (damage panel single cards) only get the
// unconditional ones — see collectActiveEffects below (§A4.5).
// =============================================================================

// Is an effect unconditional (active whenever its node is unlocked)?
function isUnconditional(effect) {
    if (effect.window) return effect.window.type === 'always';
    // Back-compat for data predating the taxonomy.
    return (effect.conditionKind ?? (effect.defaultActive ? 'unconditional' : 'situational')) === 'unconditional';
}

/**
 * The full pool of UNLOCKED chain + inherent effects for a build, each with its
 * stable key. Gating is by node unlock only (chain level / inherent active) —
 * NOT by condition. The step-aware resolver decides per-step activeness.
 *
 * One RECIPIENT lane per call (`effect.appliesTo`, stamped by
 * tools/preprocess/effects.mjs; absent means the wielder). The default lane is
 * the wielder's, so a consumer that names none can never pay a buff meant for
 * the incoming Resonator (the Outro lane's) or for a negative status's own
 * damage (enemy-status.js's). `afflictionCritMultiplier` asks for 'status'.
 *
 * @param {'wielder'|'incoming'|'status'} [appliesTo]  — default 'wielder'
 * @returns {Array<{ effect:object, key:string }>}
 */
export function unlockedEffects(build, resonator, appliesTo) {
    const out = [];
    const seqLevel = build?.chain ?? build?.sequenceLevel ?? 0;

    for (const chainNode of resonator?.resonanceChain ?? []) {
        if (chainNode.level > seqLevel) continue;
        const effs = chainNode.effects ?? [];
        for (let i = 0; i < effs.length; i++) {
            // A tombstone holds a suppressed effect's slot so no later key
            // renumbers (tools/effect-overrides.js); it grants nothing.
            if (effs[i].tombstone) continue;
            out.push({ effect: effs[i], key: `S${chainNode.level}.${i}` });
        }
    }
    const inherentActive = build?.inherentSkillsActive ?? [true, true];
    const ihs = resonator?.inherentSkills ?? [];
    for (let nodeIndex = 0; nodeIndex < ihs.length; nodeIndex++) {
        if (inherentActive[nodeIndex] === false) continue;
        // A sequence node can REPLACE an inherent skill outright — "Inherent
        // Skill Between the Stars is replaced with the following effects" — and
        // the replacement restates the same buff at a higher value. Applying
        // both stacks the two readings of one effect: Aemeath's S3 (+60% Crit
        // DMG) on top of the inherent it supersedes (+30%) put every crit at
        // 3.452x her sheet, where the game measures 3.152x — her sheet's 2.552
        // plus the replacement alone (maintainer's in-game capture, 2026-08-03).
        if ((ihs[nodeIndex].replacedByChain ?? Infinity) <= seqLevel) continue;
        const effs = ihs[nodeIndex].effects ?? [];
        for (let i = 0; i < effs.length; i++) {
            // An ENHANCEMENT is partial: it supersedes the individual effects it
            // restates and leaves the rest of the inherent standing. Luuk
            // Herssen S2 raises Uncaused Diagnosis from 5% to 10% amplify per 10
            // Tune Break Boost, so applying both would pay 15%. The index is the
            // ORIGINAL one — skipping must never renumber a frozen IH key.
            if (effs[i].tombstone || (effs[i].supersededByChain ?? Infinity) <= seqLevel) continue;
            out.push({ effect: effs[i], key: `IH${nodeIndex}.${i}` });
        }
    }
    // Effects the game states inside a SKILL node — a Resonance Liberation,
    // Resonance Skill or Forte Circuit — whose source is therefore a CAST, not a
    // passive. Chisa's "Woven Myriad - Convergence" (+120% on her Sawring chain,
    // off her own Liberation) is the live case. They are always unlocked: unlike
    // a chain node there is no sequence level to reach, and unlike an inherent
    // there is no toggle — casting the skill IS the gate, and each carries a
    // castMatch trigger on its own node's keys to say so (tools/preprocess.mjs).
    //
    // `SK` is a THIRD key namespace on purpose. `S`/`IH` keys are frozen before
    // effect-overrides.json and saved builds' effectStacks read them, so a new
    // source must not renumber either — and none of these keys collides.
    const skillNodes = resonator?.skillNodeEffects ?? [];
    for (let nodeIndex = 0; nodeIndex < skillNodes.length; nodeIndex++) {
        const effs = skillNodes[nodeIndex].effects ?? [];
        for (let i = 0; i < effs.length; i++) if (!effs[i].tombstone) out.push({ effect: effs[i], key: `SK${nodeIndex}.${i}` });
    }
    return out.filter(({ effect }) => isInLane(effect, appliesTo));
}

// No `appliesTo` on an effect, or no lane asked for, both mean the wielder.
function isInLane(effect, appliesTo) {
    return (effect.appliesTo ?? 'wielder') === (appliesTo ?? 'wielder');
}

/**
 * Resolve active chain/inherent effects with NO rotation context: only the
 * unconditional ones apply (§A4.5). Used by single-skill damage cards. A gauge
 * reads what it holds as `skillKey` opens the fight.
 *
 * @param {object} build
 * @param {object} resonator
 * @param {string|null} [skillKey]
 * @param {object} [stats] — resolved stats, for an effect derived from one
 * @returns {Array<object>} active (unconditional) effect objects, stack-scaled
 */
export function collectActiveEffects(build, resonator, skillKey = null, stats = null) {
    const resonanceMode = build?.resonanceMode ?? null;
    const resourceDefs = resourceDefsForResonator(build?.resonatorId, null, build?.chain ?? 0);
    const ctx = { fireCountByType: new Map(), manualStacks: manualStacksFrom(build), stepIndex: 0,
        resourceLevels: computeResourceTimeline([skillKey], resourceDefs), derivedSources: derivedSourcesOf(stats) };
    return scaleActiveEffects(unlockedEffects(build, resonator)
        .filter(({ effect }) => isUnconditional(effect) && modeGateOk(effect, resonanceMode)), ctx)
        .map(({ effect }) => effect);
}

// Resonance Mode gate (docs/history/archive/RESONANCE-MODE-SPEC.md §5). An effect with a build-level
// `mode` is active only when the build's selected mode matches; effects with no
// mode are unaffected. Checked before any window/trigger evaluation.
function modeGateOk(effect, resonanceMode) {
    return !effect.mode || effect.mode === resonanceMode;
}

/**
 * Step-aware resolution: which unlocked effects are active at one rotation step,
 * scaled by stack count. Both sims call this per step.
 *
 * @param {Array<{effect,key}>} unlocked  — from unlockedEffects()
 * @param {object} ctx
 * @param {number} ctx.startTime          — step start time (seconds)
 * @param {Set<string>} ctx.activeStates  — state names active at this step
 * @param {Set<string>} ctx.firedTypes    — phrase-types cast strictly before this step
 * @param {Map<string,number>} ctx.lastFireEndByType — type → end time of most recent earlier cast
 * @param {Map<string,number>} ctx.fireCountByType   — type → count of earlier casts
 * @param {object} [ctx.derivedSources]   — derivedSourcesOf(stats): what a derived effect scales off
 * @param {Map<number,object>} [ctx.derivedSourcesByFireEnd] — cast end time → those stats at that cast
 * @param {Set<string>} ctx.firedKeys     — exact rotation step keys cast strictly before this step
 * @param {Map<string,number>} ctx.lastFireEndByKey  — key → end time of most recent earlier cast
 * @returns {Array<object>} active effect objects (stack-scaled)
 */
export function effectsActiveAtStep(unlocked, ctx) {
    return effectsActiveAtStepDetailed(unlocked, ctx).map(x => x.effect);
}

/**
 * Like effectsActiveAtStep, but keeps each active effect paired with its
 * stable slot key (`S<level>.<i>` / `IH<node>.<i>`) so callers can derive
 * per-effect windows (the build page's kit-effect strips).
 *
 * @returns {Array<{ effect:object, key:string }>}
 */
export function effectsActiveAtStepDetailed(unlocked, ctx) {
    const active = unlocked.filter(({ effect }) => isEffectOnAtStep(effect, ctx));
    return scaleActiveEffects(active, ctx).map((entry, index) => {
        const { trigger, window } = active[index].effect;
        // A 'seconds' window's end, so a later hit of the step can be judged
        // without re-resolving the step (sim.js effectsAtHitFor, #111).
        if (window?.type === 'seconds') entry.activeUntil = mostRecentFireEnd(trigger, ctx) + window.seconds;
        return entry;
    });
}

// The kit's own whole-build stat effects a derived effect can scale off.
const DERIVED_SOURCE_BY_STAT = Object.freeze({ critRate: DERIVED_SOURCE.CRIT_RATE });

/** `ctx.derivedSources` raised by the active kit effects on the same stats. */
function derivedSourcesWith(active, ctx) {
    const sources = { ...ctx.derivedSources };
    for (const { effect, key } of active) {
        const source = DERIVED_SOURCE_BY_STAT[effect.stat];
        if (source == null || effect.derived || effect.skillKeys || effect.skillType) continue;
        sources[source] = (sources[source] ?? 0) + scaleEffect(effect, ctx, key).value * 10000;
    }
    return sources;
}

/** The stats a derived effect cast at this step reads, or null when the pool holds none. */
export function derivedSourcesAtStep(unlocked, ctx) {
    if (!unlocked.some(({ effect }) => effect.derived)) return null;
    return derivedSourcesWith(unlocked.filter(({ effect }) => isEffectOnAtStep(effect, ctx)), ctx);
}

// No derived effect feeds a stat another one reads: Energy Regen is never a
// target, and Crit. Rate is only derived for named skills or by Energy Regen.
// Simplification (CLAUDE.md, "Effects exact, timing within budget"): a snapshot
// taken in an earlier pass is re-read live. Cost: 0.00% on every suggested team
// (all S0, where no conditional Crit. Rate moves the source).
function scaleActiveEffects(active, ctx) {
    if (!active.some(({ effect }) => effect.derived)) return active.map(({ effect, key }) => ({ effect: scaleEffect(effect, ctx, key), key }));
    const live = derivedSourcesWith(active, ctx);
    return active.map(({ effect, key }) => {
        const atCast = effect.derived && snapshotsSource(effect.derived) && effect.trigger?.type === 'castMatch'
            ? ctx.derivedSourcesByFireEnd?.get(mostRecentFireEnd(effect.trigger, ctx)) : null;
        return { effect: scaleEffect(effect, { ...ctx, derivedSources: atCast ?? live }, key), key };
    });
}

/** A derived effect with its value computed from `sources`; 0 when they lack its source stat. */
function withDerivedValue(effect, sources) {
    if (!effect.derived) return effect;
    const value = derivedGrantValue(effect.derived, sources) ?? 0;
    return { ...effect, value, ...(effect.stackable ? { perStack: value } : {}) };
}

// A trigger may name an OR of several EXACT rotation step keys via
// `skillKeys` (e.g. Changli's Enflamement buff refreshes on True Sight
// Conquest, True Sight Charge, OR Liberation — three different skill keys
// that don't share a tighter category than each other; her base skillType
// 'skill' would also wrongly match True Sight Capture). `skillKeys` takes
// precedence over the coarser `skillType` category match when both are
// absent it falls back to the broad-category match as before.
function castMatchFiredBefore(trigger, ctx) {
    if (Array.isArray(trigger.skillKeys)) return trigger.skillKeys.some(k => ctx.firedKeys?.has(k));
    if (trigger.skillType == null) return false;   // phrase-only → unresolved → OFF
    return ctx.firedTypes.has(trigger.skillType);
}

// Does the CURRENT step satisfy this trigger? Distinct from castMatchFiredBefore,
// which deliberately asks about STRICTLY EARLIER steps — the ordinary case, where
// a cast opens a window that later steps benefit from. This one is for a buff
// that applies to the triggering cast ITSELF (window 'thisCast').
function castMatchIsThisStep(trigger, ctx) {
    if (ctx.stepKey == null && ctx.stepTypes == null) return false;
    if (Array.isArray(trigger.skillKeys)) return trigger.skillKeys.includes(ctx.stepKey);
    if (trigger.skillType == null) return false;
    return ctx.stepTypes?.includes(trigger.skillType) ?? false;
}

// Most recent fire end-time for a trigger, across whichever match mode applies.
function mostRecentFireEnd(trigger, ctx) {
    if (Array.isArray(trigger.skillKeys)) {
        let latest = null;
        for (const k of trigger.skillKeys) {
            const end = ctx.lastFireEndByKey?.get(k);
            if (end != null && (latest == null || end > latest)) latest = end;
        }
        return latest;
    }
    if (trigger.skillType == null) return null;
    return ctx.lastFireEndByType.get(trigger.skillType) ?? null;
}

/** How often a trigger has fired on earlier steps; same precedence as the match above. */
function fireCountOf(trigger, ctx) {
    if (!Array.isArray(trigger.skillKeys)) return ctx.fireCountByType.get(trigger.skillType) ?? 0;
    return trigger.skillKeys.reduce((count, skillKey) => count + (ctx.fireCountByKey?.get(skillKey) ?? 0), 0);
}

function isEffectOnAtStep(effect, ctx) {
    // Resonance Mode gate first (cheap, build-level): if it fails, inactive
    // regardless of any window/trigger (docs/history/archive/RESONANCE-MODE-SPEC.md §5).
    if (effect.mode && ctx.resonanceMode !== effect.mode) return false;

    const win = effect.window, trig = effect.trigger;
    // Back-compat for data predating the taxonomy: unconditional on, else off.
    if (!win || !trig) return isUnconditional(effect);

    switch (win.type) {
        case 'always':
            return true;
        case 'stateBound':
            // win.states (array) is an OR of several state names — e.g. Phoebe's
            // "When in the Absolution status and Confession status" actually means
            // EITHER (the two states are explicitly mutually exclusive in her own
            // kit text — a literal AND is impossible). Mirrors trigger.skillKeys'
            // OR-of-several-identifiers shape for castMatch.
            return Array.isArray(win.states)
                ? win.states.some(stateName => stateActive(ctx.activeStates, stateName))
                : stateActive(ctx.activeStates, win.state);
        case 'persist':
            return trig.type === 'castMatch' ? castMatchFiredBefore(trig, ctx) : false;
        case 'thisCast':
            // ON only for the triggering cast itself: "When casting X, <that
            // cast> gains …" (Changli's Secret Strategist scaling True Sight
            // Conquest/Charge by her Enflamement stacks). 'persist' cannot
            // express this — its castMatch check looks at strictly EARLIER
            // steps, so it would miss the very cast the buff is for and then
            // wrongly apply to every step after it. Curated-only, via
            // data/effect-overrides.json; the parser never emits this window.
            return trig.type === 'castMatch' && castMatchIsThisStep(trig, ctx);
        case 'seconds': {
            if (trig.type !== 'castMatch' || (trig.skillKeys == null && trig.skillType == null)) return false;
            const lastEnd = mostRecentFireEnd(trig, ctx);
            if (lastEnd == null) return false;
            return isActiveOnHit({ window: { start: lastEnd, end: lastEnd + win.seconds } }, { time: ctx.startTime });
        }
        case 'untilConsumed': {
            // ON from the trigger's most recent fire until a CONSUMING cast
            // happens ("the next X consumes this buff"). win.consumedBy uses
            // the same identifier shape as triggers ({skillKeys} or
            // {skillType}); re-triggering after consumption re-arms the buff.
            // Authored via data/effect-overrides.json (2026-07-05).
            // `seconds` also ends it that long after the fire;
            // `includesTriggerCast` turns it on for the triggering cast itself.
            if (trig.type !== 'castMatch' || (trig.skillKeys == null && trig.skillType == null)) return false;
            if (win.includesTriggerCast && castMatchIsThisStep(trig, ctx)) return true;
            const tEnd = mostRecentFireEnd(trig, ctx);
            if (tEnd == null) return false;
            if (win.seconds != null && ctx.startTime >= tEnd + win.seconds) return false;
            const cEnd = win.consumedBy ? mostRecentFireEnd(win.consumedBy, ctx) : null;
            return cEnd == null || cEnd < tEnd;
        }
        default:
            return false;
    }
}

/**
 * Manual per-effect stack counts from a build, as `scaleEffect` expects them.
 * Keys use the effectToggles key format (CLAUDE.md invariant):
 * `S{level}.{index}` for chain effects, `IH{node}.{index}` for inherent ones.
 * Non-numeric / negative entries are dropped rather than coerced.
 *
 * @param {object} build
 * @returns {Map<string, number>}
 */
export function manualStacksFrom(build) {
    const out = new Map();
    for (const [key, raw] of Object.entries(build?.effectStacks ?? {})) {
        const count = Number(raw);
        if (Number.isFinite(count) && count >= 0) out.set(key, Math.trunc(count));
    }
    return out;
}

/**
 * Unlocked stackable effects whose stack count the rotation CANNOT derive, each
 * with the user's own count when one is set. One row per effect the sim would
 * otherwise credit a bare single stack for.
 *
 * This is what the build editor's stack stepper renders. Showing the row is the
 * point: an underivable number must be visible and fixable, never a silent
 * assumption buried in the damage total (2026-07-31 precedent — a correct-but-
 * unexplained number reads as a broken app).
 *
 * Mode-gated effects the build's mode excludes are omitted, matching every other
 * resolver here.
 *
 * @param {object} build
 * @param {object} resonator
 * @returns {Array<{ key, stat, element, skillType, perStack, maxStacks,
 *                   stacks, stacksSource, condition }>}
 */
export function underivableStacks(build, resonator, resourceNames = null, stats = null) {
    const resonanceMode = build?.resonanceMode ?? null;
    const manualStacks = manualStacksFrom(build);
    const out = [];
    for (const { effect: unlockedEffect, key } of unlockedEffects(build, resonator)) {
        const effect = withDerivedValue(unlockedEffect, derivedSourcesOf(stats));
        if (!effect.stackable) continue;
        if (!modeGateOk(effect, resonanceMode)) continue;
        const trigger = effect.stackTrigger;
        // A gauge-scaled effect is derivable only when the resonator actually
        // HAS a curated definition for that gauge; without one the rotation
        // still cannot answer, so the row stays and the stepper applies.
        const fromResource = trigger?.type === 'resource'
            && (resourceNames == null || resourceNames.has(String(trigger.resource ?? '').toLowerCase()));
        const derivable = fromResource
            || (trigger?.type === 'castMatch' && trigger.skillType != null);
        const manual = manualStacks.get(key);
        if (derivable && manual == null) continue;      // the rotation answers this one
        out.push({
            key,
            stat: effect.stat,
            element: effect.element ?? null,
            skillType: effect.skillType ?? null,
            perStack: effect.perStack,
            maxStacks: effect.maxStacks ?? null,
            stacks: manual ?? 1,
            stacksSource: manual != null ? 'manual' : 'unknown',
            condition: effect.condition ?? '',
        });
    }
    return out;
}

/**
 * Stack-scale an effect. Non-stackable → returned unchanged.
 *
 * Stack count, in precedence order:
 *   1. the user's own count for this slot (`build.effectStacks`, via
 *      ctx.manualStacks) — capped at maxStacks when one is known;
 *   2. a `resource` stackTrigger → the named gauge, divided by what one stack
 *      costs. `consumed: true` reads what THIS STEP SPENDS
 *      (ctx.resourceConsumed); otherwise the level entering this step
 *      (ctx.resourceLevels);
 *   3. a `targetStack` stackTrigger → a kit stack held on the TARGET whose
 *      applications are ICD-limited per source skill (ctx.targetStacks). Like
 *      (2) it is the exact count and is not re-capped;
 *   4. a resolvable castMatch stackTrigger → number of fires so far
 *      (fireCountOf), capped at maxStacks;
 *   5. none of those → ONE stack, flagged `stacksUnknown`.
 *
 * On (2): the gauge is the exact count, so it is NOT capped at maxStacks — the
 * gauge's own `cap` already bounds it, and the two agree by construction
 * (Changli holds up to 4 Enflamement and her buff reads up to 4 stacks). A
 * gauge with no curated definition returns null, which falls through to (4)
 * rather than reading as an empty gauge — "no definition" and "empty" must stay
 * distinguishable.
 *
 * On (4): the count is genuinely underivable, not zero and not the ceiling.
 * Most remaining stack sources are things the rotation does not describe — a
 * Havoc Bane count on the target (Yangyang: Xuanling), how many distinct
 * teammates cast an Echo Skill, a resource gauge with no curated definition. Crediting `maxStacks` here would silently multiply a
 * buff by its ceiling: Lynae's Premixed Hue is 55% per stack to 25 stacks, so
 * the difference between the floor and the ceiling is +55% vs +1375% Spectro
 * DMG on an assumption the app cannot support. So it credits the conservative
 * floor and SAYS it did — a number the app cannot derive must be visible as
 * underivable, never quietly picked (2026-07-31; mirrors the zeroReason
 * precedent, see docs/history/archive/HISTORY.md). The build editor's stack stepper is how the
 * user supplies the real count, which is then path (1).
 *
 * Every scaled effect carries `stacks` and `stacksSource`
 * ('manual' | 'derived' | 'unknown') so the UI can render provenance.
 */
function scaleEffect(parsedEffect, ctx, key = null) {
    const effect = withDerivedValue(parsedEffect, ctx.derivedSources);
    if (!effect.stackable) return effect;
    const cap = effect.maxStacks ?? null;
    const capped = (count) => (cap != null ? Math.min(count, cap) : count);

    // A BAND is one branch of a piecewise per-stack function: Yangyang:
    // Xuanling amplifies 10%/stack at 1-3 stacks of Havoc Bane and 12%/stack at
    // 4-6. The game ships those as two effects, and they are mutually exclusive
    // by stack count — applying both (as this did before 2026-08-01) credits
    // 10% AND 12% simultaneously. Outside its band an effect contributes
    // nothing, so exactly one branch is ever live.
    // The band is tested against the RAW count and gates whether the branch
    // applies at all; `maxStacks` then caps what that branch is worth. The two
    // are different limits and must not be collapsed — Yangyang's 4-6 branch is
    // 12% per stack "up to 36%", i.e. it needs 4+ stacks present but pays for at
    // most 3 of them. Capping first would pull a raw 4 down to 3 and wrongly
    // light up the 1-3 branch instead.
    const inBand = (count) => !effect.stackBand
        || (count >= (effect.stackBand.min ?? 0) && count <= (effect.stackBand.max ?? Infinity));
    const banded = (raw, source) => (inBand(raw)
        ? { ...effect, value: effect.perStack * capped(raw), stacks: capped(raw), stacksSource: source }
        : { ...effect, value: 0, stacks: raw, stacksSource: source, outOfBand: true });

    const manual = key != null ? ctx.manualStacks?.get(key) : undefined;
    if (manual != null) return banded(manual, 'manual');

    const stackTrigger = effect.stackTrigger;
    if (stackTrigger && stackTrigger.type === 'resource') {
        // "For each [X] CONSUMED" counts what this step spends, not what it
        // holds — which makes the effect self-scoping: it is 0 on every cast
        // that spends nothing, so it needs no skill-name binding to stay off
        // the rest of the kit. Reading the held level instead would pay Denia's
        // +150% per Dark Core on every step of her rotation.
        if (stackTrigger.consumed) {
            const spent = resourceConsumedAt(ctx.resourceConsumed, stackTrigger.resource, ctx.stepIndex);
            return banded(Math.floor(spent / (stackTrigger.perStackCost ?? 1)), 'resource');
        }
        const level = resourceLevelAt(ctx.resourceLevels, stackTrigger.resource, ctx.stepIndex);
        if (level != null) return banded(Math.floor(level / (stackTrigger.perStackCost ?? 1)), 'resource');
    }
    // A stack held on the TARGET whose applications are ICD-limited per source
    // skill (target-stacks.js). Like a gauge, the timeline IS the exact count,
    // so it is not re-capped here — the def's own `cap` already bounds it, and
    // a stack that has decayed is simply not in the count. null means "not
    // modelled" and falls through to the underivable path; 0 is a real empty.
    if (stackTrigger && stackTrigger.type === 'targetStack') {
        const held = targetStackAt(ctx.targetStacks, stackTrigger.stack, ctx.stepIndex);
        if (held != null) return banded(held, 'targetStack');
    }
    if (stackTrigger?.type === 'castMatch' && (stackTrigger.skillKeys || stackTrigger.skillType != null)) {
        return banded(fireCountOf(stackTrigger, ctx), 'derived');
    }

    // Underivable: ONE stack. A banded effect whose band excludes 1 contributes
    // nothing rather than silently claiming its floor (Yangyang's 4-6 branch is
    // not live just because we cannot count Havoc Bane).
    return { ...banded(1, 'unknown'), stacksUnknown: true };
}

// =============================================================================
// Team-wide buff propagation (P13 Team Effect Model L3)
// =============================================================================

// A chain/inherent effect is TEAM-WIDE only when the team is the RECIPIENT of
// the stat increase ("ATK of all team members", "all team members' ATK",
// "Resonators in the team gain X") — NOT when the team is the ACTOR of a
// condition ("when Resonators in the team inflict Fusion Burst, <self>'s ...",
// which is a SELF buff gated on a team condition). The recipient phrasing below
// excludes the actor case by construction.
const TEAM_RECIPIENT_RE = new RegExp([
    /\b(?:of|to|for)\s+all\s+(?:nearby\s+)?(?:team members|resonators(?:\s+in\s+the\s+team)?|characters(?:\s+nearby)?|party members)\b/,
    /\ball\s+team\s+members['’]/,
    /\ball\s+team\s+members\s+(?:is|are|gains?)\b/,
    /\b(?:all\s+)?(?:nearby\s+)?resonators\s+in\s+the\s+team\s+gain\b/,
    /\ball\s+(?:nearby\s+)?party\s+members\b/,
    /\ball\s+characters\s+nearby\b/,
    /\bnearby\s+party\s+members\b/,
    // "all Resonators in the team deal 20% more DMG" — the team is what deals
    // more, i.e. the RECIPIENT. `deal` alone would be ambiguous (the ACTOR form
    // "a Resonator in the team deals Tune Break DMG" is a trigger, not a grant),
    // so this requires both "all" and a percentage on the verb.
    /\ball\s+(?:nearby\s+)?resonators\s+in\s+the\s+team\s+deals?\s+[\d.]+\s*%/,
    // "grants all Resonators in the team 25% …" / "gives all team members 25% …".
    // A GRANT VERB in front of the team phrase is as much a recipient marker as
    // "gain" behind it, and four real team buffs (Camellya S4, Roccia S2 ×2,
    // Jinhsi S4) were being scoped to self for want of it.
    /\b(?:grants?|gives?|provides?)\s+(?:a\s+|an\s+)?(?:[\d.]+\s*%\s+[^.]{0,40}?\s+)?(?:to\s+)?(?:all\s+)?(?:nearby\s+)?(?:resonators(?:\s+in\s+the\s+team)?|team members|party members)\b/,
    // "… to Resonators in the team" — the of/to/for form without "all".
    /\b(?:of|to|for)\s+(?:all\s+)?(?:nearby\s+)?resonators\s+in\s+the\s+team\b/,
    // "Resonators in the team WITH <qualifier> gain …" / "… within <place> have
    // their … increased". The qualifier run may not cross a clause boundary and
    // may not contain an ACTION verb, which is what keeps the ACTOR form ("when
    // Resonators in the team inflict Fusion Burst, <self> gains …") out: there
    // the team is what does something, not what receives it.
    /\bresonators\s+in\s+the\s+team\b(?:(?!\b(?:inflicts?|deals?|applies|apply|hits?|defeats?|casts?|uses?|consum\w+)\b)[^.,;]){0,60}?\b(?:gains?|obtains?|have\s+their)\b/,
].map(regex => regex.source).join('|'), 'i');

/** Does this effect's condition describe a buff GRANTED TO the whole team? */
export function isTeamWideBuff(conditionText) {
    return TEAM_RECIPIENT_RE.test(conditionText || '');
}

/**
 * Is this parsed effect team-wide? Prefers the flag preprocess stored from the
 * WHOLE clause, because `effect.condition` is truncated to 120 chars for
 * display and the recipient phrase is usually the last thing a grant sentence
 * says — reading it from the truncated text silently scoped 5 effects to self,
 * two of them Verina's. Falls back to the text for callers holding a raw clause.
 */
export function effectIsTeamWide(effect) {
    return typeof effect?.teamWide === 'boolean' ? effect.teamWide : isTeamWideBuff(effect?.condition);
}

function emptyTeamBundle() {
    return { atkRatio: 0, critRate: 0, critDmg: 0, energyRegen: 0,
        // dmgAll is the ALL-ATTRIBUTE DMG bonus — scoped to no element and no
        // skill type. Without a bucket of its own it had nowhere to land, so a
        // team-wide 'Resonators in the team gain 20% All-Attribute DMG Bonus'
        // was parsed, classified team-wide, and then silently dropped here.
        dmgAll: 0,
        dmgByElement: {}, dmgBySkillType: {},
        amplifyByElement: {}, amplifyByType: {}, amplifyAll: 0 };
}

// Can this team-wide effect's activation be derived as REAL time windows?
// Requires a resolvable castMatch trigger (a mechanical skillType or exact
// skillKeys) + a seconds window + a stat kind the per-step window path can
// apply (atk / element-DMG / skill-type-DMG / amplify). Everything else stays
// in the FLAT bundle: unconditional always-on auras (genuinely
// timing-independent), unresolved-trigger effects (no honest timing
// derivable — e.g. Sanhua/Baizhi S6), and crit kinds (a post-hoc damage
// multiplier can't express a crit-mix change). A DERIVED effect takes the
// window path whatever its stat: its value is read off the giver at the cast,
// and the receiver folds it in per step (buff-windows.js isStepStatWindow).
function isWindowableTeamEffect(effect) {
    return effect.trigger?.type === 'castMatch'
        && (effect.trigger.skillType != null || Array.isArray(effect.trigger.skillKeys))
        && effect.window?.type === 'seconds' && effect.window.seconds > 0
        && (effect.stat === 'atkRatio' || effect.stat === 'elementBonus'
            || effect.stat === 'skillTypeBonus' || effect.stat === 'amplify' || effect.derived != null);
}

/**
 * The FLAT team-wide buff bundle a member GIVES the rest of the team — the sum
 * of its unlocked team-wide effects whose timing CANNOT be honestly windowed
 * (see isWindowableTeamEffect; windowable effects moved to
 * teamWideWindowSpecs + team-sim.js's team-buff timeline, 2026-07-15).
 * Mode-gated effects respect the build's mode. The member's OWN damage already
 * gets these via its per-step effect resolution, so the team sim applies this
 * bundle only to OTHER members (no double-count).
 *
 * @returns {{atkRatio,critRate,critDmg,energyRegen,dmgByElement,dmgBySkillType,
 *            amplifyByElement,amplifyByType,amplifyAll}}
 */
export function teamWideContribution(build, resonator) {
    const mode = build?.resonanceMode ?? null;
    const out = emptyTeamBundle();
    const ctx = { fireCountByType: new Map(), manualStacks: manualStacksFrom(build) };
    for (const { effect, key } of unlockedEffects(build, resonator)) {
        if (!effectIsTeamWide(effect)) continue;
        if (effect.mode && effect.mode !== mode) continue;        // resonance-mode gate
        if (isWindowableTeamEffect(effect)) continue;             // → timeline path
        const scaled = scaleEffect(effect, ctx, key);
        const value = scaled.value ?? 0;
        if (!(value > 0)) continue;
        switch (scaled.stat) {
            case 'dmgBonus':       out.dmgAll += value; break;
            case 'atkRatio':       out.atkRatio += value; break;
            case 'critRate':       out.critRate += value; break;
            case 'critDmg':        out.critDmg += value; break;
            case 'energyRegen':    out.energyRegen += value; break;
            case 'elementBonus':   if (scaled.element != null) out.dmgByElement[scaled.element] = (out.dmgByElement[scaled.element] || 0) + value; break;
            case 'skillTypeBonus': if (scaled.skillType) out.dmgBySkillType[scaled.skillType] = (out.dmgBySkillType[scaled.skillType] || 0) + value; break;
            case 'amplify':
                if (scaled.element != null) out.amplifyByElement[scaled.element] = (out.amplifyByElement[scaled.element] || 0) + value;
                else if (scaled.skillType) out.amplifyByType[scaled.skillType] = (out.amplifyByType[scaled.skillType] || 0) + value;
                else out.amplifyAll += value;
                break;
            default: break;   // hp/def/atkFlat/healing — out of v1 scope
        }
    }
    return out;
}

// Window-path bonusKind for a windowable team effect's stat (see
// isWindowableTeamEffect — only these kinds pass the partition).
const TEAM_EFFECT_BONUS_KIND = {
    atkRatio: 'atk', elementBonus: 'element', skillTypeBonus: 'dmgType', amplify: 'amplify',
    critRate: 'critRate', critDmg: 'critDmg', atkFlat: 'atkFlat',
};

/**
 * WINDOWABLE team-wide chain/inherent effects as trigger specs (2026-07-15):
 * everything team-sim.js needs to derive REAL activation windows from the
 * member's team-time cast events (each trigger fire opens
 * [fireEnd, fireEnd + seconds]; overlapping fires merge — the same "most
 * recent fire" semantics isEffectOnAtStep uses for the wielder's own copy).
 * Disjoint with teamWideContribution by the SAME predicate — an effect is in
 * exactly one of the two, never both.
 *
 * @returns {Array<{key, label, bonusPct, bonusKind, element, dmgType,
 *   triggerSkillType, triggerSkillKeys, seconds, raw}>}
 */
export function teamWideWindowSpecs(build, resonator) {
    const mode = build?.resonanceMode ?? null;
    const specs = [];
    const ctx = { fireCountByType: new Map(), manualStacks: manualStacksFrom(build) };
    for (const { effect, key } of unlockedEffects(build, resonator)) {
        if (!effectIsTeamWide(effect)) continue;
        if (effect.mode && effect.mode !== mode) continue;
        if (!isWindowableTeamEffect(effect)) continue;
        const scaled = scaleEffect(effect, ctx, key);
        const { value, maxStacks, stackLimit } = windowSpecStacking(effect, scaled);
        if (!(value > 0) && !effect.derived) continue;
        const kind = TEAM_EFFECT_BONUS_KIND[scaled.stat];
        specs.push({
            key,
            maxStacks,
            stackLimit,
            label: slotLabel(key),
            bonusPct: value,
            bonusKind: kind === 'dmgType' ? 'unknown' : kind,
            element: kind === 'element' ? scaled.element : null,
            dmgType: kind === 'dmgType' ? scaled.skillType : null,
            triggerSkillType: scaled.trigger.skillType ?? null,
            triggerSkillKeys: Array.isArray(scaled.trigger.skillKeys) ? scaled.trigger.skillKeys : null,
            firesOnOutro: scaled.trigger.skillType === 'outro' || !!scaled.trigger.orOutro,
            seconds: scaled.window.seconds,
            raw: scaled.condition ?? '',
            ...(effect.derived ? { derived: effect.derived, onFieldOnly: !!effect.onFieldOnly } : {}),
        });
    }
    return specs;
}

/**
 * A team window's per-window value and stack cap. A stack per fire of the
 * effect's OWN trigger (Lupa S2: each qualifying cast is one stack) is counted
 * by team-sim over the fires inside each window, so the spec carries the
 * per-stack value and the cap; the rotation-less ctx would count 0 here.
 * An underivable count is one stack per window, and several windows still add up
 * to the effect's own cap (`stackLimit`: Sanhua S6 2, Roccia S2 3).
 */
function windowSpecStacking(effect, scaled) {
    const { stackTrigger, trigger } = effect;
    const stacksPerFire = scaled.stacksSource === 'derived'
        && stackTrigger.skillType === trigger.skillType && stackTrigger.skillKeys?.join() === trigger.skillKeys?.join();
    return stacksPerFire
        ? { value: effect.perStack, maxStacks: effect.maxStacks ?? 1, stackLimit: effect.maxStacks ?? 1 }
        : { value: scaled.value ?? 0, maxStacks: 1, stackLimit: scaled.stacksUnknown ? effect.maxStacks ?? 1 : 1 };
}

/** "Chain S2" / "Inherent IH0" / "Skill node SK0" for an effect-slot key. */
function slotLabel(key) {
    const kind = key.startsWith('IH') ? 'Inherent' : key.startsWith('SK') ? 'Skill node' : 'Chain';
    return `${kind} ${key.split('.')[0]}`;
}

// NOTE (2026-07-15): the former sonataTeamWideContribution (flat-full-value
// distribution of the sonata window-path family, 2026-07-14) was REPLACED by
// team-sim.js's team-buff TIMELINE: teammates now receive these buffs as
// real windows (externalBuffWindows), credited by literal team-time overlap —
// see docs/history/archive/TEAM-BUFF-TIMELINE-PLAN.md. Its 'healing' supportTable gate became
// unnecessary too: a non-healer wielding a heal-triggered set simply never
// opens a window in the actual sim (stackTimeline finds no stepHeal gains).

/** Sum several team-wide bundles into one (for the union of OTHER members). */
export function mergeTeamBundles(bundles) {
    const out = emptyTeamBundle();
    for (const bundle of bundles) {
        if (!bundle) continue;
        out.dmgAll += bundle.dmgAll || 0;
        out.atkRatio += bundle.atkRatio || 0;
        out.critRate += bundle.critRate || 0;
        out.critDmg += bundle.critDmg || 0;
        out.energyRegen += bundle.energyRegen || 0;
        for (const [k, value] of Object.entries(bundle.dmgByElement || {})) out.dmgByElement[k] = (out.dmgByElement[k] || 0) + value;
        for (const [k, value] of Object.entries(bundle.dmgBySkillType || {})) out.dmgBySkillType[k] = (out.dmgBySkillType[k] || 0) + value;
        for (const [k, value] of Object.entries(bundle.amplifyByElement || {})) out.amplifyByElement[k] = (out.amplifyByElement[k] || 0) + value;
        for (const [k, value] of Object.entries(bundle.amplifyByType || {})) out.amplifyByType[k] = (out.amplifyByType[k] || 0) + value;
        out.amplifyAll += bundle.amplifyAll || 0;
    }
    return out;
}