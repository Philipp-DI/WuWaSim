/**
 * Weapon passive (unconditional leading stat) parsing + application.
 *
 *   node tests/weapon-buffs.test.mjs
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { weaponPassiveStats } from '../src/core/buffs/weapon-buffs.js';
import { weaponConditionalContribution } from '../src/core/buffs/conditional-buffs.js';
import { resolveTotalStats } from '../src/core/stats.js';
import { createBuild, setWeapon } from '../src/core/build.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const d = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));
const weaponByName = (name) => d.weapons.find(w => w.name === name);

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

// ── leading-stat parsing across phrasings ────────────────────────────────────
{
    const eog = weaponPassiveStats(weaponByName('Emerald of Genesis'), 1);
    assert('EoG → Energy Regen passive', eog.energyRegen > 0 && eog.atkRatio === 0);

    const frost = weaponPassiveStats(weaponByName('Frostburn'), 1);
    assert('Frostburn → ATK% passive', frost.atkRatio > 0 && frost.energyRegen === 0);

    const verdant = weaponPassiveStats(weaponByName('Verdant Summit'), 1);
    assert('Verdant Summit → all-element DMG bonus', Object.keys(verdant.dmgByElement).length === 6 && verdant.dmgByElement[1] > 0);

    // "Grants {0} (All-)Attribute DMG Bonus": the same stat in another wording. All
    // five were paid nothing until 4.0 (+2 % to +5 % DPS on their wielders' teams).
    for (const name of ['Ages of Harvest', 'Thousandfold Deliverance', 'Azure Oath', 'Blooming Jadehaven', 'Stringmaster']) {
        const granted = weaponPassiveStats(weaponByName(name), 1).dmgByElement;
        assert(`${name} → 12% all-element DMG bonus`, Object.keys(granted).length === 6 && Math.abs(granted[1] - 0.12) < 1e-9);
    }

    // Refinement rank scales the value (rank 5 ≥ rank 1).
    const r1 = weaponPassiveStats(weaponByName('Frostburn'), 1).atkRatio;
    const r5 = weaponPassiveStats(weaponByName('Frostburn'), 5).atkRatio;
    assert('higher refinement → larger passive', r5 > r1);

    // Robustness: no effect / missing weapon → zeroed contribution, no throw.
    const zero = weaponPassiveStats(null, 1);
    assert('null weapon → empty passive', zero.atkRatio === 0 && Object.keys(zero.dmgByElement).length === 0);
}

// ── the passive actually flows into resolved total stats ──────────────────────
{
    const carlotta = d.resonators.find(r => r.id === 1107);
    // Lux & Umbra has an ATK% passive → ATK with it should exceed a weaponless ATK.
    const withWeapon = setWeapon(createBuild(carlotta), weaponByName('Lux & Umbra').id);
    const noWeapon = createBuild(carlotta);
    const a1 = resolveTotalStats(withWeapon, d).atk;
    const a0 = resolveTotalStats(noWeapon, d).atk;
    assert('equipping an ATK%-passive weapon raises resolved ATK', a1 > a0);

    // EoG's ER passive raises resolved Energy Regen above base.
    const eogBuild = setWeapon(createBuild(carlotta), weaponByName('Emerald of Genesis').id);
    assert('EoG passive raises resolved Energy Regen', resolveTotalStats(eogBuild, d).energyRegen > resolveTotalStats(noWeapon, d).energyRegen);

    // Skill-type leading passives (e.g. Lumingloss "Resonance Skill DMG +20%")
    // must reach dmgBonusBySkillType — they were silently dropped before.
    const lumi = weaponPassiveStats(weaponByName('Lumingloss'), 1);
    assert('Lumingloss parses a Skill DMG passive', (lumi.dmgBySkillType.skill ?? 0) > 0);
    const lumiBuild = setWeapon(createBuild(carlotta), weaponByName('Lumingloss').id);
    const lumiSkill = resolveTotalStats(lumiBuild, d).dmgBonusBySkillType.skill ?? 0;
    const baseSkill = resolveTotalStats(noWeapon, d).dmgBonusBySkillType.skill ?? 0;
    assert('Lumingloss Skill DMG passive flows into resolved stats', lumiSkill - baseSkill >= lumi.dmgBySkillType.skill - 1e-9);

    const stonard = setWeapon(createBuild(carlotta), weaponByName('Stonard').id);
    assert('Stonard Liberation DMG passive flows into resolved stats',
        (resolveTotalStats(stonard, d).dmgBonusBySkillType.liberation ?? 0) > (resolveTotalStats(noWeapon, d).dmgBonusBySkillType.liberation ?? 0));
}

// ── Old Fang: its rows name the wielder and a level zone (holder tags) ───────
{
    const oldFang = weaponByName('Old Fang');
    const on = (id) => weaponConditionalContribution(oldFang, 1, d.resonators.find(entry => entry.id === id), d);
    assert('"Grants 12% Resonance Liberation DMG Bonus" is a leading stat',
        Math.abs(weaponPassiveStats(oldFang, 1).dmgBySkillType.liberation - 0.12) < 1e-9);
    assert('Calcharo gets the Liberation Crit. DMG, 12% × 3', Math.abs(on(1301).critDmgBySkillType.liberation - 0.36) < 1e-9);
    assert('nobody gets the Lawless Zone\'s 100% Crit. Rate (a map zone)', on(1301).critRate === 0 && on(1604).critRate === 0);
    assert('another wielder gets neither', (on(1604).critDmgBySkillType?.liberation ?? 0) === 0);
}

console.log(`\nweapon-buffs: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
