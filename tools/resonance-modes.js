/**
 * Curated Resonance Mode table (docs/history/archive/RESONANCE-MODE-SPEC.md §2).
 *
 * Resonance Modes are a BUILD-LEVEL choice that gates which effects resolve
 * (distinct from the P10 rotation state timeline). The dataset carries no
 * structured mode field — mode names live only in skill/effect description
 * text — so this table is hand-authored and data-integrity-tested against the
 * dataset (every name here must appear in that resonator's text).
 *
 * Each listed resonator has exactly two modes. The first listed mode is the
 * default on build creation, so the sim is meaningful immediately.
 *
 * Used at preprocess time only: `preprocess.mjs` projects `resonanceModes`
 * (with normalized keys) onto these resonators and tags their mode-gated
 * effects, so all runtime consumers read from the dataset, not this table.
 */

export const RESONANCE_MODES = Object.freeze({
    1210: ['Tune Rupture', 'Fusion Burst'],   // Aemeath
    1509: ['Tune Rupture', 'Tune Strain'],    // Lynae
    1211: ['Fusion Burst', 'Tune Strain'],    // Denia
    1109: ['Glacio Chafe', 'Echo'],           // Lucilla (RESONANCE-MODE-SPEC spells it "Luciall")
    // Hsin: the game lists Unison first, but Unison's payoffs (Unison Response,
    // Unison Boon) are not modelled, so Electro Flare is the default that simulates.
    1311: ['Electro Flare', 'Unison'],
    // Anna: the game lists Tune Concord first, but its response is not modelled (#164),
    // so Tune Rupture is the default that simulates.
    1213: ['Tune Rupture', 'Tune Concord'],
});

/**
 * Which Resonance Mode each of the game's two shared mode tags stands for, per
 * resonator. The tables gate a mode branch on the HOLDER's source tag, one of
 * `角色.Common.6b6d870a.8b3e624b` (granted by buff 1001009001) and
 * `…2ad9d3e9` (1001009002); the tag names are hashed in the client, and the
 * pairing is not one order (Denia's Tune Strain and Hsin's Electro Flare are
 * both 2ad9d3e9), so it is recorded per resonator. `BuffAction` spells the same two
 * tags unhashed, 模式1 and 模式2 (Denia's and Hsin's rows carry both forms). Witness: each mode's Outro
 * sentence states exactly the value and duration of the row its tag gates
 * (tests/outro-buffs.test.mjs). Only Outros with a mode-gated GRANT are listed.
 */
export const RESONANCE_MODE_TAGS = Object.freeze({
    1109: {   // Lucilla: 50% Echo Skill DMG for 14s (Echo); a tag of her own, not the shared pair
        '角色.R2T1LuoselaMd10011.双模态.声骸': 'Echo',
    },
    1211: {   // Denia: the Fusion Burst branch spawns a bullet, the Tune Strain one grants 15%
        '角色.Common.6b6d870a.8b3e624b': 'Fusion Burst',
        '角色.Common.6b6d870a.2ad9d3e9': 'Tune Strain',
        '角色.Common.双模式.模式1': 'Fusion Burst',
        '角色.Common.双模式.模式2': 'Tune Strain',
    },
    1311: {   // Hsin: 20% All DMG for 30s (Unison), 20% Electro DMG for 20s (Electro Flare)
        '角色.Common.6b6d870a.8b3e624b': 'Unison',
        '角色.Common.6b6d870a.2ad9d3e9': 'Electro Flare',
        '角色.Common.双模式.模式1': 'Unison',
        '角色.Common.双模式.模式2': 'Electro Flare',
    },
    1213: {   // Anna: 15% All + 25% Basic Attack DMG for 16s (Tune Concord), 15% All (Tune Rupture)
        '角色.Common.双模式.模式1': 'Tune Concord',
        '角色.Common.双模式.模式2': 'Tune Rupture',
    },
});

/** Normalize a mode display name to a stable key ("Tune Rupture" → "tune_rupture"). */
export const modeKey = (name) =>
    String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/**
 * Mode pair for a resonator, as { key, name } objects (empty array if none).
 * @param {number|string} resonatorId
 */
export function modesForResonator(resonatorId) {
    const pair = RESONANCE_MODES[Number(resonatorId)];
    return pair ? pair.map(name => ({ key: modeKey(name), name })) : [];
}
