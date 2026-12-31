/**
 * Buff stack timeline — ramp / decay / cap / multi-trigger grouping (Phase A).
 *
 *   node tests/buff-timeline.test.mjs
 */

import { stackTimeline, groupStackingBuffs } from '../src/core/buffs/buff-timeline.js';
import { applyBuffsToSteps } from '../src/core/buffs/buff-windows.js';
import { computeDamage } from '../src/core/formula.js';

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

// Synthetic steps: each 1s long, back-to-back. skillType drives stack gains.
function mkSteps(types) {
    let t = 0;
    return types.map((skillType, index) => {
        const startTime = t, endTime = t + 1;
        t = endTime;
        return { index, skillType, startTime, endTime };
    });
}

// ── ramp: stacks build up one per qualifying cast, capped ────────────────────
{
    // basic at steps 0,1,2,3; cap 3; long duration so nothing decays.
    const steps = mkSteps(['basic', 'basic', 'basic', 'basic', 'skill']);
    const { byStepIndex } = stackTimeline(steps, { triggerTypes: ['basic'], maxStacks: 3, duration: 100 });
    // Step 0 starts at t=0; the first gain is at t=1 (end of step 0) → 0 stacks yet.
    assert('step 0 sees 0 stacks (cast buffs later steps)', byStepIndex[0] === 0);
    assert('step 1 sees 1 stack', byStepIndex[1] === 1);
    assert('step 2 sees 2 stacks', byStepIndex[2] === 2);
    assert('step 3 sees 3 stacks (ramp)', byStepIndex[3] === 3);
    assert('step 4 capped at 3 (4 gains, cap 3)', byStepIndex[4] === 3);
}

// ── decay: a stack expires `duration` after it was gained ────────────────────
{
    // one basic at step 0 (gain at t=1, duration 2 → expires at t=3).
    const steps = mkSteps(['basic', 'skill', 'skill', 'skill']);
    const { byStepIndex } = stackTimeline(steps, { triggerTypes: ['basic'], maxStacks: 3, duration: 2 });
    assert('step 1 (t=1) within lifetime → 1 stack', byStepIndex[1] === 1);
    assert('step 2 (t=2) still within (gain+2=3 > 2) → 1 stack', byStepIndex[2] === 1);
    assert('step 3 (t=3) expired (3 > gain+2=3 boundary) → 0 stacks', byStepIndex[3] === 0);
}

// ── multi-trigger union: Basic OR Heavy both grant a stack ───────────────────
{
    const steps = mkSteps(['basic', 'heavy', 'skill']);
    const { byStepIndex } = stackTimeline(steps, { triggerTypes: ['basic', 'heavy'], maxStacks: 3, duration: 100 });
    assert('step 2 counts both basic+heavy gains → 2 stacks', byStepIndex[2] === 2);
}

// ── 'healing' trigger matches step.stepHeal, not step.skillType (2026-07-14) ─
// Sonatas like Rejuvenating Glow ("Increases ATK of all party members by 15%
// … upon healing allies") parse a 'healing' trigger — but 'healing' isn't a
// mechanical skillType, so before this fix `triggers.has(s.skillType)` could
// NEVER match any step and the buff silently never gained a single stack.
{
    const steps = mkSteps(['basic', 'liberation', 'basic']).map((s, i) => ({ ...s, stepHeal: i === 1 ? 500 : 0 }));
    const tl = stackTimeline(steps, { triggerTypes: ['healing'], maxStacks: 3, duration: 100 });
    assert('a step with real heal output grants a stack to LATER steps', tl.byStepIndex[2] === 1);
    assert('the healing step itself sees 0 stacks (buffs later steps)', tl.byStepIndex[1] === 0);
    assert('a non-healing rotation never gains a stack', stackTimeline(mkSteps(['basic', 'liberation']).map(s => ({ ...s, stepHeal: 0 })), { triggerTypes: ['healing'], maxStacks: 3, duration: 100 }).gains.length === 0);
}

