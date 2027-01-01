/**
 * Rotation state model — tracks character "states" across a rotation.
 *
 * Many Wuthering Waves skills are gated by a *state* the character is in:
 * Carlotta's Fatal Finale only inside Twilight Tango, Hiyuki's Fore basics only
 * in Foreclaimed Self, Aemeath's bonus only in Resonance Mode - Tune Rupture.
 * Phase 9/10 surfaced these as `inState` structural triggers but couldn't
 * resolve them, because the sim had no notion of *when* a state is active.
 *
 * This module computes a **state timeline**: for each step index in a rotation,
 * the set of states active at that step. It is deliberately position-based
 * (per rotation step), not millisecond-accurate — matching the rest of the
 * simulator, which reasons about ordered steps rather than a continuous clock.
 *
 * A state is defined by:
 *   - enter:    skill keys (or skill types) that ACTIVATE the state
 *   - exit:     how it ends — 'persist' (until rotation end), 'consumedBy'
 *               (a skill key/type that ends it), 'duration' (N rotation
 *               steps, an approximation for states with no stated timer),
 *               'seconds' (a REAL elapsed-time expiry from when the state was
 *               entered — for kits with a stated duration), or
 *               'consumedByThenSeconds' (stays active until a key/type fires,
 *               then for a further grace period of N real seconds)
 *
 * The timeline walk:
 *   For each step, first apply any state *exits* triggered by the previous
 *   step's skill, then apply any *enters* triggered by the current step's skill,
 *   then record the active-state set for this step. This ordering means a skill
 *   that both enters a state and is gated by it (rare) sees the state as active
 *   on its own step.
 *
 * Unblocks: inState structural resolution (chain/inherent effects), and provides
 * the foundation for state-gated off-field (Phrolova Maestro, Ciaccona Recital)
 * and Tune Break (Mistune / Interfered states) in later work.
 */

