/**
 * Give an effect derived from its source's own final stat ("for every 1% of
 * Lily's Energy Regen exceeding 100%, …0.5% Crit. Rate, up to 80%") the game's
 * formula in place of the per-unit coefficient the text parser reads (#142).
 *
 * The row comes from `data/buff-facts.json` `derived` (extract_buff_facts.py).
 * The clause only picks it: the row whose stat, step, threshold, rate and cap
 * the clause all states. `src/core/buffs.js` computes the value at each cast.
 */
import { bucketForAttribute } from '../../src/core/buffs/external-buffs.js';
import { FACTS_PATH } from './buff-facts.mjs';
import { splitClauses } from './effects.mjs';
import { existsSync, readFileSync } from 'node:fs';

const DERIVED_CLAUSE = /\bevery\s+([\d.]+)%\s+of\s+(?:\S+['’]s\s+)?(Energy Regen|Crit\.? Rate)/i;
const SOURCE_ATTRIBUTE = { 'energy regen': 11, 'crit. rate': 8, 'crit rate': 8 };
const TARGET_NAME = {
    7: 'ATK', 8: 'Crit. Rate', 9: 'Crit. DMG', 114: 'Echo Skill DMG',
    22: 'Glacio DMG', 23: 'Fusion DMG', 24: 'Electro DMG', 25: 'Aero DMG', 26: 'Spectro DMG', 27: 'Havoc DMG',
};
const FLAT_ATK = { attribute: 7, policyType: 2 };
const ECHO_DAMAGE_TYPE = 5;

export function loadDerivedBuffs(path = FACTS_PATH) {
    return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).derived ?? {} : {};
}

/** The stat fields of our effect for a row's attribute, or null when no bucket holds it. */
function statOf(row) {
    if (row.attribute === FLAT_ATK.attribute && row.calculationPolicy[0] === FLAT_ATK.policyType) return { stat: 'atkFlat' };
    const { bucket, key } = bucketForAttribute(row.attribute) ?? {};
    const skillType = row.damageTypes?.includes(ECHO_DAMAGE_TYPE) ? 'echo' : null;
    switch (bucket) {
        case 'critRate': case 'critDmg': case 'atkRatio': return { stat: bucket, skillType };
        case 'dmgByElement': return { stat: 'elementBonus', element: key };
        case 'dmgBySkillType': return { stat: 'skillTypeBonus', skillType: key };
        default: return null;
    }
}

/** Does the clause name this row's stat and state its rate per step, threshold and cap? */
function isStatedBy(row, clause, stepPercent) {
    if (!clause.includes(TARGET_NAME[row.attribute])) return false;
    const [, , , , , threshold, ratio, cap] = row.calculationPolicy;
    const targetUnit = statOf(row)?.stat === 'atkFlat' ? 1 : 100;
    const ratePerStep = stepPercent * 100 / ratio * row.value / targetUnit;
    const stated = clause.match(/\d+(?:\.\d+)?/g).map(Number);
    // Lily's 0.1% per 0.7% ships as 0.1428% per 1%.
    const states = number => stated.some(value => Math.abs(value - number) <= number * 1e-3);
    return states(ratePerStep) && states(cap / targetUnit) && (!threshold || states(threshold / 100));
}

/**
 * Bind every derived clause of a resonator's nodes to the game's rows. Mutates
 * in place. A row the parser found no effect for is appended, so no slot moves.
 *
 * @returns {number} effects bound
 */
export function bindDerivedBuffs(resonator, derivedBuffs) {
    const rows = derivedBuffs?.[String(resonator.id)] ?? [];
    let bound = 0;
    if (!rows.length) return bound;
    for (const node of [...(resonator.resonanceChain ?? []), ...(resonator.inherentSkills ?? []),
        ...(resonator.skillNodeEffects ?? [])]) {
        const seen = new Set();
        for (const clause of splitClauses(node.desc)) {
            const match = DERIVED_CLAUSE.exec(clause);
            const condition = clause.trim().slice(0, 120);
            if (!match || seen.has(condition)) continue;
            seen.add(condition);
            const source = SOURCE_ATTRIBUTE[match[2].toLowerCase()];
            const stated = rows.filter(row => statOf(row) && row.calculationPolicy[1] === source
                && isStatedBy(row, clause, Number(match[1])));
            // Several rows can state one formula (Lily's two finales); an always-on one wins.
            const byAttribute = new Map(stated.sort((first, second) => Number(!!first.alwaysOn) - Number(!!second.alwaysOn))
                .map(row => [row.attribute, row]));
            const unread = (node.effects ?? []).filter(effect => effect.condition === condition);
            const template = unread[0];
            if (!template) continue;
            const claimed = [...byAttribute.values()].map(row => {
                const matching = unread.filter(effect => effect.stat === statOf(row).stat);
                for (const effect of matching) unread.splice(unread.indexOf(effect), 1);
                return { row, matching };
            });
            for (const { row, matching } of claimed) {
                const effects = matching.length ? matching : [unread.shift() ?? { ...template }];
                for (const effect of effects) {
                    if (!node.effects.includes(effect)) node.effects.push(effect);
                    applyRow(effect, row);
                    bound++;
                }
            }
        }
    }
    return bound;
}

function applyRow(effect, row) {
    const { attribute, value, calculationPolicy } = row;
    Object.assign(effect, { element: null, skillType: null, ...statOf(row), value: null,
        derived: { attribute, value, calculationPolicy } });
    if (effect.stackable) effect.perStack = null;
    if (row.teamWide) effect.teamWide = true;
    if (row.onFieldOnly) effect.onFieldOnly = true;
    if (row.alwaysOn) Object.assign(effect, { trigger: { type: 'none' }, window: { type: 'always' } });
}
