/**
 * Give a timed buff the casts the GAME opens it on, in place of the one skill
 * category the text parser reads (#172): "casting A or B" kept only one of them.
 *
 * The rows come from `data/buff-facts.json` `castTriggers` (extract_buff_facts.py);
 * `data/skill-join.json` names their skill ids and SkillGenres as rotation keys.
 * An effect is joined by stat, value and duration. Rows that disagree bind nothing.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bucketForAttribute } from '../../src/core/buffs/external-buffs.js';
import { FACTS_PATH } from './buff-facts.mjs';

const SKILL_JOIN_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../../data/skill-join.json');
const DAMAGE_STATS = new Set(['dmgBonus', 'elementBonus', 'skillTypeBonus']);

/** Every row with the rotation keys its casts are, and the SkillGenre names it waits for. */
export function loadCastTriggers(factsPath = FACTS_PATH, joinPath = SKILL_JOIN_PATH) {
    if (!existsSync(factsPath)) return {};
    const { castTriggers = {} } = JSON.parse(readFileSync(factsPath, 'utf8'));
    const { genreCategories, resonators } = JSON.parse(readFileSync(joinPath, 'utf8'));
    return Object.fromEntries(Object.entries(castTriggers).map(([resonatorId, rows]) => {
        const skills = resonators[resonatorId] ?? {};
        return [resonatorId, rows.map(row => {
            const genres = row.genres.map(genre => genreCategories[genre]);
            const keys = [
                ...row.skillIds.flatMap(skillId => skills[skillId]?.keys ?? []),
                ...Object.values(skills).filter(skill => genres.includes(skill.genre)).flatMap(skill => skill.keys),
            ];
            return { ...row, genres, skillKeys: [...new Set(keys)].sort() };
        })];
    }));
}

function isSameStat(effect, attribute) {
    if (attribute === null) return effect.stat === 'amplify';
    const { bucket, key } = bucketForAttribute(attribute) ?? {};
    switch (bucket) {
        case 'dmgAll': return DAMAGE_STATS.has(effect.stat);
        // "All-Attribute DMG Bonus" ships as one row per element.
        case 'dmgByElement': return effect.stat === 'dmgBonus' || (effect.stat === 'elementBonus' && effect.element === key);
        case 'dmgBySkillType': return effect.stat === 'skillTypeBonus' && effect.skillType === key;
        default: return bucket === effect.stat;
    }
}

/** The one cast list every matching row agrees on, or null. */
function castsFor(effect, rows) {
    const value = effect.stackable ? effect.perStack : effect.value;
    const matching = rows.filter(row => isSameStat(effect, row.attribute)
        && Math.abs(row.value - value) < 1e-6 && Math.abs(row.seconds - effect.window.seconds) < 0.01);
    const lists = new Set(matching.map(row => row.skillKeys.join()));
    return lists.size === 1 && matching[0].skillKeys.length ? matching[0] : null;
}

/**
 * Mutates in place. Only a category trigger is replaced: one that already names
 * its casts is at least as exact.
 *
 * @returns {number} effects bound
 */
export function bindCastTriggers(resonator, castTriggers) {
    const rows = castTriggers?.[String(resonator.id)] ?? [];
    let bound = 0;
    for (const node of [...(resonator.resonanceChain ?? []), ...(resonator.inherentSkills ?? []),
        ...(resonator.skillNodeEffects ?? [])]) {
        for (const effect of node.effects ?? []) {
            const { trigger, window } = effect;
            if (trigger?.type !== 'castMatch' || trigger.skillKeys || window?.type !== 'seconds') continue;
            const casts = castsFor(effect, rows);
            const statesTheCategory = casts?.skillIds.length === 0 && casts.genres.join() === trigger.skillType;
            if (!casts || statesTheCategory) continue;
            const stacksPerCast = effect.stackTrigger?.type === 'castMatch' && effect.stackTrigger.skillType === trigger.skillType;
            effect.trigger = { type: 'castMatch', skillKeys: casts.skillKeys };
            if (stacksPerCast) effect.stackTrigger = { ...effect.trigger };
            effect.triggerSource = 'configdb';
            bound++;
        }
    }
    return bound;
}
