/**
 * Resource (gauge) timeline — per-step level of each curated non-energy gauge.
 *
 * Wuthering Waves kits carry named resource gauges that are neither Energy nor
 * Concerto: Changli's Enflamement, Sigrika's Full Stop, Lynae's Lumiflow. A cast
 * adds to the gauge, another cast spends it, and a third thing reads the level —
 * either as a GATE ("if Changli carries 4 stacks") or as a SCALE ("each stack of
 * Enflamement increases Fusion DMG Bonus by 5%").
 *
 * This module owns the arithmetic for the level itself. The sim and the rotation
 * checker both take their levels from one call, sim.js rotationWalkSetup, so a
 * gauge-scaled buff and a gauge-gated warning cannot disagree about the level
 * at a given step.
 *
 * Income arrives two ways. A CAST grant is a constant attached to a skill key.
 * A TICK is a clock on the gameTime axis, the axis the rest of the engine
 * already runs its timers on.
 * Income earned on a HIT comes two ways: a bullet hit (`hitGains`, extracted
 * per cast from DT_ReBulletDataMain: Changli's Enflamement), and a curated
 * `onDamage` trigger row (Jinhsi's Incandescence). Income on ANY member's Echo
 * Skill cast is `onEchoCast` (Galbrena, Sigrika). `onDamage` and `onEchoCast` are
 * TEAM-wide: the walk sees this member's own hits and casts, and
 * team-gauge-income.js credits the teammates' through `creditGaugeIncome` (#19).
 *
 * Definitions come from resourceDefsForResonator (rotation-rules.js): curated
 * RESOURCE_DEFS entries, plus one extracted gauge per SpecialEnergy channel no
 * curated entry claims (data/gauge-defs.json). Shape:
 *   { name, channel?, cap, start?, chainOverrides?, gains: { skillKey: amount },
 *     hitGains?: { skillKey: amount },   — signed; a bullet hit's grant per cast
 *     spend?: { skillKey: amount }, spendAll?: [skillKey],
 *     tick?: { period, refillTo?, amount?, byState? },
 *     gainsAtStart?: { skillKey: amount },   — granted before the cast itself reads the gauge
 *     gainOnSpend?: { gauge, amount, skillKeys? },   — +1, also at the start, on a cast (of `skillKeys`) that spends `amount` of `gauge`
 *     gainsOutsideState?: state,   — no gain on a cast made while already in that state (Lucy's SQL)
 *     onFull?: { name, channel, spend },   — reaching the cap empties this gauge into a second one of the
 *       same cap, which alone pays `spend`; this gauge gains nothing until that one is empty (Luuk Herssen)
 *     onDamage?: [{ amount, cooldown, coordinated?, skillKeys? }], fastAfterOutro?: { cooldown, duration },
 *     onEchoCast?: { amount, resetOn } }   — see incomeTracker
 *   regen?: number,   — points per second on the fight's clock, benched or not (walkRegenerating), with
 *     opens: { keys, seconds } — a cast of `keys` at the cap opens a window in which the gauge drains and gains nothing
 *   clearedOnSwap?: true — the kit empties it when the member swaps OUT
 *     (team-gauge-income.js), the stated exception to the carry rule.
 *
 * A gauge does NOT necessarily begin a fight empty. Denia's inherent restores
 * Dark Cores to 2 on entering combat, so `start` is the level the fight opens
 * on — zero for every gauge that says nothing, which is most of them.
 *
 * Consumption comes in both shapes and kits use both. `spendAll` empties the
 * pool (Changli's Flaming Sacrifice consumes ALL Enflamement); `spend` takes a
 * FIXED amount and leaves the rest, which is what most kits actually say —
 * "consume 50 of [Wolflame]", "consume 1 of [Frostharden Iai]", "consume 100 of
 * [Frostheart]". Modelling only spendAll would empty a gauge that the game
 * merely draws down, so a later cast in the same rotation would read 0 where the
 * game still has change to spend.
 *
 * A spend never takes the gauge below zero. Spending more than is held is the
 * caller's business, not this module's: rotation legality (can this cast even
 * happen?) is analyzeRotation's job, via STAGE_GRANTS' `resource.atLeast` gate.
 */

import { stateActive } from './rotation-state.js';

// sim.js's ECHO_STEP_KEY, restated: sim.js imports this module.
const ECHO_STEP_KEY = '__echo__';

