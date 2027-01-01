/**
 * Outro grants come from the game's buff tables (roadmap step 15, #113), and the
 * game's own Outro text is the independent witness for each pin.
 *
 *   node tests/outro-buffs.test.mjs
 *
 * `data/outro-buffs.json` (tools/extract/extract_outro_buffs.py) follows the #97
 * join: DT_SkillInfo Outro row -> SkillGA -> buff ids passed to a buff-add call
 * (or SkillStartBuff) -> db_buff. `tools/preprocess/outro-buffs.mjs` turns it into
 * `resonators[*].outroBuffs`. The text is read here only to CHECK the numbers;
 * nothing in the pipeline reads it.
 *
 * The seven own-range Outros (Youhu, Jinhsi, Augusta, Ciaccona, Cartethyia, Iuno,
 * Phoebe) rest on a single source (#97), so these pins are their verification.
 * The #89 cases are the regex's three misreads.
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { foldExternalGrants } from '../src/core/buffs/external-buffs.js';
import { RESONANCE_MODE_TAGS } from '../tools/resonance-modes.js';

const here = dirname(fileURLToPath(import.meta.url));
const read = (path) => JSON.parse(readFileSync(resolve(here, '..', path), 'utf8'));
const extracted = read('data/outro-buffs.json');
const dataset = read('data/wuwa-data.json');

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

const near = (actual, expected) => Math.abs(actual - expected) < 1e-9;
const percent = (text) => parseFloat(text) / 100;
const resonatorOf = (id) => dataset.resonators.find(resonator => resonator.id === id);
const grantsOf = (id) => extracted.resonators[String(id)]?.grants ?? [];
const grantOf = (id, buffId) => grantsOf(id).find(grant => grant.buffId === buffId);

/** The Outro node's text and params, as the game ships them (nanoka). */
function outroText(id) {
    const character = read(`data/extracted-nanoka/characters/${id}.json`);
    const skill = Object.values(character.skill_trees).map(node => node.skill ?? {})
        .find(one => one.type === 'Outro Skill');
    const params = skill.param ?? [];
    const desc = (skill.desc ?? '').replace(/<[^>]+>/g, '')
        .replace(/\{(\d+)\}/g, (_match, index) => params[Number(index)] ?? '');
    return { desc, params };
}

// ── Outro heals, against the game text (#96) ─────────────────────────────────
{
    const ticksOf = (id) => resonatorOf(id).outroHealTicks ?? [];
    const seconds = (id, pattern) => outroText(id).desc.match(pattern).slice(1).map(Number);
    const [period, duration] = seconds(1103, /every (\d+)s for (\d+)s/);
    assert('Baizhi heals every 3 s, up to her 30 s', ticksOf(1103).every((tick, index) => tick === period * (index + 1))
        && ticksOf(1103).at(-1) === duration - period);
    const [bulingSeconds] = seconds(1307, /per second for (\d+)s/);
    assert('Buling heals once per second for 16 s', ticksOf(1307).length === bulingSeconds && ticksOf(1307).at(-1) === bulingSeconds);
    const [verinaSeconds] = seconds(1503, /per second for (\d+)s/);
    assert('Verina heals 6 times, from the swap on', ticksOf(1503).length === verinaSeconds && ticksOf(1503)[0] === 0);

    // Suisui's Plume Steps (#175): one per Floral Epistle threshold the text names,
    // while the Landscape her Liberation deploys is up.
    const suisui = resonatorOf(1110);
    const floors = [...outroText(1110).desc.matchAll(/At least (\d+) Floral Epistle/g)].map(match => Number(match[1]));
    assert('Suisui heals every 6 s, once per Plume Step', JSON.stringify(ticksOf(1110)) === '[6,12,18]');
    assert('her Plume Steps need the text\'s Floral Epistle', floors.length === 3
        && suisui.outroHealGate?.channel === 2 && JSON.stringify(suisui.outroHealGate.floors) === JSON.stringify(floors));
    assert('Floral Epistle comes from her Drizzle hits, never from Zephyr', dataset.autoSkillMap['1110']
        .forte_basic_drizzle_stance_1.hitEnergy?.reduce((sum, hit) => sum + (hit?.[2] ?? 0), 0) === 84
        && !dataset.autoSkillMap['1110'].basic_zephyr_stance_1.hitEnergy?.some(hit => hit?.[2]));
    assert('no other Outro heal is gated', dataset.resonators.every(one => one.id === 1110 || !one.outroHealGate));
}

