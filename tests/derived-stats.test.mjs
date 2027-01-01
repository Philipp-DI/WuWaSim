// tests/derived-stats.test.mjs — kit effects derived from their source's own
// final stat: "for every 1% of X's Energy Regen exceeding 100%, …" (#142).
import { readFileSync } from 'fs';
import { simulateRotation } from '../src/core/sim.js';
import { simulateTeamRotation } from '../src/core/team-sim.js';
import { createBuild, setChain, setEcho } from '../src/core/build.js';
import { PROP, resolveTotalStats } from '../src/core/stats.js';
import { bindDerivedBuffs } from '../tools/preprocess/derived-buffs.mjs';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const dataset = read('../data/wuwa-data.json');
const TARGET = { level: 90, atkLv: 90, resistances: {} };

let failed = 0;
function assert(name, cond) {
    if (cond) { console.log(`  ok   ${name}`); } else { console.log(`  FAIL ${name}`); failed++; }
}
const near = (actual, expected) => Math.abs(actual - expected) < 1e-6;

/** A build with five echoes carrying `subStats` each: [propId, percent]. */
function buildWith(id, rotation, { chain = 0, subStats = [] } = {}) {
    let build = setChain(createBuild(dataset.resonators.find(entry => entry.id === id)), chain);
    for (let slot = 0; slot < 5; slot++) {
        build = setEcho(build, slot, { id: null, cost: [4, 3, 3, 1, 1][slot], level: 25, sonataId: null, mainStat: null,
            subStats: subStats.map(([propId, value]) => ({ propId, addType: 1, value, isPercent: true })) });
    }
    return { ...build, rotation, rotationMeta: rotation.map(() => ({})) };
}
const simulate = build => simulateRotation({ build, dataset, target: TARGET });
const critOf = step => step.resolved.hits[0].result.breakdown;

const LILY = 1512, MORNYE = 1209, SIGRIKA = 1412, LUCIELLE = 1513, AUGUSTA = 1306, ROCCIA = 1606, QIUYUAN = 1411;
const SHOREKEEPER = 1505;

// ── Scoped to one skill, off the wielder's own Energy Regen ─────────────────
{
    const keys = ['intro_first_bloom', 'intro_eternal_bloom', 'forte_heavy_woven_fairytale', 'forte_heavy_fairytale_s_finale', 'forte_heavy_phantasm_s_end'];
    const build = buildWith(LILY, keys, { subStats: [[PROP.ENERGY_REGEN, 12]] });
    const { critRate, critDmg, energyRegen } = resolveTotalStats(build, dataset);
    const over = energyRegen - 1;
    assert('the Lily build is over the 100% threshold and under the cap', over > 0.3 && over < 1);
    for (const step of simulate(build).steps) {
        const named = ['intro_eternal_bloom', 'forte_heavy_fairytale_s_finale', 'forte_heavy_phantasm_s_end'].includes(step.skillKey);
        const { critRate: rate, critDmg: dmg } = critOf(step);
        assert(`Lily ${step.skillKey}: ${named ? 'one copy of the grant' : 'no grant'}`,
            near(rate, critRate + (named ? 0.5 * over : 0)) && near(dmg, critDmg + (named ? over : 0)));
    }
}
{
    const build = buildWith(MORNYE, ['liberation'], { subStats: [[PROP.ENERGY_REGEN, 60]] });
    const { critDmg } = resolveTotalStats(build, dataset);
    const { critRate: rate, critDmg: dmg } = critOf(simulate(build).steps[0]);
    assert('Mornye: capped at +80% Crit. Rate and +160% Crit. DMG', near(rate, 0.85) && near(dmg, critDmg + 1.6));
    const bare = resolveTotalStats(buildWith(MORNYE, []), dataset);
    assert('Mornye: her inherent +10% is part of the Energy Regen it reads', near(bare.energyRegen - bare.breakdown.resonatorBase.energyRegen, 0.1));
}
{
    const build = buildWith(LUCIELLE, ['liberation'], { chain: 6, subStats: [[PROP.ENERGY_REGEN, 10]] });
    const stats = resolveTotalStats(build, dataset);
    const over = stats.energyRegen - 1;
    const { critRate, critDmg, dmgBonus } = critOf(simulate(build).steps[0]);
    assert('Lucielle: her Liberation gains Crit. Rate, Crit. DMG (S6) and Spectro DMG',
        near(critRate, stats.critRate + 0.5 * over) && near(critDmg, stats.critDmg + 3.125 * over)
        && near(dmgBonus, (stats.dmgBonusByElement[5] ?? 0) + (stats.dmgBonusBySkillType.liberation ?? 0) + 0.75 * over));
}
{
    const window = simulate(buildWith(SIGRIKA, ['basic_1'], { subStats: [[PROP.ENERGY_REGEN, 8]] }))
        .effectWindows.find(entry => entry.key === 'IH1.2');
    const { energyRegen } = resolveTotalStats(buildWith(SIGRIKA, [], { subStats: [[PROP.ENERGY_REGEN, 8]] }), dataset);
    assert('Sigrika: the page shows the value, not the 2% coefficient', near(window?.effect.value, 2 * (energyRegen - 1.25)));
}