/**
 * Per-step ENTERING level for each curated resource.
 *
 * "Entering" means the level BEFORE the step's own spend and gain resolve, which
 * is the level the step's cast actually reads: Changli's True Sight - Conquest
 * scales on the stacks she already holds, and only then adds its own. Within a
 * step spends apply before gains, so a cast that both consumes and refills
 * (none today, but the ordering must be stated) ends on its own gain.
 *
 * @param {string[]} rotation              — linear rotation (skill keys)
 * @param {Array<object>} resourceDefs     — resourceDefsForResonator(id)
 * @returns {Map<string, number[]>} lowercased resource name → level entering step i
 */
export function computeResourceTimeline(rotation, resourceDefs, startLevels = null, context = null) {
    return pick(walkAll(rotation, resourceDefs, startLevels, context), 'levels');
}

/**
 * A gauge that fills on a CLOCK rather than on a cast.
 *
 *   tick: { period, refillTo?, amount?, state? }
 *
 * `period` is seconds of GAME time between firings — the same axis cooldowns,
 * effect windows and status ticks already use, so a gauge tick pauses during a
 * Liberation animation exactly as every other in-game timer does.
 *
 * `refillTo` RAISES the level to a floor and never lowers it, which is what a
 * kit means by "restore Dark Cores to 2 if she has fewer than 2". `amount` is
 * the additive shape ("gain 1 point per second"). A tick states one or the
 * other, never both.
 *
 * `byState` varies what a firing is WORTH without varying the clock: the timer
 * keeps cycling and each firing pays whatever the live state says. That is what
 * "this effect can be triggered once every 12s" describes — a rate limit on a
 * passive that re-checks, not a countdown that starts when a condition becomes
 * true. `refillTo: 'cap'` names the gauge's own limit instead of repeating it.
 *
 * The first firing is at elapsed 0, deliberately: the kit checks its condition
 * on entering combat and then cycles. `start` states the same opening level for
 * Denia and the two must agree — a refill to a floor is idempotent, so the t=0
 * firing changes nothing when they do, and `tests/rotation-resources.test.mjs`
 * asserts it.
 *
 * Counting FIRINGS rather than tracking the next timestamp is what makes the
 * carry across segments exact: the number of firings owed by elapsed T is
 * always floor(T / period) + 1, so a segment that resumes mid-cycle needs no
 * special case for "already fired at 0".
 */
function tickFiringsBy(elapsedSeconds, period) {
    return Math.floor(elapsedSeconds / period) + 1;
}

/**
 * The tick CLOCK for one gauge, kept separate from the gauge's own arithmetic.
 *
 * Returns a closure because the firing count is state that must survive across
 * every step of one walk — and because the two questions ("what time is it at
 * step i?" and "what has fired since?") only make sense together.
 *
 * A caller with no timing info gets an inert clock rather than a guessed
 * schedule: the gauge then behaves exactly as it did before ticks existed.
 * The sim and the rotation checker always pass the clock (rotationWalkSetup).
 */
function gaugeClock(def, cap, name, context) {
    const stepStarts = context?.stepTimes?.gameStart ?? context?.stepTimes?.start ?? null;
    const period = def.tick?.period > 0 ? def.tick.period : 0;
    const phaseIn = Math.max(0, context?.tickPhases?.get(name) ?? 0);
    if (!period || !Array.isArray(stepStarts)) {
        return { phaseIn, elapsedAtStep: () => 0, fireThrough: (level) => level };
    }
    const isFloor = def.tick.refillTo !== undefined;
    let fired = phaseIn > 0 ? tickFiringsBy(phaseIn, period) : 0;
    return {
        phaseIn,
        elapsedAtStep: (i) => phaseIn + (stepStarts[i] ?? 0),
        fireThrough(level, elapsedSeconds, stepIndex) {
            const owed = tickFiringsBy(elapsedSeconds, period);
            while (fired < owed) {
                // `fired` advances whatever the firing pays: a state that lowers
                // the value must not also push the next firing later.
                const target = tickValue(def.tick, cap, context?.activeStates?.[stepIndex]);
                if (target != null) {
                    level = isFloor
                        ? Math.max(level, Math.min(cap, target))
                        : Math.min(cap, level + target);
                }
                fired++;
            }
            return level;
        },
    };
}

