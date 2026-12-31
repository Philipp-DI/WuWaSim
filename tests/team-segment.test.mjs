/**
 * The segment seam: every team segment goes through `runSegment` (roadmap
 * step 6, #104; decided in #50).
 *
 *   node tests/team-segment.test.mjs
 *
 * Pins three things:
 *   1. What each segment kind reads. Step 9 (#107) gave Intro and Outro Tune
 *      Strain; step 10 (#108) changed the value team-sim passes as `target`,
 *      not a row (tests/thread-of-bane.test.mjs); step 16 (#114) gave both the
 *      team buffs, scoped per hit like any other hit's.
 *   2. A segment that produces nothing says why, and leaves the carry alone.
 *   3. The carry: read on the segment clock, returned on the team clock.
 * And the status-damage split: inside a team context a segment prices no
 * status damage; the team's one enemy timeline does (CLAUDE.md, "Status damage
 * is priced once, on one enemy timeline").
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import {
    runSegment, SEGMENT_KIND, SEGMENT_REASON, TEAM_INPUTS_READ, CARRY_READ, CARRY_WRITTEN, emptyCarry,
} from '../src/core/team-segment.js';
import { representativeMemberBuild } from '../tools/optimize/team-rank.js';
import { DEFAULT_TARGET } from '../src/core/target.js';
import { applyPatch } from '../src/data/loader.js';
import { simulateTeamRotation } from '../src/core/team-sim.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataset = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

const buildOf = (resonatorId) =>
    representativeMemberBuild(dataset.resonators.find(resonator => resonator.id === resonatorId), dataset);
const context = (overrides = {}) => ({ dataset, timingMode: 'toa', startTime: 0, target: DEFAULT_TARGET, ...overrides });
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

// ── 1. What each kind reads ──────────────────────────────────────────────────
{
    assert('the rotation reads every team input', same(TEAM_INPUTS_READ.rotation,
        ['target', 'amplifyContext', 'enemyStatuses', 'teamBuffs', 'externalBuffWindows', 'tuneStrainAmplify', 'teamHits']));
    assert('the Intro reads team buffs, not enemy statuses',
        same(TEAM_INPUTS_READ.intro, ['target', 'amplifyContext', 'teamBuffs', 'externalBuffWindows', 'tuneStrainAmplify']));
    assert('the Outro reads team buffs, not enemy statuses or the incoming amplify',
        same(TEAM_INPUTS_READ.outro, ['target', 'teamBuffs', 'externalBuffWindows', 'tuneStrainAmplify']));
    assert('off-field reads all but the incoming amplify',
        same(TEAM_INPUTS_READ.offField, ['target', 'enemyStatuses', 'teamBuffs', 'externalBuffWindows', 'tuneStrainAmplify']));
    assert('carry: rotation reads and writes all five', same(CARRY_READ.rotation, ['fires', 'resources', 'resourceTicks', 'states', 'incomeLedgers'])
        && same(CARRY_WRITTEN.rotation, ['fires', 'resources', 'resourceTicks', 'states', 'incomeLedgers']));
    // States since #33: Rebecca's Intro switches her mode, and her rotation starts in it.
    assert('carry: the Intro reads and writes all five', same(CARRY_READ.intro, ['fires', 'resources', 'resourceTicks', 'states', 'incomeLedgers'])
        && same(CARRY_WRITTEN.intro, ['fires', 'resources', 'resourceTicks', 'states', 'incomeLedgers']));
    assert('carry: off-field reads the fires and writes nothing', same(CARRY_READ.offField, ['fires'])
        && same(CARRY_WRITTEN.offField, []));
    assert('carry: the Outro reads the fires and writes nothing', same(CARRY_READ.outro, ['fires']) && same(CARRY_WRITTEN.outro, []));
    // An input a kind does not read must not reach the sim: a huge amplify on
    // the Outro's context changes nothing.
    const carlotta = buildOf(1107);
    const plain = runSegment(SEGMENT_KIND.OUTRO, { build: carlotta }, context(), emptyCarry());
    const withAmplify = runSegment(SEGMENT_KIND.OUTRO, { build: carlotta },
        context({ amplifyContext: [{ scope: { type: 'element', elementId: null }, value: 5 }] }),
        emptyCarry());
    assert(`Carlotta's Outro deals damage (${plain.result?.totals.skillDamage})`, plain.result?.totals.skillDamage > 0);
    assert('an unread input does not reach the Outro',
        withAmplify.result?.totals.skillDamage === plain.result?.totals.skillDamage);
    // A read input does: the team's Tune Strain amplify enters the Outro's
    // All-DMG amplify bucket, which holds nothing else on the Outro.
    const withTuneStrain = runSegment(SEGMENT_KIND.OUTRO, { build: carlotta },
        context({ tuneStrainAmplify: 0.5 }), emptyCarry());
    const outroRise = withTuneStrain.result?.totals.skillDamage / plain.result?.totals.skillDamage;
    assert(`the team's Tune Strain reaches the Outro (×${outroRise})`, Math.abs(outroRise - 1.5) < 1e-9);
    const introPlain = runSegment(SEGMENT_KIND.INTRO, { build: carlotta }, context(), emptyCarry());
    const introWithTuneStrain = runSegment(SEGMENT_KIND.INTRO, { build: carlotta },
        context({ tuneStrainAmplify: 0.5 }), emptyCarry());
    assert("the team's Tune Strain reaches the Intro",
        introWithTuneStrain.result?.totals.skillDamage > introPlain.result?.totals.skillDamage);

    // Team buffs reach Intro and Outro hits by the same rules as any hit
    // (.claude/rules/invariants-team-gear.md): an unscoped bonus applies, one
    // scoped to another skill type does not, one naming the segment's own does.
    const damageWith = (kind, teamBuffs) =>
        runSegment(kind, { build: carlotta }, context({ teamBuffs }), emptyCarry()).result?.totals.skillDamage;
    for (const [kind, plainDamage] of [['intro', introPlain.result?.totals.skillDamage], ['outro', plain.result?.totals.skillDamage]]) {
        assert(`${kind}: an All-DMG team buff applies`, damageWith(kind, { dmgAll: 0.5 }) > plainDamage);
        assert(`${kind}: a team ATK buff applies`, damageWith(kind, { atkRatio: 0.2 }) > plainDamage);
        assert(`${kind}: a Liberation-scoped team buff does not`,
            damageWith(kind, { dmgBySkillType: { liberation: 5 } }) === plainDamage);
        assert(`${kind}: a team buff naming the ${kind} applies`,
            damageWith(kind, { dmgBySkillType: { [kind]: 0.5 } }) > plainDamage);
    }
}

// ── 2. Reason codes ──────────────────────────────────────────────────────────
{
    const carry = { fires: null, resources: new Map([['x', 1]]), resourceTicks: null };
    const galbrena = runSegment(SEGMENT_KIND.OUTRO, { build: buildOf(1208) }, context(), carry);
    assert('Galbrena\'s Outro is paid by the off-field lane',
        galbrena.result === null && galbrena.reason === SEGMENT_REASON.OUTRO_PAID_OFF_FIELD);
    const sanhua = runSegment(SEGMENT_KIND.OUTRO, { build: buildOf(1102) }, context(), carry);
    assert('Sanhua has no Outro damage row', sanhua.result === null && sanhua.reason === SEGMENT_REASON.NO_OUTRO_KEY);
    assert('a refused segment returns the carry unchanged', sanhua.carry === carry && galbrena.carry === carry);
    const broken = runSegment(SEGMENT_KIND.INTRO, { build: buildOf(1107) }, context({ dataset: { ...dataset, get baseStats() { throw new Error('forced'); } } }), carry);
    assert(`an Intro that throws says so (got ${broken.reason})`,
        broken.result === null && broken.reason === SEGMENT_REASON.THREW && broken.carry === carry);
}

// ── 3. The carry crosses the clock ───────────────────────────────────────────
{
    const denia = buildOf(1211);
    const intro = runSegment(SEGMENT_KIND.INTRO, { build: denia }, context({ startTime: 40 }), emptyCarry());
    assert('Denia\'s Intro returns her gauge levels', intro.carry.resources instanceof Map && intro.carry.resources.size > 0);
    const introFires = intro.carry.fires?.keys.map(([, time]) => time) ?? [];
    assert(`the Intro's cast enters the fire ledger on the team clock (${introFires})`,
        introFires.length === 1 && introFires[0] > 40);

    // #37: Chisa's "Casting Intro Skill ... grants 20% Havoc DMG Bonus ... for 12s".
    const chisa = buildOf(1508);
    const chisaIntro = runSegment(SEGMENT_KIND.INTRO, { build: chisa }, context({ startTime: 40 }), emptyCarry());
    const startTime = 40 + chisaIntro.result.totals.time;
    const firstHit = (carry) => runSegment(SEGMENT_KIND.ROTATION, { build: chisa }, context({ startTime }), carry)
        .result.steps.find(step => step.stepDamage > 0).stepDamage;
    const afterIntro = firstHit(chisaIntro.carry);
    const withoutFire = firstHit({ ...chisaIntro.carry, fires: null });
    assert(`Chisa's Intro raises her next hit (${withoutFire} -> ${afterIntro})`, afterIntro > withoutFire * 1.02);

    // #171: a set reads the same carry. Sierra Gale: +30% Aero DMG for 15 s after the Intro Skill.
    const jiyan = { ...buildOf(1404), echoes: buildOf(1404).echoes.map(echo => ({ ...echo, sonataId: 4 })),
        rotation: ['basic_1', 'basic_2'], rotationMeta: [{}, {}] };
    const jiyanIntro = runSegment(SEGMENT_KIND.INTRO, { build: jiyan }, context({ startTime: 40 }), emptyCarry());
    const introEnd = 40 + jiyanIntro.result.totals.gameTime;
    const sierraWindow = (kind, start) => runSegment(kind, { build: jiyan }, context({ startTime: start }), jiyanIntro.carry)
        .result.buffWindows.find(window => window.sonataId === 4 && !window.external);
    assert('Sierra Gale runs 15 s from the Intro into the rotation',
        Math.abs(sierraWindow(SEGMENT_KIND.ROTATION, introEnd)?.gameEnd - 15) < 1e-9);
    assert('…keeps running off field, with what is left of it',
        Math.abs(sierraWindow(SEGMENT_KIND.OFF_FIELD, introEnd + 10)?.gameEnd - 5) < 1e-9);
    assert('…and is gone 15 s later', !sierraWindow(SEGMENT_KIND.OFF_FIELD, introEnd + 15));

    const rotation = runSegment(SEGMENT_KIND.ROTATION, { build: denia }, context({ startTime: 40 }), intro.carry);
    const lastFire = Math.max(...rotation.carry.fires.keys.map(([, time]) => time));
    assert(`fires come back on the team clock (last ${lastFire.toFixed(2)}s, segment ${rotation.result.totals.time.toFixed(2)}s from 40s)`,
        lastFire > 40 && lastFire <= 40 + rotation.result.totals.time + 1e-9);

    // Team-wide income's ledger (#19) crosses the clock like the fires do.
    const jinhsi = runSegment(SEGMENT_KIND.ROTATION, { build: buildOf(1304) }, context({ startTime: 40 }), emptyCarry());
    const paidAt = Object.values(jinhsi.carry.incomeLedgers.get('incandescence').lastFiring);
    assert(`Jinhsi's income ledger comes back on the team clock (${paidAt.map(time => time.toFixed(2))})`,
        paidAt.length > 0 && paidAt.every(time => time >= 40 && time <= 40 + jinhsi.result.totals.time + 1e-9));
    const resumed = runSegment(SEGMENT_KIND.ROTATION, { build: buildOf(1304) }, context({ startTime: 40 }),
        { ...emptyCarry(), incomeLedgers: new Map([['incandescence', { lastFiring: { '0:5': 39 }, fastUntil: null, echoNames: [] }]]) });
    assert('…and goes in on the segment clock: a payment 1s before the segment delays the first one',
        resumed.result.resourceLevels.get('incandescence').join() !== jinhsi.result.resourceLevels.get('incandescence').join());

    const offField = runSegment(SEGMENT_KIND.OFF_FIELD, { build: denia }, context({ startTime: 80 }), rotation.carry);
    assert('an off-field segment writes no carry', offField.carry.fires === rotation.carry.fires
        && offField.carry.resources === rotation.carry.resources);
}

// ── 4. Inside a team context, a segment prices no status damage ──────────────
// The team owns the one enemy timeline and prices status damage once, when the
// run ends (roadmap step 8, #106). Cartethyia's solo reference rotation deals
// status damage, so her segments are where a priced lane would show.
{
    const cartethyia = buildOf(1409);
    const segments = [SEGMENT_KIND.INTRO, SEGMENT_KIND.ROTATION, SEGMENT_KIND.OFF_FIELD, SEGMENT_KIND.OUTRO]
        .map(kind => [kind, runSegment(kind, { build: cartethyia }, context(), emptyCarry()).result])
        .filter(([, result]) => result);
    assert(`every segment kind that produced a result was checked (${segments.length})`, segments.length >= 2);
    for (const [kind, result] of segments) {
        assert(`${kind}: no status damage priced`, result.statusDamage === null && result.totals.statusDamage === null);
        assert(`${kind}: damage is skill damage`, result.totals.damage === result.totals.skillDamage);
    }
}

// ── 5. An Outro that spawns a field (#92) ────────────────────────────────────
// Encore's Thermal Field and Rebecca's turret are fields their Outro swap
// spawns (data/patch.json fieldSummons, so the dataset is patched the way the
// app loads it). The Outro segment itself casts nothing; the field's hits land
// on their own clock: Encore 4 ticks from the swap, Rebecca's turret switched
// to its 21-shot overload when Lucy's Intro follows her Outro.
{
    const patched = applyPatch(dataset, JSON.parse(readFileSync(resolve(__dirname, '../data/patch.json'), 'utf8')));
    const patchedBuild = id => representativeMemberBuild(patched.resonators.find(resonator => resonator.id === id), patched);
    for (const id of [1203, 1308]) {
        const outro = runSegment(SEGMENT_KIND.OUTRO, { build: patchedBuild(id) }, context({ dataset: patched }), emptyCarry());
        assert(`${id}: the Outro segment is paid by its field`,
            outro.result === null && outro.reason === SEGMENT_REASON.OUTRO_PAID_OFF_FIELD);
    }
    const runTeam = slots => simulateTeamRotation({
        team: { slots }, resolveBuild: patchedBuild, dataset: patched,
        target: DEFAULT_TARGET, passCount: 3, timingMode: 'toa',
    });
    const fieldSteps = (result, name) => result.segments
        .filter(segment => segment.kind === 'offField').flatMap(segment => segment.steps)
        .filter(step => step.fieldSummon === name);

    const encoreTeam = runTeam([1209, 1203, 1511]);
    const swaps = encoreTeam.segments.filter(segment => segment.kind === 'outro' && segment.resonatorId === 1203)
        .map(segment => segment.startTime);
    const ticks = fieldSteps(encoreTeam, 'Thermal Field');
    assert(`Encore: every Thermal Field tick lands 0, 1.5, 3 or 4.5s after one of her Outros (${ticks.length} ticks, ${swaps.length} Outros)`,
        ticks.length >= 4 && ticks.length <= 4 * swaps.length && ticks.every(step => swaps.some(swap =>
            [0, 1.5, 3, 4.5].some(offset => Math.abs(step.startTime - swap - offset) < 1e-6))));
    assert('Encore: the ticks deal damage', ticks.every(step => step.stepDamage > 0));

    const shots = fieldSteps(runTeam([1110, 1308, 1511]), 'Preem Choom turret');
    assert(`Rebecca > Lucy: the turret fires only its overload shots, 21 per Outro (${shots.length})`,
        shots.length >= 21 && shots.length % 21 === 0
        && shots.every(step => step.skillKey === 'outro_preem_choom_turret_overload' && step.stepDamage > 0));
}

console.log(`team-segment: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
