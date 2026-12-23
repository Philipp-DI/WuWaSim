/**
 * Which of the two ids the game ships per Rover element is the dataset's.
 *
 * Gender is cosmetic, so the dataset keeps one entry per element. Saved presets
 * and curated Rover entries are keyed by `datasetId` with no migration: never
 * change one. `twinId` is the same Rover in the other gender
 * (.claude/rules/invariant-rover.md, docs/adr/0003-one-rover-per-element.md).
 */
export const ROVER_IDS = Object.freeze({
    'Rover: Electro': { datasetId: 1309, twinId: 1310 },
    'Rover: Aero':    { datasetId: 1406, twinId: 1408 },
    'Rover: Spectro': { datasetId: 1501, twinId: 1502 },
    'Rover: Havoc':   { datasetId: 1604, twinId: 1605 },
});

/**
 * The roster without the Rover twins. Throws on every other way a name can
 * repeat or a Rover can miss its pin, because the kept id is a decision.
 *
 * @param {Array<{id: number, name: string}>} roster
 */
export function keepOneRoverPerElement(roster) {
    const pins = Object.values(ROVER_IDS);
    const datasetIds = new Set(pins.map(pin => pin.datasetId));
    const datasetIdByTwin = new Map(pins.map(pin => [pin.twinId, pin.datasetId]));
    const nameById = new Map(roster.map(entry => [entry.id, entry.name]));

    const kept = roster.filter(({ id, name }) => {
        const datasetId = datasetIdByTwin.get(id);
        if (datasetId === undefined) return true;
        if (nameById.get(datasetId) === name) return false;
        throw new Error(`"${name}" (${id}) is pinned as the twin of ${datasetId}, but ${datasetId} is `
            + `"${nameById.get(datasetId) ?? 'missing'}" upstream. Check ROVER_IDS in tools/rover-ids.mjs.`);
    });

    const idByName = new Map();
    for (const { id, name } of kept) {
        if (idByName.has(name)) {
            throw new Error(`Duplicate resonator name "${name}": ids ${idByName.get(name)} and ${id}. `
                + 'Only the Rover twins pinned in tools/rover-ids.mjs may share a name.');
        }
        if (name.startsWith('Rover') && !datasetIds.has(id)) {
            throw new Error(`"${name}" (${id}) has no pinned dataset id. Add its element to ROVER_IDS in tools/rover-ids.mjs.`);
        }
        idByName.set(name, id);
    }
    return kept;
}
