// src/core/cast-extra-hits.js
/**
 * Damage instances a cast ADDS under a Resonance Mode, each priced as its own
 * damage row (#21). Aemeath is the one case:
 *
 *   "When in [Resonance Mode - Tune Rupture], Resonance Skill [Seraphic Duet]
 *    removes [Rupturous Trail] stacks on nearby targets and additionally deals
 *    5 instances of [Tune Rupture DMG] … For each stack of [Rupturous Trail]
 *    removed from a target, the DMG Multiplier of the additional instances …
 *    is increased by 4%."
 *   Stardust: "casting Resonance Skill [Seraphic Duet] additionally deal 10
 *    instances of [Tune Rupture DMG]."
 *
 * The game ships the instances as two bullets on the Duet montage, a 5-hit
 * and a 10-hit one, whose spawn tags make them exclusive: 10 in Stardust
 * Resonance, 5 outside it (DT_ReBulletDataMain 1210110507/8; maintainer
 * 2026-12-06: 10 total). Every instance is damage row 12100007004 (type 12,
 * Tune Rupture DMG), resolved as its OWN key, so a clause naming Seraphic Duet
 * (S2's +100%) does not reach it.
 *
 * The per-instance multiplier is the product of two buffs the maintainer ruled
 * multiply (2026-12-06):
 *   - Trail: +4% per Rupturous Trail stack consumed (buff 1210072021, EE 128).
 *     `trailStacks` is the count at the cast (rupturous-trail.js, #136). Priced
 *     outside a rotation, only S6's "While casting Resonance Skill [Seraphic
 *     Duet], inflict 10 stacks" stands, which the same cast spends.
 *   - S2's ramp: each instance that hits adds a 20% stack, 1s, up to 5 (buff
 *     1210062003, a HitTrigger), so instance k of a cast carries min(k, 5)
 *     stacks. Read off her S2 status-lane `multiplierUp` (`statusGrant:
 *     'tune_rupture'`), so it is chain-gated by the node itself. The hits land
 *     0.06s (10-hit: 0.03s) apart, inside the 1s.
 */
import { unlockedEffects } from './buffs.js';

export const CAST_EXTRA_HITS = Object.freeze({
    1210: [{
        mode: 'tune_rupture',
        keys: ['forte_heavy_seraphic_duet_encore', 'forte_heavy_seraphic_duet_overture'],
        rowKey: 'forte_heavy_seraphic_duet_bonus_dmg_per_instance',
        count: 5,
        countInState: { state: 'Stardust Resonance', count: 10 },
        trailPerStack: 0.04,
        trailOnCastByChain: { 6: 10 },
        rampStatus: 'tune_rupture',
    }],
});

function byChain(table, chainLevel) {
    const levels = Object.keys(table ?? {}).map(Number).filter(level => level <= chainLevel);
    return levels.length ? table[Math.max(...levels)] : 0;
}

/** The Trail stacks the cast itself inflicts before its hits land (S6), at this chain level. */
export function onCastTrail(entry, chainLevel) {
    return byChain(entry.trailOnCastByChain, chainLevel);
}

/**
 * The extra instances one cast adds, each with its multiplier factor.
 * @param {object} build      — chain, resonanceMode
 * @param {object} resonator  — dataset entry
 * @param {string} skillKey   — the cast
 * @param {Iterable<string>|null} states — named states standing at the cast
 * @param {number|null} trailStacks — Rupturous Trail at the cast; null outside a rotation
 * @returns {Array<{ rowKey: string, factor: number }>}
 */
export function castExtraInstances(build, resonator, skillKey, states = null, trailStacks = null) {
    const mode = build?.resonanceMode ?? null;
    return (CAST_EXTRA_HITS[resonator?.id] ?? [])
        .filter(entry => entry.keys.includes(skillKey) && (!entry.mode || entry.mode === mode))
        .flatMap(entry => instancesOf(entry, build, resonator, states, trailStacks));
}

function instancesOf(entry, build, resonator, states, trailStacks) {
    const inState = [...(states ?? [])].includes(entry.countInState?.state);
    const count = inState ? entry.countInState.count : entry.count;
    const trailFactor = 1 + entry.trailPerStack * (trailStacks ?? onCastTrail(entry, build?.chain ?? 0));
    const ramp = rampOf(entry, build, resonator);
    return Array.from({ length: count }, (_, instance) => ({
        rowKey: entry.rowKey,
        factor: trailFactor * (1 + ramp.perStack * Math.min(instance, ramp.maxStacks)),
    }));
}

// The per-instance ramp a status-lane `multiplierUp` grants (Aemeath S2), or none.
function rampOf(entry, build, resonator) {
    const mode = build?.resonanceMode ?? null;
    const effect = unlockedEffects(build, resonator, 'status').map(({ effect: grant }) => grant)
        .find(grant => grant.statusGrant === entry.rampStatus && grant.stat === 'multiplierUp'
            && (!grant.mode || grant.mode === mode));
    return effect ? { perStack: effect.perStack ?? 0, maxStacks: effect.maxStacks ?? Infinity } : { perStack: 0, maxStacks: 0 };
}
