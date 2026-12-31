/**
 * Attacker hit-stop: converts one ability's montage times into world time
 * (#109; decided in #76, researched in #74 and #75).
 *
 * When a bullet with an attacker hit-stop (`攻击顿帧`) hits, the client calls
 * the attacker's SetTimeScale (CharacterHitComponent.iwr), and the attacker's
 * whole animation runs at that scale until it expires, so every later notify
 * of the montage (bullet spawns, NextAtt, EndSkill) fires later in world time.
 * Buff timers and cooldowns run in world time and are not touched (#75).
 *
 * The client's rules, as modelled here:
 *   - Only the TOP entry applies (PawnTimeScaleComponent.CompareScalePriority):
 *     highest priority, then lowest value, then latest end. All attacker
 *     hit-stops share source group 1, so the group never decides.
 *   - An entry's scale is its value, or with a curve
 *     1 − RangeClamp(curve(x), curveMin, curveMax, 0, 1) × (1 − value), where x
 *     is its elapsed fraction mapped onto the curve's key-time range
 *     (TimeScale.CalculateTimeScale). The value is floored at 0 (LIMIT_SCALE).
 *   - A freeze window (TimeStop notify) suspends the caster's hit-stop (#75
 *     item 5): the montage runs at scale 1 inside it.
 *   - A bullet's hits land at max(delay, 0) + k × interval in bullet time, cut
 *     by its hit counts, its duration and its collision window (#72). A bullet
 *     flagged 是否跟随攻击者顿帧 runs its own clock at the attacker's scale.
 *   - Child bullets spawn by their 召唤触发 (EBulletChildrenType): 0 on the
 *     parent's clock at delay + n × interval (BulletActionChild), 1 at each of
 *     the parent's hits (BulletActionSummonBullet), 4 when the parent's
 *     duration runs out (BulletActionDestroyBullet). 2 (obstacle), 3 (hit
 *     count not reached at destroy) and 5 (inside a character) have no time
 *     the sim can give, so a step that needs one is not mapped.
 *   - Every bullet hits (CLAUDE.md, "Abilities always hit"), damaging or not.
 *     One flagged 子弹碰撞单位销毁 (DestroyOnHitCharacter) is gone after its first
 *     hit: no later hits or timed children, and no obstacle or expiry child.
 *
 * Curves: the keys are FRichCurveKey records decoded exactly
 * (tools/extract/ue_tagged.py), but evaluating them as UE's native
 * FRichCurve::Eval does (Bezier segments, weighted tangents solved for time
 * numerically) is hypothesis, unverified: the export has no C++. A curve that
 * did not decode falls back to the flat value and the result says so.
 *
 * Simplification (CLAUDE.md, "Effects exact, timing within budget"): hits a
 * bullet lands AFTER the step ends are not counted, and the hit-stop already
 * running at the step end is charged to that step rather than the next
 * (map-timings.mjs withHitStop, which also leaves it uncharged on a step that
 * ends on its last hit). Cost: unmeasured for the late hits; the spill is
 * 0.3 s over the reference rotations.
 */

export const HIT_STOP_REASONS = Object.freeze(['noMontage', 'echoSummon', 'noHitTimes', 'childBulletUntimed']);

const TICK_SECONDS = 0.0005;
// A step whose world time runs this far past its montage end is not converging
// (a runaway child chain); refused rather than truncated silently.
const MAX_EXTRA_SECONDS = 30;
const MAX_BULLETS = 2000;

const INTERP_LINEAR = 0;
const INTERP_CONSTANT = 1;
const INTERP_CUBIC = 2;
const WEIGHTED_ARRIVE = 1;
const WEIGHTED_LEAVE = 2;
const WEIGHTED_BOTH = 3;

const TRIGGER_TIMED = 0;
const TRIGGER_ON_HIT = 1;
const TRIGGER_ON_OBSTACLE = 2;
const TRIGGER_ON_EXPIRY = 4;