// ── The seven own-range Outros, against the game text ────────────────────────
{
    // Youhu: "Coordinated Attack DMG Amplified by [100%] for [28]s". The row
    // scopes it with requirement 17 (DamageSubTypes, IncludeType 0, SubType 0)
    // and NO requirement 12: there is no DamageTypes tag for #116 to map.
    const youhu = outroText(1106);
    const grant = grantOf(1106, 1106200101);
    assert('Youhu: 1106200101 is the 100% amplify of the text', grant?.kind === 'amplify'
        && near(grant.value, percent(youhu.params[0])));
    assert('Youhu: lasts the text\'s 28s', grant?.durationSeconds === Number(youhu.params[1]));
    assert('Youhu: scoped by DamageSubTypes [0], with no DamageTypes requirement',
        JSON.stringify(grant?.scope) === '{"damageSubTypes":{"includeType":0,"subTypes":[0]}}');
    const resonator = resonatorOf(1106);
    assert('Youhu: the scope stays refused (no Coordinated Attack category, #116)',
        !resonator.outroBuffs && resonator.outroBuffRefusals?.length === 1
        && resonator.outroBuffRefusals[0].reason === 'outroScopeUnmapped'
        && resonator.outroBuffRefusals[0].buffId === 1106200101);

    // Jinhsi: the text grants no amplify (Incandescence gain), and the reached
    // rows are a tag buff, a team share of it and a bullet.
    const jinhsi = extracted.resonators['1304'];
    assert('Jinhsi: seeded from her own-range 1304710001', jinhsi.seeds.includes(1304710001));
    assert('Jinhsi: no grant, and the text states none', jinhsi.grants.length === 0
        && !/Amplif/i.test(outroText(1304).desc));
    assert('Jinhsi: the dataset says why', resonatorOf(1304).outroBuffReason === 'outroGrantsNone');

    // Augusta: "Gain [15%] DMG Amplification for all Attributes" for [14]s.
    const augusta = outroText(1306);
    const augustaGrant = grantOf(1306, 1306004030);
    assert('Augusta: 15% unscoped for 14s', augustaGrant && near(augustaGrant.value, percent(augusta.params[1]))
        && augustaGrant.durationSeconds === Number(augusta.params[0])
        && Object.keys(augustaGrant.scope).length === 0);
    assert('Augusta: credited as All DMG', JSON.stringify(resonatorOf(1306).outroBuffs)
        === JSON.stringify([{ scope: { type: 'element', elementId: null }, value: 0.15, duration: 14 }]));

    // Ciaccona: "Aero Erosion DMG … is Amplified by [100%] for [30]s" — an
    // enemy-side amplify on SubType 1001, held by a 30s formation aura.
    const ciaccona = outroText(1407);
    const ciacconaGrant = grantOf(1407, 1407000113);
    assert('Ciaccona: 100% on the Aero Erosion sub-type, on the target',
        ciacconaGrant?.kind === 'targetAmplify' && near(ciacconaGrant.value, percent(ciaccona.params[0]))
        && JSON.stringify(ciacconaGrant.scope.damageSubTypes?.subTypes) === '[1001]');
    assert('Ciaccona: reached through the formation aura 1407000111',
        ciacconaGrant?.routes[0].path.includes(1407000111));
    assert('Ciaccona: refused (a status\'s own damage is no hit of the incoming member)',
        !resonatorOf(1407).outroBuffs
        && resonatorOf(1407).outroBuffRefusals.every(refusal => refusal.reason === 'outroScopeUnmapped'));

    // Cartethyia: "Aero DMG … to targets with Negative Statuses is Amplified by
    // 17.5% for 20s" (her text carries the numbers literally, no params).
    const cartethyia = outroText(1409).desc;
    const cartethyiaGrant = grantOf(1409, 1409401094);
    assert('Cartethyia\'s text states 17.5% for 20s', /17\.5%/.test(cartethyia) && /20s/.test(cartethyia));
    assert('Cartethyia: Aero 17.5% for 20s', cartethyiaGrant && near(cartethyiaGrant.value, 0.175)
        && JSON.stringify(cartethyiaGrant.scope) === '{"elementTypes":[4]}' && cartethyiaGrant.durationSeconds === 20);
    assert('Cartethyia: gated on the six negative statuses on the target',
        cartethyiaGrant?.gates?.[0]?.kind === 'targetTags' && cartethyiaGrant.gates[0].tags.length === 6);
    assert('Cartethyia: credited as Aero', JSON.stringify({ ...resonatorOf(1409).outroBuffs?.[0], enemyStatusGate: undefined })
        === JSON.stringify({ scope: { type: 'element', elementId: 4 }, value: 0.175, duration: 20,
            teamWide: true, excludesGiver: true }) && resonatorOf(1409).outroBuffs.length === 1);

    // Iuno: "The incoming Resonator gains [50%] Heavy Attack DMG Amplification for [14]s".
    const iuno = outroText(1410);
    const iunoGrant = grantOf(1410, 1410100023);
    assert('Iuno: Heavy 50% for 14s', iunoGrant && near(iunoGrant.value, percent(iuno.params[1]))
        && iunoGrant.durationSeconds === Number(iuno.params[2])
        && JSON.stringify(iunoGrant.scope) === '{"damageTypes":[1]}');
    assert('Iuno: credited as heavy', resonatorOf(1410).outroBuffs?.[0]?.scope?.skillType === 'heavy');

    // Phoebe: "granting [100%] Spectro Frazzle DMG Amplification" — SubType 1005.
    const phoebe = outroText(1506);
    const phoebeGrant = grantOf(1506, 1506000113);
    assert('Phoebe: 100% on the Spectro Frazzle sub-type, on the target',
        phoebeGrant?.kind === 'targetAmplify' && near(phoebeGrant.value, percent(phoebe.params[3]))
        && JSON.stringify(phoebeGrant.scope.damageSubTypes?.subTypes) === '[1005]');
    assert('Phoebe: nothing credited to the incoming member', !resonatorOf(1506).outroBuffs);
}

