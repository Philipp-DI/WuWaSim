/**
 * The rotation checker holds the gauge levels the sim holds (Roadmap step 17,
 * issue #115; measured in #45).
 *
 * The checker (checkRotation, called by the build editor, team editor,
 * optimizer and benchmark) and the sim must walk every gauge with the same
 * inputs: chain-resolved definitions, start levels, and the step-time / state
 * context that drives a tick. Otherwise a gauge-gated warning and a
 * gauge-scaled buff can disagree about the level at the same step.
 *
 *   node tests/shared-gauge-walk.test.mjs
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { createBuild, setChain } from '../src/core/build.js';
import { checkRotation } from '../src/core/rotation-check.js';
import { simulateRotation } from '../src/core/sim.js';
import { DEFAULT_TARGET } from '../src/core/target.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataset = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));
const references = JSON.parse(readFileSync(resolve(__dirname, '../data/reference-rotations.json'), 'utf8'));

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

const DENIA = 1211;

function buildFor(resonatorId, chain, rotation, resonanceMode) {
    const resonator = dataset.resonators.find(entry => entry.id === resonatorId);
    const build = setChain(createBuild(resonator), chain);
    return { ...build, rotation, resonanceMode: resonanceMode ?? build.resonanceMode };
}

function levelsOf(timeline) {
    return JSON.stringify([...(timeline ?? new Map())].sort());
}

// ── Denia at S3: the case #45 measured (sim 5 Dark Cores, checker 2–3) ───────
{
    const entry = references[String(DENIA)];
    const build = buildFor(DENIA, 3, entry.rotation, entry.resonanceMode);
    const checked = checkRotation({ build, dataset }).resources.get('dark core');
    const simmed = simulateRotation({ build, dataset, target: DEFAULT_TARGET }).resourceLevels.get('dark core');
    assert('Denia S3: the sim opens on 5 Dark Cores', simmed?.[0] === 5);
    assert(`Denia S3: checker Dark Core levels equal the sim's (checker ${JSON.stringify(checked)}, sim ${JSON.stringify(simmed)})`,
        JSON.stringify(checked) === JSON.stringify(simmed));
}

// ── Every reference rotation at S0–S6: same gauge levels at every step ───────
{
    let pairs = 0, gauged = 0;
    for (const [id, entry] of Object.entries(references)) {
        const resonatorId = Number(id);
        if (!dataset.resonators.some(resonator => resonator.id === resonatorId)) continue;
        for (const kind of ['rotation', 'openerRotation']) {
            const rotation = entry[kind];
            if (!Array.isArray(rotation) || rotation.length === 0) continue;
            for (let chain = 0; chain <= 6; chain++) {
                const build = buildFor(resonatorId, chain, rotation, entry.resonanceMode);
                const checked = checkRotation({ build, dataset }).resources;
                const simmed = simulateRotation({ build, dataset, target: DEFAULT_TARGET }).resourceLevels;
                pairs++;
                if (simmed.size) gauged++;
                assert(`${entry.name} ${kind} S${chain}: checker gauge levels equal the sim's`,
                    levelsOf(checked) === levelsOf(simmed));
            }
        }
    }
    assert(`every reference rotation is covered (${pairs} rotation × chain pairs)`, pairs >= 392);
    assert(`some pairs carry a curated gauge (${gauged})`, gauged > 0);
}

console.log(`shared-gauge-walk: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