const clamp01 = value => Math.min(1, Math.max(0, value));
const lerp = (start, end, alpha) => start * (1 - alpha) + end * alpha;
const bezier = (start, startHandle, endHandle, end, alpha) => {
    const rest = 1 - alpha;
    return rest ** 3 * start + 3 * rest ** 2 * alpha * startHandle
        + 3 * rest * alpha ** 2 * endHandle + alpha ** 3 * end;
};

/** UE's GetRangePct: a flat range reads 1 at or above its top, else 0. */
function rangePct(min, max, value) {
    const span = max - min;
    if (Math.abs(span) < 1e-8) return max <= value ? 1 : 0;
    return (value - min) / span;
}

/** A Bezier segment with weighted tangents: solve x(u) = time, return y(u). */
function weightedSegment(left, right, time) {
    const width = right.time - left.time;
    const weightOf = (tangent, stored, isWeighted) =>
        isWeighted ? stored : Math.hypot(width, tangent * width) / 3;
    const leaveAngle = Math.atan(left.leaveTangent);
    const leaveWeight = weightOf(left.leaveTangent, left.leaveTangentWeight,
        left.tangentWeightMode === WEIGHTED_LEAVE || left.tangentWeightMode === WEIGHTED_BOTH);
    const arriveAngle = Math.atan(right.arriveTangent);
    const arriveWeight = weightOf(right.arriveTangent, right.arriveTangentWeight,
        right.tangentWeightMode === WEIGHTED_ARRIVE || right.tangentWeightMode === WEIGHTED_BOTH);
    const leaveHandleTime = left.time + Math.cos(leaveAngle) * leaveWeight;
    const leaveHandleValue = left.value + Math.sin(leaveAngle) * leaveWeight;
    const arriveHandleTime = right.time - Math.cos(arriveAngle) * arriveWeight;
    const arriveHandleValue = right.value - Math.sin(arriveAngle) * arriveWeight;
    let low = 0, high = 1;
    for (let step = 0; step < 40; step++) {
        const middle = (low + high) / 2;
        if (bezier(left.time, leaveHandleTime, arriveHandleTime, right.time, middle) < time) low = middle; else high = middle;
    }
    return bezier(left.value, leaveHandleValue, arriveHandleValue, right.value, (low + high) / 2);
}

/** FRichCurve::Eval over decoded keys (hypothesis, unverified: see header). */
export function evaluateCurve(keys, time) {
    if (time <= keys[0].time) return keys[0].value;
    const last = keys[keys.length - 1];
    if (time >= last.time) return last.value;
    let index = 0;
    while (keys[index + 1].time < time) index++;
    const left = keys[index], right = keys[index + 1];
    const width = right.time - left.time;
    if (!(width > 0) || left.interpMode === INTERP_CONSTANT) return left.value;
    const alpha = (time - left.time) / width;
    if (left.interpMode === INTERP_LINEAR) return lerp(left.value, right.value, alpha);
    if (left.interpMode !== INTERP_CUBIC) return left.value;
    const weighted = left.tangentWeightMode === WEIGHTED_LEAVE || left.tangentWeightMode === WEIGHTED_BOTH
        || right.tangentWeightMode === WEIGHTED_ARRIVE || right.tangentWeightMode === WEIGHTED_BOTH;
    if (weighted) return weightedSegment(left, right, time);
    return bezier(left.value, left.value + left.leaveTangent * width / 3,
        right.value - right.arriveTangent * width / 3, right.value, alpha);
}

/** The depth (0..1) a curve applies at elapsed fraction `fraction` of its window. */
function curveDepth(keys, fraction) {
    const values = keys.map(entry => entry.value);
    const time = lerp(keys[0].time, keys[keys.length - 1].time, clamp01(fraction));
    return clamp01(rangePct(Math.min(...values), Math.max(...values), evaluateCurve(keys, time)));
}

