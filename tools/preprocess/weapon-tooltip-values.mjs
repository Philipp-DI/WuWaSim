// tools/preprocess/weapon-tooltip-values.mjs — a weapon's tooltip numbers against
// the client's buff rows (CLAUDE.md, "Tooltip and data disagree: show both").

const RANKS = [1, 2, 3, 4, 5];

// Weapons where a stat-sheet reading proved the client data right.
// Novaburst: maintainer, 2026-09-16 (.claude/rules/data-pipeline.md).
const DATA_CONFIRMED_BY_STAT_SHEET = new Set([21030064]);

const decimalsOf = (text) => (text.match(/\.(\d+)/)?.[1] ?? '').length;

// Tooltip decimals may be cut or rounded, so the last digit can be off by one.
function sameNumbers(values, texts, { dataTimes = 1, textTimes = 1 }) {
    const decimals = Math.max(...texts.map(decimalsOf));
    const tolerance = decimals === 0 ? 1e-6 : 10 ** -decimals;
    return texts.every((text, index) =>
        Math.abs(Math.abs(values[index]) * 100 * dataTimes / textTimes - parseFloat(text)) < tolerance);
}

// One side may state a single stack and the other the total
// (Moongazer's Sigil: tooltip 7.2% up to 5 times, one 36% row).
function scalesFor(grant, params) {
    const counts = params.filter(texts => texts.every(text => /^\d$/.test(text) && text === texts[0]));
    return [{}, { dataTimes: grant.stackLimit ?? 1 }, ...counts.map(texts => ({ textTimes: Number(texts[0]) }))];
}

/**
 * Mutates both arguments: `weapon.valueConflicts` is what the UI shows. A row whose
 * place in the tooltip is ambiguous is left alone and returned in `unpaired`.
 */
export function applyTooltipValues(weaponGrants, weapons) {
    const conflicts = [], unpaired = [];
    for (const weapon of weapons) {
        const ranks = weaponGrants[String(weapon.id)]?.ranks;
        if (!ranks) continue;
        const params = weapon.effectParams ?? [];
        const claimed = new Set();
        const differing = [];
        (ranks['1'] ?? []).forEach((grant, row) => {
            const values = RANKS.map(rank => ranks[rank][row].value);
            const agreeing = params.findIndex(texts =>
                scalesFor(grant, params).some(scale => sameNumbers(values, texts, scale)));
            if (agreeing >= 0) claimed.add(agreeing);
            else differing.push({ row, values });
        });
        if (differing.length === 0) continue;

        const free = params.map((_, index) => index)
            .filter(index => !claimed.has(index) && params[index].every(text => text.endsWith('%')));
        if (differing.length > 1 || free.length !== 1) {
            unpaired.push(`${weapon.name}: ${differing.map(({ values }) => values.join('/')).join(' and ')}`);
            continue;
        }
        const [{ row, values }] = differing;
        const used = DATA_CONFIRMED_BY_STAT_SHEET.has(weapon.id) ? 'data' : 'tooltip';
        weapon.valueConflicts = [{ paramIndex: free[0], dataValues: values, used }];
        if (used === 'tooltip') {
            for (const rank of RANKS) ranks[rank][row].value = Number((parseFloat(params[free[0]][rank - 1]) / 100).toFixed(6));
        }
        conflicts.push(weapon.name);
    }
    return { conflicts, unpaired };
}
