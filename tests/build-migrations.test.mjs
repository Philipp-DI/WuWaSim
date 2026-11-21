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
import { EFFECT_SLOT_MOVES, SKILL_KEY_RENAMES } from '../src/core/build-migrations.js';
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
    for (const [oldKey, newKey] of Object.entries(moves)) {
        assert(`${resonator.name} ${oldKey} is a tombstone`, slotEffect(resonator, oldKey)?.tombstone === true);
        const target = slotEffect(resonator, newKey);
        assert(`${resonator.name} ${newKey} is a live effect`, !!target?.stat && !target.tombstone);
        const before = CLAUSE_BEFORE_SHIFT[resonatorId]?.[oldKey];
        assert(`${resonator.name} ${newKey} holds the clause ${oldKey} held ("${before}")`,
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

// ── 4. No generated skill key repeats its skill type (#73) ───────────────────
{
    const DOUBLED = /(?:^|_)(basic|heavy|skill|liberation|intro|outro)_\1(?:_|$)/;
    const doubled = Object.entries(dataset.autoSkillMap).flatMap(([resonatorId, skillMap]) =>
        Object.keys(skillMap).filter(key => DOUBLED.test(key)).map(key => `${resonatorId}.${key}`));
    assert(`no skill key repeats its type (found: ${doubled.slice(0, 5).join(', ') || 'none'})`, doubled.length === 0);
}

// ── 5. Every renamed key: gone everywhere, and its new name is real ──────────
{
    const allKeys = new Set(Object.values(dataset.autoSkillMap).flatMap(Object.keys));
    const missing = Object.values(SKILL_KEY_RENAMES).filter(key => !allKeys.has(key));
    assert(`every new key exists in the dataset (missing: ${missing.join(', ') || 'none'})`, missing.length === 0);
    const oldKey = new RegExp(`(?<![a-z0-9_])(?:${Object.keys(SKILL_KEY_RENAMES).join('|')})(?![a-z0-9_])`);
    for (const file of ['data/wuwa-data.json', 'data/hit-map.json', 'data/reference-rotations.json',
        'data/effect-overrides.json', 'data/timing-overrides.json', 'data/skill-join.json',
        'data/actionable-times.json', 'data/forte-data.json', 'data/buff-facts.json', 'src/core/rotation-rules.js']) {
        const found = oldKey.exec(readFileSync(resolve(__dirname, '..', file), 'utf8'));
        assert(`${file} names no pre-rename skill key (found: ${found?.[0] ?? 'none'})`, !found);
    }
}

// ── 6. A rotation saved with the old keys sims like the new one ──────────────
{
    const toOld = Object.fromEntries(Object.entries(SKILL_KEY_RENAMES).map(([oldKey, newKey]) => [newKey, oldKey]));
    let compared = 0;
    for (const [resonatorId, entry] of Object.entries(referenceRotations)) {
        const steps = (entry.rotation ?? []).filter(step => step !== '__echo__');
        if (!steps.some(step => toOld[step])) continue;
        const resonator = resonatorById(resonatorId);
        const saved = rotation => ({ ...createBuild(resonator), chain: 6, rotation, openerRotation: rotation.slice(0, 2) });
        const fromOld = normalizeBuild(saved(steps.map(step => toOld[step] ?? step)), { dataset });
        const fromNew = normalizeBuild(saved(steps), { dataset });
        assert(`${resonator.name}: old rotation keys load as the new ones`,
            JSON.stringify(fromOld.rotation) === JSON.stringify(steps)
            && JSON.stringify(fromOld.openerRotation) === JSON.stringify(fromNew.openerRotation));
        const total = build => simulateRotation({ build, dataset, target: DEFAULT_TARGET }).totals.damage;
        const oldTotal = total(fromOld), newTotal = total(fromNew);
        assert(`${resonator.name}: same sim total from old keys (${oldTotal} vs ${newTotal})`, oldTotal > 0 && oldTotal === newTotal);
        compared++;
    }
    assert(`reference rotations exercise the rename (${compared} compared)`, compared >= 5);
}

console.log(`build-migrations: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