/**
 * What one firing is worth, given the states live when it lands.
 *
 * `byState` exists because a kit can run ONE passive on ONE clock whose value
 * depends on the form it fires in. Denia's Vestiges of Falsehood restores Dark
 * Cores "to 2" in Stagecraft Form and is UNLIMITED in Breakdown Form — one
 * timer, two ceilings, and reading it as a gate on Stagecraft withheld the
 * Breakdown branch entirely (maintainer, 2026-09-02).
 *
 * `'cap'` names the gauge's own limit rather than repeating the number, so a
 * chain node that raises the cap raises this with it and the two cannot drift.
 */
function tickValue(tick, cap, activeStates) {
    let value = tick.refillTo !== undefined ? tick.refillTo : tick.amount;
    for (const [stateName, stated] of Object.entries(tick.byState ?? {})) {
        if (stateActive(activeStates, stateName)) { value = stated; break; }
    }
    return value === 'cap' ? cap : value;
}

/**
 * Every gauge's walk, keyed by lowercased name. A gauge fed by another gauge's
 * spend (`fromConsumed`, `gainOnSpend`) walks after the gauge it reads.
 */
function walkAll(rotation, resourceDefs, startLevels, context) {
    const walks = new Map();
    const defs = resourceDefs ?? [];
    for (const def of defs.filter(def => def.regen)) walks.set(def.name.toLowerCase(), walkRegenerating(rotation, def, startLevels, context));
    const independent = defs.filter(def => !def.fromConsumed && !def.gainOnSpend && !def.regen);
    for (const def of [...independent, ...defs.filter(def => def.gainOnSpend)]) {
        const spentPerStep = def.gainOnSpend ? walks.get(def.gainOnSpend.gauge.toLowerCase())?.consumed : null;
        const walk = walkResource(rotation, def, startLevels, context, spentPerStep);
        walks.set(def.name.toLowerCase(), walk);
        if (def.onFull) walks.set(def.onFull.name.toLowerCase(), walk.full);
    }
    for (const def of defs.filter(def => def.fromConsumed)) {
        const source = walks.get(def.fromConsumed.gauge.toLowerCase());
        walks.set(def.name.toLowerCase(), walkConverted(rotation, def, source, context));
    }
    return walks;
}

function pick(walks, field) {
    return new Map([...walks].map(([name, walk]) => [name, walk[field]]));
}

/**
 * One pass over the rotation for one gauge: the level ENTERING each step, the
 * amount that step CONSUMES, and where the gauge and its ticker END.
 *
 * Both series come from the same walk because they must agree by construction —
 * a consumption the level series did not account for would let a gauge-gated
 * warning and a gauge-scaled buff disagree about the same cast.
 *
 * `startLevels` is what the gauge already held when this rotation began. It
 * exists because a member's turn is simulated as SEVERAL rotations — team-sim
 * runs the auto-injected Intro as its own segment — and a gauge does not reset
 * between them. Denia earns her Dark Core on Intro and spends it in the segment
 * after, so without a carried level the spending cast reads an empty gauge.
 *
 * A carried level OUTRANKS `def.start`, and must: `start` is what entering the
 * FIGHT gives you, not what entering each segment gives you. A gauge that a
 * previous segment legitimately emptied carries 0, and `??` keeps that 0 —
 * re-reading `start` there would refill it once per segment for free.
 *
 * `context.tickPhases` is the same idea for the CLOCK: seconds this gauge's
 * ticker already ran in earlier segments. Without it every segment restarts the
 * cycle and re-fires the t=0 tick, which is one free refill per swap-in.
 *
 * @param {string[]} rotation
 * @param {object} def — one RESOURCE_DEFS entry
 * @param {Map<string, number>|null} startLevels — lowercased name → level held
 * @param {{ stepTimes?: object, activeStates?: Array<Set<string>>,
 *           tickPhases?: Map<string, number> }|null} context
 * @param {number[]|null} spentPerStep — what each step spends of the gauge `gainOnSpend` names
 * @returns {{ levels: number[], consumed: number[], endLevel: number, endTickPhase: number }}
 */
