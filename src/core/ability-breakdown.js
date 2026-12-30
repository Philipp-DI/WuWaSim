// src/core/ability-breakdown.js
/**
 * Rotation breakdown: the team page's timeline and per-member DPS, read off a
 * finished team run (roadmap step 7, #105; decided in #59). Pure: it reads the
 * result and returns copies, so `simulateTeamRotation`'s output is unchanged.
 *
 *   abilityBreakdown(teamResult) -> {
 *     span,          // seconds: the latest segment end on the DPS clock
 *     members:  [{ slotIndex, resonatorId, damage, seconds, gameSeconds, dps }],
 *     segments: [{ ...segment, gameStartTime, gameEndTime }],
 *     buffWindows: Map<resonatorId, windows with start/end and samples on the DPS clock>,
 *   }
 *
 * The DPS clock is the engine's: `gameTimeAt` over the run's own `freezes`.
 * Under 'toa' it skips every frozen animation, whoever cast it (#62); under
 * 'open' the run lists no freeze and it equals real time, so nothing here
 * branches on the timing mode.
 */
import { gameTimeAt } from './game-clock.js';

export function abilityBreakdown(teamResult) {
    const { freezes } = teamResult;
    const toGame = (seconds) => gameTimeAt(freezes, seconds);

    const segments = (teamResult.segments ?? []).map(segment => (
        { ...segment, gameStartTime: toGame(segment.startTime), gameEndTime: toGame(segment.endTime) }));

    const members = (teamResult.memberTotals ?? []).map(member => {
        const ownFreeze = freezes.filter(freeze => freeze.resonatorId === member.resonatorId)
            .reduce((sum, freeze) => sum + freeze.seconds, 0);
        const gameSeconds = Math.max(0, member.time - ownFreeze);
        return {
            slotIndex: member.slotIndex,
            resonatorId: member.resonatorId,
            damage: member.damage,
            seconds: member.time,
            gameSeconds,
            dps: gameSeconds > 0 ? member.damage / gameSeconds : 0,
        };
    });

    const buffWindows = new Map();
    for (const [resonatorId, windows] of teamResult.memberStackedBuffWindows ?? []) {
        buffWindows.set(resonatorId, windows.map(window => ({
            ...window,
            start: toGame(window.start),
            end: toGame(window.end),
            samples: window.samples?.map(sample => ({ ...sample, start: toGame(sample.start), end: toGame(sample.end) })),
        })));
    }

    const span = segments.reduce((latest, segment) => Math.max(latest, segment.gameEndTime), 0);
    return { span, members, segments, buffWindows };
}
