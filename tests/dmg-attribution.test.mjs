/**
 * A hit's DMG-TYPE ATTRIBUTION — which bonus buckets it reads.
 *
 *   node tests/dmg-attribution.test.mjs
 *
 * What this pins, and why each one is worth a test:
 *
 *  1. The three questions stay apart. `skillType` is MECHANICAL, `formulaType`
 *     is one value because it is also the skill-LEVEL key, and the ATTRIBUTION
 *     is which single bonus bucket the hit reads. A regression that collapsed
 *     them would look plausible in every number it printed.
 *  2. An ALL-ECHO row reads the echo bucket and NOT its mechanical one. Both
 *     halves matter and both were wrong before: 24 rows collected a
 *     Basic/Heavy/Skill/Liberation DMG Bonus the game does not give them, and no
 *     Echo Skill DMG grant reached them — including the ones their own kits state.
 *  3. A row the game tags two ways is a BRANCH, not a mixture, and the build's
 *     Resonance Mode picks one. Never both: the client's
 *     `GetAttackTypeDamageBonus` is a switch with a single return, so no hit
 *     ever reads two attack-type buckets.
 *  4. An unreadable attribution FALLS BACK rather than guessing. The one row with
 *     more than one distinct non-echo type (Denia's) states nothing; the six
 *     others the log once held were matcher swaps (#24) and now state one type.
 *  5. The kit lane, not just the gear lane. An "Echo Skill DMG Bonus" clause on a
 *     resonator's own node has to reach that resonator's own echo rows —
 *     Qiuyuan's whole node paid him nothing before.
 *  6. Every lane asks ONE resolver (hit-modifier.js isActiveOnHit, ROADMAP
 *     step 12). The window lane had no direct attribution test (#46), and the
 *     resolver's window edges are what per-hit times (step 13) will lean on:
 *     a window covers its start and not its end, whichever side float noise
 *     falls.
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { attributionOf } from '../src/core/dmg-attribution.js';
import { resolveChainInherentContext } from '../src/core/buffs.js';
import { targetModApplies } from '../src/core/buffs/external-buffs.js';
import { applyBuffsToSteps } from '../src/core/buffs/buff-windows.js';
import { isActiveOnHit } from '../src/core/hit-modifier.js';
import { resolveSkill } from '../src/core/skill.js';
import { resolveTotalStats } from '../src/core/stats.js';
import { createBuild } from '../src/core/build.js';
import { makeTarget } from '../src/core/target.js';
import { computeDamage } from '../src/core/formula.js';
import { resolveInstanceFormula } from '../tools/preprocess/skill-rows.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataset = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

const resonatorNamed = (name) => dataset.resonators.find(one => one.name === name);
const rowsFor = (resonatorId) => dataset.damageTable?.[String(resonatorId)] ?? [];
const skillMapFor = (resonatorId) => dataset.autoSkillMap?.[String(resonatorId)] ?? {};
const rowsOfKey = (resonatorId, key) => {
    const ids = skillMapFor(resonatorId)[key]?.damageIds ?? [];
    return rowsFor(resonatorId).filter(row => ids.includes(row.id));
};

// ── 1. The helpers ───────────────────────────────────────────────────────────
{
    assert('a row stating no attribution falls back to its formulaType',
        attributionOf({}, 'heavy') === 'heavy' && attributionOf(null, 'skill') === 'skill');
    assert('an empty stated list is not an attribution either (falls back)',
        attributionOf({ dmgTypes: [] }, 'basic') === 'basic');
    assert('a single stated attribution wins over the fallback',
        attributionOf({ dmgTypes: ['echo'] }, 'liberation') === 'echo');

    // A BRANCH is resolved by the build's Resonance Mode, never summed — the
    // client reads exactly one attack-type bonus per instance.
    const MODES = [{ key: 'glacio_chafe' }, { key: 'echo' }];
    const branch = { dmgTypes: ['basic', 'echo'] };
    assert('a branch resolves to the type named by the chosen mode',
        attributionOf(branch, 'basic', { modes: MODES, resonanceMode: 'echo' }) === 'echo');
    assert('…and to the other branch under the other mode',
        attributionOf(branch, 'basic', { modes: MODES, resonanceMode: 'glacio_chafe' }) === 'basic');
    assert('a branch with no mode context falls back rather than guessing a half',
        attributionOf(branch, 'basic') === 'basic');
    assert('a branch whose modes name neither type falls back',
        attributionOf(branch, 'basic',
            { modes: [{ key: 'tune_rupture' }, { key: 'fusion_burst' }], resonanceMode: 'fusion_burst' }) === 'basic');
}

// ── 2. The roster's own shape ─────────────────────────────────────────────────
//
// Derived from the game's per-instance `type` tags at preprocess time. The counts
// are the contract: a new resonator shipping Echo Skill DMG changes them, and
// that should be a visible finding rather than a silent re-pricing.
{
    const echoOnly = [], branched = [], plain = [];
    for (const resonator of dataset.resonators) {
        for (const row of rowsFor(resonator.id)) {
            if (!row.dmgTypes) continue;
            if (row.dmgTypes.includes('echo')) {
                (row.dmgTypes.length === 1 ? echoOnly : branched).push(`${resonator.name}: ${row.name}`);
            } else plain.push(row);
        }
    }
    assert(`24 rows are attributed to echo ALONE (found ${echoOnly.length})`, echoOnly.length === 24);
    assert(`1 row BRANCHES between two attributions (found ${branched.length})`, branched.length === 1);
    assert('…and it is Lucilla\'s [Letting It Go] — one instance per Resonance Mode',
        branched[0]?.startsWith('Lucilla:') === true);

    const perResonator = {};
    for (const entry of echoOnly) {
        const who = entry.split(':')[0];
        perResonator[who] = (perResonator[who] ?? 0) + 1;
    }
    assert('the echo-only rows sit on exactly Sigrika 10 / Galbrena 6 / Phrolova 5 / Qiuyuan 3',
        perResonator.Sigrika === 10 && perResonator.Galbrena === 6
        && perResonator.Phrolova === 5 && perResonator.Qiuyuan === 3
        && Object.keys(perResonator).length === 4);

    // Every stated attribution is a real bucket name, and never `forte_*` —
    // Forte is provenance, not a damage type (the same boundary formulaType has).
    const VALID = new Set(['basic', 'heavy', 'liberation', 'intro', 'skill', 'echo', 'tune_rupture', 'tune_concord']);
    const bad = [];
    for (const resonator of dataset.resonators) {
        for (const row of rowsFor(resonator.id)) {
            for (const type of row.dmgTypes ?? []) if (!VALID.has(type)) bad.push(`${resonator.name}: ${row.name} → ${type}`);
        }
    }
    assert(`every stated attribution is a real bucket (${bad.join(', ') || 'all valid'})`, bad.length === 0);

    // AMBIGUITY IS NEVER RESOLVED INTO A SET. A row may state one non-echo type,
    // optionally plus echo — never two non-echo types. Two would mean this pass
    // had started applying both buckets to hits whose split it cannot see, which
    // is the very thing `ambiguous` exists to refuse.
    const twoTypes = [];
    for (const resonator of dataset.resonators) {
        for (const row of rowsFor(resonator.id)) {
            const nonEcho = (row.dmgTypes ?? []).filter(type => type !== 'echo');
            if (nonEcho.length > 1) twoTypes.push(`${resonator.name}: ${row.name}`);
        }
    }
    assert(`no row states two non-echo attributions (${twoTypes.join(', ') || 'none'})`, twoTypes.length === 0);
}

// ── 2a. Tune Rupture DMG is its own type (game tag 12, #21) ──────────────────
//
// The response rows that "deal Tune Rupture DMG" (Mornye's Particle Jet,
// Lynae's Spectral Analysis, Aemeath's Starburst and her Seraphic Duet extra
// instances) carry type 12, which `GetAttackTypeDamageBonus` (cases 0-5) reads
// as no attack-type bonus at all. They also never crit unless a kit grants a
// FIXED crit (Aemeath S6; maintainer, 2026-12-06). Reading them as their
// mechanical skillType paid them a Heavy/Skill bucket and the wielder's crit.
{
    assert('an all-type-12 row is attributed to tune_rupture, keeping its level key',
        JSON.stringify(resolveInstanceFormula([12, 12], 'forte_heavy'))
            === JSON.stringify({ formulaType: 'heavy', isEchoSkill: false, ambiguous: false, dmgTypes: ['tune_rupture'] }));
    assert('a row mixing type 12 with a bucket type keeps the bucket reading',
        JSON.stringify(resolveInstanceFormula([12, 1], 'forte_heavy').dmgTypes) === JSON.stringify(['heavy']));
    const tuneRupture = [];
    for (const resonator of dataset.resonators) {
        for (const row of rowsFor(resonator.id)) {
            if (row.dmgTypes?.includes('tune_rupture')) tuneRupture.push(`${resonator.name}: ${row.name}`);
        }
    }
    // Anna's Bloom of Voracity and Lucielle's Chambered Round since 4.0.
    assert(`the Tune Rupture rows are Mornye's, Lynae's, Aemeath's, Anna's and Lucielle's (${tuneRupture.join(', ')})`,
        tuneRupture.length > 0 && tuneRupture.every(entry => /^(Mornye|Lynae|Aemeath|Anna|Lucielle):/.test(entry)));
    assert("Aemeath's Seraphic Duet extra instance is one of them",
        rowsOfKey(1210, 'forte_heavy_seraphic_duet_bonus_dmg_per_instance')[0]?.dmgTypes?.[0] === 'tune_rupture');

    const stats = { atk: 1000, critRate: 0.5, critDmg: 2.0, dmgBonusBySkillType: { heavy: 0.5 } };
    const target = makeTarget();
    const skill = { skillType: 'forte_heavy', dmgType: 'tune_rupture', multiplier: 1, scaling: 'atk', element: 2 };
    const plain = computeDamage({ stats, skill, target });
    assert("Tune Rupture DMG does not crit on the wielder's crit stats",
        plain.expected === plain.nonCrit && plain.crit === plain.nonCrit);
    assert('…and reads no Heavy bucket', plain.breakdown.typeDmg === 0);
    const fixed = computeDamage({ stats, skill, target, context: { fixedCrit: { rate: 0.8, dmg: 2.75 } } });
    assert('a FIXED crit replaces the crit term on it (80% / 275%)',
        Math.abs(fixed.expected / fixed.nonCrit - (1 + 0.8 * 1.75)) < 1e-9);
    const ordinary = computeDamage({ stats, skill: { ...skill, dmgType: 'heavy' }, target });
    assert("the wielder's other hits keep their own crit", Math.abs(ordinary.expected / ordinary.nonCrit - 1.5) < 1e-9);
}

// ── 2b. Why the set lives on the ROW and not on the skill entry ───────────────
//
// A skillMap key can gather several damage rows (`damageIds.push`) and they need
// not share an attribution. Calcharo's Heavy Attack is the proof: two rows, one
// tagged heavy and one tagged liberation. A key-level field would have to pick
// one and would then be wrong for the other hit — which is also why a row's
// attribution legitimately differs from its key's `formulaType`.
{
    const calcharo = resonatorNamed('Calcharo');
    const rows = rowsOfKey(calcharo.id, 'heavy');
    const stated = rows.map(row => (row.dmgTypes ?? []).join('+'));
    assert('Calcharo heavy gathers 2 rows', rows.length === 2);
    assert('…tagged differently from each other (heavy and liberation)',
        stated.includes('heavy') && stated.includes('liberation'));
    assert('…while the KEY still reports one formulaType, as its level key must',
        skillMapFor(calcharo.id).heavy?.formulaType === 'heavy');
}

// ── 3. The AMBIGUOUS rows keep the behaviour they had ─────────────────────────
//
// >1 distinct non-echo type. preprocess logs them and applies nothing; stating
// their set here would start applying two buckets at once, which is a different
// correction and would arrive disguised as this one.
// The list is preprocess's own report ("Ambiguous rows … kept mechanical: 1").
// It is per ROW, which is not the same as per key: Calcharo's Heavy Attack looks
// ambiguous if you pool its two rows' hit ids, and neither row is (see 2b).
// Six more rows were on that report until #24: matchRowHits handed them another
// row's same-rate instance. Matched to their own instances, each states one type
// (tests/row-hit-ownership.test.mjs pins the instances).
{
    const AMBIGUOUS = [['Denia', 'heavy_mid_air_heavy_attack_breakdown_form']];
    let fellBack = 0, found = 0;
    for (const [name, key] of AMBIGUOUS) {
        const resonator = resonatorNamed(name);
        const rows = rowsOfKey(resonator?.id, key);
        if (rows.length) found++;
        if (rows.some(row => !row.dmgTypes)) fellBack++;
    }
    assert(`the ambiguous key still resolves (found ${found})`, found === AMBIGUOUS.length);
    assert(`…and keeps a row that states nothing (${fellBack}/1)`, fellBack === AMBIGUOUS.length);

    const FORMERLY_AMBIGUOUS = [
        ['Carlotta', 'heavy', 'heavy'],
        ['Aemeath', 'skill_sync_strike_armament_merge', 'skill'],
        ['Aemeath', 'skill_mech_4', 'basic'],
        ['Yuanwu', 'forte_heavy_thunderweaver_damage', 'basic'],
        ['Rover: Havoc', 'forte_heavy_umbra_thwackblade_damage', 'heavy'],
        ['Rover: Havoc', 'forte_heavy_umbra_lifetaker_damage', 'skill'],
    ];
    for (const [name, key, dmgType] of FORMERLY_AMBIGUOUS) {
        const rows = rowsOfKey(resonatorNamed(name)?.id, key);
        assert(`${name} ${key}: its own instances state ${dmgType}`,
            rows.length === 1 && rows[0].dmgTypes?.join(',') === dmgType);
    }
}

// ── 3b. A VARIANT row gets its own id (OPEN-ITEMS 2g) ────────────────────────
//
// A level-param key may be SUFFIXED — `15_2`, `29_5` — for a Hold version of a
// stage or a release-branch sub-move. `Number('15_2')` is NaN and NaN serialises
// to null, so every variant row of one resonator used to share the id `null`;
// `resolveSkill` finds a row by `row.id === id`, so all of them resolved to the
// FIRST. Chisa had seven, and six read a stranger's multiplier.
//
// The invariants are what this pins, not the encoding: an id must exist, and it
// must be unique WITHIN its resonator — which is the only scope that matters,
// since a row is only ever looked up inside `damageTable[resonatorId]`.
{
    let missing = 0, duplicates = [];
    for (const resonator of dataset.resonators) {
        const seen = new Set();
        for (const row of rowsFor(resonator.id)) {
            if (row.id == null) missing++;
            if (seen.has(row.id)) duplicates.push(`${resonator.name}: ${row.name}`);
            seen.add(row.id);
        }
    }
    assert(`every damage row has an id (${missing} missing)`, missing === 0);
    assert(`no two rows of one resonator share an id (${duplicates.join(', ') || 'none'})`,
        duplicates.length === 0);

    // Chisa is the case that proved it: seven variant rows, six of them reading
    // 1.1936 instead of their own value. The lv.1 figures are the game's own,
    // from her Forte Circuit and Resonance Skill nodes at node level 1.
    const chisa = resonatorNamed('Chisa');
    const CHISA_VARIANTS = [
        ['skill_serrated_loop_hold', 0.6016, 'skill'],                       // 3.76% x16
        ['forte_heavy_sawring_blitz_2_hold', 0.5350, 'liberation'],          // 5.35% x10
        ['forte_heavy_sawring_blitz_2_discordance', 0.0540, 'liberation'],   // 1.80% x3
        ['forte_heavy_sawring_blitz_3_hold', 0.4824, 'liberation'],          // 8.04% x6
        ['forte_heavy_sawring_blitz_3_falltone', 0.0540, 'liberation'],      // 1.80% x3
        ['forte_heavy_chainsaw_mode_dodge_counter', 0.4280, 'liberation'],   // 5.35% x8
        ['forte_heavy_chainsaw_mode_dodge_counter_hold', 0.5350, 'liberation'], // 5.35% x10
    ];
    for (const [key, lv1, attribution] of CHISA_VARIANTS) {
        const rows = rowsOfKey(chisa.id, key);
        assert(`Chisa ${key} resolves to exactly one row`, rows.length === 1);
        assert(`…reading its OWN lv.1 multiplier ${(lv1 * 100).toFixed(2)}%`,
            Math.abs((rows[0]?.mults?.[0] ?? 0) - lv1) < 5e-5);
        // "Sawring - Blitz DMG is considered Resonance Liberation DMG" — the six
        // Forte rows inherited `skill` from Serrated Loop Hold while they shared
        // its id, so the attribution was wrong alongside the number.
        assert(`…and its own attribution (${attribution})`,
            (rows[0]?.dmgTypes ?? [])[0] === attribution);
    }
}

// ── 4. What a hit actually collects, through the real resolveSkill path ───────
{
    const target = makeTarget();
    const withBucket = (resonatorName, key, bucket, value) => {
        const resonator = resonatorNamed(resonatorName);
        const build = createBuild(resonator);
        const base = resolveTotalStats(build, dataset);
        const stats = { ...base, dmgBonusBySkillType: { ...base.dmgBonusBySkillType, [bucket]: value } };
        const skillDef = skillMapFor(resonator.id)[key];
        return resolveSkill({ skillDef, build, dataset, stats, target, skillKey: key })?.totalExpected ?? 0;
    };
    const responds = (resonatorName, key, bucket) => {
        const plain = withBucket(resonatorName, key, '__nothing__', 0);
        const boosted = withBucket(resonatorName, key, bucket, 0.5);
        return { plain, ratio: plain > 0 ? boosted / plain : 0 };
    };

    // An all-echo row: the echo bucket pays in full, the mechanical one not at all.
    for (const [who, key, mechanical] of [
        ['Sigrika', 'forte_heavy_runic_chain_whip', 'heavy'],
        ['Sigrika', 'liberation', 'liberation'],
        ['Qiuyuan', 'skill_undaunted_wayfarer', 'skill'],
        ['Phrolova', 'liberation_hecate_2', 'liberation'],
        ['Galbrena', 'basic_4', 'basic'],
    ]) {
        const mech = responds(who, key, mechanical);
        const echo = responds(who, key, 'echo');
        assert(`${who} ${key}: +50% ${mechanical} DMG Bonus does NOT reach it`,
            mech.plain > 0 && Math.abs(mech.ratio - 1) < 1e-9);
        assert(`${who} ${key}: +50% Echo Skill DMG Bonus DOES, in full`,
            Math.abs(echo.ratio - 1.5) < 1e-9);
    }

    // Lucilla's branch: exactly ONE bucket pays, and which one is her mode's
    // answer. Never both — the client's GetAttackTypeDamageBonus is a switch.
    // Read off the breakdown rather than a damage ratio, because her kit adds a
    // base dmgBonus of its own in Echo mode and a ratio would fold the two.
    const lettingItGo = (mode, bucket) => {
        const resonator = resonatorNamed('Lucilla');
        const build = { ...createBuild(resonator), resonanceMode: mode };
        const base = resolveTotalStats(build, dataset);
        const stats = { ...base, dmgBonusBySkillType: { ...base.dmgBonusBySkillType, [bucket]: 0.5 } };
        const skillDef = skillMapFor(resonator.id).liberation_letting_it_go;
        const hit = resolveSkill({ skillDef, build, dataset, stats, target, skillKey: 'liberation_letting_it_go' })?.hits?.[0];
        return { attribution: hit?.skill?.dmgType, typeDmg: hit?.result?.breakdown?.typeDmg };
    };
    const echoMode = lettingItGo('echo', 'echo');
    const glacioMode = lettingItGo('glacio_chafe', 'basic');
    assert('Lucilla in Resonance Mode - Echo: [Letting It Go] IS Echo Skill DMG',
        echoMode.attribution === 'echo' && Math.abs(echoMode.typeDmg - 0.5) < 1e-9);
    assert('…and the Basic bucket reaches it with nothing',
        lettingItGo('echo', 'basic').typeDmg === 0);
    assert('Lucilla in Resonance Mode - Glacio Chafe: the same row IS Basic Attack DMG',
        glacioMode.attribution === 'basic' && Math.abs(glacioMode.typeDmg - 0.5) < 1e-9);
    assert('…and the Echo bucket reaches it with nothing',
        lettingItGo('glacio_chafe', 'echo').typeDmg === 0);

    // The control: an ordinary row is untouched by all of this.
    assert('an ordinary Liberation row still takes the Liberation bucket',
        Math.abs(responds('Aemeath', 'liberation_heavenfall_edict_finale', 'liberation').ratio - 1.5) < 1e-9);
    assert('…and takes nothing from the echo bucket',
        Math.abs(responds('Aemeath', 'liberation_heavenfall_edict_finale', 'echo').ratio - 1) < 1e-9);
}

// ── 5. The kit lane and the target lane read the set too ─────────────────────
//
// Five places used to compare one formulaType. The gear bucket above is one;
// these are the chain/inherent/node lane and the per-hit target lane. The
// window lane is section 6.
{
    const echoClause = [{ stat: 'skillTypeBonus', skillType: 'echo', value: 0.30 }];
    const onEcho = resolveChainInherentContext(echoClause, { element: 2, skillType: 'echo', skillKey: 'x' });
    const onLiberation = resolveChainInherentContext(echoClause, { element: 2, skillType: 'liberation', skillKey: 'x' });
    assert('an "Echo Skill DMG Bonus" clause reaches an all-echo hit (Qiuyuan\'s own node)',
        Math.abs(onEcho.dmgBonus - 0.30) < 1e-9);
    assert('…and not a Liberation-attributed hit of the same cast type',
        onLiberation.dmgBonus === 0);

    const echoAmplify = [{ stat: 'amplify', skillType: 'echo', value: 0.5 }];
    assert('an echo-scoped AMPLIFY behaves the same way',
        Math.abs(resolveChainInherentContext(echoAmplify, { element: 2, skillType: 'echo' }).amplify - 0.5) < 1e-9
        && resolveChainInherentContext(echoAmplify, { element: 2, skillType: 'basic' }).amplify === 0);

    // The NODE lens is fed the MECHANICAL type and must keep reading it —
    // multiplierUp matches the node, not the attribution.
    const nodeClause = [{ stat: 'skillTypeBonus', skillType: 'liberation', value: 0.2 }];
    assert('the node lens still compares a single mechanical type',
        Math.abs(resolveChainInherentContext(nodeClause, { element: 2, skillType: 'liberation' }).dmgBonus - 0.2) < 1e-9
        && resolveChainInherentContext(nodeClause, { element: 2, skillType: 'basic' }).dmgBonus === 0);

    // A DamageTypes-scoped target modifier (the game's own 0..5 tag → our types).
    const echoScoped = { scope: { skillTypes: ['echo'], elementIds: null }, defIgnore: 0.32 };
    assert('a DamageTypes:[5] target mod applies to an all-echo hit',
        targetModApplies(echoScoped, 'echo', 2) === true);
    assert('…and not to a Liberation-attributed hit',
        targetModApplies(echoScoped, 'liberation', 2) === false);
    assert('an unscoped target mod still applies to everything',
        targetModApplies({ scope: null, defIgnore: 0.1 }, 'basic', 2) === true);
}

// ── 6. One resolver ──────────────────────────────────────────────────────────
{
    const window = { start: 2, end: 5 };
    assert('a window covers a hit at its start, even a hair early',
        isActiveOnHit({ window }, { time: 2 }) && isActiveOnHit({ window }, { time: 2 - 1e-9 }));
    assert('…and not a hit at its end, even a hair early',
        !isActiveOnHit({ window }, { time: 5 }) && !isActiveOnHit({ window }, { time: 5 - 1e-9 }));
    assert('…and does cover a hit just inside its end', isActiveOnHit({ window }, { time: 4.99 }));

    // A clause that names its skills is scoped by the names alone, even when
    // the category read off the same clause contradicts the hit (Aemeath's
    // Heavy Attacks are Liberation-attributed).
    const named = { scope: { skillKeys: ['heavy_a'], dmgType: 'heavy' } };
    assert('named skill keys ARE the scope',
        isActiveOnHit(named, { skillKey: 'heavy_a', dmgType: 'liberation' })
        && !isActiveOnHit(named, { skillKey: 'heavy_b', dmgType: 'heavy' }));

    // The window lane reads the hit's ATTRIBUTION: an "Echo Skill DMG" window
    // reaches an all-echo row whose mechanical type is Heavy, and not a Heavy one.
    const stepWith = skill => ({
        index: 0, startTime: 3, endTime: 4, stepDamage: 100,
        resolved: { hits: [{ skill, result: { expected: 100, crit: 200, nonCrit: 50 } }] },
    });
    const echoWindow = { bonusKind: 'skillType', dmgType: 'echo', bonusPct: 0.35, start: 0, end: 10 };
    const allEcho = stepWith({ element: 2, skillType: 'heavy', dmgType: 'echo' });
    const heavy = stepWith({ element: 2, skillType: 'heavy', dmgType: 'heavy' });
    applyBuffsToSteps([allEcho, heavy], [echoWindow]);
    assert('an Echo Skill DMG window reaches an all-echo hit', Math.abs(allEcho.stepDamage - 135) < 1e-9);
    assert('…and not a Heavy-attributed hit', heavy.stepDamage === 100);
}

console.log(`dmg-attribution: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
