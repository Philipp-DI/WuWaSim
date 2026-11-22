/**
 * Census of the skillRow timing route (#78): every entry's source row must be
 * of its key's skill type, or sit on the explained list below.
 *
 *   node tests/skill-row-genre.test.mjs
 *
 * The skillRow route (tools/extract/map-timings.mjs) recovers a DT_SkillInfo
 * row by id prefix; a coincidental prefix gave Qiuyuan's Liberation his
 * hold-Skill landing row. A row's `SkillGenre` (`sourceSkillGenre`) is the
 * INPUT that casts it, not the mechanic (CLAUDE.md, "`SkillGenre` is a THIRD
 * enum"), so it legitimately differs on forte, mid-air and dodge-counter keys.
 * Each such entry is listed with its reason; a new mismatch fails until it is
 * explained, and a listed entry that stops mismatching fails until removed.
 */
import { readFileSync } from 'node:fs';

const load = path => JSON.parse(readFileSync(new URL(`../data/${path}`, import.meta.url), 'utf8'));
const actionable = load('actionable-times.json').actionableTimes;
const autoSkillMap = load('wuwa-data.json').autoSkillMap;

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

/** Genres whose category IS a mechanical skillType. */
const TYPE_OF_GENRE = { basic: 'basic', heavy: 'heavy', skill: 'skill', liberation: 'liberation', intro: 'intro', outro: 'outro' };

// The genre is the input that casts the move; the key is the move's mechanic.
// Row and key name the same move (row name in parentheses).
const INPUT_LABEL = 'SkillGenre labels the input, not the mechanic (CLAUDE.md, "`SkillGenre` is a THIRD enum"); the row name is the key\'s move';
// The dataset types a dodge counter as a basic attack; the game files it under genre 5.
const DODGE_COUNTER = 'genre 5 is the dodge-counter input; the dataset types dodge counters as basic; the row name is the key\'s move';
// No bullet evidence, and the row's label does not name the key's move.
const UNVERIFIED = 'UNDETERMINED (#78 census): id-prefix consistent, but no bullet fires the key from the row\'s montage and the row\'s label names another move';

const EXCEPTIONS = {
    '1108.forte_basic_iai': INPUT_LABEL + ' (绯雪神刀-地面居合攻击, ground iai)',
    '1209.forte_heavy_syntony_field': INPUT_LABEL + ' (核心重击切空中, core heavy attack)',
    '1302.forte_heavy_judgment_strike_damage': INPUT_LABEL + ' (小技能1段, skill stage 1 that casts Judgment Strike)',
    '1403.forte_heavy_mist_bullet': INPUT_LABEL + ' (技能-长按-本体, hold skill)',
    '1407.midair_mid_air_attack_1': INPUT_LABEL + ' (夏空-空中普攻1, mid-air basic 1)',
    '1407.midair_mid_air_attack_2': INPUT_LABEL + ' (夏空-空中普攻2, mid-air basic 2)',
    '1412.forte_heavy_runic_chain_whip': INPUT_LABEL + ' (强化重击, enhanced heavy)',
    '1412.forte_heavy_runic_soliskin': INPUT_LABEL + ' (强化重击, enhanced heavy)',
    '1413.midair_stringblade_1': INPUT_LABEL + ' (空中下落攻击, plunging attack)',
    '1413.midair_stringblade_2': INPUT_LABEL + ' (空中下落攻击, plunging attack)',
    '1413.midair_stringblade_3': INPUT_LABEL + ' (空中下落攻击, plunging attack)',
    '1413.forte_basic_ephemeral_transcendence_1': INPUT_LABEL + ' (强化普攻1, enhanced basic 1)',
    '1413.forte_basic_ephemeral_transcendence_2': INPUT_LABEL + ' (强化普攻2, enhanced basic 2)',
    '1413.forte_basic_ephemeral_transcendence_3': INPUT_LABEL + ' (强化普攻3, enhanced basic 3)',
    '1413.forte_basic_ephemeral_transcendence_4': INPUT_LABEL + ' (强化普攻4, enhanced basic 4)',
    '1413.forte_heavy_heaven_s_reckoning_ephemeral_transcendence': INPUT_LABEL + ' (重击2, heavy 2; its 11-digit ids are 14130100 + hit index)',
    '1508.forte_heavy_sawring_blitz_3_falltone': INPUT_LABEL + ' (电锯第3段普攻-开车跳劈, chainsaw stage 3)',
    '1610.midair_azure_sword_stance': INPUT_LABEL + ' (【下落攻击】硬剑-下落攻击, plunging attack)',
    '1306.basic_dodge_counter_thunderoar_backstep': DODGE_COUNTER + ' (地面闪反-S2)',
    '1407.basic_dodge_counter': DODGE_COUNTER + ' (夏空-闪避反击)',
    '1202.heavy': UNVERIFIED + ' (120207 技能-移动射击强化退出, reached by the de-zero-pad fallback; damage Type 1 is heavy)',
    '1202.heavy_full_charge_heavy_attack': UNVERIFIED + ' (120207 技能-移动射击强化退出, as 1202.heavy)',
    '1412.forte_heavy_runic_outburst': UNVERIFIED + ' (1412202 强化重击; its damage is fired from AM_Attack03, rows 1412003/14120031)',
    '1413.basic_dodge_counter_stringblade': UNVERIFIED + ' (14130120 御剑跳跃冲刺, stance; the dodge-counter rows are 14130130/14130131)',
    '1413.forte_heavy_dodge_counter_ephemeral_transcendence': UNVERIFIED + ' (14130120 御剑跳跃冲刺, as above)',
    '1413.basic_stringblade_1': 'WRONG ROW, known: longest-prefix tie picks 14130100 重击2 over 1413010 普攻1 ' +
        '(draft issue "Qingxiao basic_stringblade_1 takes her Heavy Attack 2 timing", ' +
        'docs/history/2026-11-22-qiuyuan-liberation-timing.md)',
};

const mismatches = new Set();
for (const [rid, keys] of Object.entries(actionable))
    for (const [key, entry] of Object.entries(keys)) {
        if (entry.route !== 'skillRow') continue;
        const keyType = autoSkillMap[rid]?.[key]?.skillType;
        assert(`${rid}.${key}: skillRow entry carries sourceSkillGenre`, typeof entry.sourceSkillGenre === 'string');
        if (TYPE_OF_GENRE[entry.sourceSkillGenre] === keyType) continue;
        mismatches.add(`${rid}.${key}`);
        assert(`${rid}.${key}: row ${entry.sourceSkillId} (${entry.sourceSkillGenre}) vs key type ${keyType} is explained`,
            Boolean(EXCEPTIONS[`${rid}.${key}`]));
    }
for (const listed of Object.keys(EXCEPTIONS))
    assert(`exception ${listed} still describes a skillRow genre mismatch`, mismatches.has(listed));

assert('Qiuyuan liberation is not on the skillRow route', actionable['1411']?.liberation?.route !== 'skillRow');

console.log(`skill-row-genre: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
