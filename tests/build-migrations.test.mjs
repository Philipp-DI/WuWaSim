/**
 * One-time saved-build key migrations (roadmap step 4, #102).
 *
 *   node tests/build-migrations.test.mjs
 *
 * 1. Every "from" key is dead in the current dataset (an effect-slot key is a
 *    tombstone), and every "to" key addresses a live effect. That is what makes
 *    the migration idempotent without a version stamp.
 * 2. The "to" key holds the clause the old key held before the shift.
 * 3. A build saved with the old keys loads to the same build, and the same sim
 *    totals, as the same build written with the new keys; loading twice changes
 *    nothing.
 */
import { readFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { EFFECT_SLOT_MOVES } from '../src/core/build-migrations.js';
import { createBuild, normalizeBuild } from '../src/core/build.js';
import { simulateRotation } from '../src/core/sim.js';
import { DEFAULT_TARGET } from '../src/core/target.js';
import { effectSlot } from '../tools/effect-overrides.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataset = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));
const referenceRotations = JSON.parse(readFileSync(resolve(__dirname, '../data/reference-rotations.json'), 'utf8'));

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

const resonatorById = id => dataset.resonators.find(resonator => resonator.id === Number(id));
const slotEffect = (resonator, key) => {
    const slot = effectSlot(resonator, key);
    return slot?.effects[slot.index];
};

// The clause each moved slot held before the suppressions became tombstones,
// read from the step-1 persisted pins (tests/fixtures/effect-slot-pins.json at ca524a4).
const CLAUSE_BEFORE_SHIFT = {
    1108: { 'IH0.0': '3 stacks of Snow Rust: When Hiyuki is the active' },
    1210: { 'IH1.1': 'In Resonance Mode - Fusion Burst, when Resonators' },
};

// ── 1 + 2. Dead "from" keys, live "to" keys holding the same clause ──────────
for (const [resonatorId, moves] of Object.entries(EFFECT_SLOT_MOVES)) {
    const resonator = resonatorById(resonatorId);
    for (const [from, to] of Object.entries(moves)) {
        assert(`${resonator.name} ${from} is a tombstone`, slotEffect(resonator, from)?.tombstone === true);
        const target = slotEffect(resonator, to);
        assert(`${resonator.name} ${to} is a live effect`, !!target?.stat && !target.tombstone);
        const before = CLAUSE_BEFORE_SHIFT[resonatorId]?.[from];
        assert(`${resonator.name} ${to} holds the clause ${from} held ("${before}")`,
            !!before && String(target?.condition ?? '').startsWith(before));
    }
}

// ── 3. Old keys load to the new build and the same totals ────────────────────
for (const [resonatorId, moves] of Object.entries(EFFECT_SLOT_MOVES)) {
    const resonator = resonatorById(resonatorId);
    const saved = (effectStacks) => ({
        ...createBuild(resonator),
        chain: 6,
        rotation: referenceRotations[resonatorId].rotation.filter(step => step !== '__echo__'),
        effectStacks,
    });
    const oldKeys = Object.fromEntries(Object.keys(moves).map(key => [key, 2]));
    const newKeys = Object.fromEntries(Object.values(moves).map(key => [key, 2]));
    const fromOld = normalizeBuild(saved(oldKeys), { dataset });
    const fromNew = normalizeBuild(saved(newKeys), { dataset });
    assert(`${resonator.name}: old slot keys load as the new ones`,
        JSON.stringify(fromOld.effectStacks) === JSON.stringify(newKeys));
    assert(`${resonator.name}: loading twice changes nothing`,
        JSON.stringify(normalizeBuild(fromOld, { dataset }).effectStacks) === JSON.stringify(fromOld.effectStacks));
    const total = build => simulateRotation({ build, dataset, target: DEFAULT_TARGET }).totals.damage;
    const oldTotal = total(fromOld), newTotal = total(fromNew);
    assert(`${resonator.name}: same sim total (${oldTotal} vs ${newTotal})`, oldTotal > 0 && oldTotal === newTotal);
}

console.log(`build-migrations: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
