/**
 * Skill keys for the damage rows of summons an Outro spawns (#92).
 *
 * The Outro node's kit entry ships no damage (`level: {}`, `damage: {}`), so no
 * key reaches these rows, and the summon's hits scored 0. Each row is linked
 * here by the game's own chain, cited per entry; the hit TIMES live with the
 * field in data/patch.json `fieldSummons`, which casts these keys.
 *
 * An Outro row has one rate and no level curve. resolveSkill reads
 * `mults[skillLevel - 1]`, so the row's single rate is repeated across the
 * level band, as tools/preprocess/resonators.mjs does for desc-stated Outros.
 */

const OUTRO_LEVEL_BAND = 20;

export const OUTRO_SUMMON_ROWS = {
    // Encore, Thermal Field: Outro buff 2002201111 (ExtraEffect 29) spawns
    // bullet 1203601005, whose timed child 1203601006 deals row 1203602001.
    1203: [{ key: 'outro_thermal_field', damageId: 1203602001, label: 'Outro Skill: Thermal Field DMG' }],
    // Rebecca, Preem Choom: GA_Rebecca_ExitSkill enables entity 13080009 (the
    // turret), whose montages fire the bullets of rows 13080009001 / 13080009002.
    1308: [
        { key: 'outro_preem_choom_turret', damageId: 13080009001, label: 'Outro Skill: Preem Choom Turret DMG' },
        { key: 'outro_preem_choom_turret_overload', damageId: 13080009002,
            label: 'Outro Skill: Preem Choom Turret DMG (Overload)' },
    ],
};

/**
 * Add each summon row's key to the skill map and hit map, and give its row the
 * level band. A row the BinData table lacks is skipped and reported, never
 * invented.
 *
 * @returns {string[]} the rows that could not be linked, as "<resonator>:<row>"
 */
export function addOutroSummonRows({ autoSkillMap, damageTable, hitMap, stepDuration }) {
    const missing = [];
    for (const [resonatorId, rows] of Object.entries(OUTRO_SUMMON_ROWS)) {
        for (const { key, damageId, label } of rows) {
            const row = damageTable[resonatorId]?.find(entry => entry.id === damageId);
            if (!row || !autoSkillMap[resonatorId]) { missing.push(`${resonatorId}:${damageId}`); continue; }
            row.mults = Array(OUTRO_LEVEL_BAND).fill(row.mults[0]);
            autoSkillMap[resonatorId][key] = {
                label,
                skillType:      'outro',
                formulaType:    'outro',   // BinData Type 7 = Outro DMG
                isEchoSkill:    false,
                paletteInclude: false,     // cast by its field, never slotted by hand
                damageIds:      [damageId],
                supportIds:     [],
                stepDuration,
                desc:           '',
                meta:           [],
                energyGen:      0,
                concertoGen:    0,
                source:         'bindata',
            };
            (hitMap[resonatorId] ??= {})[key] = [String(damageId)];
        }
    }
    return missing;
}
