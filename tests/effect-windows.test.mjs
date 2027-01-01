/**
 * untilConsumed effect windows + per-effect/state window derivation
 * (buffs.js isEffectOnAtStep 'untilConsumed', sim.js deriveEffectWindows /
 * deriveStateWindows), 2026-07-05.
 *
 *   node tests/effect-windows.test.mjs
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { effectsActiveAtStep } from '../src/core/buffs.js';

const ls = new Map();
globalThis.localStorage = { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v), removeItem: k => ls.delete(k) };

const { createBuild, setChain } = await import('../src/core/build.js');
const { simulateRotation } = await import('../src/core/sim.js');

const __dirname = dirname(fileURLToPath(import.meta.url));
const d = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));
const refs = JSON.parse(readFileSync(resolve(__dirname, '../data/reference-rotations.json'), 'utf8'));

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

// ── untilConsumed window semantics (synthetic) ────────────────────────────────
{
    const eff = {
        stat: 'atkRatio', value: 0.2, conditionKind: 'situational',
        condition: 'After casting Heavy Attack, the next Resonance Skill deals more DMG.',
        window: { type: 'untilConsumed', consumedBy: { skillType: 'skill' } },
        trigger: { type: 'castMatch', skillType: 'heavy' },
    };
    const unlocked = [{ effect: eff, key: 'S1.0' }];
    const ctx = (fires) => ({
        startTime: 100, activeStates: new Set(), resonanceMode: null,
        firedTypes: new Set(Object.keys(fires)),
        lastFireEndByType: new Map(Object.entries(fires)),
        fireCountByType: new Map(), firedKeys: new Set(),
        lastFireEndByKey: new Map(), fireCountByKey: new Map(),
    });

    assert('untilConsumed: OFF before the trigger fires',
        effectsActiveAtStep(unlocked, ctx({})).length === 0);
    assert('untilConsumed: ON after the trigger fires',
        effectsActiveAtStep(unlocked, ctx({ heavy: 2.0 })).length === 1);
    assert('untilConsumed: OFF once the consumer fires after the trigger',
        effectsActiveAtStep(unlocked, ctx({ heavy: 2.0, skill: 3.0 })).length === 0);
    assert('untilConsumed: re-armed when the trigger re-fires after consumption',
        effectsActiveAtStep(unlocked, ctx({ heavy: 5.0, skill: 3.0 })).length === 1);
    assert('untilConsumed: no consumedBy spec → stays on after trigger',
        effectsActiveAtStep([{ effect: { ...eff, window: { type: 'untilConsumed' } }, key: 'S1.0' }],
            ctx({ heavy: 2.0, skill: 3.0 })).length === 1);

    const timed = [{ effect: { ...eff, window: { ...eff.window, seconds: 10 } }, key: 'S1.0' }];
    assert('untilConsumed with seconds: ON inside the timer',
        effectsActiveAtStep(timed, { ...ctx({ heavy: 95.0 }) }).length === 1);
    assert('untilConsumed with seconds: OFF once the timer runs out unconsumed',
        effectsActiveAtStep(timed, ctx({ heavy: 85.0 })).length === 0);
    const self = [{ effect: { ...eff, window: { ...eff.window, includesTriggerCast: true } }, key: 'S1.0' }];
    assert('untilConsumed with includesTriggerCast: ON for the triggering cast itself',
        effectsActiveAtStep(self, { ...ctx({}), stepKey: 'heavy', stepTypes: ['heavy'] }).length === 1);
    assert('untilConsumed without includesTriggerCast: OFF on the triggering cast',
        effectsActiveAtStep(unlocked, { ...ctx({}), stepKey: 'heavy', stepTypes: ['heavy'] }).length === 0);
}

// ── Live: Denia S6 window + stance/state windows with consumers ──────────────
{
    const denia = d.resonators.find(r => r.id === 1211);
    let b = setChain(createBuild(denia), 6);
    b = { ...b, rotation: refs['1211'].rotation.slice() };
    const sim = simulateRotation({
        build: b, dataset: d,
        target: { level: 90, atkLv: 90, resistances: { 1: 0.1, 2: 0.1, 3: 0.1, 4: 0.1, 5: 0.1, 6: 0.1 } },
    });

    assert('sim result exposes effectWindows', Array.isArray(sim.effectWindows));
    assert('sim result exposes stateWindows', Array.isArray(sim.stateWindows));

    const s6 = sim.effectWindows.find(w => w.key === 'S6.0');
    assert('Denia S6 Entropy Shift effect has a window', !!s6);
    assert('Denia S6 window opens at her first Liberation (step 4)', s6?.startStep === 3);
    assert('Denia S6 window spans both Entropy Shift variants to rotation end',
        s6?.endStep === b.rotation.length - 1 && s6?.endReason === 'rotation end');

    const stag = sim.stateWindows.find(w => w.name === 'stagecraft form' && w.startStep === 0);
    assert('Denia opens in Stagecraft Form', !!stag);
    assert('Stagecraft Form consumed by her Stagecraft Liberation',
        stag?.endReason === 'consumed' && stag?.consumedBy === 'liberation_final_act_stagecraft_form');

    const brk = sim.stateWindows.find(w => w.name === 'breakdown form');
    assert('Breakdown Form window opens at the Stagecraft Liberation', brk?.startStep === 3);
    assert('Breakdown Form consumed by the Breakdown Liberation',
        brk?.endReason === 'consumed' && brk?.consumedBy === 'liberation_final_act_breakdown_form');

    const esB = sim.stateWindows.find(w => w.name === 'entropy shift: breakdown form');
    assert('Entropy Shift (Breakdown) removed when the opposite Shift is obtained',
        esB?.endReason === 'consumed');

    // Both ends named. The strip sits on a TIME axis while the rotation rail is
    // laid out by label width, so a reader who infers the entering step from the
    // picture reliably picks the wrong cast — the window has to say it.
    assert('Breakdown Form names the cast that entered it',
        brk?.enteredBy === 'liberation_final_act_stagecraft_form');
    assert('a stance on from step 0 names no entering cast', stag?.enteredBy === null);
}

// ── Live: curated triggers put each effect on exactly the casts the kit names (#31) ──
{
    const target = { level: 90, atkLv: 90, resistances: { 1: 0.1, 2: 0.1, 3: 0.1, 4: 0.1, 5: 0.1, 6: 0.1 } };
    // The steps of `rotation` during which the effect in `slot` is on.
    const stepsOn = (resonatorId, chain, slot, rotation, equip = build => build) => {
        const resonator = d.resonators.find(entry => entry.id === resonatorId);
        const build = equip({ ...setChain(createBuild(resonator), chain), rotation });
        const sim = simulateRotation({ build, dataset: d, target });
        return sim.effectWindows.filter(effectWindow => effectWindow.key === slot)
            .flatMap(({ startStep, endStep }) => rotation.map((_, i) => i).filter(i => i >= startStep && i <= endStep)).join(',');
    };
    const onSteps = (name, expected, ...args) => {
        const actual = stepsOn(...args);
        assert(`${name}: expected steps [${expected}], got [${actual}]`, actual === expected);
    };

    onSteps('Changli: only the first Flaming Sacrifice after the Liberation has Fiery Feather', '1',
        1205, 0, 'SK0.0', ['liberation', 'forte_heavy_flaming_sacrifice', 'forte_heavy_flaming_sacrifice']);
    onSteps('Iuno: Lunar Cycle runs from the Liberation until Absolute Fullness', '1,2',
        1410, 1, 'S1.0', ['intro', 'liberation', 'forte_heavy_flux_moonbow', 'forte_heavy_absolute_fullness']);
    onSteps('Xuanling: Streaming Storm covers its own Heavy to Havoc in Bloom 3', '1,2,3,4,5',
        1610, 0, 'SK0.1', ['basic_feather_sword_stance_4', 'forte_heavy_feather_sword_stance',
            'forte_heavy_feather_sword_stance_feather_fall', 'forte_basic_havoc_in_bloom_1',
            'forte_basic_havoc_in_bloom_2', 'forte_basic_havoc_in_bloom_3', 'forte_basic_havoc_in_bloom_1']);
    const anyEcho = d.echoes.find(echo => echo.activeSkill?.energyGain > 0);
    onSteps('Phrolova S4: her own Echo Skill cast fires the trigger', '1',
        1608, 4, 'S4.0', ['__echo__', 'basic_1'],
        build => ({ ...build, echoes: [{ ...build.echoes?.[0], id: anyEcho.id }, ...(build.echoes ?? []).slice(1)] }));
    onSteps('Phrolova S4: an __echo__ step with no echo equipped casts nothing', '',
        1608, 4, 'S4.0', ['__echo__', 'basic_1'], build => ({ ...build, echoes: [] }));
    onSteps('Jiyan: Windqueller pays while Qingloong Mode is on', '1,2',
        1404, 0, 'SK0.0', ['skill', 'forte_heavy_emerald_storm_finale_damage', 'skill']);
    onSteps('Lumi: Red Light runs from Pounce until Rebound', '1,2',
        1504, 0, 'IH0.0', ['basic_1', 'skill_pounce', 'basic_1', 'skill_rebound', 'basic_1']);
    onSteps("Ciaccona S2: only the casts of Singer's Triple Cadenza", '1',
        1407, 2, 'S2.0', ['basic_1', 'liberation_symphonic_poem_tonic', 'basic_1']);
    onSteps('Chisa S1: the casts after the one that inflicts Unseen Snare', '2',
        1508, 1, 'S1.0', ['basic_1', 'skill_eye_of_unraveling', 'basic_1']);

    // "Casting A or B": each named cast opens the buff, and no other cast does (#172).
    onSteps('Jinhsi S4: Illuminous Epiphany opens it, a plain Resonance Skill does not', '2',
        1304, 4, 'S4.0', ['skill', 'forte_heavy_illuminous_epiphany_solar_flare', 'basic_1']);
    onSteps('Jinhsi S4: the Liberation opens it', '1', 1304, 4, 'S4.0', ['liberation', 'basic_1']);
    onSteps('Roccia inherent: her Resonance Skill opens it', '1', 1606, 0, 'IH0.0', ['skill', 'basic_1']);
    onSteps('Camellya S4: the Intro opens it, a Basic does not', '2', 1603, 4, 'S4.0', ['basic_1', 'intro', 'basic_1']);
    onSteps('Danjin: +20% to marked targets for 12 s after Crimson Erosion 2', '2,3',
        1602, 2, 'SK0.0', ['basic_1', 'skill_crimson_erosion_2', 'basic_1', 'basic_2']);
    onSteps('Danjin S2: her second +20% runs beside it', '2,3',
        1602, 2, 'S2.0', ['basic_1', 'skill_crimson_erosion_2', 'basic_1', 'basic_2']);
    onSteps('Xiangli Yao S2: the Liberation opens it', '1', 1305, 2, 'S2.0', ['liberation_cogitation_model', 'basic_1']);
}

// ── Live: a gauge-gated multiplier pays on exactly the casts that hold the gauge (#162, #167) ──
{
    const target = { level: 90, atkLv: 90, resistances: {} };
    const damageOf = (resonatorId, chain, rotation) => {
        const resonator = d.resonators.find(entry => entry.id === resonatorId);
        return simulateRotation({ build: { ...setChain(createBuild(resonator), chain), rotation }, dataset: d, target })
            .steps.map(step => step.stepDamage);
    };
    // How much each cast of `skillKey` deals, relative to that cast without the gauge (`plain`).
    const ratios = (resonatorId, chain, skillKey, plain, rotation) => {
        const base = damageOf(resonatorId, chain, plain)[plain.indexOf(skillKey)];
        return damageOf(resonatorId, chain, rotation).filter((_, i) => rotation[i] === skillKey)
            .map(damage => (damage / base).toFixed(1)).join(',');
    };
    const pays = (name, expected, ...args) => {
        const actual = ratios(...args);
        assert(`${name}: expected [${expected}], got [${actual}]`, actual === expected);
    };
    const MULTI = 'heavy_multithreading', NETRUNNER = 'liberation_netrunner_override';
    const waits = ['basic_1', 'basic_2', 'basic_3', 'basic_4', 'basic_1', 'basic_2', 'basic_3', 'basic_4'];
    // The 8 s +65% of Deadlock runs out during the waits, so only [SQL] is left to compare.
    pays('Lucy: one Deadlock pays one Multi-threading', '3.7,1.0', 1511, 0, MULTI, [MULTI], ['skill_deadlock', ...waits, MULTI, MULTI]);
    pays('Lucy: a Deadlock inside Algorithm Compaction grants no [SQL]', '3.7,1.0', 1511, 0, MULTI, [MULTI],
        ['skill_deadlock', ...waits, MULTI, 'skill_deadlock', ...waits, MULTI]);
    pays('Lucy: leaving Algorithm Compaction removes [SQL]', '1.0', 1511, 0, MULTI, [MULTI],
        ['skill_deadlock', NETRUNNER, ...waits, MULTI]);
    pays('Lucy S2: the increase is 560%', '6.6', 1511, 2, MULTI, [MULTI], ['skill_deadlock', ...waits, MULTI]);

    const [RING, BREACH, GLARE] = ['ring', 'breach', 'glare'].map(form => `skill_aureole_of_execution_${form}`);
    const GAVEL = 'forte_heavy_gavel_of_earthshaker';
    pays('Luuk: the Intro fills Ichor Flow, and three Aureoles empty it', '2.1,1.0', 1510, 0, RING, [RING], ['intro', RING, BREACH, GLARE, RING]);
    pays('Luuk: a Glare in Aureate Judge pays the next Gavel only', '2.1,1.0', 1510, 0, GAVEL, [GAVEL], ['intro', RING, BREACH, GLARE, GAVEL, GAVEL]);
    pays('Luuk: a Glare outside Aureate Judge pays no Gavel', '1.0', 1510, 0, GAVEL, [GAVEL], [GLARE, GAVEL]);
    pays('Luuk S3: +136% joins the +110%', '3.5', 1510, 3, RING, [RING], ['intro', RING]);

    // 1.63 x the Crit. DMG her S2 adds from the same Liberation.
    const LAW = 'forte_heavy_law_of_reigns', COGITATION = 'liberation_cogitation_model';
    pays('Xiangli Yao S3: a Liberation pays five Resonance Skill casts, and none before it', '1.0,1.7,1.7,1.7,1.7,1.7,1.0', 1305, 3, LAW, [LAW],
        [LAW, COGITATION, LAW, LAW, LAW, LAW, LAW, LAW]);
    pays('Aalto: the Gate of Quandary pays his bullets for 10 s, and not the cast before it', '1.0,1.1,1.0', 1403, 0, 'basic_5', ['basic_5'],
        ['basic_5', 'liberation', 'basic_5', ...waits, ...waits, ...waits, 'basic_5']);
}

// ── A state window names its entering cast, not just its closer ──────────────
{
    const aemeath = d.resonators.find(r => r.id === 1210);
    const build = { ...setChain(createBuild(aemeath), 6), rotation: refs['1210'].rotation.slice() };
    const sim = simulateRotation({
        build, dataset: d, target: { level: 90, atkLv: 90, resistances: {} },
    });
    const stardust = sim.stateWindows.find(w => w.name === 'stardust resonance');
    // Both of her states are entered by the same Liberation: Stardust Resonance
    // (the Duet empowerment) and Instant Response (the Heavy Attack window).
    assert('both of her states are on the timeline', sim.stateWindows.length === 2);
    assert('...entered by the Liberation the kit names',
        stardust?.enteredBy === 'liberation_heavenfall_edict_overdrive');
    assert('...at that Liberation\'s own step, not a later one',
        build.rotation[stardust.startStep] === 'liberation_heavenfall_edict_overdrive');
}

// ── Windows survive echo steps (no artificial break across __echo__) ────────
{
    // Carlotta: Twilight Tango persists; her reference rotation ends in
    // __echo__ — a persist-window effect gated on liberation must span it.
    const carlotta = d.resonators.find(r => r.id === 1107);
    let b = setChain(createBuild(carlotta), 6);
    b = { ...b, rotation: ['skill', 'liberation', '__echo__', 'liberation_death_knell'] };
    const sim = simulateRotation({
        build: b, dataset: d,
        target: { level: 90, atkLv: 90, resistances: { 1: 0.1, 2: 0.1, 3: 0.1, 4: 0.1, 5: 0.1, 6: 0.1 } },
    });
    for (const w of sim.effectWindows) {
        // No window may END exactly at the echo step with the same effect
        // re-opening right after — that's the artificial break this guards.
        const reopened = sim.effectWindows.some(w2 => w2 !== w && w2.key === w.key && w2.startStep === w.endStep + 2);
        assert(`no artificial break across the echo step (${w.key})`, !(w.endStep === 1 && reopened));
    }
    passed++; // structure exercised without throwing
}

// ── castMatch cast-triggers are MECHANICAL, not damage-type (2026-07-15) ─────
// A cast-trigger for "casting a Resonance Liberation" must fire on the actual
// Liberation CAST — not on a Basic Attack that merely deals Liberation-TYPE
// damage. Chisa is the exact case: her Basic "Death Snip" is skillType basic /
// formulaType liberation, and her inherent "All Ends Here" grants a Havoc buff
// for 12s on casting her Liberation. Before the fix, the liberation-typed Basic
// falsely satisfied that trigger, turning the buff on ~2 steps too early.
{
    const chisa = d.resonators.find(r => r.id === 1508);
    // Death Snip (liberation-typed Basic) BEFORE the real Liberation.
    const b = { ...createBuild(chisa), rotation: ['basic_death_snip', 'liberation', 'skill_serrated_loop'] };
    const sim = simulateRotation({
        build: b, dataset: d,
        target: { level: 90, atkLv: 90, resistances: { 1: 0.1, 2: 0.1, 3: 0.1, 4: 0.1, 5: 0.1, 6: 0.1 } },
    });
    const havocOn = (i) => (sim.steps[i]?.activeBuffNames ?? []).some(n => /Casting Intro Skill|Havoc DMG Bonus/i.test(n));
    const libIdx = sim.steps.findIndex(s => s.skillType === 'liberation');
    assert('Chisa test rotation resolves (has a liberation step)', libIdx >= 0);
    assert('liberation-typed Basic does NOT fire the "cast Liberation" trigger (buff OFF before the Liberation)',
        !havocOn(0) && !havocOn(libIdx));
    assert('the buff turns on only AFTER the Liberation is actually cast',
        havocOn(libIdx + 1) === true);
}

console.log(`\neffect-windows: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
