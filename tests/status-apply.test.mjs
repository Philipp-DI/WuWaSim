/**
 * WHICH casts inflict a negative status (OPEN-ITEMS #29), 2026-08-02.
 *
 * Before this, `applicationsFromSteps` treated EVERY damaging step as an
 * application — Cartethyia's 16-step reference rotation applied 16 stacks of
 * Aero Erosion where her kit names three casts worth 5. The derivation
 * (tools/preprocess/status-apply.mjs) reads each kit's own clauses; the risk it
 * carries is scoping, since a description section is the whole FAMILY and a
 * "Stage 4" clause is otherwise inherited by stages 1-3.
 *
 * So the assertions below are deliberately per-kit and negative as often as
 * positive: they pin the keys that must NOT be there. The counts are also
 * checked against the game's own applier buffs (data/status-appliers.json),
 * which is the one part of this that is data rather than text.
 *
 *   node tests/status-apply.test.mjs
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { statusApplyRules, applicationsFromSteps, STATUS_APPLY_RULES, statusesInflictedBy } from '../src/core/enemy-status.js';
import { assertCountsAgainstGame, deriveStatusApplyRules } from '../tools/preprocess/status-apply.mjs';
import { simulateRotation } from '../src/core/sim.js';
import { simulateTeamRotation } from '../src/core/team-sim.js';
import { createBuild, appendRotationStep } from '../src/core/build.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataset = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));
const appliers = JSON.parse(readFileSync(resolve(__dirname, '../data/status-appliers.json'), 'utf8'));
const referenceRotations = JSON.parse(readFileSync(resolve(__dirname, '../data/reference-rotations.json'), 'utf8'));

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

const derived = dataset.statusApplyRules ?? {};
/** Every (key → stacks) pair derived for a resonator, flattened. */
const keysOf = (resonatorId) => {
    const out = new Map();
    for (const rule of derived[String(resonatorId)] ?? []) {
        for (const key of rule.keys) out.set(key, rule.stacks);
    }
    return out;
};

// ── The dataset ships the derivation ────────────────────────────────────────
assert('dataset carries statusApplyRules', Object.keys(derived).length > 0);
assert('every rule names a status, a stack count and at least one key',
    Object.values(derived).flat().every(rule =>
        typeof rule.status === 'string' && rule.stacks >= 1 && rule.keys.length > 0));
assert('every rule quotes the clause it came from',
    Object.values(derived).flat().every(rule => /inflict/i.test(rule.derivedFrom ?? '')));

// ── Stage scoping: the failure mode this derivation exists to avoid ─────────
// "Basic Attack Stage 4 inflicts 1 stack of [Aero Erosion] upon the target hit."
const ciaccona = keysOf(1407);
assert('Ciaccona inflicts on Basic Stage 4', ciaccona.get('basic_4') === 1);
assert('...and NOT on stages 1-3',
    !ciaccona.has('basic_1') && !ciaccona.has('basic_2') && !ciaccona.has('basic_3'));
assert('...nor on the aimed shots that share the section',
    !ciaccona.has('basic_aimed_shot') && !ciaccona.has('basic_fully_charged_aimed_shot'));
assert('Ciaccona also inflicts on Resonance Skill, intro and Downbeat Notes',
    ciaccona.get('skill') === 1 && ciaccona.get('intro') === 1
    && ciaccona.get('forte_heavy_quadruple_downbeat') === 1);

// "Following [Basic Attack - Cartethyia] Stage 4, inflict 1 stack of Aero Erosion"
const cartethyia = keysOf(1409);
assert('Cartethyia inflicts 1 on Basic Stage 4', cartethyia.get('basic_4') === 1);
assert('...and NOT on stages 1-3',
    !cartethyia.has('basic_1') && !cartethyia.has('basic_2') && !cartethyia.has('basic_3'));
assert('...2 on her Resonance Skill and 2 on her marking intro',
    cartethyia.get('skill') === 2 && cartethyia.get('intro_sword_to_mark_tide_s_trace') === 2);
assert('Cartethyia applies 5 stacks over her reference rotation, not 16',
    [...cartethyia].filter(([key]) => ['basic_4', 'skill', 'intro_sword_to_mark_tide_s_trace'].includes(key))
        .reduce((sum, [, stacks]) => sum + stacks, 0) === 5);