/** Mean depth over the whole window: the share of duration × (1 − value) a lone hit-stop costs. */
export function meanCurveDepth(keys, samples = 4000) {
    let total = 0;
    for (let index = 0; index < samples; index++) total += curveDepth(keys, (index + 0.5) / samples);
    return total / samples;
}

/**
 * Hit instants of one bullet in its own clock, or null when the schedule has
 * no fixed times (#72 §3: interval ≤ 0 with more than one hit hits every
 * frame; an unbounded row never stops).
 */
function hitTimesOf(schedule) {
    const cap = count => (count > 0 ? count : Infinity);
    // With MultiDamageId set, a hit past the end of the list does not land
    // (BulletCollisionSystem.js, `if (E.length <= m) continue`).
    const listed = schedule.multiDamageIds?.length ? schedule.multiDamageIds.length : Infinity;
    const allowed = Math.min(cap(schedule.hitsPerVictim), cap(schedule.hitsMax), listed);
    const start = Math.max(schedule.delay ?? 0, 0);
    if (schedule.destroyedOnHit) return livingHits(schedule, [start]);
    if (!(schedule.interval > 0)) return allowed === 1 ? livingHits(schedule, [start]) : null;
    const lastOffset = Math.min(allowed - 1,
        Math.floor(cap(schedule.collisionDuration) / schedule.interval + 1e-9),
        Math.ceil(cap(schedule.duration) / schedule.interval));
    if (lastOffset === Infinity) return null;
    const times = [];
    for (let hit = 0; hit <= lastOffset; hit++) times.push(start + hit * schedule.interval);
    return livingHits(schedule, times);
}

/** The bullet dies the frame it reaches its duration (#72 §3: strictly before). */
function livingHits(schedule, times) {
    return schedule.duration > 0 ? times.filter(time => time < schedule.duration) : times;
}

/** When its own first hit destroys the bullet, in its own clock; Infinity if none does. */
const destroyedAt = schedule => (schedule.destroyedOnHit ? hitTimesOf(schedule)[0] ?? Infinity : Infinity);

const hasAttackerHitStop = schedule => Boolean(schedule.attackerHitStop && !schedule.attackerHitStop.ignoresAttacker);
const damageIdsOf = schedule => [schedule.damageId, ...(schedule.multiDamageIds ?? [])].filter(Boolean);

/** Does any bullet reachable from `bulletId` (itself included) satisfy `test`? */
function subtreeHas(bulletId, schedules, test, seen = new Set()) {
    if (seen.has(bulletId)) return false;
    seen.add(bulletId);
    const schedule = schedules[bulletId];
    if (!schedule) return false;
    if (test(schedule)) return true;
    return schedule.children.some(child => subtreeHas(child.bulletId, schedules, test, seen));
}

class Unmappable extends Error {
    constructor(reason) { super(reason); this.reason = reason; }
}

const TRIGGER_COUNT_REACHED = 3;

/** Top of the client's priority queue: highest priority, lowest value, latest end. */
function outranks(entry, top) {
    if (entry.priority !== top.priority) return entry.priority > top.priority;
    if (entry.value !== top.value) return entry.value < top.value;
    return entry.end > top.end;
}

/**
 * One step's montage-time -> world-time mapping.
 *
 * @param {object} input
 * @param {{bulletId: string, at: number}[]} input.fires  montage notifies firing bullets
 * @param {number} input.endAt  the step's end in montage time
 * @param {{start: number, dur: number}[]} [input.freezeWindows]  montage-time TimeStop windows
 * @param {object} input.schedules  bullet id -> bulletHitSchedules entry
 * @param {object} input.curves  curve path -> { keys } | { error }
 * @returns {{hitStopSeconds: number|null, reason?: string, spillSeconds?: number,
 *            curveFallback?: true, toWorld?: (montageTime: number) => number}}
 */
