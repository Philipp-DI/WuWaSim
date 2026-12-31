// src/core/buff-timeline.js
/**
 * Buff stack timeline (Phase A) — per-step active stack count for a stacking
 * conditional buff, replacing the full-stack / full-uptime approximation.
 *
 * A stacking buff (e.g. Freezing Frost's "+10% Glacio DMG, stacking up to 3×")
 * does NOT sit at max stacks for the whole rotation. Each qualifying trigger
 * cast adds one stack with its own lifetime; a stack expires `duration` seconds
 * after it was gained; the concurrently-active count is capped at `maxStacks`.
 * So the buff RAMPS over early casts and DECAYS across gaps.
 *
 * This module walks the rotation's resolved steps and returns the active stack
 * count at each step's START time (a cast buffs LATER steps, not its own — the
 * same documented approximation the §A trigger×window effect path uses). The
 * damage path then credits `bonusPct × activeStacks(step)` instead of a flat
 * `bonusPct × maxStacks`.
 *
 * Simplification (CLAUDE.md, "Effects exact, timing within budget"): a stack
 * opens at the END of its cast, where the game opens it as the cast begins
 * (buff event 2). Cost: up to 8.3 % solo (Chixia), 1.94 % of team DPS
 * (Lupa/Jianxin/Aemeath), over 1 %: to be filed and modelled.
 *
 * Stacks expire independently (count of gains within the trailing `duration`
 * window, capped) — the conservative model when refresh semantics are unknown;
 * it never over-credits beyond `maxStacks`, matching the project's
 * conservative-over-aggressive rule.
 */

const EPS = 1e-6;

/**
 * Build a stack-count timeline for one stacking buff over the rotation steps.
 *
 * @param {Array<{index, skillType, startTime, endTime, stepHeal}>} steps
 * @param {object} spec
 * @param {Iterable<string>} spec.triggerTypes — skillTypes that grant a stack
 *        (the UNION across a multi-trigger buff, e.g. ['basic','heavy']).
 *        'healing' is special: sonata-buffs.js parses it as a trigger (e.g.
 *        "upon healing allies"), but it isn't a mechanical skillType — it's a
 *        property of a cast's OUTCOME (any step that produced real heal
 *        output), so it's matched against `step.stepHeal > 0` instead of
 *        `step.skillType` (2026-07-14 — until this fix, a 'healing' trigger
 *        could never match ANY step's skillType, so the buff silently never
 *        gained a single stack — self included — regardless of whether the
 *        resonator's rotation actually healed).
 * @param {number} [spec.maxStacks=1]
 * @param {number} [spec.duration=15] — seconds each stack lives.
 * @param {Array<{skillType, gameEndTime, stepHeal}>} [spec.earlierCasts] — casts
 *        outside these steps, on their clock (negative = before them): a stack
 *        gained in an earlier team segment runs on, with its own lifetime (#171).
 * @returns {{ byStepIndex: Record<number, number>, start: number, end: number,
 *          gameStart: number, gameEnd: number, gains: number[] }}
 *          byStepIndex: active stack count at each step's startTime (0 when none).
 *          start/end: active span (first gain .. last expiry); both 0 when never gained.
 */