/**
 * Compute the state timeline for a rotation.
 *
 * @param {string[]} rotation                 — linear rotation (skill keys)
 * @param {Object<string,object>} skillMap    — autoSkillMap for the resonator
 *        (used to resolve a step's skillType for type-based enter/exit triggers)
 * @param {Array<StateDef>} stateDefs         — per-character state definitions
 * @param {{start: number[], end: number[]}} [stepTimes] — per-step start/end
 *        time in seconds from rotation start; required for exit.mode 'seconds'
 *        to actually expire (omit only when timing doesn't matter — see below)
 * @param {Map<string, {expiresAt, usesLeft, inGrace}>|null} [carriedStates] — the
 *        `carriesAcrossSegments` states the previous segment ended in, their
 *        timers on THIS rotation's clock; null starts from defaults
 * @param {{ gaugeEmptiedAt?: Map<string, number[]>, gaugeOpenings?: Map<string, Set<number>> }} [gauges] —
 *        what a gauge decides: see exit.onGaugeEmpty and enter.onGaugeFull
 * @returns {{ activeAt: Array<Set<string>>, states: string[], endStates: Map<string, object> }}
 *          activeAt[i] = Set of state names active at step i;
 *          enteredByStep[i] = the states step i entered;
 *          states = the list of defined state names (lowercased);
 *          endStates = the carried states active after the last step, in the
 *          shape `carriedStates` takes
 *
 * StateDef shape:
 *   {
 *     name:   string                 — canonical state name (matched lowercased)
 *     aliases?: string[]             — extra names recorded alongside the
 *                                      canonical one while active (for effect
 *                                      gates whose text names a state GROUP,
 *                                      e.g. Denia's "Entropy Shift states")
 *     initiallyActive?: boolean      — active from step 0 (default stances)
 *     carriesAcrossSegments?: boolean — the next team segment starts in the
 *                                      state this one ended in, its timer having
 *                                      run on through the time off the field
 *     secondsFromChain?: { chain, seconds } — the exit timer from that chain level on
 *     castsIntro?: string            — the Intro key cast on swap-in while in it
 *     enter:  { keys?: string[], types?: string[], whileIn?: string, atCastStart?: boolean, onGaugeFull?: string } — what activates it;
 *                                      with whileIn, only on a step that state is active at;
 *                                      onGaugeFull: only on a step that opened that gauge's window
 *                                      (`gaugeOpenings`, rotation-resources.js computeResourceOpenings);
 *                                      atCastStart: entered before the cast, so its timer runs from the cast's start
 *     exit:   { mode: 'persist'|'consumedBy'|'duration'|'seconds'|'consumedByThenSeconds'|'secondsOrConsumedBy',
 *               keys?: string[], types?: string[], steps?: number, seconds?: number }
 *   }
 *
 * exit.onGaugeEmpty (any mode): the named gauge running dry after the state was
 * entered ends it too, from the next step on. `gaugeEmptiedAt` supplies the times
 * (rotation-resources.js computeResourceEmptiedAt); that gauge's own walk must not
 * read the state.
 *
 * exit.mode 'secondsOrConsumedBy': whichever comes FIRST ends the state — the
 * real-time expiry (like 'seconds') or a listed key/type being cast (like
 * 'consumedBy'). For timed buffs that another cast explicitly removes (e.g.
 * Denia's mutually-exclusive Entropy Shift pair: "Obtaining this effect
 * removes the [other] effect").
 *
 * exit.uses (consumedBy / secondsOrConsumedBy): how many matching casts it
 * takes, default 1. Aemeath's Stardust Resonance is the multi-use case —
 * "Enhance the effect of Resonance Skill [Seraphic Duet]. This effect ends
 * after [Seraphic Duet] is cast 2 times." Two things differ from the default:
 * the count, and WHO benefits. With `uses` the state stays active THROUGH the
 * cast that exhausts it, because the kit says it ends *after* that cast — it is
 * a budget of empowered casts, and the last one is spent, not skipped. Without
 * `uses` the consuming cast does NOT see the state, which is what every stance
 * swap wants (Hiyuki's Liberation belongs to Foreclaimed Self, not to the
 * Present Self it ends). Omitting the field therefore changes nothing.
 *
 * exit.mode 'consumedByThenSeconds': the state stays active through whatever
 * it was active for, THEN — once a listed key/type fires — stays active for
 * a further `seconds` as a grace period before deactivating. Use when a kit
 * says "X, and for Ns after Y ends" (e.g. Lucilla's Déjà Vu/Clear As Day
 * buff: active through Reminiscence, then 30s after Letting It Go ends it).
 * Re-entering (the `enter` trigger firing again) cancels any grace in
 * progress and restarts the state fresh.
 *
 * exit.mode 'duration' (steps) vs 'seconds' (real time): use 'duration' as a
 * rough approximation when no stated timer exists; use 'seconds' when the kit
 * text gives a real duration (e.g. "lasts for 8s") AND stepTimes is available.
 */
// Step 4 of the walk: the active set (canonical name + aliases) and each
// active state's running timer, where one runs.
function recordActiveStates(runtime, active, expiresAt) {
    for (const [name, state] of runtime) {
        if (!state.active) continue;
        active.add(name);
        if (state.expiresAt != null) expiresAt[name] = state.expiresAt;
        for (const alias of state.def.aliases ?? []) active.add(String(alias).toLowerCase());
    }
}

