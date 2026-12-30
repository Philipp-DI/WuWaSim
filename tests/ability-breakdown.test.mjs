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

// ── Synthetic team: the engine's clock is read, not recomputed ──────────────
{
    const breakdown = abilityBreakdown({
        segments: [{ startTime: 0, endTime: 5 }, { startTime: 5, endTime: 8 }],
        memberTotals: [
            { slotIndex: 0, resonatorId: 100, damage: 500, time: 7, gameTime: 5 },
            { slotIndex: 1, resonatorId: 200, damage: 0, time: 0, gameTime: 0 },
        ],
    });
    const [first, idle] = breakdown.members;
    assert('member DPS divides by on-field game seconds', near(first.dps, 100) && near(first.gameSeconds, 5));
    assert('real on-field seconds are kept beside them', first.seconds === 7);
    assert('the axis spans the team\'s game time', near(breakdown.span, 8));
    assert('a member who did nothing has 0 DPS, not NaN', idle.dps === 0);
}

// ── Named example (#58, #105): Hiyuki / Sanhua / Baizhi, one team cycle ─────
// Hiyuki's freezes stop Sanhua's clock too (#62), so Sanhua's skill lands 12.5s
// earlier on the game clock than her own freezes alone would put it.
{
    const ids = [1108, 1102, 1103];
    const builds = Object.fromEntries(ids.map(id => {
        const rotation = references[String(id)].rotation;
        return [id, { ...createBuild(dataset.resonators.find(resonator => resonator.id === id)), id, rotation, rotationMeta: rotation.map(() => ({})) }];
    }));
    const result = simulateTeamRotation({ team: { slots: ids }, resolveBuild: id => builds[id], dataset,
        target: DEFAULT_TARGET, passCount: 1, timingMode: 'toa' });
    const breakdown = abilityBreakdown(result);
    const sanhuaRotation = result.segments.find(segment => segment.resonatorId === 1102 && segment.kind === 'rotation');
    const sanhuaSkill = sanhuaRotation.steps.find(step => step.skillKey === 'skill');
    const freezeOf = steps => steps.reduce((sum, step) => sum + (step.freezeTime ?? 0), 0);
    const ownFreeze = freezeOf(result.memberSteps.get(1102));
    const hiyukiFreeze = freezeOf(result.memberSteps.get(1108));
    const sanhuaBefore = freezeOf(result.memberSteps.get(1102).filter(step => step.realEndTime <= sanhuaSkill.realStartTime + 1e-9));
    assert('Sanhua\'s skill is behind real time by Hiyuki\'s freezes and her own before it',
        Math.abs((sanhuaSkill.realStartTime - sanhuaSkill.startTime) - hiyukiFreeze - sanhuaBefore) < 1e-6 && hiyukiFreeze > 10);
    assert('her rotation segment starts where its first cast does',
        Math.abs(sanhuaRotation.startTime - sanhuaRotation.steps[0].startTime) < 1e-6);
    const sanhua = breakdown.members.find(member => member.resonatorId === 1102);
    const total = result.memberTotals.find(member => member.resonatorId === 1102);
    assert('Sanhua\'s DPS is her damage over (on-field − own freeze)',
        Math.abs(sanhua.dps - total.damage / (total.time - ownFreeze)) < 1e-6);
    assert('the timeline axis ends with the team\'s game time',
        Math.abs(breakdown.span - result.totals.gameTime) < 1e-6);
}

console.log(`\nability-breakdown: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