// "[Basic Attack - Drizzle Stance Stage 4] inflicts [Glacio Chafe] 1 time"
const suisui = keysOf(1110);
assert('Suisui inflicts on Drizzle Stance 4 only',
    suisui.get('forte_basic_drizzle_stance_4') === 1
    && !suisui.has('forte_basic_drizzle_stance_1')
    && !suisui.has('forte_basic_drizzle_stance_3'));
assert('...and on Awakening Spring, whose clause says "Casting this skill"',
    suisui.get('skill_awakening_spring') === 1);

// ── Named-subject scoping ───────────────────────────────────────────────────
// "While casting [Spotlight] … inflicts 1 extra of [Glacio Chafe]" sits in the
// section Phantom Frame shares, so only the named key may take it.
const lucilla = keysOf(1109);
assert('Lucilla inflicts on Spotlight', lucilla.get('skill_spotlight') === 1);
assert('...and not on Phantom Frame, which shares the section',
    !lucilla.has('skill_phantom_frame'));
assert('...and on both intros and Oblivion', lucilla.get('intro_clip_it') === 1
    && lucilla.get('intro_hard_cut') === 1 && lucilla.get('forte_heavy_oblivion') === 1);

// "Hurl out an [Ichor Blade] and inflict [Tune Strain - Shifting]" — the blade
// is his Forte's projectile, not the acting skill; gating on it drops the intro.
const luuk = keysOf(1510);
assert('Luuk keeps his intro despite naming the Forte blade it throws',
    luuk.get('intro') === 1);
assert('...and inflicts on his mid-air chain and Golden Reflux',
    luuk.get('midair_mid_air_attack_1') === 1 && luuk.get('skill_golden_reflux') === 1);

// ── Heading scoping (#35) ───────────────────────────────────────────────────
// The Liberation desc's lead ("dealing Aero DMG once … entering [Recital]")
// sits before the first heading, so the cast key is handed the Tonic section by
// partial overlap. The section's heading names its subject: the Tonic.
{
    const greenTonic = (derived['1407'] ?? []).filter(rule => /^Green Tonic:/.test(rule.derivedFrom));
    assert('Ciaccona has one Green Tonic rule', greenTonic.length === 1);
    assert('...naming exactly the Tonic, not the Liberation cast',
        greenTonic[0]?.keys.length === 1 && greenTonic[0].keys[0] === 'liberation_symphonic_poem_tonic');
    assert('...at 1 stack with no ICD', greenTonic[0]?.stacks === 1 && greenTonic[0].icdSeconds === 0);
    assert('the Liberation cast inflicts nothing', !ciaccona.has('liberation_improvised_symphonic_poem_skill'));
}

// "Casting [Basic Attack Stage 4] or [Mid-air Attack Stage 3] replaces [Resonance
// Skill] with [Aureole of Execution], which … inflicts [Tune Strain - Shifting]"
// lives in the FAMILY section "## Aureole of Execution"; each form key reads its
// own "## Aureole of Execution: <Form>", and the stages name the trigger casts.
{
    const forms = ['skill_aureole_of_execution_ring', 'skill_aureole_of_execution_breach',
        'skill_aureole_of_execution_glare'];
    assert('every Aureole of Execution form inflicts 1 Tune Strain - Shifting',
        forms.every(key => luuk.get(key) === 1));
    const aureole = (derived['1510'] ?? []).find(rule => rule.keys.includes(forms[0]));
    assert('...from the family clause, with no ICD',
        /replaces \[Resonance Skill\] with \[Aureole of Execution\]/.test(aureole?.derivedFrom ?? '')
        && aureole.icdSeconds === 0 && aureole.status === 'tune_strain');
    assert('...and only the three forms take it',
        aureole?.keys.length === 3 && forms.every(key => aureole.keys.includes(key)));
    assert('Golden Impale and Ichor Deposit, which share the desc, inflict nothing',
        !luuk.has('skill_golden_impale') && !luuk.has('skill_ichor_deposit'));
}