function walkResource(rotation, def, startLevels = null, context = null, spentPerStep = null) {
    const steps = Array.isArray(rotation) ? rotation : [];
    const cap = def.cap ?? Infinity;
    const name = def.name.toLowerCase();
    const carried = startLevels?.get(name) ?? def.start ?? 0;
    let level = Math.min(cap, Math.max(0, carried));
    const levels = [];
    const consumed = [];
    let fullLevel = def.onFull ? startLevels?.get(def.onFull.name.toLowerCase()) ?? 0 : 0;
    const full = { levels: [], consumed: [] };
    const gained = (amount) => {
        if (!amount || fullLevel > 0) return;
        level = Math.min(cap, level + amount);
        if (def.onFull && level >= cap) { fullLevel = cap; level = 0; }
    };
    const spendEvents = [];   // a damage instance's spend: { step, at, amount, left }, for a gauge fed by it

    const clock = gaugeClock(def, cap, name, context);
    const stepEnds = context?.stepTimes?.gameEnd ?? context?.stepTimes?.end ?? null;
    const income = incomeTracker(def, cap, context?.incomeLedgers?.get(name));

    for (let i = 0; i < steps.length; i++) {
        // A tick that fell before this step's start belongs to the step already
        // in progress, so the state gate reads the PREVIOUS step. At i === 0 the
        // only such tick is the one at elapsed 0, which is step 0's own instant.
        level = clock.fireThrough(level, clock.elapsedAtStep(i), i === 0 ? 0 : i - 1);
        // Granted as the cast starts, so the cast itself already reads it.
        const startGain = (def.gainsAtStart?.[steps[i]] ?? 0)
            + (spentPerStep?.[i] >= def.gainOnSpend?.amount
                && (def.gainOnSpend.skillKeys?.includes(steps[i]) ?? true) ? 1 : 0);
        gained(startGain);
        levels.push(level);
        let spent = 0;
        const fullSpent = Math.min(fullLevel, def.onFull?.spend[steps[i]] ?? 0);
        full.levels.push(fullLevel);
        full.consumed.push(fullSpent);
        fullLevel -= fullSpent;
        // Spends resolve before gains (see the "entering level" note above), so
        // a cast that both consumes and refills consumes what it ENTERED with.
        if (def.spendAll?.includes(steps[i])) { spent += level; level = 0; }
        // A hit grant (`hitGains`, a bullet's EnergyRecoverGeIds) lands within
        // the cast (Abilities always hit): a negative one is a spend.
        const hit = def.hitGains?.[steps[i]] ?? 0;
        const spend = (def.spend?.[steps[i]] ?? 0) + Math.max(0, -hit);
        if (spend) {
            const taken = Math.min(level, spend);   // never below zero
            spent += taken;
            level -= taken;
        }
        const gain = (def.gains?.[steps[i]] ?? 0) + Math.max(0, hit);
        const heldState = i > 0 && def.gainsOutsideState
            && stateActive(context?.activeStates?.[i - 1], def.gainsOutsideState);
        if (!heldState) gained(gain);
        if (steps[i] === ECHO_STEP_KEY) level = income.onEcho(level, context?.ownEchoName);
        for (const hit of context?.damageHits?.[i] ?? []) level = income.onHit(level, hit);
        for (const { at, energy } of context?.energyHits?.[i] ?? []) {
            const move = def.channel != null ? (energy[def.channel] ?? 0) / (def.unit ?? 1) : 0;
            if (!move) continue;
            if (move > 0) { gained(move); continue; }
            const after = Math.max(0, level + move);   // no debt (BaseDamageComponent clamps)
            if (after < level) { spent += level - after; spendEvents.push({ step: i, at, amount: level - after, left: after }); }
            level = after;
        }
        consumed.push(spent);
    }

    // Ticks between the last step's start and the segment's end still belong to
    // this segment: they move the level the NEXT segment carries in.
    const ranFor = steps.length && Array.isArray(stepEnds) ? (stepEnds[steps.length - 1] ?? 0) : 0;
    level = clock.fireThrough(level, clock.phaseIn + ranFor, Math.max(0, steps.length - 1));
    return { levels, consumed, spendEvents, endLevel: level, endTickPhase: clock.phaseIn + ranFor, endLedger: income.ledger(),
        full: { ...full, spendEvents: [], endLevel: fullLevel, endTickPhase: null } };
}

/**
 * A gauge fed by another gauge's spend, each stack on its own timer:
 * `fromConsumed: { gauge, every }`, `stackSeconds` (none: no timer), `blockedInState`,
 * and `concertoPerStack`, paid per conversion even while the stack itself is blocked.
 * Camellya's Crimson Bud: 1603906018 copies each Crimson Pistil spend into
 * SpecialEnergy2 and listeners 1603906005-14 grant a 15s Bud per 1000 of it,
 * blocked under tag 强化状态 (Budding Mode).
 * Simplification (CLAUDE.md, "Effects exact, timing within budget"): Buds and the unconverted
 * remainder do not carry across a segment boundary (understates). Cost: unmeasured.
 */
