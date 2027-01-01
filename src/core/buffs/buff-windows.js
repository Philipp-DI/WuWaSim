// src/core/buff-windows.js
/**
 * Buff-window machinery for the rotation sim (split from sim.js — S4.4).
 *
 * computeBuffWindows derives every window the rotation opens (sonata
 * conditional buffs, echo auras, external/team windows); applyBuffsToSteps
 * scales each step's damage by the windows covering it (the MATH);
 * deriveBuffWindows/deriveEffectWindows/deriveStateWindows produce the
 * window shapes the build page renders; windowStacksAtStep is the ONE
 * stack-count authority shared by damage scaling and display, so the two
 * can never disagree. shortBuffLabel/fmtPctTrim are the label formatters
 * for window names (used by sim + team-sim output, not DOM code).
 */
import { parseSonataBuffs, isIncomingResonatorBuff } from './sonata-buffs.js';
import { sonataExternalGrants } from './external-buffs.js';
import { stackTimeline, groupStackingBuffs } from './buff-timeline.js';
import { canSatisfyCondition } from '../triggerability.js';
import { isActiveOnHit, TIME_EPSILON } from '../hit-modifier.js';
import { extraStatFactors } from '../formula.js';

/**
 * Derive contiguous buff windows from per-step `activeBuffNames` (P11 §3c).
 * A window opens when a name first appears and closes when it disappears.
 *
 * @param {Array<object>} steps — steps carrying { index, startTime, endTime, activeBuffNames }
 * @returns {Array<{name, startStep, endStep, startTime, endTime}>}
 */
export function deriveBuffWindows(steps) {
    if (!Array.isArray(steps) || steps.length === 0) return [];
    const open = new Map();   // name → { startStep, startTime }
    const windows = [];
    for (const step of steps) {
        const names = new Set(step.activeBuffNames ?? []);
        // Close windows for buffs that ended at this step.
        for (const [name, window] of open) {
            if (!names.has(name)) {
                windows.push({ name, startStep: window.startStep, endStep: step.index - 1,
                    startTime: window.startTime, endTime: step.startTime });
                open.delete(name);
            }
        }
        // Open windows for buffs that just started.
        for (const name of names) {
            if (!open.has(name)) open.set(name, { startStep: step.index, startTime: step.startTime });
        }
    }
    // Close anything still open at end of rotation.
    const last = steps[steps.length - 1];
    for (const [name, window] of open) {
        windows.push({ name, startStep: window.startStep, endStep: last.index,
            startTime: window.startTime, endTime: last.endTime });
    }
    return windows;
}

/**
 * Contiguous windows for CONDITIONAL chain/inherent effects, one per effect
 * activation span (2026-07-05). `endReason` names why the window closed —
 * derived from the effect's window type ('consumed' for untilConsumed,
 * 'expired' for seconds, 'state ended' for stateBound, 'rotation end' when it
 * was still on at the last step).
 *
 * @returns {Array<{ key, effect, startStep, endStep, start, end, endReason }>}
 */
export function deriveEffectWindows(unlocked, effectKeysByStep, steps) {
    if (!Array.isArray(steps) || steps.length === 0) return [];
    const byKey = new Map(unlocked.map(entry => [entry.key, entry.effect]));
    const makeWindow = (key, startStep, endStep, openEnd) => {
        const effect = byKey.get(key) ?? null;
        const windowType = effect?.window?.type;
        const endReason = openEnd ? 'rotation end'
            : windowType === 'untilConsumed' ? 'consumed'
            : windowType === 'seconds' ? 'expired'
            : windowType === 'stateBound' ? 'state ended'
            : 'ended';
        return { key, effect, startStep: steps[startStep].index, endStep: steps[endStep].index,
                 start: steps[startStep].startTime, end: steps[endStep].endTime, endReason };
    };
    const windows = [];
    const open = new Map();   // key → start index into steps
    for (let i = 0; i < steps.length; i++) {
        const on = effectKeysByStep[i] ?? new Set();
        for (const [key, startIdx] of open) {
            if (!on.has(key)) { windows.push(makeWindow(key, startIdx, i - 1, false)); open.delete(key); }
        }
        for (const key of on) if (!open.has(key)) open.set(key, i);
    }
    for (const [key, startIdx] of open) windows.push(makeWindow(key, startIdx, steps.length - 1, true));
    windows.sort((windowA, windowB) => windowA.startStep - windowB.startStep || String(windowA.key).localeCompare(String(windowB.key)));
    return windows;
}

