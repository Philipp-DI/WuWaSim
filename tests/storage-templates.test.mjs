/**
 * P13 §1d — suggested-team "template" builds/teams: hidden from
 * listBuilds()/listTeams() by default (never auto-saved as real user data),
 * selectable when includeTemplates:true is passed (the Compare page picker).
 * Also the remembered enemy level (#28), the one page preference stored here.
 *
 *   node tests/storage-templates.test.mjs
 */

import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const ls = new Map();
globalThis.localStorage = {
    getItem: k => ls.get(k) ?? null,
    setItem: (k, v) => ls.set(k, v),
    removeItem: k => ls.delete(k),
};

const { saveBuild, listBuilds, saveTeam, listTeams, isValidEnemyLevel, readEnemyLevel, writeEnemyLevel } = await import('../src/data/storage.js');
const { DEFAULT_ENEMY_LEVEL } = await import('../src/core/target.js');
const { createBuild } = await import('../src/core/build.js');
const { createTeam, setTeamSlot } = await import('../src/core/team.js');

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const d = JSON.parse(readFileSync(resolve(root, 'data/wuwa-data.json'), 'utf8'));

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

const carlotta = d.resonators.find(r => r.id === 1107);

// ── Builds: template hidden by default, visible with includeTemplates ───────
{
    const real = saveBuild(createBuild(carlotta), { dataset: d });
    const template = saveBuild({ ...createBuild(carlotta), template: true }, { dataset: d });

    assert('normalizeBuild preserves template:true', template.template === true);
    assert('normalizeBuild defaults template to false', real.template === false);

    const defaultList = listBuilds({ dataset: d });
    assert('default listBuilds excludes the template build', !defaultList.some(b => b.id === template.id));
    assert('default listBuilds includes the real build', defaultList.some(b => b.id === real.id));

    const withTemplates = listBuilds({ dataset: d, includeTemplates: true });
    assert('includeTemplates:true reveals the template build', withTemplates.some(b => b.id === template.id));
    assert('includeTemplates:true still includes the real build', withTemplates.some(b => b.id === real.id));
}

// ── Teams: same contract ─────────────────────────────────────────────────────
{
    const realBuild = saveBuild(createBuild(carlotta), { dataset: d });
    const realTeam = saveTeam(setTeamSlot(createTeam('Real Team'), 0, realBuild.id));
    const templateTeam = saveTeam({ ...setTeamSlot(createTeam('Template Team'), 0, realBuild.id), template: true });

    assert('normalizeTeam preserves template:true', templateTeam.template === true);
    assert('normalizeTeam defaults template to false', realTeam.template === false);

    const defaultTeams = listTeams();
    assert('default listTeams excludes the template team', !defaultTeams.some(t => t.id === templateTeam.id));
    assert('default listTeams includes the real team', defaultTeams.some(t => t.id === realTeam.id));

    const withTemplates = listTeams({ includeTemplates: true });
    assert('includeTemplates:true reveals the template team', withTemplates.some(t => t.id === templateTeam.id));
}

// ── Remembered enemy level (#28) ─────────────────────────────────────────────
{
    const ENEMY_LEVEL_KEY = 'wuwa-sim:enemyLevel';
    assert('no stored enemy level reads as the default', readEnemyLevel() === DEFAULT_ENEMY_LEVEL);

    writeEnemyLevel(100);
    assert('a stored enemy level is read back', ls.has(ENEMY_LEVEL_KEY) && readEnemyLevel() === 100);

    for (const corrupt of ['{not json', 'null', '"100"', '0', '121', '-5', '1e999', '{"level":100}', '[100]']) {
        ls.set(ENEMY_LEVEL_KEY, corrupt);
        assert(`stored ${corrupt} falls back to the default`, readEnemyLevel() === DEFAULT_ENEMY_LEVEL);
    }
    assert('the panel bounds 1 and 120 are valid', isValidEnemyLevel(1) && isValidEnemyLevel(120));
}

console.log(`\nstorage-templates: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