export function mapStepToWorldTime({ fires, endAt, freezeWindows = [], schedules, curves }) {
    try {
        return new AttackerClock({ freezeWindows, schedules, curves }).run(fires, endAt);
    } catch (error) {
        if (error instanceof Unmappable) return { hitStopSeconds: null, reason: error.reason };
        throw error;
    }
}

/**
 * Every damaging hit of one step, in world time from the montage start (#111).
 *
 * The same clock as mapStepToWorldTime, so hit-stop, freezes and child spawns
 * move the hits exactly as they move the step. A hit lands at
 * spawn + max(CollisionActiveDelay, 0) + k × Interval on its bullet's clock
 * (#72: code-confirmed, not a hypothesis). Bullets keep hitting after the
 * montage reaches `endAt` (a late hit keeps its real time, #66 item 5), up to
 * `untilWorld`. `slowed` marks a bullet whose clock the attacker's hit-stop
 * reaches (是否跟随攻击者顿帧 / 攻击顿帧忽略攻击者): #72 item 3 times those per
 * step rather than model the stretch, so the caller refuses them.
 *
 * @returns {{hits: {at: number, damageId: string, bulletId: string, slowed: boolean}[]}
 *          | {hits: null, reason: string}}
 */
export function recordDamageHits({ fires, endAt, freezeWindows = [], schedules, curves, damageIds = null, untilWorld = endAt + MAX_EXTRA_SECONDS }) {
    try {
        const recordIds = damageIds ? new Set(damageIds) : 'all';
        const clock = new AttackerClock({ freezeWindows, schedules, curves, recordIds });
        clock.run(fires, endAt, untilWorld);
        const hits = clock.damageHits.sort((left, right) => left.at - right.at);
        // Hits still due past `untilWorld` were not recorded: say so, never drop them.
        return clock.hitsPending() ? { hits, unfinished: true } : { hits };
    } catch (error) {
        if (error instanceof Unmappable) return { hits: null, reason: error.reason };
        throw error;
    }
}

/**
 * The attacker's montage clock against world time, advanced in fixed ticks.
 * Live bullets keep their own clock (world time, or the attacker's scale for a
 * 是否跟随攻击者顿帧 row) and a queue of events in that clock.
 */
class AttackerClock {
    constructor({ freezeWindows, schedules, curves, recordIds = null }) {
        this.freezeWindows = freezeWindows;
        this.schedules = schedules;
        this.curves = curves;
        // Recording (#111): the damage ids to record, 'all', or null (not recording).
        this.recordIds = recordIds;
        this.damageHits = [];    // recording only: { at, damageId, bulletId, slowed }
        this.entries = [];       // attacker hit-stops pushed so far, world time
        this.bullets = [];       // { followsAttacker, clock, events: [{ at, run }] }
        this.spawned = 0;
        this.world = 0;
        this.montage = 0;
        this.curveFallback = false;
    }

    // -- the attacker's scale ---------------------------------------------
    inFreeze() {
        return this.freezeWindows.some(window =>
            this.montage >= window.start && this.montage < window.start + window.dur);
    }

    entryScale(entry) {
        const value = Math.max(entry.value, 0);
        const keys = entry.curve ? this.curves[entry.curve]?.keys : null;
        if (entry.curveUnresolved || (entry.curve && !keys?.length)) this.curveFallback = true;
        if (!keys?.length) return value;
        return 1 - curveDepth(keys, (this.world - entry.start) / entry.duration) * (1 - value);
    }

    hitStopScale() {
        let top = null;
        for (const entry of this.entries) {
            if (entry.end > this.world && (!top || outranks(entry, top))) top = entry;
        }
        return top ? this.entryScale(top) : 1;
    }

