/**
 * Recovers the DT_SkillInfo row that owns a raw BinData damage id.
 *
 * A damage id is its owning skill row's id followed by a hit index, so the row
 * is the known row id that is a prefix of it. When several are, prefix length
 * says nothing (Qingxiao's 1413010 and 14130100 both prefix 1413010010, #128):
 * the row whose genre is the key's damage type owns the id, else it is refused.
 */
import { genreCategoryOf } from './skill-genre.mjs';

/**
 * @param {object} skills  one resonator's DT_SkillInfo rows, by row id
 * @returns {Map<string, string|null>} row id -> genre category
 */
export function genreByRowIdOf(skills) {
    return new Map(Object.entries(skills).map(([rowId, row]) => [rowId, genreCategoryOf(row.genre)]));
}

/**
 * @param {string} hitId        raw BinData damage id, e.g. "15084040010"
 * @param {Map<string, string|null>} genreByRowId  that resonator's rows (genreByRowIdOf)
 * @param {string} formulaType  damage type of the key dealing hitId; read only on a tie
 * @returns {string|null} the owning row id, or null when none is found or a tie stays open
 */
export function resolveSkillId(hitId, genreByRowId, formulaType) {
    const prefixRowIds = [...genreByRowId.keys()].filter(rowId => hitId.startsWith(rowId));
    if (prefixRowIds.length === 1) return prefixRowIds[0];
    if (prefixRowIds.length > 1) {
        const agreeing = prefixRowIds.filter(rowId => genreByRowId.get(rowId) === formulaType);
        return agreeing.length === 1 ? agreeing[0] : null;
    }
    // Some resonators (confirmed: Chixia/1202, under her internal codename
    // "Maxiaofang") use a raw row-id skill-index shorter than nanoka's fixed
    // 3-digit zero-padded one -- e.g. hit id "1202001001" (rid "1202" + index
    // "001" + hit "001") has no row matching any length-prefix of itself,
    // because her actual row is "120201" (rid + bare index "01", no padding).
    // If nothing matched by length alone, de-zero-pad the 3 digits right
    // after the 4-digit resonator prefix and retry at plausible bare widths.
    if (hitId.length >= 7) {
        const ridPrefix = hitId.slice(0, 4);
        const bareIndex = String(Number(hitId.slice(4, 7)));
        for (const width of [2, 1, 3]) {
            const candidate = ridPrefix + bareIndex.padStart(width, '0');
            if (genreByRowId.has(candidate)) return candidate;
        }
    }
    return null;
}
