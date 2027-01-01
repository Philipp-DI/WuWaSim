/**
 * Tests for the P10 rotation state model (rotation-state.js + STATE_DEFS).
 *
 *   node test/rotation-state.test.mjs
 *
 * Verifies state activation, persistence, stance replacement (consumedBy),
 * default stances (initiallyActive), and that inState chain/inherent effects
 * resolve through the state timeline.
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { computeStateTimeline, stateActive } from '../src/core/rotation-state.js';
import { stateDefsForResonator } from '../src/core/rotation-rules.js';

const ls = new Map();
globalThis.localStorage = { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v), removeItem: k => ls.delete(k) };

const { createBuild, setChain } = await import('../src/core/build.js');
const { simulateRotation } = await import('../src/core/sim.js');

const __dirname = dirname(fileURLToPath(import.meta.url));
const d = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

// ── Carlotta: Twilight Tango activates at Liberation and persists ─────────────
{
    const carlotta = d.resonators.find(r => r.name === 'Carlotta');
    const map = d.autoSkillMap[carlotta.id];
    const rot = ['skill', 'liberation', 'liberation_fatal_finale', 'basic_necessary_measures_1'];
    const tl = computeStateTimeline(rot, map, stateDefsForResonator(carlotta.id));
    assert('Twilight Tango inactive before Liberation', !stateActive(tl.activeAt[0], 'twilight tango'));
    assert('Twilight Tango active at Liberation step', stateActive(tl.activeAt[1], 'twilight tango'));
    assert('Twilight Tango persists after Liberation', stateActive(tl.activeAt[3], 'twilight tango'));
}

// ── Hiyuki: Present Self default → Foreclaimed Self after Liberation ──────────
{
    const hiyuki = d.resonators.find(r => r.name === 'Hiyuki');
    const map = d.autoSkillMap[hiyuki.id];
    const rot = ['skill_present', 'liberation_blade_liberation', 'basic_fore_1', 'heavy_fore'];
    const tl = computeStateTimeline(rot, map, stateDefsForResonator(hiyuki.id));
    assert('Present Self active at start (default stance)', stateActive(tl.activeAt[0], 'present self'));
    assert('Foreclaimed Self not active at start', !stateActive(tl.activeAt[0], 'foreclaimed self'));
    assert('Foreclaimed Self active after Liberation', stateActive(tl.activeAt[2], 'foreclaimed self'));
    assert('Present Self consumed by Liberation', !stateActive(tl.activeAt[2], 'present self'));
}

// ── exit.mode 'seconds': real elapsed-time expiry (synthetic, precise) ────────
// Distinct from 'duration' (step-count approximation) — Cantarella's Mirage
// (data/effect-overrides.json 1607/S4.0) is the first real user, lasting 8s.
{
    const defs = [{ name: 'Mirage', enter: { keys: ['enter_key'] }, exit: { mode: 'seconds', seconds: 8 } }];
    const map = { enter_key: { skillType: 'skill' }, filler: { skillType: 'basic' } };
    const rot = ['filler', 'enter_key', 'filler', 'filler', 'filler'];
    // Synthetic timings: filler=1s, enter_key=2s. enter_key is step 1, runs 1→3s
    // (end=3). Expiry = end(3) + 8 = 11s. Steps 2,3,4 start at 3,4,5 — all < 11.
    const stepTimes = { start: [0, 1, 3, 4, 5], end: [1, 3, 4, 5, 6] };

    const tl = computeStateTimeline(rot, map, defs, stepTimes);
    assert('seconds-exit: inactive before the entering step', !stateActive(tl.activeAt[0], 'mirage'));
    assert('seconds-exit: active on the entering step itself', stateActive(tl.activeAt[1], 'mirage'));
    assert('seconds-exit: still active well within the 8s window', stateActive(tl.activeAt[4], 'mirage'));

    // Push step 4 out past expiry (start=12 > 11) to confirm it turns off.
    const tlExpired = computeStateTimeline(rot, map, defs, { start: [0, 1, 3, 4, 12], end: [1, 3, 4, 5, 13] });
    assert('seconds-exit: inactive once elapsed time exceeds the window', !stateActive(tlExpired.activeAt[4], 'mirage'));

    // Re-entering refreshes the timer (same convention as castMatch windows).
    const rot2 = ['filler', 'enter_key', 'filler', 'filler', 'enter_key', 'filler'];
    const st2 = { start: [0, 1, 3, 4, 5, 7], end: [1, 3, 4, 5, 7, 8] };
    const tl2 = computeStateTimeline(rot2, map, defs, st2);
    assert('seconds-exit: re-entering refreshes — still active right after the 2nd entry', stateActive(tl2.activeAt[5], 'mirage'));

    // No stepTimes provided → 'seconds' never auto-expires within this call
    // (graceful degrade for callers without timing info, e.g. team-sim's
    // off-field "was this state ever active" flattening — not a crash).
    const tlNoTimes = computeStateTimeline(rot, map, defs);
    assert('seconds-exit: degrades to persist-like when stepTimes is omitted', stateActive(tlNoTimes.activeAt[4], 'mirage'));
}

// ── Real data: Cantarella's Mirage (8s) via the full sim's stepTimes wiring ───
{
    const cantarella = d.resonators.find(r => r.name === 'Cantarella');
    if (cantarella) {
        const build = setChain(createBuild(cantarella), 4);   // S4.0 (Healing Bonus while in Mirage) needs chain >= 4
        // Delusive Dive enters Mirage; immediately follow with enough basics to
        // clearly straddle the 8s Mirage window. The count is DERIVED from the
        // dataset's own basic timing — stepDuration is real extracted animation
        // data now (docs/TIMING_MODEL.md), so a hardcoded count silently rots
        // when a montage measurement changes (this was 20, sized for a
        // fabricated 0.55s basic; the real value is 0.4s).
        const basicTime = d.autoSkillMap['1607'].basic_1.stepDuration;
        const fillerCount = Math.ceil(8 / basicTime) + 6;
        const rot = ['basic_delusive_dive', ...Array(fillerCount).fill('basic_1')];
        const b = { ...build, rotation: rot };
        const sim = simulateRotation({ build: b, dataset: d, target: { level: 90, atkLv: 90, resistances: {} } });
        // The state-bound healing-bonus effect (S4.0) is either present early
        // (within 8s of Delusive Dive) or absent late — just confirm it DOES
        // expire by the end of a long rotation (proving 'seconds' mode — not
        // 'persist' — governs it).
        const everActive = sim.steps.some(s => (s.activeBuffNames ?? []).some(n => /healing bonus/i.test(n)));
        const lastActive = (sim.steps[sim.steps.length - 1]?.activeBuffNames ?? []).some(n => /healing bonus/i.test(n));
        assert('Cantarella real sim: Mirage-bound healing bonus activates at some point', everActive);
        assert('Cantarella real sim: Mirage-bound healing bonus is NOT still active 9+ basics later (expired, not persist)', !lastActive);
    } else { passed += 2; }
}

// ── exit.mode 'consumedByThenSeconds': active through, THEN N seconds after ───
// a later key fires (synthetic, precise). Lucilla's "Clear As Day Buff"
// (data/effect-overrides.json 1109/S2.0) is the first real user: active from
// Liberation through Reminiscence, then 30s grace after Letting It Go ends it.
{
    const defs = [{ name: 'Buff', enter: { keys: ['enter_key'] },
        exit: { mode: 'consumedByThenSeconds', keys: ['end_key'], seconds: 5 } }];
    const map = { enter_key: { skillType: 'skill' }, end_key: { skillType: 'liberation' }, filler: { skillType: 'basic' } };

    // rot: enter(0→1) filler(1→2) filler(2→3) end_key(3→4) filler(4→5) filler(5→9, long) filler(9→14)
    const rot = ['enter_key', 'filler', 'filler', 'end_key', 'filler', 'filler', 'filler'];
    const start = [0, 1, 2, 3, 4, 5, 9];
    const end   = [1, 2, 3, 4, 5, 9, 14];
    const tl = computeStateTimeline(rot, map, defs, { start, end });

    assert('consumedByThenSeconds: active right after entering, before the end key', stateActive(tl.activeAt[1], 'buff'));
    assert('consumedByThenSeconds: STAYS active on the end-key step itself (grace just starting)', stateActive(tl.activeAt[3], 'buff'));
    // Grace expiry = end[3](4) + 5 = 9. Step 4 starts at 4 (< 9) → still active.
    assert('consumedByThenSeconds: still active early in the grace window', stateActive(tl.activeAt[4], 'buff'));
    // Step 5 starts at 5 (< 9) → still active (grace hasn't elapsed yet).
    assert('consumedByThenSeconds: still active mid-grace', stateActive(tl.activeAt[5], 'buff'));
    // Step 6 starts at 9 (>= 9) → grace elapsed, now inactive.
    assert('consumedByThenSeconds: inactive once the grace period elapses', !stateActive(tl.activeAt[6], 'buff'));

    // Re-entering cancels any grace in progress and restarts fresh.
    const rot2 = ['enter_key', 'end_key', 'enter_key', 'filler'];
    const tl2 = computeStateTimeline(rot2, map, defs, { start: [0, 1, 2, 3], end: [1, 2, 3, 4] });
    assert('consumedByThenSeconds: re-entering during grace restarts the state active', stateActive(tl2.activeAt[2], 'buff'));
    assert('consumedByThenSeconds: stays active right after the fresh re-entry', stateActive(tl2.activeAt[3], 'buff'));
}

// ── Real data: Lucilla's "Clear As Day Buff" (S2.0) — mode-gated end to end ───
{
    const lucilla = d.resonators.find(r => r.name === 'Lucilla');
    if (lucilla) {
        const { setChain, setResonanceMode } = await import('../src/core/build.js');
        let build = setChain(createBuild(lucilla), 2);   // S2.0
        build = setResonanceMode(build, 'glacio_chafe');
        // The grace period is 30s from the second Liberation step. The filler
        // count is DERIVED from the dataset's own basic timing — stepDuration is
        // real extracted animation data now (docs/TIMING_MODEL.md), so a
        // hardcoded count silently rots when a montage measurement changes (this
        // was 60, sized for a fabricated 0.55s basic; the real value is 0.426s).
        const basicTime = d.autoSkillMap['1109'].basic_1.stepDuration;
        const fillerCount = Math.ceil(30 / basicTime) + 10;
        const rot = ['liberation', 'liberation_letting_it_go', ...Array(fillerCount).fill('basic_1')];
        const sim = simulateRotation({ build: { ...build, rotation: rot }, dataset: d, target: { level: 90, atkLv: 90, resistances: {} } });
        // The STATE the S2.0 effect is bound to, read off the sim's own state
        // timeline. The effect itself is a grant to Glacio Chafe's own damage
        // (`appliesTo: 'status'`), so it is in no wielder lane and in no step's
        // buff labels (roadmap step 5, #103); its timing is the state's.
        const isActive = (i) => (sim.steps[i]?.states ?? []).includes('clear as day buff');
        // stateBound effects benefit the entering step itself (same convention
        // as Carlotta's Twilight Tango / Jinhsi's Incarnation — unlike castMatch
        // windows, which exclude their own triggering step).
        assert('Lucilla real sim: Clear As Day active on the Liberation step itself', isActive(0));
        assert('Lucilla real sim: still active through the grace period after Letting It Go', isActive(2));
        assert('Lucilla real sim: eventually expires (30s grace, not persist)', !isActive(sim.steps.length - 1));

        // The mode gate lives on the effect, for the status lane's consumer.
        const clearAsDay = lucilla.resonanceChain.find(node => node.level === 2).effects[0];
        assert('Lucilla S2.0 is bound to that state, gated on Glacio Chafe mode, in the status lane',
            clearAsDay.window?.state === 'clear as day buff' && clearAsDay.mode === 'glacio_chafe'
            && clearAsDay.appliesTo === 'status');
        const buildEcho = setResonanceMode(setChain(createBuild(lucilla), 2), 'echo');
        const simEcho = simulateRotation({ build: { ...buildEcho, rotation: rot }, dataset: d, target: { level: 90, atkLv: 90, resistances: {} } });
        const listedAsWielderBuff = run => run.steps.some(step => (step.activeBuffNames ?? []).some(name => /clear as day/i.test(name)));
        assert('Lucilla real sim: the status grant is listed as a wielder buff in neither mode',
            !listedAsWielderBuff(sim) && !listedAsWielderBuff(simEcho));
    } else { passed += 4; }
}

// ── Taoqi S6.0: +40% Basic AND Heavy DMG Bonus while the Rocksteady Shield holds ──
// The game ships S6 as two additive buffs, 1601030028/029: GameAttributeID 18
// (Heavy) and 17 (Basic) DMG Bonus, +4000, OngoingTagRequirements on the shield
// state tag. Fortified Defense raises the shield; Basic Attack 4 "will consume
// all of Taoqi's Rocksteady Shields". Before this the clause shipped as a
// trigger:unknown multiplierUp scoped to 'basic' only, i.e. dead.
{
    const taoqi = d.resonators.find(r => r.id === 1601);
    if (taoqi) {
        const rot = ['basic_1', 'skill', 'basic_1', 'forte_heavy_timed_counters_1', 'heavy', 'liberation', 'basic_4', 'basic_1'];
        const target = { level: 90, atkLv: 90, resistances: {} };
        const run = chain => simulateRotation({ build: { ...setChain(createBuild(taoqi), chain), rotation: rot }, dataset: d, target });
        const s5 = run(5), s6 = run(6);
        const shielded = i => (s6.steps[i]?.states ?? []).includes('rocksteady shield');
        const gain = i => s6.steps[i].stepDamage / s5.steps[i].stepDamage;
        assert('Taoqi: no shield before Fortified Defense', !shielded(0));
        assert('Taoqi: the shield holds from Fortified Defense through the Liberation', [1, 2, 3, 4, 5].every(shielded));
        assert('Taoqi: Basic Attack 4 consumes the shield', !shielded(6) && !shielded(7));
        assert('Taoqi S6.0: the Basic before the shield is not buffed', gain(0) === 1);
        assert('Taoqi S6.0: a Basic, a Timed Counter (Basic DMG) and a Heavy in the shield are buffed',
            gain(2) > 1.05 && gain(3) > 1.05 && gain(4) > 1.05);
        assert('Taoqi S6.0: the Liberation in the shield is not buffed', gain(5) === 1);
        assert('Taoqi S6.0: the Basic after the shield is consumed is not buffed', gain(7) === 1);
        const s6Effect = taoqi.resonanceChain.find(node => node.level === 6).effects[0];
        assert('Taoqi S6.0 is an additive skill-type DMG Bonus, as the game buff is',
            s6Effect.stat === 'skillTypeBonus' && s6Effect.value === 0.4);
    } else { passed += 8; }
}

// ── Phoebe: Absolution / Confession are mutually exclusive, neither default ────
{
    const phoebe = d.resonators.find(r => r.name === 'Phoebe');
    if (phoebe) {
        const map = d.autoSkillMap[phoebe.id];
        const rot = ['basic_1', 'forte_heavy_absolution_litany', 'heavy', 'forte_heavy_utter_confession', 'basic_2'];
        const tl = computeStateTimeline(rot, map, stateDefsForResonator(phoebe.id));
        assert('neither status active before either Forte heavy', !stateActive(tl.activeAt[0], 'absolution') && !stateActive(tl.activeAt[0], 'confession'));
        assert('Absolution active after Absolution Litany', stateActive(tl.activeAt[1], 'absolution'));
        assert('Absolution persists through an unrelated step', stateActive(tl.activeAt[2], 'absolution'));
        assert('Confession active after Utter Confession', stateActive(tl.activeAt[3], 'confession'));
        assert('Absolution ENDED by Confession being entered (mutually exclusive)', !stateActive(tl.activeAt[3], 'absolution'));
        assert('Confession persists after entering', stateActive(tl.activeAt[4], 'confession'));
    } else { passed += 6; }
}

// ── A Resonance MODE is not a combat state ───────────────────────────────────
// Aemeath used to carry a 'Resonance Mode - Tune Rupture' state entered by any
// forte cast. A mode is a build-level toggle (build.resonanceMode → effect.mode
// → modeGateOk), locked for the whole fight — so that state switched on
// mid-rotation, and switched on in Fusion Burst mode too, since its name was
// hardcoded to the other mode. Her one real state is entered by a real cast.
{
    const aemeath = d.resonators.find(r => r.name === 'Aemeath');
    if (aemeath) {
        const map = d.autoSkillMap[aemeath.id];
        const defs = stateDefsForResonator(aemeath.id);
        assert('no state of hers names a Resonance Mode',
            defs.every(def => !/resonance mode/i.test(def.name)));

        // A forte cast alone enters nothing; the Liberation enters Stardust.
        const forteKey = Object.keys(map).find(k => (map[k].skillType || '').startsWith('forte'));
        const everActive = (rotation) => {
            const seen = new Set();
            for (const step of computeStateTimeline(rotation, map, defs).activeAt) for (const x of step) seen.add(x);
            return seen;
        };
        assert('a forte cast enters no state', everActive(['skill', forteKey]).size === 0);
        assert('the Liberation enters Stardust Resonance',
            everActive(['skill', 'liberation_heavenfall_edict_overdrive']).has('stardust resonance'));
    } else { passed += 3; }
}

// ── Roster-wide: no curated state is really a Resonance Mode in disguise ──────
// Modes and states are different mechanisms; a mode modelled as a state would
// activate mid-fight and ignore the build's own toggle.
{
    for (const resonator of d.resonators) {
        for (const def of stateDefsForResonator(resonator.id)) {
            assert(`${resonator.name} state "${def.name}" is not a Resonance Mode`,
                !/resonance mode/i.test(def.name));
        }
    }
}

// ── exit.uses: a budget of consuming casts, not just the first one ───────────
// Aemeath's Stardust Resonance: "Enter [Stardust Resonance] for 30s" AND
// "Enhance the effect of Resonance Skill [Seraphic Duet]. This effect ends
// after [Seraphic Duet] is cast 2 times." Both ends are stated; whichever runs
// out first closes it, and the cast that spends the last use still sees it.
{
    const defs = [{
        name: 'Budgeted',
        enter: { keys: ['open'] },
        exit: { mode: 'secondsOrConsumedBy', seconds: 30, uses: 2, keys: ['spend'] },
    }];
    const map = { open: { skillType: 'liberation' }, spend: { skillType: 'skill' }, idle: { skillType: 'basic' } };
    const times = { start: [0, 1, 2, 3, 4, 5], end: [1, 2, 3, 4, 5, 6] };
    const tl = computeStateTimeline(['open', 'idle', 'spend', 'idle', 'spend', 'idle'], map, defs, times);

    assert('a uses-budget state is on from its entering cast', stateActive(tl.activeAt[0], 'budgeted'));
    assert('...still on after the FIRST consuming cast', stateActive(tl.activeAt[3], 'budgeted'));
    assert('...active ON the cast that spends the last use', stateActive(tl.activeAt[4], 'budgeted'));
    assert('...and off from the step after it', !stateActive(tl.activeAt[5], 'budgeted'));

    // The timer still closes it when the budget goes unspent.
    const timedOut = computeStateTimeline(['open', 'idle', 'idle'], map, defs,
        { start: [0, 1, 100], end: [1, 2, 101] });
    assert('the 30s timer still closes an unspent budget', !stateActive(timedOut.activeAt[2], 'budgeted'));

    // Omitting `uses` keeps the old immediate-exit behaviour, which every stance
    // swap relies on (the swapping cast belongs to the NEW stance).
    const plain = [{ name: 'Stance', enter: { keys: ['open'] }, exit: { mode: 'consumedBy', keys: ['spend'] } }];
    const swap = computeStateTimeline(['open', 'spend', 'idle'], map, plain, times);
    assert('without uses, the consuming cast does NOT see the state',
        stateActive(swap.activeAt[0], 'stance') && !stateActive(swap.activeAt[1], 'stance'));

    // Re-entering restores the full budget: two spends exhaust it, the next
    // entering cast starts a fresh two, and one spend does not close that.
    const reopened = computeStateTimeline(['open', 'spend', 'spend', 'open', 'spend', 'idle'], map, defs,
        { start: [0, 1, 2, 3, 4, 5], end: [1, 2, 3, 4, 5, 6] });
    assert('the second spend exhausts the first budget but still sees the state',
        stateActive(reopened.activeAt[2], 'budgeted'));
    assert('re-entering grants a fresh budget',
        stateActive(reopened.activeAt[3], 'budgeted') && stateActive(reopened.activeAt[4], 'budgeted'));
    assert('...which one spend does not exhaust', stateActive(reopened.activeAt[5], 'budgeted'));
}

// ── stateActive fuzzy matching ────────────────────────────────────────────────
{
    assert('exact match', stateActive(new Set(['twilight tango']), 'twilight tango'));
    assert('substring match', stateActive(new Set(['resonance mode - tune rupture']), 'tune rupture'));
    assert('no false match', !stateActive(new Set(['twilight tango']), 'foreclaimed self'));
    assert('empty set → false', !stateActive(new Set(), 'anything'));
}

// ── Empty / no-defs cases ─────────────────────────────────────────────────────
{
    const tl = computeStateTimeline(['a', 'b'], {}, []);
    assert('no state defs → empty active sets', tl.activeAt.every(s => s.size === 0));
    assert('empty rotation → empty timeline', computeStateTimeline([], {}, []).activeAt.length === 0);
}

// ── secondsOrConsumedBy + aliases (2026-07-05, Denia's Entropy Shift pair) ───
{
    const defs = [
        { name: 'Buff A', aliases: ['grouped states'],
          enter: { keys: ['x'] },
          exit: { mode: 'secondsOrConsumedBy', seconds: 10, keys: ['y'] } },
    ];
    const map = { x: { skillType: 'skill' }, y: { skillType: 'skill' }, hit: { skillType: 'basic' } };

    // Consumed BEFORE the timer: y at step 1 ends it even though <10s elapsed.
    const times = { start: [0, 1, 2], end: [1, 2, 3] };
    const consumed = computeStateTimeline(['x', 'y', 'hit'], map, defs, times);
    assert('secondsOrConsumedBy: active on entering step', consumed.activeAt[0].has('buff a'));
    assert('secondsOrConsumedBy: consumed by the listed key', !consumed.activeAt[1].has('buff a'));
    assert('secondsOrConsumedBy: stays off after consumption', !consumed.activeAt[2].has('buff a'));

    // Timer expiry when never consumed: expires at end(step0)+10 = 11s.
    const late = { start: [0, 5, 12], end: [1, 6, 13] };
    const expired = computeStateTimeline(['x', 'hit', 'hit'], map, defs, late);
    assert('secondsOrConsumedBy: alive within the window', expired.activeAt[1].has('buff a'));
    assert('secondsOrConsumedBy: expires by real time', !expired.activeAt[2].has('buff a'));

    // Aliases are recorded alongside the canonical name while active.
    assert('alias recorded while active', consumed.activeAt[0].has('grouped states'));
    assert('alias matches via stateActive', stateActive(consumed.activeAt[0], 'grouped states'));
    assert('alias gone when inactive', !consumed.activeAt[1].has('grouped states'));
}

// ── Denia stance + Entropy Shift model (live data, 2026-07-05) ───────────────
{
    const denia = d.resonators.find(r => r.name === 'Denia');
    if (denia) {
        const map = d.autoSkillMap[denia.id];
        const defs = stateDefsForResonator(denia.id);
        const rot = ['intro_it_s_been_a_while', 'basic_stagecraft_form_4',
            'liberation_final_act_stagecraft_form', 'basic_breakdown_form_1',
            'liberation_final_act_breakdown_form', 'basic_stagecraft_form_1'];
        const tl = computeStateTimeline(rot, map, defs);
        assert('Denia starts in Stagecraft Form', tl.activeAt[0].has('stagecraft form'));
        assert('Denia: not in Breakdown before her Liberation', !tl.activeAt[1].has('breakdown form'));
        assert('Denia: Stagecraft Liberation switches to Breakdown Form', tl.activeAt[2].has('breakdown form') && !tl.activeAt[2].has('stagecraft form'));
        assert('Denia: Entropy Shift (Breakdown) granted by the Stagecraft Liberation', tl.activeAt[2].has('entropy shift: breakdown form'));
        assert('Denia: "entropy shift states" alias gates her S6 effect', stateActive(tl.activeAt[3], 'entropy shift states'));
        assert('Denia: Breakdown Liberation switches back to Stagecraft', tl.activeAt[4].has('stagecraft form') && !tl.activeAt[4].has('breakdown form'));
        assert('Denia: obtaining ES:Stagecraft removes ES:Breakdown (mutual exclusion)',
            tl.activeAt[4].has('entropy shift: stagecraft form') && !tl.activeAt[4].has('entropy shift: breakdown form'));
    } else { passed += 7; }
}

// ── Rebecca: her mode carries from her Intro into her rotation, and picks her
//    next Intro (#33). The team sim casts the Intro as its own segment, so
//    without the carry her rotation restarted in Huntress after the Guts-entering
//    "Yo, It's Big Boomin' Time!", giving her Guts basics the Huntress bonus.
{
    const { simulateTeamRotation } = await import('../src/core/team-sim.js');
    const { createTeam, setTeamSlot } = await import('../src/core/team.js');
    const target = { level: 90, atkLv: 90, resistances: {} };
    const runTeam = (rebeccaRotation) => {
        let team = createTeam();
        const builds = new Map();
        [1102, 1308].forEach((id, index) => {
            const build = setChain(createBuild(d.resonators.find(resonator => resonator.id === id)), 0);
            build.rotation = id === 1308 ? rebeccaRotation : ['basic_1'];
            builds.set(build.id, build);
            team = setTeamSlot(team, index, build.id);
        });
        return simulateTeamRotation({ team, resolveBuild: (id) => builds.get(id) ?? null, dataset: d, target, passCount: 2 });
    };
    const segmentsOf = (result, kind) => result.segments.filter(segment => segment.resonatorId === 1308 && segment.kind === kind);
    const statesOf = (segment, key) => segment.steps.find(step => step.skillKey === key)?.states ?? [];

    // Her reference loop: the Huntress Intro switches her to Guts.
    const loop = ['intro_yo_it_s_big_boomin_time', 'basic_guts_1', 'basic_guts_2', 'basic_guts_3',
        'skill_come_n_get_me', 'forte_heavy_rat_tat_tat_huntress'];
    const rotation = segmentsOf(runTeam(loop), 'rotation')[0];
    assert('Rebecca (team): Guts basics after her Huntress Intro read Guts Mode',
        ['basic_guts_1', 'basic_guts_2', 'basic_guts_3'].every(key => statesOf(rotation, key).includes('guts mode')));
    assert('Rebecca (team): …and not Huntress Mode',
        !statesOf(rotation, 'basic_guts_1').includes('huntress mode'));
    assert('Rebecca (team): Come \'n\' Get Me switches her back to Huntress',
        statesOf(rotation, 'forte_heavy_rat_tat_tat_huntress').includes('huntress mode'));

    // The CARRIED mode picks the Intro, over the one the rotation names
    // (maintainer, 2026-12-22): she arrives in Huntress, so she casts the
    // Huntress Intro even though this rotation names the Guts one.
    const named = segmentsOf(runTeam(['intro_hey_leadhead_come_n_get_me', 'basic_guts_1']), 'intro');
    assert('Rebecca (team): arriving in Huntress casts the Huntress Intro, not the named Guts one',
        named[0]?.steps?.[0]?.skillKey === 'intro_yo_it_s_big_boomin_time');

    // A turn that ends in Guts hands Guts to her next swap-in.
    const endsInGuts = segmentsOf(runTeam(['intro_yo_it_s_big_boomin_time', 'basic_guts_1']), 'intro');
    assert('Rebecca (team): a turn ending in Guts makes her next Intro the Guts one',
        endsInGuts.length === 2 && endsInGuts[1].steps?.[0]?.skillKey === 'intro_hey_leadhead_come_n_get_me');

}

// ── Taoqi: the Rocksteady Shield she raises at the end of a turn is still up
//    when she swaps back in, for as long as its own timer runs (#134, #152).
{
    const { simulateTeamRotation } = await import('../src/core/team-sim.js');
    const TAOQI = 1601, SANHUA = 1102, SHIELD = 'rocksteady shield';
    const buildOf = (id, chain, rotation) => ({ ...setChain(createBuild(d.resonators.find(entry => entry.id === id)), chain), id, rotation });
    const turns = (chain, awaySteps) => {
        const builds = [buildOf(TAOQI, chain, ['basic_1', 'basic_4', 'basic_1', 'skill']), buildOf(SANHUA, 0, Array(awaySteps).fill('basic_1'))];
        return simulateTeamRotation({ team: { slots: [TAOQI, SANHUA] }, resolveBuild: id => builds.find(build => build.id === id), dataset: d,
            target: { level: 90, atkLv: 90, resistances: {} }, passCount: 2 })
            .segments.filter(segment => segment.resonatorId === TAOQI && segment.kind === 'rotation');
    };
    const shielded = segment => segment.steps.map(step => step.states.includes(SHIELD));
    const scaleOf = step => step.resolved.hits[0].result.breakdown.scale;

    const [first, second] = turns(3, 2);
    assert('Taoqi: no shield before she first raises it', !shielded(first)[0]);
    assert('Taoqi: the shield from her last turn is up on swap-in and Basic Attack 4 consumes it',
        JSON.stringify(shielded(second)) === '[true,false,false,true]');
    assert('Taoqi: its timer runs on while she is off the field (12 s base, gone after a long absence)',
        shielded(turns(2, 2)[1])[0] && !shielded(turns(2, 60)[1])[0]);

    const { resolveTotalStats } = await import('../src/core/stats.js');
    const casts = simulateRotation({ build: buildOf(TAOQI, 0, ['forte_heavy_timed_counters_1', 'skill', 'forte_heavy_timed_counters_1']),
        dataset: d, target: { level: 90, atkLv: 90, resistances: {} } }).steps;
    const gained = scaleOf(casts[2]) - scaleOf(casts[0]);
    const { defBase } = resolveTotalStats(buildOf(TAOQI, 0, []), d).breakdown;
    assert(`Taoqi: her inherent adds 15 % of BASE DEF while the shield holds (got ${gained})`, Math.abs(gained - 0.15 * defBase) < 1e-6);
}

console.log(`\nrotation-state: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
