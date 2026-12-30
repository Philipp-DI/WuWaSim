/**
 * hit-modifier.js — the ONE answer to "does this modifier apply to this hit?"
 *
 *   isActiveOnHit(modifier, hit) -> boolean
 *
 * Every buff lane asks it: the formula's stat buckets, chain/inherent effects
 * (buffs.js), amplify scopes and gear target modifiers (skill.js), and the
 * timed-window lane (buff-windows.js). Before it existed each lane carried its
 * own matcher; they agreed, but every change to how a hit is categorised had
 * to be made in all of them (#46, #66).
 *
 * A modifier is `{ scope?, window? }`; either part may be absent, and an
 * absent part covers every hit.
 *
 *   scope:  { skillKeys?, element?, elementIds?, dmgType?, dmgTypes?, nodeType? }
 *           A null/absent field means "any". A list that is empty also means
 *           "any", as `targetModApplies` always read it. `skillKeys`, when
 *           present, IS the scope: a clause that names its skills binds to those
 *           keys and nothing else, and the category read off the same clause is
 *           ignored (buffs.js resolveChainInherentContext explains why).
 *   window: { start, end } in seconds on the same clock as `hit.time`.
 *
 * A hit is `{ element, dmgType, nodeType, skillKey, time }`:
 *   `dmgType`  — the hit's ATTRIBUTION (dmg-attribution.js), the one DMG-type
 *                bucket it reads (CLAUDE.md, "DMG bonus matches FORMULA type").
 *   `nodeType` — the NODE's mechanical skillType, which only `multiplierUp`
 *                reads (CLAUDE.md, "`multiplierUp` matches NODE skillType").
 *   `time`     — when the hit lands. Every hit still sits at its step start
 *                (ROADMAP step 12); per-hit times arrive in step 13.
 */

// Float noise between a step boundary and a window boundary computed along
// different paths: a step starting exactly where a window starts is inside it,
// one starting exactly where it ends is not.
export const TIME_EPSILON = 1e-6;

/**
 * Does a clause's stated skill type match a NODE's type?
 *
 * "Forte" is PROVENANCE, not a damage type — a `forte_heavy` node is a Heavy
 * Attack reached through the Forte Circuit, and a kit clause that says "Heavy
 * Attack" means exactly that node. Strict equality dropped the effect entirely:
 * Changli's S5 +50% and Yangyang: Xuanling's S6 +40% both name a Heavy Attack
 * whose only keys are `forte_heavy` nodes, so both were worth nothing.
 *
 * Only `multiplierUp` reads this. The DMG-bonus buckets match the hit's
 * attribution, which is never a `forte_*` value.
 */
export function nodeTypeMatches(effectSkillType, nodeSkillType) {
    if (effectSkillType === nodeSkillType) return true;
    return effectSkillType === String(nodeSkillType ?? '').replace(/^forte_/, '');
}

function listCovers(list, value) {
    return !list?.length || list.includes(value);
}

function scopeCovers(scope, hit) {
    if (!scope) return true;
    if (Array.isArray(scope.skillKeys)) return hit.skillKey != null && scope.skillKeys.includes(hit.skillKey);
    if (scope.element != null && scope.element !== hit.element) return false;
    if (!listCovers(scope.elementIds, hit.element)) return false;
    if (scope.dmgType != null && scope.dmgType !== hit.dmgType) return false;
    if (!listCovers(scope.dmgTypes, hit.dmgType)) return false;
    if (scope.nodeType != null && !nodeTypeMatches(scope.nodeType, hit.nodeType)) return false;
    return true;
}

function windowCovers(window, time) {
    if (!window) return true;
    return time + TIME_EPSILON >= window.start && time + TIME_EPSILON < window.end;
}

/**
 * @param {{ scope?: object, window?: { start:number, end:number } }} modifier
 * @param {{ element?:number, dmgType?:string, nodeType?:string, skillKey?:string, time?:number }} hit
 * @returns {boolean}
 */
export function isActiveOnHit(modifier, hit) {
    return scopeCovers(modifier.scope, hit) && windowCovers(modifier.window, hit.time);
}
