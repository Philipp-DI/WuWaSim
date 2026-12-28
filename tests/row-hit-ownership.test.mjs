/**
 * Row → damage-instance ownership (#24): each kit display row resolves exactly
 * its own game damage instances (tools/rate-match.mjs matchRowHits +
 * matchNodeRows).
 *
 *   node tests/row-hit-ownership.test.mjs
 *
 * When two instances share a rate vector, the one a row owns sits in the same
 * ID block as the row's other hits. The expected IDs below were checked against
 * the game's own per-skill DamageList (data/bindata/skill.json): each row owns
 * one contiguous run of it. Rows are projected straight from the committed
 * nanoka source, so the test exercises the matcher, not a generated file.
 */

import { readFileSync, readdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { projectNanokaCharacterFull } from '../tools/preprocess/resonators.mjs';
import { FORMULA_RECLASS_AMBIGUOUS } from '../tools/preprocess/skill-rows.mjs';
import { parseHitTerms } from '../tools/rate-match.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const charactersDir = resolve(root, 'data/extracted-nanoka/characters');

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

const readCharacter = (resonatorId) => JSON.parse(readFileSync(resolve(charactersDir, `${resonatorId}.json`), 'utf8'));
const projections = new Map();
function projected(resonatorId) {
    if (!projections.has(resonatorId)) projections.set(resonatorId, projectNanokaCharacterFull(readCharacter(resonatorId)));
    return projections.get(resonatorId);
}
function rawInstances(resonatorId) {
    const byId = new Map();
    for (const node of Object.values(readCharacter(resonatorId).skill_trees ?? {})) {
        for (const [id, instance] of Object.entries(node.skill?.damage ?? {})) byId.set(id, instance);
    }
    return byId;
}
const rowsOf = (resonatorId, key) => projected(resonatorId).skillDamage.filter(row => row.key === key);

// run('1308121', 1, 3) → ['1308121001', '1308121002', '1308121003']
const run = (prefix, first, last) => Array.from({ length: last - first + 1 }, (_, i) => `${prefix}${String(first + i).padStart(3, '0')}`);
const repeat = (id, count) => Array(count).fill(id);

// [resonatorId, key, expected hit IDs in kit-term order]
const OWNED = [
    ['1107', 'heavy', ['110706001', '110706002', '110706001', '110706002', '110706003']],
    ['1210', 'skill_sync_strike_armament_merge', ['1210210401', '1210210402', '1210210403']],
    ['1210', 'skill_mech_4', ['1210200401', '1210200402']],
    ['1210', 'forte_heavy_seraphic_duet_overture',
        ['12102105010', ...repeat('12102105020', 6), ...repeat('12102105030', 3), ...repeat('12102105040', 3)]],
    ['1303', 'forte_heavy_lightning_infused_heavy_attack', ['1303100011']],
    ['1303', 'forte_heavy_thunderweaver_damage', ['1303100002', '1303100003', '1303100004']],
    ['1308', 'skill_it_s_big_boomin_time', run('1308121', 1, 8)],
    ['1308', 'skill_come_n_get_me', run('1308021', 1, 7)],
    ['1308', 'intro_yo_it_s_big_boomin_time', run('1308511', 1, 8)],
    ['1308', 'intro_hey_leadhead_come_n_get_me', run('1308501', 2, 7)],
    ['1508', 'basic_dodge_counter', ['1508011001', '1508011002', '1508011003']],
    ['1604', 'forte_heavy_umbra_thwackblade_damage', ['1604007002', '1604007007', '1604007008', '1604007010', '1604007011']],
    ['1604', 'forte_heavy_umbra_lifetaker_damage', ['1604004011', '1604004012', ...repeat('1604005010', 4)]],
];

// Damage rows whose display name says neither "DMG" nor "Damage" (#143).
OWNED.push(
    ['1107', 'basic_1', ['110700101']],
    ['1110', 'forte_heavy_drizzle_stance', [...repeat('11100140010', 10), '11100140020']],
    ['1205', 'heavy', [...repeat('1205006001', 3), '1205006002']],
    ['1208', 'forte_heavy_dodge_counter_purgatory_scourge', [...repeat('12080130110', 3), '12080130140']],
    ['1301', 'liberation_hounds_roar_1', ['1301401001']],
    ['1403', 'midair_mid_air_attack', ['1403060001']],
    ['1409', 'midair_mid_air_attack', ['140902101']],
);

// Rows that already resolve correctly and must not move.
const UNCHANGED = [
    ['1511', 'skill_payload_charge', ['151103101', '151103102']],
    ['1511', 'skill_payload_follow_up_attack', ['151103103', '151103104', '151103105']],
    ['1206', 'midair_mid_air_attack_1_flip', ['1206010301', '1206505000']],
    ['1206', 'midair_mid_air_attack_2_flip', ['1206020301', '1206505000']],
    ['1206', 'midair_mid_air_attack_3_flip', ['1206030201', '1206505000']],
];

// ── Each pinned row resolves exactly its own instances ───────────────────────
for (const [resonatorId, key, expected] of [...OWNED, ...UNCHANGED]) {
    const rows = rowsOf(resonatorId, key);
    const hitIds = rows.flatMap(row => row.hitIds);
    assert(`${resonatorId} ${key}: exactly one display row`, rows.length === 1);
    assert(`${resonatorId} ${key}: hit IDs ${expected.join(',')} (got ${hitIds.join(',')})`,
        hitIds.join(',') === expected.join(','));
    if (rows.length !== 1) continue;
    // Hit count and per-hit rate vector against the kit display multiplier (L1, L10).
    const instances = rawInstances(resonatorId);
    const [termsL1, termsL10] = [0, 9].map(level => parseHitTerms(rows[0].mults[level]).flatMap(term => repeat(Math.round(term.base * 100), term.hits)));
    assert(`${resonatorId} ${key}: hit count equals the kit's (${termsL1.length})`, hitIds.length === termsL1.length);
    const rateMismatch = hitIds.some((id, i) => {
        const rates = instances.get(id)?.rate_lv ?? [];
        return Math.round(rates[0]) !== termsL1[i] || Math.abs(Math.round(rates[9]) - termsL10[i]) > 3;
    });
    assert(`${resonatorId} ${key}: every hit's rate matches its kit term at L1 and L10`, !rateMismatch);
}

// ── A row that deals nothing itself gets no damage key (#143) ───────────────
for (const [resonatorId, rowName] of [
    ['1304', 'Additional multiplier per Incandescence'],
    ['1403', 'Gate Of Quandary ATK Increase'],
    ['1507', 'Basic Attack Multiplier Increase'],
    ['1601', 'HP recovery'],
]) {
    assert(`${resonatorId} "${rowName}" is not a damage row`,
        !projected(resonatorId).skillDamage.some(row => row.name === rowName));
}

// ── The ambiguous-row log holds only the genuine one (Denia) ─────────────────
{
    const roster = readdirSync(charactersDir).filter(file => file.endsWith('.json')).map(file => file.replace('.json', ''));
    for (const resonatorId of roster) projected(resonatorId);
    const ambiguous = [...new Set(FORMULA_RECLASS_AMBIGUOUS.map(entry => `${entry.name} ${entry.key}`))];
    assert(`ambiguous rows are exactly Denia's breakdown-form row (got ${ambiguous.join(' | ')})`,
        ambiguous.length === 1 && ambiguous[0] === 'Denia heavy_mid_air_heavy_attack_breakdown_form');
}

// ── The committed artifact matches the matcher ──────────────────────────────
{
    const hitMap = JSON.parse(readFileSync(resolve(root, 'data/hit-map.json'), 'utf8')).map;
    const stale = OWNED.filter(([resonatorId, key, expected]) => hitMap[resonatorId]?.[key]?.join(',') !== expected.join(','));
    assert(`data/hit-map.json carries the owned instances (stale: ${stale.map(([rid, key]) => `${rid} ${key}`).join(', ')})`, stale.length === 0);
}

console.log(`row-hit-ownership: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
