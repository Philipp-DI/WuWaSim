/**
 * Fingerprint of data/hit-map.json's `map`, stamped into actionable-times.json
 * by map-timings.mjs so a test can tell when the timing join is stale against
 * the hit map it was built from (#24 changed the hit map without re-running
 * map-timings). Hashes the parsed object, so line endings do not count.
 */
import { createHash } from 'node:crypto';

/** @param {object} hitMap  hit-map.json's `map` */
export function hitMapHash(hitMap) {
    return createHash('sha256').update(JSON.stringify(hitMap)).digest('hex');
}