// ── earlier casts: stacks gained before the segment keep their own lifetimes ─
{
    // Segment of 4 x 1s skills. Two basics ended 3s and 1s before it; duration 4,
    // so they run out 1s and 3s into it.
    const steps = mkSteps(['skill', 'skill', 'skill', 'skill']);
    const earlierCasts = [{ skillType: 'basic', gameEndTime: -9 }, { skillType: 'basic', gameEndTime: -3 },
        { skillType: 'heavy', gameEndTime: -2 }, { skillType: 'basic', gameEndTime: -1 }];
    const spec = { triggerTypes: ['basic'], maxStacks: 3, duration: 4 };
    const tl = stackTimeline(steps, { ...spec, earlierCasts });
    assert(`carried stacks keep their count and run out one by one (${Object.values(tl.byStepIndex)})`,
        JSON.stringify(Object.values(tl.byStepIndex)) === '[2,1,1,0]');
    assert(`the window ends when the last carried stack does (${tl.end})`, tl.end === 3 && tl.gameEnd === 3);
    const expired = stackTimeline(steps, { ...spec, earlierCasts: earlierCasts.slice(0, 1) });
    assert('casts whose stacks ran out before the segment open nothing', expired.gains.length === 0);
}

// ── no qualifying casts → empty timeline, no active span ─────────────────────
{
    const steps = mkSteps(['skill', 'liberation']);
    const tl = stackTimeline(steps, { triggerTypes: ['basic'], maxStacks: 3, duration: 100 });
    assert('no gains → empty byStepIndex', Object.keys(tl.byStepIndex).length === 0);
    assert('no gains → start/end both 0', tl.start === 0 && tl.end === 0);
}

// ── groupStackingBuffs merges same-clause buffs, unions triggers ─────────────
{
    const raw = 'Basic or Heavy Attack grants +10% Glacio DMG, stacking up to 3 times.';
    const buffs = [
        { sonataId: 1, raw, trigger: 'basic', bonusPct: 0.1, stacks: 3 },
        { sonataId: 1, raw, trigger: 'heavy', bonusPct: 0.1, stacks: 3 },
        { sonataId: 2, raw: 'other', trigger: 'skill', bonusPct: 0.2, stacks: 1 },
    ];
    const grouped = groupStackingBuffs(buffs);
    assert('two clauses → two groups (no cross-merge)', grouped.length === 2);
    const g1 = grouped.find(g => g.sonataId === 1);
    assert('same-clause basic+heavy merged into one group', g1.triggerTypes.length === 2 && g1.triggerTypes.includes('basic') && g1.triggerTypes.includes('heavy'));
    assert('shared bonus preserved on the merged group', g1.bonusPct === 0.1 && g1.stacks === 3);
}