// ── Which grants keep paying a holder who is off the field (#147) ────────────
{
    const paysOffField = (id) => (resonatorOf(id).outroBuffs ?? []).map(buff => buff.paysOffField === true);
    assert('Verina\'s and Baizhi\'s grants stay with a holder who leaves the field', paysOffField(1503).every(Boolean) && paysOffField(1103).every(Boolean));
    assert('Cartethyia\'s is paused off the field, so it pays nothing there',
        grantOf(1409, 1409401094).activeOnlyWithTags?.length === 1 && !paysOffField(1409)[0]);
    assert('no grant that ends off the field pays there', dataset.resonators.every(({ id, outroBuffs }) => (outroBuffs ?? []).every((buff) =>
        !buff.paysOffField || !grantsOf(id).some(grant => grant.keptOnlyWithTags && grant.value === buff.value && grant.durationSeconds === buff.duration))));
}

// ── #89: the regex's three misreads ──────────────────────────────────────────
{
    for (const [id, element] of [[1206, 2], [1607, 6]]) {
        const { params } = outroText(id);
        const buffs = resonatorOf(id).outroBuffs;
        const name = resonatorOf(id).name;
        assert(`${name}: both grants, ${params[0]} element + ${params[1]} Resonance Skill for ${params[2]}s`,
            buffs?.length === 2
            && buffs.some(buff => buff.scope.elementId === element && near(buff.value, percent(params[0])))
            && buffs.some(buff => buff.scope.skillType === 'skill' && near(buff.value, percent(params[1])))
            && buffs.every(buff => buff.duration === Number(params[2])));
    }
    // The amplify's duration, not the heal's.
    const durationCases = [[1103, 4], [1503, 3], [1307, 3]];   // [id, index of the amplify's duration param]
    for (const [id, index] of durationCases) {
        const { params } = outroText(id);
        const buffs = resonatorOf(id).outroBuffs;
        assert(`${resonatorOf(id).name}: the amplify lasts ${params[index]}s`,
            buffs?.length === 1 && buffs[0].duration === Number(params[index]));
    }
    // Rebecca: "each stack granting [0.5%] Heavy Attack DMG Amplification, up to [35%]".
    const rebecca = outroText(1308);
    const heavy = resonatorOf(1308).outroBuffs?.find(buff => buff.scope.skillType === 'heavy');
    assert('Rebecca: the per-stack 0.5% with its stack cap',
        heavy && near(heavy.value, percent(rebecca.params[4])) && heavy.maxStacks === 70);
    assert('Rebecca: the cap is the text\'s 35%', heavy && near(heavy.value * heavy.maxStacks, percent(rebecca.params[5])));
}

