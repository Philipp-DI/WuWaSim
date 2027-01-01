/**
 * Resource (gauge) timeline + gauge-scaled buffs, 2026-07-31.
 *
 * The third stack source: a curated non-energy gauge (rotation-rules.js
 * RESOURCE_DEFS) whose per-step level scales a buff. Changli's Enflamement is
 * the worked case — the kit states the whole mechanic in her Forte Circuit text
 * ("Changli can hold up to 4 stacks", +1 per True Sight Conquest/Charge, +4 per
 * Resonance Liberation, all consumed by Heavy Attack Flaming Sacrifice) while
 * the buff itself lives in an inherent skill that mentions none of it.
 *
 * Runs against the real dataset and her real reference rotation.
 *
 *   node tests/rotation-resources.test.mjs
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { computeResourceConsumption, computeResourceEndLedgers, computeResourceEndLevels, computeResourceTickPhases, computeResourceTimeline, creditGaugeIncome, resourceConsumedAt, resourceLevelAt } from '../src/core/rotation-resources.js';
import { RESOURCE_DEFS, resourceDefsForResonator } from '../src/core/rotation-rules.js';
import { effectsActiveAtStepDetailed, unlockedEffects } from '../src/core/buffs.js';
import { createBuild, setChain } from '../src/core/build.js';
import { ECHO_STEP_KEY, phraseTypesForStep, simulateRotation, TUNE_BREAK_STEP_KEY } from '../src/core/sim.js';
import { DEFAULT_TARGET } from '../src/core/target.js';
import { simulateTeamRotation } from '../src/core/team-sim.js';
import { createTeam, setTeamSlot } from '../src/core/team.js';
import { representativeMemberBuild } from '../tools/optimize/team-rank.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataset = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));
const references = JSON.parse(readFileSync(resolve(__dirname, '../data/reference-rotations.json'), 'utf8'));
const rotationsById = references.rotations ?? references;

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

// ── computeResourceTimeline: entering level, spend-before-gain, cap ──────────
{
    const def = [{ name: 'Gauge', cap: 4, gains: { add: 1, big: 4 }, spendAll: ['burn'] }];
    const levels = (rotation) => computeResourceTimeline(rotation, def).get('gauge');

    assert('an empty rotation yields an empty timeline', levels([]).length === 0);
    assert('a step ENTERS at the level before its own gain',
        JSON.stringify(levels(['add', 'add', 'add'])) === JSON.stringify([0, 1, 2]));
    assert('gains clamp at the cap',
        JSON.stringify(levels(['big', 'big', 'add'])) === JSON.stringify([0, 4, 4]));
    assert('a spendAll step enters holding its stacks, and the NEXT step sees zero',
        JSON.stringify(levels(['big', 'burn', 'add'])) === JSON.stringify([0, 4, 0]));
    assert('spends apply before gains within one step',
        JSON.stringify(computeResourceTimeline(['big', 'both'],
            [{ name: 'G', cap: 9, gains: { big: 4, both: 1 }, spendAll: ['both'] }]).get('g')) === JSON.stringify([0, 4]));
    assert('an unlisted skill key moves nothing',
        JSON.stringify(levels(['add', 'unrelated', 'add'])) === JSON.stringify([0, 1, 1]));
    assert('no definitions → an empty map', computeResourceTimeline(['add'], []).size === 0);

    // resourceLevelAt: null (no such gauge) must stay distinct from 0 (empty).
    const timeline = computeResourceTimeline(['add'], def);
    assert('a known gauge at a known step reads its level', resourceLevelAt(timeline, 'Gauge', 0) === 0);
    assert('gauge lookup is case-insensitive', resourceLevelAt(timeline, 'gAuGe', 0) === 0);
    assert('an UNDEFINED gauge reads null, not 0', resourceLevelAt(timeline, 'Nonexistent', 0) === null);
    assert('a step past the end reads null', resourceLevelAt(timeline, 'Gauge', 99) === null);
    assert('a missing timeline reads null', resourceLevelAt(null, 'Gauge', 0) === null);

    // computeResourceConsumption / resourceConsumedAt: the same walk, reporting
    // what each step SPENDS rather than what it enters holding.
    const spentOn = (rotation) => computeResourceConsumption(rotation, def).get('gauge');
    assert('a step that spends nothing consumes 0',
        JSON.stringify(spentOn(['add', 'add'])) === JSON.stringify([0, 0]));
    assert('a spendAll step consumes exactly what it entered holding',
        JSON.stringify(spentOn(['big', 'burn', 'add'])) === JSON.stringify([0, 4, 0]));
    assert('spending an empty gauge consumes 0, not a negative',
        JSON.stringify(spentOn(['burn'])) === JSON.stringify([0]));
    assert('a fixed spend takes only what is there',
        JSON.stringify(computeResourceConsumption(['add', 'take'],
            [{ name: 'G', cap: 9, gains: { add: 1 }, spend: { take: 5 } }]).get('g')) === JSON.stringify([0, 1]));
    assert('a step that both spends and gains consumes what it ENTERED with',
        JSON.stringify(computeResourceConsumption(['big', 'both'],
            [{ name: 'G', cap: 9, gains: { big: 4, both: 1 }, spendAll: ['both'] }]).get('g')) === JSON.stringify([0, 4]));

    const consumption = computeResourceConsumption(['big', 'burn'], def);
    assert('resourceConsumedAt reads the spending step', resourceConsumedAt(consumption, 'Gauge', 1) === 4);
    assert('consumption lookup is case-insensitive', resourceConsumedAt(consumption, 'gAuGe', 1) === 4);
    // Unlike resourceLevelAt, an unknown gauge is 0 rather than null: an
    // unmodelled gauge is one nothing spends, and 0 is the safe direction.
    assert('an UNDEFINED gauge consumes 0, never null', resourceConsumedAt(consumption, 'Nonexistent', 0) === 0);
    assert('a step past the end consumes 0', resourceConsumedAt(consumption, 'Gauge', 99) === 0);
    assert('a missing consumption map consumes 0', resourceConsumedAt(null, 'Gauge', 0) === 0);
}

// ── Data integrity: every curated def references real skill keys ────────────
{
    for (const [idString, defs] of Object.entries(RESOURCE_DEFS)) {
        const skillMap = dataset.autoSkillMap[idString];
        assert(`RESOURCE_DEFS ${idString}: the resonator has a skill map`, !!skillMap);
        if (!skillMap) continue;
        for (const def of defs) {
            assert(`RESOURCE_DEFS ${idString} '${def.name}': cap is a positive number`,
                typeof def.cap === 'number' && def.cap > 0);
            assert(`RESOURCE_DEFS ${idString} '${def.name}': has income (a cast gain, a tick, a hit, an echo cast or another gauge's spend)`,
                [def, ...Object.values(def.chainOverrides ?? {})].some(({ gains, gainsAtStart }) => Object.keys({ ...gains, ...gainsAtStart }).length > 0)
                || Object.keys(resourceDefsForResonator(Number(idString), dataset, 6).find(entry => entry.name === def.name)?.hitGains ?? {}).length > 0
                || def.tick?.period > 0 || !!def.onDamage || !!def.onEchoCast
                || [def.fromConsumed, def.gainOnSpend].some(link => link && defs.some(source => [source.name, source.onFull?.name].includes(link.gauge))));
            for (const key of [...(def.onDamage ?? []).flatMap(rule => rule.skillKeys ?? []),
                ...Object.values(def.chainOverrides ?? {}).flatMap(({ gains, gainsAtStart, spendAll }) => [...Object.keys({ ...gains, ...gainsAtStart }), ...(spendAll ?? [])])]) {
                assert(`RESOURCE_DEFS ${idString} '${def.name}': key '${key}' exists`, !!skillMap[key]);
            }
            for (const [key, amount] of Object.entries(def.gains ?? {})) {
                // Two rotation steps are SYNTHETIC — the Echo cast and the Tune
                // Break response are real steps with no `autoSkillMap` entry
                // (the same reason `phraseTypesForStep` special-cases them). A
                // gauge may legitimately be fed by one: Galbrena's Afterflame
                // gains on an Echo Skill CAST. They are listed explicitly rather
                // than the check being relaxed, so a typo is still caught.
                assert(`RESOURCE_DEFS ${idString} '${def.name}': gain key ${key} exists`,
                    !!skillMap[key] || key === ECHO_STEP_KEY || key === TUNE_BREAK_STEP_KEY);
                assert(`RESOURCE_DEFS ${idString} '${def.name}': gain ${key} is positive`, amount > 0);
            }
            for (const key of def.spendAll ?? []) {
                assert(`RESOURCE_DEFS ${idString} '${def.name}': spendAll key ${key} exists`, !!skillMap[key]);
            }
        }
    }
}

// ── The game's own gauge caps back the curated ones ─────────────────────────
// tools/extract-forte.mjs reads SpecialEnergy{N}Max out of the BinData
// baseproperty table for every channel a resonator owns, and preprocess stamps
// it onto the resonator. A curated gauge that declares a `channel` must agree
// with that number: the point is that a stack cap is the game's, not one read
// out of kit text by a regex, and that a hand-written literal cannot drift.
{
    const capsFor = (id) => dataset.resonators.find(resonator => resonator.id === Number(id))?.specialEnergyCaps ?? null;

    assert('the dataset carries per-channel gauge caps',
        dataset.resonators.filter(resonator => resonator.specialEnergyCaps).length > 0);

    let channelDefs = 0;
    for (const [idString, defs] of Object.entries(RESOURCE_DEFS)) {
        for (const def of defs) {
            if (def.channel == null) continue;
            channelDefs++;
            const rawGameCap = capsFor(idString)?.[def.channel];
            assert(`${idString} '${def.name}': channel ${def.channel} has a cap in the game data`, rawGameCap != null);
            const gameCap = rawGameCap != null ? rawGameCap / (def.unit ?? 1) : null;
            assert(`${idString} '${def.name}': curated cap ${def.cap} matches the game's SpecialEnergy${def.channel}Max`
                + ` (${rawGameCap}${def.unit ? ` / unit ${def.unit}` : ''} = ${gameCap})`,
                gameCap === def.cap);
        }
    }
    assert('at least one curated gauge is backed by a game channel', channelDefs >= 1);

    // Resolving WITH the dataset takes the cap from the game; resolving without
    // it falls back to the literal. Both must agree, which is the guard above.
    const fromData = resourceDefsForResonator(1205, dataset)[0];
    const fromLiteral = resourceDefsForResonator(1205)[0];
    assert('Changli Enflamement cap resolves to 4 from the game data', fromData.cap === 4);
    assert('and the offline fallback agrees', fromLiteral.cap === fromData.cap);
    assert('resolving with a dataset does not disturb gains',
        JSON.stringify(fromData.gains) === JSON.stringify(fromLiteral.gains));
    assert('an unknown resonator still returns an empty array',
        resourceDefsForResonator(999999, dataset).length === 0);

    // Independent spot-checks of the extraction itself, against numbers stated
    // in the kits: Youhu's Sky Blue stacks 4, and Lynae's Lumiflow gate reads
    // "at least 120 points" — both are that resonator's declared channel cap.
    assert("Youhu owns a channel capped at 4 (Sky Blue's stack limit)",
        Object.values(capsFor(1106) ?? {}).includes(4));
    assert("Lynae owns a channel capped at 120 (Lumiflow's stated gate)",
        Object.values(capsFor(1509) ?? {}).includes(120));
}

// ── Extracted gauges (data/gauge-defs.json) under the curated overlay ───────
{
    const resonatorsWithGauges = dataset.resonators.filter(resonator => resonator.gauges?.length);
    assert('the dataset carries extracted gauges for at least 55 of 60 resonators',
        resonatorsWithGauges.length >= 55);
    for (const resonator of resonatorsWithGauges) {
        const channels = resourceDefsForResonator(resonator.id, dataset)
            .flatMap(def => [def.channel, def.onFull?.channel]).filter(channel => channel != null);
        assert(`${resonator.id}: every extracted channel resolves to exactly one gauge`,
            resonator.gauges.every(gauge => channels.filter(channel => channel === gauge.channel).length === 1));
    }

    const denia = resourceDefsForResonator(1211, dataset);
    assert('a curated gauge outranks the extracted one on its channel',
        JSON.stringify(denia.map(def => def.name)) === JSON.stringify(['Dark Core', 'Void Particle', 'Conformal Charge']));

    const jianxin = resourceDefsForResonator(1405, dataset);
    assert('an uncurated gauge is named by its channel', jianxin.length === 1 && jianxin[0].name === 'SpecialEnergy1');
    assert('and takes its cap and casts from the game',
        jianxin[0]?.cap === 120 && jianxin[0]?.gains?.skill_chi_counter_damage === 25
        && jianxin[0]?.spend?.forte_heavy_yielding_pull_damage === 120);
    const levels = computeResourceTimeline(['skill_chi_counter_damage', 'forte_heavy_yielding_pull_damage', 'basic_1'], jianxin)
        .get('specialenergy1');
    assert('and walks like any other gauge', JSON.stringify(levels) === JSON.stringify([0, 25, 0]));

    assert('offline, only the curated gauges resolve', resourceDefsForResonator(1405).length === 0);
}

// ── Income on a bullet HIT (gauge-defs `hitGains`, #18) ─────────────────────
{
    const def = [{ name: 'Gauge', cap: 4, gains: { cast: 1 }, hitGains: { cast: 1, swing: 2 }, spendAll: ['burn'] }];
    const levels = computeResourceTimeline(['swing', 'cast', 'burn', 'cast'], def).get('gauge');
    assert(`a hit grant pays on its cast beside the cast grant, under the cap (${JSON.stringify(levels)})`,
        JSON.stringify(levels) === JSON.stringify([0, 2, 4, 0]));

    // Changli's True Sight income is read from her bullets (1205005011/110 ->
    // buff 1205104003, +1 SpecialEnergy1), not restated in RESOURCE_DEFS.
    const enflamement = resourceDefsForResonator(1205, dataset)[0];
    assert('Changli: the bullet lane gives +1 Enflamement per True Sight Conquest and Charge',
        enflamement.hitGains?.skill_true_sight_conquest === 1 && enflamement.hitGains?.skill_true_sight_charge === 1);
    assert('Changli: the curated gains no longer restate them (no double count)',
        !('skill_true_sight_conquest' in (enflamement.gains ?? {})) && !('skill_true_sight_charge' in (enflamement.gains ?? {})));

    // Lupa's bullet 120760201 grant is held behind tag 共鸣.共鸣6 (her S6).
    const feralFang = (chain) => resourceDefsForResonator(1207, dataset, chain)
        .find(gauge => gauge.channel === 1)?.hitGains?.skill_feral_fang;
    assert(`a chain-tagged hit grant is withheld below its chain (S0 ${feralFang(0)}, S6 ${feralFang(6)})`,
        feralFang(0) === undefined && feralFang(6) === 10000);

    // Zani's Breakthrough lands id 150710102 seven times over two bullets that share it: 15 + 7 x 10.
    // Lily's counter and Basic 3 are paid by her own bullets, unread until #163.
    const hitGainsOf = resonatorId => resourceDefsForResonator(resonatorId, dataset).find(gauge => gauge.channel === 1)?.hitGains;
    assert('bullets that share a damage id pay its hits once', hitGainsOf(1507)?.basic_breakthrough === 85);
    assert('Lily: dodge counter +133, Basic 3 +72', hitGainsOf(1512)?.basic_dodge_counter === 133 && hitGainsOf(1512)?.basic_3 === 72);
}

// ── Income on a damage instance (damage table SpecialEnergy1..5, #18) ──────
{
    // BaseDamageComponent: each bullet-sourced damage instance adds its row's
    // signed SpecialEnergyN to the attacker, clamped to 0..cap (no debt).
    const def = [{ name: 'Gauge', channel: 1, unit: 100, cap: 100, gains: { fill: 100 } }];
    const context = { energyHits: [[], [{ at: 1, energy: { 1: -3000 } }, { at: 2, energy: { 1: -8000 } }], [{ at: 3, energy: { 2: 500 } }], []] };
    const rotation = ['fill', 'spend', 'other', 'end'];
    const levels = computeResourceTimeline(rotation, def, null, context).get('gauge');
    const consumed = computeResourceConsumption(rotation, def, null, context).get('gauge');
    assert(`a damage instance moves its own channel, in kit units, never below zero (${JSON.stringify(levels)})`,
        JSON.stringify(levels) === JSON.stringify([0, 100, 0, 0]));
    assert(`a hit's spend counts as consumed, up to what was held (${JSON.stringify(consumed)})`,
        JSON.stringify(consumed) === JSON.stringify([0, 100, 0, 0]));

    // The extraction keeps only bullet-sourced rows with no Condition.
    const camellya = dataset.autoSkillMap['1603'];
    const spent = (key) => (camellya[key]?.hitEnergy ?? []).reduce((sum, hit) => sum + (hit?.[1] ?? 0), 0);
    assert(`Camellya: Crimson Blossom's two instances spend 2110 SpecialEnergy1 (damage.json 1603002001) (${spent('skill_crimson_blossom')})`,
        spent('skill_crimson_blossom') === -2110 && camellya.skill_crimson_blossom.hitEnergy.length === 2);
    assert('Roccia: Basic Attack 1 grants 19 SpecialEnergy1 (damage.json 1606001001)',
        dataset.autoSkillMap['1606'].basic_1.hitEnergy?.[0]?.[1] === 19);
}

// ── A gauge fed by another gauge's spend, with per-stack expiry (#18) ───────
{
    // Camellya's Crimson Bud: every 10 Crimson Pistils consumed grants 1 Bud
    // (1603906018 converts SE1 spends into SE2; listeners 1603906005-14 add a
    // 15s Bud per 1000 SE2), cap 10, none while in Budding Mode.
    const pistil = { name: 'Pistil', channel: 1, unit: 100, cap: 100, gains: { fill: 100 } };
    const bud = { name: 'Bud', cap: 10, fromConsumed: { gauge: 'Pistil', every: 10 }, stackSeconds: 15,
        blockedInState: 'mode', spendAll: ['dump'] };
    const rotation = ['fill', 'hit', 'hit', 'wait', 'dump', 'hit', 'end'];
    const stepTimes = { gameStart: [0, 1, 2, 3, 20, 21, 22], gameEnd: [1, 2, 3, 20, 21, 22, 23] };
    const hit = (time) => [{ at: time, energy: { 1: -1500 } }];
    const context = {
        stepTimes, activeStates: [new Set(), new Set(), new Set(), new Set(), new Set(), new Set(['mode']), new Set(['mode'])],
        energyHits: [[], hit(1.5), hit(2.5), [], [], hit(21.5), []],
    };
    const levels = computeResourceTimeline(rotation, [pistil, bud], null, context).get('bud');
    assert(`1 Bud per 10 Pistils consumed, carrying the remainder (${JSON.stringify(levels)})`,
        levels[2] === 1 && levels[3] === 3);
    assert('each Bud expires 15s after it was gained', levels[4] === 0);
    assert('no Bud is gained while the blocking state is live', levels[6] === 0);
    const short = computeResourceTimeline(['fill', 'hit', 'hit', 'dump', 'end'], [pistil, bud], null, {
        stepTimes: { gameStart: [0, 1, 2, 3, 4], gameEnd: [1, 2, 3, 4, 5] },
        activeStates: [new Set(), new Set(), new Set(), new Set(), new Set()],
        energyHits: [[], hit(1.5), hit(2.5), [], []],
    }).get('bud');
    assert(`a spendAll step empties the Buds (${JSON.stringify(short)})`, short[3] === 3 && short[4] === 0);

    const camellya = resourceDefsForResonator(1603, dataset);
    assert('Camellya: Crimson Pistil claims channel 1 at 100 per point (cap 10000 = "up to 100")',
        camellya.find(def => def.name === 'Crimson Pistil')?.cap === 100);
    assert('Camellya: Crimson Bud is defined, capped at 10, 15s per Bud',
        camellya.find(def => def.name === 'Crimson Bud')?.cap === 10);

    // What the two gauges pay (#156). No Pistils enter with the rotation, so no Bud precedes the first Ephemeral.
    const resonator = dataset.resonators.find(entry => entry.id === 1603);
    const cast = (rotation, chain = 0) => simulateRotation({ dataset, target: { level: 90, atkLv: 90, resistances: {} },
        build: { ...createBuild(resonator), chain, rotation } }).steps;
    const SPEND_ALL = ['skill_blazing_waltz', 'skill_blazing_waltz', 'skill_blazing_waltz', 'skill_blazing_waltz'];
    const bare = cast(['skill_vining_waltz_1'])[0].stepDamage;
    const scaleAfter = (rotation) => cast([...rotation, 'forte_heavy_ephemeral', 'skill_vining_waltz_1']).at(-1).stepDamage / bare;
    const noBuds = scaleAfter([]), tenBuds = scaleAfter(['intro', ...SPEND_ALL]);
    assert(`Sweet Dream pays 50 %, and 5 % more per Crimson Bud the Ephemeral consumed (${noBuds}, ${tenBuds})`,
        Math.abs(noBuds - 1.5) < 1e-9 && Math.abs(tenBuds - 2) < 1e-9);
    const drained = cast(['forte_heavy_ephemeral', ...SPEND_ALL, 'skill_vining_waltz_1'], 3);
    assert('Budding Mode ends once her hits have consumed the last Crimson Pistil, and Sweet Dream and S3 end with it',
        drained[3].states.includes('budding mode') && !drained.at(-1).states.includes('budding mode')
        && Math.abs(drained.at(-1).stepDamage - cast(['skill_vining_waltz_1'], 3)[0].stepDamage) < 1e-9);
    const concerto = (rotation) => simulateRotation({ dataset, target: { level: 90, atkLv: 90, resistances: {} },
        build: { ...createBuild(resonator), rotation } }).energyTrace.at(-1).rawConcertoGen;
    assert(`30 Crimson Pistils consumed recover 12 Concerto (${concerto(['skill_blazing_waltz'])} → ${concerto(['intro', 'skill_blazing_waltz'])})`,
        Math.abs(concerto(['intro', 'skill_blazing_waltz']) - concerto(['skill_blazing_waltz']) - 12) < 1e-9);
}

// ── Rebecca's Hot Hand and A Girl Gets What She Wants! (#150) ───────────────
{
    const REBECCA = 1308, WANTS = 'a girl gets what she wants!';
    const resonator = dataset.resonators.find(entry => entry.id === REBECCA);
    const TO_GUTS = 'skill_it_s_big_boomin_time', TO_HUNTRESS = 'skill_come_n_get_me', HEAVY = 'forte_heavy_rat_tat_tat_huntress';
    const buildOf = (chain, rotation) => ({ ...setChain(createBuild(resonator), chain), id: REBECCA, rotation });
    const run = (chain, rotation) => simulateRotation({ build: buildOf(chain, rotation), dataset, target: DEFAULT_TARGET });
    const grants = (sim) => sim.stateWindows.filter(window => window.name === WANTS);

    const filler = Array(60).fill('basic_huntress_1');   // 0.44 s each
    const sim = run(0, [TO_GUTS, 'basic_guts_1', TO_HUNTRESS, ...filler, TO_GUTS]);
    const [first, second] = grants(sim);
    assert('Hot Hand is full as the fight opens, so her first switch grants the double bonus for 12 s',
        Math.abs(first.expiresAt - sim.steps[0].gameEndTime - 12) < 1e-9);
    assert('a switch inside it grants nothing, and the next full gauge is 24 s after the grant at the earliest',
        grants(sim).length === 2 && second.startStep === sim.steps.length - 1
        && sim.steps.at(-1).gameStartTime > first.expiresAt + 12);
    assert('12 s of regeneration short, a switch grants nothing',
        grants(run(0, [TO_HUNTRESS, ...filler.slice(0, 49), TO_GUTS])).length === 1);
    assert('an enhanced Heavy Attack brings 40 points, and with them the next grant forward',
        grants(run(0, [TO_HUNTRESS, ...filler.slice(0, 45), HEAVY, TO_GUTS])).length === 2);

    const perHit = (chain, rotation) => run(chain, rotation).steps.at(-1).resolved.hits[0].result.breakdown;
    const both = perHit(0, [TO_GUTS, 'basic_guts_1']), bothAtS4 = perHit(4, [TO_GUTS, 'basic_guts_1']);
    assert(`in Guts she keeps the Huntress Crit. DMG while it lasts, 60 % more of both at S4 (${both.critDmg}, ${bothAtS4.critDmg})`,
        Math.abs(both.critDmg - run(0, []).stats.critDmg - 0.3) < 1e-9 && Math.abs(bothAtS4.critDmg - run(4, []).stats.critDmg - 0.48) < 1e-9);

    // Benched, it refills: her second turn's Intro grants it again.
    const builds = [buildOf(0, ['basic_guts_1']), { ...createBuild(dataset.resonators.find(entry => entry.id === 1102)), id: 1102, rotation: Array(60).fill('basic_1') }];
    const team = simulateTeamRotation({ team: { slots: [REBECCA, 1102] }, resolveBuild: id => builds.find(build => build.id === id), dataset,
        target: DEFAULT_TARGET, passCount: 3 });
    const turns = team.segments.filter(segment => segment.resonatorId === REBECCA && segment.kind === 'rotation');
    assert('off the field the gauge refills, so each later Intro grants it and her turn starts inside it',
        turns.length === 3 && turns.slice(1).every(segment => segment.steps[0].states.includes(WANTS)));
}

// ── Changli's Enflamement, end to end on her real reference rotation ────────
{
    const CHANGLI = 1205;
    const rotation = rotationsById[String(CHANGLI)]?.rotation ?? [];
    assert('Changli has a reference rotation to check against', rotation.length > 0);

    const timeline = computeResourceTimeline(rotation, resourceDefsForResonator(CHANGLI, dataset));
    const levels = timeline.get('enflamement');
    assert('Enflamement is defined for Changli', Array.isArray(levels));

    // Her rotation: intro, Capture, Conquest, Charge, midair ×2, Capture,
    // Conquest, Liberation, Flaming Sacrifice ×2, echo.
    assert('she starts with no Enflamement', levels[0] === 0);
    assert('True Sight Capture grants nothing (only Conquest/Charge do)', levels[1] === 0);
    assert('the first Conquest enters empty', levels[2] === 0);
    assert('Charge enters holding the stack Conquest just granted', levels[3] === 1);
    assert('the second Conquest enters holding two', levels[7] === 2);
    assert('Liberation enters at three', levels[8] === 3);
    assert('Flaming Sacrifice enters at the cap of four (Liberation grants 4)', levels[9] === 4);
    assert('it consumes everything, so the next step enters empty', levels[10] === 0);
    assert('the gauge never exceeds its cap', levels.every(level => level <= 4));
    assert('the gauge never goes negative', levels.every(level => level >= 0));

    // The buff: Secret Strategist (IH0.0), +5% Fusion DMG per Enflamement stack,
    // on True Sight Conquest/Charge casts only.
    const changli = dataset.resonators.find(resonator => resonator.id === CHANGLI);
    const unlocked = unlockedEffects(createBuild(changli), changli);
    const skillMap = dataset.autoSkillMap[String(CHANGLI)];
    const atStep = (stepIndex) => effectsActiveAtStepDetailed(unlocked, {
        startTime: 0, activeStates: new Set(), firedTypes: new Set(),
        lastFireEndByType: new Map(), fireCountByType: new Map(),
        firedKeys: new Set(), lastFireEndByKey: new Map(), fireCountByKey: new Map(),
        manualStacks: new Map(), resourceLevels: timeline, stepIndex,
        stepKey: rotation[stepIndex],
        stepTypes: phraseTypesForStep(skillMap?.[rotation[stepIndex]]?.skillType),
    }).find(entry => entry.key === 'IH0.0')?.effect ?? null;

    assert('the buff is OFF on Intro', atStep(0) === null);
    assert('the buff is OFF on True Sight Capture (the kit names only Conquest/Charge)', atStep(1) === null);
    assert('the buff is ON for the Conquest cast itself', atStep(2) !== null);
    assert('at zero stacks it is worth nothing', Math.abs((atStep(2)?.value ?? -1)) < 1e-9);
    assert('the buff reports the gauge as its source', atStep(2)?.stacksSource === 'resource');
    assert('one stack → +5% Fusion DMG', Math.abs((atStep(3)?.value ?? 0) - 0.05) < 1e-9);
    assert('two stacks → +10% Fusion DMG', Math.abs((atStep(7)?.value ?? 0) - 0.10) < 1e-9);
    assert('the buff is OFF on Liberation, which is not a True Sight cast', atStep(8) === null);
    assert('the buff is OFF on Flaming Sacrifice', atStep(9) === null);

    // A 'thisCast' window must not leak onto later steps the way 'persist' would.
    const onLaterSteps = rotation.map((_, i) => atStep(i)).filter(Boolean).length;
    assert('exactly the three True Sight Conquest/Charge steps carry the buff', onLaterSteps === 3);
}

// ── Denia's Dark Core: a multiplier scoped by ARITHMETIC, not by name ───────
// "For each [Dark Core] consumed, the DMG Multiplier of the attack is increased
// by 150%." The clause names no skill, so it cannot be scoped by binding a name.
// It does not need to be: its stack count is what the STEP CONSUMES, which is
// zero on every cast that spends nothing. That is the whole mechanism.
//
// The game ships the answer key. Her display row for [Banish - Breakdown Form
// Stage 2] is 56.34%, and damageTable holds five PRE-MULTIPLIED variants at
// exactly base x (1 + 1.5N) for N = 1..5 cores. So the sim's computed multiplier
// can be checked against the game's own number rather than against arithmetic
// this test repeats — if the model were wrong, it would have to be wrong in
// exactly the way the game is.
{
    const DENIA = 1211;
    const rotation = rotationsById[String(DENIA)]?.rotation ?? [];
    const defs = resourceDefsForResonator(DENIA, dataset);
    const byName = (list, name) => list.find(def => def.name === name);
    const darkCore = byName(defs, 'Dark Core');
    assert('Denia has a Dark Core definition', !!darkCore);
    assert('its cap is the game\'s SpecialEnergy2Max', darkCore.cap === 3);
    // "When Denia engages in combat in Stagecraft Form: restore Dark Cores to 2
    // if she has fewer than 2." A gauge does not necessarily open a fight empty.
    assert('and the fight opens on 2, not on 0', darkCore.start === 2);

    // Her other two gauges share ONE spender: row 1211053 carries a spendAll on
    // SpecialEnergy1 AND SpecialEnergy3, which is the kit's "When [Conformal
    // Charge] is full, consume all [Conformal Charge] and [Void Particle]".
    const voidParticle = byName(defs, 'Void Particle');
    const conformal = byName(defs, 'Conformal Charge');
    assert('Void Particle is defined at the game\'s SpecialEnergy1Max',
        voidParticle?.cap === 100 && voidParticle.channel === 1);
    assert('Conformal Charge is defined at the game\'s SpecialEnergy3Max',
        conformal?.cap === 100 && conformal.channel === 3);
    assert('the same inherent floors Void Particle at 20', voidParticle.start === 20);
    assert('Conformal Charge states no floor, so it opens empty', conformal.start === undefined);
    assert('both are emptied by Final Act - Breakdown Form, the one row that spends both',
        voidParticle.spendAll[0] === 'liberation_final_act_breakdown_form'
        && conformal.spendAll[0] === 'liberation_final_act_breakdown_form');
    assert('S3 fills Void Particle to the max too, and leaves its cap alone',
        byName(resourceDefsForResonator(DENIA, dataset, 3), 'Void Particle').start === 100
        && byName(resourceDefsForResonator(DENIA, dataset, 3), 'Void Particle').cap === 100);

    const consumption = computeResourceConsumption(rotation, defs);
    const levels = computeResourceTimeline(rotation, defs).get('dark core');
    const spent = consumption.get('dark core');
    const banishTwo = rotation.indexOf('skill_banish_breakdown_form_2');
    const introAt = rotation.indexOf('intro_it_s_been_a_while');
    assert('her reference rotation opens with an Intro and casts Banish Stage 2',
        introAt === 0 && banishTwo > 0);
    assert('the opening step already holds the inherent\'s 2', levels[introAt] === 2);
    assert('the Intro grants a third, so Banish Stage 2 enters holding 3',
        levels[banishTwo] === 3);
    assert('Banish Stage 2 is the ONLY step that consumes any',
        spent.filter(amount => amount > 0).length === 1 && spent[banishTwo] === 3);
    assert('every other step consumes nothing',
        spent.every((amount, i) => i === banishTwo || amount === 0));

    // S3 moves the cap and the start TOGETHER — it raises the limit to 5 and
    // enhances the inherent to "restored to the max", so an S3 build opens full
    // and the Intro grant it needs at S0 overflows.
    const s3Defs = resourceDefsForResonator(DENIA, dataset, 3);
    assert('S3 raises the cap to 5', byName(s3Defs, 'Dark Core').cap === 5);
    assert('S3 opens the fight full, at 5', byName(s3Defs, 'Dark Core').start === 5);
    assert('S2 still reads the base gauge',
        byName(resourceDefsForResonator(DENIA, dataset, 2), 'Dark Core').cap === 3
        && byName(resourceDefsForResonator(DENIA, dataset, 2), 'Dark Core').start === 2);
    const s3Levels = computeResourceTimeline(rotation, s3Defs).get('dark core');
    const s3Spent = computeResourceConsumption(rotation, s3Defs).get('dark core');
    assert('an S3 build spends 5 on Banish Stage 2', s3Spent[banishTwo] === 5);
    assert('and its Intro grant is wasted — the gauge was already full',
        s3Levels[introAt] === 5 && s3Levels[introAt + 1] === 5);

    // A CARRIED level outranks `start`. `start` is what entering the FIGHT
    // gives you; a segment that legitimately emptied the gauge carries 0, and
    // re-reading `start` there would refill it once per segment for free.
    const carried = computeResourceTimeline(rotation, defs, new Map([['dark core', 0]])).get('dark core');
    assert('a carried 0 stays 0 instead of re-reading start', carried[introAt] === 0);

    const denia = dataset.resonators.find(resonator => resonator.id === DENIA);
    const skillMap = dataset.autoSkillMap[String(DENIA)];
    const unlocked = unlockedEffects(createBuild(denia), denia);
    const multiplierUpAt = (stepIndex) => {
        const active = effectsActiveAtStepDetailed(unlocked, {
            startTime: 0, activeStates: new Set(), firedTypes: new Set(),
            lastFireEndByType: new Map(), fireCountByType: new Map(),
            firedKeys: new Set(), lastFireEndByKey: new Map(), fireCountByKey: new Map(),
            manualStacks: new Map(),
            resourceLevels: computeResourceTimeline(rotation, defs),
            resourceConsumed: consumption,
            stepIndex,
            stepKey: rotation[stepIndex],
            stepTypes: phraseTypesForStep(skillMap?.[rotation[stepIndex]]?.skillType),
        });
        return active
            .filter(entry => entry.effect.stat === 'multiplierUp' && entry.effect.stackTrigger?.consumed)
            .reduce((sum, entry) => sum + (entry.effect.value ?? 0), 0);
    };

    assert('three cores consumed → +450% DMG Multiplier on that cast',
        Math.abs(multiplierUpAt(banishTwo) - 4.5) < 1e-9);
    // The point of the `consumed` reading: she is still HOLDING cores on other
    // steps, so a level-based trigger would pay here too and multiply her kit.
    const leaks = rotation
        .map((_, i) => i)
        .filter(i => i !== banishTwo && multiplierUpAt(i) !== 0);
    assert(`no other step in the rotation is multiplied (${leaks.length} leaked)`, leaks.length === 0);

    // Against the game's own pre-multiplied rows, at every level of the curve.
    const table = dataset.damageTable[String(DENIA)];
    const rowOf = (id) => table.find(row => row.id === id);
    const base = rowOf(12110002005);
    assert('the display-row base for Banish Stage 2 is in the damage table', !!base);
    const VARIANTS = [12111052110, 12111052120, 12111052130, 12111052140, 12111052150];
    let ladderOk = 0;
    VARIANTS.forEach((id, index) => {
        const cores = index + 1;
        const variant = rowOf(id);
        if (!variant) return;
        const matches = variant.mults.every((mult, level) =>
            Math.abs(base.mults[level] * (1 + 1.5 * cores) - mult) < 1e-3);
        if (matches) ladderOk++;
    });
    assert(`the game's own rows ARE base x (1 + 1.5N) for N = 1..5, at every level (${ladderOk}/5)`,
        ladderOk === 5);
    // The one the reference rotation actually produces, tied to the sim's value.
    // It is the THREE-core row, because her inherent opens the fight on 2 — the
    // game's own pre-multiplied row is the independent witness that the start
    // level is being applied, not just stored.
    const threeCore = rowOf(VARIANTS[2]);
    assert('the sim\'s three-core multiplier reproduces the game\'s own row at L1',
        Math.abs(base.mults[0] * (1 + multiplierUpAt(banishTwo)) - threeCore.mults[0]) < 1e-4);
}

// ── Aemeath's two gauges: a channel read in the kit's OWN units ─────────────
// SpecialEnergy1Max/SpecialEnergy2Max both read 20000 in the game's raw table;
// her kit states "capped at 4 points" / "capped at 200 points". `unit` is what
// converts one into the other — this is the shape the offline literal AND the
// game-backed resolution must agree on, exactly as the plain-cap gauges above.
{
    const AEMEATH = 1210;
    const rotation = rotationsById[String(AEMEATH)]?.rotation ?? [];
    const defs = resourceDefsForResonator(AEMEATH, dataset);
    const byName = (list, name) => list.find(def => def.name === name);

    const resonanceRate = byName(defs, 'Resonance Rate');
    const syncRate = byName(defs, 'Synchronization Rate');
    assert('Resonance Rate resolves to 4 via unit 5000 (raw SpecialEnergy1Max 20000)',
        resonanceRate?.cap === 4);
    assert('Synchronization Rate resolves to 200 via unit 100 (raw SpecialEnergy2Max 20000)',
        syncRate?.cap === 200);
    assert('the offline literal agrees with the game-backed resolution',
        resourceDefsForResonator(AEMEATH)[0].cap === resonanceRate.cap
        && resourceDefsForResonator(AEMEATH)[1].cap === syncRate.cap);

    assert('her reference rotation opens with an Intro and casts Overdrive then Finale',
        rotation[0] === 'intro_debut_of_meteoric_radiance'
        && rotation.includes('liberation_heavenfall_edict_overdrive')
        && rotation.at(-1) === 'liberation_heavenfall_edict_finale');

    const syncLevels = computeResourceTimeline(rotation, defs).get('synchronization rate');
    const resoLevels = computeResourceTimeline(rotation, defs).get('resonance rate');
    const overdriveAt = rotation.indexOf('liberation_heavenfall_edict_overdrive');
    const finaleAt = rotation.indexOf('liberation_heavenfall_edict_finale');
    assert('the Intro grant lands: Synchronization Rate reads 40 entering the next step',
        syncLevels[1] === 40);
    assert('Overdrive adds its own 30 on top: Synchronization Rate reads 70 after it',
        syncLevels[overdriveAt + 1] === 70);
    assert('Overdrive also grants Resonance Rate its one point',
        resoLevels[overdriveAt + 1] === 1);
    assert('Finale is the last step and enters holding both gauges',
        finaleAt === rotation.length - 1 && syncLevels[finaleAt] > 0 && resoLevels[finaleAt] > 0);
    const endLevels = computeResourceEndLevels(rotation, defs);
    assert('Finale drains both gauges to 0',
        endLevels.get('synchronization rate') === 0 && endLevels.get('resonance rate') === 0);
}

// ── An effect naming a gauge the resonator has no definition for ────────────
{
    // The resource branch must fall through to stacks-unknown rather than
    // reading a missing gauge as an empty one.
    const effect = {
        stat: 'critDmg', value: 0.1, stackable: true, perStack: 0.1, maxStacks: 5,
        trigger: { type: 'none' }, window: { type: 'always' },
        stackTrigger: { type: 'resource', resource: 'NoSuchGauge', perStackCost: 1 },
    };
    const [{ effect: scaled }] = effectsActiveAtStepDetailed([{ effect, key: 'IH0.0' }], {
        startTime: 0, activeStates: new Set(), firedTypes: new Set(),
        lastFireEndByType: new Map(), fireCountByType: new Map(),
        resourceLevels: new Map(), stepIndex: 0,
    });
    assert('an undefined gauge falls through to stacks-unknown', scaled.stacksUnknown === true);
    assert('and credits the conservative single stack', Math.abs(scaled.value - 0.1) < 1e-9);
}

// ── perStackCost: a gauge whose points are not 1:1 with stacks ──────────────
{
    const effect = {
        stat: 'critDmg', value: 0.1, stackable: true, perStack: 0.1, maxStacks: null,
        trigger: { type: 'none' }, window: { type: 'always' },
        stackTrigger: { type: 'resource', resource: 'Points', perStackCost: 25 },
    };
    const scaledAt = (level) => effectsActiveAtStepDetailed([{ effect, key: 'IH0.0' }], {
        startTime: 0, activeStates: new Set(), firedTypes: new Set(),
        lastFireEndByType: new Map(), fireCountByType: new Map(),
        resourceLevels: new Map([['points', [level]]]), stepIndex: 0,
    })[0].effect;

    assert('60 points at 25/stack → 2 stacks (floor, never rounded up)', scaledAt(60).stacks === 2);
    assert('24 points at 25/stack → 0 stacks', scaledAt(24).stacks === 0);
    assert('a genuinely empty gauge reads 0 stacks, not unknown', !scaledAt(0).stacksUnknown);
}

// ── Partial consumption: `spend` takes a fixed amount, `spendAll` empties ───
// Most kits draw a gauge DOWN rather than emptying it ("consume 50 of
// [Wolflame]", "consume 1 of [Frostharden Iai]", "consume 100 of [Frostheart]").
// Modelling only spendAll would zero a pool the game leaves change in, so a
// later cast in the same rotation would read 0 where the game still has some.
{
    const def = [{ name: 'Pool', cap: 100, gains: { fill: 50 }, spend: { tap: 20 }, spendAll: ['dump'] }];
    const levels = (rotation) => computeResourceTimeline(rotation, def).get('pool');

    assert('a fixed spend leaves the remainder',
        JSON.stringify(levels(['fill', 'tap', 'tap'])) === JSON.stringify([0, 50, 30]));
    assert('spending never goes below zero',
        JSON.stringify(levels(['tap', 'tap'])) === JSON.stringify([0, 0]));
    assert('spendAll still empties the pool',
        JSON.stringify(levels(['fill', 'fill', 'dump', 'tap'])) === JSON.stringify([0, 50, 100, 0]));
    assert('a step both spending and gaining resolves spend first',
        JSON.stringify(computeResourceTimeline(['fill', 'both'],
            [{ name: 'P', cap: 100, gains: { fill: 50, both: 10 }, spend: { both: 20 } }]).get('p'))
            === JSON.stringify([0, 50]));

    // The entering level a step READS is still the level before its own spend.
    const timeline = computeResourceTimeline(['fill', 'tap'], def).get('pool');
    assert('the spending step enters holding what it is about to spend', timeline[1] === 50);
}

// ── tick: a gauge that fills on the CLOCK ───────────────────────────────────
// The clock runs on gameTime, fires at elapsed 0 and every `period` after, and
// carries its phase across segments. Every case below is unit-level on purpose:
// Denia's own rotation is 9.8s, shorter than one period, so her reference run
// exercises the t=0 firing ONLY and cannot prove any of the cycle behaviour.
{
    const times = (starts, ends) => ({ gameStart: starts, gameEnd: ends ?? starts });
    const floorDef = [{ name: 'Pool', cap: 5, gains: {}, spendAll: ['burn'],
        tick: { period: 10, refillTo: 2 } }];
    const walk = (rotation, context, defs = floorDef, carry = null) =>
        computeResourceTimeline(rotation, defs, carry, context).get('pool');

    // Without stepTimes the tick is inert — rotation-graph's legality check has
    // no timing info and must behave exactly as it did before ticks existed.
    assert('a tick with no stepTimes does nothing',
        JSON.stringify(walk(['x', 'x', 'x'], null)) === JSON.stringify([0, 0, 0]));
    assert('a tick with no stepTimes does nothing (empty context)',
        JSON.stringify(walk(['x', 'x', 'x'], {})) === JSON.stringify([0, 0, 0]));

    // Fires at elapsed 0, then every period.
    assert('the opening tick fires at elapsed 0',
        JSON.stringify(walk(['x', 'x'], { stepTimes: times([0, 1]) })) === JSON.stringify([2, 2]));
    assert('a refillTo tick RAISES to its floor and never lowers',
        JSON.stringify(walk(['burn', 'x'], { stepTimes: times([0, 1], [1, 2]) },
            [{ name: 'Pool', cap: 5, gains: { x: 4 }, spendAll: ['burn'],
               tick: { period: 10, refillTo: 2 } }])) === JSON.stringify([2, 0]));
    assert('a later firing refills a gauge the rotation emptied',
        JSON.stringify(walk(['burn', 'x', 'x'],
            { stepTimes: times([0, 1, 11]) })) === JSON.stringify([2, 0, 2]));
    assert('the clock does not re-fire within one period',
        JSON.stringify(walk(['burn', 'x', 'x'],
            { stepTimes: times([0, 1, 9]) })) === JSON.stringify([2, 0, 0]));

    // A refill never exceeds the cap, and `amount` is the additive shape.
    assert('refillTo clamps to the cap',
        JSON.stringify(walk(['x'], { stepTimes: times([0]) },
            [{ name: 'Pool', cap: 3, gains: {}, tick: { period: 10, refillTo: 99 } }])) === JSON.stringify([3]));
    assert('an `amount` tick ADDS instead of flooring',
        JSON.stringify(walk(['x', 'x', 'x'], { stepTimes: times([0, 10, 20]) },
            [{ name: 'Pool', cap: 9, gains: {}, tick: { period: 10, amount: 2 } }]))
            === JSON.stringify([2, 4, 6]));
    assert('an `amount` tick clamps at the cap',
        JSON.stringify(walk(['x', 'x', 'x'], { stepTimes: times([0, 10, 20]) },
            [{ name: 'Pool', cap: 3, gains: {}, tick: { period: 10, amount: 2 } }]))
            === JSON.stringify([2, 3, 3]));

    // The PHASE carry. This is what a measurement cannot show: a refill to a
    // floor is idempotent, so a wrongly re-fired opening tick is invisible
    // whenever the gauge is already at or above the floor.
    const phaseOf = (rotation, context, carry) =>
        computeResourceTickPhases(rotation, floorDef, null, { ...context, tickPhases: carry }).get('pool');
    assert('the end phase is the elapsed gameTime of the segment',
        Math.abs(phaseOf(['x', 'x'], { stepTimes: times([0, 4], [4, 7]) }, null) - 7) < 1e-9);
    assert('a carried phase accumulates across segments',
        Math.abs(phaseOf(['x'], { stepTimes: times([0], [5]) }, new Map([['pool', 7]])) - 12) < 1e-9);
    assert('a segment resuming mid-cycle does NOT re-fire the opening tick',
        JSON.stringify(computeResourceTimeline(['burn', 'x'],
            [{ name: 'Pool', cap: 5, gains: {}, spendAll: ['burn'],
               tick: { period: 10, refillTo: 2 } }],
            new Map([['pool', 4]]),
            { stepTimes: times([0, 1]), tickPhases: new Map([['pool', 5]]) }).get('pool')) === JSON.stringify([4, 0]));
    assert('...but it DOES fire once the carried clock crosses the next period',
        JSON.stringify(computeResourceTimeline(['burn', 'x'],
            [{ name: 'Pool', cap: 5, gains: {}, spendAll: ['burn'],
               tick: { period: 10, refillTo: 2 } }],
            new Map([['pool', 4]]),
            { stepTimes: times([0, 6]), tickPhases: new Map([['pool', 5]]) }).get('pool')) === JSON.stringify([4, 2]));

    // `byState` varies what a firing is WORTH, never the schedule. One passive on
    // one clock can restore to different ceilings in different forms.
    const perForm = [{ name: 'Pool', cap: 6, gains: {}, spendAll: ['burn'],
        tick: { period: 10, refillTo: 'cap', byState: { 'Form A': 2 } } }];
    const states = (list) => list.map(names => new Set(names));
    assert('a named state supplies its own floor',
        JSON.stringify(computeResourceTimeline(['x'], perForm, null,
            { stepTimes: times([0]), activeStates: states([['form a']]) }).get('pool'))
            === JSON.stringify([2]));
    assert('an UNNAMED state falls through to the default branch',
        JSON.stringify(computeResourceTimeline(['x'], perForm, null,
            { stepTimes: times([0]), activeStates: states([['form b']]) }).get('pool'))
            === JSON.stringify([6]));
    assert("refillTo 'cap' resolves to the gauge's own cap, never a repeated literal",
        JSON.stringify(computeResourceTimeline(['x'], [{ name: 'Pool', cap: 4, gains: {},
            tick: { period: 10, refillTo: 'cap' } }], null,
            { stepTimes: times([0]) }).get('pool')) === JSON.stringify([4]));
    assert('an empty byState leaves every firing on the default branch',
        JSON.stringify(computeResourceTimeline(['x'], [{ name: 'Pool', cap: 6, gains: {},
            tick: { period: 10, refillTo: 'cap', byState: {} } }], null,
            { stepTimes: times([0]), activeStates: states([['form a']]) }).get('pool'))
            === JSON.stringify([6]));
    // The clock is indifferent to which branch pays: firings still land on
    // 0 / 10 / 20 / 30 when the form changes underneath them, and the new form's
    // value applies from the next firing. It takes effect one step later than
    // the switch because a firing landing exactly on step i's start belongs to
    // the step already IN PROGRESS, so it reads step i-1's states — the same
    // rule that lets the t=0 firing be credited before step 0 reads its level.
    assert('a form switch changes the value but not the schedule',
        JSON.stringify(computeResourceTimeline(['burn', 'burn', 'burn', 'burn'], perForm, null,
            { stepTimes: times([0, 10, 20, 30]),
              activeStates: states([['form a'], ['form a'], ['form b'], ['form b']]) })
            .get('pool')) === JSON.stringify([2, 2, 2, 6]));
}

// ── Denia's 12s inherent, both forms and both chain branches ────────────────
{
    const byTickName = (list, name) => list.find(def => def.name === name);
    const baseDefs = resourceDefsForResonator(1211, dataset, 0);
    const s3TickDefs = resourceDefsForResonator(1211, dataset, 3);
    // She opens the fight in Stagecraft Form (STATE_DEFS initiallyActive), which
    // is what makes `start` and the t=0 firing describe the same instant.
    const inForm = (form) => [new Set([form.toLowerCase()])];
    const levelIn = (defs, gauge, form) => computeResourceTimeline(['x'],
        [byTickName(defs, gauge)], null,
        { stepTimes: { gameStart: [0], gameEnd: [0] }, activeStates: inForm(form) }).get(gauge.toLowerCase())[0];

    for (const [defs, level] of [[baseDefs, 'S0'], [s3TickDefs, 'S3']]) {
        for (const gauge of ['Dark Core', 'Void Particle']) {
            const def = byTickName(defs, gauge);
            assert(`${level} ${gauge} ticks on the extracted 12s period`, def.tick?.period === 12);
            // `start` is the t=0 firing of this same tick, and at t=0 she is in
            // Stagecraft Form — so the two must agree or one of them is wrong.
            assert(`${level} ${gauge} start agrees with its opening firing`,
                def.start === levelIn(defs, gauge, 'Stagecraft Form'));
        }
    }

    // The correction of 2026-09-02: the form decides HOW FAR the passive
    // refills, not WHETHER it fires. Gated on Stagecraft, Breakdown paid nothing.
    assert('S0 Dark Core stops at 2 in Stagecraft Form',
        levelIn(baseDefs, 'Dark Core', 'Stagecraft Form') === 2);
    assert('S0 Dark Core is UNLIMITED in Breakdown Form — it fills to the cap',
        levelIn(baseDefs, 'Dark Core', 'Breakdown Form') === 3);
    assert('S0 Void Particle stops at 20 in Stagecraft Form',
        levelIn(baseDefs, 'Void Particle', 'Stagecraft Form') === 20);
    assert('S0 Void Particle is UNLIMITED in Breakdown Form',
        levelIn(baseDefs, 'Void Particle', 'Breakdown Form') === 100);
    // The cap is 3 in BOTH forms — the 2 is a floor on this passive, not a
    // second limit — so an Intro grant still takes a Stagecraft Denia to 3.
    assert('the cap is the same in both forms', byTickName(baseDefs, 'Dark Core').cap === 3);

    // S3 restores "to the max" with no form qualifier, so no branch survives.
    assert('S3 refills to the max in Stagecraft Form too',
        levelIn(s3TickDefs, 'Dark Core', 'Stagecraft Form') === 5);
    assert('S3 refills to the max in Breakdown Form',
        levelIn(s3TickDefs, 'Dark Core', 'Breakdown Form') === 5);
    assert('S3 Void Particle refills to its cap in either form',
        levelIn(s3TickDefs, 'Void Particle', 'Stagecraft Form') === 100
        && levelIn(s3TickDefs, 'Void Particle', 'Breakdown Form') === 100);
    // 'cap' is written rather than a literal, so the S3 cap bump carries in.
    assert("the floor is stated as 'cap', so raising the cap raises it too",
        byTickName(s3TickDefs, 'Dark Core').tick.refillTo === 'cap');
    assert('Conformal Charge has no tick — no row grants it on a clock',
        byTickName(baseDefs, 'Conformal Charge').tick === undefined);
    // A partial chain override must not drop the fields it does not mention.
    assert('the S3 tick override keeps the 12s period',
        byTickName(s3TickDefs, 'Dark Core').tick.period === 12);
}

// ── Luuk Herssen's Endnotes on the Endgame: a gauge with NO channel ─────────
// OPEN-ITEMS 2, 2026-10-02. Three things this block pins that nothing else does.
//
// 1. A gauge may legitimately declare NO `channel`. His specialEnergyCaps are
//    {1: 30000, 2: 300, 3: 150, 4: 6000, 5: 10000} and none reads 3 — TWO of
//    them reach it under a divisor (ch2 at unit 100, ch3 at unit 50), and
//    gauge-income.json holds no SpecialEnergy row for him at all, so there is
//    no raw magnitude to settle which. The docblock over RESOURCE_DEFS requires
//    a second witness before a `unit` is trusted; with none, the channel stays
//    unclaimed rather than guessed. The kit states the cap twice instead
//    ("stacking up to 3 times", and S6's "40% DMG Bonus, up to 120%" = 3).
// 2. The effect is scoped BY NAME, because the clause states no category at all.
//    Its only "Resonance Liberation" is the lead of the skill's own proper name,
//    which the parser lifts into skillType 'liberation' — a false positive off
//    the NAME. A grant to a named skill pays whatever bucket that skill's hits
//    read, and the invented category happened to name the one bucket this
//    Liberation does NOT read (its instances are type 0, so the hit reads Basic
//    Attack — an ordinary Liberation CAST dealing Basic-bucket damage, which is
//    correct and not a defect), so both gates together matched nothing and the
//    effect paid zero even once triggered and stacked.
// 3. A 'persist' window is safe HERE because the count is the gauge: the
//    Liberation's own spendAll zeroes it, so the effect self-scopes to nothing
//    on every later step. The last assertion is what proves that, and it is the
//    one that would break if the window or the spend ever moved.
{
    const LUUK = 1510;
    const FORMS = ['skill_aureole_of_execution_ring', 'skill_aureole_of_execution_breach',
        'skill_aureole_of_execution_glare'];
    const defs = resourceDefsForResonator(LUUK, dataset);
    const endnotes = defs.find(def => def.name === 'Endnotes on the Endgame');

    assert('Endnotes on the Endgame is curated', !!endnotes);
    assert('it declares NO channel — two of his channels reach 3 under a divisor',
        endnotes?.channel === undefined);
    assert('its cap is the kit-stated 3', endnotes?.cap === 3);
    assert('the offline fallback agrees with the dataset-backed resolution',
        resourceDefsForResonator(LUUK)[0].cap === endnotes.cap);
    // Only the three FORMS grant. Golden Reflux is the base Resonance Skill
    // that Aureole REPLACES; Golden Impale and Ichor Deposit are follow-ups a
    // form spawns, not forms of it — and all three sit under `skill_` keys.
    assert('exactly the three Aureole forms grant, 1 each',
        JSON.stringify(Object.keys(endnotes.gains).sort()) === JSON.stringify([...FORMS].sort())
        && Object.values(endnotes.gains).every(amount => amount === 1));
    assert('the Liberation spends all of it',
        JSON.stringify(endnotes.spendAll) === JSON.stringify(['liberation']));

    // His reference rotation casts all three forms, in order, before the
    // Liberation — so it reaches the cap exactly, with nothing to spare.
    const rotation = rotationsById[String(LUUK)]?.rotation ?? [];
    const levels = computeResourceTimeline(rotation, defs).get('endnotes on the endgame');
    const libAt = rotation.indexOf('liberation');
    assert('his reference rotation ends on the Liberation',
        libAt === rotation.length - 1);
    assert('it casts each of the three forms exactly once',
        FORMS.every(form => rotation.filter(key => key === form).length === 1));
    assert('the gauge reads exactly 3 entering the Liberation', levels[libAt] === 3);
    assert('and 0 entering the rotation', levels[0] === 0);
    assert('the Liberation drains it',
        computeResourceEndLevels(rotation, defs).get('endnotes on the endgame') === 0);
    // A fourth grant must not push it past the cap.
    const overCapped = computeResourceTimeline([...FORMS, FORMS[2], 'liberation'], defs)
        .get('endnotes on the endgame');
    assert('a fourth grant is capped at 3', overCapped[4] === 3);

    // The effect: S6.1, +40% per stack to a 3-stack ceiling, name-bound.
    const resonator = dataset.resonators.find(entry => entry.id === LUUK);
    const effect = resonator.resonanceChain[5].effects[1];
    assert('S6.1 reads the gauge by name',
        effect.stackTrigger?.type === 'resource'
        && effect.stackTrigger.resource === 'Endnotes on the Endgame');
    assert('it is 40% per stack to 3', effect.perStack === 0.4 && effect.maxStacks === 3);
    assert('it is bound to the Liberation BY NAME, not by category',
        JSON.stringify(effect.skillKeys) === JSON.stringify(['liberation']));
    // The contradiction that made the category gate unusable, asserted so a
    // future re-tagging of the row surfaces here rather than silently.
    const libRow = (dataset.damageTable[String(LUUK)] ?? [])
        .find(row => (resonator.id, dataset.autoSkillMap[String(LUUK)].liberation.damageIds.includes(row.id)));
    assert("the game tags that Liberation's hits 'basic' — a Liberation CAST in the Basic bucket, so only the NAME can scope this grant",
        JSON.stringify(libRow?.dmgTypes) === JSON.stringify(['basic']));
    assert('his Intro row is tagged intro, so the tagging discriminates',
        JSON.stringify((dataset.damageTable[String(LUUK)] ?? [])
            .find(row => /Intro Skill/i.test(row.name ?? ''))?.dmgTypes) === JSON.stringify(['intro']));
    // The gauge is the stack count, so it scales linearly and self-zeroes.
    const skillMap = dataset.autoSkillMap[String(LUUK)];
    const s6Build = createBuild(resonator);
    s6Build.chain = 6;
    const unlocked = unlockedEffects(s6Build, resonator);
    const endnotesAt = (steps, index) => {
        const levelMap = computeResourceTimeline(steps, defs);
        return effectsActiveAtStepDetailed(unlocked, {
            startTime: 0, activeStates: new Set(),
            firedTypes: new Set(), lastFireEndByType: new Map(), fireCountByType: new Map(),
            firedKeys: new Set(steps.slice(0, index)), lastFireEndByKey: new Map(),
            fireCountByKey: new Map(), manualStacks: new Map(),
            resourceLevels: levelMap, stepIndex: index, stepKey: steps[index],
            stepTypes: phraseTypesForStep(skillMap?.[steps[index]]?.skillType),
        }).find(entry => entry.key === 'S6.1')?.effect ?? null;
    };
    const oneStack = endnotesAt([FORMS[0], 'liberation'], 1);
    const threeStacks = endnotesAt([...FORMS, 'liberation'], 3);
    const afterSpend = endnotesAt([...FORMS, 'liberation', 'liberation'], 4);
    assert('one form held reads 1 stack / +40%',
        oneStack?.stacks === 1 && Math.abs(oneStack.value - 0.4) < 1e-9);
    assert('three forms held read 3 stacks / +120%',
        threeStacks?.stacks === 3 && Math.abs(threeStacks.value - 1.2) < 1e-9);
    assert('the gauge is the count, so it is never flagged underivable',
        threeStacks?.stacksSource === 'resource' && !threeStacks.stacksUnknown);
    assert('after the Liberation spends it, a persist window pays ZERO',
        afterSpend === null || afterSpend.value === 0);
    assert('an S0 build does not have the effect at all',
        effectsActiveAtStepDetailed(unlockedEffects(createBuild(resonator), resonator), {
            startTime: 0, activeStates: new Set(), firedTypes: new Set(),
            lastFireEndByType: new Map(), fireCountByType: new Map(),
            firedKeys: new Set(FORMS), lastFireEndByKey: new Map(), fireCountByKey: new Map(),
            manualStacks: new Map(), resourceLevels: computeResourceTimeline([...FORMS, 'liberation'], defs),
            stepIndex: 3, stepKey: 'liberation',
            stepTypes: phraseTypesForStep(skillMap?.liberation?.skillType),
        }).every(entry => entry.key !== 'S6.1'));

}

// ── Galbrena's Afterflame: a CHAIN-GATED spender, and a cast-not-bucket income ─
// 2026-10-04, maintainer-directed. Three things here that no other def pins.
//
// 1. The income is a MECHANICAL Echo Skill CAST, not echo-attributed damage. Her
//    Basic Attack Stage 4 deals Echo Skill DMG (`dmgTypes: ["echo"]`) and grants
//    NOTHING, because the bucket is not a cast — the same split `castMatch`
//    triggers obey. Solo she gains 8, not 16.
// 2. The SPEND is chain-gated: only S6 says Ascent of Malice consumes Afterflame,
//    and her base kit's own uses read the level HELD, so an unconditional spend
//    would silently zero them. `chainOverrides` had to learn `spendAll` for this
//    — it previously merged only cap/start/tick, so the entry would have been
//    INERT and the curation silently ignored.
// 3. Both ceilings the kit states divide by the gauge's cap exactly — S1's "up to
//    80%" at 2%/point and S6's "up to 35%" at 0.875%/point both give 40 — which
//    is an independent confirmation of `SpecialEnergy2Max`.
{
    const GALBRENA = 1208;
    const rotation = rotationsById[String(GALBRENA)]?.rotation ?? [];
    const base = resourceDefsForResonator(GALBRENA, dataset, 0)[0];
    const atSix = resourceDefsForResonator(GALBRENA, dataset, 6)[0];

    assert('Afterflame is curated', base?.name === 'Afterflame');
    assert('its cap is the game-stated SpecialEnergy2Max of 40',
        base.cap === 40 && base.channel === 2);
    // Claimed, not guessed: no other channel of hers reads 40.
    const caps = dataset.resonators.find(entry => entry.id === GALBRENA)?.specialEnergyCaps ?? {};
    assert('exactly one of her channels reads 40, which is what lets it be claimed',
        Object.values(caps).filter(value => value === 40).length === 1);
    // Trigger row 1208003101 (VisionTrigger, "listens to the team's echo casts") → buff 1208003100, +8 SpecialEnergy2.
    const echoRow = JSON.parse(readFileSync(resolve(__dirname, '../data/gauge-income.json'), 'utf8'))
        .resonators[String(GALBRENA)].trigger.find(row => row.passiveId === '1208003101');
    assert('the income is an ECHO SKILL CAST, +8 (the game\'s trigger row)',
        base.onEchoCast?.amount === 8 && echoRow?.effect.amount === 8 && echoRow.channel === base.channel);
    assert('and no cast grants it by key', Object.keys(base.gains ?? {}).length === 0);
    // Her echo-ATTRIBUTED basic must not be an income source.
    assert('Basic Attack Stage 4 grants nothing, though its DMG is echo-attributed',
        base.gains?.basic_4 === undefined);
    const stage4 = (dataset.damageTable[String(GALBRENA)] ?? [])
        .find(row => (dataset.autoSkillMap[String(GALBRENA)].basic_4.damageIds ?? []).includes(row.id));
    assert('…and that row really is echo-attributed, so the distinction is live',
        JSON.stringify(stage4?.dmgTypes) === JSON.stringify(['echo']));

    // The chain-gated spender — the part chainOverrides had to learn.
    assert('no spender below S6', base.spendAll === undefined && base.spend === undefined);
    assert('S6 adds Ascent of Malice as the spender',
        JSON.stringify(atSix.spendAll) === JSON.stringify(['skill_ascent_of_malice']));
    assert('and S6 keeps the cap and the income unchanged',
        atSix.cap === 40 && atSix.onEchoCast?.amount === 8);

    // Her rotation casts the echo AFTER Ascent of Malice, which is why the
    // consumed half reads zero and the held half pays only the later steps.
    const echoAt = rotation.indexOf('__echo__');
    const ascentAt = rotation.indexOf('skill_ascent_of_malice');
    assert('her rotation casts Ascent of Malice BEFORE her Echo Skill',
        ascentAt >= 0 && echoAt > ascentAt);
    const ownEcho = { ownEchoName: 'Some Echo' };
    const levels = computeResourceTimeline(rotation, resourceDefsForResonator(GALBRENA, dataset, 1), null, ownEcho)
        .get('afterflame');
    assert('she holds nothing through Ascent of Malice', levels[ascentAt] === 0);
    assert('the echo grants 8, visible from the next step', levels[echoAt + 1] === 8);
    assert('and it never exceeds the cap', levels.every(level => level <= 40));
    const spent = computeResourceConsumption(rotation, resourceDefsForResonator(GALBRENA, dataset, 6), null, ownEcho)
        .get('afterflame');
    assert('so solo at S6 Ascent of Malice consumes ZERO — nothing is banked yet',
        resourceConsumedAt(new Map([['afterflame', spent]]), 'Afterflame', ascentAt) === 0);
    assert('a step with no echo equipped is no cast, and grants nothing',
        computeResourceTimeline(rotation, resourceDefsForResonator(GALBRENA, dataset, 1), null, { ownEchoName: null })
            .get('afterflame').every(level => level === 0));

    // clearedOnSwap: the gauge empties when she swaps OUT (team-sim), which is
    // the stated exception to "a gauge belongs to the CHARACTER". What teammates
    // feed it while she is benched is then carried IN (#19).
    assert('Afterflame is cleared on a swap', base.clearedOnSwap === true);
    const carried = new Map([['afterflame', 16]]);
    const withCarry = computeResourceTimeline(rotation, resourceDefsForResonator(GALBRENA, dataset, 1),
        carried, ownEcho).get('afterflame');
    assert('a carried-in level (teammates\' echoes while benched) is read', withCarry[0] === 16);
    assert('…and her own echo adds its 8 on top', withCarry[echoAt + 1] === 24);
    const recorded = computeResourceTimeline(rotation, resourceDefsForResonator(GALBRENA, dataset, 1), carried,
        { ...ownEcho, incomeLedgers: new Map([['afterflame', { lastFiring: {}, fastUntil: null, echoNames: ['Some Echo'] }]]) })
        .get('afterflame');
    assert('an echo name a teammate already triggered this cycle grants nothing ("same name only once")',
        recorded[echoAt + 1] === 16);
    // The rule it is an exception TO must still hold for a gauge that carries.
    const denia = computeResourceTimeline(['intro_knock_knock'],
        resourceDefsForResonator(1211, dataset, 0), new Map([['dark core', 3]])).get('dark core');
    assert('a gauge without the flag still carries in (Denia opens on her carried 3)',
        denia[0] === 3);

    // The two effects that read it, and the ceiling arithmetic.
    const resonator = dataset.resonators.find(entry => entry.id === GALBRENA);
    const held = resonator.resonanceChain[0].effects[0];
    const consumed = resonator.resonanceChain[5].effects[1];
    assert('S1.0 reads Afterflame HELD',
        held.stackTrigger?.type === 'resource' && held.stackTrigger.resource === 'Afterflame'
        && !held.stackTrigger.consumed);
    assert('S6.1 reads what the cast CONSUMES',
        consumed.stackTrigger?.type === 'resource' && consumed.stackTrigger.consumed === true);
    assert('S1 ceiling 80% / 2% per point equals the cap',
        Math.round(0.80 / held.perStack) === base.cap);
    assert('S6 ceiling 35% / 0.875% per point equals the cap',
        Math.round(0.35 / consumed.perStack) === base.cap);
    assert('both are scoped by NAME to the five skills the clauses list',
        held.skillKeys?.length === 12 && consumed.skillKeys?.length === 12);
}

// ── Income on a HIT, rate-limited by a cooldown (DamageTrigger rows) ─────────
{
    const def = [{ name: 'G', cap: 50, onDamage: [{ amount: 1, cooldown: 3 }], spendAll: ['burn'] }];
    const hits = (...times) => times.map(time => ({ at: time, element: 5 }));
    const context = { damageHits: [hits(0, 1), hits(2.5), [{ at: 3.2, element: 2 }], hits(3.5, 7), []] };
    const rotation = ['a', 'b', 'c', 'd', 'burn'];
    assert('a hit pays once its cooldown has run, and later steps see it',
        JSON.stringify(computeResourceTimeline(rotation, def, null, context).get('g')) === JSON.stringify([0, 1, 1, 2, 4]));
    assert('each element runs its OWN cooldown ("damage of the same Attribute")',
        computeResourceConsumption(rotation, def, null, context).get('g')[4] === 4);
    const ledger = computeResourceEndLedgers(['a'], def, null, { damageHits: [hits(0, 1)] }).get('g');
    assert('the carried ledger holds when each element last paid, on the segment clock',
        ledger.lastFiring['0:5'] === 0);
    const carried = computeResourceTimeline(['a', 'b'], def, null,
        { damageHits: [hits(0.5), []], incomeLedgers: new Map([['g', { lastFiring: { '0:5': -2 }, fastUntil: null, echoNames: [] }]]) }).get('g');
    assert('a carried cooldown still blocks a hit 2.5s after the last payment', carried[1] === 0);
}

// ── Team-wide income (#19): coordinated hits, a fast window, echo casts ──────
{
    const def = { name: 'G', cap: 50, onDamage: [{ amount: 1, cooldown: 3 }, { amount: 2, cooldown: 3, coordinated: true }],
        fastAfterOutro: { cooldown: 1, duration: 20 } };
    const empty = { lastFiring: {}, fastUntil: null, echoNames: [] };
    const credited = creditGaugeIncome(def, 0, empty, [
        { at: 0, element: 1 }, { at: 0.5, element: 1, coordinated: true }, { at: 4, element: 1, coordinated: true }]);
    assert('a coordinated hit pays BOTH effects, each on its own cooldown (+1, +2, then +1 +2)',
        credited.level === 6);
    const fast = creditGaugeIncome(def, 0, { ...empty, fastUntil: 2.5 }, [0, 1, 2, 3, 4].map(time => ({ at: time, element: 3 })));
    assert('inside the fast window the cooldown is 1s; after it, 3s again (0, 1, 2 pay; 3, 4 do not)', fast.level === 3);
    assert('the cap still holds', creditGaugeIncome(def, 49, empty, [{ at: 0, element: 2, coordinated: true }]).level === 50);

    const echoDef = { name: 'E', cap: 40, onEchoCast: { amount: 8 } };
    const echoes = creditGaugeIncome(echoDef, 0, empty, [{ at: 0, echoName: 'A' }, { at: 1, echoName: 'B' }, { at: 2, echoName: 'A' }]);
    assert('each distinct echo NAME pays once', echoes.level === 16);
    assert('…and the record is carried', JSON.stringify(echoes.ledger.echoNames) === JSON.stringify(['A', 'B']));
}

// ── Jinhsi's Incandescence: a per-point multiplier on the damage ROW (#95) ───
// "Consume up to 50 Incandescence, with each point of Incandescence granting
// bonus DMG Multiplier percentage to [Stella Glamor]." The game ships the
// per-point value on the Stella Glamor damage instance itself (BinData
// 1304310003, FormulaType 1, FormulaParam5), so it is added to the row's base
// multiplier — and the S6 row 1304310013 is the answer key: S6's "+45%" must
// scale the base AND the per-point part, which only a base-level addition does.
// Within her own segment the income is her own Spectro damage: trigger row
// 1304705001, +1, once every 3s (the other elements, Coordinated Attacks and
// her Outro's 1s rate are teammates' income, #19).
{
    const JINHSI = 1304;
    const STELLA = 'forte_heavy_illuminous_epiphany_stella_glamor';
    const incandescence = resourceDefsForResonator(JINHSI, dataset).find(def => def.name === 'Incandescence');
    const triggerRows = JSON.parse(readFileSync(resolve(__dirname, '../data/gauge-income.json'), 'utf8'))
        .resonators[String(JINHSI)].trigger;
    assert('Jinhsi has an Incandescence gauge on channel 1, cap 50 (the game\'s SpecialEnergy1Max)',
        incandescence?.channel === 1 && incandescence.cap === 50);
    // 24 DamageTrigger rows 13047{element}00{n}: n=1 +1/3s, n=2 +1/1s, n=3 +2/3s, n=4 +2/1s (n=3,4 gated
    // on a damage sub-type, the kit's Coordinated Attack). The 1s rows are her Outro's 20s window.
    const ruleOf = (suffix) => triggerRows.filter(row => row.passiveId.endsWith(suffix));
    const agrees = (rows, amount, cooldown) => rows.length === 6
        && rows.every(row => row.effect.amount === amount && row.cooldownSeconds === cooldown && row.channel === 1);
    const [anyHit, coordinated] = incandescence?.onDamage ?? [];
    assert('every element\'s damage pays +1 per 3s (rows 13047x001)',
        agrees(ruleOf('001'), anyHit?.amount, anyHit?.cooldown) && !anyHit.coordinated && anyHit.element === undefined);
    assert('every element\'s Coordinated Attack pays +2 per 3s (rows 13047x003)',
        agrees(ruleOf('003'), coordinated?.amount, coordinated?.cooldown) && coordinated.coordinated === true);
    assert('her Outro\'s window runs both at the 1s rows\' rate for 20s (Temporal Bender)',
        agrees(ruleOf('002'), 1, incandescence.fastAfterOutro?.cooldown) && agrees(ruleOf('004'), 2, 1)
        && incandescence.fastAfterOutro.duration === 20);
    assert('Stella Glamor consumes all of it', incandescence?.spendAll?.includes(STELLA));

    // The per-point value, against the kit's own table (an independent source).
    const nanoka = JSON.parse(readFileSync(resolve(__dirname, '../data/extracted-nanoka/characters/1304.json'), 'utf8'));
    const kitPerPoint = nanoka.skill_trees['7'].skill.level['10'];
    assert('the kit table names the per-Incandescence multiplier',
        kitPerPoint?.name === 'Additional multiplier per Incandescence');
    const stellaRow = dataset.damageTable[String(JINHSI)]
        .find(row => row.id === dataset.autoSkillMap[String(JINHSI)][STELLA].damageIds[0]);
    const perPointOk = kitPerPoint.param[0].every((text, level) =>
        Math.abs(parseFloat(text) / 100 - (stellaRow?.perPointMults?.[level] ?? NaN)) < 1e-9);
    assert('the Stella Glamor row carries the per-point multiplier at every level', perPointOk);

    const jinhsi = dataset.resonators.find(entry => entry.id === JINHSI);
    const rotation = rotationsById[String(JINHSI)].rotation;
    const stellaAt = rotation.indexOf(STELLA);
    const simAt = (chain) => {
        const build = { ...setChain(createBuild(jinhsi), chain), rotation };
        const sim = simulateRotation({ build, dataset, target: DEFAULT_TARGET });
        return { held: sim.resourceLevels.get('incandescence')?.[stellaAt], step: sim.steps[stellaAt] };
    };
    const sequenceZero = simAt(0);
    const level = sequenceZero.step.resolved.skillLv;
    assert(`Stella Glamor enters holding some Incandescence from her own hits (${sequenceZero.held})`, sequenceZero.held > 0);
    assert('S0: its multiplier is the base row plus that many points',
        Math.abs(sequenceZero.step.resolved.hits[0].skill.multiplier
            - (stellaRow.mults[level - 1] + sequenceZero.held * stellaRow.perPointMults[level - 1])) < 1e-9);
    // Answer key: BinData 1304310013 (the S6 row) — RateLv 50449, FormulaParam5 6458 at level 10.
    const sequenceSix = simAt(6);
    assert('S6: the multiplier reproduces the game\'s own S6 row (5.0449 + 0.6458 per point at L10)',
        sequenceSix.step.resolved.skillLv === 10
        // The key is rounded to 4 decimals, so its error grows by half a unit per point held.
        && Math.abs(sequenceSix.step.resolved.hits[0].skill.multiplier - (5.0449 + sequenceSix.held * 0.6458))
            <= 0.00005 * (1 + sequenceSix.held));
    // S2: "restores 50 Incandescence while staying out of combat for more than 4s" —
    // the fight opens on 50 from S2 (maintainer, 2026-12-22); below S2 it opens empty.
    const opening = (chain) => {
        const build = { ...setChain(createBuild(jinhsi), chain), rotation };
        return simulateRotation({ build, dataset, target: DEFAULT_TARGET }).resourceLevels.get('incandescence')[0];
    };
    assert('S0 and S1 open the fight on 0 Incandescence', opening(0) === 0 && opening(1) === 0);
    assert('S2 and above open it on 50', opening(2) === 50 && opening(6) === 50);
    assert('…which is the S2 node\'s own number',
        /restores 50 Incandescence while staying out of combat/.test(jinhsi.resonanceChain[1].desc));
    const scaledRows = dataset.damageTable[String(JINHSI)].filter(row => row.perPointMults);
    assert(`Stella Glamor is her only row with a per-point multiplier (${scaledRows.length})`,
        scaledRows.length === 1 && scaledRows[0] === stellaRow);
}

// ── Sigrika's Soliskin Vitality: a gauge fed only by the team's echo casts ────
// "When any nearby Resonators in the team cast Echo Skill, Sigrika gains 10 of
// [Soliskin Vitality], up to 60. Echoes with the same name can only trigger this
// effect once. Casting [Outro Skill] resets the record." Spent by each Schemata
// of Runes cast: 30 if she holds 30, else all of it.
{
    const SIGRIKA = 1412;
    const vitality = resourceDefsForResonator(SIGRIKA, dataset).find(def => def.name === 'Soliskin Vitality');
    const caps = dataset.resonators.find(entry => entry.id === SIGRIKA).specialEnergyCaps;
    const echoRow = JSON.parse(readFileSync(resolve(__dirname, '../data/gauge-income.json'), 'utf8'))
        .resonators[String(SIGRIKA)].trigger.find(row => row.passiveId === '1412999995');
    assert('Soliskin Vitality claims channel 3, the only one of hers that reads 60',
        vitality?.channel === 3 && vitality.cap === 60 && Object.values(caps).filter(cap => cap === 60).length === 1);
    assert('+10 per echo cast, the trigger row\'s amount on that channel',
        vitality?.onEchoCast?.amount === 10 && echoRow?.effect.amount === 10 && echoRow.channel === 3);
    assert('her Outro resets the record', vitality?.onEchoCast?.resetOn === 'outro');
    const levels = computeResourceConsumption(['forte_heavy_runic_outburst', 'forte_heavy_runic_chain_whip'], [vitality],
        new Map([['soliskin vitality', 50]])).get('soliskin vitality');
    assert('a Runic cast takes 30 while she holds 30, then all that is left', JSON.stringify(levels) === '[30,20]');
}

// ── In a team, the gauges fill from teammates' casts and hits (#19) ──────────
{
    const buildOf = (id) => representativeMemberBuild(dataset.resonators.find(entry => entry.id === id), dataset);
    const runTeam = (ids, passCount) => {
        let team = createTeam();
        ids.forEach((id, index) => { team = setTeamSlot(team, index, String(id)); });
        const builds = new Map(ids.map(id => [String(id), buildOf(id)]));
        return simulateTeamRotation({ team, resolveBuild: (id) => builds.get(id) ?? null, dataset, target: DEFAULT_TARGET, passCount });
    };
    const enteringLevel = (result, resonatorId, gauge, pass) => result.segments
        .find(segment => segment.resonatorId === resonatorId && segment.pass === pass && segment.simResult
            && (segment.kind === 'intro' || segment.kind === 'rotation'))
        ?.simResult.resourceLevels.get(gauge)?.[0];
    const teammateEchoNames = (result, resonatorId, pass) => new Set(result.segments
        .filter(segment => segment.resonatorId !== resonatorId && segment.pass === pass && segment.kind === 'rotation')
        .flatMap(segment => segment.steps.filter(step => step.skillKey === ECHO_STEP_KEY && step.resolved)
            .map(step => step.resolved.echoName)));

    const galbrenaTeam = runTeam([1410, 1411, 1208], 2);
    const names = teammateEchoNames(galbrenaTeam, 1208, 0);
    assert(`Galbrena enters her first turn holding 8 per distinct teammate echo (${names.size} names)`,
        names.size > 0 && enteringLevel(galbrenaTeam, 1208, 'afterflame', 0) === 8 * names.size);
    assert('her swap-out clears what she held, so her second turn opens on the teammates\' income again',
        enteringLevel(galbrenaTeam, 1208, 'afterflame', 1) === 8 * teammateEchoNames(galbrenaTeam, 1208, 1).size);

    const sigrikaTeam = runTeam([1410, 1411, 1412], 1);
    assert('Sigrika enters holding 10 per distinct teammate echo',
        enteringLevel(sigrikaTeam, 1412, 'soliskin vitality', 0) === 10 * teammateEchoNames(sigrikaTeam, 1412, 0).size);

    const jinhsiTeam = runTeam([1204, 1206, 1304], 1);
    const jinhsiEntering = enteringLevel(jinhsiTeam, 1304, 'incandescence', 0);
    assert(`Jinhsi enters holding Incandescence from her teammates' damage (${jinhsiEntering})`,
        jinhsiEntering > 0 && jinhsiEntering <= 50);
}

// ── Jiyan S6 Momentum (#31): the Finale pays 120% per stack it consumes ──────
{
    const jiyan = dataset.resonators.find(resonator => resonator.id === 1404);
    const finale = 'forte_heavy_emerald_storm_finale_damage';
    const finaleDamage = (chain, casts) => {
        const rotation = [...casts, finale];
        const build = { ...setChain(createBuild(jiyan), chain), rotation };
        // S5's ATK stacks come from the same casts, so they are switched off here.
        build.effectStacks = { ...build.effectStacks, 'S5.1': 0 };
        return simulateRotation({ build, dataset, target: DEFAULT_TARGET }).steps.at(-1).stepNonCrit;
    };
    const perStack = casts => finaleDamage(6, casts) / finaleDamage(6, []);
    assert('one Resonance Skill cast is one stack', Math.abs(perStack(['skill']) - 2.2) < 1e-6);
    assert('a Lance of Qingloong is a Heavy Attack, so it is one stack too',
        Math.abs(perStack(['liberation_lance_of_qingloong_1']) - 2.2) < 1e-6);
    assert('stacks stop at two', Math.abs(perStack(['skill', 'skill', 'skill']) - 3.4) < 1e-6);
    assert('a Finale spends every stack', finaleDamage(6, ['skill', finale]) === finaleDamage(6, [finale]));
    assert('below S6 the gauge does not exist',
        !resourceDefsForResonator(1404, dataset, 5).some(def => def.name === 'Momentum'));
}

// ── Stack counts of the kits resolved in #31, as the damage each cast deals ──
{
    const run = (id, chain, rotation, carried = {}) => simulateRotation({
        build: { ...setChain(createBuild(dataset.resonators.find(entry => entry.id === id)), chain), rotation },
        dataset, target: DEFAULT_TARGET, carryInResources: new Map(Object.entries(carried)),
    });
    const levels = (gauge, ...args) => run(...args).resourceLevels.get(gauge).join(',');
    const check = (name, expected, actual) => assert(`${name}: expected ${expected}, got ${actual}`, actual === expected);
    const near = (name, expected, actual) => check(name, expected.toFixed(4), actual.toFixed(4));
    const lastHit = (...args) => run(...args).steps.at(-1).stepNonCrit;

    const coda = 'basic_scarlet_coda';
    const codaRow = dataset.damageTable['1608'].find(row => row.id === dataset.autoSkillMap['1608'][coda].damageIds[0]);
    check('Phrolova S0 casts Scarlet Coda on her opening 10 Aftersound', '10', levels('aftersound', 1608, 0, [coda]));
    check('S2 adds 14 before the cast reads it', '24', levels('aftersound', 1608, 2, [coda]));
    check('S6 Apparition adds 8', '10,18', levels('aftersound', 1608, 6, ['forte_heavy_movement_of_fate_and_finality', 'basic_1']));
    // The rate-table index is the skill level's, so any level's own ratio is accepted.
    const codaGain = lastHit(1608, 0, [coda], { aftersound: 24 }) / lastHit(1608, 0, [coda], { aftersound: 0 });
    assert(`each Aftersound held adds its per-point multiplier (x${codaGain} at 24)`,
        codaRow.mults.some((base, level) => Math.abs(1 + 24 * codaRow.perPointMults[level] / base - codaGain) < 1e-6));

    const whip = 'forte_heavy_runic_chain_whip', trueName = 'forte_heavy_forte_circuit_learn_my_true_name';
    const vitality = points => ({ 'soliskin vitality': points });
    const whipGain = points => lastHit(1412, 0, [whip], vitality(points)) / lastHit(1412, 0, [whip], vitality(0));
    near('Sigrika: 10 Soliskin Vitality is a 15% Amplification', 1.15, whipGain(10));
    near('20 is 30%', 1.3, whipGain(20));
    near('30 is +50% multiplier and one Innate Gift?', 1.5 * 1.3, whipGain(30));
    check('two Innate Gift? at most, spent by True Name', '1,2,2,0',
        levels('innate gift?', 1412, 0, [whip, whip, trueName, 'basic_1'], vitality(60)));
    check('S3 True Name keeps them', '1,2,2,2',
        levels('innate gift?', 1412, 3, [whip, whip, trueName, 'basic_1'], vitality(60)));

    const sublime = 'liberation_sublime_is_the_sun_everbright_protector';
    check('Augusta S1 opens on 2 Crown of Wills and Sublime spends them after its own damage', '2,0',
        levels('crown of wills', 1306, 1, [sublime, 'basic_1']));
    check('S6 opens on 4', '4', levels('crown of wills', 1306, 6, ['basic_1']));
    const critRatio = crowns => {
        const [step] = run(1306, 1, ['basic_1'], { 'crown of wills': crowns }).steps;
        return step.stepCrit / step.stepNonCrit;
    };
    near('S1 pays 15% Crit. DMG per Crown', 0.3, critRatio(2) - critRatio(0));

    const fleurdelys = 'forte_basic_1';
    const conviction = points => run(1409, 1, [fleurdelys], { conviction: points }).steps[0].stepDamage;
    assert('Cartethyia S1 pays per 30 Conviction, not per point',
        conviction(29) === conviction(0) && conviction(30) > conviction(29) && conviction(120) > conviction(90));

    check('Jiyan S5 Intro fills 15 stacks', '0,15', levels('resolution', 1404, 5, ['intro', 'basic_1']));
    const roars = run(1203, 6, ['liberation_cosmos_frolicking_1', 'basic_1', 'basic_1']).resourceLevels.get('lost lamb');
    assert(`Encore S6 stacks on Cosmos Rave hits only (${roars})`, roars[0] === 0 && roars[1] > 0 && roars[2] === roars[1]);
}

console.log(`rotation-resources: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
