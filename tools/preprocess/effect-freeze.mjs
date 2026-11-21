/**
 * The effect-slot freeze (roadmap step 4, #102). After it, no node's effect
 * COUNT may change, so every slot key keeps addressing the effect it addressed
 * at the freeze. A removal after the freeze is a tombstone (`{ tombstone: true }`),
 * which keeps its slot (CLAUDE.md, "Effect-slot keys are FROZEN before anything
 * reads them"). The phase order that uses it lives in effect-phases.mjs.
 */

const frozenTables = new WeakSet();

/** Each node's effect count, keyed by the node part of its slot key (`S3`, `IH0`, `SK1`). */
function slotCounts(resonator) {
    const counts = {};
    for (const chainNode of resonator.resonanceChain ?? []) counts[`S${chainNode.level}`] = chainNode.effects?.length ?? 0;
    (resonator.inherentSkills ?? []).forEach((node, nodeIndex) => { counts[`IH${nodeIndex}`] = node.effects?.length ?? 0; });
    (resonator.skillNodeEffects ?? []).forEach((node, nodeIndex) => { counts[`SK${nodeIndex}`] = node.effects?.length ?? 0; });
    return counts;
}

/**
 * Fix every effect's slot address. The returned table is the only input the
 * slot-reading passes accept; its `resonators` are the same objects, still
 * editable field by field, but no longer in count.
 *
 * @typedef {{ resonators: Array<object>, slotCountsById: Map<number, object> }} FrozenEffectTable
 * @returns {FrozenEffectTable}
 */
export function freezeEffectSlots(resonators) {
    const table = Object.freeze({
        resonators,
        slotCountsById: new Map(resonators.map(resonator => [resonator.id, slotCounts(resonator)])),
    });
    frozenTables.add(table);
    return table;
}

/** Throws unless `table` came from `freezeEffectSlots`. */
export function requireFrozenTable(table, reader) {
    if (!frozenTables.has(table)) {
        throw new Error(`${reader} reads effect-slot keys and accepts only a FrozenEffectTable (freezeEffectSlots)`);
    }
}

/** Throws, naming the resonator and the slot, when any node's effect count moved after the freeze. */
export function assertSlotsUnchanged(table) {
    requireFrozenTable(table, 'assertSlotsUnchanged');
    for (const resonator of table.resonators) {
        const frozen = table.slotCountsById.get(resonator.id) ?? {};
        const now = slotCounts(resonator);
        for (const node of new Set([...Object.keys(frozen), ...Object.keys(now)])) {
            if (frozen[node] === now[node]) continue;
            throw new Error(`Effect count changed after the freeze: ${resonator.name ?? '?'} (${resonator.id}) ${node}: `
                + `${frozen[node] ?? 'absent'} -> ${now[node] ?? 'absent'}. Remove an effect by tombstoning it; `
                + 'add one only in the count-changing phase (tools/preprocess/effect-phases.mjs).');
        }
    }
}
