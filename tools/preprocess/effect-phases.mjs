/**
 * The effect passes of preprocessing, in their one order (roadmap step 4, #102).
 *
 * A slot key (`S{level}.{index}`, `IH{node}.{index}`, `SK{node}.{index}`) is an
 * address by position, and `data/effect-overrides.json` and saved builds'
 * `effectStacks` both point at effects through it (CLAUDE.md, "Effect-slot keys
 * are FROZEN before anything reads them"). So the passes run in two phases:
 *
 *   1. COUNT-CHANGING: every pass that may add or drop an effect.
 *   2. FROZEN: `freezeEffectSlots()` records each node's effect count, and only
 *      that table reaches the passes that read slot keys (modes + overrides,
 *      then supersession). A count change after the freeze throws.
 *
 * `tools/preprocess.mjs` `main()` and the fingerprint replay
 * (`tools/effect-slot-pins.mjs`) both call `runEffectPhases`, so the two cannot
 * disagree on the order: a reorder here changes the replay at once and
 * `tests/effect-slot-fingerprint.test.mjs` fails without a data regen.
 */
import { readFileSync } from 'node:fs';
import { addMissedEffects } from '../effect-overrides.js';
import { applyBuffFacts } from './buff-facts.mjs';
import { bindSkillScopes } from './skill-scope.mjs';
import { bindDerivedBuffs } from './derived-buffs.mjs';
import { bindCastTriggers } from './cast-triggers.mjs';
import { applyResonanceModesAndOverrides } from './effects.mjs';
import { markSupersededInherents } from './inherent-replace.mjs';
import { assertSlotsUnchanged, freezeEffectSlots } from './effect-freeze.mjs';

const ADDITIONS = JSON.parse(readFileSync(new URL('../../data/effect-overrides.json', import.meta.url), 'utf8')).additions;

/**
 * A STATE-GATED multiplier stated in a skill node with no named skill enhances
 * THE NODE IT IS WRITTEN IN. The game writes these as one bulleted branch per
 * state — Phoebe's Liberation carries
 *     - [Absolution] Enhancement: Increase DMG Multiplier by 255%.
 *     - [Confession] Enhancement: Apply 8 of [Spectro Frazzle] to targets hit.
 * — where "Enhancement" has an elided subject and the node supplies it. The
 * state gate is what makes this safe to assume: a clause that meant some OTHER
 * skill would have to name it, and a named subject binds through
 * bindSkillScopes before this ever runs. Without the scope these were dropped
 * outright (unscoped, +255% would multiply her whole kit).
 */
function scopeStateGatedSkillNodeMultipliers(resonator) {
    for (const node of resonator.skillNodeEffects ?? []) {
        for (const effect of node.effects) {
            if (effect.stat !== 'multiplierUp') continue;
            if ((effect.skillKeys?.length ?? 0) > 0 || effect.skillType != null) continue;
            if (effect.structuralTrigger?.type !== 'inState') continue;
            effect.skillKeys = node.skillKeys.slice();
        }
    }
}

/**
 * A skill-node `multiplierUp` that bindSkillScopes could not scope is DROPPED,
 * not shipped. Unscoped, it multiplies every hit the wielder throws (CLAUDE.md,
 * "An UNSCOPED multiplierUp multiplies the WHOLE kit"), and this source had no
 * prior behaviour to preserve, so the safe default is to apply nothing rather
 * than to inflate silently. A multiplier scaled by what a cast CONSUMES is
 * already scoped by arithmetic (its stack count is zero on every cast that
 * spends nothing): Denia's "+150% per [Dark Core] consumed" is the whole set.
 *
 * @returns {number} effects dropped
 */
function dropUnscopedSkillNodeMultipliers(resonator) {
    const selfScopedByConsumption = (effect) =>
        effect.stackTrigger?.type === 'resource' && effect.stackTrigger.consumed === true;
    let dropped = 0;
    for (const node of resonator.skillNodeEffects ?? []) {
        const before = node.effects.length;
        node.effects = node.effects.filter(effect =>
            effect.stat !== 'multiplierUp'
            || (effect.skillKeys?.length ?? 0) > 0
            || effect.skillType != null
            || selfScopedByConsumption(effect));
        dropped += before - node.effects.length;
    }
    if (resonator.skillNodeEffects) {
        resonator.skillNodeEffects = resonator.skillNodeEffects.filter(node => node.effects.length);
        if (!resonator.skillNodeEffects.length) delete resonator.skillNodeEffects;
    }
    return dropped;
}

/**
 * Run every effect pass in order. `until: 'freeze'` stops right after the
 * freeze, which is the moment the overrides read their slots (the fingerprint
 * tool pins override targets there).
 *
 * @param {Array<object>} resonators — projected resonators, mutated in place
 * @param {{ autoSkillMap: object, buffFacts: object, derivedBuffs: object, castTriggers: object, skillNameKeys: Object<string, Map<string, string[]>> }} inputs
 * @param {{ until?: 'freeze'|'end' }} [options]
 * @returns {{ frozen: import('./effect-freeze.mjs').FrozenEffectTable, tally: object }}
 */
export function runEffectPhases(resonators, { autoSkillMap, buffFacts, derivedBuffs, castTriggers, skillNameKeys }, { until = 'end' } = {}) {
    const tally = { moved: 0, scoped: 0, bound: 0, dropped: 0, unscopedDropped: 0, derived: 0, castBound: 0, superseded: 0 };

    // ── Phase 1: count-changing ──────────────────────────────────────────────
    for (const resonator of resonators) {
        // The game's own bucket and skill scope (buff-facts.mjs). BEFORE
        // bindSkillScopes on purpose: that pass DROPS a `needsScope` effect that
        // resolved no skills, and the game's skill-id list is what saves the ones
        // whose kit names no matcher can reach.
        const { moved, scoped } = applyBuffFacts(resonator, buffFacts);
        tally.moved += moved;
        tally.scoped += scoped;
    }
    for (const resonator of resonators) {
        const { bound, dropped } = bindSkillScopes(
            resonator, autoSkillMap?.[String(resonator.id)], skillNameKeys[String(resonator.id)]);
        tally.bound += bound;
        tally.dropped += dropped;
    }
    for (const resonator of resonators) {
        tally.derived += bindDerivedBuffs(resonator, derivedBuffs);
        tally.castBound += bindCastTriggers(resonator, castTriggers);
        scopeStateGatedSkillNodeMultipliers(resonator);
        tally.unscopedDropped += dropUnscopedSkillNodeMultipliers(resonator);
        addMissedEffects(resonator, ADDITIONS[resonator.id], autoSkillMap?.[resonator.id]);
    }

    const frozen = freezeEffectSlots(resonators);
    if (until === 'freeze') return { frozen, tally };

    // ── Phase 2: frozen — passes that read slot keys ─────────────────────────
    applyResonanceModesAndOverrides(frozen);
    // A sequence node can REPLACE an inherent skill; applying both stacks two
    // readings of one effect (see inherent-replace.mjs).
    for (const resonator of resonators) tally.superseded += markSupersededInherents(resonator);
    assertSlotsUnchanged(frozen);
    return { frozen, tally };
}
