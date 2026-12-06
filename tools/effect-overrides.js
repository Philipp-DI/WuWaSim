/**
 * Surgical per-effect override application (docs/history/archive/PRE-P12-DATA-QUALITY.md §3).
 *
 * Pure + testable: takes the frozen effect table (tools/preprocess/effect-freeze.mjs)
 * and an overrides map (`overrides.<resonatorId>.<slotKey>`) and mutates the
 * effects in place — surgical field merge or `suppress`. Used by
 * tools/preprocess.mjs after the freeze; imported by
 * tests/effect-overrides.test.mjs to exercise the mechanism on fixtures.
 *
 * slotKey: 'S<level>.<index>' (chain), 'IH<node>.<index>' (inherent) or
 * 'SK<node>.<index>' (skill node: an effect stated inside a Skill / Forte /
 * Liberation node).
 */
import { requireFrozenTable } from './preprocess/effect-freeze.mjs';

/**
 * A suppressed effect's stand-in. It keeps the slot so no later key renumbers,
 * and carries no stat, so every reader skips it (`effect.tombstone`).
 */
export const TOMBSTONE = Object.freeze({ tombstone: true });

/** Resolve a slot key to { effects, index } — the owning effects array + position — or null. */
export function effectSlot(resonator, key) {
    let match = /^S(\d+)\.(\d+)$/.exec(key);
    if (match) {
        const node = (resonator.resonanceChain ?? []).find(chainNode => chainNode.level === Number(match[1]));
        return node ? { effects: (node.effects ??= []), index: Number(match[2]) } : null;
    }
    match = /^IH(\d+)\.(\d+)$/.exec(key);
    if (match) {
        const node = (resonator.inherentSkills ?? [])[Number(match[1])];
        return node ? { effects: (node.effects ??= []), index: Number(match[2]) } : null;
    }
    match = /^SK(\d+)\.(\d+)$/.exec(key);
    if (match) {
        const node = (resonator.skillNodeEffects ?? [])[Number(match[1])];
        return node ? { effects: (node.effects ??= []), index: Number(match[2]) } : null;
    }
    return null;
}

/**
 * Apply overrides in place. Returns counts { patched, suppressed, bad }.
 * A suppressed effect becomes a TOMBSTONE in its slot, never a removal. A key
 * past the node's last effect is `bad`: adding one would change the count after
 * the freeze, so a missed effect belongs in the count-changing phase instead.
 *
 * @param {import('./preprocess/effect-freeze.mjs').FrozenEffectTable} frozen
 * @param {Object<string, Object<string, object>>} overrides
 */
export function applyEffectOverrides(frozen, overrides = {}) {
    requireFrozenTable(frozen, 'applyEffectOverrides');
    const stats = { patched: 0, suppressed: 0, bad: 0 };
    for (const [resonatorId, byKey] of Object.entries(overrides)) {
        const resonator = frozen.resonators.find(entry => String(entry.id) === String(resonatorId));
        if (!resonator) { stats.bad++; continue; }
        for (const [key, patch] of Object.entries(byKey)) {
            const slot = effectSlot(resonator, key);
            const existing = slot?.effects[slot.index];
            if (!existing || existing.tombstone) { stats.bad++; continue; }
            const { suppress, ...fields } = patch;
            if (suppress) {
                slot.effects[slot.index] = { ...TOMBSTONE };
                stats.suppressed++;
            } else {
                Object.assign(existing, fields);
                stats.patched++;
            }
        }
    }
    return stats;
}
