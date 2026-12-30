// src/core/game-clock.js
/**
 * The team's one game clock. A Liberation or Tune Break animation stops the
 * instance timer and every combat unit's buffs and skill cooldowns, benched
 * teammates included (docs/TIMING_MODEL.md, "The freeze model"; #62), so a
 * freeze counts for the whole team, whoever cast it.
 */

/**
 * Every freeze of a team run, in real team time. Empty in 'open' mode, where
 * nothing stops the clock.
 * @param {Map<number, Array<object>>} memberSteps — resonatorId → steps in team time
 * @returns {Array<{ resonatorId, start, end, seconds }>} `start`/`end` bound the freezing cast
 */
export function collectFreezes(memberSteps, timingMode) {
    if (timingMode !== 'toa') return [];
    return [...memberSteps].flatMap(([resonatorId, steps]) => steps
        .filter(step => step.freezeTime > 0)
        .map(step => ({ resonatorId, start: step.startTime, end: step.endTime, seconds: step.freezeTime })));
}

/**
 * Real team time → game time. A cast's frozen seconds are its last ones, so the
 * clock stands still at the end of a freezing cast and never runs backwards.
 */
export function gameTimeAt(freezes, realTime) {
    return realTime - freezes.reduce((frozen, freeze) =>
        frozen + Math.max(0, freeze.seconds - Math.max(0, freeze.end - realTime)), 0);
}