// ── Element windows accumulate PER ELEMENT, never into one bucket ────────────
// ~~One `elementBonus` accumulator plus a last-wins `elementId`~~ summed the
// bonuses of DIFFERENT elements together and then tested each hit against
// whichever window happened to come last. Wrong in both directions, and the
// second is the one that bit: a hit matching an EARLIER element received
// nothing at all. Measured in the meta team Youhu / Verina / Hiyuki — Verina S4
// grants the team +15% Spectro, and that alone silenced Hiyuki's own +30%
// Glacio window: -39% on her damage, -33.1% on the team, from a node that only
// ADDS. 52 of the 55 teams this fix moved are mixed-element, which is the only
// shape it can touch.
{
    const stepFor = (hitElements) => ({
        index: 0, startTime: 0, endTime: 1, stepDamage: 100, buffed: false,
        resolved: {
            totalExpected: 100 * hitElements.length,
            hits: hitElements.map(element => ({
                skill: { element, dmgType: 'basic' },
                result: { expected: 100, crit: 200, nonCrit: 50 },
            })),
        },
    });
    const window = (element, pct) => ({ bonusKind: 'element', element, bonusPct: pct, start: 0, end: 10 });
    const GLACIO = 1, SPECTRO = 5;

    // A foreign element's window must neither silence nor feed a Glacio hit.
    const glacioOnly = stepFor([GLACIO]);
    applyBuffsToSteps([glacioOnly], [window(GLACIO, 0.30)]);
    assert('a matching element window pays its own hit', Math.abs(glacioOnly.stepDamage - 130) < 1e-9);

    const withForeign = stepFor([GLACIO]);
    applyBuffsToSteps([withForeign], [window(GLACIO, 0.30), window(SPECTRO, 0.15)]);
    assert('a LATER foreign-element window cannot silence it',
        Math.abs(withForeign.stepDamage - 130) < 1e-9);

    // Order must not matter — the old code was order-dependent by construction.
    const reversed = stepFor([GLACIO]);
    applyBuffsToSteps([reversed], [window(SPECTRO, 0.15), window(GLACIO, 0.30)]);
    assert('...and the result does not depend on window order',
        Math.abs(reversed.stepDamage - 130) < 1e-9);

    // The other half of the old error: a hit matching the LAST element used to
    // collect every other element's bonus too.
    const spectroHit = stepFor([SPECTRO]);
    applyBuffsToSteps([spectroHit], [window(GLACIO, 0.30), window(SPECTRO, 0.15)]);
    assert('a hit never collects a foreign element\'s bonus',
        Math.abs(spectroHit.stepDamage - 115) < 1e-9);

    // Same-element windows still stack additively, which is the behaviour the
    // single accumulator was there for.
    const stacked = stepFor([GLACIO]);
    applyBuffsToSteps([stacked], [window(GLACIO, 0.30), window(GLACIO, 0.20)]);
    assert('two windows of the SAME element still add', Math.abs(stacked.stepDamage - 150) < 1e-9);

    // A mixed-element step pays each hit its own element and nothing else.
    const mixed = stepFor([GLACIO, SPECTRO]);
    applyBuffsToSteps([mixed], [window(GLACIO, 0.30), window(SPECTRO, 0.15)]);
    assert('a mixed-element step pays each hit its own element',
        Math.abs(mixed.stepDamage - (130 + 115)) < 1e-9);

    // A step nothing applies to is left alone, not zeroed.
    const untouched = stepFor([GLACIO]);
    applyBuffsToSteps([untouched], [window(SPECTRO, 0.15)]);
    assert('a step no window matches keeps its damage', Math.abs(untouched.stepDamage - 100) < 1e-9);
    assert('...and is not marked buffed', untouched.buffed !== true);
}

