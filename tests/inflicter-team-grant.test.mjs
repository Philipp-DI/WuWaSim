// tests/inflicter-team-grant.test.mjs — a team grant fired by INFLICTING a
// status reaches only the members who inflict (#93).
//
// Kumokiri: "At max stacks, when Resonators in the team inflict Negative
// Statuses, THEY gain 24% All-Attribute DMG Bonus." The game ships the grant
// behind an inflict trigger whose recipient is the firer (InstigatorType
// 'Attacker'), so a teammate who inflicts nothing never receives it — and
// neither does a wielder who inflicts nothing. Forged Dwarf Star has the same
// shape for Fusion Burst / Tune Strain - Shifting.
//
// Method: each team is simulated twice, once with the real dataset and once
// with the gated team grants removed from the data. A member who does not
// qualify must deal EXACTLY the same damage both ways; one who does must deal
// more with the grant.
import { readFileSync } from 'fs';
import { createBuild } from '../src/core/build.js';
import { simulateTeamRotation } from '../src/core/team-sim.js';
import { weaponExternalGrants } from '../src/core/buffs/external-buffs.js';
import { weaponConditionalContribution, teammateInflicterGrantBundle } from '../src/core/buffs/conditional-buffs.js';
import { teamMemberBuildFor } from '../src/data/meta-loader.js';
import { applyTeamRecipe } from '../src/ui/components/build-editor/suggested-teams-panel.js';

const dataset = JSON.parse(readFileSync(new URL('../data/wuwa-data.json', import.meta.url), 'utf8'));
const meta = JSON.parse(readFileSync(new URL('../data/wuwa-meta.json', import.meta.url), 'utf8'));

let failed = 0;
function assert(name, cond) {
    if (cond) { console.log(`  ok   ${name}`); } else { console.log(`  FAIL ${name}`); failed++; }
}

const KUMOKIRI = 21010056, FORGED_DWARF_STAR = 21050076;
const BAIZHI = 1103, YOUHU = 1106, AUGUSTA = 1306, CALCHARO = 1301;
const ZHEZHI = 1105, CHISA = 1508, HIYUKI = 1108, LUUK = 1510, JINHSI = 1304, DENIA = 1211;
const ELEMENT_STATUSES = ['aero_erosion', 'electro_flare', 'fusion_burst', 'glacio_chafe', 'havoc_bane', 'spectro_frazzle'];

// ── 1. The recipient rule is DATA, one list per grant ───────────────────────
{
    const teamGrants = (weaponId) => (weaponExternalGrants(dataset, weaponId, 1) ?? []).filter(grant => grant.teamWide);
    const kumokiri = teamGrants(KUMOKIRI);
    assert('Kumokiri: six team grants, each gated on inflicting one of the six element statuses',
        kumokiri.length === 6 && kumokiri.every(grant =>
            JSON.stringify(grant.recipientInflicts) === JSON.stringify(ELEMENT_STATUSES)));
    const forged = teamGrants(FORGED_DWARF_STAR);
    assert('Forged Dwarf Star: its team ATK grant is gated on Fusion Burst or Tune Strain',
        forged.length === 1 && JSON.stringify(forged[0].recipientInflicts) === JSON.stringify(['fusion_burst', 'tune_strain']));
    // Only the weapon lane consumes `recipientInflicts`; a sonata grant carrying
    // one would be credited by lanes that ignore it.
    const gatedSonataGrants = Object.values(dataset.externalBuffs?.sonatas ?? {})
        .flatMap(sonata => Object.values(sonata.tiers ?? {}))
        .flatMap(tier => tier.grants ?? [])
        .filter(grant => grant.recipientInflicts);
    assert('no sonata grant carries an inflicter gate', gatedSonataGrants.length === 0);
}

