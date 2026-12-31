#!/usr/bin/env node
/**
 * Export what the extractors need straight from the installed game.
 *
 * It mounts the install's base paks plus its newest hotfix lane with the
 * headless exporter in tools/ue-export (CUE4Parse, the reader FModel is built
 * on), selects exactly what tools/extract/export-manifest.json lists (via
 * export-selection.mjs), writes the raw files to the export root, reads the
 * client's C# scripts into client-schema.json there (tools/client-schema), and
 * then runs tools/check-export.mjs on the result. The exporter runs at below-
 * normal priority, so it can run in the background while you work.
 *
 * Usage:
 *   node tools/export-game.mjs [--dir <BodyType>/<Dir> ...] [--for <resonatorId>]
 *                              [--all] [--out <export root>] [--keys <json>]
 *
 *   --dir "*"  every character folder, new ones included
 *   --all   every file in the mounted paks, not just the manifest's selection
 *
 *   --out   defaults to exportRoot in update-game-version/local.json
 *   --keys  defaults to FModel's AppSettings.json (its stored AES keys), or a
 *           { mainKey, dynamicKeys } file
 *
 * Needs the .NET 10 SDK (`dotnet`). The first run downloads the Oodle library
 * into the exporter's build folder.
 */
import { existsSync, readFileSync } from 'fs';
import { resolve, dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';
import { selectionRegex, assetDirsFor } from './extract/export-selection.mjs';
import { loadLocal } from '../update-game-version/sources.mjs';
import { readInstall } from '../update-game-version/status.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(resolve(here, 'extract/export-manifest.json'), 'utf8'));

const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
const fail = (message) => { console.error(`export-game: ${message}`); process.exit(2); };

const local = loadLocal();
const installPath = local.installPath ? resolve(local.installPath) : fail('set installPath in update-game-version/local.json');
const outRoot = flag('--out') ?? local.exportRoot ?? fail('pass --out or set exportRoot in update-game-version/local.json');
const keysPath = flag('--keys') ?? join(process.env.APPDATA ?? '', 'FModel', 'AppSettings.json');
if (!existsSync(keysPath)) fail(`no AES keys at ${keysPath}; pass --keys <json>`);

const baseDir = join(installPath, 'Client', 'Content', 'Paks');
if (!existsSync(baseDir)) fail(`${baseDir} does not exist; installPath must be the folder that holds Client/Content/Paks`);
// The base paks are the client as INSTALLED; every hotfix since is a `_P` pak in
// the newest Resource lane, mounted over them (.claude/rules/data-pipeline.md).
const { hotfix, hotfixDir } = readInstall(installPath);
if (!hotfixDir) console.warn('export-game: no hotfix lane under Client/Saved/Resources; exporting the base paks alone');

const forResonator = flag('--for');
const forDirs = forResonator ? assetDirsFor(forResonator) : [];
if (forDirs === null) fail(`resonator ${forResonator} has no timing-data entry; name their folder with --dir <BodyType>/<Dir>`);
const dirs = [...argv.flatMap((arg, index) => (arg === '--dir' ? [argv[index + 1]] : [])), ...forDirs];

console.log(`install: ${installPath}${hotfix ? ` (hotfix ${hotfix})` : ''}`);
console.log(`out:     ${outRoot}`);
if (dirs.length) console.log(`assets:  ${dirs.join(', ')}`);

const exporter = spawnSync('dotnet', [
    'run', '--project', join(here, 'ue-export'), '-c', 'Release', '--',
    '--paks', baseDir, ...(hotfixDir ? ['--paks', hotfixDir] : []),
    '--keys', keysPath, '--regex', argv.includes('--all') ? '.' : selectionRegex(manifest, dirs), '--out', outRoot,
], { stdio: 'inherit' });
if (exporter.error) fail(`could not start dotnet (${exporter.error.message}); install the .NET 10 SDK`);
if (exporter.status !== 0) process.exit(exporter.status ?? 1);

console.log('\nclient schema:');
const schema = spawnSync('dotnet', [
    'run', '--project', join(here, 'client-schema'), '-c', 'Release', '--',
    join(outRoot, 'Content/Aki/ScriptAssemblies'), join(outRoot, 'client-schema.json'),
], { stdio: 'inherit' });
if (schema.status !== 0) fail('could not read the client\'s C# scripts');

console.log();
const check = spawnSync(process.execPath, [join(here, 'check-export.mjs'), outRoot, ...(forResonator ? ['--for', forResonator] : [])],
    { stdio: 'inherit' });
process.exit(check.status ?? 1);