// -- A DMG% window adds INTO the hit's DMG-bonus bucket (#112) ---------------
// +20% Fusion on a hit already holding 12% is 1.32/1.12, not 1.20 (#46, Mortefi).
{
    const FUSION = 2;
    const hitWith = (dmgBonus, instances) => ({
        skill: { element: FUSION, dmgType: 'skill' }, instances,
        result: { expected: 100, crit: 200, nonCrit: 50, breakdown: { dmgBonus } },
    });
    const stepOf = (...hits) => ({ index: 0, startTime: 0, endTime: 1, stepDamage: 100 * hits.length,
        resolved: { hits } });
    const fusion = (pct, extra = {}) => ({ bonusKind: 'element', element: FUSION, bonusPct: pct, start: 0, end: 10, ...extra });

    const element = stepOf(hitWith(0.12));
    applyBuffsToSteps([element], [fusion(0.20)]);
    assert('an element window adds into the hit\'s DMG bonus (1.32/1.12)',
        Math.abs(element.stepDamage - 100 * 1.32 / 1.12) < 1e-9);

    const dmgType = stepOf(hitWith(0.12));
    applyBuffsToSteps([dmgType], [{ bonusKind: 'dmgType', element: null, dmgType: 'skill', bonusPct: 0.20, start: 0, end: 10 }]);
    assert('a DMG-type window adds into the same bucket', Math.abs(dmgType.stepDamage - 100 * 1.32 / 1.12) < 1e-9);

    // An amplify window multiplies the DMG bonus bucket (x1.20).
    const amplify = stepOf(hitWith(0.12));
    applyBuffsToSteps([amplify], [{ bonusKind: 'amplify', element: null, dmgType: null, bonusPct: 0.20, start: 0, end: 10 }]);
    assert('an amplify window still multiplies (x1.20)', Math.abs(amplify.stepDamage - 120) < 1e-9);

    // A row split by hit time judges each game hit against its own bucket:
    // the second hit (dmgBonus 0.32) sits under a window that the first misses.
    const split = stepOf(hitWith(0.12, [
        { offset: 0, expected: 50, crit: 100, nonCrit: 25 },
        { offset: 2, expected: 50, crit: 100, nonCrit: 25, breakdown: { dmgBonus: 0.32 } },
    ]));
    applyBuffsToSteps([split], [fusion(0.20, { start: 1 })]);
    assert('a split row reads each hit\'s own DMG bonus', Math.abs(split.stepDamage - (50 + 50 * 1.52 / 1.32)) < 1e-9);
}

// -- A window prices a STAT as the formula does (#145) ------------------------
// Every window adds into the bucket its stat has in computeDamage, so a hit
// under a window equals the same hit computed with the stat already on it.
{
    const FUSION = 2, AERO = 4;
    const target = { level: 90, atkLv: 90, resistances: {} };
    const stats = { atk: 2300, hp: 20000, critRate: 0.6, critDmg: 2.4, dmgBonusByElement: { 2: 0.4 }, dmgBonusBySkillType: {},
        breakdown: { atkBase: 1000 } };
    const context = { amplify: 0.3 };
    const damageOf = (skill, { statDelta = {}, contextDelta = {} } = {}) => computeDamage({ target, skill,
        stats: { ...stats, ...statDelta }, context: { ...context, ...contextDelta } });
    const priced = (skill, buffWindow) => {
        const result = damageOf(skill);
        const step = { index: 0, startTime: 0, endTime: 1, stepDamage: result.expected, stepCrit: result.crit, stepNonCrit: result.nonCrit,
            resolved: { hits: [{ skill, result }] } };
        applyBuffsToSteps([step], [{ element: null, dmgType: null, bonusPct: 0.2, start: 0, end: 10, ...buffWindow }], stats);
        return step;
    };
    const same = (step, result) => ['Damage', 'Crit', 'NonCrit'].every((name, index) =>
        Math.abs(step[`step${name}`] - [result.expected, result.crit, result.nonCrit][index]) < 1e-6);
    const hit = { skillType: 'skill', dmgType: 'skill', multiplier: 1.5, scaling: 'atk', element: FUSION, flat: 100 };

    assert('+20 % ATK adds 20 % of BASE ATK (1000 of 2300), not 20 % damage',
        same(priced(hit, { bonusKind: 'atk' }), damageOf(hit, { statDelta: { atk: 2500 } })));
    const hpHit = { ...hit, scaling: 'hp' };
    assert('an ATK window pays no HP-scaling hit', same(priced(hpHit, { bonusKind: 'atk' }), damageOf(hpHit)));
    assert('a Crit. DMG window adds into the crit term',
        same(priced(hit, { bonusKind: 'critDmg' }), damageOf(hit, { statDelta: { critDmg: 2.6 } })));
    const rupture = { ...hit, dmgType: 'tune_rupture' };
    assert('...and never reaches Tune Rupture DMG, which has no crit of the wielder\'s',
        same(priced(rupture, { bonusKind: 'critDmg' }), damageOf(rupture)));
    assert('an amplify window adds to the hit\'s own amplify (1.5 / 1.3)',
        same(priced(hit, { bonusKind: 'amplify' }), damageOf(hit, { contextDelta: { amplify: 0.5 } })));
    assert('a Fusion-scoped amplify pays a Fusion hit', same(priced(hit, { bonusKind: 'amplify', element: FUSION }), damageOf(hit, { contextDelta: { amplify: 0.5 } })));
    assert('...an Aero-scoped one does not', same(priced(hit, { bonusKind: 'amplify', element: AERO }), damageOf(hit)));
    assert('an all-DMG window adds into the DMG bonus', same(priced(hit, { bonusKind: 'dmgAll' }), damageOf(hit, { contextDelta: { dmgBonus: 0.2 } })));
}

