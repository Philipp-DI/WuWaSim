/**
 * The effect-slot freeze phase (roadmap step 4, #102).
 *
 *   node tests/effect-freeze.test.mjs
 *
 * 1. A count change after the freeze throws, naming the resonator and the slot.
 * 2. `preprocess.mjs` `main()` and the fingerprint replay share ONE phase
 *    sequence (`runEffectPhases`), so a pass reordered inside it changes the
 *    replay at once and `effect-slot-fingerprint.test.mjs` fails with no regen.
 *    Neither file may call an effect pass directly, which would be a second copy.
 * 3. The dataset's tombstones are exactly the override suppressions, so every
 *    slot after one keeps its key.
 */
import { readFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { assertSlotsUnchanged, freezeEffectSlots, requireFrozenTable } from '../tools/preprocess/effect-freeze.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }
function thrownMessage(action) {
    try { action(); } catch (error) { return error.message; }
    return null;
}

const fixture = () => [{
    id: 9001,
    name: 'Fixture',
    resonanceChain: [{ level: 2, effects: [{ stat: 'critRate' }, { stat: 'atkRatio' }] }],
    inherentSkills: [{ effects: [{ stat: 'critDmg' }] }],
    skillNodeEffects: [{ skillKeys: ['skill'], effects: [{ stat: 'multiplierUp' }] }],
}];

// ── 1. A count change after the freeze throws ────────────────────────────────
{
    const unchanged = freezeEffectSlots(fixture());
    unchanged.resonators[0].resonanceChain[0].effects[0].value = 0.5;   // a field edit is allowed
    assert('a field edit after the freeze passes', thrownMessage(() => assertSlotsUnchanged(unchanged)) === null);

    for (const [label, mutate, slot] of [
        ['a dropped chain effect', resonator => resonator.resonanceChain[0].effects.pop(), 'S2: 2 -> 1'],
        ['an added inherent effect', resonator => resonator.inherentSkills[0].effects.push({ stat: 'x' }), 'IH0: 1 -> 2'],
        ['a removed skill node', resonator => { resonator.skillNodeEffects = []; }, 'SK0: 1 -> absent'],
    ]) {
        const table = freezeEffectSlots(fixture());
        mutate(table.resonators[0]);
        const message = thrownMessage(() => assertSlotsUnchanged(table)) ?? '';
        assert(`${label} throws, naming the resonator and slot (got "${message}")`,
            message.includes('Fixture (9001)') && message.includes(slot));
    }
    assert('a plain array is not a frozen table',
        /FrozenEffectTable/.test(thrownMessage(() => requireFrozenTable(fixture(), 'reader')) ?? ''));
}

// ── 2. main() and the replay share one phase sequence ────────────────────────
{
    const EFFECT_PASSES = ['applyBuffFacts', 'bindSkillScopes', 'applyResonanceModesAndOverrides',
        'markSupersededInherents', 'freezeEffectSlots'];
    for (const file of ['tools/preprocess.mjs', 'tools/effect-slot-pins.mjs']) {
        const source = readFileSync(resolve(ROOT, file), 'utf8');
        const calls = source.match(/\brunEffectPhases\(/g)?.length ?? 0;
        const direct = EFFECT_PASSES.filter(pass => new RegExp(`\\b${pass}\\(`).test(source));
        assert(`${file} calls runEffectPhases exactly once (found ${calls})`, calls === 1);
        assert(`${file} calls no effect pass directly (found: ${direct.join(', ') || 'none'})`, direct.length === 0);
    }
}

// ── 3. The dataset's tombstones are exactly the override suppressions ────────
{
    const dataset = JSON.parse(readFileSync(resolve(ROOT, 'data/wuwa-data.json'), 'utf8'));
    const overrides = JSON.parse(readFileSync(resolve(ROOT, 'data/effect-overrides.json'), 'utf8')).overrides;
    const suppressed = Object.entries(overrides).flatMap(([id, byKey]) =>
        Object.entries(byKey).filter(([, patch]) => patch.suppress).map(([key]) => `${id}.${key}`)).sort();
    const tombstones = [];
    for (const resonator of dataset.resonators) {
        for (const chainNode of resonator.resonanceChain ?? []) (chainNode.effects ?? []).forEach((effect, i) => {
            if (effect.tombstone) tombstones.push(`${resonator.id}.S${chainNode.level}.${i}`);
        });
        (resonator.inherentSkills ?? []).forEach((node, nodeIndex) => (node.effects ?? []).forEach((effect, i) => {
            if (effect.tombstone) tombstones.push(`${resonator.id}.IH${nodeIndex}.${i}`);
        }));
    }
    tombstones.sort();
    assert(`tombstones (${tombstones.join(', ')}) equal the suppressions (${suppressed.join(', ')})`,
        tombstones.join() === suppressed.join());
}

console.log(`effect-freeze: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
