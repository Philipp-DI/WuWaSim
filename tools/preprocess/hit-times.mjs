/**
 * Per-hit times for one skill key (#111, decided in #66).
 *
 * data/actionable-times.json lists when each of the key's damage instances
 * lands (`perHitTimes`, world seconds from the step start; map-timings.mjs).
 * The engine needs the same list with each hit's SHARE of the key's damage
 * row, because the row's multiplier is the sum of its instances' rates: an
 * instance's share is its own rate over the row's total.
 *
 * Refused (the engine then times the key per step, reason noPerHitTime):
 *   - every reason the extractor gives (perHitTimeReason);
 *   - multipleRows: the key gathers several display rows, so a hit cannot be
 *     tied to the row whose damage it carries;
 *   - sharesVaryByLevel: the instances' rates are not in one proportion at
 *     every skill level, so no single share is right (maintainer, 2026-12-06).
 */

import { existsSync, readFileSync } from 'node:fs';

const SHARE_DIGITS = 6;

/**
 * Stamps `hitTimes`, or a `hitTimeReason`, on every damaging autoSkillMap key
 * (a key no extraction reached gets `noEntry`), and reports the counts.
 *
 * @param {object} autoSkillMap  rid -> key -> skill entry (mutated)
 * @param {object[]} characters  projected characters; their skillDamage rows
 *        carry hitIds / hitRates per row (resonators.mjs)
 * @param {string} measuredPath  data/actionable-times.json
 */
export function stampHitTimes(autoSkillMap, characters, measuredPath) {
    const measured = existsSync(measuredPath) ? JSON.parse(readFileSync(measuredPath, 'utf8')).actionableTimes ?? {} : {};
    const counts = { timed: 0 };
    for (const character of characters) {
        const instances = instancesByKey(character.skillDamage ?? []);
        for (const [key, step] of Object.entries(autoSkillMap[character.id] ?? {})) {
            if (!step.damageIds?.length) continue;
            Object.assign(step, stepHitTimes(step, measured[character.id]?.[key], instances.get(key)));
            const outcome = step.hitTimes ? 'timed' : step.hitTimeReason;
            counts[outcome] = (counts[outcome] ?? 0) + 1;
        }
    }
    process.stderr.write(`  per-hit times:         ${JSON.stringify(counts)}\n`);
}

function stepHitTimes(step, entry, instances = { hitIds: [], hitRates: [] }) {
    if (!entry) return { hitTimeReason: 'noEntry' };
    return hitTimesFor({ entry, rowCount: step.damageIds.length, ...instances });
}

/** key -> its instances across the key's rows, as data/hit-map.json lists them. */
function instancesByKey(rows) {
    const byKey = new Map();
    for (const row of rows) {
        if (!row.hitIds?.length) continue;
        const held = byKey.get(row.key) ?? { hitIds: [], hitRates: [] };
        byKey.set(row.key, { hitIds: [...held.hitIds, ...row.hitIds], hitRates: [...held.hitRates, ...row.hitRates] });
    }
    return byKey;
}

/**
 * @param {object} input
 * @param {object} input.entry       the key's actionable-times entry
 * @param {number} input.rowCount    damage rows the key resolves to
 * @param {string[]} input.hitIds    the key's instances (hit-map), one per hit
 * @param {number[][]} input.hitRates  each instance's rate per skill level, aligned with hitIds
 * @returns {{hitTimes: {at: number, share: number}[]} | {hitTimeReason: string}}
 */
export function hitTimesFor({ entry, rowCount, hitIds, hitRates }) {
    if (!entry?.perHitTimes) return { hitTimeReason: entry?.perHitTimeReason ?? 'noMontage' };
    if (rowCount !== 1) return { hitTimeReason: 'multipleRows' };
    const shares = sharesOf(hitRates);
    if (!shares) return { hitTimeReason: 'sharesVaryByLevel' };
    const shareById = new Map(hitIds.map((id, index) => [id, shares[index]]));
    const hitTimes = entry.perHitTimes
        .map(hit => ({ at: hit.at, share: shareById.get(hit.damageId) }))
        .sort((left, right) => left.at - right.at);
    return { hitTimes };
}

/**
 * Each instance's rate over the sum, read at the level with the largest total
 * (the least rounding), or null when that proportion changes with level. The
 * game stores every rate rounded to an integer per level (Lingyang's basic 4:
 * 1027/2199 at level 1, 1111/2380 at level 2), so two levels may differ by the
 * rounding of their rates and still be one proportion.
 */
function sharesOf(hitRates) {
    if (!hitRates.length) return null;
    const levels = Math.min(...hitRates.map(rates => rates.length));
    const sharesAt = level => {
        const total = hitRates.reduce((sum, rates) => sum + rates[level], 0);
        return total > 0 ? { total, shares: hitRates.map(rates => rates[level] / total) } : null;
    };
    const byLevel = Array.from({ length: levels }, (unused, level) => sharesAt(level));
    if (!levels || byLevel.some(entry => entry === null)) return null;
    const best = byLevel.reduce((left, right) => (right.total > left.total ? right : left));
    // ±0.5 on each stored rate moves a share by at most n × 0.5 / total.
    const slack = entry => hitRates.length * 0.5 / entry.total;
    const consistent = byLevel.every(entry => entry.shares.every((share, index) =>
        Math.abs(share - best.shares[index]) <= slack(entry) + slack(best)));
    return consistent ? best.shares.map(share => +share.toFixed(SHARE_DIGITS)) : null;
}
