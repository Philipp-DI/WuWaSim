/**
 * An Outro grant whose scope has no home is REFUSED, never widened to All DMG
 * (roadmap step 0, #88).
 *
 *   node tests/outro-scope-refusal.test.mjs
 *
 * Youhu's Outro reads "The incoming Resonator has their Coordinated Attack DMG
 * Amplified by 100% for 28s". Read as All DMG it doubled every hit of the
 * incoming member: 21–45 % of team damage. Since step 15 (#113) the grant comes
 * from the game's tables (data/outro-buffs.json), where its scope is a
 * DamageSubTypes requirement the sim has no category for (#116), so it lands in
 * `outroBuffRefusals` with a reason code, and the Outro node's own text stays out
 * of `skillNodeEffects` exactly as it does when `outroBuffs` carries the grant.
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { loadOutroBuffs, outroBuffsFor } from '../tools/preprocess/outro-buffs.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataset = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));
const YOUHU_ID = 1106;

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

// ── The data path, on the committed extraction ──────────────────────────────
{
    const projected = outroBuffsFor(loadOutroBuffs(), YOUHU_ID);
    assert(`Youhu's outroBuffs are empty (got ${JSON.stringify(projected.outroBuffs)})`,
        !projected.outroBuffs);
    const refusal = projected.outroBuffRefusals?.[0];
    assert(`Youhu's grant is refused once (got ${JSON.stringify(projected.outroBuffRefusals)})`,
        projected.outroBuffRefusals?.length === 1);
    assert('the refusal names the scope the game wrote', /damageSubTypes/.test(refusal?.label ?? ''));
    assert('the refusal keeps the value and duration', refusal?.value === 1 && refusal?.duration === 28);
    assert('the refusal carries the reason code', refusal?.reason === 'outroScopeUnmapped');
}

// ── The compiled dataset ─────────────────────────────────────────────────────
{
    const youhu = dataset.resonators.find(resonator => resonator.id === YOUHU_ID);
    assert('Youhu ships no outroBuffs', !youhu.outroBuffs?.length);
    assert('Youhu ships the refusal', youhu.outroBuffRefusals?.[0]?.reason === 'outroScopeUnmapped');
    // The refused Outro text must not come back as a self-targeted node effect.
    const outroNodeEffects = (youhu.skillNodeEffects ?? [])
        .filter(node => /incoming Resonator/i.test(node.desc ?? ''))
        .flatMap(node => node.effects ?? []);
    assert(`Youhu's Outro node carries no skill-node effects (got ${outroNodeEffects.length})`,
        outroNodeEffects.length === 0);

    // Roster-wide: every refusal carries a reason the UI can word. Seven AMPLIFY
    // grants are refused today: Youhu's (no Coordinated Attack category, #116),
    // Aemeath's 20%, Denia's 40% and Anna's 40% (the upgrade a holder gets only after
    // inflicting Tune Rupture/Tune Strain - Shifting, unmodelled), Lynae's
    // 25% (gated on a source tag the sim cannot name), Zani's 20% (gated on
    // Heliacal Ember, #126) and Lucy's 20% (gated on inflicting Hack - Shifting, #126).
    const refusing = dataset.resonators.filter(resonator =>
        resonator.outroBuffRefusals?.some(refusal => refusal.kind === 'amplify'))
        .map(resonator => resonator.id).sort();
    assert(`the resonators refusing an amplify are Youhu, Aemeath, Denia, Anna, Zani, Lynae and Lucy (got ${refusing})`,
        JSON.stringify(refusing) === '[1106,1210,1211,1213,1507,1509,1511]');
    for (const resonator of dataset.resonators) {
        for (const refused of resonator.outroBuffRefusals ?? []) {
            assert(`${resonator.name}: every refusal carries a reason`, typeof refused.reason === 'string');
        }
    }
}

console.log(`outro-scope-refusal: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