// ── Coverage: every Outro has grants or a reason code ────────────────────────
{
    // 63 since 4.0: Anna (1213) and Lucielle (1513).
    assert('the dataset has 63 resonators', dataset.resonators.length === 63);
    for (const resonator of dataset.resonators) {
        const entry = extracted.resonators[String(resonator.id)];
        assert(`${resonator.name}: the extractor reached an Outro row`, entry?.skillRows?.length > 0);
        assert(`${resonator.name}: credited grants, refusals or a reason`,
            resonator.outroBuffs?.length > 0 || resonator.outroBuffRefusals?.length > 0
            || typeof resonator.outroBuffReason === 'string');
        for (const refusal of resonator.outroBuffRefusals ?? []) {
            assert(`${resonator.name}: refusal ${refusal.buffId} carries a reason`, typeof refusal.reason === 'string');
        }
        // Every credited grant is a row the walk actually reached for THIS role.
        const creditedValues = (resonator.outroBuffs ?? []).map(buff => buff.value);
        assert(`${resonator.name}: every credited value is one of its own reached grants`,
            creditedValues.every(value => (entry?.grants ?? []).some(grant => near(grant.value, value))));
    }
    // Unreached and ownerless rows are listed, and nobody reaches them.
    const reached = new Set(Object.values(extracted.resonators).flatMap(entry => entry.reached));
    // NN63 since 4.0: its cue id is Waybreaker's (7101), who is not playable here.
    const families = new Set(extracted.unreached.outroFamilyUnreached.map(id => Math.floor(id / 100)));
    assert('NN19 and NN63 are the families no Outro reaches', JSON.stringify([...families].sort()) === '[20022019,20022063]');
    for (const id of [2002205102, 2002205103, 2002205104, 2002205105, 2002205106]) {
        assert(`NN51 row ${id} (another resonator's cue) is unreached and uncredited`,
            extracted.unreached.outroRowUnreached.includes(id) && !reached.has(id));
    }
}

// ── Seeds: only buff ids passed to a buff-ADD call ───────────────────────────
{
    const hsin = extracted.resonators['1311'].skillRows[0].abilities[0];
    assert('Hsin: the RemoveBuffById literal 1311400010 does not seed the walk',
        hsin.otherBuffLiterals.includes(1311400010) && !extracted.resonators['1311'].seeds.includes(1311400010));
    assert('Sigrika: seeded from SkillStartBuff (her GA holds no id)',
        extracted.resonators['1412'].skillRows[0].startBuffs.includes(2002204312));
    // Calcharo's table keys its Outro rows with Yuanwu's prefix; the role is the table's.
    assert('Calcharo: his NN14 is his, keyed by his table', extracted.resonators['1301'].seeds.includes(2002201410)
        && !extracted.resonators['1303'].seeds.includes(2002201410));
}

