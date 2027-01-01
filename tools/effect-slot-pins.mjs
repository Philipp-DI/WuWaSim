/**
 * Effect-slot fingerprints (roadmap step 1, #99; the shared phase sequence, step 4, #102).
 *
 *   node tools/effect-slot-pins.mjs --write   # re-pin after a DELIBERATE slot change
 *
 * A slot key (`S{level}.{index}`, `IH{node}.{index}`, `SK{node}.{index}`) is an
 * address by position. `data/effect-overrides.json` and saved builds'
 * `effectStacks` both point at effects through it, so a pass that adds, drops
 * or reorders an effect moves every curated patch and saved stack after it onto
 * a different effect, silently (CLAUDE.md, "Effect-slot keys are FROZEN before
 * anything reads them"). A pin records WHICH effect each address held, so
 * `tests/effect-slot-fingerprint.test.mjs` notices when it holds another.
 *
 * Two pin sets, because the two readers see different moments:
 *   - overrideTargets: what each override key addresses at the moment the
 *     overrides apply. Replayed offline from the committed inputs (nanoka
 *     kit text, buff facts, the dataset's own autoSkillMap) through the same
 *     `runEffectPhases` that `main()` calls, so a parser, scoping or pass-order
 *     change that shifts a target fails `npm test` without a data regen.
 *   - persisted: every S / IH / SK slot of the committed dataset, the keys a
 *     saved build's `effectStacks` can hold. Changes only when data is regenerated.
 */
import { createHash } from 'crypto';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { projectNanokaCharacterFull } from './preprocess/resonators.mjs';
import { loadBuffFacts } from './preprocess/buff-facts.mjs';
import { loadDerivedBuffs } from './preprocess/derived-buffs.mjs';
import { loadCastTriggers } from './preprocess/cast-triggers.mjs';
import { runEffectPhases } from './preprocess/effect-phases.mjs';
import { addSkillNodeEffects } from './preprocess/skill-node-effects.mjs';
import { defaultKeysBySkillName } from './preprocess/skill-scope.mjs';
import { effectSlot } from './effect-overrides.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
export const PINS_PATH = resolve(ROOT, 'tests/fixtures/effect-slot-pins.json');
export const EMPTY_SLOT = 'empty';
export const TOMBSTONE_SLOT = 'tombstone';

/**
 * The effect's identity: its stat and the clause it was read from. A hash keeps
 * the comparison exact; the readable tail is for the person reading a failure.
 */
export function slotFingerprint(effect) {
    if (!effect) return EMPTY_SLOT;
    if (effect.tombstone) return TOMBSTONE_SLOT;
    const identity = `${effect.stat ?? ''}|${effect.condition ?? ''}`;
    const hash = createHash('sha1').update(identity).digest('hex').slice(0, 10);
    return `${hash} ${effect.stat ?? '?'} · ${String(effect.condition ?? '').slice(0, 48)}`;
}

/** Every S / IH / SK slot of one resonator → fingerprint, keyed as buffs.js unlockedEffects keys them. */
export function persistedSlots(resonator) {
    const slots = {};
    for (const chainNode of resonator.resonanceChain ?? []) {
        (chainNode.effects ?? []).forEach((effect, i) => { slots[`S${chainNode.level}.${i}`] = slotFingerprint(effect); });
    }
    (resonator.inherentSkills ?? []).forEach((node, nodeIndex) => (node.effects ?? []).forEach((effect, i) => {
        slots[`IH${nodeIndex}.${i}`] = slotFingerprint(effect);
    }));
    (resonator.skillNodeEffects ?? []).forEach((node, nodeIndex) => (node.effects ?? []).forEach((effect, i) => {
        slots[`SK${nodeIndex}.${i}`] = slotFingerprint(effect);
    }));
    return slots;
}

/** One dataset resonator's kit projected from its nanoka source, or null when it has none. */
function projectKit(resonatorId) {
    const path = resolve(ROOT, `data/extracted-nanoka/characters/${resonatorId}.json`);
    return existsSync(path) ? projectNanokaCharacterFull(JSON.parse(readFileSync(path, 'utf8'))) : null;
}