// ── Off the live Crit. Rate, kit effects included ────────────────────────────
{
    // S2: +20% per Crown of Wills, then 2% Crit. DMG per 1% over 100%.
    const build = { ...buildWith(AUGUSTA, ['basic_1'], { chain: 2, subStats: [[PROP.CRIT_RATE, 15]] }), effectStacks: { 'S2.0': 2 } };
    const { critRate, critDmg } = resolveTotalStats(build, dataset);
    const { critDmg: dmg } = critOf(simulate(build).steps[0]);
    assert('Augusta S2: Crit. DMG reads the Crit. Rate her own Crowns raised', critRate < 1 && critRate + 0.4 > 1
        && near(dmg - critDmg - (critOfWithoutS2()), 2 * (critRate + 0.4 - 1)));
    function critOfWithoutS2() {
        const lower = { ...build, effectStacks: { 'S2.0': 0 } };
        return critOf(simulate(lower).steps[0]).critDmg - critDmg;
    }
}

// ── A snapshot keeps the stat it was cast with ───────────────────────────────
{
    // S3: her Intro gives +10% Crit. Rate for 15s; her Liberation reads it, and its ATK outlives it.
    const lastStep = opener => {
        const rotation = [opener, 'liberation', ...Array(38).fill('basic_1')];
        return simulate(buildWith(ROCCIA, rotation, { chain: 3, subStats: [[PROP.CRIT_RATE, 10]] })).steps.at(-1);
    };
    const [raised, plain] = [lastStep('intro'), lastStep('basic_1')];
    assert('the Crit. Rate buff is over and the 30s ATK is not', raised.gameStartTime > 15 && raised.gameStartTime < 30
        && near(critOf(raised).critRate, critOf(plain).critRate));
    assert('Roccia: her ATK keeps the Crit. Rate of the cast', near(critOf(raised).scale - critOf(plain).scale, 100));
}

// ── Team grants: the GIVER's stat, from the cast that grants it ──────────────
function teammateSteps(giver, receiver) {
    const builds = { [giver.resonatorId]: { ...giver, id: giver.resonatorId }, [receiver.resonatorId]: { ...receiver, id: receiver.resonatorId } };
    const result = simulateTeamRotation({ team: { slots: [giver.resonatorId, receiver.resonatorId] },
        resolveBuild: id => builds[id], dataset, target: TARGET, passCount: 1 });
    return result.memberSteps.get(receiver.resonatorId).filter(step => step.skillKey === 'basic_1');
}
{
    const receiver = buildWith(LILY, ['basic_1']);
    const crit = [[PROP.CRIT_RATE, 12]];                       // 5% + 60% = 65%
    const withCast = teammateSteps(buildWith(ROCCIA, ['liberation'], { subStats: crit }), receiver)[0];
    const without = teammateSteps(buildWith(ROCCIA, ['basic_1'], { subStats: crit }), receiver)[0];
    const flat = critOf(withCast).scale - critOf(without).scale;
    const giverCrit = resolveTotalStats(buildWith(ROCCIA, [], { subStats: crit }), dataset).critRate;
    assert('Roccia: a teammate gains 1 ATK per 0.1% of HER Crit. Rate over 50%', near(flat, (giverCrit - 0.5) * 1000));
}
{
    const receiver = buildWith(LILY, ['basic_1']);
    const crit = [[PROP.CRIT_RATE, 9]];
    const withCast = teammateSteps(buildWith(QIUYUAN, ['liberation'], { subStats: crit }), receiver)[0];
    const without = teammateSteps(buildWith(QIUYUAN, ['basic_1'], { subStats: crit }), receiver)[0];
    const giverCrit = resolveTotalStats(buildWith(QIUYUAN, [], { subStats: crit }), dataset).critRate;
    assert('Qiuyuan: a teammate gains 2% Crit. DMG per 1% of HIS Crit. Rate over 50%',
        near(withCast.stepCrit / without.stepCrit, 1 + 2 * (giverCrit - 0.5) / critOf(without).critMult.rolled));
}
{
    // Stellarealm is not modelled, so nothing opens it: the value is right, the slot stays off.
    const receiver = buildWith(LILY, ['basic_1']);
    const step = teammateSteps(buildWith(SHOREKEEPER, ['liberation_healing']), receiver)[0];
    assert('Shorekeeper: her Stellarealm crit is not paid while its trigger is unknown',
        near(critOf(step).critRate, resolveTotalStats(receiver, dataset).critRate));
}

// ── The clause picks the row by its own numbers ──────────────────────────────
{
    const clause = "For every 1% of Lily's Energy Regen exceeding 100%, this skill gains 0.5% Crit. Rate, up to 80%.";
    const node = () => ({ id: 1, skillNodeEffects: [{ desc: clause, skillKeys: ['intro'],
        effects: [{ stat: 'critRate', value: 0.005, condition: clause }] }] });
    const row = policy => ({ 1: [{ buffId: 1, attribute: 8, value: 0.5, calculationPolicy: policy }] });
    assert('a row with the stated threshold and cap binds', bindDerivedBuffs(node(), row([2, 11, 1, 1, 0, 10000, 1, 8000])) === 1);
    assert('a row with another cap is refused', bindDerivedBuffs(node(), row([2, 11, 1, 1, 0, 10000, 1, 4000])) === 0);
    assert('a row with another threshold is refused', bindDerivedBuffs(node(), row([2, 11, 1, 1, 0, 19000, 1, 8000])) === 0);
}

console.log(failed ? `\nderived-stats: ${failed} FAILED` : '\nderived-stats: all passed');
process.exit(failed ? 1 : 0);