// ── Mode tags: each mapped tag's row is the one its mode's sentence states ───
{
    for (const [id, tags] of Object.entries(RESONANCE_MODE_TAGS)) {
        const desc = outroText(Number(id)).desc.replace(/\[|\]/g, '');
        for (const [tag, mode] of Object.entries(tags)) {
            const gated = grantsOf(id).filter(grant => grant.kind === 'amplify'
                && (grant.keptOnlyWithGiverTags?.includes(tag)
                    || grant.routes.some(route => (route.sourceTags ?? []).includes(tag))));
            const start = desc.indexOf(`Resonance Mode - ${mode}`);
            const next = desc.indexOf('Resonance Mode - ', start + 1);
            const sentence = start < 0 ? '' : desc.slice(start, next < 0 ? undefined : next);
            assert(`${resonatorOf(Number(id)).name}: the text has a ${mode} branch`, start >= 0);
            for (const grant of gated) {
                assert(`${resonatorOf(Number(id)).name} ${mode}: ${grant.value * 100}% for ${grant.durationSeconds}s is in its sentence`,
                    sentence.includes(`${+(grant.value * 100).toFixed(4)}%`) && sentence.includes(`${grant.durationSeconds}s`));
            }
        }
    }
    const denia = resonatorOf(1211).outroBuffs;
    assert('Denia: the 15% is the Tune Strain branch\'s', denia?.length === 1 && denia[0].mode === 'tune_strain');
    const hsin = resonatorOf(1311).outroBuffs;
    assert('Hsin: Electro 20% is Electro Flare\'s, All 20% is Unison\'s',
        hsin?.some(buff => buff.mode === 'electro_flare' && buff.scope.elementId === 3)
        && hsin?.some(buff => buff.mode === 'unison' && buff.scope.elementId === null));
    // Anna's branches carry no source tag: each row ends when its GIVER lacks the
    // mode tag (BuffAction 3), so ungated the incoming member got both modes' grants.
    const anna = resonatorOf(1213).outroBuffs;
    const paid = (mode) => anna.filter(buff => buff.mode === mode).map(buff => [buff.scope.skillType ?? 'all', buff.value]);
    assert('Anna: Tune Concord pays 25% Basic Attack and 15% All, Tune Rupture 15% All, neither both',
        anna.length === 3 && JSON.stringify(paid('tune_concord')) === '[["basic",0.25],["all",0.15]]'
        && JSON.stringify(paid('tune_rupture')) === '[["all",0.15]]');
    // Lucilla's tag is her own, not one of the shared pair (maintainer, 2026-12-28).
    const lucilla = resonatorOf(1109).outroBuffs;
    assert('Lucilla: the 50% Echo Skill amplify is Echo mode\'s only',
        lucilla?.length === 1 && lucilla[0].mode === 'echo' && lucilla[0].value === 0.5);
    // A giver tag with no mapped mode would be credited in every mode.
    const ungated = Object.entries(extracted.resonators).flatMap(([id, entry]) => entry.grants
        .flatMap(grant => (grant.keptOnlyWithGiverTags ?? []).filter(tag => !RESONANCE_MODE_TAGS[id]?.[tag])
            .map(() => `${id}:${grant.buffId}`)));
    assert(`every giver tag an Outro states is mapped to a mode (unmapped: ${ungated.join() || 'none'})`, ungated.length === 0);
}

// ── Recipients (#91): FormationPolicy 1 shares a grant with the whole team ───
// The text is the witness: "Resonators in the team" for the whole team, "other
// than X" / "except X" / "other Resonators" where the giver's own tag drops her
// copy, and Rebecca's "incoming Resonator" whose copy ends on swap-out.
{
    const credited = (id) => resonatorOf(id).outroBuffs ?? [];
    // Only the sentence granting the amplify: Lucielle's Outro says "other than
    // Lucielle" about Moby Jr.'s Aid.
    const amplifySentences = (id) => outroText(id).desc.split(/(?<=\.)\s/).filter(one => /Amplif/i.test(one)).join(' ');
    const excludesGiverInText = (id) => /other than|except|other Resonators/.test(amplifySentences(id));
    // Zani (1507) shares hers too, but it is refused (#126, below).
    const teamGivers = [1110, 1209, 1307, 1503, 1505, 1512, 1210, 1108, 1311, 1409, 1513];
    for (const id of teamGivers) {
        const name = resonatorOf(id).name;
        const team = credited(id).filter(buff => buff.teamWide);
        assert(`${name}: the Outro's amplify reaches the whole team`, team.length > 0);
        assert(`${name}: the giver's own copy is ${excludesGiverInText(id) ? 'dropped' : 'kept'}, as the text says`,
            team.every(buff => !!buff.excludesGiver === excludesGiverInText(id)));
    }
    assert('Rebecca: her grants reach the incoming member only (the copy ends when its holder leaves the field)',
        credited(1308).length === 2 && credited(1308).every(buff => !buff.teamWide));
    const teamWideIds = dataset.resonators.filter(resonator => (resonator.outroBuffs ?? []).some(buff => buff.teamWide))
        .map(resonator => resonator.id).sort();
    assert(`only those ${teamGivers.length} Outros grant the team (got ${teamWideIds.join(', ')})`,
        JSON.stringify(teamWideIds) === JSON.stringify([...teamGivers].sort()));
    assert('a policy-0 grant stays the incoming member\'s (Sanhua, Baizhi)',
        [1102, 1103].every(id => credited(id).length > 0 && credited(id).every(buff => !buff.teamWide)));
}

