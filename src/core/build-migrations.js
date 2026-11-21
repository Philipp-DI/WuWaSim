/**
 * One-time key migrations for saved builds (roadmap step 4, #102).
 *
 * Each map sends a key that no longer addresses anything to the key that now
 * addresses the same thing. Every "from" key is dead in the current dataset,
 * so a migration applied twice changes nothing, with no version stamp needed
 * (share codes carry none). `tests/build-migrations.test.mjs` guards that.
 */

/**
 * Effect-slot keys moved when the override suppressions became tombstones: a
 * suppressed effect used to be removed, renumbering every later slot of its
 * node, and now keeps its slot. The "from" keys are those tombstones.
 */
export const EFFECT_SLOT_MOVES = Object.freeze({
    1108: Object.freeze({ 'IH0.0': 'IH0.3' }),   // Hiyuki: IH0.0–0.2 suppressed
    1210: Object.freeze({ 'IH1.1': 'IH1.2' }),   // Aemeath: IH1.1 and IH1.3 suppressed
});

/** The current key for a saved `effectStacks` key of this resonator. */
export function migrateEffectSlotKey(resonatorId, key) {
    return EFFECT_SLOT_MOVES[resonatorId]?.[key] ?? key;
}