// -- The RECIPIENT is part of a grant's identity -----------------------------
// The grouping key carried the bonus but not who RECEIVES it, so two grants of
// one tier differing ONLY in recipient collided and the second was absorbed as a
// trigger alias, its value and its recipient discarded. Gusts of Welkin's
// 5-piece is the live case: the game ships the team's 15% Aero and the
// inflicter's ADDITIONAL 15% as two rows, and the merge kept the wielder's and
// deleted the team's. Because a data-derived buff states `teamWide` explicitly,
// the surviving `false` also blocked the `?? isTeamWideBuff(raw)` text fallback
// in team-sim, making the data path strictly worse than the text path it
// replaced.
{
    const raw = 'Inflicting Aero Erosion upon enemies increases Aero DMG for all Resonators '
        + 'in the team by 15%, and for the Resonator triggering this effect by an additional '
        + '15%, lasting for 20s.';
    const grant = (teamWide, buffId) => ({
        sonataId: 16, raw, trigger: 'unknown', fromData: true,
        bonusKind: 'element', element: 4, dmgType: null,
        bonusPct: 0.15, duration: 20, stacks: 1, teamWide, buffId,
    });

    const grouped = groupStackingBuffs([grant(false, 31000016002), grant(true, 31000016003)]);
    assert('grants differing only in RECIPIENT stay separate', grouped.length === 2);
    assert('...and both recipients survive',
        grouped.some(entry => entry.teamWide === true) && grouped.some(entry => entry.teamWide === false));
    assert('...each keeping its own value',
        grouped.every(entry => entry.bonusPct === 0.15 && entry.element === 4));

    // The wielder holds BOTH windows, which is what "an additional 15%" means:
    // 15% to the team, 30% to the Resonator who inflicted the status.
    const step = {
        index: 0, startTime: 0, endTime: 1, stepDamage: 100, buffed: false,
        resolved: { totalExpected: 100, hits: [{ skill: { element: 4, dmgType: 'basic' },
            result: { expected: 100, crit: 200, nonCrit: 50 } }] },
    };
    applyBuffsToSteps([step], grouped.map(entry => ({ ...entry, start: 0, end: 10 })));
    assert('the wielder receives BOTH halves (30%, not 15%)', Math.abs(step.stepDamage - 130) < 1e-9);

    // `buffId` must NOT join the key: Void Thunder's two rows differ only there,
    // arrive already counted as 2 stacks (sonataWindowGrants), and stay MERGED.
    const voidThunderText = 'Electro DMG + 15% after releasing Heavy Attack or Resonance Skill. '
        + 'This effect stacks up to 2 times, each stack lasts 15s.';
    const voidThunderGrant = (buffId) => ({
        sonataId: 3, raw: voidThunderText, trigger: 'unknown', fromData: true,
        bonusKind: 'element', element: 3, dmgType: null,
        bonusPct: 0.15, duration: 15, stacks: 2, teamWide: false, buffId,
    });
    const merged = groupStackingBuffs([voidThunderGrant(30000003003), voidThunderGrant(30000003004)]);
    assert('identical grants differing only in buffId STAY merged', merged.length === 1);
    assert('...at its stack count', merged[0].stacks === 2);
}

console.log(`\nbuff-timeline: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