// ── 2. The wielder follows the same rule ────────────────────────────────────
{
    const weapon = dataset.weapons.find(entry => entry.id === KUMOKIRI);
    const resonatorOf = (id) => dataset.resonators.find(resonator => resonator.id === id);
    const chisa = weaponConditionalContribution(weapon, 1, resonatorOf(CHISA), dataset, null, new Set(['havoc_bane']));
    const jinhsi = weaponConditionalContribution(weapon, 1, resonatorOf(JINHSI), dataset, null, new Set());
    assert('an inflicting wielder (Chisa) keeps the 24% on every element',
        [1, 2, 3, 4, 5, 6].every(element => Math.abs((chisa.dmgByElement[element] ?? 0) - 0.24) < 1e-9));
    assert('a non-inflicting wielder (Jinhsi) gets none of it',
        [1, 2, 3, 4, 5, 6].every(element => !jinhsi.dmgByElement[element]));
    assert('her own Liberation stack is untouched (24% at 3 stacks)',
        Math.abs((jinhsi.dmgBySkillType.liberation ?? 0) - 0.24) < 1e-9);
}

// ── 3. Whole-team simulations, with and without the gated grants ────────────
const withoutGatedGrants = (() => {
    const copy = structuredClone(dataset);
    for (const weapon of Object.values(copy.externalBuffs.weapons)) {
        for (const [rank, grants] of Object.entries(weapon.ranks)) {
            weapon.ranks[rank] = grants.filter(grant => !grant.recipientInflicts);
        }
    }
    return copy;
})();

function memberBuild(resonatorId, weaponOverride = null) {
    const resonator = dataset.resonators.find(entry => entry.id === resonatorId);
    const recipe = teamMemberBuildFor(meta, resonatorId);
    const withWeapon = weaponOverride ? { ...recipe, weaponId: weaponOverride } : recipe;
    return { ...applyTeamRecipe(createBuild(resonator), withWeapon), id: resonatorId, level: 90 };
}

function memberDamage(slots, builds, data) {
    const byId = new Map(builds.map(build => [build.resonatorId, build]));
    const result = simulateTeamRotation({
        team: { slots }, resolveBuild: (id) => byId.get(id) ?? null, dataset: data,
        target: { level: 90, atkLv: 90, resistances: {} }, passCount: 1, timingMode: 'toa',
    });
    return new Map(result.memberTotals.map(entry => [entry.resonatorId, entry.damage]));
}

function compareTeam(label, slots, builds) {
    const real = memberDamage(slots, builds, dataset);
    const bare = memberDamage(slots, builds, withoutGatedGrants);
    const name = (id) => dataset.resonators.find(entry => entry.id === id)?.name;
    return {
        unchanged: (id) => assert(`${label}: ${name(id)} inflicts no listed status and gets nothing (${real.get(id)} vs ${bare.get(id)})`,
            real.get(id) > 0 && real.get(id) === bare.get(id)),
        gains: (id) => assert(`${label}: ${name(id)} inflicts a listed status and keeps the grant (${real.get(id)} > ${bare.get(id)})`,
            real.get(id) > bare.get(id) * 1.01),
    };
}

{
    const slots = [BAIZHI, YOUHU, AUGUSTA];
    const team = compareTeam('Baizhi>Youhu>Augusta', slots, slots.map(id => memberBuild(id, id === AUGUSTA ? KUMOKIRI : null)));
    slots.forEach(team.unchanged);
}
{
    const slots = [BAIZHI, YOUHU, CALCHARO];
    const team = compareTeam('Baizhi>Youhu>Calcharo', slots, slots.map(id => memberBuild(id, id === CALCHARO ? KUMOKIRI : null)));
    slots.forEach(team.unchanged);
}
{
    const slots = [ZHEZHI, CHISA, HIYUKI];
    const team = compareTeam('Zhezhi/Chisa/Hiyuki', slots, slots.map(id => memberBuild(id, id === CHISA ? KUMOKIRI : null)));
    team.unchanged(ZHEZHI);
    team.gains(CHISA);
    team.gains(HIYUKI);
}
// The gate is the data's list (maintainer, 2026-11-22, #93): Kumokiri lists the
// six element statuses only, Forged Dwarf Star names Tune Strain - Shifting. So a
// Tune-only inflicter (Luuk Herssen) gets Forged Dwarf Star's grant, not Kumokiri's.
{
    const slots = [CHISA, LUUK, BAIZHI];
    const team = compareTeam('Chisa(Kumokiri)/Luuk/Baizhi', slots, slots.map(id => memberBuild(id, id === CHISA ? KUMOKIRI : null)));
    team.unchanged(LUUK);
    team.unchanged(BAIZHI);
}
{
    const slots = [DENIA, LUUK, BAIZHI];
    const team = compareTeam('Denia(Forged Dwarf Star)/Luuk/Baizhi', slots, slots.map(id => memberBuild(id, id === DENIA ? FORGED_DWARF_STAR : null)));
    team.gains(LUUK);
    team.unchanged(BAIZHI);
}