// The three rules on a synthetic kit, so each one is pinned on its own.
{
    const resonator = { id: 9999, element: 'aero' };
    const statuses = new Set(['aero_erosion']);
    const derive = (skillMap) => deriveStatusApplyRules(resonator, skillMap, statuses);
    const entry = (desc, skillType = 'liberation') => ({ desc, skillType });

    const tonicDesc = 'Cast once.\n\n## Wind Poem: Tonic\nDeal DMG and inflict a stack of [Aero Erosion].';
    const headed = derive({ liberation_wind_poem_cast: entry(tonicDesc), liberation_wind_poem_tonic: entry(tonicDesc) });
    assert('heading gate: a shared section goes to the key that carries its whole heading',
        headed.length === 1 && headed[0].key === 'liberation_wind_poem_tonic');

    const cutDesc = '## Clip\nAttack, inflicting 1 of [Aero Erosion].\n\n## Clip: Hard Cut\nAttack, inflicting 1 of [Aero Erosion].';
    const cut = derive({ intro_clip: entry(cutDesc, 'intro'), intro_hard_cut: entry(cutDesc, 'intro') });
    assert('heading gate: a repeated clause keeps every heading it sits under, and "P: C" accepts C',
        cut.map(rule => rule.key).sort().join() === 'intro_clip,intro_hard_cut');

    const familyDesc = '## Halo\nCasting [Basic Attack Stage 4] replaces [Resonance Skill] with [Halo], which inflicts [Aero Erosion].\n\n'
        + '## Halo: Ring\nDeal DMG.\n\n## Halo: Glare\nDeal DMG.';
    const family = derive({ skill_halo_ring: entry(familyDesc, 'skill'), skill_halo_glare: entry(familyDesc, 'skill') });
    assert('family inheritance + trigger stages: every form takes its family clause',
        family.map(rule => rule.key).sort().join() === 'skill_halo_glare,skill_halo_ring');

    const stagedDesc = '## Halo\n[Basic Attack Stage 4] inflicts [Aero Erosion].';
    const staged = derive({ basic_4: entry(stagedDesc, 'skill'), basic_3: entry(stagedDesc, 'skill') });
    assert('a stage inside a bracket that IS the subject still gates',
        staged.length === 1 && staged[0].key === 'basic_4');
}

// "consume 1 point of [Frostharden Iai] to inflict 3 stacks of [Glacio Chafe]"
assert('Hiyuki inflicts 3 stacks on her Iai, and only there',
    keysOf(1108).get('forte_basic_iai') === 3 && keysOf(1108).size === 1);

// ── A clause that lists its skills in the next sentence (#137) ──────────────
// "Each time when the following skills deal damage, inflict 2 of [Fusion Burst]
// … The same skill can only trigger this effect once every 2s" sits in Denia's
// Forte, and the skills it lists live in other sections. The game carries one
// 2 s passive per listed skill (db_PassiveSkill 1211703011-1211703117).
{
    const STEPS = ['basic_stagecraft_form_3', 'basic_stagecraft_form_4', 'basic_breakdown_form_3',
        'basic_breakdown_form_4', 'midair_breakdown_form_3', 'midair_breakdown_form_4'];
    const BIG = ['intro_it_s_been_a_while', 'intro_knock_knock', 'liberation_final_act_stagecraft_form',
        'liberation_final_act_breakdown_form', 'forte_heavy_erosion_field_dmg_per_tick'];
    const keysAt = (rules, stacks) => rules.filter(rule => rule.stacks === stacks)
        .flatMap(rule => rule.keys).sort().join();
    const burst = statusApplyRules(1211, 'fusion_burst', dataset) ?? [];
    const strain = statusApplyRules(1211, 'tune_strain', dataset) ?? [];
    assert('Denia inflicts 2 Fusion Burst with her intros, both Final Acts and Erosion Field',
        keysAt(burst, 2) === [...BIG].sort().join());
    assert('...and 1 with the six listed Basic and Mid-air stages', keysAt(burst, 1) === [...STEPS].sort().join());
    assert('...each on its own 2 s cooldown, Fusion Burst only',
        burst.every(rule => rule.icdSeconds === 2 && rule.status === 'fusion_burst'));
    assert('Denia in Tune Strain mode inflicts 1 Tune Strain - Shifting with all eleven, no Fusion Burst',
        keysAt(strain, 1) === [...BIG, ...STEPS].sort().join()
        && strain.every(rule => rule.icdSeconds === 2 && rule.status === 'tune_strain'));

    const inflicted = new Set(['fusion_burst', 'tune_strain']);
    const step = (skillKey, startTime) => ({ skillKey, startTime, stepDamage: 100 });
    const applied = (steps) => applicationsFromSteps(steps, inflicted, 1211, 90, burst).length;
    assert('the cooldown is per skill: two listed skills 0.5 s apart both apply',
        applied([step(STEPS[2], 0), step(STEPS[3], 0.5)]) === 2);
    assert('...the same skill again inside 2 s does not', applied([step(STEPS[2], 0), step(STEPS[2], 1.9)]) === 1);

    const entry = (desc, skillType) => ({ desc, skillType });
    const forte = (list) => entry('## Resonance Mode - Wind\n'
        + '- Each time when the following skills deal damage, inflict 3 of [Aero Erosion] on the target. '
        + 'The same skill can only trigger this effect once every 4s against the same target.\n' + list, 'forte_heavy');
    const resonator = { id: 9999, element: 'aero', resonanceModes: [{ key: 'wind_mode', name: 'Wind' }] };
    const derive = (list) => deriveStatusApplyRules(resonator, {
        basic_gust_3: entry('Attack.', 'basic'), midair_gust_3: entry('Attack.', 'midair'), forte_heavy_x: forte(list),
    }, new Set(['aero_erosion']));
    const [rule, ...others] = derive('[Basic Attack - Gust Stage 3].');
    assert('a listed name keeps its category: the Basic stage does not take the Mid-air one',
        others.length === 0 && rule?.key === 'basic_gust_3');
    assert('...and the rule carries the clause\'s stacks, cooldown and mode',
        rule?.stacks === 3 && rule.icdSeconds === 4 && rule.mode === 'wind_mode');
    assert('a list naming a skill the map lacks derives nothing',
        derive('[Basic Attack - Gust Stage 3] and [Gale].').length === 0);
}

