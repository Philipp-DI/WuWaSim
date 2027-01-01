/**
 * Attacker hit-stop: montage time -> world time (#109, decided in #76).
 *
 *   node tests/hit-stop.test.mjs
 *
 * Two halves. The unit half pins tools/extract/hit-stop.mjs on hand-built
 * inputs whose answers follow from the client's own rules (#74, #75): only the
 * top hit-stop applies, a curve sets its depth, a freeze window suspends it,
 * and what is still running at the step end lands on that step. The data half
 * is the step's proof, read off the committed data/actionable-times.json.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { stateDefsForResonator } from '../src/core/rotation-rules.js';
import { evaluateCurve, meanCurveDepth, mapStepToWorldTime, recordDamageHits, HIT_STOP_REASONS } from '../tools/extract/hit-stop.mjs';

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }
const near = (actual, expected, tolerance = 1e-3) => Math.abs(actual - expected) <= tolerance;

// -- curves: keys as data/bullet-timings.json hitStopCurves decodes them ------
const key = (interpMode, time, value, arriveTangent = 0, leaveTangent = 0, extra = {}) =>
    ({ interpMode, tangentMode: 0, tangentWeightMode: 0, time, value, arriveTangent,
        arriveTangentWeight: 0, leaveTangent, leaveTangentWeight: 0, ...extra });
// /Game/Aki/Character/Role/FemaleM/Yangyang/Data/Curves/Time (470 attacker rows)
const YANGYANG_TIME = [key(0, 0, 1, 0.128352, 0), key(2, 0.8, 1, -1, -1), key(2, 1, 0, 0, 5.999333)];
// /Game/Aki/Character/Role/Common/Data/Curves/Cv_HitTime (188 attacker rows)
const CV_HIT_TIME = [key(0, 0, 0), key(0, 0.1, 1), key(0, 0.8, 1, -1, -1), key(0, 1, 0.1)];

assert('Yangyang Time holds full depth for the first 80 %', evaluateCurve(YANGYANG_TIME, 0.4) === 1);
assert('Yangyang Time eases to 0 at the end', near(evaluateCurve(YANGYANG_TIME, 1), 0));
// The two curves #74 decoded by hand: D ≈ 0.897 and ≈ 0.86.
assert('Yangyang Time mean depth ≈ 0.897', near(meanCurveDepth(YANGYANG_TIME), 0.8967, 2e-3));
assert('Cv_HitTime mean depth ≈ 0.86', near(meanCurveDepth(CV_HIT_TIME), 0.86, 2e-3));

// -- the mapping ----------------------------------------------------------------
const hitStop = (duration, value, extra = {}) =>
    ({ duration, value, priority: 1, curve: null, curveUnresolved: false, ignoresAttacker: false, ...extra });
const oneHitBullet = (attackerHitStop, extra = {}) => ({
    delay: -1, interval: -1, hitsPerVictim: 1, hitsMax: -1, duration: 1, collisionDuration: -1,
    followsAttackerHitStop: false, attackerHitStop, children: [], ...extra,
});

// Changli `skill_true_sight_conquest` (#74): one 0.3 s hit-stop at 0.05, no
// curve, lands at 0.433 s; it costs 0.3 × 0.95 = 0.285 s of montage time.
{
    const schedules = { b1: oneHitBullet(hitStop(0.3, 0.05)) };
    const result = mapStepToWorldTime({ fires: [{ bulletId: 'b1', at: 0.433 }], endAt: 1.0, schedules, curves: {} });
    assert('flat hit-stop costs duration × (1 − value)', near(result.hitStopSeconds, 0.285, 2e-3));
    assert('a notify before the hit does not move', near(result.toWorld(0.4), 0.4, 1e-3));
    assert('a notify after the hit moves by the whole cost', near(result.toWorld(0.9), 0.9 + 0.285, 2e-3));
    assert('no reason code on a computed step', result.reason === undefined);
}

// Overlapping hit-stops do not add: only the top entry applies (#74 §1).
{
    const schedules = { b1: oneHitBullet(hitStop(0.3, 0)), b2: oneHitBullet(hitStop(0.3, 0)) };
    const fires = [{ bulletId: 'b1', at: 0.1 }, { bulletId: 'b2', at: 0.1 }];
    const result = mapStepToWorldTime({ fires, endAt: 1.0, schedules, curves: {} });
    assert('two identical simultaneous hit-stops cost one', near(result.hitStopSeconds, 0.3, 2e-3));
}

// A stronger hit-stop masks a weaker one while both run.
{
    const schedules = { weak: oneHitBullet(hitStop(0.2, 0.5)), strong: oneHitBullet(hitStop(0.2, 0)) };
    const fires = [{ bulletId: 'weak', at: 0.1 }, { bulletId: 'strong', at: 0.1 }];
    const result = mapStepToWorldTime({ fires, endAt: 1.0, schedules, curves: {} });
    assert('the lowest value wins at equal priority', near(result.hitStopSeconds, 0.2, 2e-3));
}

// A freeze window suspends hit-stop (#75 item 5).
{
    const schedules = { b1: oneHitBullet(hitStop(0.3, 0)) };
    const result = mapStepToWorldTime({
        fires: [{ bulletId: 'b1', at: 0.1 }], endAt: 2.0, schedules, curves: {},
        freezeWindows: [{ start: 0, dur: 1.5 }],
    });
    assert('a hit inside a freeze window adds nothing', near(result.hitStopSeconds, 0, 1e-3));
}

// A curve scales the depth: Cv_HitTime at value 0 costs 0.86 of the window.
{
    const schedules = { b1: oneHitBullet(hitStop(0.5, 0, { curve: 'cv' })) };
    const result = mapStepToWorldTime({ fires: [{ bulletId: 'b1', at: 0.1 }], endAt: 2.0, schedules, curves: { cv: { keys: CV_HIT_TIME } } });
    assert('a curve costs duration × (1 − value) × mean depth', near(result.hitStopSeconds, 0.43, 3e-3));
    assert('a decoded curve needs no fallback', result.curveFallback === undefined);
}

// An undecoded curve falls back to the flat cost and says so.
{
    const schedules = { b1: oneHitBullet(hitStop(0.5, 0, { curve: 'missing' })) };
    const result = mapStepToWorldTime({ fires: [{ bulletId: 'b1', at: 0.1 }], endAt: 2.0, schedules, curves: { missing: { error: 'x' } } });
    assert('an undecoded curve costs the flat amount', near(result.hitStopSeconds, 0.5, 2e-3));
    assert('an undecoded curve is flagged', result.curveFallback === true);
}

// Hit-stop still running at the step end lands on that step (#76 item 3). At
// half speed from 0.9, the end is reached 0.2 s later with 0.2 s of the window
// left, which costs another 0.1 s.
{
    const schedules = { b1: oneHitBullet(hitStop(0.4, 0.5)) };
    const result = mapStepToWorldTime({ fires: [{ bulletId: 'b1', at: 0.9 }], endAt: 1.0, schedules, curves: {} });
    assert('spill past the end is counted on the step', near(result.hitStopSeconds, 0.2, 2e-3));
    assert('spill is reported separately', near(result.spillSeconds, 0.1, 2e-3));
    assert('the end is reached at half speed', near(result.toWorld(1.0), 1.1, 2e-3));
}

// A multi-hit bullet follows the #72 schedule: hits at 0, 0.1, 0.2 (3 per victim).
{
    const schedules = { b1: oneHitBullet(hitStop(0.05, 0), { interval: 0.1, hitsPerVictim: 3 }) };
    const result = mapStepToWorldTime({ fires: [{ bulletId: 'b1', at: 0 }], endAt: 2.0, schedules, curves: {} });
    assert('three spaced hits cost three hit-stops', near(result.hitStopSeconds, 0.15, 3e-3));
}

// The bullet dies at its duration: an 8-hit row whose duration fits 5 (#72 §3).
{
    const schedules = { b1: oneHitBullet(hitStop(0.01, 0), { interval: 0.06, hitsPerVictim: 8, duration: 0.28 }) };
    const result = mapStepToWorldTime({ fires: [{ bulletId: 'b1', at: 0 }], endAt: 2.0, schedules, curves: {} });
    assert('hits past the duration never land', near(result.hitStopSeconds, 0.05, 2e-3));
}

// Child bullets: an on-hit child (trigger 1) spawns at the parent's hit; a
// timed child (trigger 0) at its delay; an expiry child (trigger 4) when the
// parent's duration runs out.
{
    const parent = oneHitBullet(null, { duration: 0.5, children: [
        { bulletId: 'onHit', delay: 0, count: 1, interval: -1, trigger: 1 },
        { bulletId: 'timed', delay: 0.2, count: 1, interval: -1, trigger: 0 },
        { bulletId: 'expiry', delay: 0, count: 1, interval: -1, trigger: 4 },
    ] });
    const schedules = {
        parent, onHit: oneHitBullet(hitStop(0.01, 0)),
        timed: oneHitBullet(hitStop(0.02, 0)), expiry: oneHitBullet(hitStop(0.04, 0)),
    };
    const result = mapStepToWorldTime({ fires: [{ bulletId: 'parent', at: 0 }], endAt: 2.0, schedules, curves: {} });
    assert('timed, on-hit and expiry children each apply their hit-stop', near(result.hitStopSeconds, 0.07, 2e-3));
}

// A bullet destroyed by its first hit (子弹碰撞单位销毁) never expires or meets an
// obstacle, so its "no target" twin does not spawn (#138, Hiyuki's arrows).
{
    const child = (bulletId, trigger, delay = 0) => ({ bulletId, delay, count: 1, interval: -1, trigger });
    const arrow = oneHitBullet(null, { destroyedOnHit: true, delay: 0.1, duration: 0.5, interval: 0.1, hitsPerVictim: 3,
        children: [child('onHit', 1), child('noTarget', 2), child('noTarget', 4), child('before', 0, 0.05), child('after', 0, 0.3)] });
    const schedules = { arrow, onHit: oneHitBullet(hitStop(0.01, 0)), noTarget: oneHitBullet(hitStop(0.08, 0)),
        before: oneHitBullet(hitStop(0.02, 0)), after: oneHitBullet(hitStop(0.16, 0)) };
    const costOf = bullets => mapStepToWorldTime({ fires: [{ bulletId: 'arrow', at: 0 }], endAt: 2.0, schedules: bullets, curves: {} }).hitStopSeconds;
    assert('a bullet destroyed on hit spawns only its on-hit child and what came before the hit', near(costOf(schedules), 0.03, 2e-3));
    const tooLate = { ...schedules, arrow: { ...arrow, delay: 0.6, children: [child('noTarget', 4)] } };
    assert('one that expires before it can hit still spawns its expiry child', near(costOf(tooLate), 0.08, 2e-3));
}

// A child the sim cannot time, carrying hit-stop, leaves the step unmapped.
{
    const schedules = {
        parent: oneHitBullet(null, { hitsMax: 3, children: [{ bulletId: 'kid', delay: 0, count: 1, interval: -1, trigger: 3 }] }),
        kid: oneHitBullet(hitStop(0.1, 0)),
    };
    const result = mapStepToWorldTime({ fires: [{ bulletId: 'parent', at: 0 }], endAt: 1.0, schedules, curves: {} });
    assert('a count-reached child under a capped parent gives a null with its reason',
        result.hitStopSeconds === null && result.reason === 'childBulletUntimed');
}

// Trigger 3 spawns only when the hit-count total is reached, and the client's
// CheckHitCountTotal needs 0 < 总作用次数限制: with no cap it never fires.
{
    const schedules = {
        parent: oneHitBullet(null, { hitsMax: -1, children: [{ bulletId: 'kid', delay: 0, count: 1, interval: -1, trigger: 3 }] }),
        kid: oneHitBullet(hitStop(0.1, 0)),
    };
    const result = mapStepToWorldTime({ fires: [{ bulletId: 'parent', at: 0 }], endAt: 1.0, schedules, curves: {} });
    assert('a count-reached child under an uncapped parent never spawns', near(result.hitStopSeconds, 0, 1e-3));
}

// A hit-stop bullet that hits every frame has no hit times (#72 §3).
{
    const schedules = { b1: oneHitBullet(hitStop(0.1, 0), { interval: -1, hitsPerVictim: 5 }) };
    const result = mapStepToWorldTime({ fires: [{ bulletId: 'b1', at: 0 }], endAt: 1.0, schedules, curves: {} });
    assert('a frame-rate hit schedule gives noHitTimes', result.hitStopSeconds === null && result.reason === 'noHitTimes');
}

// 攻击顿帧忽略攻击者: the hit-stop goes on the bullet, not the attacker.
{
    const schedules = { b1: oneHitBullet(hitStop(0.3, 0, { ignoresAttacker: true })) };
    const result = mapStepToWorldTime({ fires: [{ bulletId: 'b1', at: 0.1 }], endAt: 1.0, schedules, curves: {} });
    assert('a hit-stop that ignores the attacker costs nothing', near(result.hitStopSeconds, 0, 1e-3));
}

// -- per-hit times (#111): the same clock, recording every damaging hit ----------
const damaging = (damageId, extra = {}) => oneHitBullet(null, { damageId, multiDamageIds: [], ...extra });
const hitsOf = result => result.hits.map(hit => `${hit.damageId}@${hit.at.toFixed(3)}`).join(' ');

// Sanhua basic 3 (#64): one bullet, 4 hits 0.1 s apart, the first at the spawn.
{
    const schedules = { b1: damaging('d', { interval: 0.1, hitsPerVictim: 4 }) };
    const result = recordDamageHits({ fires: [{ bulletId: 'b1', at: 0.3 }], endAt: 1.0, schedules, curves: {} });
    assert(`hit k lands at spawn + k × interval (${hitsOf(result)})`, hitsOf(result) === 'd@0.300 d@0.400 d@0.500 d@0.600');
}
// The collision delay moves the first hit, and the rest follow it (#72 §1).
{
    const schedules = { b1: damaging('d', { delay: 0.2, interval: 0.1, hitsPerVictim: 2 }) };
    const result = recordDamageHits({ fires: [{ bulletId: 'b1', at: 0.3 }], endAt: 1.0, schedules, curves: {} });
    assert(`a collision delay shifts every hit (${hitsOf(result)})`, hitsOf(result) === 'd@0.500 d@0.600');
}
// MultiDamageId: hit k applies entry k, and the bullet stops past the list.
{
    const schedules = { b1: damaging('d', { interval: 0.1, hitsPerVictim: 4, multiDamageIds: ['a', 'b'] }) };
    const result = recordDamageHits({ fires: [{ bulletId: 'b1', at: 0 }], endAt: 1.0, schedules, curves: {} });
    assert(`MultiDamageId names each hit and caps the count (${hitsOf(result)})`, hitsOf(result) === 'a@0.000 b@0.100');
}
// A hit after the step end keeps its real time (#66 item 5).
{
    const schedules = { b1: damaging('d', { interval: 0.4, hitsPerVictim: 3 }) };
    const result = recordDamageHits({ fires: [{ bulletId: 'b1', at: 0.2 }], endAt: 0.5, schedules, curves: {} });
    assert(`a late hit is recorded at its own time (${hitsOf(result)})`, hitsOf(result) === 'd@0.200 d@0.600 d@1.000');
}
// Hit-stop from an earlier hit delays a later spawn into world time (#74).
{
    const schedules = { stop: oneHitBullet(hitStop(0.3, 0)), b2: damaging('d') };
    const fires = [{ bulletId: 'stop', at: 0.1 }, { bulletId: 'b2', at: 0.5 }];
    const result = recordDamageHits({ fires, endAt: 1.0, schedules, curves: {} });
    assert(`a spawn after a hit-stop lands later in world time (${hitsOf(result)})`, hitsOf(result) === 'd@0.800');
}
// A carrier that deals nothing spawns the damaging bullet when it hits.
{
    const schedules = {
        carrier: oneHitBullet(null, { children: [{ bulletId: 'kid', delay: 0, count: 1, interval: -1, trigger: 1 }] }),
        kid: damaging('d', { delay: 0.05 }),
    };
    const result = recordDamageHits({ fires: [{ bulletId: 'carrier', at: 0.2 }], endAt: 1.0, schedules, curves: {} });
    assert(`an on-hit child's damage is recorded (${hitsOf(result)})`, hitsOf(result) === 'd@0.250');
}
// A bullet whose clock the attacker's hit-stop slows is marked (#72 item 3).
{
    const schedules = { b1: damaging('d', { followsAttackerHitStop: true }) };
    const result = recordDamageHits({ fires: [{ bulletId: 'b1', at: 0 }], endAt: 1.0, schedules, curves: {} });
    assert('a bullet following the attacker\'s hit-stop is marked slowed', result.hits[0]?.slowed === true);
}
// Damage-only schedules leave the hit-stop mapping alone.
{
    const base = { stop: oneHitBullet(hitStop(0.3, 0)) };
    const fires = [{ bulletId: 'stop', at: 0.1 }, { bulletId: 'b2', at: 0.5 }];
    const without = mapStepToWorldTime({ fires, endAt: 1.0, schedules: base, curves: {} });
    const withDamage = mapStepToWorldTime({ fires, endAt: 1.0, schedules: { ...base, b2: damaging('d', { interval: 0.1, hitsPerVictim: 3 }) }, curves: {} });
    assert('a damaging bullet without hit-stop does not change the mapping', without.hitStopSeconds === withDamage.hitStopSeconds);
}

// -- the proof, on the committed data -------------------------------------------
const load = path => JSON.parse(readFileSync(new URL(`../data/${path}`, import.meta.url), 'utf8'));
const { actionableTimes } = load('actionable-times.json');
const rotations = load('reference-rotations.json');

let shorter = 0, unreasoned = 0, entries = 0;
for (const keys of Object.values(actionableTimes)) {
    for (const entry of Object.values(keys)) {
        entries++;
        if (entry.hitStopSeconds === null && !HIT_STOP_REASONS.includes(entry.hitStopReason)) unreasoned++;
        const before = entry.montageTimes;
        if (!before) continue;
        for (const field of ['stepDuration', 'nextAttAt', 'resolvesAt']) {
            if (before[field] != null && entry[field] < before[field] - 1e-9) shorter++;
        }
    }
}
assert('every entry states its hit-stop (a number, or null with a reason code)', entries > 0 && unreasoned === 0);
assert('no step gets shorter', shorter === 0);

// #75 measured 34.7 s over 620.7 s of reference step time (5.6 %) on the 514
// steps it could map. The proof is that RATE, not the total: more steps map
// today, so the total moves with coverage (maintainer, 2026-12-04, #109). #75
// did not simulate child bullets, so they are left out here too (maintainer, 2026-12-31, #138).
let referenceHitStop = 0, referenceStepTime = 0;
for (const [rid, { rotation }] of Object.entries(rotations)) {
    for (const step of rotation ?? []) {
        const entry = actionableTimes[rid]?.[step];
        if (typeof entry?.hitStopSeconds !== 'number') continue;
        referenceHitStop += entry.hitStopSecondsWithoutChildren ?? entry.hitStopSeconds;
        referenceStepTime += Math.max(entry.montageTimes.stepDuration, entry.montageTimes.resolvesAt ?? 0);
    }
}
const referenceRate = referenceHitStop / referenceStepTime;
assert(`reference-rotation hit-stop without child bullets ${(100 * referenceRate).toFixed(2)} % of step time is 5.6 % ± 15 %`,
    referenceRate >= 0.056 * 0.85 && referenceRate <= 0.056 * 1.15);
// Phrolova's children are timed (value 0, but named NewEnumerator4): read as expiry children they
// cost nothing before the step ends. Hiyuki's arrows are destroyed on hit, so each lands once (#138).
const hiyukiHeavy = actionableTimes['1108']?.heavy_frost_splinter_present;
assert(`Hiyuki's three arrows cost one hit-stop each (got ${hiyukiHeavy?.hitStopSeconds})`, near(hiyukiHeavy?.hitStopSeconds, 0.194, 0.01));
const phrolovaHeavy = actionableTimes['1608']?.forte_heavy_movement_of_fate_and_finality?.hitStopSeconds;
assert(`Phrolova's timed child bullets add their hit-stop (got ${phrolovaHeavy})`, near(phrolovaHeavy, 0.287, 0.02));
assert('Cartethyia\'s Liberation adds 0 s (its freeze window cancels it)',
    actionableTimes['1409']?.liberation_blade_of_howling_squall?.hitStopSeconds === 0);
const xuanling = actionableTimes['1610']?.forte_heavy_azure_sword_stance?.hitStopSeconds;
assert(`Xuanling's forte_heavy_azure_sword_stance adds about 0.54 s (got ${xuanling})`,
    typeof xuanling === 'number' && near(xuanling, 0.54, 0.05));

// -- guard: buffs whose timer slows during hit-stop (#80) ------------------------
// A buff with `db_buff.bDurationAffectedByBulletTime` drains at the holder's
// CurrentTimeScale, so attacker hit-stop stretches it (#75 §1.2); every other
// buff runs in world time, as the sim does. No committed extract carries the
// flag, so the 20 resonator ids are cited: 3.8 export, db_buff field slot 16
// (Core/Define/Config/Buff.js), 53 of 28,012 rows set, these 20 carry a
// resonator id; read twice (tools/extract/configdb.py and a raw FlatBuffers
// read), docs/history/2026-12-22-bullet-time-buffs.md. The ones the
// sim times on the world clock are listed in TIMED_ON_WORLD_CLOCK with what
// that costs. Before another is timed, measure the same and list it.
const BULLET_TIME_BUFFS = new Set([
    1305073002,                                  // Xiangli Yao S3 per-move child (1.5 s)
    1308305001, 1308305002, 1308305003,          // Rebecca dodge invulnerability
    1403080001,                                  // Aalto Gate of Quandary bullet bonus (10 s)
    1502000901, 14130085, 15090000152, 15090000153, // Rover (Spectro), 1413, Lynae dodge invulnerability
    1601030002, 1601030003, 1601030004, 1601030005, // Taoqi base 12 s shield state, its damage reduction / DEF, trigger mark
    1602100002, 1602100003, 1602201010, 1602301001, // Danjin enchanting (7 s), RES-shred mark (12 s), dual-blade form (no end)
    1603905001, 1603905002, 1603905003,          // Camellya 10 s demon-form start, not her Budding Mode (1603906xxx)
]);
assert('20 flagged resonator buffs are pinned', BULLET_TIME_BUFFS.size === 20);

// Measured 2027-01-01 (#152, #154, #168): 1.5 s more, a whole rotation's
// hit-stop, moves no reference rotation and no suggested team. Xiangli Yao's
// 1.5 s child (#153) already outlasts the one cast it pays.
const TIMED_ON_WORLD_CLOCK = new Set([1305073002, 1403080001, 1601030002, 1601030004, 1602201010]);

// 1. No buff-id field in committed data (outro, external, gauge, status buffs,
//    wuwa-data.json's copies of them) names a flagged buff. The meta output and
//    the two gitignored timing inputs carry no buff ids and are skipped.
const SKIPPED_DATA_FILES = new Set(['wuwa-meta.json', 'bullet-timings.json', 'timing-data.json']);
const isUnmeasured = id => BULLET_TIME_BUFFS.has(Number(id)) && !TIMED_ON_WORLD_CLOCK.has(Number(id));
const flaggedByField = [];
const walkBuffIds = (node, file) => {
    if (Array.isArray(node)) { node.forEach(item => walkBuffIds(item, file)); return; }
    if (!node || typeof node !== 'object') return;
    for (const [field, value] of Object.entries(node)) {
        if (/buffids?$/i.test(field)) {
            for (const id of [value].flat()) if (isUnmeasured(id)) flaggedByField.push(`${file}:${field}=${id}`);
        }
        walkBuffIds(value, file);
    }
};
for (const file of readdirSync(new URL('../data/', import.meta.url))) {
    if (file.endsWith('.json') && !SKIPPED_DATA_FILES.has(file)) walkBuffIds(load(file), file);
}
assert(`no data buff-id field names a hit-stop-slowed buff (${flaggedByField.join(', ')})`, flaggedByField.length === 0);

// 2. Hand-written windows and states (src/core, effect overrides) cite their
//    db_buff source in text. The ids share number space with damage ids, so a
//    hit here may be a damage id: read it before allowing it.
const citations = [];
const scanText = path => {
    const text = readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    for (const match of text.matchAll(/\b\d{8,11}\b/g)) {
        if (isUnmeasured(match[0])) citations.push(`${path}:${match[0]}`);
    }
};
for (const file of readdirSync(new URL('../src/core/', import.meta.url), { recursive: true })) {
    if (String(file).endsWith('.js')) scanText(`src/core/${String(file).replace(/\\/g, '/')}`);
}
scanText('data/effect-overrides.json');
assert(`no window or state cites a hit-stop-slowed buff (${citations.join(', ')})`, citations.length === 0);

// 3. Taoqi's Rocksteady Shield leaves the flagged 12 s base for the unflagged 30 s timer at S3.
const shieldSeconds = chain => stateDefsForResonator(1601, chain).find(def => def.name === 'Rocksteady Shield')?.exit.seconds;
assert('Taoqi\'s Rocksteady Shield: 12 s (1601030002), 30 s from S3 (1601030022)', shieldSeconds(2) === 12 && shieldSeconds(3) === 30);

console.log(`hit-stop: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
