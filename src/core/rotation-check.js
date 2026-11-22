/**
 * The rotation checker every surface calls: the build editor, the team editor,
 * the optimizer and the benchmark.
 *
 * It runs analyzeRotation with the curated rule tables for one build, and with
 * the gauge levels of the sim's own walk (rotationWalkSetup): the same
 * chain-resolved definitions, start levels, step times and live states. A
 * gauge-gated warning and a gauge-scaled buff therefore read the same level.
 */

import { analyzeRotation } from './rotation-graph.js';
import {
    rulesForResonator, stageGrantsForResonator, stateDefsForResonator, swapInEntryForResonator,
} from './rotation-rules.js';
import { rotationWalkSetup } from './sim.js';
import { effectiveSkillMap } from './skill-map.js';

/**
 * @param {object} args
 * @param {object} args.build — the build the sim runs (its chain level and echoes set the walk)
 * @param {object} args.dataset
 * @param {string[]} [args.rotation] — the steps to check; build.rotation by default
 * @param {object|null} [args.skillMap] — labels and stage families; effectiveSkillMap by default
 * @param {'toa'|'open'} [args.timingMode] — the clock the caller's sim runs on
 * @returns {{ warnings: Array<object>, chips: Array<object>, resources: Map<string, number[]> }}
 */
export function checkRotation({ build, dataset, rotation = build?.rotation ?? [], skillMap = null, timingMode = 'toa' }) {
    const resonatorId = build?.resonatorId;
    const walk = rotationWalkSetup({ build, dataset, rotation, timingMode });
    const analysis = analyzeRotation(rotation, {
        rules: rulesForResonator(resonatorId),
        skillMap: skillMap ?? effectiveSkillMap(dataset, resonatorId),
        grants: stageGrantsForResonator(resonatorId),
        swapInEntry: swapInEntryForResonator(resonatorId),
        resources: walk.resourceLevels,
        stateDefs: stateDefsForResonator(resonatorId),
    });
    return { ...analysis, resources: walk.resourceLevels };
}