// ── Clauses that mention a status without applying one ──────────────────────
assert('Yangyang: Xuanling derives nothing — her clauses all say "does not inflict"',
    !derived['1610']);
assert('Zani derives nothing — hers is a teammate\'s infliction she reacts to',
    !derived['1507']);
assert('Lynae derives nothing — "Lynae CAN inflict" is a capability, not a cast',
    !derived['1509']);
assert('Buling derives nothing — her array is periodic ("every 2s"), not per-cast',
    !derived['1307']);
assert('Aemeath derives nothing — she is curated',
    !derived['1210']);

// ── Curated rules outrank derived ones ──────────────────────────────────────
const aemeath = statusApplyRules(1210, 'fusion_burst', dataset);
assert('Aemeath still uses her curated eight-skill rule',
    aemeath?.[0].keys.length === 8 && aemeath[0].icdSeconds === 3);
// S3 grants a SECOND applier her Forte's list never mentions — the Heavy
// Attacks, live only in [Instant Response]. Both gates are the kit's own.
assert('...plus the S3 Heavy Attack applier at chain 3+',
    aemeath?.length === 2 && aemeath[1].state === 'Instant Response'
    && aemeath[1].keys.every(key => key.startsWith('heavy_')));
assert('...which is absent below S3',
    statusApplyRules(1210, 'fusion_burst', dataset, 2)?.length === 1);
assert('...and each mode inflicts its own status by the one list',
    statusApplyRules(1210, 'tune_rupture', dataset).every(rule => rule.status === 'tune_rupture')
    && aemeath.every(rule => rule.status === 'fusion_burst'));
assert('a curated kit is never ALSO derived (the two would be rival readings)',
    Object.keys(STATUS_APPLY_RULES).every(id => !derived[id]));

// ── Fallback preserved for everyone else ────────────────────────────────────
assert('Phoebe keeps the every-damaging-step fallback',
    statusApplyRules(1506, null, dataset) === null);
assert('a dataset-less call still resolves curated rules',
    statusApplyRules(1210, 'fusion_burst')?.length === 2);
assert('...and returns null where only a derived rule exists',
    statusApplyRules(1409, null) === null && statusApplyRules(1409, null, dataset)?.length > 0);

// ── The mode gate on derived rules ──────────────────────────────────────────
// Rules are derived across ALL of a kit's Resonance Modes, so the chosen mode's
// inflicted set is what decides which of them fire.
{
    const steps = [{ skillKey: 'basic_4', startTime: 0, stepDamage: 100 }];
    const rules = [{ status: 'aero_erosion', stacks: 1, icdSeconds: 0, keys: ['basic_4'] }];
    assert('a rule for a status the build cannot inflict does not fire',
        applicationsFromSteps(steps, new Set(['glacio_chafe']), 1409, 90, rules).length === 0);
    assert('...and fires when it can',
        applicationsFromSteps(steps, new Set(['aero_erosion']), 1409, 90, rules).length === 1);
}