function walkConverted(rotation, def, source, context) {
    const steps = Array.isArray(rotation) ? rotation : [];
    const starts = context?.stepTimes?.gameStart ?? context?.stepTimes?.start ?? null;
    const { every } = def.fromConsumed;
    let expiries = [];   // one entry per live stack: the gameTime it expires
    let remainder = 0;
    const live = (time) => { if (time != null) expiries = expiries.filter(expiry => expiry > time); return expiries.length; };
    const levels = [];
    const consumed = [];
    const concerto = [];
    const spendEvents = [];
    for (let i = 0; i < steps.length; i++) {
        levels.push(live(starts?.[i]));
        let spent = 0;
        if (def.spendAll?.includes(steps[i])) { spent = expiries.length; expiries = []; }
        if (spent) spendEvents.push({ step: i, at: starts?.[i] ?? 0, amount: spent, left: 0 });
        consumed.push(spent);
        concerto.push(0);
        const blocked = def.blockedInState && stateActive(context?.activeStates?.[i], def.blockedInState);
        for (const event of (source?.spendEvents ?? []).filter(event => event.step === i)) {
            remainder += event.amount;
            while (remainder >= every - 1e-9) {
                remainder -= every;
                concerto[i] += def.concertoPerStack ?? 0;
                if (!blocked && live(event.at) < def.cap) expiries.push(event.at + (def.stackSeconds ?? Infinity));
            }
        }
    }
    const end = context?.stepTimes?.gameEnd?.[steps.length - 1] ?? context?.stepTimes?.end?.[steps.length - 1];
    return { levels, consumed, concerto, spendEvents, endLevel: live(end), endTickPhase: null };
}

/**
 * A gauge that refills by itself and is spent by a window it opens: Rebecca's Hot Hand.
 * 1308102001 adds 2 points every 0.2 s and asks for no on-field tag, so it refills while she is
 * benched; 1308102002, granted at the cap, takes 2 every 0.2 s until none are left and blocks
 * every gain. The ledger carries when the level was last read and when the open window ends.
 */
function walkRegenerating(rotation, def, startLevels, context) {
    const name = def.name.toLowerCase();
    const { gameStart: starts = [], gameEnd: ends = [] } = context?.stepTimes ?? {};
    let { asOf, openUntil } = context?.incomeLedgers?.get(name) ?? { asOf: 0, openUntil: null };
    let level = startLevels?.get(name) ?? def.start;
    const advanceTo = (time) => {
        if (time == null || time <= asOf) return;
        if (openUntil != null && time >= openUntil) { level = 0; asOf = openUntil; openUntil = null; }
        level = openUntil != null ? def.cap * (openUntil - time) / def.opens.seconds
            : Math.min(def.cap, level + def.regen * (time - asOf));
        asOf = time;
    };
    const gain = (amount = 0) => { if (openUntil == null) level = Math.min(def.cap, level + amount); };
    const levels = [], openedAt = new Set();
    rotation.forEach((key, i) => {
        advanceTo(starts[i]);
        gain(def.gainsAtStart?.[key]);
        levels.push(level);
        const opens = openUntil == null && def.opens.keys.includes(key) && level >= def.cap - 1e-9;
        advanceTo(ends[i]);
        if (opens) { openedAt.add(i); level = def.cap; openUntil = asOf + def.opens.seconds; }
        else gain(def.gains?.[key]);
    });
    return { levels, consumed: rotation.map(() => 0), spendEvents: [], openedAt, endLevel: level, endTickPhase: null, endLedger: { asOf, openUntil } };
}

/**
 * Team-wide income for one gauge, and the LEDGER it carries between segments:
 * when each income rule last paid, per element (`lastFiring`, keyed
 * `rule:element`), the end of an Outro's faster window (`fastUntil`), and the
 * echo names already paid since the record last reset (`echoNames`).
 *
 * `onDamage` rules pay `amount` on a hit once `cooldown` seconds have passed
 * since the same rule paid for the same element (Jinhsi's DamageTrigger rows
 * are one per element); a `coordinated` rule pays only on a Coordinated Attack,
 * and a rule with `skillKeys` only on the owner's own hits of those casts.
 * Before `fastUntil` the cooldown is `fastAfterOutro.cooldown`. `onEchoCast`
 * pays once per distinct echo name ("Echoes with the same name can only
 * trigger this effect once").
 */