// ── #126: a grant gated on the enemy's state or on an inflict carries the gate ─
// The text is the witness for each condition; the data names the statuses.
{
    const credited = (id) => resonatorOf(id).outroBuffs ?? [];
    const refused = (id) => resonatorOf(id).outroBuffRefusals ?? [];
    const SIX = ['aero_erosion', 'electro_flare', 'fusion_burst', 'glacio_chafe', 'havoc_bane', 'spectro_frazzle'];
    const sorted = (list) => JSON.stringify([...(list ?? [])].sort());

    // Hiyuki: "… Glacio DMG dealt to targets with Glacio Chafe …" — stack gate on 10011000.
    assert('Hiyuki\'s text names Glacio Chafe', /Glacio Chafe/.test(outroText(1108).desc));
    assert('Hiyuki: her 20% Glacio needs Glacio Chafe on the target',
        credited(1108).length === 1 && sorted(credited(1108)[0].enemyStatusGate) === '["glacio_chafe"]'
        && !credited(1108)[0].inflictGate);
    // Cartethyia: "to targets with Negative Statuses" — the six status tags.
    assert('Cartethyia: her 17.5% Aero needs any of the six statuses on the target',
        sorted(credited(1409)[0]?.enemyStatusGate) === JSON.stringify(SIX));
    // Zani: Heliacal Ember (150721020) is no status the sim tracks, so it is refused.
    assert('Zani\'s text names Heliacal Ember', /Heliacal Ember/.test(outroText(1507).desc));
    assert('Zani: her 20% Spectro is refused (Heliacal Ember is not modelled)', credited(1507).length === 0
        && refused(1507).some(refusal => refusal.buffId === 2002203220 && refusal.reason === 'outroEnemyStateUnmodelled'));

    // Rover: Electro: the Electro Core is removed when its holder inflicts one of the six.
    // (1310 is the female table's copy of the same rows; the dataset has 1309.)
    const rover = credited(1309).find(buff => Math.abs(buff.value - 0.25) < 1e-9);
    assert('Rover: Electro: the 25% needs the incoming member to inflict one of the six',
        rover && sorted(rover.inflictGate) === JSON.stringify(SIX) && !rover.enemyStatusGate);
    // Yangyang: Xuanling: "after inflicting Havoc Bane" — passive 2002205003 on 10061000.
    assert('Yangyang: Xuanling\'s text names Havoc Bane', /Havoc Bane/.test(outroText(1610).desc));
    assert('Yangyang: Xuanling: her 20% Havoc needs the incoming member to inflict Havoc Bane',
        credited(1610).length === 1 && sorted(credited(1610)[0].inflictGate) === '["havoc_bane"]');
    assert('...and it ends with the 20 s Tonal Switch it hangs on (#159)', credited(1610)[0].duration === 20);
    // Lucy: Hack - Shifting (3180) is no status the sim tracks, and its trigger has a tag formula.
    assert('Lucy: her 20% is refused (Hack - Shifting is not modelled)', credited(1511).every(buff => buff.value !== 0.2)
        && refused(1511).some(refusal => refusal.buffId === 1511910101 && refusal.reason === 'outroTriggerUnmodelled'));

    // No other grant on the roster carries a gate.
    const gated = dataset.resonators.filter(resonator => credited(resonator.id)
        .some(buff => buff.enemyStatusGate || buff.inflictGate)).map(resonator => resonator.id).sort();
    assert(`only Hiyuki, Cartethyia, Rover: Electro and Yangyang: Xuanling carry a gate (got ${gated.join(', ')})`,
        JSON.stringify(gated) === '[1108,1309,1409,1610]');
}

// ── Damage tag 7 is the Outro Skill category ─────────────────────────────────
{
    const folded = foldExternalGrants([{ attribute: 95, value: 0.1, stackLimit: 1, scope: { damageTypes: [7] } }]);
    assert('an amplify scoped to damage tag 7 lands on Outro hits', near(folded.amplifyByType.outro ?? 0, 0.1)
        && folded.unplaced.length === 0);
}

console.log(`outro-buffs: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