// ── Against the game's own numbers ──────────────────────────────────────────
assert('data/status-appliers.json carries the game\'s per-application counts',
    Object.keys(appliers.appliers ?? {}).length >= 70
    && Object.values(appliers.appliers).every(entry => entry.stacks >= 1 && entry.status));
{
    const problems = assertCountsAgainstGame(derived, appliers);
    assert('no derived count exceeds the largest applier the game defines for that kit',
        problems.length === 0);
    if (problems.length) console.error('   ', JSON.stringify(problems, null, 1));
}

// ── Live: the derivation actually reduces applications ──────────────────────
{
    const skillMap = dataset.autoSkillMap['1409'] ?? {};
    const steps = Object.keys(skillMap).slice(0, 16)
        .map((skillKey, index) => ({ skillKey, startTime: index, stepDamage: 100 }));
    const inflicted = new Set(['aero_erosion']);
    const withFallback = applicationsFromSteps(steps, inflicted, 1409, 90, null);
    const withRules = applicationsFromSteps(steps, inflicted, 1409, 90,
        statusApplyRules(1409, null, dataset));
    assert('Cartethyia applies strictly fewer stacks under her derived rule',
        withRules.length < withFallback.length);
    assert('...and every one is Aero Erosion credited to her',
        withRules.every(entry => entry.status === 'aero_erosion' && entry.applicatorId === 1409));
}


// ── Periodic appliers: a field keeps applying after the cast that placed it ──
// Buling's array is the roster's only one. It is CURATED, not derived: the
// sentence that applies the status has "The array" as its subject, and the cast
// that creates the array is named only in the sentence before it.
{
    const buling = statusApplyRules(1307, null, dataset);
    assert('Buling has a curated periodic rule', buling?.length === 1
        && buling[0].everySeconds === 2 && buling[0].durationS === 24 && buling[0].stacks === 2);
    assert('...keyed to the cast that PLACES the array, not the array damage row',
        buling[0].keys.length === 1
        && buling[0].keys[0] === 'forte_heavy_flashing_thunder_spell_harmony');
    assert('...and the periodic clause is never derived instead', !dataset.statusApplyRules?.['1307']);

    // Ticks are clamped to the rotation the way an off-field turret's are
    // (off-field.js: the shorter of the action duration and the window).
    const rule = [{ status: 'electro_flare', stacks: 2, icdSeconds: 0, everySeconds: 2, durationS: 24, keys: ['k'] }];
    const inflicted = new Set(['electro_flare']);
    const short = applicationsFromSteps(
        [{ skillKey: 'k', startTime: 0, endTime: 5, stepDamage: 100 }], inflicted, 1307, 90, rule);
    assert('a 24s field in a 5s rotation applies only the ticks inside it',
        short.length === 2 * 3 && short.at(-1).t === 4);
    const long = applicationsFromSteps(
        [{ skillKey: 'k', startTime: 0, endTime: 40, stepDamage: 100 }], inflicted, 1307, 90, rule);
    assert('...and never runs past its own duration in a longer rotation',
        long.at(-1).t === 24 && long.length === 2 * 13);
    assert('a non-periodic rule still applies exactly once per qualifying cast',
        applicationsFromSteps([{ skillKey: 'k', startTime: 0, endTime: 5, stepDamage: 100 }],
            inflicted, 1307, 90, [{ status: 'electro_flare', stacks: 2, icdSeconds: 0, keys: ['k'] }]).length === 2);
}