function incomeTracker(def, cap, carried) {
    const lastFiring = { ...(carried?.lastFiring ?? {}) };
    const fastUntil = carried?.fastUntil ?? null;
    const echoNames = new Set(carried?.echoNames ?? []);
    const cooldownAt = (rule, time) =>
        (def.fastAfterOutro && fastUntil != null && time < fastUntil ? def.fastAfterOutro.cooldown : rule.cooldown);
    return {
        onHit(level, hit) {
            (def.onDamage ?? []).forEach((rule, index) => {
                if (rule.coordinated && !hit.coordinated) return;
                if (rule.skillKeys && !rule.skillKeys.includes(hit.skillKey)) return;
                const key = `${index}:${hit.element}`;
                // Distance either way: a teammate's off-field hit can be credited
                // after a later hit of the receiver's own segment.
                if (key in lastFiring && Math.abs(hit.at - lastFiring[key]) < cooldownAt(rule, hit.at) - 1e-9) return;
                level = Math.min(cap, level + rule.amount);
                lastFiring[key] = hit.at;
            });
            return level;
        },
        onEcho(level, echoName) {
            if (!def.onEchoCast || !echoName || echoNames.has(echoName)) return level;
            echoNames.add(echoName);
            return Math.min(cap, level + def.onEchoCast.amount);
        },
        ledger: () => ({ lastFiring, fastUntil, echoNames: [...echoNames] }),
    };
}

/**
 * Credit a gauge with income from events outside its owner's own walk — the
 * teammates' hits and Echo Skill casts (team-gauge-income.js).
 *
 * @param {object} def — one resolved resource def
 * @param {number} level — the level held now
 * @param {object|null} ledger — the gauge's income ledger, on the events' clock
 * @param {Array<{ at: number, element?: number, coordinated?: boolean, echoName?: string }>} events
 * @returns {{ level: number, ledger: object }}
 */
export function creditGaugeIncome(def, level, ledger, events) {
    const income = incomeTracker(def, def.cap ?? Infinity, ledger);
    for (const event of events) {
        level = event.echoName ? income.onEcho(level, event.echoName) : income.onHit(level, event);
    }
    return { level, ledger: income.ledger() };
}

/**
 * Per-step CONSUMED amount for each curated resource.
 *
 * The mirror of computeResourceTimeline, and the reason it exists: a kit that
 * scales a value "for each [X] consumed" is talking about ONE cast — the one
 * that spends the gauge — and is worth exactly nothing on every other step.
 * Reading the held LEVEL instead would pay the bonus on every cast in the
 * rotation, which for Denia's +150% per Dark Core would multiply her whole kit.
 *
 * So this series is what makes such an effect SELF-SCOPING: it is 0 wherever
 * nothing was consumed, and no skill-name binding is needed to keep it there.
 *
 * @param {string[]} rotation
 * @param {Array<object>} resourceDefs
 * @returns {Map<string, number[]>} lowercased resource name → amount consumed at step i
 */
export function computeResourceConsumption(rotation, resourceDefs, startLevels = null, context = null) {
    return pick(walkAll(rotation, resourceDefs, startLevels, context), 'consumed');
}

/** The Concerto each step earns from gauges that pay it (`concertoPerStack`). */
export function computeResourceConcerto(rotation, resourceDefs, startLevels = null, context = null) {
    const paying = [...walkAll(rotation, resourceDefs, startLevels, context).values()].filter(walk => walk.concerto);
    return rotation.map((_, i) => paying.reduce((sum, walk) => sum + walk.concerto[i], 0));
}

/** Lowercased gauge name → the steps whose cast opened its window (`opens`). */
export function computeResourceOpenings(rotation, resourceDefs, startLevels = null, context = null) {
    return new Map([...walkAll(rotation, resourceDefs, startLevels, context)].map(([name, walk]) => [name, walk.openedAt ?? new Set()]));
}

/** Lowercased gauge name → the gameTimes one of the member's hits spent its last point. */
export function computeResourceEmptiedAt(rotation, resourceDefs, startLevels = null, context = null) {
    return new Map([...walkAll(rotation, resourceDefs, startLevels, context)]
        .map(([name, walk]) => [name, walk.spendEvents.filter(event => event.left <= 1e-9).map(event => event.at)]));
}

