/**
 * One recipient verdict per effect: `appliesTo` (roadmap step 5, #103).
 *
 *   node tests/applies-to.test.mjs
 *
 * A kit effect can buff someone other than its wielder: "the incoming
 * Resonator gains …" goes to the member switching in (the Outro lane owns it),
 * and "Tune Rupture DMG can critically hit" goes to a negative status's own
 * damage (enemy-status.js owns it). Preprocessing names the recipient once —
 * `appliesTo: 'incoming' | 'status'`, absent for the wielder — and
 * `unlockedEffects` hands each consumer one lane, the wielder's by default.
 * Before this, only `resolveChainInherentContext` skipped the two markers, so
 * the team-wide lanes and the stack-stepper list read them as wielder buffs.
 *
 * The sequence-level skips (`replacedByChain`, `supersededByChain`) are not part
 * of the verdict: one dataset serves every sequence level, so they stay in
 * `unlockedEffects`, which every consumer already goes through.
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { unlockedEffects, teamWideContribution, underivableStacks } from '../src/core/buffs.js';
import { afflictionCritMultiplier } from '../src/core/enemy-status.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataset = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

const FULL_BUILD = { chain: 6, inherentSkillsActive: [true, true] };

function allEffects(resonator) {
    return [resonator.resonanceChain, resonator.inherentSkills, resonator.skillNodeEffects]
        .flatMap(nodes => (nodes ?? []).flatMap(node => node.effects ?? []));
}

// ── The data: the verdict agrees with the markers it is derived from ─────────
{
    const stamped = { incoming: 0, status: 0 };
    const disagreements = [];
    for (const resonator of dataset.resonators) {
        for (const effect of allEffects(resonator)) {
            const expected = effect.recipient === 'incoming' ? 'incoming'
                : effect.statusGrant ? 'status' : undefined;
            if (effect.appliesTo !== expected) disagreements.push(`${resonator.id}:${effect.stat}`);
            if (effect.appliesTo) stamped[effect.appliesTo] += 1;
        }
    }
    assert(`every effect's appliesTo matches its markers (${disagreements.join(', ') || 'none'})`,
        disagreements.length === 0);
    // Four since 4.0: Anna S6 (25% amplify to the Bloodbathed Resonator).
    assert(`four effects go to the incoming Resonator (found ${stamped.incoming})`, stamped.incoming === 4);
    assert(`ten effects go to a status's own damage (found ${stamped.status})`, stamped.status === 10);
}

// ── The wielder lane, roster-wide, at full sequence ─────────────────────────
{
    const leaked = [];
    for (const resonator of dataset.resonators) {
        for (const { effect, key } of unlockedEffects(FULL_BUILD, resonator)) {
            if (effect.appliesTo) leaked.push(`${resonator.id} ${key}`);
        }
    }
    assert(`the default lane holds no non-wielder effect (${leaked.join(', ') || 'none'})`, leaked.length === 0);

    const aemeath = dataset.resonators.find(entry => entry.id === 1210);
    const statusLane = unlockedEffects(FULL_BUILD, aemeath, 'status');
    assert('the status lane holds only status grants',
        statusLane.length > 0 && statusLane.every(({ effect }) => effect.appliesTo === 'status'));
    // Keys are the effect's own frozen slot, whichever lane returns it.
    assert('and keeps their frozen slot keys', statusLane.some(({ key }) => key === 'S6.1'));
    assert('the status lane respects the sequence gate',
        unlockedEffects({ ...FULL_BUILD, chain: 1 }, aemeath, 'status').length === 0);
}

// ── afflictionCritMultiplier reads the status lane: output unchanged ────────
{
    const aemeath = dataset.resonators.find(entry => entry.id === 1210);
    const hsin = dataset.resonators.find(entry => entry.name === 'Hsin');
    const close = (actual, expected) => Math.abs(actual - expected) < 1e-9;
    // 1 + 0.8 × (2.75 − 1)
    assert('S6 Aemeath in Tune Rupture still crits her status at x2.4',
        close(afflictionCritMultiplier({ chain: 6, resonanceMode: 'tune_rupture' }, aemeath), 2.4));
    assert('and in Fusion Burst', close(afflictionCritMultiplier({ chain: 6, resonanceMode: 'fusion_burst' }, aemeath), 2.4));
    assert('S0 Aemeath gets no status crit', afflictionCritMultiplier({ chain: 0, resonanceMode: 'tune_rupture' }, aemeath) === 1);
    // 1 + 0.8 × (2.3 − 1)
    assert('S6 Hsin crits Electro Flare at x2.04',
        close(afflictionCritMultiplier({ chain: 6, resonanceMode: 'electro_flare' }, hsin), 2.04));
}

// ── The two consumers that ignored the markers now cannot see them ──────────
{
    // A synthetic resonator whose one effect passes every team-wide gate, so
    // only the recipient can keep it out.
    const teamBuff = { stat: 'atkRatio', value: 0.2, teamWide: true, window: { type: 'always' }, trigger: { type: 'none' } };
    const resonatorWith = effect => ({ resonanceChain: [{ level: 1, effects: [effect] }] });
    assert('a team-wide wielder buff reaches the team bundle, so the control is valid',
        Math.abs(teamWideContribution(FULL_BUILD, resonatorWith(teamBuff)).atkRatio - 0.2) < 1e-9);
    assert('marked for the incoming Resonator it does not',
        teamWideContribution(FULL_BUILD, resonatorWith({ ...teamBuff, appliesTo: 'incoming' })).atkRatio === 0);
    assert('marked as a status grant it does not',
        teamWideContribution(FULL_BUILD, resonatorWith({ ...teamBuff, appliesTo: 'status' })).atkRatio === 0);

    // Suoming's two incoming grants are stackable; their stepper did nothing.
    const suoming = dataset.resonators.find(entry => entry.id === 1312);
    const steppers = underivableStacks(FULL_BUILD, suoming).map(row => row.key);
    const incomingKeys = unlockedEffects(FULL_BUILD, suoming, 'incoming').map(({ key }) => key);
    assert(`Suoming's incoming grants exist (${incomingKeys.join(', ')})`, incomingKeys.length === 2);
    assert('and show no stack stepper', incomingKeys.every(key => !steppers.includes(key)));
}

console.log(`\napplies-to: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