/**
 * Contiguous windows for character STATES (rotation-state.js timeline), with
 * the closer identified (2026-07-05): `endReason` is 'consumed' when the step
 * that ended the span matches the state's exit keys/types (consumedBy /
 * secondsOrConsumedBy), 'expired' for timed/duration exits, 'until rotation
 * end' for persist states still on at the end. `consumedBy` carries the
 * consuming step's skill key when applicable.
 *
 * `enteredBy` names the cast that OPENED the span (2026-08-01) — the state
 * strip used to show only a name and a duration, leaving the reader to guess
 * which step started it by eyeballing the strip against the rotation rail. The
 * rail is laid out by label width, not time, so that comparison is meaningless
 * and reliably points at the wrong cast. `null` for a state that is on from
 * step 0 with no entering cast (initiallyActive stances).
 *
 * `expiresAt` is the state's own timer at its last active step, or null when
 * none runs: a state can expire between steps, or after the rotation ends.
 *
 * @returns {Array<{ name, startStep, endStep, start, end, endReason, consumedBy, enteredBy, expiresAt }>}
 */
export function deriveStateWindows(stateTimeline, stateDefs, rotation, skillMap, steps) {
    if (!Array.isArray(steps) || steps.length === 0 || !stateDefs?.length) return [];
    const defByName = new Map(stateDefs.map(def => [def.name.toLowerCase(), def]));
    const windows = [];
    for (const name of stateTimeline.states) {
        const def = defByName.get(name);
        let start = null;
        for (let i = 0; i <= steps.length; i++) {
            const active = i < steps.length && (stateTimeline.activeAt[i]?.has(name) ?? false);
            if (active && start == null) start = i;
            if (!active && start != null) {
                windows.push({ ...mkStateWindow(name, def, start, i - 1, i, rotation, skillMap, steps),
                    expiresAt: timerAt(stateTimeline, i - 1, name) });
                start = null;
            }
        }
    }
    windows.sort((windowA, windowB) => windowA.startStep - windowB.startStep || windowA.name.localeCompare(windowB.name));
    return windows;
}

// The state's own running timer at one step, or null when none runs.
function timerAt(stateTimeline, stepIndex, name) {
    return stateTimeline.expiresAtByStep?.[stepIndex]?.[name] ?? null;
}

export function mkStateWindow(name, def, startStep, endStep, closerIdx, rotation, skillMap, steps) {
    let endReason = 'until rotation end';
    let consumedBy = null;
    const exitMatchesKey = (key) => {
        const exit = def?.exit;
        const type = skillMap?.[key]?.skillType ?? null;
        const formulaType = skillMap?.[key]?.formulaType ?? null;
        return !!exit && (
            (exit.keys?.includes(key) ?? false)
            || (exit.types?.includes(type) ?? false)
            || (exit.types?.includes(formulaType) ?? false)
        );
    };
    // A uses-budget exit (rotation-state.js exit.uses) ends AFTER the cast that
    // spends the last use, so the closer is that cast ITSELF — the last ACTIVE
    // step — not the first inactive one. Reading the closer there would name an
    // unrelated step and report "expired" for a state a cast actually consumed.
    const budgetSpender = def?.exit?.uses != null && exitMatchesKey(rotation[endStep])
        ? rotation[endStep] : null;
    if (budgetSpender) { endReason = 'consumed'; consumedBy = budgetSpender; }
    else if (closerIdx < steps.length) {
        const key = rotation[closerIdx];
        const exit = def?.exit;
        if (exitMatchesKey(key)) { endReason = 'consumed'; consumedBy = key; }
        else if (exit?.mode === 'seconds' || exit?.mode === 'secondsOrConsumedBy'
            || exit?.mode === 'duration' || exit?.mode === 'consumedByThenSeconds') endReason = 'expired';
        else endReason = 'ended';
    } else if (def?.exit?.mode && def.exit.mode !== 'persist') {
        endReason = 'active at rotation end';
    }
    // The opening step is an ENTERING cast only if it actually matches the
    // state's enter trigger — a state that was already on before this span
    // (initiallyActive, or one re-opened by a timer rather than a cast) has no
    // entering cast to name, and guessing one would be worse than saying none.
    const openKey = rotation[startStep];
    const enter = def?.enter;
    const openType = skillMap?.[openKey]?.skillType ?? null;
    const openFormulaType = skillMap?.[openKey]?.formulaType ?? null;
    const enteredBy = enter && (
        (enter.keys?.includes(openKey) ?? false)
        || (enter.types?.includes(openType) ?? false)
        || (enter.types?.includes(openFormulaType) ?? false)
    ) ? openKey : null;
    // Time axis: a state ENTERED by a cast opens at that cast's END, the same
    // convention castMatch buff windows use and the same instant the state's own
    // `seconds` timer starts from (rotation-state.js step 3). Drawing it from the
    // cast's START instead put the strip's left edge on the PREVIOUS step's
    // endpoint — which is where the rotation chart plots that step's dot, so
    // Aemeath's Stardust appeared to begin at the Mech Stage 4 before her
    // Liberation. A state with no entering cast still opens at its step's start, and so
    // does one already entered when the cast begins (`enter.atCastStart`).
    const opensAtEnd = enteredBy && !enter.atCastStart;
    const start = opensAtEnd ? steps[startStep].endTime : steps[startStep].startTime;
    const gameStart = opensAtEnd ? steps[startStep].gameEndTime : steps[startStep].gameStartTime;
    return { name, startStep: steps[startStep].index, endStep: steps[endStep].index,
             start, end: Math.max(start, steps[endStep].endTime),
             gameStart, gameEnd: Math.max(gameStart, steps[endStep].gameEndTime),
             endReason, consumedBy, enteredBy };
}