// The grant opens only while its wielder holds 3 stacks (#145). Mornye gets one
// per Intro and inflicts nothing, so Hiyuki's own inflicts give her nothing.
{
    const MORNYE = 1209, slots = [MORNYE, HIYUKI];
    const builds = slots.map(id => memberBuild(id, id === MORNYE ? KUMOKIRI : null));
    const ungranted = structuredClone(dataset);
    for (const grants of Object.values(ungranted.externalBuffs.weapons[String(KUMOKIRI)].ranks)) {
        grants.splice(0, grants.length, ...grants.filter(grant => !grant.teamWide));
    }
    const real = memberDamage(slots, builds, dataset), bare = memberDamage(slots, builds, ungranted);
    assert(`#145: a Kumokiri wielder below 3 stacks opens nothing for Hiyuki (${real.get(HIYUKI)} vs ${bare.get(HIYUKI)})`,
        real.get(HIYUKI) > 0 && real.get(HIYUKI) === bare.get(HIYUKI));
}

// ── "Effects of the same name cannot be stacked" (#127) ─────────────────────
// A second Kumokiri wielder adds nothing for a member who already holds the
// buff: Chisa, inflicting and wielding her own, deals the same with or without
// Hiyuki also on Kumokiri. Hiyuki still gains (her own copy is new to her).
{
    const slots = [ZHEZHI, CHISA, HIYUKI];
    const oneWielder = slots.map(id => memberBuild(id, id === CHISA ? KUMOKIRI : null));
    const twoWielders = slots.map(id => memberBuild(id, id === CHISA || id === HIYUKI ? KUMOKIRI : null));
    const one = memberDamage(slots, oneWielder, dataset);
    const two = memberDamage(slots, twoWielders, dataset);
    assert(`#127: a second Kumokiri wielder does not stack onto Chisa (${one.get(CHISA)} vs ${two.get(CHISA)})`,
        one.get(CHISA) > 0 && one.get(CHISA) === two.get(CHISA));
}
{
    const rank1 = (weaponExternalGrants(dataset, KUMOKIRI, 1) ?? []).filter(grant => grant.recipientInflicts);
    const rank2 = (weaponExternalGrants(dataset, KUMOKIRI, 2) ?? []).filter(grant => grant.recipientInflicts);
    const inflicts = new Set(['glacio_chafe']);
    const glacio = (bundle) => Object.values(bundle.dmgByElement ?? {}).reduce((sum, value) => sum + value, 0);
    assert('#127: two teammates with the same buff ids pay one copy',
        glacio(teammateInflicterGrantBundle([rank1, rank1], [], inflicts)) === glacio(teammateInflicterGrantBundle([rank1], [], inflicts)));
    assert('#127: a teammate copy the member already holds pays nothing',
        glacio(teammateInflicterGrantBundle([rank1], rank1, inflicts)) === 0);
    // Each rank's buff removes the other ranks' (RemoveBuffWithTags), so the last
    // one applied is held: the lists arrive latest first, and an own copy is latest.
    const only = (grants) => glacio(teammateInflicterGrantBundle([grants], [], inflicts));
    assert('#127: of two ranks, the last applied is held, not the sum and not the larger',
        only(rank2) > only(rank1)
        && glacio(teammateInflicterGrantBundle([rank1, rank2], [], inflicts)) === only(rank1)
        && glacio(teammateInflicterGrantBundle([rank2, rank1], [], inflicts)) === only(rank2));
    assert('#127: a teammate copy at another rank does not add to the member\'s own',
        glacio(teammateInflicterGrantBundle([rank2], rank1, inflicts)) === 0);
}

console.log(`\ninflicter-team-grant: ${failed === 0 ? 'all passed' : `${failed} failed`}`);
process.exit(failed === 0 ? 0 : 1);
