/**
 * Tests for the effect-overrides mechanism (docs/history/archive/PRE-P12-DATA-QUALITY.md §3/§5).
 *
 *   node test/effect-overrides.test.mjs
 *
 * Covers:
 *   - effectSlot resolves S/IH keys; null for bad keys
 *   - applyEffectOverrides: surgical field merge, suppress -> tombstone, frozen-table input
 *   - data integrity: every key in the real data/effect-overrides.json
 *     references a real chain/inherent slot in the dataset
 *   - a corrected effect resolves with the overridden values end-to-end
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { effectSlot, applyEffectOverrides } from '../tools/effect-overrides.js';
import { freezeEffectSlots } from '../tools/preprocess/effect-freeze.mjs';

const ls = new Map();
globalThis.localStorage = { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v), removeItem: k => ls.delete(k) };

const { collectActiveEffects } = await import('../src/core/buffs.js');

const __dirname = dirname(fileURLToPath(import.meta.url));
const d = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));
const overridesDoc = JSON.parse(readFileSync(resolve(__dirname, '../data/effect-overrides.json'), 'utf8'));

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

// Build a small synthetic resonators fixture.
function fixture() {
    return [{
        id: 9001,
        resonanceChain: [{ level: 1, effects: [
            { stat: 'critRate', value: 0.1, trigger: { type: 'none' }, window: { type: 'always' } },
            { stat: 'atkRatio', value: 0.2, trigger: { type: 'none' }, window: { type: 'always' } },
        ] }],
        inherentSkills: [{ effects: [
            { stat: 'critDmg', value: 0.3, trigger: { type: 'none' }, window: { type: 'always' } },
        ] }],
        skillNodeEffects: [{ desc: '', skillKeys: ['skill_x'], effects: [
            { stat: 'amplify', value: 0.04, trigger: { type: 'none' }, window: { type: 'always' } },
        ] }],
    }];
}

// ── effectSlot ────────────────────────────────────────────────────────────────
{
    const r = fixture()[0];
    assert('effectSlot resolves chain key', effectSlot(r, 'S1.1')?.effects[1]?.stat === 'atkRatio');
    assert('effectSlot resolves inherent key', effectSlot(r, 'IH0.0')?.effects[0]?.stat === 'critDmg');
    assert('effectSlot resolves skill-node key', effectSlot(r, 'SK0.0')?.effects[0]?.stat === 'amplify');
    assert('effectSlot null for missing skill node', effectSlot(r, 'SK3.0') === null);
    assert('effectSlot null for missing chain level', effectSlot(r, 'S5.0') === null);
    assert('effectSlot null for malformed key', effectSlot(r, 'XYZ') === null);
}

// ── applyEffectOverrides: merge / suppress -> tombstone ───────────────────────
{
    const rs = fixture();
    const stats = applyEffectOverrides(freezeEffectSlots(rs), { '9001': {
        'S1.0': { suppress: true },                                                        // tombstone
        'S1.1': { value: 0.5 },                                                            // surgical merge
        'IH0.1': { stat: 'healingBonus', value: 0.4 },                                     // past the node: bad
    } });
    const chain = rs[0].resonanceChain[0].effects;
    const inh = rs[0].inherentSkills[0].effects;
    assert('suppress leaves a tombstone in the slot', chain[0]?.tombstone === true && chain[0].stat === undefined);
    assert('suppress renumbers nothing: S1.1 still addresses atkRatio', effectSlot(rs[0], 'S1.1').effects[1].stat === 'atkRatio');
    assert('field merge applied', chain[1].value === 0.5);
    assert('a key past the node is bad, and the node does not grow', inh.length === 1);
    assert('stats counts correct', stats.patched === 1 && stats.suppressed === 1 && stats.bad === 1);
    const build = { resonatorId: 9001, chain: 1, inherentSkillsActive: [true, true], resonanceMode: null };
    assert('a tombstone grants nothing', !collectActiveEffects(build, rs[0]).some(effect => effect.stat === 'critRate'));
}

// ── a skill-node (SK) slot is addressable by an override ─────────────────────
{
    const rs = fixture();
    const stats = applyEffectOverrides(freezeEffectSlots(rs), { '9001': { 'SK0.0': { value: 0.08 } } });
    assert('an SK override patches the skill-node effect',
        stats.patched === 1 && stats.bad === 0 && rs[0].skillNodeEffects[0].effects[0].value === 0.08);
}

// ── applyEffectOverrides accepts only a frozen table ──────────────────────────
{
    let threw = null;
    try { applyEffectOverrides(fixture(), {}); } catch (error) { threw = error.message; }
    assert('a plain resonator array is refused', /FrozenEffectTable/.test(threw ?? ''));
}

// ── End-to-end: overridden value resolves through the resolver ────────────────
{
    const rs = fixture();
    applyEffectOverrides(freezeEffectSlots(rs), { '9001': { 'S1.0': { value: 0.99 } } });
    const build = { resonatorId: 9001, chain: 1, inherentSkillsActive: [true, true], resonanceMode: null };
    const active = collectActiveEffects(build, rs[0]);
    assert('overridden value resolves through collectActiveEffects', active.find(e => e.stat === 'critRate')?.value === 0.99);
}

// ── Data integrity: real override keys reference real slots ───────────────────
{
    const overrides = overridesDoc.overrides ?? {};
    let bad = 0, checked = 0;
    for (const [idStr, byKey] of Object.entries(overrides)) {
        const r = d.resonators.find(x => String(x.id) === idStr);
        if (!r) { bad++; continue; }
        for (const key of Object.keys(byKey)) {
            checked++;
            if (!effectSlot(r, key)) { bad++; console.error(`   bad override key: ${idStr}/${key}`); }
        }
    }
    assert(`all ${checked} real override keys reference a real slot`, bad === 0);
    assert('overrides file has a schemaVersion', typeof overridesDoc.schemaVersion === 'number');
}

console.log(`\neffect-overrides: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
