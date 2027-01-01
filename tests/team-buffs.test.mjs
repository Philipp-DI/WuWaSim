/**
 * Team Effect Model — L3 team-wide buff propagation (P13).
 *
 * A buff GRANTED TO "all team members" reaches every member; a personal buff (or
 * a self buff gated on a team CONDITION) does not. Solo path unchanged.
 *
 *   node tests/team-buffs.test.mjs
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { isTeamWideBuff, teamWideContribution, teamWideWindowSpecs, mergeTeamBundles } from '../src/core/buffs.js';
import { resolveTotalStats, PROP } from '../src/core/stats.js';
import { simulateTeamRotation } from '../src/core/team-sim.js';
import { simulateRotation } from '../src/core/sim.js';
import { applyPatch } from '../src/data/loader.js';
import { applyBuffsToSteps } from '../src/core/buffs/buff-windows.js';
import { createBuild, setEcho } from '../src/core/build.js';
import { weaponExternalGrants, sonataExternalGrants } from '../src/core/buffs/external-buffs.js';
import { weaponConditionalContribution, weaponTeamWindowSpecs } from '../src/core/buffs/conditional-buffs.js';
import { MARK_APPLY_RULES, fireTimes, refreshedWindows } from '../src/core/buffs/weapon-team-windows.js';
import { STATUS_APPLY_RULES } from '../src/core/enemy-status.js';
import { teamMemberBuildFor } from '../src/data/meta-loader.js';
import { parseSonataBuffs } from '../src/core/buffs/sonata-buffs.js';
import { applyTeamRecipe } from '../src/ui/components/build-editor/suggested-teams-panel.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const d = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));
const meta = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-meta.json'), 'utf8'));
const resonatorOf = (id) => d.resonators.find(r => r.id === id);
const TARGET = { level: 90, atkLv: 90, resistances: {} };

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

function build(id, sonataId, rot = null, chain = 0) {
    let b = { ...createBuild(resonatorOf(id)), chain };
    for (let i = 0; i < 5; i++) b = setEcho(b, i, { id: null, cost: [4, 3, 3, 1, 1][i], level: 25, sonataId,
        mainStat: { propId: PROP.CRIT_DMG, addType: 1, value: 44, isPercent: true }, subStats: [] });
    if (rot) b = { ...b, rotation: rot, rotationMeta: rot.map(() => ({})), id };
    return b;
}

// ── recipient vs actor classification ────────────────────────────────────────
{
    assert('"all team members\' ATK" → team-wide', isTeamWideBuff("After Intro Skill is cast, all team members' ATK is increased by 20% for 30s."));
    assert('"DMG Bonus of all team members" → team-wide', isTeamWideBuff('Outro Skill increases the Glacio DMG Bonus of all team members by 20%.'));
    assert('"Resonators in the team gain" → team-wide', isTeamWideBuff('All nearby Resonators in the team gain Crit. DMG increase'));
    assert('"Resonators in the team INFLICT … Aemeath\'s Crit DMG" → NOT team-wide (self buff, team condition)',
        !isTeamWideBuff("when Resonators in the team inflict Fusion Burst, Aemeath's Crit. DMG is increased by 60%"));
    assert('a plain self buff is not team-wide', !isTeamWideBuff('Crit. DMG is increased by 30%.'));
}

// ── teamWideContribution / teamWideWindowSpecs partition (2026-07-15) ─────────
// A team-wide effect lives in exactly ONE of the two paths: WINDOWED when its
// castMatch trigger + seconds window are resolvable (→ team-buff timeline),
// FLAT otherwise (unconditional auras, unresolved triggers, crit kinds).
{
    // Changli S4 ("after Intro, all team members' ATK +20% for 30s") is
    // windowable → OUT of the flat bundle, IN the window specs.
    const changliFlat = teamWideContribution(build(1205, 2, null, 6), resonatorOf(1205));
    assert('Changli S4 team ATK is no longer in the FLAT bundle (windowed)', changliFlat.atkRatio === 0);
    const changliSpecs = teamWideWindowSpecs(build(1205, 2, null, 6), resonatorOf(1205));
    assert('Changli S4 appears as a window spec (intro trigger, 30s, +20% ATK)',
        changliSpecs.length === 1 && changliSpecs[0].triggerSkillType === 'intro'
        && changliSpecs[0].seconds === 30 && Math.abs(changliSpecs[0].bonusPct - 0.2) < 1e-9
        && changliSpecs[0].bonusKind === 'atk');
    const changliS0 = teamWideWindowSpecs(build(1205, 2, null, 0), resonatorOf(1205)); // S4 locked at seq 0
    assert('Changli grants nothing at S0 (sequence-gated)', changliS0.length === 0
        && teamWideContribution(build(1205, 2, null, 0), resonatorOf(1205)).atkRatio === 0);
    // Carlotta S4 IS a team buff, and reads as one since 2026-08-07: "Casting
    // Heavy Attack … grants all Resonators in the team 25% Resonance Skill DMG
    // Bonus for 30s." It was scoped to self only because TEAM_RECIPIENT_RE had
    // no pattern for a grant VERB in front of the team phrase — the assertion
    // here used to read that parser gap back as a fact about her kit.
    const carlotta = teamWideContribution(build(1107, 1, null, 6), resonatorOf(1107));
    assert('Carlotta grants no FLAT team buff (S4 is windowed, not an aura)',
        carlotta.atkRatio === 0 && Object.keys(carlotta.dmgByElement).length === 0);
    const carlottaSpecs = teamWideWindowSpecs(build(1107, 1, null, 6), resonatorOf(1107));
    assert('Carlotta S4 is a heavy-triggered 30s team window (+25% Resonance Skill DMG)',
        carlottaSpecs.length === 1 && carlottaSpecs[0].triggerSkillKeys.includes('heavy')
        && carlottaSpecs[0].seconds === 30 && Math.abs(carlottaSpecs[0].bonusPct - 0.25) < 1e-9);
    assert('Carlotta grants nothing at S0 (sequence-gated)',
        teamWideWindowSpecs(build(1107, 1, null, 0), resonatorOf(1107)).length === 0);
    // Roccia's "+1 ATK per 0.1% Crit. Rate over 50%" was read as +50% ATK (#31).
    assert('Roccia: a Crit. Rate threshold is not a team ATK bonus',
        teamWideContribution(build(1606, 1, null, 0), resonatorOf(1606)).atkRatio === 0);
    // Shorekeeper S2 (+40% team ATK, unconditional always-on) has no honest
    // window to derive → stays FLAT, exactly as before.
    const shorekeeper = d.resonators.find(r => /shorekeeper/i.test(r.name));
    const shorekeeperFlat = teamWideContribution(build(shorekeeper.id, 1, null, 6), shorekeeper);
    assert('Shorekeeper unconditional team ATK stays in the FLAT bundle', Math.abs(shorekeeperFlat.atkRatio - 0.4) < 1e-9);
    assert('…and is NOT double-emitted as a window spec', teamWideWindowSpecs(build(shorekeeper.id, 1, null, 6), shorekeeper).length === 0);
}

// ── Team-buff TIMELINE: window-path sonata buffs reach teammates by literal
// team-time overlap (2026-07-15, replacing the flat sonataTeamWideContribution).
// A support's "increases the ATK of all party members by 15% for 30s upon
// healing allies" (Rejuvenating Glow) opens a real window when the support
// heals; a LATER-playing teammate's steps inside that window are buffed (and
// list it in activeBuffNames); steps outside are not.
{
    const glowId = d.sonatas.find(s => s.name === 'Rejuvenating Glow')?.id;
    const havocId = d.sonatas.find(s => s.name === 'Havoc Eclipse')?.id;
    // Chisa (1508, healer) plays FIRST with a short healing rotation; Carlotta
    // (1107) plays second — her early steps fall inside Glow's 30s window.
    const chisaRot = ['basic_2', 'basic_rending_lunge', 'basic_death_snip', 'liberation'];
    const carl = build(1107, 1, meta.characters['1107'].referenceRotation);
    const run = (sonataId) => {
        const chisa = build(1508, sonataId, chisaRot);
        const blds = { 1508: chisa, 1107: carl };
        return simulateTeamRotation({ team: { slots: [1508, 1107] }, resolveBuild: (id) => blds[id], dataset: d, target: TARGET });
    };
    const glow = run(glowId), havoc = run(havocId);
    const carlDmg = (r) => r.memberTotals.find(m => m.resonatorId === 1107).damage;
    const carlSteps = (r) => r.memberSteps.get(1107) ?? [];
    assert('Glow-buffed Carlotta out-damages Havoc-Eclipse-Chisa Carlotta (window reaches her)',
        carlDmg(glow) > carlDmg(havoc));
    const buffed = carlSteps(glow).filter(s => (s.activeBuffNames ?? []).some(n => /\+15% ATK · Chisa/.test(n)));
    assert('Carlotta steps INSIDE the Glow window list the received buff', buffed.length > 0);
    assert('Havoc Eclipse (self-only) never reaches Carlotta',
        carlSteps(havoc).every(s => !(s.activeBuffNames ?? []).some(n => /Chisa/.test(n))));
    // The Glow window renders from the WIELDER's map, tagged teamWide — and the
    // buffed teammate steps are EXACTLY the ones whose start falls inside it
    // (literal team-time overlap; steps past the window's end are unbuffed).
    const glowWins = (glow.memberStackedBuffWindows.get(1508) ?? []).filter(w => w.teamWide);
    assert('the wielder emits the team-wide Glow window for the UI', glowWins.length === 1 && Math.abs(glowWins[0].bonusPct - 0.15) < 1e-9);
    const win = glowWins[0];
    const inWin = carlSteps(glow).filter(s => s.startTime + 1e-6 >= win.start && s.startTime < win.end);
    assert('buffed teammate steps are exactly the steps inside the window', buffed.length === inWin.length);
    // A NON-healer wielding Glow never heals → the window never opens → nothing
    // reaches the teammate (the old supportTable gate, now emergent from the sim).
    const carlAsWielder = build(1107, glowId, meta.characters['1107'].referenceRotation);
    const jin = build(1304, 5, meta.characters['1304'].referenceRotation);
    const blds2 = { 1107: carlAsWielder, 1304: jin };
    const r2 = simulateTeamRotation({ team: { slots: [1107, 1304] }, resolveBuild: (id) => blds2[id], dataset: d, target: TARGET });
    assert('Rejuvenating Glow on a non-healer opens no window (no heal → no trigger)',
        (r2.memberStackedBuffWindows.get(1107) ?? []).every(w => !/ATK/.test(w.name) || !w.teamWide));
}

// ── one buff applied again is refreshed, never doubled (#170) ────────────────
// Rejuvenating Glow's buff 30000007002 holds one stack per target, whoever applied it.
{
    const refs = JSON.parse(readFileSync(resolve(__dirname, '../data/reference-rotations.json'), 'utf8'));
    const GLOW = 7, BAIZHI = 1103, VERINA = 1503, CARLOTTA = 1107, SANHUA = 1102;
    const rotationOf = (id) => refs[id]?.rotation ?? meta.characters[id].referenceRotation;
    const runOf = (members) => {
        const builds = Object.fromEntries(members.map(member => [member.resonatorId, member]));
        return simulateTeamRotation({ team: { slots: members.map(member => member.resonatorId) },
            resolveBuild: id => builds[id], dataset: d, target: TARGET, passCount: 3 });
    };
    const copiesHeld = (run, holder, granters, pattern) => run.memberSteps.get(holder).map(step => ({
        open: granters.flatMap(id => run.memberStackedBuffWindows.get(id) ?? [])
            .filter(window => window.teamWide && pattern.test(window.name) && step.startTime >= window.start && step.startTime < window.end).length,
        paid: step.activeBuffNames.filter(name => pattern.test(name)).length,
    }));
    const carlotta = build(CARLOTTA, 1, rotationOf(CARLOTTA));
    const baizhi = build(BAIZHI, GLOW, rotationOf(BAIZHI));
    const oneHealer = copiesHeld(runOf([carlotta, baizhi]), CARLOTTA, [BAIZHI], /\+15% ATK/);
    assert('the Intro and the rotation of one healer each open a window over Carlotta', oneHealer.some(step => step.open > 1));
    assert('…and she holds one copy', oneHealer.every(step => step.paid <= 1));

    const verina = build(VERINA, GLOW, rotationOf(VERINA));
    const twoHealers = runOf([carlotta, baizhi, verina]);
    const onVerina = copiesHeld(twoHealers, VERINA, [BAIZHI, VERINA], /\+15% ATK/);
    assert('a second wearer opens a window over her own', onVerina.some(step => step.open > 1));
    assert('…and holds one copy, her own or her teammate\'s', onVerina.every(step => step.paid <= 1));

    const steps = [{ index: 0, startTime: 0, endTime: 1, stepDamage: 100, stepCrit: 100, stepNonCrit: 100,
        resolved: { hits: [{ skill: { element: 1, skillType: 'basic' }, result: { expected: 100, crit: 100, nonCrit: 100, breakdown: {} } }] } }];
    const damageUnder = (stackLimit, count) => {
        const [step] = structuredClone(steps);
        applyBuffsToSteps([step], Array.from({ length: count }, () => (
            { start: 0, end: 5, bonusPct: 0.1, bonusKind: 'dmgAll', stacks: 1, buffKey: 'same', stackLimit })));
        return step.stepDamage;
    };
    assert('two windows of a one-stack buff pay once', Math.abs(damageUnder(1, 2) - 110) < 1e-9);
    assert('three windows of a two-stack buff pay twice', Math.abs(damageUnder(2, 3) - 120) < 1e-9);
    assert('Sanhua S6 keeps its own cap of 2 across her windows',
        teamWideWindowSpecs(build(SANHUA, 1, null, 6), resonatorOf(SANHUA))[0].stackLimit === 2);
}

// ── resolveTotalStats folds an external team bundle ──────────────────────────
{
    const carl = build(1107, 1);
    const base = resolveTotalStats(carl, d).atk;
    const buffed = resolveTotalStats(carl, d, null, { atkRatio: 0.2 }).atk;
    assert('external team ATK raises resolved ATK', buffed > base * 1.1);
    assert('null team bundle = solo (unchanged)', resolveTotalStats(carl, d, null, null).atk === base);
}

// ── mergeTeamBundles sums element/skill/atk buckets ──────────────────────────
{
    const m = mergeTeamBundles([{ atkRatio: 0.2, dmgByElement: { 1: 0.1 } }, { atkRatio: 0.1, dmgByElement: { 1: 0.05, 2: 0.2 } }]);
    assert('merge sums atkRatio', Math.abs(m.atkRatio - 0.3) < 1e-9);
    assert('merge sums per-element', Math.abs(m.dmgByElement[1] - 0.15) < 1e-9 && Math.abs(m.dmgByElement[2] - 0.2) < 1e-9);
}

// ── integration: a teammate's team-ATK lifts the carry — WINDOWED (2026-07-15):
// Changli S4 triggers on her INTRO cast, which only fires when she SWAPS IN
// (slot ≥ 2 or a later pass) — so she plays second (intro fires at her swap-in)
// and Carlotta third, inside the 30s window. With S0 (locked) there is no
// window and no lift. Slot-0-Changli honestly grants nothing in pass 0 (no
// intro cast → no trigger — the flat model used to credit this regardless).
{
    const carl = build(1107, 1, meta.characters['1107'].referenceRotation);
    const jinhsi = build(1304, 5, meta.characters['1304'].referenceRotation);
    const run = (changliSeq) => {
        const changli = build(1205, 2, meta.characters['1205'].referenceRotation, changliSeq);
        const blds = { 1205: changli, 1107: carl, 1304: jinhsi };
        return simulateTeamRotation({ team: { slots: [1304, 1205, 1107] }, resolveBuild: (id) => blds[id], dataset: d, target: TARGET });
    };
    const s4 = run(4), s0 = run(0);
    const carlDmg = (r) => r.memberTotals.find(m => m.resonatorId === 1107).damage;
    assert('Changli S4 (+team ATK window from her intro) lifts Carlotta over Changli S0', carlDmg(s4) > carlDmg(s0) * 1.02);
    const carlSteps = s4.memberSteps.get(1107) ?? [];
    assert('Carlotta steps list the received Changli buff', carlSteps.some(step => (step.activeBuffNames ?? []).some(n => /\+20% ATK · Changli/.test(n))));
    // The window renders from Changli's map, tagged teamWide, sourced to her kit.
    const win = (s4.memberStackedBuffWindows.get(1205) ?? []).find(w => w.teamWide && /ATK/.test(w.name));
    assert('Changli emits the team-wide window entry (KIT · Chain S4)', !!win && /Chain S4/.test(win.sonataName));
    // Her own copy comes from her carried Intro fire (#37), so the timeline must
    // not hand her a second one.
    const changliOwn = (s4.memberSteps.get(1205) ?? []).filter(step => step.skillType !== 'intro');
    const s0Own = (s0.memberSteps.get(1205) ?? []).filter(step => step.skillType !== 'intro');
    const firstHit = changliOwn.findIndex(step => step.stepDamage > 0);
    assert('Changli S4 raises her own first hit after the Intro', changliOwn[firstHit].stepDamage > s0Own[firstHit].stepDamage * 1.02);
    assert('…and the timeline does not pay her a second copy',
        !changliOwn.some(step => (step.activeBuffNames ?? []).some(n => /\+20% ATK · Changli/.test(n))));
}

// ── curated-trigger team buffs (2026-07-15, effect-overrides): Sanhua S6 ─────
// "After an Ice Prism or a Glacier is detonated, all team members' ATK +10%
// for 20s" — the parser couldn't resolve the trigger (kit-specific detonate
// casts), so it sat in the FLAT path. Now curated to her detonate skillKeys →
// windowed; her own sim resolves it natively too (it never activated for her
// own damage before at all).
{
    const refs = JSON.parse(readFileSync(resolve(__dirname, '../data/reference-rotations.json'), 'utf8'));
    const sanhuaR = resonatorOf(1102);
    assert('Sanhua S6 moved OUT of the flat bundle', teamWideContribution(build(1102, 1, null, 6), sanhuaR).atkRatio === 0);
    const specs = teamWideWindowSpecs(build(1102, 1, null, 6), sanhuaR);
    assert('Sanhua S6 is a window spec keyed to her detonate casts',
        specs.length === 1 && specs[0].triggerSkillKeys?.includes('forte_heavy_detonate_damage') && specs[0].seconds === 20);
    const sanhua = build(1102, 1, refs['1102'].rotation, 6);
    const carl = build(1107, 1, meta.characters['1107'].referenceRotation);
    const blds = { 1102: sanhua, 1107: carl };
    const r = simulateTeamRotation({ team: { slots: [1102, 1107] }, resolveBuild: (id) => blds[id], dataset: d, target: TARGET });
    assert('Sanhua\'s detonate opens a team-wide window',
        (r.memberStackedBuffWindows.get(1102) ?? []).some(w => w.teamWide && /\+10% ATK/.test(w.name)));
    assert('a following Carlotta receives it in-window',
        (r.memberSteps.get(1107) ?? []).some(step => (step.activeBuffNames ?? []).some(n => /\+10% ATK · Sanhua/.test(n))));
    // #169: Hiyuki's freezes stop the 20 s window too.
    const hiyuki = build(1108, 1, refs['1108'].rotation);
    const freezing = { 1102: sanhua, 1108: hiyuki };
    const frozenRun = simulateTeamRotation({ team: { slots: [1102, 1108] }, resolveBuild: id => freezing[id], dataset: d, target: TARGET });
    const detonation = frozenRun.memberSteps.get(1102).findLast(step => specs[0].triggerSkillKeys.includes(step.skillKey));
    const buffedAt = frozenRun.memberSteps.get(1108).filter(step => step.activeBuffNames.some(name => /\+10% ATK · Sanhua/.test(name)));
    assert('a 20 s team buff still pays more than 20 real seconds later, across a freeze',
        buffedAt.some(step => step.realStartTime - detonation.realEndTime > 20)
        && buffedAt.every(step => step.startTime - detonation.endTime < 20));
    // Baizhi S6: only her Resonance Skill drops Euphonia, and the buff lasts 20 s from
    // the pickup (#31), so it is a window. Lucy S4 waits on a status no cast names: flat.
    const baizhiBuild = build(1103, 1, null, 6);
    assert('Baizhi S6 opens a 20 s window on her Resonance Skill',
        teamWideWindowSpecs(baizhiBuild, resonatorOf(1103)).some(spec => spec.key === 'S6.0'
            && spec.triggerSkillType === 'skill' && spec.seconds === 20));
    assert('…and is not also paid flat', !teamWideContribution(baizhiBuild, resonatorOf(1103)).dmgByElement[1]);
    assert('Lucy S4 (no cast trigger) honestly stays in the flat bundle',
        Math.abs(teamWideContribution(build(1511, 1, null, 4), resonatorOf(1511)).dmgAll - 0.2) < 1e-9);
}

// ── a STACKING team window counts its own trigger's fires (#20): Lupa S2 ─────
// "Performing … Heavy Attack - Wolf's Claw … gives 20% Fusion DMG Bonus to all
// Resonators in the team for 30s, stacking up to 2 times." Each qualifying cast
// is one stack; the team window must pay 20% per stack up to 40%, and never 0.
{
    const lupaR = resonatorOf(1207);
    const spec = teamWideWindowSpecs(build(1207, 1, null, 2), lupaR).find(entry => entry.bonusKind === 'element');
    assert('Lupa S2 is a window spec paying 20% per stack', !!spec && Math.abs(spec.bonusPct - 0.2) < 1e-9);
    assert('Lupa S2 spec carries its stack cap', spec?.maxStacks === 2);

    const lupa = build(1207, 1, ['heavy_wolf_s_claw', 'heavy_wolf_s_claw', 'heavy_wolf_s_claw'], 2);
    const carl = build(1107, 1, meta.characters['1107'].referenceRotation);
    const blds = { 1207: lupa, 1107: carl };
    const r = simulateTeamRotation({ team: { slots: [1207, 1107] }, resolveBuild: (id) => blds[id], dataset: d, target: TARGET });
    const window = (r.memberStackedBuffWindows.get(1207) ?? []).find(w => w.teamWide && /Fusion/.test(w.name));
    const peak = Math.max(0, ...(window?.samples ?? []).map(sample => sample.stacks));
    assert('three qualifying casts stack the team window to its cap of 2, not past it', peak === 2 && window.maxStacks === 2);
    assert('the window opens at 1 stack, not at the cap', window?.samples?.[0]?.stacks === 1);
}

// ── a team buff that casts OR the Outro open (#172): Verina's Gift of Nature ──
{
    const verinaWindow = (rotation) => {
        const blds = { 1503: build(1503, 1, rotation), 1107: build(1107, 1, ['skill']) };
        const team = simulateTeamRotation({ team: { slots: [1503, 1107] }, resolveBuild: id => blds[id], dataset: d, target: TARGET });
        return (team.memberStackedBuffWindows.get(1503) ?? []).filter(window => window.teamWide && /\+20% ATK/.test(window.name)).length;
    };
    assert('Verina: a rotation with none of the named casts still opens it on her Outro', verinaWindow(['basic_1']) === 1);
    assert('Verina: her Liberation opens it too', verinaWindow(['liberation', 'basic_1']) === 2);
}

// ── a heal belongs to the cast that heals (#176) ─────────────────────────────
{
    const healOf = (id, skillKey) => simulateRotation({ build: build(id, 1, [skillKey]), dataset: d, target: TARGET }).totals.heal;
    assert('Buling: Basic Attack 1 does not heal', !healOf(1307, 'basic_1'));
    assert('Buling: Twin Mountains and Twin Thunders do',
        healOf(1307, 'heavy_twin_mountains') > 0 && healOf(1307, 'heavy_twin_thunders') > 0);
    assert('Buling: their 15 Concerto left Basic Attack 1 with the heals',
        d.autoSkillMap[1307].basic_1.concertoGen < 15 && d.autoSkillMap[1307].heavy_twin_thunders.concertoGen === 15);
    assert('Lily: Woven Phantasm heals on its own cast', healOf(1512, 'forte_heavy_woven_phantasm') > 0);
}

// ── incoming-resonator transfer DISPLAY (2026-07-15): Wishes' Outro transfer ──
// The Outro→Intro handoff bundle (e.g. "+25% Glacio DMG to the incoming
// Resonator") is applied flat to the receiving member's rotation — the display
// now shows exactly that: a strip in the RECEIVER's own lane (not team-wide),
// spanning their segment, named for the granting member.
{
    const wishesId = d.sonatas.find(s => /Wishes of Quiet Snowfall/i.test(s.name))?.id;
    assert('Wishes of Quiet Snowfall exists', wishesId != null);
    const hiyukiRot = meta.characters['1108'].referenceRotation;
    const lucilla = build(1109, wishesId, ['basic_1', 'basic_2']);
    const hiyuki = build(1108, 1, hiyukiRot);
    const blds = { 1109: lucilla, 1108: hiyuki };
    const r = simulateTeamRotation({ team: { slots: [1109, 1108] }, resolveBuild: (id) => blds[id], dataset: d, target: TARGET });
    const strips = (r.memberStackedBuffWindows.get(1108) ?? []).filter(w => /Outro transfer/.test(w.sonataName));
    assert('the receiving member\'s lane carries the transfer strip', strips.length >= 1 && strips.every(w => w.teamWide === false));
    assert('the strip names the granting member', strips.every(w => /Lucilla/.test(w.sonataName)));
    assert('receiving steps list the transfer', (r.memberSteps.get(1108) ?? []).some(step => (step.activeBuffNames ?? []).some(n => /from Lucilla/.test(n))));
    assert('the GRANTING member\'s own lane has no transfer strip',
        !(r.memberStackedBuffWindows.get(1109) ?? []).some(w => /Outro transfer/.test(w.sonataName)));
}

// ── echo shield/aura DMG-Boost auras distribute team-wide (2026-07-15) ────────
// Bell-Borne Geochelone grants "+10% DMG Boost for the current team members" on
// its Active Skill cast — a flat team-wide amplify reaching EVERY member (incl.
// the caster; survives switching) when the wielder's rotation casts __echo__.
{
    const bellBorne = d.echoes.find(e => e.name === 'Bell-Borne Geochelone');
    assert('Bell-Borne Geochelone carries an extracted team DMG-boost', bellBorne?.activeSkill?.teamBuff?.dmgBoost > 0);
    const carry = build(1107, 1, meta.characters['1107'].referenceRotation);   // Carlotta
    const echoStat = { propId: PROP.CRIT_DMG, addType: 1, value: 44, isPercent: true };
    // Support (Changli) equipping Bell-Borne in slot 0 and casting its echo.
    const withBell = setEcho(build(1205, 2, ['__echo__']), 0, { id: bellBorne.id, cost: 4, level: 25, sonataId: 2, mainStat: echoStat, subStats: [] });
    // Control: same rotation (casts __echo__) but the default (null) slot-0 echo
    // has no team buff → no aura — isolates the aura from the echo cast itself.
    const plain = build(1205, 2, ['__echo__']);
    const carryDmg = (sup) => {
        const blds = { 1205: sup, 1107: carry };
        const r = simulateTeamRotation({ team: { slots: [1205, 1107] }, resolveBuild: (id) => blds[id], dataset: d, target: TARGET });
        return { dmg: r.memberTotals.find(m => m.resonatorId === 1107).damage, auras: r.teamWideEchoBuffs };
    };
    const A = carryDmg(withBell), B = carryDmg(plain);
    assert('casting Bell-Borne surfaces the aura in teamWideEchoBuffs',
        A.auras.length === 1 && A.auras[0].dmgBoost === bellBorne.activeSkill.teamBuff.dmgBoost);
    assert('a non-aura echo → no aura', B.auras.length === 0);
    assert('the echo aura amplifies the teammate carry damage', A.dmg > B.dmg);
}

// ── LANE 2: a weapon team grant fired by a plain CAST is windowed (#8) ───────
// Emerald Sentence: "Casting Intro Skill grants 20% Echo Skill DMG Bonus to all
// Resonators in the team for 30s." The game ships it behind AddBuffTrigger
// event 2 (BaseSkillComponent fires it when a skill begins) gated on SkillGenre
// 4 (Intro). So a teammate who plays BEFORE the wielder's first Intro gets
// nothing — the flat model credited them the whole rotation — and one who plays
// inside the 30s after it gets the bonus.
{
    const EMERALD_SENTENCE = 21020066, CAMELLYA = 1603, QIUYUAN = 1411, HIYUKI = 1108;
    const teamGrant = (weaponExternalGrants(d, EMERALD_SENTENCE, 1) ?? []).find(grant => grant.teamWide);
    assert('Emerald Sentence: its team grant carries the cast trigger from the data (event 2, SkillGenre 4 = Intro)',
        teamGrant?.triggerEvent === 2 && JSON.stringify(teamGrant?.triggerSkillGenres) === '[4]'
        && teamGrant?.durationSeconds === 30);

    const withoutGrant = structuredClone(d);
    const ranks = withoutGrant.externalBuffs.weapons[String(EMERALD_SENTENCE)].ranks;
    for (const rank of Object.keys(ranks)) ranks[rank] = ranks[rank].filter(grant => !grant.teamWide);
    const memberBuild = (id) => ({ ...applyTeamRecipe(createBuild(resonatorOf(id)), teamMemberBuildFor(meta, id)), id, level: 90 });
    const slots = [HIYUKI, QIUYUAN, CAMELLYA];
    const builds = new Map(slots.map(id => [id, memberBuild(id)]));
    const damage = (data) => new Map(simulateTeamRotation({
        team: { slots }, resolveBuild: (id) => builds.get(id), dataset: data, target: TARGET, passCount: 1,
    }).memberTotals.map(entry => [entry.resonatorId, entry.damage]));
    const real = damage(d), bare = damage(withoutGrant);
    assert(`a teammate who plays before Qiuyuan's Intro gets nothing (${real.get(HIYUKI)} vs ${bare.get(HIYUKI)})`,
        real.get(HIYUKI) > 0 && real.get(HIYUKI) === bare.get(HIYUKI));
    // Camellya casts her Echo second in her rotation, inside the 30s.
    assert(`a teammate whose Echo lands inside the 30s after her Intro gets the bonus (${real.get(CAMELLYA)} > ${bare.get(CAMELLYA)})`,
        real.get(CAMELLYA) > bare.get(CAMELLYA));
}

// ── LANE 2: every trigger the game ships for a weapon's team grant (#145) ─────
// The extractor states them as `firedBy`; these are the shapes, one weapon each.
{
    const WILDFIRE_MARK = 21010036, KUMOKIRI = 21010056, BLOODPACT = 21020046, UNSPOKEN_RUE = 21020107,
        SKULL_THRASHER = 21030066, LULLABY = 21030076, STELLAR_SYMPHONY = 21050036, FIRSTLIGHT = 21050096;
    const teamGrantOf = weaponId => weaponExternalGrants(d, weaponId, 1).find(grant => grant.teamWide);
    const firesOf = weaponId => teamGrantOf(weaponId).firedBy;

    // Wildfire Mark: "Performing Intro Skill or Resonance Liberation increases … for 6s. Dealing
    // Heavy Attack DMG extends this effect …, up to 1 time. Each successful extension gives" the team buff.
    const events = { casts: [{ time: 10, type: 'intro' }, { time: 40, type: 'liberation' }], heals: [], inflicts: [],
        hits: [5, 12, 13, 17, 45].map(time => ({ time, dmgType: 'heavy' })) };
    assert('Wildfire Mark: a heavy hit inside the 6 s opens it once per Intro or Liberation',
        JSON.stringify(fireTimes(firesOf(WILDFIRE_MARK), events)) === '[12,45]');

    // Kumokiri: "At max stacks, when Resonators in the team inflict Negative Statuses, they gain …".
    const inflictAt = (...times) => ({ casts: [], heals: [], hits: [], inflicts: times.map(time => ({ time, status: 'glacio_chafe' })) });
    const wielder = { ...inflictAt(2, 4), casts: [{ time: 0, type: 'intro' }] };
    assert('Kumokiri: a teammate\'s inflict opens it only while the wielder holds 3 stacks (15 s)',
        JSON.stringify(fireTimes(firesOf(KUMOKIRI), wielder, inflictAt(3, 8, 19, 20))) === '[8,19]');
    assert('Kumokiri: two stacks open nothing', fireTimes(firesOf(KUMOKIRI), inflictAt(2, 4), inflictAt(8)).length === 0);

    // Stellar Symphony: "DamageType==4", CDTime 1.
    const heals = { casts: [], hits: [], inflicts: [], heals: [[1, 0], [3, 4], [3.5, 4], [4, 4]].map(([time, type]) => ({ time, damageTypes: [type] })) };
    assert('Stellar Symphony: only a Resonance Skill heal opens it, once per second',
        JSON.stringify(fireTimes(firesOf(STELLAR_SYMPHONY), heals)) === '[3,4]');

    const early = { seconds: 30 }, late = { seconds: 30 };
    assert('a wielder\'s own refresh extends the buff; another wielder\'s copy replaces it',
        JSON.stringify(refreshedWindows([{ time: 0, spec: early }, { time: 10, spec: early }, { time: 20, spec: late }])
            .map(({ start, end }) => [start, end])) === '[[0,20],[20,50]]');

    // A build whose weapon cannot be timed keeps the flat grant; every other one hands over windows only.
    const LUMI = 1504, YANGYANG = 1402, SUOMING = 1312, SUISUI = 1110;
    const flatOf = (resonatorId, weaponId) => Object.values(weaponConditionalContribution(d.weapons.find(weapon => weapon.id === weaponId), 1,
        resonatorOf(resonatorId), d).teamWide).some(value => (typeof value === 'object' ? Object.values(value).some(Boolean) : Boolean(value)));
    const specsOf = (resonatorId, weaponId) => weaponTeamWindowSpecs({ resonatorId, weapon: { id: weaponId, rank: 1 } }, d);
    assert('Wildfire Mark leaves the flat bundle for the windows', !flatOf(LUMI, WILDFIRE_MARK) && specsOf(LUMI, WILDFIRE_MARK).length === 1);
    assert('Unspoken Rue on a wielder who never gains Unison opens nothing', !flatOf(YANGYANG, UNSPOKEN_RUE)
        && fireTimes(specsOf(YANGYANG, UNSPOKEN_RUE)[0].firedBy, events).length === 0);
    assert('…and stays flat on Suoming, whose Unison has no modelled time', flatOf(SUOMING, UNSPOKEN_RUE) && !specsOf(SUOMING, UNSPOKEN_RUE).length);
    assert('Firstlight\'s Herald, whose gate is undecoded, stays flat', !firesOf(FIRSTLIGHT) && flatOf(SUISUI, FIRSTLIGHT));
    assert('Bloodpact\'s Pledge names Unbound Flow by skill id, and pays Aero on the field only',
        firesOf(BLOODPACT)[0].skillKeys['1406'].join() === 'forte_heavy_unbound_flow_1,forte_heavy_unbound_flow_2'
        && teamGrantOf(BLOODPACT).onFieldOnly && teamGrantOf(LULLABY).onFieldOnly);

    // A mark the engine keeps no status for is inflicted by the kits listed, and no other:
    // a new one would otherwise pay its team nothing without a word.
    for (const [mark, status, rules] of [['Hack', 'hack_shifting', MARK_APPLY_RULES], ['Tune Concord', 'tune_concord', STATUS_APPLY_RULES]]) {
        const applies = new RegExp(`(?<!can )inflict(?:s|ing) \\[${mark} - Shifting\\]`);
        const kits = Object.keys(d.autoSkillMap).filter(id => Object.values(d.autoSkillMap[id]).some(entry =>
            (entry.desc ?? '').split('\n').some(line => applies.test(line) && !/Resonator/.test(line))));
        const listed = Object.keys(rules).filter(id => rules[id].some(rule => rule.status === status));
        assert(`${mark} - Shifting: every kit that inflicts it has its casts listed (${kits} vs ${listed})`, kits.join() === listed.join());
    }
    for (const [id, rules] of [...Object.entries(MARK_APPLY_RULES), ['1213', STATUS_APPLY_RULES[1213]]]) {
        assert(`${id}: every listed cast exists`, rules.flatMap(rule => rule.keys).every(key => d.autoSkillMap[id][key]));
    }

    // In a team: who gets Skull Thrasher's 24 % ATK, and from when.
    const AALTO = 1403, REBECCA = 1308, CARLOTTA = 1107;
    const carlotta = build(CARLOTTA, 1, meta.characters[CARLOTTA].referenceRotation);
    const thrasher = (wielderId, rotation) => {
        const wearer = { ...build(wielderId, 1, rotation), weapon: { id: SKULL_THRASHER, level: 90, rank: 1 } };
        const run = simulateTeamRotation({ team: { slots: [wielderId, CARLOTTA] },
            resolveBuild: id => (id === CARLOTTA ? carlotta : wearer), dataset: d, target: TARGET, passCount: 1 });
        return { inflicted: run.memberSteps.get(wielderId).at(-1).endTime,
            steps: run.memberSteps.get(CARLOTTA).map(step => ({ start: step.startTime, held: step.activeBuffNames.some(name => /24% ATK/.test(name)) })) };
    };
    const rebecca = thrasher(REBECCA, ['forte_heavy_rat_tat_tat_huntress']);
    assert('Rebecca\'s Hack - Shifting gives Carlotta 24% ATK for 30 s, then it ends', rebecca.steps.some(step => step.held)
        && rebecca.steps.every(step => step.held === (step.start < rebecca.inflicted + 30 - 1e-6)));
    assert('a cast of hers that does not inflict it gives nothing', thrasher(REBECCA, ['basic_guts_1']).steps.every(step => !step.held));
    assert('Aalto never inflicts it, so his copy gives nothing', thrasher(AALTO, ['basic_1', 'skill']).steps.every(step => !step.held));

    // What the triggers listen to is what the team sim pays: an Outro heal only if earned
    // (#175), and no status from an Intro whose kit grants none (#130).
    const STARFIELD = 21010066, PHOEBE = 1506, ROVER_SPECTRO = 1501;
    const stripStarts = (wielderId, weaponId, rotation, teammateId, teammateRotation) => {
        const builds = { [wielderId]: { ...build(wielderId, 1, rotation), weapon: { id: weaponId, level: 90, rank: 1 } },
            [teammateId]: build(teammateId, 1, teammateRotation) };
        const run = simulateTeamRotation({ team: { slots: [wielderId, teammateId] }, resolveBuild: id => builds[id], dataset: d, target: TARGET, passCount: 1 });
        const swap = run.segments.find(segment => segment.kind === 'outro').startTime;
        return [wielderId, teammateId].map(id => (run.memberStackedBuffWindows.get(id) ?? []).filter(window => /^WEAPON/.test(window.sonataName))
            .flatMap(window => window.samples.map(sample => Math.round((sample.start - swap) * 100) / 100)));
    };
    const healsOf = (...casts) => stripStarts(SUISUI, STARFIELD, ['liberation_healing_per_plume_step', ...casts], CARLOTTA, ['basic_1'])[0].filter(time => time > 0);
    assert('Starfield Calibrator opens on the Plume Steps Suisui earned',
        healsOf('skill_drizzle_stance', ...[1, 2, 3, 4].map(stage => `forte_basic_drizzle_stance_${stage}`)).join() === '6,12,18');
    assert('…and on none she did not', healsOf('basic_zephyr_stance_1').length === 0);
    const kumokiriOnPhoebe = (...casts) => stripStarts(ROVER_SPECTRO, KUMOKIRI, ['basic_1', 'basic_2', 'basic_3'], PHOEBE, ['__echo__', ...casts])[1].length;
    assert('Phoebe\'s Intro opens no Kumokiri; her first inflicting hit does', kumokiriOnPhoebe() === 0 && kumokiriOnPhoebe('basic_1') > 0);
}

// ── an Outro that heals opens the wearer's healing set (#96) ─────────────────
{
    const GLOW = 7, BULING = 1307, CHISA = 1508, CARLOTTA = 1107;
    const carlotta = build(CARLOTTA, 1, meta.characters[CARLOTTA].referenceRotation);
    const glowAfter = (healer, rotation = ['basic_2']) => {
        const builds = { [healer]: build(healer, GLOW, rotation), [CARLOTTA]: carlotta };
        const run = simulateTeamRotation({ team: { slots: [healer, CARLOTTA] }, resolveBuild: id => builds[id], dataset: d, target: TARGET, passCount: 1 });
        return { swap: run.segments.find(segment => segment.kind === 'outro').startTime,
            windows: (run.memberStackedBuffWindows.get(healer) ?? []).filter(window => /ATK/.test(window.name)),
            steps: run.memberSteps.get(CARLOTTA).map(step => ({ start: step.startTime, held: step.activeBuffNames.filter(name => /\+15% ATK/.test(name)).length })) };
    };
    const buling = glowAfter(BULING);
    assert('Buling, who heals only in her Outro, buffs Carlotta from the first tick on',
        buling.steps.some(step => step.held) && buling.steps.every(step => step.held === (step.start >= buling.swap + 1 - 1e-6 ? 1 : 0)));
    assert('every tick restarts the 30 s', Math.abs(buling.windows[0].end - (buling.swap + 16 + 30)) < 1e-6);
    assert('an Outro without a heal opens nothing', glowAfter(CHISA).windows.length === 0);

    // Suisui (#175): a Plume Step per 200 Floral Epistle held at the swap, only
    // while her Liberation's Landscape is up. Her last heal sets the buff's end.
    const SUISUI = 1110, LANDSCAPE = 'liberation_healing_per_plume_step';
    const lastHealAfterSwap = (rotation) => {
        const { swap, windows } = glowAfter(SUISUI, rotation);
        return windows.length ? Math.round((Math.max(...windows.map(window => window.end)) - 30 - swap) * 1000) / 1000 : null;
    };
    const drizzle = [1, 2, 3, 4].map(stage => `forte_basic_drizzle_stance_${stage}`);
    assert('600 Floral Epistle: the third Plume Step heals 18 s after the swap',
        lastHealAfterSwap([LANDSCAPE, 'skill_drizzle_stance', ...drizzle]) === 18);
    assert('400 to 599: the second is the last', lastHealAfterSwap([LANDSCAPE, 'skill_drizzle_stance', ...drizzle.slice(0, 3)]) === 12);
    assert('200 to 399: only the first', lastHealAfterSwap([LANDSCAPE, 'skill_drizzle_stance', ...drizzle.slice(0, 2)]) === 6);
    assert('under 200: none', lastHealAfterSwap([LANDSCAPE, 'skill_drizzle_stance']) <= 0);
    assert('Zephyr moves earn none', lastHealAfterSwap([LANDSCAPE, 'basic_zephyr_stance_1', 'basic_zephyr_stancestage_2']) <= 0);
    assert('without the Landscape: none', lastHealAfterSwap(['skill_drizzle_stance', ...drizzle]) === null);

    // #171: the wearer keeps her own copy when she comes back, and pays it once.
    const builds = { [BULING]: build(BULING, GLOW, ['basic_2']), [CARLOTTA]: carlotta };
    const run = simulateTeamRotation({ team: { slots: [BULING, CARLOTTA] }, resolveBuild: id => builds[id], dataset: d, target: TARGET, passCount: 2 });
    const own = run.segments.filter(segment => segment.resonatorId === BULING && segment.pass === 1 && ['intro', 'rotation'].includes(segment.kind))
        .flatMap(segment => segment.steps);
    assert('Buling comes back within the 30 s and holds her own ATK buff once',
        own.length === 2 && own.every(step => step.activeBuffNames.filter(name => /\+15% ATK/.test(name)).length === 1));
}

// A wearer states a running team buff again in each segment, so one that stacks would pay its carried stacks twice.
{
    const stacking = d.sonatas.flatMap(sonata => sonata.tiers.flatMap(tier =>
        parseSonataBuffs(tier, sonataExternalGrants(d, sonata.id, tier.pieces))
            .filter(buff => (buff.teamWide ?? isTeamWideBuff(buff.raw)) && buff.stacks > 1).map(() => sonata.name)));
    assert(`no team-wide set buff stacks (${stacking})`, stacking.length === 0);
}

// ── a set window cut by a swap runs on, on screen and for the wearer (#171) ──
{
    const SIERRA = 4, JIYAN = 1404, SANHUA = 1102;
    const builds = { [SANHUA]: build(SANHUA, 1, ['basic_1']), [JIYAN]: build(JIYAN, SIERRA, meta.teams.memberBuilds[JIYAN].rotation) };
    const run = simulateTeamRotation({ team: { slots: [SANHUA, JIYAN] }, resolveBuild: id => builds[id], dataset: d, target: TARGET, passCount: 2 });
    for (const intro of run.segments.filter(segment => segment.kind === 'intro' && segment.resonatorId === JIYAN)) {
        const rotation = run.segments.find(segment => segment.kind === 'rotation' && segment.resonatorId === JIYAN && segment.pass === intro.pass);
        const held = rotation.steps.filter(step => step.activeBuffNames.includes('+30% Aero DMG'));
        assert(`Sierra Gale covers exactly the casts that start within 15 s of the Intro (${held.length} of ${rotation.steps.length})`,
            held.length > 0 && rotation.steps.every(step => held.includes(step) === step.startTime < intro.endTime + 15 - 1e-6));
        const strip = run.memberStackedBuffWindows.get(JIYAN).find(window => window.maxStacks > 0 && window.start >= intro.endTime - 1e-6);
        assert('…and its strip is drawn on that segment only', strip.name === '+30% Aero DMG' && strip.end <= Math.min(intro.endTime + 15, rotation.endTime) + 1e-6);
    }
}

// ── Outro casts and off-field hits read the grants that pay off the field (#147) ──
{
    const GIVER = 1503, CARLOTTA = 1107, ENCORE = 1203, THIRD = 1603;
    const patched = applyPatch(structuredClone(d), JSON.parse(readFileSync(resolve(__dirname, '../data/patch.json'), 'utf8')));
    const runWith = (second, grant) => {
        patched.resonators.find(entry => entry.id === GIVER).outroBuffs = [{ scope: { type: 'element', elementId: null }, value: 0.15, ...grant }];
        const members = [GIVER, second, THIRD].map(id => ({ ...applyTeamRecipe(createBuild(resonatorOf(id)), teamMemberBuildFor(meta, id)), id }));
        return simulateTeamRotation({ team: { slots: members.map(member => member.id) }, resolveBuild: id => members.find(member => member.id === id),
            dataset: patched, target: TARGET, passCount: 1 });
    };
    const amplifyOf = (step) => step.resolved.hits[0].result.breakdown.amplify;
    const outroOf = (run, id) => run.segments.find(segment => segment.kind === 'outro' && segment.resonatorId === id);
    const onCarlotta = (grant) => amplifyOf(outroOf(runWith(CARLOTTA, grant), CARLOTTA).steps[0]);
    const base = onCarlotta({ value: 0, duration: 99, teamWide: true, paysOffField: true });
    const adds = (grant) => Math.round((onCarlotta(grant) - base) * 1e6) / 1e6;
    assert('a live team grant pays a teammate\'s Outro once', adds({ duration: 99, teamWide: true, paysOffField: true }) === 0.15);
    assert('one the game pauses or ends off the field does not', adds({ duration: 99, teamWide: true }) === 0);
    assert('an expired one does not', adds({ duration: 0.1, teamWide: true, paysOffField: true }) === 0);
    assert('the incoming member\'s own grant pays its Outro only if kept off the field',
        adds({ duration: 99, paysOffField: true }) === 0.15 && adds({ duration: 99 }) === 0);

    const swaps = [GIVER, ENCORE].map(id => outroOf(runWith(ENCORE, { duration: 99 }), id).startTime);
    const ticks = (grant) => runWith(ENCORE, grant).segments.filter(segment => segment.kind === 'offField').flatMap(segment => segment.steps)
        .filter(step => step.fieldSummon === 'Thermal Field').map(amplifyOf);
    const untouched = ticks({ value: 0, duration: 99, teamWide: true, paysOffField: true });
    const extra = (grant) => ticks(grant).map((amplify, index) => Math.round((amplify - untouched[index]) * 1e6) / 1e6).join();
    assert('field hits lose the grant when it runs out between two of them',
        extra({ duration: swaps[1] - swaps[0] + 2, teamWide: true, paysOffField: true }) === '0.15,0.15,0,0');
    assert('field hits never read the owner\'s incoming grant', extra({ duration: 99, paysOffField: true }) === '0,0,0,0');

    // #174: a cast holds every other member's bullets, never its caster's own.
    const fieldTimesHeldBy = (id) => {
        for (const def of Object.values(patched.autoSkillMap[id] ?? {})) def.bulletHoldTime = 0.1;
        const run = runWith(ENCORE, { duration: 99 });
        for (const def of Object.values(patched.autoSkillMap[id] ?? {})) delete def.bulletHoldTime;
        return run.segments.filter(segment => segment.kind === 'offField').flatMap(segment => segment.steps)
            .filter(step => step.fieldSummon === 'Thermal Field').map(step => step.startTime);
    };
    const own = fieldTimesHeldBy(ENCORE), held = fieldTimesHeldBy(THIRD);
    assert('a teammate\'s hold delays a field, its owner\'s does not',
        Math.abs(own[1] - own[0] - 1.5) < 1e-6 && held[0] === own[0] && held.at(-1) > own.at(-1) + 0.05);
}

// ── two wielders of one team weapon grant it once (#160) ─────────────────────
// "Effects of the same name cannot be stacked." A silent twin of the weapon,
// without the team grant, shows what the second wielder's copy adds.
{
    const STELLAR_SYMPHONY = 21050036, EMERALD_SENTENCE = 21020066, SILENT = 999;
    // Two healers whose Resonance Skill heals: Verina's does not, so her copy never fires (#145).
    const BAIZHI = 1103, SHOREKEEPER = 1505, CARLOTTA = 1107, QIUYUAN = 1411, CAMELLYA = 1603, JINHSI = 1304;
    const twin = structuredClone(d);
    twin.weapons.push({ ...twin.weapons.find(weapon => weapon.id === STELLAR_SYMPHONY), id: SILENT, effect: 'No team clause.' });
    const silent = structuredClone(twin.externalBuffs.weapons[String(STELLAR_SYMPHONY)]);
    for (const rank of Object.keys(silent.ranks)) silent.ranks[rank] = silent.ranks[rank].filter(grant => !grant.teamWide);
    twin.externalBuffs.weapons[String(SILENT)] = silent;
    const wielding = (id, weaponId, rank = 1) => {
        const member = { ...applyTeamRecipe(createBuild(resonatorOf(id)), teamMemberBuildFor(meta, id)), id, level: 90 };
        return weaponId ? { ...member, weapon: { ...member.weapon, id: weaponId, rank } } : member;
    };
    const runOf = (members, passCount = 1) => simulateTeamRotation({ team: { slots: members.map(member => member.id) },
        resolveBuild: id => members.find(member => member.id === id), dataset: twin, target: TARGET, passCount });
    const damageOf = (run, id) => run.memberTotals.find(member => member.resonatorId === id).damage;
    const healers = (first, second) => runOf([wielding(BAIZHI, first), wielding(SHOREKEEPER, second), wielding(CARLOTTA)]);
    const both = healers(STELLAR_SYMPHONY, STELLAR_SYMPHONY);
    const onlyShorekeeper = healers(SILENT, STELLAR_SYMPHONY), neither = healers(SILENT, SILENT);
    assert('one Stellar Symphony raises Carlotta', damageOf(onlyShorekeeper, CARLOTTA) > damageOf(neither, CARLOTTA));
    assert('a second one adds nothing for her', damageOf(both, CARLOTTA) === damageOf(onlyShorekeeper, CARLOTTA));
    assert('…nor for a member who wields it too', damageOf(both, SHOREKEEPER) === damageOf(onlyShorekeeper, SHOREKEEPER));

    // Emerald Sentence is windowed: the later wielder's buff replaces the first, at its own rank.
    const cast = runOf([wielding(JINHSI, EMERALD_SENTENCE, 5), wielding(QIUYUAN, EMERALD_SENTENCE, 1), wielding(CAMELLYA)], 2);
    const echoBuffs = (id) => cast.memberSteps.get(id).map(step => step.activeBuffNames.filter(name => /% Echo.* · /.test(name)));
    assert('Camellya holds only the latest wielder\'s copy', echoBuffs(CAMELLYA).some(names => names.length === 1)
        && echoBuffs(CAMELLYA).every(names => names.length <= 1 && names.every(name => /\+20%/.test(name))));
    assert('a wielder never receives a teammate\'s copy', echoBuffs(QIUYUAN).every(names => names.length === 0));
}

console.log(`\nteam-buffs: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