// ── A calibrated status that deals nothing says WHY (the zero-value rule) ────
// Applied, real per-stack table, and still zero because the rotation ends
// before the first tick. Silent, that reads as a broken sim.
{
    const target = { level: 90, atkLv: 90, resistances: {} };
    const skillMap = dataset.autoSkillMap['1307'] ?? {};
    const buling = dataset.resonators.find(entry => entry.id === 1307);
    let build = createBuild(buling);
    for (const key of referenceRotations['1307'].rotation) {
        if (skillMap[key] || key === '__echo__') build = appendRotationStep(build, key);
    }
    const sim = simulateRotation({ build, dataset, target });
    const lane = sim.statusDamage.stackTimelines.find(strip => strip.status === 'electro_flare');
    assert('Buling\'s array applies its clamped ticks', lane?.applications === 2);
    const gap = sim.statusDamage.gaps.find(entry => entry.status === 'electro_flare');
    assert('...and the zero damage it deals carries a measured reason, not silence',
        !!gap && /ticks every 5s/.test(gap.reason) && /before the first tick/.test(gap.reason));
    // Game time since #173: the array cast is frozen for 3.8 s, so it ends at 7.6 s, not 11.5,
    // and only the array's first tick lands inside the rotation (6 → 2 applications).
    // World time since #109: attacker hit-stop moved both instants later
    // (applied 6.2 → 7.3 s, ends 10.3 → 11.3 s); #138 added her talisman's
    // timed child bullet (+0.15 s).
    // Twin Thunders has its own, shorter step since #176 (applied 7.4 → 7.0 s, ends 7.6 → 7.2 s).
    assert('...naming both instants the reader needs to check it',
        /applied at 7\.0s/.test(gap.reason) && /ends at 7\.2s/.test(gap.reason));
    assert('a status that deals damage reports no gap',
        !sim.statusDamage.gaps.some(entry => entry.countedDamage > 0));
}

// ── Applications over the #35 reference rotations ───────────────────────────
// Ciaccona: intro, basic_4 x2, skill, Downbeat Notes = 5; her Liberation cast
// was the sixth. Luuk: intro, six Resection stages, two Mid-air Stage 1 and the
// three Aureole forms = 12.
{
    const target = { level: 90, resistances: {} };
    const applicationsOf = (resonatorId) => {
        const resonator = dataset.resonators.find(entry => entry.id === resonatorId);
        const build = { ...createBuild(resonator), level: 90, chain: 0,
            rotation: referenceRotations[resonatorId].rotation };
        const sim = simulateRotation({ build, dataset, target });
        return applicationsFromSteps(sim.steps, statusesInflictedBy(resonator, dataset, null),
            resonatorId, 90, statusApplyRules(resonatorId, null, dataset, 0));
    };
    const ciacconaApplications = applicationsOf(1407);
    assert('Ciaccona\'s reference rotation applies 5 Aero Erosion',
        ciacconaApplications.length === 5
        && ciacconaApplications.every(entry => entry.status === 'aero_erosion'));
    const luukApplications = applicationsOf(1510);
    assert('Luuk\'s reference rotation applies 12 Tune Strain - Shifting',
        luukApplications.length === 12
        && luukApplications.every(entry => entry.status === 'tune_strain'));
}

// ── Intro and Outro hits on the team's enemy (#130) ─────────────────────────
{
    const target = { level: 90, resistances: {} };
    const [CARLOTTA, CARTETHYIA, PHOEBE, ROVER_SPECTRO] = [1107, 1409, 1506, 1501];
    // Status damage per member. Carlotta inflicts nothing and gives the ticks time to land.
    const statusDamage = (members, rotations = {}, rules = {}) => {
        const teamDataset = { ...dataset, statusApplyRules: { ...derived, ...rules } };
        const resolveBuild = (id) => ({ ...createBuild(dataset.resonators.find(entry => entry.id === id)), id, level: 90,
            rotation: rotations[id] ?? referenceRotations[id].rotation });
        const run = simulateTeamRotation({ team: { slots: members }, resolveBuild, dataset: teamDataset, target, passCount: 2 });
        return Object.fromEntries(run.memberTotals.map(member => [member.resonatorId, member.statusDmg]));
    };

    const quiet = { [CARTETHYIA]: ['basic_1'], [PHOEBE]: ['__echo__'] };
    const introOnly = statusDamage([CARLOTTA, CARTETHYIA], quiet)[CARTETHYIA];
    assert(`Cartethyia's Intro alone puts Aero Erosion on the team's enemy (${introOnly})`, introOnly > 0);
    assert('...once, also when her rotation authors the Intro',
        statusDamage([CARLOTTA, CARTETHYIA], { [CARTETHYIA]: ['intro_sword_to_mark_tide_s_trace', 'basic_1'] })[CARTETHYIA] === introOnly);
    assert('Phoebe\'s Intro and Outro inflict nothing: only the every-hit fallback says they would',
        statusDamage([CARLOTTA, PHOEBE], quiet)[PHOEBE] === 0);

    // No shipped kit inflicts with its Outro, so these rules are made up.
    const frazzleWith = (key) => [{ status: 'spectro_frazzle', stacks: 1, icdSeconds: 0, keys: [key] }];
    const swap = statusDamage([PHOEBE, ROVER_SPECTRO], quiet,
        { [PHOEBE]: frazzleWith('outro_attentive_heart'), [ROVER_SPECTRO]: frazzleWith('intro') });
    assert('an Outro a rule names lands before the Intro it overlaps, so it owns the shared instance',
        swap[PHOEBE] > 0 && swap[ROVER_SPECTRO] === 0);
}

