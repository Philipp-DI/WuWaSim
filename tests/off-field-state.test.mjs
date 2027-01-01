/**
 * Tests for P10-2: off-field state gating (requiresState in OffFieldAction).
 *
 *   node test/off-field-state.test.mjs
 *
 * Covers:
 *   - computeOffFieldContribution skips an action when requiresState is set
 *     but the state is absent from memberStates
 *   - computeOffFieldContribution includes an action when the state IS present
 *   - no state check when memberStates is null (backward compat)
 *   - Phrolova Maestro / Ciaccona Recital state defs in STATE_DEFS
 *   - full pipeline: stateTimeline → memberStates → computeOffFieldContribution
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { computeOffFieldContribution, computeOffFieldDamage, fieldHitTimes, OUTRO_SWAP } from '../src/core/off-field.js';
import { computeDamage } from '../src/core/formula.js';
import { computeStateTimeline } from '../src/core/rotation-state.js';
import { stateDefsForResonator } from '../src/core/rotation-rules.js';
import { simulateRotation } from '../src/core/sim.js';
import { createBuild } from '../src/core/build.js';
import { applyPatch } from '../src/data/loader.js';

const ls = new Map();
globalThis.localStorage = { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v), removeItem: k => ls.delete(k) };

const __dirname = dirname(fileURLToPath(import.meta.url));
const d = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));
// Apply patch.json offFieldActions manually (tests bypass loader.js)
const patch = JSON.parse(readFileSync(resolve(__dirname, '../data/patch.json'), 'utf8'));
for (const pr of patch.resonators ?? []) {
    if (!pr.offFieldActions) continue;
    const r = d.resonators.find(x => x.id === pr.id);
    if (r) r.offFieldActions = pr.offFieldActions;
}

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

// Minimal stats fixture — just what computeDamage needs.
const STATS = { atk: 2000, critRate: 0.05, critDmg: 1.5, level: 90, def: 1000 };
const TARGET = { level: 90, atkLv: 90, resistances: {} };

// Synthetic OffFieldAction with requiresState
const GATED_ACTION = {
    type: 'turret', trigger: 'liberation', element: 4, scaling: 'atk',
    multiplier: 1.0, hitsPerCast: null, cooldown: 5.0, duration: null,
    requiresState: 'mystate',
    note: 'test gated action',
};

// Synthetic build/dataset wrappers
function syntheticDataset(action) {
    return {
        resonators: [{ id: 9999, offFieldActions: [action] }],
        autoSkillMap: {},
    };
}
const synBuild = { resonatorId: 9999, rotation: [] };

// ── requiresState: missing memberStates → null → no gate (backward compat) ──
{
    const { totalDamage } = computeOffFieldContribution({
        build: synBuild, dataset: syntheticDataset(GATED_ACTION),
        stats: STATS, windowSeconds: 15, target: TARGET,
        computeDamage, memberStates: null,
    });
    assert('no gate when memberStates is null', totalDamage > 0);
}

// ── requiresState: empty memberStates → action skipped ───────────────────────
{
    const { totalDamage } = computeOffFieldContribution({
        build: synBuild, dataset: syntheticDataset(GATED_ACTION),
        stats: STATS, windowSeconds: 15, target: TARGET,
        computeDamage, memberStates: new Set(),
    });
    assert('action skipped when state absent from memberStates', totalDamage === 0);
}

// ── requiresState: matching state → action runs ──────────────────────────────
{
    const { totalDamage } = computeOffFieldContribution({
        build: synBuild, dataset: syntheticDataset(GATED_ACTION),
        stats: STATS, windowSeconds: 15, target: TARGET,
        computeDamage, memberStates: new Set(['mystate']),
    });
    assert('action runs when state present in memberStates', totalDamage > 0);
}

// ── requiresState: fuzzy match (substring) ───────────────────────────────────
{
    const action = { ...GATED_ACTION, requiresState: 'maestro' };
    const states = new Set(['maestro state full name']);
    const { totalDamage } = computeOffFieldContribution({
        build: synBuild, dataset: syntheticDataset(action),
        stats: STATS, windowSeconds: 15, target: TARGET,
        computeDamage, memberStates: states,
    });
    assert('fuzzy match: "maestro" matches "maestro state full name"', totalDamage > 0);
}

// ── action WITHOUT requiresState always runs regardless of memberStates ──────
{
    const ungated = { ...GATED_ACTION, requiresState: undefined };
    const { totalDamage } = computeOffFieldContribution({
        build: synBuild, dataset: syntheticDataset(ungated),
        stats: STATS, windowSeconds: 15, target: TARGET,
        computeDamage, memberStates: new Set(),   // empty, but no gate
    });
    assert('no-requiresState action unaffected by empty memberStates', totalDamage > 0);
}

// ── each hit meets the amplify live when it lands (#147) ─────────────────────
{
    const priced = (action, amplifyAt) => computeOffFieldDamage({ action, stats: STATS, windowSeconds: 12.5, target: TARGET, computeDamage, amplifyAt });
    const turret = { ...GATED_ACTION, cooldown: 4 };
    const plain = priced(turret), hit = plain.damage / 3;
    assert('a turret lands one hit per interval from the window\'s start', plain.landings.map(({ offset }) => offset).join() === '0,4,8');
    assert('a grant that runs out mid-window stops paying mid-window',
        Math.abs(priced(turret, offset => (offset < 5 ? 0.5 : 0)).damage - hit * 4) < 1e-6);
    assert('an amplify scoped to another element pays nothing',
        priced(turret, (_, { element }) => (element === 1 ? 0.5 : 0)).damage === plain.damage);
    const coordinated = priced({ ...turret, type: 'coordinated' });
    assert('a part of a hit keeps its share', Math.abs(coordinated.damage - hit * 3.125) < 1e-6 && coordinated.landings.at(-1).share === 0.125);
}

// ── STATE_DEFS: Phrolova Maestro activates on liberation ─────────────────────
{
    const phrolova = d.resonators.find(r => r.name === 'Phrolova');
    const map = d.autoSkillMap[phrolova.id] ?? {};
    const libKey = Object.keys(map).find(k => (map[k].skillType ?? '') === 'liberation');

    if (libKey) {
        const tlNo  = computeStateTimeline([], map, stateDefsForResonator(phrolova.id));
        const tlYes = computeStateTimeline([libKey], map, stateDefsForResonator(phrolova.id));
        const anyYes = tlYes.activeAt.some(s => s.size > 0);
        assert('Phrolova Maestro inactive with no liberation', tlNo.activeAt.every(s => s.size === 0));
        assert('Phrolova Maestro active when liberation cast', anyYes);
    } else { passed += 2; }
}

// ── STATE_DEFS: Ciaccona Recital activates on liberation key ─────────────────
{
    const ciaccona = d.resonators.find(r => r.name === 'Ciaccona');
    const map = d.autoSkillMap[ciaccona.id] ?? {};
    const libKey = 'liberation_improvised_symphonic_poem_skill';

    if (libKey in map) {
        const tlNo  = computeStateTimeline([], map, stateDefsForResonator(ciaccona.id));
        const tlYes = computeStateTimeline([libKey], map, stateDefsForResonator(ciaccona.id));
        const anyYes = tlYes.activeAt.some(s => s.size > 0);
        assert('Ciaccona Recital inactive without liberation', tlNo.activeAt.every(s => s.size === 0));
        assert('Ciaccona Recital active after liberation_improvised_symphonic_poem_skill', anyYes);
    } else { passed += 2; }
}

// ── Full pipeline: Phrolova liberation rotation → memberStates → off-field ───
{
    const phrolova = d.resonators.find(r => r.name === 'Phrolova');
    if (phrolova?.offFieldActions?.length) {
        const map = d.autoSkillMap[phrolova.id] ?? {};
        const libKey = Object.keys(map).find(k => (map[k].skillType ?? '') === 'liberation');
        const defs = stateDefsForResonator(phrolova.id);

        // No liberation in rotation → Maestro never active → 0 off-field dmg
        const tlNo = computeStateTimeline([], map, defs);
        const statesNo = new Set();
        for (const s of tlNo.activeAt) for (const x of s) statesNo.add(x);
        const { totalDamage: dmgNo } = computeOffFieldContribution({
            build: { resonatorId: phrolova.id, rotation: [] },
            dataset: d, stats: STATS, windowSeconds: 20, target: TARGET,
            computeDamage, memberStates: statesNo,
        });
        assert('Phrolova off-field = 0 when Maestro not active', dmgNo === 0);

        // With liberation → Maestro active → off-field damage > 0
        if (libKey) {
            const tlYes = computeStateTimeline([libKey], map, defs);
            const statesYes = new Set();
            for (const s of tlYes.activeAt) for (const x of s) statesYes.add(x);
            const { totalDamage: dmgYes } = computeOffFieldContribution({
                build: { resonatorId: phrolova.id, rotation: [libKey] },
                dataset: d, stats: STATS, windowSeconds: 20, target: TARGET,
                computeDamage, memberStates: statesYes,
            });
            assert('Phrolova off-field > 0 when Maestro active', dmgYes > 0);
        } else { passed++; }
    } else { passed += 3; }
}

// ── A FIELD is timed from the cast that spawns it (#21) ─────────────────────
// Denia's Erosion Field (bullets 1211990001 / S4 1211990002): it spawns 2.41s
// into Final Act: Breakdown Form, hits 0.2s after spawning and then every 4s,
// 8 times (S4: every 3s, 10 times). A recast destroys the live field at the
// recast's start, which fires one extra hit.
{
    const denia = (patch.resonators ?? []).find(entry => entry.id === 1211);
    const field = denia?.fieldSummons?.[0];
    assert('Denia carries the Erosion Field as a field summon, not a window-spread turret',
        field?.skillKey === 'forte_heavy_erosion_field_dmg_per_tick'
        && !(denia.offFieldActions ?? []).some(action => action.skillKey === field.skillKey));
    if (field) {
        const near = (got, want) => got.length === want.length && got.every((value, i) => Math.abs(value - want[i]) < 1e-9);
        const spawnAt = start => ({ skillKey: field.spawnKey, startTime: start });
        const one = fieldHitTimes([spawnAt(10)], field, 0);
        assert('S0: 8 hits from 2.41 + 0.2s after the cast, every 4s',
            near(one.map(hit => hit.time), [0, 1, 2, 3, 4, 5, 6, 7].map(k => 10 + 2.4103 + 0.2 + 4 * k)));
        assert('S4: 10 hits every 3s',
            near(fieldHitTimes([spawnAt(10)], field, 4).map(hit => hit.time),
                Array.from({ length: 10 }, (_, k) => 10 + 2.4103 + 0.2 + 3 * k)));
        const recast = fieldHitTimes([spawnAt(0), spawnAt(9)], field, 0);
        assert('a recast cuts the old field at its start and fires one extra hit there',
            near(recast.map(hit => hit.time), [2.6103, 6.6103, 9, ...[0, 1, 2, 3, 4, 5, 6, 7].map(k => 9 + 2.6103 + 4 * k)])
            && recast[2].recast === true);
        assert('a recast after the field expired fires no extra hit',
            fieldHitTimes([spawnAt(0), spawnAt(40)], field, 0).length === 16);
        const frozenCast = { ...spawnAt(10), endTime: 10, realStartTime: 30, realEndTime: 30 + field.spawnDelay };
        assert('a field spawned inside its cast\'s freeze counts no frozen seconds (#169)',
            near([fieldHitTimes([frozenCast], field, 0)[0].time], [10 + field.firstHit]));
        assert('no hold recorded for a cast: its freeze stops the field to the end',
            near(fieldHitTimes([spawnAt(10)], field, 0, [], [spawnAt(10), { startTime: 15, endTime: 15, realStartTime: 15, realEndTime: 18 }]).map(hit => hit.time),
                one.map(hit => hit.time)));
        assert('other casts spawn nothing', fieldHitTimes([{ skillKey: 'basic_1', startTime: 0 }], field, 0).length === 0);
    }
}

// ── Solo, the field her own casts spawn still lands (#139) ─────────────────
// The game spawns it whether or not she swaps out. Three Breakdown strings after
// Final Act: Breakdown Form leave room for several hits before the rotation ends.
{
    const dataset = applyPatch(JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8')), patch);
    const denia = dataset.resonators.find(entry => entry.id === 1211);
    const field = denia.fieldSummons[0];
    const strings = Array(3).fill([1, 2, 3, 4].map(i => `basic_breakdown_form_${i}`)).flat();
    const run = (rotation, options = {}) => simulateRotation({ dataset, target: TARGET, ...options,
        build: { ...createBuild(denia), chain: 6, resonanceMode: 'fusion_burst', rotation, rotationMeta: rotation.map(() => ({})) } });
    const solo = run([field.spawnKey, ...strings]);
    const end = solo.steps.at(-1).gameEndTime;
    const casts = solo.steps.map(step => ({ skillKey: step.skillKey, startTime: step.gameStartTime, endTime: step.gameEndTime,
        realStartTime: step.startTime, realEndTime: step.endTime, bulletHold: 0 }));
    const due = fieldHitTimes(casts, field, 6).filter(hit => hit.time < end);
    assert(`solo Erosion Field: one priced hit per hit due before the end (${due.length} due, got ${solo.fieldSteps?.length})`,
        due.length > 1 && solo.fieldSteps?.length === due.length
        && solo.fieldSteps.every((step, i) => step.stepDamage > 0 && Math.abs(step.gameStartTime - due[i].time) < 1e-9));
    assert('the solo total counts the field once, apart from the casts',
        solo.totals.fieldDamage > 0 && Math.abs(solo.totals.damage
            - solo.totals.skillDamage - solo.totals.fieldDamage - solo.totals.statusDamage) < 1e-6);
    const appliedBy = result => result.statusDamage.stackTimelines.find(lane => lane.status === 'fusion_burst')?.applications ?? 0;
    const noField = applyPatch(dataset, { resonators: [{ id: 1211, fieldSummons: [] }] });
    assert(`each field hit applies Fusion Burst (${appliedBy(solo)})`,
        appliedBy(solo) > appliedBy(run([field.spawnKey, ...strings], { dataset: noField })));
    assert('inside a team the field stays team-sim\'s: a segment prices none',
        run([field.spawnKey, ...strings], { sharedEnemy: true }).fieldSteps.length === 0);
}

// ── Outro fields: Encore's Thermal Field and Rebecca's turret (#92) ─────────
// Both are spawned by the Outro swap itself (spawnKey OUTRO_SWAP), never by a
// step. Encore: bullet 1203601005 lives 6s and spawns its damaging child
// 1203601006 at 0s, then every 1.5s; the child due at 6.0s falls on the
// bullet's death frame and never spawns, so 4 ticks. Rebecca: the turret
// entity 13080009 plays AM_Burst01_Sp, 70 shots of 13080009001 every 0.2s from
// 0.2s; Lucy's Intro while it stands switches it to AM_Burst01_Sp02, 21 shots
// of 13080009002 every 0.2s from 0s, and it leaves after 4s.
{
    const fieldOf = id => (patch.resonators ?? []).find(entry => entry.id === id)?.fieldSummons?.[0];
    const near = (got, want) => got.length === want.length && got.every((value, i) => Math.abs(value - want[i]) < 1e-6);
    const swapAt = start => ({ skillKey: OUTRO_SWAP, startTime: start });

    const encore = fieldOf(1203);
    assert('Encore\'s Thermal Field is an Outro field on its own tick row',
        encore?.spawnKey === OUTRO_SWAP && d.autoSkillMap['1203']?.[encore.skillKey]?.formulaType === 'outro');
    if (encore) {
        assert('Thermal Field: 4 ticks at 0, 1.5, 3 and 4.5s after the swap',
            near(fieldHitTimes([swapAt(20)], encore, 0).map(hit => hit.time), [20, 21.5, 23, 24.5]));
        assert('a step spawns no Thermal Field', fieldHitTimes([{ skillKey: encore.skillKey, startTime: 0 }], encore, 0).length === 0);
    }

    const rebecca = fieldOf(1308);
    assert('Rebecca\'s turret is an Outro field with a Lucy overload row',
        rebecca?.spawnKey === OUTRO_SWAP && d.autoSkillMap['1308']?.[rebecca.skillKey]
        && d.autoSkillMap['1308']?.[rebecca.overload?.skillKey]);
    if (rebecca) {
        const plain = fieldHitTimes([swapAt(10)], rebecca, 0);
        assert(`turret: 70 shots every 0.2s from 0.2s (got ${plain.length})`,
            near(plain.map(hit => hit.time), Array.from({ length: 70 }, (_, k) => 10.2 + 0.2 * k))
            && plain.every(hit => (hit.skillKey ?? rebecca.skillKey) === rebecca.skillKey));
        const lucyAtSwap = fieldHitTimes([swapAt(10)], rebecca, 0, [swapAt(10)]);
        assert('Lucy\'s Intro at the swap: 21 overload shots every 0.2s from 0s, nothing else',
            near(lucyAtSwap.map(hit => hit.time), Array.from({ length: 21 }, (_, k) => 10 + 0.2 * k))
            && lucyAtSwap.every(hit => hit.skillKey === rebecca.overload.skillKey));
        const lucyLater = fieldHitTimes([swapAt(10)], rebecca, 0, [swapAt(15.1)]);
        assert('Lucy\'s Intro mid-turret: the shots before it, then 21 overload shots',
            near(lucyLater.map(hit => hit.time), [...Array.from({ length: 25 }, (_, k) => 10.2 + 0.2 * k),
                ...Array.from({ length: 21 }, (_, k) => 15.1 + 0.2 * k)])
            && lucyLater.filter(hit => hit.skillKey === rebecca.overload.skillKey).length === 21);
        // #174: a hold stops everyone's bullets but the caster's own, on its own window.
        const castAt = (startTime, gameTime, realTime, bulletHold) => ({ skillKey: 'liberation', startTime, endTime: startTime + gameTime,
            realStartTime: startTime, realEndTime: startTime + realTime, bulletHold });
        const turretOver = casts => fieldHitTimes([swapAt(10)], rebecca, 0, [], casts).map(hit => hit.time);
        const early = turretOver([castAt(12.1, 0, 3, 2)]);
        assert('a hold that ends 1s before the clock restarts lets 5 shots land inside the freeze',
            early.length === 70 && early.filter(time => time === 12.1).length === 5 && Math.abs(early.at(-1) - 23) < 1e-6);
        const late = turretOver([castAt(12, 1.5, 1.5, 1)]);
        assert('a hold while the clock runs delays the turret by its length',
            Math.abs(late.at(-1) - 25) < 1e-6 && !late.some(time => time > 12.001 && time < 13));
        assert('a field spawned inside a hold is not stopped by it',
            near(turretOver([castAt(10, 1.5, 1.5, 1)]), plain.map(hit => hit.time)));
        assert('Lucy\'s Intro before the turret or after it left changes nothing',
            fieldHitTimes([swapAt(10)], rebecca, 0, [swapAt(5), swapAt(30)]).length === 70);
    }
}

console.log(`\noff-field-state: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
