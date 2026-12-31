/**
 * Outro Skills: their DAMAGE, their mode-gated buffs, and the cap raise one of
 * them opens.
 *
 *   node tests/outro.test.mjs
 *
 * Three defects this pins, all found 2026-08-07 while chasing a 2.6x team-DPS
 * shortfall against a published benchmark:
 *
 *  1. An Outro node's `level` map is EMPTY — the skill does not scale with skill
 *     level — so preprocess walked zero params and 55 of 56 resonators shipped
 *     with no outro damage row at all. team-sim scored a hard-coded 0 for every
 *     swap in every team, losing up to 795% of ATK per member per pass.
 *  2. An outro that is a MODE MENU was read as one flat grant: Denia's took its
 *     value from the Tune Strain branch and its duration from the Fusion Burst
 *     one, then handed the mix to every build regardless of mode.
 *  3. Chisa's Outro raises the max stacks of every Negative Status by 3, which
 *     doubles this roster's Fusion Burst damage. It was in no table at all.
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { simulateTeamRotation } from '../src/core/team-sim.js';
import { createBuild, setChain, setEcho } from '../src/core/build.js';
import { incomingResonatorContribution } from '../src/core/buffs/conditional-buffs.js';
import { createTeam, setTeamSlot } from '../src/core/team.js';
import { capRaiseOutroGates, capRaiseWindowsFromInflicts, buildEnemyStatusTimeline, STATUS_CAP_RAISES } from '../src/core/enemy-status.js';

// The game's own per-stack table — the lift is only worth what this says.
const NS_TABLE = JSON.parse(readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), '../data/status-damage.json'), 'utf8')).statuses;

const __dirname = dirname(fileURLToPath(import.meta.url));
const d = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

const target = { level: 90, atkLv: 90, resistances: {} };
const byName = (name) => d.resonators.find(r => r.name === name);
const outroEntry = (id) => Object.entries(d.autoSkillMap[String(id)] ?? {})
    .find(([key, def]) => !key.startsWith('_') && def.skillType === 'outro') ?? null;

// ── The rows exist, and only where the game states damage ────────────────────
{
    // 13 until 2026-08-13, when the second sentence shape (see the bottom of
    // this file) recovered Lynae's and Iuno's. The remaining 41 outros state no
    // damage at all — they are buff/heal transfers, which is ordinary WuWa
    // design, so this number is NOT expected to keep climbing toward 56.
    const withRow = d.resonators.filter(r => outroEntry(r.id));
    // 17 at 3.6: Jingran (795% of ATK) and Qingxiao (800%) ship a pure DAMAGE
    // outro, a row and no outroBuff. 18 at 3.7: Hsin's outro does BOTH — "dealing
    // Electro DMG equal to 100% of Hsin's ATK" (row 13110008000, 1.0 x ATK) plus
    // a mode-keyed amplify menu in outroBuffs — so the halves are not exclusive.
    // 20 since #92: Encore's Thermal Field tick and Rebecca's turret shot are
    // Outro rows (tools/preprocess/outro-summon-rows.mjs), cast by their fields.
    // 21 since #174: Calcharo's Phantom slashes once per Outro.
    assert(`21 resonators have an outro damage row (got ${withRow.length})`, withRow.length === 21);

    // Bullet 1301600005 lands 195.98 % (row 1301610001) and 391.96 % (1301610002) within 0.7 s.
    const calcharo = byName('Calcharo');
    assert('Calcharo\'s Outro is one 587.94% slash, not a turret',
        Math.abs(d.damageTable['1301'].find(entry => entry.id === outroEntry(1301)?.[1].damageIds[0])?.mults[9] - 5.8794) < 1e-9
        && !calcharo.offFieldActions?.length);

    const [key, def] = outroEntry(byName('Carlotta').id);
    const row = d.damageTable['1107'].find(entry => entry.id === def.damageIds[0]);
    assert('Carlotta\'s outro key is derived from the skill name', key === 'outro_closing_remark');
    assert('…its multiplier is the 794.2% the description states',
        Math.abs(row.mults[9] - 7.942) < 1e-9);
    assert('…and it is FLAT across the level band (an Outro has no level curve)',
        row.mults[0] === row.mults[19] && row.mults.length === 20);
    assert('…scaling and element come from the node (Glacio, ATK)',
        row.element === 1 && row.relatedProp === 7);
    assert('an outro row is never offered in the rotation palette', def.paletteInclude === false);

    // An outro the off-field lane already pays must NOT also carry a row that
    // the team sim would cast — Rover: Havoc summons, Galbrena bursts.
    for (const name of ['Rover: Havoc']) {
        const resonator = byName(name);
        assert(`${name}'s outro damage stays in the off-field lane only`,
            !outroEntry(resonator.id)
            && resonator.offFieldActions.some(action => action.trigger === 'outro'));
    }
}

// ── The team sim casts them, credits the outgoing member, and refuses the
//    double count ─────────────────────────────────────────────────────────────
function runTeam(names, rotations = {}, passCount = 1) {
    let team = createTeam();
    const builds = new Map();
    names.forEach((name, index) => {
        const resonator = byName(name);
        const build = setChain(createBuild(resonator), 0);
        const map = d.autoSkillMap[String(resonator.id)];
        build.rotation = (rotations[name] ?? Object.keys(map).filter(k => !k.startsWith('_')).slice(0, 2));
        builds.set(build.id, build);
        team = setTeamSlot(team, index, build.id);
    });
    return simulateTeamRotation({ team, resolveBuild: (id) => builds.get(id) ?? null, dataset: d, target, passCount });
}

{
    const result = runTeam(['Carlotta', 'Sanhua']);
    const outro = result.segments.find(s => s.kind === 'outro' && s.resonatorId === 1107);
    assert('Carlotta\'s outro segment carries real damage', (outro?.damage ?? 0) > 0);
    assert('…and its one step is the outro row', outro?.steps?.length === 1);
    // The outro plays in parallel with the incoming Intro, so it must not push
    // the shared cursor — its window overlaps the next segment rather than
    // preceding it (the same rule the segment's own note states).
    assert('the outro does not advance the shared cursor',
        Math.abs((outro.endTime - outro.startTime) - 1) < 1e-6);
    const carlottaTotal = result.memberTotals.find(m => m.resonatorId === 1107);
    assert('outro damage is credited to the OUTGOING member',
        carlottaTotal.damage >= outro.damage);

    // Galbrena's outro is already paid as an outroBurst off-field action; the
    // segment must stay at zero or the same cast is counted twice.
    const galbrena = runTeam(['Galbrena', 'Sanhua']);
    const gOutro = galbrena.segments.find(s => s.kind === 'outro' && s.resonatorId === 1208);
    assert('Galbrena\'s outro segment stays at 0 (the off-field lane owns it)',
        (gOutro?.damage ?? 0) === 0);

    // A buff-only outro still produces a segment, just with no damage.
    const chisa = runTeam(['Chisa', 'Sanhua']);
    const cOutro = chisa.segments.find(s => s.kind === 'outro' && s.resonatorId === 1508);
    assert('a buff-only outro still emits a segment, at 0 damage',
        !!cOutro && cOutro.damage === 0);
}

// ── Mode-gated outro buffs ───────────────────────────────────────────────────
{
    const denia = byName('Denia');
    assert('Denia\'s outro has exactly one grant, and it is mode-gated',
        denia.outroBuffs.length === 1 && denia.outroBuffs[0].mode === 'tune_strain');
    assert('…with the Tune Strain branch\'s OWN value and duration (15% / 16s)',
        Math.abs(denia.outroBuffs[0].value - 0.15) < 1e-9 && denia.outroBuffs[0].duration === 16);
    assert('…and the Fusion Burst branch grants nothing here — it amplifies the '
        + 'STATUS\'s damage, not the wielder\'s hits',
        !denia.outroBuffs.some(buff => buff.mode === 'fusion_burst'));

    // The gate is honoured at hand-off: the same Denia grants the amplify in one
    // mode and nothing in the other.
    const runMode = (mode) => {
        let team = createTeam();
        const builds = new Map();
        [['Denia', mode], ['Sanhua', null]].forEach(([name, m], index) => {
            const resonator = byName(name);
            const build = setChain(createBuild(resonator), 0);
            const map = d.autoSkillMap[String(resonator.id)];
            build.rotation = Object.keys(map).filter(k => !k.startsWith('_')).slice(0, 3);
            if (m) build.resonanceMode = m;
            builds.set(build.id, build);
            team = setTeamSlot(team, index, build.id);
        });
        const result = simulateTeamRotation({ team, resolveBuild: (id) => builds.get(id) ?? null, dataset: d, target, passCount: 1 });
        return result.memberTotals.find(m => m.resonatorId === 1102).damage;
    };
    assert('Sanhua takes MORE from a Tune Strain Denia than a Fusion Burst one',
        runMode('tune_strain') > runMode('fusion_burst'));
}

// ── A Unison-gated outro grant reaches only a Unison recipient ───────────────
// Suoming: "While having Unison Boon, they also gain 25% Resonance Skill DMG
// Amplification", and Unison Boon goes only to Resonators who can trigger Unison
// Response. Measured against the same grant with the gate stripped, so the test
// isolates the gate rather than asserting an absolute number.
{
    const suoming = byName('Suoming');
    const gated = suoming.outroBuffs.find(buff => buff.recipientRole === 'unison');
    assert('Suoming\'s Unison Boon branch is the only role-gated grant on the roster',
        gated?.scope?.skillType === 'skill' && Math.abs(gated.value - 0.25) < 1e-9
        && d.resonators.flatMap(resonator => resonator.outroBuffs ?? []).filter(buff => buff.recipientRole).length === 1);
    const skillOnly = (name) => Object.keys(d.autoSkillMap[String(byName(name).id)])
        .filter(key => d.autoSkillMap[String(byName(name).id)][key].skillType === 'skill').slice(0, 1);
    const incomingDamage = (name) => runTeam(['Suoming', name], { Suoming: ['liberation_umbral_canopy_miasma_lock'], [name]: skillOnly(name) })
        .memberTotals.find(member => member.resonatorId === byName(name).id).damage;
    const withoutGate = (name) => {
        delete gated.recipientRole;
        try { return incomingDamage(name); } finally { gated.recipientRole = 'unison'; }
    };
    assert('a non-Unison recipient (Sanhua) does not get it', incomingDamage('Sanhua') < withoutGate('Sanhua'));
    assert('a Unison recipient (Hsin) does', Math.abs(incomingDamage('Hsin') - withoutGate('Hsin')) < 1e-6);
    const index = suoming.outroBuffs.indexOf(gated);
    suoming.outroBuffs.splice(index, 1);
    let hsinWithoutGrant;
    try { hsinWithoutGrant = incomingDamage('Hsin'); } finally { suoming.outroBuffs.splice(index, 0, gated); }
    assert('…and it is worth something to her (so the equality above is not vacuous)',
        incomingDamage('Hsin') > hsinWithoutGrant);
}

// ── Chisa's Outro cap raise ──────────────────────────────────────────────────
{
    assert('Chisa owns a cap raise', !!STATUS_CAP_RAISES[1508]);
    const gates = capRaiseOutroGates(12.5, 1508, 0);
    assert('her outro opens a 20s gate at the swap',
        gates.length === 1 && gates[0].start === 12.5 && gates[0].end === 32.5);
    assert('a resonator without an outro-gated raise opens none',
        capRaiseOutroGates(12.5, 1102, 0).length === 0);
    // Suisui's raise is gated on a rotation STEP, not the outro — the two lanes
    // must not leak into each other.
    assert('Suisui\'s step-gated raise is not an outro gate',
        capRaiseOutroGates(12.5, 1110, 0).length === 0);

    // What the raise DOES: it lifts the cap in force, which for a resetOnMax
    // status like Fusion Burst is the DETONATION point. 10 → 13 stacks, and the
    // game's own per-stack table takes the multiplier 6.9863 → 13.9726 — the
    // burst lands later and is worth twice as much.
    const applications = Array.from({ length: 16 }, (_, i) => ({
        status: 'fusion_burst', t: i * 0.5, stacks: 1, applicatorId: 1211, applicatorLevel: 90,
    }));
    const raises = capRaiseWindowsFromInflicts(
        applications,
        [{ resonatorId: 1508, chain: 0 }, { resonatorId: 1211, chain: 0 }],
        capRaiseOutroGates(0, 1508, 0));
    const raised = buildEnemyStatusTimeline(applications, raises);
    const plain = buildEnemyStatusTimeline(applications, []);
    assert('the base Fusion Burst cap is 10', plain.capAt('fusion_burst', 2) === 10);
    assert('…and 13 while Chisa\'s Resonant Thread of Closure holds',
        raised.capAt('fusion_burst', 2) === 13);
    assert('the raise lapses with the 20s gate, not silently forever',
        raised.capAt('fusion_burst', 60) === 10);
    assert('the per-stack table doubles across that lift',
        Math.abs(NS_TABLE.fusion_burst.byStacks['13'] / NS_TABLE.fusion_burst.byStacks['10'] - 2) < 0.01);
}

// ── The SECOND outro-damage sentence shape (2026-08-13) ─────────────────────
// The game writes outro damage two ways, and the pass above read only one of
// them: "deals <Element> DMG equal to X% of <name>'s ATK". The other puts the
// multiplier FIRST and names no scaling stat at all — "Attack the target and
// deal {0} Spectro DMG" — and two resonators ship ONLY that shape, so their
// outro damage was dropped silently, with no warning and no diff.
{
    const outroRowOf = (id) => {
        const damageId = outroEntry(id)?.[1]?.damageIds?.[0];
        return damageId == null ? null
            : (d.damageTable[String(id)] ?? []).find(row => row.id === damageId) ?? null;
    };

    for (const [id, name, element] of [[1509, 'Lynae', 5], [1410, 'Iuno', 4]]) {
        const row = outroRowOf(id);
        assert(`${name}'s outro ships a damage row`, !!row);
        assert(`${name}'s outro multiplier is the stated 100%`, row?.mults?.[0] === 1);
        assert(`${name}'s outro carries her own element`, row?.element === element);
        // Neither node states a scaling stat and both ship an empty `damage`
        // map, so this is the ATK default — pinned so a future edit that starts
        // guessing a stat here is visible.
        assert(`${name}'s outro scales off ATK`, row?.relatedProp === 7);
        assert(`${name}'s outro has NO level curve`,
            !!row && row.mults.length === 20 && new Set(row.mults).size === 1);
    }

    // The other half of the same finding, pinned so it does not get "fixed"
    // back: an Outro Skill with no damage clause must stay at ZERO. All three of
    // the benchmark team's outros are buff-only in the GAME's own text (Chisa's
    // raises negative-status max stacks; Denia's and Aemeath's hand mode-gated
    // amplification to the incoming resonator), so a zero there is the right
    // answer and not a missing extraction. This was reported as a defect twice.
    for (const [id, name] of [[1508, 'Chisa'], [1211, 'Denia'], [1210, 'Aemeath']]) {
        assert(`${name}'s buff-only outro correctly deals no damage`, outroEntry(id) === null);
    }
}

// ── Echo buffs handed to the INCOMING resonator (2026-08-13) ────────────────
// Four echoes grant the next resonator a buff on the Outro swap and NONE was
// modelled — the only echo buff the pipeline read was the TEAM-wide "DMG Boost"
// shape, which "grants … to the incoming Resonator" does not match. The values
// come from the echo's own per-level param ladder, the same way a weapon's come
// from `effectParams[rank-1]`.
{
    const echoOf = (name) => d.echoes.find(entry => entry.name === name);
    const glommoth = echoOf('Glommoth');
    assert('Glommoth carries an incoming-resonator buff', !!glommoth?.activeSkill?.incomingBuff);
    assert('…12% Glacio DMG Bonus for 15s',
        glommoth?.activeSkill?.incomingBuff?.bucket === 'dmgElement'
        && glommoth?.activeSkill?.incomingBuff?.elementId === 1
        && Math.abs(glommoth.activeSkill.incomingBuff.value - 0.12) < 1e-9
        && glommoth.activeSkill.incomingBuff.duration === 15);

    // The transfer only happens when the echo is in SLOT 0 (only that skill is
    // ever cast) and the rotation actually casts it — the clause reads "casting
    // Outro Skill within Ns AFTER summoning".
    const lucilla = d.resonators.find(entry => entry.id === 1109);
    const buildWith = (echoId, rotation) => {
        let build = setChain(createBuild(lucilla), 0);
        [4, 3, 3, 1, 1].forEach((cost, index) => {
            build = setEcho(build, index, { id: index === 0 ? echoId : null, cost, level: 25,
                mainStat: null, subStats: [], sonataId: 30 });
        });
        return { ...build, rotation, rotationMeta: rotation.map(() => ({})) };
    };
    const glacioOf = (build) =>
        incomingResonatorContribution(build, d, lucilla).dmgByElement?.[1] ?? 0;
    const withEcho = glacioOf(buildWith(glommoth.id, ['basic_1', '__echo__']));
    const withoutCast = glacioOf(buildWith(glommoth.id, ['basic_1']));
    assert('casting Glommoth adds exactly 12% Glacio to the incoming bundle',
        Math.abs((withEcho - withoutCast) - 0.12) < 1e-9);
    assert('…and not casting it adds nothing',
        Math.abs(withoutCast - glacioOf(buildWith(null, ['basic_1', '__echo__']))) < 1e-9);

    // Fallacy of No Return states its team ATK LITERALLY ("all team members 10%
    // bonus ATK for 20s") — no {N} param to read, so it does not scale with echo
    // level either.
    const fallacy = echoOf('Fallacy of No Return');
    assert('Fallacy of No Return grants team ATK',
        Math.abs((fallacy?.activeSkill?.teamBuff?.atkRatio ?? 0) - 0.10) < 1e-9);
    assert('…for 20s', fallacy?.activeSkill?.teamBuff?.duration === 20);
    // It is a single echo, not one of several skins — checked because Nightmare
    // variants ship as separate echoes with different effects.
    assert('Fallacy of No Return has no variant that would duplicate it',
        d.echoes.filter(entry => /Fallacy/i.test(String(entry.name))).length === 1);
}

// ── An Outro grant runs out after its duration (#90) ─────────────────────────
// Baizhi's Outro: the incoming Resonator's DMG is amplified by 15% for 6s. The
// window opens at the swap and runs on the game clock (a freeze holds it), so a
// receiver's step landing past 6s of game time no longer reads it. Measured
// against the same grant made permanent and the grant removed.
{
    const baizhi = byName('Baizhi');
    const grant = baizhi.outroBuffs[0];
    assert('Baizhi\'s Outro grants 15% All DMG for 6s',
        grant.duration === 6 && Math.abs(grant.value - 0.15) < 1e-9 && grant.scope.elementId === null);
    const sanhuaRotation = Array.from({ length: 6 }, () => ['basic_1', 'basic_2', 'basic_3', 'basic_4']).flat();
    const sanhuaSteps = () => {
        const result = runTeam(['Baizhi', 'Sanhua'], { Baizhi: ['basic_1'], Sanhua: sanhuaRotation });
        const intro = result.segments.find(segment => segment.kind === 'intro' && segment.resonatorId === 1102);
        const rotation = result.segments.find(segment => segment.kind === 'rotation' && segment.resonatorId === 1102);
        // No Liberation, so no freeze: the game clock is the team clock here.
        const frozen = [intro, rotation].some(segment => segment.simResult.totals.gameTime !== segment.simResult.totals.time);
        return { swap: intro.startTime, frozen, steps: rotation.steps };
    };
    const { swap, frozen, steps: timed } = sanhuaSteps();
    grant.duration = null;
    let permanent;
    try { permanent = sanhuaSteps().steps; } finally { grant.duration = 6; }
    baizhi.outroBuffs = [];
    let none;
    try { none = sanhuaSteps().steps; } finally { baizhi.outroBuffs = [grant]; }

    const close = (actual, expected) => Math.abs(actual - expected) < 1e-6 * Math.max(1, Math.abs(expected));
    assert('no freeze in this rotation (so team time is game time)', !frozen);
    const inside = timed.filter(step => step.endTime <= swap + 6);
    const expired = timed.filter(step => step.startTime >= swap + 6);
    assert('the rotation runs on both sides of the 6s window (so the checks below are not vacuous)',
        inside.length > 0 && expired.length > 0);
    assert('a step inside the 6s window reads the grant in full',
        inside.every(step => close(step.stepDamage, permanent[step.index].stepDamage)
            && step.stepDamage > none[step.index].stepDamage));
    assert('a step starting after the 6s window reads no grant',
        expired.every(step => close(step.stepDamage, none[step.index].stepDamage)));
    assert('…while a permanent grant would still have paid it',
        expired.every(step => permanent[step.index].stepDamage > none[step.index].stepDamage));
}

// ── A team-wide Outro grant reaches every member inside its window (#91) ─────
// Mornye: "Resonators in the team gain 25% All DMG Amplification for 30s".
// Aemeath: "all Resonators in the team except Aemeath gain 10% … for 20s".
// Each run is compared against the same team with the giver's grant removed.
{
    const withoutGrant = (name, run) => {
        const resonator = byName(name);
        const saved = resonator.outroBuffs;
        resonator.outroBuffs = [];
        try { return run(); } finally { resonator.outroBuffs = saved; }
    };
    const rotationOf = (result, id, pass) => result.segments
        .find(segment => segment.kind === 'rotation' && segment.resonatorId === id && segment.pass === pass);
    const ratio = (paid, unpaid) => paid.damage / unpaid.damage;

    const short = { Mornye: ['basic_1'], Sanhua: ['basic_1'], Baizhi: ['basic_1', 'basic_2'] };
    const trio = () => runTeam(['Mornye', 'Sanhua', 'Baizhi'], short);
    const granted = trio();
    const bare = withoutGrant('Mornye', trio);
    const baizhi = rotationOf(granted, 1103, 0);
    assert('the third member plays inside Mornye\'s 30s (so the check is not vacuous)',
        baizhi.endTime - rotationOf(granted, 1209, 0).endTime < 30);
    assert('Mornye\'s grant reaches the THIRD member, not just the incoming one',
        ratio(baizhi, rotationOf(bare, 1103, 0)) > 1.01);
    assert('…and still reaches the incoming member',
        ratio(rotationOf(granted, 1102, 0), rotationOf(bare, 1102, 0)) > 1.01);

    const duo = (name) => () => runTeam([name, 'Sanhua'],
        { [name]: [Object.keys(d.autoSkillMap[String(byName(name).id)])[1]], Sanhua: ['basic_1'] }, 2);
    const mornyeBack = rotationOf(duo('Mornye')(), 1209, 1);
    assert('Mornye\'s own copy pays her next turn inside the 30s ("Resonators in the team")',
        ratio(mornyeBack, rotationOf(withoutGrant('Mornye', duo('Mornye')), 1209, 1)) > 1.01);
    const aemeathBack = rotationOf(duo('Aemeath')(), 1210, 1);
    assert('Aemeath\'s grant skips Aemeath ("except Aemeath")',
        Math.abs(ratio(aemeathBack, rotationOf(withoutGrant('Aemeath', duo('Aemeath')), 1210, 1)) - 1) < 1e-9);
}

// ── A gated Outro grant pays only when its condition holds (#126) ────────────
// Baizhi's 15% for 6s, given each gate in turn: `enemyStatusGate` needs one of
// the statuses on the enemy (or inflicted by the member reading it),
// `inflictGate` needs the member reading it to inflict one. Sanhua and Baizhi
// inflict nothing; Hiyuki inflicts Glacio Chafe.
{
    const baizhi = byName('Baizhi');
    const grant = baizhi.outroBuffs[0];
    const rotationOf = (result, id) => result.segments.find(segment => segment.kind === 'rotation' && segment.resonatorId === id);
    const withGrant = (extra, run) => {
        baizhi.outroBuffs = extra === null ? [] : [{ ...grant, ...extra }];
        try { return run(); } finally { baizhi.outroBuffs = [grant]; }
    };
    const damageOf = (names, id, extra) => withGrant(extra, () => rotationOf(runTeam(names,
        { Baizhi: ['basic_1'], Sanhua: ['basic_1', 'basic_2'], Hiyuki: ['forte_basic_iai'] }), id).damage);
    const pays = (names, id, extra) => damageOf(names, id, extra) / damageOf(names, id, null);

    assert('control: the ungated grant pays Sanhua', pays(['Baizhi', 'Sanhua'], 1102, {}) > 1.01);
    assert('an enemy-status gate with no such status on the enemy pays nothing',
        pays(['Baizhi', 'Sanhua'], 1102, { enemyStatusGate: ['glacio_chafe'] }) === 1);
    assert('…and pays when a teammate left the status on the enemy (Hiyuki\'s Glacio Chafe)',
        pays(['Hiyuki', 'Baizhi', 'Sanhua'], 1102, { enemyStatusGate: ['glacio_chafe'] }) > 1.01);
    assert('an inflict gate pays nothing to a member who inflicts none of its statuses',
        pays(['Baizhi', 'Sanhua'], 1102, { inflictGate: ['glacio_chafe'] }) === 1);
    assert('…and pays a member who does (Hiyuki inflicts Glacio Chafe)',
        pays(['Baizhi', 'Hiyuki'], 1108, { inflictGate: ['glacio_chafe'] }) > 1.01);
}

console.log(`outro: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