export function computeStateTimeline(rotation, skillMap, stateDefs, stepTimes = null, carriedStates = null, { gaugeEmptiedAt = null, gaugeOpenings = null } = {}) {
    const rot = Array.isArray(rotation) ? rotation : [];
    const defs = Array.isArray(stateDefs) ? stateDefs : [];
    const activeAt = rot.map(() => new Set());
    // The running timer of each state active at step i, where one is running:
    // a state that outlives the rotation (Lucilla's 30s grace after Letting It
    // Go) still ends at a known time, which the step-sampled set cannot show.
    const expiresAtByStep = rot.map(() => ({}));
    const enteredByStep = rot.map(() => []);
    if (defs.length === 0) return { activeAt, expiresAtByStep, enteredByStep, states: [], endStates: new Map() };
    // stepTimes (optional): { start, end, gameStart?, gameEnd?: number[] }, one
    // entry per rotation step, in seconds from rotation start — needed for
    // exit.mode 'seconds' (a REAL elapsed-time expiry, e.g. Cantarella's Mirage
    // lasting 8s, distinct from 'duration' which counts rotation STEPS, an
    // approximation for states with no stated timer). Callers that don't have
    // timing info (e.g. team-sim's off-field "was this state ever active" check)
    // may omit it — a 'seconds' state then never auto-expires within this call,
    // which degrades to persist-like behavior rather than crashing.
    // Prefer the gameTime axis when present, so 'seconds' states freeze during a
    // Liberation animation like every other in-game timer (falls back to
    // realTime; identical when no Liberation froze the clock).
    const startTimes = stepTimes?.gameStart ?? stepTimes?.start ?? null;
    const endTimes = stepTimes?.gameEnd ?? stepTimes?.end ?? null;

    const typeOf = (key) => {
        const def = skillMap?.[key];
        return def ? (def.skillType ?? def.formulaType) : null;
    };
    // A type trigger can name either the node skillType ('forte_heavy') or the
    // broader formula type ('heavy'); match against both so definitions can use
    // whichever is clearer.
    const formulaTypeOf = (key) => {
        const def = skillMap?.[key];
        return def ? (def.formulaType ?? def.skillType) : null;
    };

    // Per-state runtime: whether active, and (for duration) how many steps left.
    // A state with `initiallyActive` is on from step 0 (default stances like
    // Hiyuki's Present Self) until something consumes/exits it.
    const runtime = new Map();
    for (const def of defs) {
        const carried = def.carriesAcrossSegments ? carriedStates?.get(def.name.toLowerCase()) : null;
        runtime.set(def.name.toLowerCase(), {
            active: startsActive(def, carriedStates),
            stepsLeft: 0,
            enteredAt: 0,
            expiresAt: carried?.expiresAt ?? null,   // for exit.mode === 'seconds' or 'consumedByThenSeconds'
            inGrace: carried?.inGrace ?? false,      // 'consumedByThenSeconds': the consuming key has fired, counting down
            usesLeft: carried?.usesLeft ?? def.exit?.uses ?? null,   // consuming casts still owed (see exit.uses)
            endAfterStep: false,                     // the budget ran out on THIS step
            def: def,
        });
    }

    const matches = (trigger, key, type, formulaType) => {
        if (!trigger) return false;
        if (trigger.keys?.includes(key)) return true;
        if (trigger.types?.includes(type)) return true;
        if (trigger.types?.includes(formulaType)) return true;
        return false;
    };

    for (let i = 0; i < rot.length; i++) {
        const key  = rot[i];
        const type = typeOf(key);
        const formulaType = formulaTypeOf(key);

        // 1. Tick down duration states; expire any that hit zero BEFORE this step.
        for (const state of runtime.values()) {
            if (state.active && state.def.exit?.mode === 'duration') {
                if (state.stepsLeft <= 0) state.active = false;
            }
            const emptied = gaugeEmptiedAt?.get(state.def.exit?.onGaugeEmpty?.toLowerCase()) ?? [];
            if (state.active && emptied.some(time => time >= state.enteredAt && time <= startTimes?.[i])) {
                state.active = false;
                state.expiresAt = null;
            }
            const timed = state.def.exit?.mode === 'seconds' || state.def.exit?.mode === 'secondsOrConsumedBy';
            if (state.active && (timed || state.inGrace) && state.expiresAt != null
                && startTimes != null && startTimes[i] >= state.expiresAt) {
                state.active = false;
                state.expiresAt = null;
                state.inGrace = false;
            }
        }

        // 2. Apply exits triggered by THIS step (consumedBy, or the START of a
        // consumedByThenSeconds grace period — the state STAYS active through
        // the grace window, e.g. Lucilla's "Clear As Day Buff" continuing
        // through Reminiscence, then for a further 30s once Letting It Go ends
        // it — modeled as the SAME state remaining on, not a separate state).
        for (const state of runtime.values()) {
            const mode = state.def.exit?.mode;
            if (state.active && (mode === 'consumedBy' || mode === 'secondsOrConsumedBy')
                && matches(state.def.exit, key, type, formulaType)) {
                if (state.usesLeft == null) {
                    state.active = false;
                    state.expiresAt = null;
                } else if (--state.usesLeft <= 0) {
                    // Spent — but this cast is one OF the uses, so it still sees
                    // the state (exit.uses). Deactivated after step 4 records it.
                    state.endAfterStep = true;
                }
            }
            if (state.active && !state.inGrace && mode === 'consumedByThenSeconds'
                && matches(state.def.exit, key, type, formulaType)) {
                state.inGrace = true;
                state.expiresAt = endTimes != null ? endTimes[i] + (state.def.exit.seconds ?? 0) : null;
            }
        }

        // 3. Apply enters triggered by THIS step.
        for (const state of runtime.values()) {
            const { whileIn, onGaugeFull } = state.def.enter ?? {};
            if (matches(state.def.enter, key, type, formulaType) && (!whileIn || runtime.get(whileIn.toLowerCase())?.active)
                && (!onGaugeFull || gaugeOpenings?.get(onGaugeFull.toLowerCase())?.has(i))) {
                enteredByStep[i].push(state.def.name.toLowerCase());
                state.active = true;
                state.enteredAt = endTimes?.[i] ?? null;
                state.inGrace = false;   // re-entering cancels any grace period in progress
                state.expiresAt = null;
                state.usesLeft = state.def.exit?.uses ?? null;   // a fresh budget of consuming casts
                state.endAfterStep = false;
                if (state.def.exit?.mode === 'duration') state.stepsLeft = state.def.exit.steps ?? 1;
                if (state.def.exit?.mode === 'seconds' || state.def.exit?.mode === 'secondsOrConsumedBy') {
                    // Timer starts at the END of the entering step — same
                    // convention as castMatch's seconds(N) buff windows
                    // (P11-ADDENDUM §A3: "window opens at the end time of the
                    // triggering step"), so state expiry and buff expiry agree.
                    const from = state.def.enter.atCastStart ? startTimes : endTimes;
                    state.expiresAt = from != null ? from[i] + (state.def.exit.seconds ?? 0) : null;
                }
            }
        }

        // 4. Record the active set for this step (canonical name + aliases, so
        // effect gates naming a state GROUP match exactly, not fuzzily).
        recordActiveStates(runtime, activeAt[i], expiresAtByStep[i]);

        // 5. Decrement duration counters AFTER recording (the entering step counts),
        // and close out any exit.uses budget spent on THIS step — the cast that
        // spends the last use is still one of the uses, so it had to be recorded
        // as active first.
        for (const state of runtime.values()) {
            if (state.active && state.def.exit?.mode === 'duration') state.stepsLeft -= 1;
            if (state.endAfterStep) {
                state.active = false;
                state.expiresAt = null;
                state.endAfterStep = false;
            }
        }
    }

    // The carried states this rotation ENDS in, for the next segment (#33, #134).
    const endStates = new Map([...runtime].filter(([, state]) => state.active && state.def.carriesAcrossSegments)
        .map(([name, { expiresAt, usesLeft, inGrace }]) => [name, { expiresAt, usesLeft, inGrace }]));
    return { activeAt, expiresAtByStep, enteredByStep, states: defs.map(def => def.name.toLowerCase()), endStates };
}

