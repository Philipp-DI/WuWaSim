/**
 * The damage-table dispatch hop of the bullet chain (#78).
 *
 *   node tests/damage-dispatch.test.mjs
 *
 * A damage row whose Condition runs `(ExecDamage <id>)` applies that id from the
 * same bullet (tools/extract/damage-dispatch.mjs). Missing that hop left
 * Qiuyuan's Liberation without an animation, and the skillRow prefix fallback
 * then matched his hold-Skill landing row 1411230 by coincidence.
 *
 * Reads the committed data only; bullet-timings.json is gitignored.
 */
import { readFileSync } from 'node:fs';
import { dispatchTargetsById, withDispatchTargets } from '../tools/extract/damage-dispatch.mjs';

const load = path => JSON.parse(readFileSync(new URL(`../data/${path}`, import.meta.url), 'utf8'));
const actionable = load('actionable-times.json').actionableTimes;
const skillJoin = load('skill-join.json').resonators;
const overrides = load('timing-overrides.json');

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

// ── The helper, on a synthetic table ───────────────────────────────────────
{
    const rows = [
        { Id: 900, Condition: '(OR (AND (Attacker HasAllTag tag1), (ExecDamage 901)), (AND (NotHasAnyTag tag1),(ExecDamage 902)))' },
        { Id: 901, Condition: '' },
        { Id: 903, Condition: '(ExecDamage 900)' },
    ];
    const targets = dispatchTargetsById(rows);
    assert('a dispatcher lists every ExecDamage target', JSON.stringify(targets.get('900')) === '["901","902"]');
    assert('a plain row is no dispatcher', !targets.has('901'));
    const closed = withDispatchTargets({ bulletA: ['900'], bulletB: ['903'], bulletC: ['77'] }, targets);
    assert('a bullet keeps its own ids and gains the targets', JSON.stringify(closed.bulletA) === '["900","901","902"]');
    assert('the closure is transitive', ['900', '901', '902'].every(id => closed.bulletB.includes(id)));
    assert('a bullet without a dispatcher is unchanged', JSON.stringify(closed.bulletC) === '["77"]');
}

// ── The real table: Qiuyuan's Liberation dispatcher ────────────────────────
{
    const targets = dispatchTargetsById(load('bindata/damage.json'));
    assert('14112300010 dispatches to 1411230001 and 1411230011',
        ['1411230001', '1411230011'].every(id => targets.get('14112300010')?.includes(id)));
}

// ── Qiuyuan (1411) Liberation takes AM_Burst01 ─────────────────────────────
{
    const liberation = actionable['1411']?.liberation ?? {};
    assert('Qiuyuan liberation joins by the bullet chain', liberation.route === 'bulletChain');
    assert('Qiuyuan liberation is AM_Burst01', /\/Qiuyuan\/CommonAnim\/AM_Burst01\.uasset$/.test(liberation.sourceMontage ?? ''));
    assert('Qiuyuan liberation is bullet 1411300001', liberation.sourceBulletId === '1411300001');
    assert('Qiuyuan liberation step is 3.8333 s', liberation.stepDuration === 3.8333);
    assert('Qiuyuan liberation freezes 3.8333 s', liberation.freezeTime === 3.8333);
    assert('Qiuyuan liberation hits at 3.5 s', JSON.stringify(liberation.damageAt) === '[3.5]');
    assert('row 1411300 (仇远-共鸣解放) joins to liberation',
        skillJoin['1411']?.['1411300']?.keys?.includes('liberation'));
}

// ── A proc with no animation of its own is refused, not guessed ────────────
{
    assert('Thunder Bane carries a noOwnAnimation reason',
        typeof overrides.noOwnAnimation?.['1309']?.forte_heavy_thunder_bane === 'string');
    assert('Thunder Bane has no extracted timing', !actionable['1309']?.forte_heavy_thunder_bane);
    const dataset = load('wuwa-data.json');
    for (const [rid, keys] of Object.entries(overrides.noOwnAnimation ?? {}))
        for (const key of Object.keys(keys)) {
            assert(`refusal ${rid}.${key} names a real key`, Boolean(dataset.autoSkillMap[rid]?.[key]));
            assert(`refusal ${rid}.${key} is absent from actionable-times`, !actionable[rid]?.[key]);
        }
}

// ── A measured 0 s step lasts until its damage has landed (maintainer, #78) ──
{
    const autoSkillMap = load('wuwa-data.json').autoSkillMap;
    const discordance = autoSkillMap['1508'].forte_heavy_sawring_blitz_2_discordance;
    // World time since #109: landing 0.1333 s in the montage + 0.1553 s hit-stop.
    assert('Chisa Discordance (0 s step) takes its landing time 0.2887 s',
        discordance.stepDuration === 0.2887 && discordance.stepDurationRule === 'resolvesAt');
    const huntress = autoSkillMap['1308'].heavy_huntress;
    assert('Rebecca heavy_huntress (0 s step) takes its landing time 0.5336 s',
        huntress.stepDuration === 0.5336 && huntress.stepDurationRule === 'resolvesAt');
    assert('Baizhi heavy (0 s step, lands at 0 s) keeps the per-type estimate',
        autoSkillMap['1103'].heavy.timingSource !== 'extracted');
}

console.log(`damage-dispatch:${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
