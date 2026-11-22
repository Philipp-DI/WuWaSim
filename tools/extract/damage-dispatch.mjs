/**
 * Damage-table dispatch edges: a damage row whose `Condition` runs
 * `(ExecDamage <id>)` applies that id instead of itself.
 *
 * The client reads it so (`BaseDamageComponent.ExecuteBulletDamage`: a config
 * with a `Condition` goes to `DoDamageExpression`; `ExpressionTreeModel`'s
 * `ExecDamage` sets `DamageDataId` to the target and calls
 * `ExecuteBulletDamage` again with the SAME `BulletEntityId`). So the target
 * lands from the same bullet at the same instant as the dispatcher. Qiuyuan's
 * Liberation bullet deals `14112300010`, which dispatches to `1411230001` (his
 * hit-map id) or `1411230011` by an attacker tag (#78).
 *
 * Exact id identity: the targets are read from the row, never derived from the
 * dispatcher's own number. 562 rows dispatch at 3.7; none dispatches to another
 * dispatcher, but the closure is transitive anyway.
 */

const EXEC_DAMAGE = /ExecDamage\s+(\d+)/g;

/**
 * @param {object|object[]} damageRows  data/bindata/damage.json
 * @returns {Map<string, string[]>} dispatcher damage id -> the ids it applies
 */
export function dispatchTargetsById(damageRows) {
    const targetsById = new Map();
    for (const row of Object.values(damageRows)) {
        const targets = [...String(row.Condition ?? '').matchAll(EXEC_DAMAGE)].map(match => match[1]);
        if (targets.length) targetsById.set(String(row.Id), [...new Set(targets)]);
    }
    return targetsById;
}

/**
 * Every damage id a bullet applies, with dispatch targets added after its own.
 *
 * @param {Record<string, string[]>} bulletDamageIds  bullet id -> damage ids (bullet-timings.json)
 * @param {Map<string, string[]>}    targetsById      from dispatchTargetsById
 * @returns {Record<string, string[]>} same shape, closed over dispatch edges
 */
export function withDispatchTargets(bulletDamageIds, targetsById) {
    const closed = {};
    for (const [bulletId, damageIds] of Object.entries(bulletDamageIds)) {
        const reached = new Set(damageIds);
        const pending = [...damageIds];
        while (pending.length) {
            for (const target of targetsById.get(pending.pop()) ?? []) {
                if (reached.has(target)) continue;
                reached.add(target);
                pending.push(target);
            }
        }
        closed[bulletId] = [...reached];
    }
    return closed;
}