/**
 * Whether a state is on at step 0. A `carriesAcrossSegments` state takes the
 * previous segment's answer when there is one (`carriedStates`, null before the
 * member's first segment); every other state starts from `initiallyActive`.
 */
function startsActive(def, carriedStates) {
    if (def.carriesAcrossSegments && carriedStates) return carriedStates.has(def.name.toLowerCase());
    return def.initiallyActive === true;
}

/**
 * The Intro a resonator casts on swap-in, when a carried state decides it:
 * the `castsIntro` of the carried state she arrives in, else null.
 */
export function introKeyForStates(stateDefs, carriedStates) {
    const arrivesIn = (stateDefs ?? []).find(def => def.castsIntro && startsActive(def, carriedStates));
    return arrivesIn?.castsIntro ?? null;
}

/**
 * Build a fast lookup: does the state-name (from an effect's structuralTrigger)
 * match any state active at the given step? Matching is fuzzy on purpose — the
 * parsed trigger state text ("twilight tango", "resonance mode - tune rupture")
 * may be a substring of, or contain, the canonical state name.
 *
 * @param {Set<string>} activeStates  — activeAt[i]
 * @param {string} triggerState       — effect.structuralTrigger.state (lowercased)
 * @returns {boolean}
 */
export function stateActive(activeStates, triggerState) {
    if (!activeStates || !triggerState) return false;
    const trigger = triggerState.toLowerCase().trim();
    for (const stateName of activeStates) {
        if (stateName === trigger || stateName.includes(trigger) || trigger.includes(stateName)) return true;
    }
    return false;
}