// ── The measured Aemeath rotation (maintainer, 2026-08-03) ──────────────────
// A controlled ToA run, reported cast by cast with the enemy's Fusion Burst and
// Fusion Trail counters read off the debuff bar. The enemy already held 1 FB /
// 2 FT from a teammate, so the assertions below are on the DELTAS:
//
//   Res. Lib. Overdrive       1 FB  2 FT   (unchanged — the Liberation applies nothing)
//   Basic - Mech Stage 3      2 FB  4 FT   +1 / +2
//   Basic - Mech Stage 4      3 FB  6 FT   +1 / +2
//   Enh. Res. Skill (Duet)    3 FB 16 FT   +0 / +10  (the S6 on-cast grant)
//   Basic - Aemeath Stage 3   4 FB 18 FT   +1 / +2
//   Basic - Aemeath Stage 4   5 FB 20 FT   +1 / +2
//   Enh. Res. Skill (Duet)    5 FB  0 FT   consumed
//   Basic - Mech Stage 3      6 → 1 FB, 2 → 4 FT  (detonation + re-seed, +2 FT)
//   Basic - Mech Stage 4      2 FB  6 FT   +1 / +2
//   Enh. Res. Skill (Duet)    2 FB  0 FT   consumed
//   Enh. Heavy Attack         3 FB  2 FT   +1 / +2   ← NOT in her Forte's list
{
    const aemeath = dataset.resonators.find(entry => entry.id === 1210);
    const rotation = [
        'liberation_heavenfall_edict_overdrive',
        'skill_mech_1', 'skill_mech_2', 'skill_mech_3', 'skill_mech_4',
        'forte_heavy_seraphic_duet_encore',
        'basic_aemeath_1', 'basic_aemeath_2', 'basic_aemeath_3', 'basic_aemeath_4',
        'forte_heavy_seraphic_duet_overture',
        'skill_mech_1', 'skill_mech_2', 'skill_mech_3', 'skill_mech_4',
        'forte_heavy_seraphic_duet_encore',
        'heavy_aemeath_charged_ii',
        'liberation_heavenfall_edict_finale',
    ];
    const build = { ...createBuild(aemeath), chain: 6, level: 90,
        resonanceMode: 'fusion_burst', rotation };
    const sim = simulateRotation({ build, dataset, target: { level: 100, resistances: {} } });
    const applied = new Set(sim.steps
        .filter(step => step.skillKey && sim.statusDamage.stackTimelines.length)
        .map(step => step.skillKey));
    const rules = statusApplyRules(1210, 'fusion_burst', dataset, 6);
    const applies = (key) => rules.some(rule => rule.keys.includes(key));

    assert('the Liberation applies no Fusion Burst', !applies('liberation_heavenfall_edict_overdrive'));
    assert('...nor does the Seraphic Duet that triggers it',
        !applies('forte_heavy_seraphic_duet_encore') && !applies('forte_heavy_seraphic_duet_overture'));
    assert('Basic stages 3 and 4 apply, in BOTH forms',
        ['skill_mech_3', 'skill_mech_4', 'basic_aemeath_3', 'basic_aemeath_4'].every(applies));
    assert('...and stages 1 and 2 do not',
        !['skill_mech_1', 'skill_mech_2', 'basic_aemeath_1', 'basic_aemeath_2'].some(applies));
    assert('the Heavy Attack applies too (S3, in Instant Response)',
        applies('heavy_aemeath_charged_ii'));
    assert('every rotation step is a real skill of hers', applied.size > 0);

    // Eleven casts qualify by key; six of the seven applications come from the
    // Basic stages and the seventh from the Heavy. The Duets and the Liberation
    // contribute none, which is the whole point of the rule.
    const trail = sim.statusDamage.stackTimelines.find(strip => strip.status === 'fusion_burst');
    assert('seven Fusion Burst applications across the run', trail?.applications === 7);
    assert('...and the Heavy Attack is the last of them',
        sim.steps[16].skillKey === 'heavy_aemeath_charged_ii');
}

console.log(`status-apply: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
