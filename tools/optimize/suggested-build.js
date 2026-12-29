/**
 * P12 — suggested-build search.
 *
 * Picks the best (sonata set × weapon) pairing for a resonator's reference
 * rotation by simming every candidate combination and keeping the highest total
 * damage. Sets are pruned by element + role (candidateSonatasFor); weapons are
 * every 4★ and 5★ of the resonator's type (candidateWeaponsFor), so the grid is
 * a few sets × up to ~22 weapons.
 *
 * The winner is surfaced on an empty build as a one-click default suggestion,
 * and is also the anchor the per-sequence weights are computed at (a realistic,
 * best-in-slot-ish build, per §2 "accurate for a well-invested build").
 *
 * Pure + headless: consumes the same sim the runtime uses (sim-eval.totalDamage).
 */

import { referenceBuild, candidateSonatasFor, candidateWeaponsFor, scalingStatFor } from './reference-build.js';
import { allocateSubstats, allocationToSubstats } from '../../src/core/substat-allocate.js';
import { totalDamage, TARGET } from './sim-eval.js';
import { pickGear } from './gear-search.js';

// A template with the mains/cost layout kept but substats stripped — the base
// the allocator co-optimizes from. The fixed package would otherwise pre-load
// the build with the stats the allocator is meant to choose.
const stripSubstats = (template) => template.map(slot => ({ ...slot, subStats: [] }));

/**
 * Pick the best (sonata × weapon × co-optimized substats) for a resonator's
 * reference rotation.
 *
 * @returns {{ sonataId, weaponId, damage, substatTarget, substatCounts,
 *             candidates:{sonatas:number[], weapons:number[]} } | null}
 */
export function pickBestBuild({ resonator, dataset, rotation, template, sequenceLevel = 0 }) {
    const sonatas = candidateSonatasFor(resonator, dataset);
    const weapons = candidateWeaponsFor(resonator, dataset);
    if (sonatas.length === 0 || weapons.length === 0) return null;

    const scaling = scalingStatFor(resonator);
    const baseTemplate = stripSubstats(template);

    const buildWith = (sonataId, weaponId, echoes) =>
        referenceBuild({ resonator, dataset, sequenceLevel, sonataId, rotation, template: echoes, weaponId });
    const best = pickGear({
        sonataIds: sonatas, weaponIds: weapons,
        roughScore: (sonataId, weaponId) => totalDamage(buildWith(sonataId, weaponId, template), dataset, TARGET),
        tune: (sonataId, weaponId) => {
            const { damage, counts } = allocateSubstats({ baseBuild: buildWith(sonataId, weaponId, baseTemplate), dataset, scaling, target: TARGET });
            return { score: damage, counts };
        },
    });

    return {
        sonataId: best.sonataId,
        weaponId: best.weaponId,
        damage: best.score,
        substatCounts: best.counts,
        substatTarget: allocationToSubstats(best.counts, scaling, dataset.statRanges),
        candidates: { sonatas, weapons },
    };
}
