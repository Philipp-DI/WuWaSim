/**
 * data/actionable-times.json must be built from the committed hit map.
 *
 *   node tests/actionable-times-fresh.test.mjs
 *
 * map-timings.mjs joins timings onto hit-map.json's damage ids. Re-running it
 * needs the gitignored timing-data.json / bullet-timings.json, so CI cannot
 * rebuild the join. It stamps the hit map's fingerprint instead, and this test
 * compares it: #24 changed hit-map.json without re-running map-timings, and 12
 * keys kept the old timings until the #78 follow-up.
 */
import { readFileSync } from 'node:fs';
import { hitMapHash } from '../tools/extract/hit-map-hash.mjs';

const load = path => JSON.parse(readFileSync(new URL(`../data/${path}`, import.meta.url), 'utf8'));

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

const stamped = load('actionable-times.json')._meta?.hitMapHash;
assert('actionable-times.json records the hit map it was built from', typeof stamped === 'string');
assert('that hit map is the committed one (re-run tools/extract/map-timings.mjs)',
    stamped === hitMapHash(load('hit-map.json').map));

console.log(`actionable-times-fresh: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
