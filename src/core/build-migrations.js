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

/**
 * Generated skill keys that repeated their skill type (#73). The generator no
 * longer emits any "from" key, and the map is the same for every resonator
 * (one row name always yields one key), so it needs no resonator id. 108 keys
 * across 45 resonators.
 */
export const SKILL_KEY_RENAMES = Object.freeze({
    basic_basic_attack_1: 'basic_1',
    basic_basic_attack_2: 'basic_2',
    basic_basic_attack_3: 'basic_3',
    basic_basic_attack_3_commendable: 'basic_3_commendable',
    basic_basic_attack_3_unremarkable: 'basic_3_unremarkable',
    basic_basic_attack_4: 'basic_4',
    basic_basic_attack_5: 'basic_5',
    forte_basic_basic_attack_1: 'forte_basic_1',
    forte_basic_basic_attack_2: 'forte_basic_2',
    forte_basic_basic_attack_3: 'forte_basic_3',
    forte_basic_basic_attack_4: 'forte_basic_4',
    forte_basic_basic_attack_5: 'forte_basic_5',
    forte_heavy_heavy_attack: 'forte_heavy',
    forte_heavy_heavy_attack_starflash: 'forte_heavy_starflash',
    forte_heavy_heavy_attack_starflower_blooms_damage: 'forte_heavy_starflower_blooms_damage',
    forte_heavy_heavy_slash_dawning: 'forte_heavy_slash_dawning',
    forte_heavy_heavy_slash_daybreak: 'forte_heavy_slash_daybreak',
    forte_heavy_heavy_slash_lightsmash: 'forte_heavy_slash_lightsmash',
    forte_heavy_heavy_slash_nightfall: 'forte_heavy_slash_nightfall',
    heavy_heavy_attack: 'heavy',
    heavy_heavy_attack_1: 'heavy_1',
    heavy_heavy_attack_2: 'heavy_2',
    heavy_heavy_attack_dmg_reduction: 'heavy_dmg_reduction',
    heavy_heavy_attack_frostfall: 'heavy_frostfall',
    heavy_heavy_attack_steelclash: 'heavy_steelclash',
    intro_intro_skill_answering_form_dmg_in_resonance_mode_electro_flare: 'intro_answering_form_dmg_in_resonance_mode_electro_flare',
    intro_intro_skill_answering_form_dmg_in_resonance_mode_unison: 'intro_answering_form_dmg_in_resonance_mode_unison',
    intro_intro_skill_answering_form_manifold_unison: 'intro_answering_form_manifold_unison',
    intro_intro_skill_furled_canopy_flash_rift: 'intro_furled_canopy_flash_rift',
    intro_intro_skill_furled_canopy_sealed_delusion_unison: 'intro_furled_canopy_sealed_delusion_unison',
    intro_intro_skill_hellflare_overload: 'intro_hellflare_overload',
    intro_intro_skill_illumining_form_dmg_in_resonance_mode_electro_flare: 'intro_illumining_form_dmg_in_resonance_mode_electro_flare',
    intro_intro_skill_illumining_form_dmg_in_resonance_mode_unison: 'intro_illumining_form_dmg_in_resonance_mode_unison',
    intro_intro_skill_illumining_form_manifold_unison: 'intro_illumining_form_manifold_unison',
    intro_intro_skill_outdated_hallucination: 'intro_outdated_hallucination',
    intro_intro_skill_unfurled_canopy_thunder_rending: 'intro_unfurled_canopy_thunder_rending',
    intro_intro_skill_unfurled_canopy_whirling_thunder_unison: 'intro_unfurled_canopy_whirling_thunder_unison',
    outro_outro_skill: 'outro',
    skill_skill_damage: 'skill_damage',
});

/** The current key for a saved rotation step. */
export function migrateSkillKey(key) {
    return SKILL_KEY_RENAMES[key] ?? key;
}