/**
 * A team buff window (segment-local GAME time) on the segment's own real time,
 * where the hits of its steps are judged (`hitWindowTime`): each bound moves by
 * the freezes that ended before it, so a buff outlasts a freeze (#169).
 */
export function windowOnSegmentTime(window, steps) {
    const realTimeOf = (gameTime) => gameTime + steps.reduce((frozen, step) => (
        step.gameEndTime <= gameTime + TIME_EPSILON && step.gameStartTime < gameTime - TIME_EPSILON
            ? step.endTime - step.gameEndTime : frozen), 0);
    return { ...window, start: realTimeOf(window.start), end: realTimeOf(window.end) };
}

// The stat a window adds to, and the part of a hit it is scoped to.
// Element and DMG-type windows each pay only the hits they name: one sum per
// hit, never one sum per step tested against a last-wins element (CLAUDE.md,
// "An element WINDOW pays its own element, and nothing else" — Verina S4's
// +15% Spectro silenced Hiyuki's own +30% Glacio window, -39% on the carry).
// A DMG-type window matches the hit's ATTRIBUTION, not its formulaType: an
// "Echo Skill DMG" window reaches an all-echo row (dmg-attribution.js).
// A window that names no stat pays nothing.
function windowLane(window) {
    const elementScope = window.element ? { element: window.element } : null;
    if (window.bonusKind === 'element' && elementScope) return { stat: 'dmgBonus', scope: elementScope };
    if (window.bonusKind === 'amplify') return { stat: 'amplify', scope: elementScope };
    if (window.bonusKind === 'critDmg') return { stat: 'critDmg', scope: null };
    if (window.bonusKind === 'atk') return { stat: 'atkRatio', scope: null };
    if (window.bonusKind === 'dmgAll') return { stat: 'dmgBonus', scope: null };
    return window.dmgType ? { stat: 'dmgBonus', scope: { dmgType: window.dmgType } } : null;
}

/**
 * Does this window raise a stat no after-the-fact multiplier can express (crit,
 * flat ATK)? Then it is folded into the step's own effects (sim.js), and
 * applyBuffsToSteps skips it.
 */
export function isStepStatWindow(window) {
    return window.bonusKind === 'critRate' || window.bonusKind === 'atkFlat';
}

// The moment a window judges a hit `offset` seconds into its step. A freeze
// holds every buff timer, so only the step's unfrozen time before the hit
// counts. Simplification (CLAUDE.md, "Effects exact, timing within budget"):
// the step's freeze is placed at its start (sim.js effectsAtHitFor reads the
// same rule). Cost: unmeasured.
export function hitWindowTime(step, offset) {
    const frozen = step.stepDuration != null && step.gameEndTime != null && step.gameStartTime != null
        ? Math.max(0, step.stepDuration - (step.gameEndTime - step.gameStartTime)) : 0;
    return step.startTime + Math.max(0, offset - frozen);
}

