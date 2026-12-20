// tools/extract/export-selection.mjs — one regex for FModel's Search box that
// selects exactly what export-manifest.json lists, so an export is a paste and a
// select-all instead of a walk through the folder tree.
//
// FModel's Search window (Regex toggle on) tests each file's path, which starts
// at the game root ("Client/Content/Aki/..."), and its Export > Raw Data acts on
// every selected row (FModel SearchView.xaml / SearchViewModel.cs, dev branch).
// tools/export-game.mjs hands the same pattern to the headless exporter, which
// tests the same "Client/..." paths, so both routes select the same files.

import { existsSync, readFileSync } from 'fs';
import { fileURLToPath } from 'url';

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * @param {object} manifest   tools/extract/export-manifest.json
 * @param {string[]} assetDirs character asset dirs as "<BodyType>/<Dir>", e.g. "FemaleS/Suoming"
 * @returns {string} a pattern (case-insensitive use intended): a FILE entry must
 *   match whole, a DIR entry or asset dir matches as a prefix ending in "/".
 */
export function selectionRegex(manifest, assetDirs = []) {
    const entries = Object.values(manifest.groups).flatMap(group => group.paths ?? []);
    const alternatives = [
        ...entries.map(entry => escape(entry.path) + (entry.kind === 'dir' ? '/' : '$')),
        ...assetDirs.map(dir => `${escape(`Content/Aki/Character/Role/${dir}`)}/`),
    ];
    return `(?:^|/)(?:${alternatives.join('|')})`;
}

// A resonator's own asset directories ("<BodyType>/<Dir>"), read from the repo's
// committed timing data rather than guessed — it records the source_table each
// covered resonator was extracted from. A brand-new resonator has no entry
// (null), which is itself the answer: their directory has never been exported.
export function assetDirsFor(resonatorId) {
    const path = fileURLToPath(new URL('../../data/timing-data.json', import.meta.url));
    if (!existsSync(path)) return [];
    const entry = JSON.parse(readFileSync(path, 'utf8')).resonators?.[String(resonatorId)];
    if (!entry) return null;
    return [...new Set((entry.source_table ?? [])
        .map(table => table.split('/').slice(0, 2).join('/'))
        .filter(Boolean))];
}