/** The nanoka projection of one dataset resonator's chain and inherents (its Outro facts carried over), or null when no kit source exists. */
function projectResonator(datasetResonator, projected) {
    if (!projected) return null;
    return {
        id: datasetResonator.id,
        name: datasetResonator.name,
        resonanceChain: projected.resonanceChain?.length ? projected.resonanceChain : undefined,
        inherentSkills: projected.inherentSkills?.length ? projected.inherentSkills : undefined,
        outroBuffs: datasetResonator.outroBuffs,
        outroBuffRefusals: datasetResonator.outroBuffRefusals,
    };
}

/**
 * Rebuild every dataset resonator's chain, inherent and skill-node effects from the
 * committed inputs (nanoka kit text, buff facts, the dataset's own
 * autoSkillMap) and run them through `runEffectPhases`, the same function
 * `preprocess.mjs` `main()` calls. `until: 'freeze'` stops where the overrides
 * read their slots; the default runs to the end, which must equal the dataset.
 */
function replay(dataset, until, buffFacts = loadBuffFacts()) {
    const kits = new Map(dataset.resonators.map(resonator => [resonator.id, projectKit(resonator.id)]));
    const resonators = dataset.resonators
        .map(resonator => projectResonator(resonator, kits.get(resonator.id))).filter(Boolean);
    const skillNameKeys = Object.fromEntries([...kits].map(([id, kit]) =>
        [id, defaultKeysBySkillName(kit?.skillDamage)]));
    addSkillNodeEffects(resonators, dataset.autoSkillMap);
    runEffectPhases(resonators, { autoSkillMap: dataset.autoSkillMap, buffFacts, derivedBuffs: loadDerivedBuffs(), castTriggers: loadCastTriggers(), skillNameKeys }, { until });
    return resonators;
}

/** The resonators as the overrides see them: right after the slot freeze. */
export function replayPreOverride(dataset) {
    return replay(dataset, 'freeze');
}

/**
 * The replay carried through every effect pass. Its effects must equal the
 * dataset's field for field; a curated field that a reordered pass overwrites
 * in place (#47: Sigrika's S6 skill lists) breaks that without moving any slot.
 */
export function replayShipped(dataset) {
    return replay(dataset, 'end');
}

/** Override key → fingerprint of the effect it addresses (EMPTY_SLOT past the node's last effect). */
export function overrideTargetPins(replayed, overrides) {
    const pins = {};
    for (const [resonatorId, byKey] of Object.entries(overrides)) {
        const resonator = replayed.find(entry => String(entry.id) === resonatorId);
        pins[resonatorId] = {};
        for (const key of Object.keys(byKey)) {
            const slot = resonator ? effectSlot(resonator, key) : null;
            pins[resonatorId][key] = slot ? slotFingerprint(slot.effects[slot.index]) : 'no such node';
        }
    }
    return pins;
}

export function loadOverrides() {
    return JSON.parse(readFileSync(resolve(ROOT, 'data/effect-overrides.json'), 'utf8')).overrides ?? {};
}

export function loadDataset() {
    return JSON.parse(readFileSync(resolve(ROOT, 'data/wuwa-data.json'), 'utf8'));
}

/** Both pin sets, computed from the current tree. */
export function computePins(dataset = loadDataset()) {
    const persisted = {};
    for (const resonator of dataset.resonators) {
        const slots = persistedSlots(resonator);
        if (Object.keys(slots).length) persisted[resonator.id] = slots;
    }
    return { overrideTargets: overrideTargetPins(replayPreOverride(dataset), loadOverrides()), persisted };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    if (!process.argv.includes('--write')) {
        console.log('Usage: node tools/effect-slot-pins.mjs --write');
        console.log('Re-pins every effect slot. Only after a DELIBERATE slot change, recorded in docs/history/.');
        process.exit(1);
    }
    writeFileSync(PINS_PATH, JSON.stringify(computePins(), null, 2) + '\n');
    console.log(`wrote ${PINS_PATH}`);
}