// The live windows' stats on one hit, each added into its own bucket of the
// damage formula (CLAUDE.md, "The BUCKET comes from the game, not from the
// sentence"). ATK% is a share of BASE ATK, like every ATK% in stats.js.
function windowFactors(live, step, hitOnStep, breakdown, atkBase) {
    const sums = { atkRatio: 0, critDmg: 0, dmgBonus: 0, amplify: 0 };
    const paidStacks = new Map();
    for (const { window, stat, scope } of live) {
        const stacks = stacksWithinLimit(paidStacks, window, windowStacksOnHit(window, step, hitOnStep.time));
        if (stacks > 0 && isActiveOnHit({ scope }, hitOnStep)) sums[stat] += window.bonusPct * stacks;
    }
    const { atkRatio, ...rest } = sums;
    return extraStatFactors(breakdown, { atk: atkRatio * atkBase, ...rest });
}

const sameFactors = (first, second) => first.expected === second.expected && first.crit === second.crit && first.nonCrit === second.nonCrit;

// Scale each step's damage by any conditional buffs active during it.
// Mutates the steps array in place. Each hit is judged when it lands:
// `hit.instances` holds the row's game hits with their offset from the step
// start and their share of its damage (#111); a row without them is timed
// per step, at the step start. `stats` are the wielder's (resolveTotalStats).
export function applyBuffsToSteps(steps, buffWindows, stats = null) {
    if (!buffWindows.length) return;
    const atkBase = stats?.breakdown?.atkBase ?? 0;

    for (const step of steps) {
        if (!step.resolved || step.stepDamage <= 0) continue;
        const lastOffset = Math.max(0, ...step.resolved.hits.flatMap(hit => (hit.instances ?? []).map(instance => instance.offset)));

        const live = [];
        for (const window of buffWindows) {
            if (window.bonusPct <= 0 || isStepStatWindow(window)) continue;
            // A window that covers none of the step's hit times is skipped here.
            if (!windowReachesStep(window, step, lastOffset)) continue;
            const lane = windowLane(window);
            if (lane) live.push({ window, ...lane });
        }
        if (!live.length) continue;

        let newExpected = 0, newCrit = 0, newNonCrit = 0;
        let anyApplied = false;
        for (const hit of step.resolved.hits) {
            const element = hit.skill?.element ?? null;
            const dmgType = hit.skill?.dmgType ?? hit.skill?.skillType;
            const factors = (hit.instances ?? [{ offset: 0 }]).map(instance =>
                windowFactors(live, step, { element, dmgType, time: hitWindowTime(step, instance.offset) },
                    instance.breakdown ?? hit.result.breakdown ?? {}, atkBase));
            if (factors.some(factor => factor.crit !== 1 || factor.nonCrit !== 1)) anyApplied = true;
            // Every hit of the row under the same factors: the row's own total,
            // with no rounding from summing its parts.
            if (factors.every(factor => sameFactors(factor, factors[0]))) {
                newExpected += hit.result.expected * factors[0].expected;
                newCrit += hit.result.crit * factors[0].crit;
                newNonCrit += hit.result.nonCrit * factors[0].nonCrit;
                continue;
            }
            hit.instances.forEach((instance, index) => {
                newExpected += instance.expected * factors[index].expected;
                newCrit += instance.crit * factors[index].crit;
                newNonCrit += instance.nonCrit * factors[index].nonCrit;
            });
        }

        if (!anyApplied) continue;   // no window reached any of this step's hits

        step.stepDamage = newExpected;
        step.stepCrit = newCrit;
        step.stepNonCrit = newNonCrit;
        step.buffed = true;
    }
}