export function stackTimeline(steps, { triggerTypes, maxStacks = 1, duration = 15, earlierCasts = [] } = {}) {
    const triggers = triggerTypes instanceof Set ? triggerTypes : new Set(triggerTypes ?? []);
    const dur = duration > 0 ? duration : Infinity;

    // Stacks are gained at the END of a qualifying cast (buffs subsequent steps).
    // gameGains drive the per-step stack COUNT — stack durations decay against
    // the in-game clock, so a Liberation freeze pauses expiry (buffs survive a
    // Liberation, maintainer-confirmed 2026-07-23). realGains give the window's
    // realTime display/propagation bounds (gameStart/gameEnd are what team-sim.js
    // hands to teammates). The two coincide unless a Liberation freezes the clock
    // inside this buff's span — so this is a no-op for freeze-free rotations.
    const qualifies = (cast) => triggers.has(cast.skillType) || (triggers.has('healing') && (cast.stepHeal ?? 0) > 0);
    const segmentStart = steps[0]?.gameStartTime ?? steps[0]?.startTime ?? 0;
    const gameGains = earlierCasts.filter(cast => qualifies(cast) && cast.gameEndTime + dur > segmentStart + EPS)
        .map(cast => cast.gameEndTime);
    const realGains = [...gameGains];
    for (const step of steps) {
        if (qualifies(step)) {
            gameGains.push(step.gameEndTime ?? step.endTime);
            realGains.push(step.endTime);
        }
    }

    const byStepIndex = {};
    if (gameGains.length === 0) return { byStepIndex, start: 0, end: 0, gameStart: 0, gameEnd: 0, gains: gameGains };

    for (const step of steps) {
        const time = step.gameStartTime ?? step.startTime;
        let live = 0;
        for (const gainTime of gameGains) {
            if (gainTime <= time + EPS && gainTime + dur > time + EPS) live++;
        }
        byStepIndex[step.index] = Math.min(maxStacks, live);
    }

    const start = Math.min(...realGains);
    // Freeze-aware realTime end: map the last stack's gameTime expiry back to
    // realTime (realTime = gameTime + freeze accrued by then), so a buff whose
    // life spans a Liberation is drawn — and propagated to teammates — across
    // the frozen animation instead of being cut short at the naive
    // realGain+duration projection (which would treat the buff's game-duration
    // as realTime and end while it's still, correctly, buffing later steps).
    // No-op when no freeze occurs: offset stays 0 → end === realGain + dur.
    const gameExpiry = Math.max(...gameGains) + dur;
    let freezeOffset = 0;
    for (const step of steps) {
        const gameEnd = step.gameEndTime ?? step.endTime;
        if (gameEnd <= gameExpiry + EPS) freezeOffset = step.endTime - gameEnd;
    }
    const end = gameExpiry + freezeOffset;
    const last = steps[steps.length - 1];
    return { byStepIndex, start, end: Number.isFinite(end) ? end : last?.endTime ?? start,
        gameStart: Math.min(...gameGains),
        gameEnd: Number.isFinite(gameExpiry) ? gameExpiry : last?.gameEndTime ?? last?.endTime, gains: gameGains };
}

/**
 * Group parsed sonata buffs that share a source clause into ONE logical buff
 * carrying the UNION of its trigger types. The parser emits one ParsedBuff per
 * trigger phrase, so a "Basic OR Heavy Attack" clause yields two entries that
 * must be merged — otherwise each would open its own window and the bonus would
 * be double-counted.
 *
 * WHAT THE KEY MUST INCLUDE. `sonataId::raw` alone was enough only while a tier
 * could state ONE buff: the text parser reads a single bonusPct/kind per tier
 * and repeats it per trigger, so every entry sharing a `raw` really was the same
 * buff. The DATA path (external-buffs.js) reads a tier's grants one row each,
 * and they share that same tier text — so keying on it alone silently kept the
 * FIRST and dropped the rest. Song of Feathered Trace is the worked example: its
 * 35% Heavy Attack DMG and its ATK grant are two rows of one tier, and the ATK
 * half never reached a window. The bonus itself therefore joins the key; for a
 * text-parsed buff every field below is identical across its trigger phrases, so
 * the original merge is unchanged.
 *
 * The RECIPIENT is a per-grant field too, and it was the half still missing.
 * Gusts of Welkin's 5-piece ships the team's 15% Aero and the inflicter's
 * ADDITIONAL 15% as two rows identical in every keyed field, so the merge kept
 * the wielder's row and DELETED the team's. A data-derived buff emits `teamWide`
 * explicitly (it must — the tables know the answer per grant), so the surviving
 * `false` then also blocked the `window.teamWide ?? isTeamWideBuff(raw)` text
 * fallback that would otherwise have caught it: the data path was strictly worse
 * here than the text path it replaced. `teamWide` therefore joins the key.
 * `buffId` does not: rows differing only there are stacks of one buff, which
 * `sonataWindowGrants` already counts (Void Thunder).
 *
 * @param {Array<object>} buffs — ParsedBuffs already carrying sonataId/raw/…
 * @returns {Array<object>} merged buffs: { ...shared, triggerTypes: string[] }
 */
export function groupStackingBuffs(buffs) {
    const groups = new Map();
    for (const buff of buffs) {
        const key = `${buff.sonataId}::${buff.raw}::${buff.bonusKind}:${buff.element}:`
            + `${buff.dmgType}:${buff.bonusPct}:${buff.duration}:${buff.teamWide}`;
        let group = groups.get(key);
        if (!group) {
            group = { ...buff, triggerTypes: [] };
            groups.set(key, group);
        }
        if (buff.trigger && !group.triggerTypes.includes(buff.trigger)) group.triggerTypes.push(buff.trigger);
    }
    return [...groups.values()];
}
