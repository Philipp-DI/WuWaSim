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
 *     buffWindows: Map<resonatorId, windows with start/end and samples on the wielder's DPS clock>,
 *   }
 *
 * The DPS clock is the engine's own stamp: each step's `gameStartTime` /
 * `gameEndTime` (`team-sim.js annotateTeamCooldowns` -> `sim.js
 * deriveGameTimes`). Under 'toa' it skips frozen animation; under 'open' it
 * equals real time, so nothing here branches on the timing mode.
 *
 * Per-member freeze model: a member's clock skips only THEIR OWN freezes, so a
 * later member's stamps keep their teammates' frozen seconds and can run past
 * `totals.gameTime`. Whether the game freezes per member or team-wide is open
 * (#62); this stamps the engine's current model until that is settled.
 */

/**
 * One member's clock: real team time -> their DPS clock. A step's frozen
 * seconds count at its END, exactly as deriveGameTimes credits them.
 */
function memberClock(steps) {
    const points = [];
    for (const step of steps ?? []) {
        const frozen = (step.endTime - step.startTime) - (step.gameEndTime - step.gameStartTime);
        if (frozen > 1e-9) points.push({ at: step.endTime, frozen });
    }
    points.sort((left, right) => left.at - right.at);
    const totalFrozen = points.reduce((sum, point) => sum + point.frozen, 0);
    const toGame = (seconds) => {
        let removed = 0;
        for (const point of points) {
            if (point.at > seconds) break;
            removed += point.frozen;
        }
        return Math.max(0, seconds - removed);
    };
    return { toGame, totalFrozen };
}

export function abilityBreakdown(teamResult) {
    const clocks = new Map();
    const clockOf = (resonatorId) => {
        if (!clocks.has(resonatorId)) clocks.set(resonatorId, memberClock(teamResult.memberSteps?.get(resonatorId)));
        return clocks.get(resonatorId);
    };

    const segments = (teamResult.segments ?? []).map(segment => {
        const { toGame } = clockOf(segment.resonatorId);
        return { ...segment, gameStartTime: toGame(segment.startTime), gameEndTime: toGame(segment.endTime) };
    });

    const members = (teamResult.memberTotals ?? []).map(member => {
        const gameSeconds = Math.max(0, member.time - clockOf(member.resonatorId).totalFrozen);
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
        const { toGame } = clockOf(resonatorId);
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