    // -- bullets ----------------------------------------------------------
    spawn(bulletId, parent = null) {
        const schedule = this.schedules[bulletId];
        if (!schedule) return;
        if (++this.spawned > MAX_BULLETS) throw new Unmappable('childBulletUntimed');
        const events = [...this.hitEvents(schedule, bulletId), ...this.childEvents(schedule, parent)];
        events.sort((left, right) => left.at - right.at);
        // A recorded bullet, or one that can still spawn one, keeps the recording run going.
        const recording = this.recordIds !== null
            && subtreeHas(bulletId, this.schedules, candidate => this.records(candidate));
        this.bullets.push({ followsAttacker: schedule.followsAttackerHitStop, clock: 0, events, recording });
    }

    /** Recording only: does this bullet deal one of the damage ids being recorded? */
    records(schedule) {
        if (this.recordIds === null) return false;
        const ids = damageIdsOf(schedule);
        return this.recordIds === 'all' ? ids.length > 0 : ids.some(id => this.recordIds.has(id));
    }

    /** A bullet worth spawning: it can touch the attacker's clock, or (recording) deal recorded damage. */
    matters(child) {
        return subtreeHas(child.bulletId, this.schedules,
            schedule => hasAttackerHitStop(schedule) || this.records(schedule));
    }

    /** Each hit pushes the attacker hit-stop, spawns the on-hit children and (recording) is recorded. */
    hitEvents(schedule, bulletId) {
        const hitStop = schedule.attackerHitStop?.ignoresAttacker ? null : schedule.attackerHitStop;
        const onHit = schedule.children.filter(child => child.trigger === TRIGGER_ON_HIT && this.matters(child));
        const recorded = this.records(schedule);
        if (!hitStop && !onHit.length && !recorded) return [];
        const hits = hitTimesOf(schedule);
        if (!hits) throw new Unmappable('noHitTimes');
        const slowed = Boolean(schedule.followsAttackerHitStop || schedule.attackerHitStop?.ignoresAttacker);
        const spawnedPerChild = new Map();
        return hits.map((hitAt, hitIndex) => ({ at: hitAt, run: () => {
            if (recorded) {
                const damageId = schedule.multiDamageIds?.length ? schedule.multiDamageIds[hitIndex] : schedule.damageId;
                this.damageHits.push({ at: this.world, damageId, bulletId, slowed });
            }
            if (hitStop) this.entries.push({ ...hitStop, start: this.world, end: this.world + hitStop.duration });
            for (const child of onHit) {
                const count = spawnedPerChild.get(child) ?? 0;
                if (child.count > 0 && count >= child.count) continue;
                spawnedPerChild.set(child, count + 1);
                this.spawn(child.bulletId, schedule);
            }
        } }));
    }

    /** Children spawned on the bullet's own clock rather than by a hit. */
    childEvents(schedule, parent) {
        const events = [];
        const endsAt = destroyedAt(schedule);
        for (const child of schedule.children) {
            if (child.trigger === TRIGGER_ON_HIT || !this.matters(child)) continue;
            if (endsAt < Infinity && (child.trigger === TRIGGER_ON_EXPIRY || child.trigger === TRIGGER_ON_OBSTACLE)) continue;
            const spawnChild = () => this.spawn(child.bulletId, schedule);
            if (child.trigger === TRIGGER_ON_EXPIRY) {
                if (schedule.duration > 0) events.push({ at: schedule.duration, run: spawnChild });
            } else if (child.trigger === TRIGGER_COUNT_REACHED) {
                // BulletHitCountUtil.CheckHitCountTotal needs 0 < HitCountMax on
                // the counting bullet; without a cap the child never spawns.
                // With one it also needs the logic preset's DestroyOnCountZero,
                // which is not extracted, so its time is unknown.
                const counter = schedule.countsWithParent ? parent : schedule;
                if (counter?.hitsMax > 0) throw new Unmappable('childBulletUntimed');
            } else if (child.trigger === TRIGGER_TIMED) {
                events.push(...timedSpawns(child, schedule, spawnChild).filter(event => event.at <= endsAt));
            } else {
                throw new Unmappable('childBulletUntimed');
            }
        }
        return events;
    }