/**
 * What each gauge holds when this rotation ENDS.
 *
 * Handed to the next segment of the same member's turn (and to their next pass)
 * as `startLevels`, the same way sim.js hands its trigger-fire ledger back as
 * `carryInFires`. A gauge persists across a swap-out; only the simulation is
 * segmented, not the character.
 *
 * @param {string[]} rotation
 * @param {Array<object>} resourceDefs
 * @param {Map<string, number>|null} [startLevels]
 * @returns {Map<string, number>} lowercased resource name → level held at the end
 */
export function computeResourceEndLevels(rotation, resourceDefs, startLevels = null, context = null) {
    return pick(walkAll(rotation, resourceDefs, startLevels, context), 'endLevel');
}

/**
 * How far each gauge's TICK CLOCK has run when this rotation ends.
 *
 * The clock's counterpart to computeResourceEndLevels, and handed forward the
 * same way. A gauge tick belongs to the FIGHT, not to the segment: without this
 * every segment restarts the cycle at elapsed 0 and re-fires the opening tick,
 * which is one free refill per swap-in and per pass.
 *
 * Seconds accumulate on the member's own simulated gameTime, so time while they
 * are off-field is not counted. That UNDERSTATES a tick's income in a team,
 * which is the safe direction and matches how the Denia entry already describes
 * its own limits (CLAUDE.md).
 *
 * @param {string[]} rotation
 * @param {Array<object>} resourceDefs
 * @param {Map<string, number>|null} [startLevels]
 * @param {object|null} [context]
 * @returns {Map<string, number>} lowercased resource name → seconds the clock has run
 */
export function computeResourceTickPhases(rotation, resourceDefs, startLevels = null, context = null) {
    return pick(walkAll(rotation, resourceDefs, startLevels, context), 'endTickPhase');
}

/**
 * Each gauge's income ledger when this rotation ends (`incomeTracker`), on the
 * segment clock; team-segment.js moves it to the team clock and back.
 */
export function computeResourceEndLedgers(rotation, resourceDefs, startLevels = null, context = null) {
    return new Map([...pick(walkAll(rotation, resourceDefs, startLevels, context), 'endLedger')].filter(([, ledger]) => ledger));
}

/**
 * The level of one named resource entering one step, or null when the resonator
 * has no definition for it. Null is the "no curated gauge" answer and must stay
 * distinguishable from 0 ("the gauge is empty") — the resolver credits nothing
 * for null and a real zero for 0.
 *
 * Name matching is case-insensitive; a curated `stackTrigger.resource` names the
 * gauge exactly as RESOURCE_DEFS spells it.
 *
 * @param {Map<string, number[]>} timeline — from computeResourceTimeline
 * @param {string} name
 * @param {number} stepIndex
 * @returns {number|null}
 */
export function resourceLevelAt(timeline, name, stepIndex) {
    if (!timeline || !name) return null;
    const levels = timeline.get(String(name).toLowerCase());
    if (!levels) return null;
    return levels[stepIndex] ?? null;
}

/**
 * How much of one named resource this step consumes. Zero, never null.
 *
 * Deliberately UNLIKE resourceLevelAt, which returns null for an uncurated gauge
 * so the resolver can tell "no definition" from "empty". A consumption has no
 * such distinction to preserve: a gauge the app does not model is a gauge
 * nothing spends, and both readings are 0. Returning 0 also keeps the failure
 * direction safe — an unmodelled gauge understates a multiplier instead of
 * paying it on every cast in the rotation.
 *
 * @param {Map<string, number[]>} consumption — from computeResourceConsumption
 * @param {string} name
 * @param {number} stepIndex
 * @returns {number}
 */
export function resourceConsumedAt(consumption, name, stepIndex) {
    if (!consumption || !name) return 0;
    return consumption.get(String(name).toLowerCase())?.[stepIndex] ?? 0;
}

/** Gauge points that scale step i's damage rows (`perPointMults`): the gauge's spend, or its level when `scalesDamageRows` is 'held'. */
export function pointsScalingRowsAt(resourceDefs, resourceLevels, resourceConsumed, stepIndex) {
    return (resourceDefs ?? []).filter(def => def.scalesDamageRows)
        .reduce((sum, def) => sum + (def.scalesDamageRows === 'held'
            ? resourceLevelAt(resourceLevels, def.name, stepIndex) ?? 0
            : resourceConsumedAt(resourceConsumed, def.name, stepIndex)), 0);
}