// One window per logical sonata buff. A buff with a stack cap ramps over its
// qualifying casts and decays — modeled per-step via buff-timeline.js
// (`stacksByStepIndex`), NOT applied at max stacks for the whole window. A buff
// listing several triggers (e.g. "Basic OR Heavy Attack") is grouped into ONE
// window over the UNION of triggers so its bonus is credited once, not per
// trigger phrase.
// `earlierCasts` are the wielder's casts in earlier team segments (stackTimeline).
export function computeBuffWindows(build, dataset, steps, enemyStatuses = null, derivedSources = {}, earlierCasts = []) {
    if (!steps.length) return [];

    // Find active conditional buffs from the resolved sonata metadata.
    // The sonataContribution in stats.js already filters to active tiers
    // (count >= pieces); we just need to know which sonatas are active.
    const echoes = build.echoes ?? [];
    const sonataCounts = {};
    for (const echo of echoes) {
        if (echo?.sonataId != null) sonataCounts[echo.sonataId] = (sonataCounts[echo.sonataId] || 0) + 1;
    }

    const allBuffs = [];
    for (const [idStr, count] of Object.entries(sonataCounts)) {
        const sonata = dataset.sonatas.find(sonata => sonata.id === Number(idStr));
        if (!sonata) continue;
        for (const tier of sonata.tiers) {
            if (count < tier.pieces) continue;
            const parsed = parseSonataBuffs(
                tier, sonataExternalGrants(dataset, sonata.id, tier.pieces), derivedSources);
            for (const buff of parsed) {
                allBuffs.push({
                    sonataId: sonata.id,
                    sonataName: sonata.name,
                    pieces: tier.pieces,
                    ...buff,
                });
            }
        }
    }

    // Echo shield/aura team buff (2026-07-15, e.g. Bell-Borne Geochelone "+10%
    // DMG Boost for the current team members", 15s): the wielder's own copy is
    // a normal windowed buff — trigger 'echo' (one gain per __echo__ cast), the
    // shield's real duration, 'amplify' kind. Teammates
    // receive it via team-sim.js's team-buff timeline, built from this SAME
    // window — one derivation for self, teammates, and display.
    const slot0 = echoes[0];
    const echoDef = slot0?.id != null ? dataset.echoes?.find(echo => echo.id === slot0.id) : null;
    const echoTb = echoDef?.activeSkill?.teamBuff;
    if (echoTb?.dmgBoost > 0) {
        allBuffs.push({
            sonataId: `echo-${echoDef.id}`, sonataName: `${echoDef.name} (Echo)`, pieces: 0,
            trigger: 'echo', duration: echoTb.duration ?? 15, bonusPct: echoTb.dmgBoost,
            bonusKind: 'amplify', element: null, dmgType: null, stacks: 1,
            raw: `${echoDef.name}: DMG Boost for the current team members`,
            teamWide: true,
        });
    }
    // The same lane, for an echo whose team grant is ATK rather than a DMG
    // Boost (Fallacy of No Return, the only one). 'atk' rather than 'amplify'
    // because it scales the attacker stat, not the per-hit multiplier.
    if (echoTb?.atkRatio > 0) {
        allBuffs.push({
            sonataId: `echo-${echoDef.id}`, sonataName: `${echoDef.name} (Echo)`, pieces: 0,
            trigger: 'echo', duration: echoTb.duration ?? 15, bonusPct: echoTb.atkRatio,
            bonusKind: 'atk', element: null, dmgType: null, stacks: 1,
            raw: `${echoDef.name}: ATK for all team members`,
            teamWide: true,
        });
    }
    if (allBuffs.length === 0) return [];

    // Resonator (for triggerability gating below).
    const resonator = dataset.resonators?.find(resonator => resonator.id === build?.resonatorId);

    // Gate before grouping so a group's surviving triggers are all creditable.
    const gated = allBuffs.filter(buff => {
        // Triggerability gate: a buff whose activation requires a STATUS the kit
        // can't inflict (e.g. a Glacio-Chafe set on a non-Chafe resonator) must
        // NOT be credited on a solo build — regardless of which secondary cast
        // trigger the parser latched onto. canSatisfyCondition passes everything
        // that isn't status-gated, so action-triggered buffs are unaffected.
        if (!canSatisfyCondition(resonator, dataset, buff.raw, enemyStatuses)) return false;
        // Incoming-resonator transfer guard (2026-07-14): a buff scoped to the
        // NEXT/incoming resonator (Moonlit Clouds / Pact of Neonlight Leap "ATK
        // of the next Resonator …") is NOT the wielder's — it's modeled by
        // conditional-buffs.js incomingResonatorContribution at the team level.
        // (Latent until the detectBonusKind broadening classified these ATK
        // transfers as 'atk' instead of the 'unknown' that used to drop them.)
        // Data-derived buffs already carry the game's own recipient (a transfer
        // is excluded upstream by `sonataWindowGrants`), so this TEXT guard is
        // both unnecessary and actively wrong for them: it scans the whole tier,
        // and a tier whose SECOND clause hands something to the incoming
        // resonator loses its FIRST clause too — which is precisely how
        // Chromatic Foam's self 10% Fusion DMG came to be worth nothing.
        if (!buff.fromData && isIncomingResonatorBuff(buff.raw)) return false;
        // Unclassified-buff guard: if the parser learned nothing about WHAT the
        // buff boosts (no element, no damage type, kind 'unknown'), don't credit
        // it: it would show a window that pays nothing (e.g. Empyrean Anthem's
        // "Coordinated Attack DMG +80%", a mechanic the sim doesn't model).
        // ('amplify' is never parser-derived — only the structured echo team
        // buff above sets it — so allowing it can't leak unknowns through.)
        if (buff.bonusKind !== 'element' && buff.bonusKind !== 'atk' && buff.bonusKind !== 'amplify'
            && !buff.dmgType && buff.element == null) return false;
        return true;
    });

    const lastEnd = steps[steps.length - 1].endTime;
    const windows = [];
    for (const buff of groupStackingBuffs(gated)) {
        const meta = {
            sonataId: buff.sonataId, sonataName: buff.sonataName, pieces: buff.pieces,
            trigger: buff.triggerTypes.join('+') || 'unknown', label: shortBuffLabel(buff),
            bonusPct: buff.bonusPct, bonusKind: buff.bonusKind, element: buff.element, dmgType: buff.dmgType,
            stacks: buff.stacks, raw: buff.raw,
            buffKey: buff.buffId ?? [buff.sonataId, buff.pieces, buff.bonusKind, buff.element, buff.dmgType].join(':'),
            stackLimit: buff.stacks ?? 1,
            // WHO RECEIVES THIS, and why `false` has to be said out loud.
            //
            // team-sim.js reads `window.teamWide ?? isTeamWideBuff(window.raw)`,
            // so an ABSENT flag means "ask the text". That fallback is per-TIER,
            // because `raw` is the whole tier sentence — and a tier that grants
            // one thing to the team and another to the caster has no way to say
            // so. Flaming Clawprint is the case: "Casting Resonance Liberation
            // grants all Resonators in the team 15% Fusion DMG Bonus and THE
            // CASTER 20% Resonance Liberation DMG Bonus". Both halves read
            // team-wide, and the caster's own 20% was handed to everyone.
            //
            // A DATA-derived buff already knows the answer per GRANT — the game
            // marks the team half `FormationPolicy 5` and the caster's half not
            // at all — so it must emit the flag even when it is false, or that
            // knowledge is thrown away by the `??`. A text-parsed buff has no
            // per-grant answer and keeps the old behaviour.
            ...(buff.fromData || buff.teamWide ? { teamWide: !!buff.teamWide } : {}),
        };

        const realTriggers = buff.triggerTypes.filter(triggerType => triggerType !== 'unknown');
        if (realTriggers.length === 0) {
            // No recognised cast trigger → applied always-on at full stacks
            // (best available; nothing to ramp against).
            windows.push({ ...meta, start: 0, end: lastEnd, gameStart: 0, gameEnd: steps[steps.length - 1].gameEndTime ?? lastEnd });
            continue;
        }

        // Stack timeline: per-step active stack count (ramp + decay + cap),
        // built over the union of the buff's triggers. A trigger never cast in
        // the rotation contributes nothing (gains.length === 0).
        // A buff the swap ends keeps none of its earlier casts. No own set buff of
        // that kind starts on the Intro, whose casts would still count.
        const timeline = stackTimeline(steps, { triggerTypes: realTriggers, maxStacks: buff.stacks ?? 1, duration: buff.duration ?? 15,
            earlierCasts: buff.endsOffField ? [] : earlierCasts });
        if (timeline.gains.length === 0) continue;
        windows.push({ ...meta, start: timeline.start, end: timeline.end,
            gameStart: timeline.gameStart, gameEnd: timeline.gameEnd, stacksByStepIndex: timeline.byStepIndex });
    }
    return windows;
}

