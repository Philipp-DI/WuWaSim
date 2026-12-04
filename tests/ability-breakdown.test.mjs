/**
 * Tests for core/ability-breakdown.js (roadmap step 7, #105): the team page's
 * timeline and per-member DPS come from core stamps, not a page-side clock.
 *
 *   node tests/ability-breakdown.test.mjs
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { abilityBreakdown } from '../src/core/ability-breakdown.js';
import { simulateTeamRotation } from '../src/core/team-sim.js';
import { createBuild } from '../src/core/build.js';
import { DEFAULT_TARGET } from '../src/core/target.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataset = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));
const references = JSON.parse(readFileSync(resolve(__dirname, '../data/reference-rotations.json'), 'utf8'));

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }
const near = (left, right) => Math.abs(left - right) < 1e-9;

// ── Synthetic team: the per-member freeze model, stamp by stamp ─────────────
// Slot 0 casts a 3s Liberation ending at t=5 that freezes 2s of it; slot 1
// swaps in at t=7. Steps carry the engine's own stamps (deriveGameTimes over
// each member's OWN steps), as simulateTeamRotation leaves them.
{
    const step = (startTime, endTime, gameStartTime, gameEndTime) => ({ startTime, endTime, gameStartTime, gameEndTime });
    const firstSteps = [step(0, 2, 0, 2), step(2, 5, 2, 3), step(5, 7, 3, 5)];
    const secondIntro = [step(7, 8, 7, 8)];
    const secondRotation = [step(8, 10, 8, 10)];
    const window = { name: 'buff', start: 1, end: 7, samples: [
        { start: 1, end: 2, stacks: 1 }, { start: 2, end: 5, stacks: 2 }, { start: 5, end: 7, stacks: 2 }] };
    const result = {
        segments: [
            { slotIndex: 0, resonatorId: 100, kind: 'rotation', startTime: 0, endTime: 7, steps: firstSteps },
            { slotIndex: 0, resonatorId: 100, kind: 'outro', startTime: 7, endTime: 8, steps: [] },
            { slotIndex: 1, resonatorId: 200, kind: 'intro', startTime: 7, endTime: 8, steps: secondIntro },
            { slotIndex: 1, resonatorId: 200, kind: 'rotation', startTime: 8, endTime: 10, steps: secondRotation },
        ],
        memberSteps: new Map([[100, firstSteps], [200, [...secondIntro, ...secondRotation]]]),
        memberTotals: [
            { slotIndex: 0, resonatorId: 100, damage: 500, time: 7 },
            { slotIndex: 1, resonatorId: 200, damage: 300, time: 3 },
        ],
        memberStackedBuffWindows: new Map([[100, [window]]]),
        totals: { time: 10, gameTime: 8 },
    };
    const breakdown = abilityBreakdown(result);
    const [first, second] = breakdown.members;
    assert('a member\'s game seconds lose only THEIR OWN freeze', near(first.gameSeconds, 5) && near(second.gameSeconds, 3));
    assert('member DPS divides by those game seconds', near(first.dps, 100) && near(second.dps, 100));
    assert('real on-field seconds are kept beside them', first.seconds === 7 && second.seconds === 3);

    const stamps = breakdown.segments.map(segment => [segment.kind, segment.gameStartTime, segment.gameEndTime]);
    assert('the freezing member\'s segments close up by their freeze',
        near(stamps[0][1], 0) && near(stamps[0][2], 5) && near(stamps[1][1], 5) && near(stamps[1][2], 6));
    assert('a teammate\'s freeze does not move the next member (per-member model, #62 open)',
        near(stamps[2][1], 7) && near(stamps[2][2], 8) && near(stamps[3][1], 8) && near(stamps[3][2], 10));
    assert('segments keep their real-time stamps', breakdown.segments[2].startTime === 7);
    assert('the axis spans the latest stamp, past the team\'s game time', near(breakdown.span, 10));

    const [stamped] = breakdown.buffWindows.get(100);
    assert('a buff window is re-timed onto its wielder\'s clock', near(stamped.start, 1) && near(stamped.end, 5));
    assert('its stack samples move with it',
        stamped.samples.map(sample => `${sample.start}-${sample.end}`).join(',') === '1-2,2-3,3-5');
    assert('the result itself is not mutated', window.end === 7 && window.samples[1].end === 5 && !('gameStartTime' in result.segments[0]));

    // REAL TIME ('open'): the engine stamps game === real, so nothing moves.
    const openSteps = [step(0, 2, 0, 2), step(2, 5, 2, 5)];
    const open = abilityBreakdown({
        segments: [{ slotIndex: 0, resonatorId: 100, kind: 'rotation', startTime: 0, endTime: 5, steps: openSteps }],
        memberSteps: new Map([[100, openSteps]]),
        memberTotals: [{ slotIndex: 0, resonatorId: 100, damage: 500, time: 5 }],
        memberStackedBuffWindows: new Map(),
        totals: { time: 5, gameTime: 5 },
    });
    assert('with nothing frozen, game seconds are real seconds', open.members[0].gameSeconds === 5 && near(open.span, 5));
    assert('a member who did nothing has 0 DPS, not NaN',
        abilityBreakdown({ segments: [], memberSteps: new Map(), memberTotals: [{ slotIndex: 0, resonatorId: 1, damage: 0, time: 0 }],
            memberStackedBuffWindows: new Map(), totals: { time: 0, gameTime: 0 } }).members[0].dps === 0);
}

// ── Named example (#58, #105): Hiyuki / Sanhua / Baizhi, one team cycle ─────
// The page used to subtract Hiyuki's 12.5s of freeze from Sanhua's casts too
// (skill at 13.39s); the engine's per-member clock puts it at 25.89s.
{
    const ids = [1108, 1102, 1103];
    const builds = Object.fromEntries(ids.map(id => {
        const rotation = references[String(id)].rotation;
        return [id, { ...createBuild(dataset.resonators.find(resonator => resonator.id === id)), id, rotation, rotationMeta: rotation.map(() => ({})) }];
    }));
    const result = simulateTeamRotation({ team: { slots: ids }, resolveBuild: id => builds[id], dataset,
        target: DEFAULT_TARGET, passCount: 1, timingMode: 'toa' });
    const breakdown = abilityBreakdown(result);
    const sanhuaRotation = breakdown.segments.find(segment => segment.resonatorId === 1102 && segment.kind === 'rotation');
    const sanhuaSkill = sanhuaRotation.steps.find(step => step.skillKey === 'skill');
    const ownFreeze = result.memberSteps.get(1102).reduce((sum, step) => sum + (step.freezeTime ?? 0), 0);
    assert('Sanhua\'s skill is behind real time by her OWN freeze only',
        Math.abs((sanhuaSkill.startTime - sanhuaSkill.gameStartTime) - ownFreeze) < 1e-6 && ownFreeze < 2);
    assert('her rotation segment starts where its first cast does',
        Math.abs(sanhuaRotation.gameStartTime - sanhuaRotation.steps[0].gameStartTime) < 1e-6);
    const sanhua = breakdown.members.find(member => member.resonatorId === 1102);
    const total = result.memberTotals.find(member => member.resonatorId === 1102);
    assert('Sanhua\'s DPS is her damage over (on-field − own freeze)',
        Math.abs(sanhua.dps - total.damage / (total.time - ownFreeze)) < 1e-6);
    assert('the timeline axis outruns the team\'s game time under the per-member model',
        breakdown.span > result.totals.gameTime);
}

console.log(`\nability-breakdown: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