    runDueEvents(pendingFires) {
        while (pendingFires.length && pendingFires[0].at <= this.montage + 1e-9) {
            this.spawn(pendingFires.shift().bulletId);
        }
        for (let ran = true; ran;) {
            ran = false;
            for (const bullet of this.bullets) {
                while (bullet.events.length && bullet.events[0].at <= bullet.clock + 1e-9) {
                    bullet.events.shift().run();
                    ran = true;
                }
            }
        }
    }

    // -- the run ----------------------------------------------------------
    /** Recording only: a bullet that leads to recorded damage still has an event to run. */
    hitsPending() {
        return this.bullets.some(bullet => bullet.recording && bullet.events.length);
    }

    run(fires, endAt, untilWorld = null) {
        const pendingFires = fires
            .map(fire => ({ ...fire, at: Math.max(fire.at, 0) }))
            .filter(fire => fire.at <= endAt + 1e-9)
            .sort((left, right) => left.at - right.at);
        const montageSamples = [0], worldSamples = [0];
        for (let tick = 1; ; tick++) {
            this.runDueEvents(pendingFires);
            if (this.montage >= endAt - 1e-9
                && (untilWorld === null || !this.hitsPending() || this.world >= untilWorld)) break;
            if (this.world > endAt + MAX_EXTRA_SECONDS) throw new Unmappable('childBulletUntimed');
            const scale = this.inFreeze() ? 1 : this.hitStopScale();
            this.world = tick * TICK_SECONDS;
            this.montage += TICK_SECONDS * scale;
            for (const bullet of this.bullets) bullet.clock += TICK_SECONDS * (bullet.followsAttacker ? scale : 1);
            montageSamples.push(this.montage);
            worldSamples.push(this.world);
        }
        const toWorld = montageTime => interpolateWorld(montageSamples, worldSamples, montageTime);
        const endWorld = toWorld(endAt);
        const spill = this.spillAfter(endWorld);
        const result = {
            hitStopSeconds: +(endWorld - endAt + spill).toFixed(4),
            spillSeconds: +spill.toFixed(4),
            toWorld,
        };
        if (this.curveFallback) result.curveFallback = true;
        return result;
    }

    /** Hit-stop still running at the step end: charged to this step, no new hits. */
    spillAfter(endWorld) {
        let spill = 0;
        this.world = endWorld;
        while (this.entries.some(entry => entry.end > this.world)) {
            spill += TICK_SECONDS * (1 - this.hitStopScale());
            this.world += TICK_SECONDS;
        }
        return spill;
    }
}

/** Trigger-0 spawns: delay + n × interval on the parent's clock, while it lives. */
function timedSpawns(child, schedule, spawnChild) {
    const unlimited = !(child.count > 0);
    if (unlimited && !(child.interval > 0 && schedule.duration > 0)) throw new Unmappable('childBulletUntimed');
    const events = [];
    for (let index = 0; unlimited || index < child.count; index++) {
        const spawnAt = Math.max(0, (child.delay ?? 0) + index * (child.interval ?? 0));
        if (schedule.duration > 0 && spawnAt >= schedule.duration) break;
        events.push({ at: spawnAt, run: spawnChild });
    }
    return events;
}

/** World time at which the montage first reaches `montageTime`. */
function interpolateWorld(montageSamples, worldSamples, montageTime) {
    const last = montageSamples.length - 1;
    if (montageTime >= montageSamples[last]) return worldSamples[last] + (montageTime - montageSamples[last]);
    let low = 0, high = last;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (montageSamples[middle] >= montageTime) high = middle; else low = middle + 1;
    }
    if (low === 0) return montageTime;
    const before = montageSamples[low - 1], after = montageSamples[low];
    const fraction = after > before ? (montageTime - before) / (after - before) : 1;
    return worldSamples[low - 1] + fraction * (worldSamples[low] - worldSamples[low - 1]);
}