// Windows of one buff (`buffKey`) share its stack limit, whoever opened them
// (CLAUDE.md, "A buff applied again is refreshed, never doubled").
export function stacksWithinLimit(paidStacks, window, stacks) {
    if (window.buffKey == null) return stacks;
    const paid = paidStacks.get(window.buffKey) ?? 0;
    const payable = Math.min(stacks, window.stackLimit - paid);
    paidStacks.set(window.buffKey, paid + payable);
    return payable;
}

// Active stack count of a buff window at a given step. Timeline windows carry a
// per-step map (ramp/decay/cap); always-on windows use their flat stack count.
// Exported so team-sim.js can build team-time-shifted per-step stack samples
// from the same rich windows this module already computes (2026-07-14) —
// one source of truth for "how many stacks at step N", never re-derived.
export function windowStacksAtStep(window, step) {
    if (window.stacksByStepIndex) return window.stacksByStepIndex[step.index] ?? 0;
    return isActiveOnHit({ window }, { time: step.startTime }) ? (window.stacks ?? 1) : 0;
}

// Active stack count of a window for one hit of a step, landing at `time`
// (#111). A flat window is judged at the hit's own time. A stack-ramped window
// keeps its per-step count, built from casts, and is cut off at its end
// (maintainer, 2026-12-06).
export function windowStacksOnHit(window, step, time) {
    if (window.stacksByStepIndex) {
        const stacks = window.stacksByStepIndex[step.index] ?? 0;
        return stacks > 0 && isActiveOnHit({ window: { start: -Infinity, end: window.end } }, { time }) ? stacks : 0;
    }
    return isActiveOnHit({ window }, { time }) ? (window.stacks ?? 1) : 0;
}

