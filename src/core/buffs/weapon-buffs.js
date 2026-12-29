// A weapon's always-on opening stat ("ATK is increased by {0}."). Everything
// conditional belongs to conditional-buffs.js.

const ALL_ELEMENTS = [1, 2, 3, 4, 5, 6];

const allElementBonus = (value) => ({ dmgByElement: Object.fromEntries(ALL_ELEMENTS.map(element => [element, value])) });

const CONTRIBUTION_BY_STAT = Object.freeze({
    'ATK': (value) => ({ atkRatio: value }),
    'DEF': (value) => ({ defRatio: value }),
    'HP': (value) => ({ hpRatio: value }),
    'Max HP': (value) => ({ hpRatio: value }),
    'Crit. Rate': (value) => ({ critRate: value }),
    'Energy Regen': (value) => ({ energyRegen: value }),
    'Attribute DMG Bonus': allElementBonus,
    'All-Attribute DMG Bonus': allElementBonus,
    'Resonance Liberation DMG Bonus': (value) => ({ dmgBySkillType: { liberation: value } }),
});

const ALWAYS_ON_SENTENCE = /^(?:(.+?) (?:is )?increased by \{0\}|Increases? (.+?) by \{0\}|(?:Grants|Gain) \{0\} (.+?))\.(?:\s|$)/;

/** @returns {{atkRatio,hpRatio,defRatio,critRate,critDmg,energyRegen,dmgByElement,dmgBySkillType}} */
export function weaponPassiveStats(weaponDef, rank = 1) {
    const nothing = { atkRatio: 0, hpRatio: 0, defRatio: 0, critRate: 0, critDmg: 0, energyRegen: 0, dmgByElement: {}, dmgBySkillType: {} };
    const sentence = weaponDef?.effect?.match(ALWAYS_ON_SENTENCE);
    const contributionOf = CONTRIBUTION_BY_STAT[sentence?.slice(1).find(Boolean)];
    if (!contributionOf) return nothing;
    return { ...nothing, ...contributionOf(parseFloat(weaponDef.effectParams[0][rank - 1]) / 100) };
}
