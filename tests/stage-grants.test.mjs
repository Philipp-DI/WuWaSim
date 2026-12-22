/**
 * Stage-entry grants, swap-in combo entry, and curated resources
 * (rotation-rules.js STAGE_GRANTS / SWAP_IN_ENTRY / RESOURCE_DEFS +
 * rotation-graph.js analyzeRotation), 2026-07-05.
 *
 *   node tests/stage-grants.test.mjs
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { analyzeRotation, validateRotation } from '../src/core/rotation-graph.js';
import { ECHO_STEP_KEY, TUNE_BREAK_STEP_KEY } from '../src/core/sim.js';
import { computeResourceTimeline } from '../src/core/rotation-resources.js';
import {
    STAGE_GRANTS, SWAP_IN_ENTRY, RESOURCE_DEFS, STATE_DEFS,
    rulesForResonator, stageGrantsForResonator, swapInEntryForResonator,
    resourceDefsForResonator, stateDefsForResonator,
} from '../src/core/rotation-rules.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const d = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));
const refs = JSON.parse(readFileSync(resolve(__dirname, '../data/reference-rotations.json'), 'utf8'));

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

const analyze = (rid, rotation) => analyzeRotation(rotation, {
    rules: rulesForResonator(rid),
    skillMap: d.autoSkillMap[String(rid)],
    grants: stageGrantsForResonator(rid),
    swapInEntry: swapInEntryForResonator(rid),
    resources: computeResourceTimeline(rotation, resourceDefsForResonator(rid)),
    stateDefs: stateDefsForResonator(rid),
});

// ── Data integrity: every referenced key/state exists in the dataset ─────────
{
    for (const [idStr, grants] of Object.entries(STAGE_GRANTS)) {
        const sm = d.autoSkillMap[idStr];
        assert(`STAGE_GRANTS ${idStr}: resonator has a skill map`, !!sm);
        if (!sm) continue;
        for (const [key, g] of Object.entries(grants)) {
            assert(`STAGE_GRANTS ${idStr}.${key}: grantee key exists`, !!sm[key]);
            assert(`STAGE_GRANTS ${idStr}.${key}: has a note`, typeof g.note === 'string' && g.note.length > 0);
            for (const a of g.after ?? []) {
                assert(`STAGE_GRANTS ${idStr}.${key}: after-key ${a} exists`, !!sm[a]);
            }
            if (g.state) {
                const states = (STATE_DEFS[Number(idStr)] ?? []).map(s => s.name.toLowerCase());
                assert(`STAGE_GRANTS ${idStr}.${key}: state '${g.state}' defined in STATE_DEFS`,
                    states.some(s => s === g.state || s.includes(g.state) || g.state.includes(s)));
            }
            if (g.resource) {
                const names = (RESOURCE_DEFS[Number(idStr)] ?? []).map(r => r.name);
                assert(`STAGE_GRANTS ${idStr}.${key}: resource '${g.resource.name}' defined`,
                    names.includes(g.resource.name));
            }
        }
    }
    for (const [idStr, entry] of Object.entries(SWAP_IN_ENTRY)) {
        assert(`SWAP_IN_ENTRY ${idStr}: resonator exists`, !!d.resonators.find(r => r.id === Number(idStr)));
        assert(`SWAP_IN_ENTRY ${idStr}: preSeen is a non-empty stage list`,
            Array.isArray(entry.preSeen) && entry.preSeen.length > 0 && entry.preSeen.every(Number.isInteger));
    }
    for (const [idStr, defs] of Object.entries(RESOURCE_DEFS)) {
        const sm = d.autoSkillMap[idStr];
        for (const def of defs) {
            for (const k of Object.keys(def.gains ?? {})) {
                // The Echo cast and the Tune Break response are real rotation steps
                // with no `autoSkillMap` entry, and a gauge may legitimately be fed
                // by one — Galbrena's Afterflame gains on an Echo Skill CAST. Named
                // explicitly so a typo in a real key is still caught.
                assert(`RESOURCE_DEFS ${idStr} '${def.name}': gain key ${k} exists`,
                    !!sm?.[k] || k === ECHO_STEP_KEY || k === TUNE_BREAK_STEP_KEY);
            }
            for (const k of def.spendAll ?? []) {
                assert(`RESOURCE_DEFS ${idStr} '${def.name}': spendAll key ${k} exists`, !!sm?.[k]);
            }
        }
    }
}

// ── Denia: intro grants Stagecraft Stage 4 (the originally reported bug) ─────
{
    const withIntro = analyze(1211, ['intro_it_s_been_a_while', 'basic_stagecraft_form_4']);
    assert('Denia: intro → Stage 4 no longer warns', withIntro.warnings.length === 0);
    assert('Denia: intro → Stage 4 emits an after-chip',
        withIntro.chips.some(c => c.skillKey === 'basic_stagecraft_form_4' && c.kind === 'after'));

    const bare = analyze(1211, ['skill_phantom_bubble_stagecraft_form', 'basic_stagecraft_form_4']);
    assert('Denia: Stage 4 without a granting cast still warns',
        bare.warnings.some(w => w.skillKey === 'basic_stagecraft_form_4'));
}

// ── Brant: Interlude Applause license survives intermediate casts, once ──────
{
    const licensed = analyze(1206, ['intro', 'skill_plunging_attack', 'liberation', 'midair_mid_air_attack_2']);
    assert('Brant: intro license reaches Mid-air 2 across intermediate casts', licensed.warnings.length === 0);
    assert('Brant: license emits a state-chip',
        licensed.chips.some(c => c.skillKey === 'midair_mid_air_attack_2' && c.kind === 'state'));

    const consumed = analyze(1206, ['intro', 'midair_mid_air_attack_2', 'liberation', 'midair_mid_air_attack_2']);
    assert('Brant: the license is CONSUMED by the first mid-air attack',
        consumed.warnings.some(w => w.index === 3 && w.skillKey === 'midair_mid_air_attack_2'));

    const unlicensed = analyze(1206, ['skill_plunging_attack', 'midair_mid_air_attack_2']);
    assert('Brant: Mid-air 2 without intro warns',
        unlicensed.warnings.some(w => w.skillKey === 'midair_mid_air_attack_2'));
}

// ── Sigrika: Full Stop resource gate ─────────────────────────────────────────
{
    const withResource = analyze(1412, ['forte_heavy_runic_chain_whip', 'liberation', 'basic_2']);
    assert('Sigrika: ≥50 Full Stop legalizes Basic Stage 2', withResource.warnings.length === 0);
    assert('Sigrika: resource chip emitted',
        withResource.chips.some(c => c.kind === 'resource'));

    const noResource = analyze(1412, ['liberation', 'basic_2']);
    assert('Sigrika: Basic 2 with 0 Full Stop and no granting cast warns',
        noResource.warnings.some(w => w.skillKey === 'basic_2'));

    const spent = analyze(1412, ['forte_heavy_runic_chain_whip',
        'forte_heavy_forte_circuit_learn_my_true_name', 'basic_2']);
    assert('Sigrika: Learn My True Name consumes all Full Stop → Basic 2 warns again',
        spent.warnings.some(w => w.skillKey === 'basic_2'));
}

// ── Swap-in combo entry (maintainer-verified in-game 2026-07-05) ─────────────
{
    const yy3 = analyze(1402, ['basic_3', 'heavy']);
    assert('Yangyang: rotation starting at Basic 3 is legal (stages 1–2 pre-seen)', yy3.warnings.length === 0);
    assert('Yangyang: swap-in chip emitted', yy3.chips.some(c => c.kind === 'swapIn'));

    const yy4 = analyze(1402, ['basic_4']);
    assert('Yangyang: starting at Basic 4 still warns (entry is at Stage 3)',
        yy4.warnings.some(w => w.skillKey === 'basic_4'));

    // Chisa explicitly does NOT have the swap-in entry.
    const chisa = analyze(1508, ['basic_2']);
    assert('Chisa: bare Basic 2 start still warns (no swap-in entry)',
        chisa.warnings.some(w => w.skillKey === 'basic_2'));
}

// ── Rule-covered keys don't double-warn from the stage heuristic ─────────────
{
    const cant = analyze(1607, ['forte_heavy_phantom_sting_2']);
    const forKey = cant.warnings.filter(w => w.skillKey === 'forte_heavy_phantom_sting_2');
    assert('Cantarella: unsatisfied Phantom Sting 2 warns exactly ONCE (rule, not rule+stage)',
        forKey.length === 1 && forKey[0].gate !== 'sequence');
}

// ── validateRotation stays back-compatible (warnings only, no grants) ────────
{
    const legacy = validateRotation(['intro_it_s_been_a_while', 'basic_stagecraft_form_4'],
        rulesForResonator(1211), d.autoSkillMap['1211']);
    assert('validateRotation (legacy, grant-blind) still warns on Denia Stage 4',
        legacy.some(w => w.skillKey === 'basic_stagecraft_form_4'));
}

// ── Reference-rotation canary: ZERO warnings across all curated rotations ────
// (Prydwen rotations are community/expert-verified — the maintainer confirmed
// the last two open cases in-game on 2026-07-05: Yinlin intro→BA4 and Danjin
// skill→BA2 are real, undocumented interactions, now curated as grants.)
{
    const open = [];
    for (const [id, ref] of Object.entries(refs)) {
        const rot = ref.rotation ?? ref;
        if (!Array.isArray(rot)) continue;
        for (const w of analyze(Number(id), rot).warnings) {
            open.push(`${id}:${w.skillKey}`);
        }
    }
    assert(`reference rotations: zero warnings (got: ${open.join(', ') || 'none'})`, open.length === 0);
}

// ── Maintainer-verified undocumented grants (2026-07-05) ─────────────────────
{
    const yinlin = analyze(1302, ['intro', 'basic_4']);
    assert('Yinlin: intro → Basic 4 is legal (verified in-game)', yinlin.warnings.length === 0);
    assert('Yinlin: grant chip emitted', yinlin.chips.some(c => c.skillKey === 'basic_4' && c.kind === 'after'));

    const danjin = analyze(1602, ['skill_carmine_gleam_damage', 'basic_2']);
    assert('Danjin: Carmine Gleam → Basic 2 is legal (verified in-game)', danjin.warnings.length === 0);
    assert('Danjin: Basic 2 without the weave still warns',
        analyze(1602, ['liberation_consecutive_attack', 'basic_2']).warnings.some(w => w.skillKey === 'basic_2'));
}

// ── Chain slots from the game's own 普攻N tag (P4) ───────────────────────────
// The naming heuristic reads a stage off the KEY. 41 keys occupy a chain slot
// without saying so in their name — dodge counters, intro attacks, enhanced
// basics — and the game tags every one of them. Using that tag legalizes real
// chains that previously warned, per character, with no curation.
{
    const chainChips = (rid, rotation) =>
        (analyze(rid, rotation).chips ?? []).filter(chip => chip.kind === 'chainTag');
    const sequenceWarnings = (rid, rotation) =>
        (analyze(rid, rotation).warnings ?? []).filter(warning => warning.gate === 'sequence');

    assert('the dataset carries the game\'s chain tag',
        Object.values(d.autoSkillMap).flatMap(map => Object.values(map))
            .filter(def => def.chainStage > 0).length > 20);

    // Sanhua's dodge counter is tagged 普攻2, so Stage 3 follows it legally.
    assert('a dodge counter tagged as a chain slot legalizes the next stage',
        sequenceWarnings(1102, ['basic_dodge_counter', 'basic_3']).length === 0);
    assert('and the legalization is visible as a chip naming its source',
        chainChips(1102, ['basic_dodge_counter', 'basic_3'])[0]?.source?.includes('Dodge Counter'));

    // The slot is per character — Yinlin's is 普攻3, not 普攻2.
    assert('the slot is per character, read from that character\'s own tag',
        sequenceWarnings(1304, ['basic_dodge_counter', 'basic_4']).length === 0
        && sequenceWarnings(1304, ['basic_dodge_counter', 'basic_3']).length === 1);

    // The tag says which slot a key OCCUPIES, never that a cast happened.
    assert('the tag does not fabricate a cast — Stage 3 alone still warns',
        sequenceWarnings(1102, ['basic_3']).length === 1);
    assert('it fills only its own slot — skipping a stage still warns',
        sequenceWarnings(1102, ['basic_dodge_counter', 'basic_4']).length === 1);
    assert('a slot-filler cast LATER does not legalize an earlier stage',
        sequenceWarnings(1102, ['basic_3', 'basic_dodge_counter']).length === 1);

    // Shipped rotations must not silently change meaning. They were already
    // clean under the full context (curated resources and states legalize the
    // two entries a reduced context flags), so this is a no-regression guard,
    // not a claim that the tag fixed anything here — its value is in
    // user-authored chains the curation never covered.
    let sequenceTotal = 0;
    for (const [rid, entry] of Object.entries(refs.rotations ?? refs)) {
        const steps = Array.isArray(entry) ? entry : (entry.rotation ?? entry.steps ?? []);
        if (!Array.isArray(steps) || !steps.length) continue;
        sequenceTotal += sequenceWarnings(Number(rid),
            steps.map(step => typeof step === 'string' ? step : step.key)).length;
    }
    assert('reference rotations stay free of sequence warnings', sequenceTotal === 0);
}

// ── Intro → attack-chain stage grants stated in the Intro's own text (#77) ───
// Each row quotes the game text in autoSkillMap.<id>.<intro>.desc. A grant is
// keyed to the exact Intro variant that states it, so a sibling variant
// without the sentence still warns.
{
    const introGrants = [
        // "Clip It: Hard Cut … [Normal Attack] shortly after … [Basic Attack - Tracing Forms Stage 3]"
        [1109, 'intro_hard_cut', 'liberation_tracing_forms_3'],
        // "[Normal Attack] following Intro Skill [Try Focusing, Eh?] to cast [Mid-air Attack Stage 3]"
        [1207, 'intro_skill_damage', 'midair_mid_air_attack_3'],
        // "hold [Normal Attack] shortly after … [Basic Attack - Drink Soul Stage 2]" / "… Devil's Bane Stage 2"
        [1212, 'intro', 'basic_drink_soul_2'],
        [1212, 'intro', 'basic_devil_s_bane_2'],
        // Answering Form: Stage 3 (Resonance Mode - Unison) / Stage 4 (Electro Flare); Manifold Unison → Stage 3
        [1311, 'intro_answering_form_dmg_in_resonance_mode_unison', 'basic_answering_form_3'],
        [1311, 'intro_answering_form_dmg_in_resonance_mode_electro_flare', 'basic_answering_form_4'],
        [1311, 'intro_answering_form_manifold_unison', 'basic_answering_form_3'],
        // Thunder Rending / Whirling Thunder (Unison) → "[Basic Attack - Unfurled Canopy: Whirling Thunder Stage 2]"
        [1312, 'intro_unfurled_canopy_thunder_rending', 'basic_unfurled_canopy_whirling_thunder_2'],
        [1312, 'intro_unfurled_canopy_whirling_thunder_unison', 'basic_unfurled_canopy_whirling_thunder_2'],
        // Lucy: not in Algorithm Compaction → Basic Stage 2; in it → Thread Shredding Stage 2
        [1511, 'intro_outdated_hallucination', 'basic_2'],
        [1511, 'intro_outdated_hallucination', 'basic_thread_shredding_2'],
        // Aemeath: Songs → NA → Aemeath Stage 3, → Form Switch → Mech Stage 3;
        // Debut → NA → Mech Stage 3, → Form Switch → Aemeath Stage 3
        [1210, 'intro_songs_across_the_universe', 'basic_aemeath_3'],
        [1210, 'intro_songs_across_the_universe', 'skill_mech_3'],
        [1210, 'intro_debut_of_meteoric_radiance', 'skill_mech_3'],
        [1210, 'intro_debut_of_meteoric_radiance', 'basic_aemeath_3'],
        // Cartethyia: Fleurdelys - Sword to Call for Freedom → "[Basic Attack - Fleurdelys Stage 2]"
        [1409, 'intro_sword_to_call_for_freedom', 'forte_basic_2'],
    ];
    for (const [rid, intro, target] of introGrants) {
        const result = analyze(rid, [intro, target]);
        assert(`${rid}: ${intro} → ${target} is legal`,
            !result.warnings.some(w => w.skillKey === target));
        assert(`${rid}: ${intro} → ${target} shows an after-chip`,
            result.chips.some(c => c.skillKey === target && c.kind === 'after'));
    }

    // Variants whose text states no such grant keep warning.
    const notGranted = [
        [1207, 'intro_nowhere_to_run', 'midair_mid_air_attack_3'],
        [1311, 'intro_answering_form_dmg_in_resonance_mode_unison', 'basic_answering_form_4'],
        [1109, 'intro_clip_it', 'liberation_tracing_forms_3'],
        // Rebecca: the 3.5 data refresh (2bc11e0) dropped the "[Basic Attack -
        // Guts] Stage 2" sentence from both the Skill and the Intro text.
        [1308, 'intro_yo_it_s_big_boomin_time', 'basic_guts_2'],
        [1308, 'skill_it_s_big_boomin_time', 'basic_guts_2'],
    ];
    for (const [rid, cast, target] of notGranted) {
        assert(`${rid}: ${cast} → ${target} still warns (no grant in the text)`,
            analyze(rid, [cast, target]).warnings.some(w => w.skillKey === target));
    }
}

console.log(`\nstage-grants: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
