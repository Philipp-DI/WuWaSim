/**
 * step.cumulativeDamage is the running total of the steps' FINAL stepDamage,
 * i.e. after applyBuffsToSteps has applied the conditional buff windows (#87).
 *
 *   node tests/running-total.test.mjs
 *
 * 1. The #46 measurement: Encore, intro → Flaming Woolies, one external +10 %
 *    amplify window over both steps. The running total after Flaming Woolies is
 *    2,439.51 (the windowed sum), not the pre-window 2,217.73.
 * 2. Every reference rotation, with and without a window: each step's
 *    cumulativeDamage is the running sum of stepDamage, and the last step's is
 *    totals.skillDamage (totals.damage when the rotation dealt no status damage).
 * 3. The steps with no damage data — an unknown key, an Echo step with no echo
 *    equipped, a Tune Break step — follow the same rule.
 */
import { readFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { createBuild } from '../src/core/build.js';
import { simulateRotation, ECHO_STEP_KEY, TUNE_BREAK_STEP_KEY } from '../src/core/sim.js';
import { DEFAULT_TARGET } from '../src/core/target.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataset = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));
const referenceRotations = JSON.parse(readFileSync(resolve(__dirname, '../data/reference-rotations.json'), 'utf8'));

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

const close = (actual, expected) => Math.abs(actual - expected) <= 1e-6 * Math.max(1, Math.abs(expected));

// Shaped like the Bell-Borne Geochelone aura computeBuffWindows emits, and
// long enough to cover any reference rotation.
const AMPLIFY_WINDOW = {
    start: 0, end: 1e6, bonusPct: 0.1, bonusKind: 'amplify',
    element: null, dmgType: null, stacks: 1, external: true, label: 'Test +10% amplify',
};

function assertRunningTotal(name, sim) {
    let running = 0;
    const firstBad = sim.steps.find(step => {
        running += step.stepDamage;
        return !close(step.cumulativeDamage, running);
    });
    assert(`${name}: every step's cumulativeDamage is the running sum of stepDamage`
        + (firstBad ? ` (step ${firstBad.index} ${firstBad.skillKey}: ${firstBad.cumulativeDamage} vs ${running})` : ''),
    !firstBad);
    const last = sim.steps.at(-1)?.cumulativeDamage ?? 0;
    assert(`${name}: last step's cumulativeDamage is totals.skillDamage`, close(last, sim.totals.skillDamage));
    if (sim.totals.statusDamage === 0) {
        assert(`${name}: no status damage, so the last step's cumulativeDamage is totals.damage`,
            close(last, sim.totals.damage));
    }
}

// ── 1. The #46 measurement ────────────────────────────────────────────────────
{
    const encore = dataset.resonators.find(resonator => resonator.id === 1203);
    const build = { ...createBuild(encore), rotation: ['intro', 'skill_flaming_woolies_damage'] };
    const sim = simulateRotation({
        build, dataset, target: { level: 90, atkLv: 90, resistances: {} },
        externalBuffWindows: [AMPLIFY_WINDOW],
    });
    const woolies = sim.steps[1];
    assert('Encore Flaming Woolies is buffed by the window', woolies?.buffed === true);
    assert(`Encore Flaming Woolies running total is 2,439.51 (got ${woolies?.cumulativeDamage?.toFixed(2)})`,
        Math.abs((woolies?.cumulativeDamage ?? 0) - 2439.51) < 0.005);
    assertRunningTotal('Encore intro → Flaming Woolies', sim);
}

// ── 2. Every reference rotation ───────────────────────────────────────────────
for (const [resonatorId, reference] of Object.entries(referenceRotations)) {
    const resonator = dataset.resonators.find(candidate => candidate.id === Number(resonatorId));
    if (!resonator || !Array.isArray(reference.rotation)) continue;
    const build = { ...createBuild(resonator), rotation: reference.rotation.slice() };
    assertRunningTotal(`${resonator.name} reference`, simulateRotation({ build, dataset, target: DEFAULT_TARGET }));
    assertRunningTotal(`${resonator.name} reference + window`,
        simulateRotation({ build, dataset, target: DEFAULT_TARGET, externalBuffWindows: [AMPLIFY_WINDOW] }));
}

// ── 3. Steps with no damage data ──────────────────────────────────────────────
{
    const tuneBreaker = dataset.resonators.find(resonator => resonator.tuneBreak);
    assert('the dataset has a resonator with a Tune Break', !!tuneBreaker);
    const build = {
        ...createBuild(tuneBreaker), echoes: [],
        rotation: ['intro', 'no_such_skill', ECHO_STEP_KEY, TUNE_BREAK_STEP_KEY, 'basic_1'],
    };
    const sim = simulateRotation({ build, dataset, target: DEFAULT_TARGET, externalBuffWindows: [AMPLIFY_WINDOW] });
    assert('the unknown key is a missing step', sim.steps[1]?.missing === true);
    assert('the Echo step has no echo to resolve', sim.steps[2]?.resolved === null);
    assert('the Tune Break step deals damage', sim.steps[3]?.skillType === 'tuneBreak' && sim.steps[3].stepDamage > 0);
    assertRunningTotal(`${tuneBreaker.name} missing-data steps`, sim);
}

console.log(`running-total: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
