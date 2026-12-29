// Best (sonata × weapon) for a build. The order of two weapons can flip once
// each has its own substats, so close weapons are compared tuned.

const CONTENDER_SHARE = 0.9;
const TIE = 1e-6;

const highest = (entries) => entries.reduce((best, entry) => (!best || entry.score > best.score + TIE ? entry : best), null);

/**
 * Tuning is slow, so it runs in two steps: every sonata with its roughly best
 * weapon, then the winning sonata with each weapon that scored close to that one.
 *
 * @param {(sonataId, weaponId) => number} roughScore
 * @param {(sonataId, weaponId) => {score: number}} tune
 * @returns the winning `tune` result with its sonataId and weaponId, or null
 */
export function pickGear({ sonataIds, weaponIds, roughScore, tune }) {
    const tuned = (sonataId, weaponId) => ({ ...tune(sonataId, weaponId), sonataId, weaponId });

    const leaders = sonataIds.map(sonataId => {
        const weapons = weaponIds.map(weaponId => ({ weaponId, score: roughScore(sonataId, weaponId) }));
        const leader = highest(weapons);
        return { ...tuned(sonataId, leader.weaponId), weapons, roughBest: leader.score };
    });
    const winner = highest(leaders);
    if (!winner) return null;

    const { weapons, roughBest, ...leader } = winner;
    const contenders = weapons.filter(({ weaponId, score }) => weaponId !== leader.weaponId && score >= CONTENDER_SHARE * roughBest);
    return highest([leader, ...contenders.map(({ weaponId }) => tuned(leader.sonataId, weaponId))]);
}