// Can the window pay any hit of this step (from its start to its last hit)?
function windowReachesStep(window, step, lastOffset) {
    if (window.stacksByStepIndex) return windowStacksOnHit(window, step, step.startTime) > 0;
    return isActiveOnHit({ window: { start: window.start, end: Infinity } }, { time: hitWindowTime(step, lastOffset) })
        && isActiveOnHit({ window: { start: -Infinity, end: window.end } }, { time: step.startTime });
}

// One decimal place ONLY when the value isn't already a whole percent — a
// per-stack magnitude like Havoc Eclipse's 7.5% must never round to "8%"
// (2026-07-14 maintainer report), but a plain "20%" shouldn't grow a
// pointless ".0".
export function fmtPctTrim(value) {
    const text = value.toFixed(1);
    return text.endsWith('.0') ? text.slice(0, -2) : text;
}

// Phrasing matches sonata-buffs.js's DAMAGE_TYPE_PATTERNS exactly (e.g. "Heavy
// Attack DMG", not just "Heavy DMG") so a downstream label-text-only consumer
// (team-editor-v2.js, which never sees the structured ParsedBuff) can still
// re-detect the damage type via detectDamageType(label).
export const DMG_TYPE_LABEL = {
    basic: 'Basic Attack', heavy: 'Heavy Attack', skill: 'Resonance Skill',
    liberation: 'Resonance Liberation', echo: 'Echo', intro: 'Intro Skill', outro: 'Outro Skill',
};

// Exported (2026-07-15): team-sim.js reuses this to label chain-effect
// team-buff windows ("+20% ATK") — one label convention for every buff strip.
export function shortBuffLabel(buff) {
    const pct = buff.bonusPct > 0 ? `+${fmtPctTrim(buff.bonusPct * 100)}%` : '';
    if (buff.bonusKind === 'element' && buff.element) {
        const names = ['', 'Glacio', 'Fusion', 'Electro', 'Aero', 'Spectro', 'Havoc'];
        return `${pct} ${names[buff.element]} DMG`.trim();
    }
    if (buff.bonusKind === 'atkFlat') return `+${Math.round(buff.bonusPct)} ATK`;
    if (buff.bonusKind === 'critRate') return `${pct} Crit Rate`.trim();
    if (buff.bonusKind === 'critDmg') return `${pct} Crit DMG`.trim();
    if (buff.bonusKind === 'atk') return `${pct} ATK`.trim();
    if (buff.bonusKind === 'critDmg') return `${pct} Crit. DMG`.trim();
    if (buff.bonusKind === 'amplify' || buff.bonusKind === 'dmgAll') return `${pct} DMG`.trim();
    if (buff.dmgType) return `${pct} ${DMG_TYPE_LABEL[buff.dmgType]} DMG`.trim();
    return pct || 'Buff';
}
