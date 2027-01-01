// src/core/skill.js
/**
 * Skill resolver — pure, no DOM.
 *
 * Given a curated skill definition (from data/skill-map.json), a build,
 * the dataset, the resolved total stats, and a target, computes the
 * full damage breakdown for the skill cast.
 *
 *   resolveSkill({ skillDef, build, dataset, stats, target }) -> ResolvedSkill | null
 *
 * Returns null when the skill's damage IDs aren't found in the dataset
 * (lets callers gracefully skip unknown skills without exception flow).
 *
 * Shape:
 *   {
 *     skillLv:         number,         // skill level used (from build.skillLevels)
 *     hits:            Hit[],          // per-instance damage rows
 *     totalExpected:   number,         // sum of expected damage across hits
 *     totalCrit:       number,
 *     totalNonCrit:    number,
 *   }
 *
 *   Hit = { id, hitCount, skill, result }   // hitCount: the game hits the row sums (null = unknown);
 *                                           // result is the formula's full Damage object
 */

import { computeDamage, computeSupport } from './formula.js';
import { collectActiveEffects, resolveChainInherentContext } from './buffs.js';
import { targetModApplies } from './buffs/external-buffs.js';
import { isActiveOnHit } from './hit-modifier.js';
import { attributionOf } from './dmg-attribution.js';
import { afflictionFixedCrit } from './enemy-status.js';
import { castExtraInstances } from './cast-extra-hits.js';
import { effectiveSkillMap } from './skill-map.js';

/**
 * The chain-added damage instances live for a build on one skill key.
 *
 * Within a `family` — one bullet, shipped once per chain level it exists at —
 * only the HIGHEST level at or below the build's own applies: a bullet that got
 * better is still one hit. An S6 Xiangli Yao fires six Convolution Matrices at
 * 45.20%, not six at 25.68% PLUS six at 45.20%.
 *
 * @param {Array<{chain, skillKey, damageId, count, family}>} entries
 *        dataset.chainExtraHits[resonatorId] — see tools/preprocess/chain-extra-hits.mjs
 * @param {number} chainLevel
 * @param {string} skillKey
 */
export function chainExtraHitsFor(entries, chainLevel, skillKey) {
    const best = new Map();
    for (const entry of entries ?? []) {
        if (entry.skillKey !== skillKey || entry.chain > (chainLevel ?? 0)) continue;
        const slot = String(entry.family ?? entry.damageId);
        const held = best.get(slot);
        if (!held || entry.chain > held.chain) best.set(slot, entry);
    }
    return [...best.values()];
}

// Map raw `relatedProp` (PropertyIndex id) to the scaling key understood
// by the damage formula. Anything outside this map defaults to ATK.
const SCALING_BY_PROP = {
    2: 'hp',    // HP
    10: 'def',  // DEF
    7: 'atk',   // ATK (explicit; default also)
};

/** What the kit's per-hit grants add to the scaling stat itself: flat ATK, or DEF% of the BASE DEF. */
function scalingFlatOf(scaling, grants, stats) {
    if (scaling === 'atk') return grants.atkFlat;
    return scaling === 'def' ? grants.defRatio * (stats?.breakdown?.defBase ?? 0) : 0;
}

// An amplify scope ({type:'element', elementId} | {type:'skillType', skillType},
// static-hit-inputs.js amplifyScopesOf) as an isActiveOnHit scope; an unknown
// type reaches no hit.
function amplifyModifierScope(scope) {
    if (scope.type === 'element') return { element: scope.elementId };
    if (scope.type === 'skillType') return { dmgType: scope.skillType };
    return null;
}

/** The summed amplify of the entries whose scope covers this hit ({ element, dmgType, ... }). */
export function amplifyOnHit(amplifyContext, hit) {
    return (amplifyContext ?? []).reduce((sum, { scope, value }) => {
        const modifierScope = amplifyModifierScope(scope);
        return modifierScope && isActiveOnHit({ scope: modifierScope }, hit) ? sum + value : sum;
    }, 0);
}

/**
 * The hits a cast ADDS under a Resonance Mode (cast-extra-hits.js), each
 * resolved as its own key, so a clause naming the cast does not reach them,
 * then scaled by its per-instance factor. Damage is linear in the multiplier
 * (these rows carry no flat part), so scaling the result equals pricing it at
 * the scaled multiplier.
 */
function castExtraHits(args, resonator) {
    const { build, dataset, skillKey, states, trailStacks } = args;
    const extras = castExtraInstances(build, resonator, skillKey, states, trailStacks);
    if (!extras.length) return [];
    const skillMap = effectiveSkillMap(dataset, build.resonatorId) ?? {};
    return extras.flatMap(({ rowKey, factor }) => {
        const extra = resolveSkill({ ...args, skillDef: skillMap[rowKey], skillKey: rowKey, states: null });
        return (extra?.hits ?? []).map(hit => scaledHit(hit, factor));
    });
}

/**
 * The game hits a resolved cast lands (#94): each row's own count, so Sanhua's
 * one basic-3 row is 4. Null when any row's count is unknown, never the row count.
 */
export function gameHitCount(resolved) {
    const hits = resolved?.hits ?? [];
    if (hits.some(hit => hit.hitCount == null)) return null;
    return hits.reduce((sum, hit) => sum + hit.hitCount, 0);
}

function scaledHit(hit, factor) {
    const { result } = hit;
    return {
        ...hit,
        skill: { ...hit.skill, multiplier: hit.skill.multiplier * factor },
        result: { ...result, damage: result.damage * factor, expected: result.expected * factor,
            crit: result.crit * factor, nonCrit: result.nonCrit * factor,
            breakdown: { ...result.breakdown, multiplier: result.breakdown.multiplier * factor,
                baseDmg: result.breakdown.baseDmg * factor } },
    };
}

// Tune Rupture DMG crits only at a kit's FIXED values (formula.js).
function tuneRuptureFixedCrit(dmgType, build, resonator) {
    return dmgType === 'tune_rupture' ? afflictionFixedCrit(build, resonator, 'tune_rupture') : null;
}

/**
 * The game hits of the key's timed row (#111): each with its offset from the
 * step start, its share of the row, and its share of the damage, priced under
 * the effects and amplify live when it lands. `resultFor(effects, amplify)`
 * resolves the whole row.
 */
function timedInstances(hitTimes, effects, amplify, inputsAtHit, resultFor) {
    const results = new Map();
    const resultOnce = (atEffects, atAmplify) => {
        const byAmplify = results.get(atEffects) ?? new Map();
        results.set(atEffects, byAmplify);
        if (!byAmplify.has(atAmplify)) byAmplify.set(atAmplify, resultFor(atEffects, atAmplify));
        return byAmplify.get(atAmplify);
    };
    return hitTimes.map(({ at, share }) => {
        const { effects: atEffects, amplify: atAmplify } = inputsAtHit(at);
        const result = resultOnce(atEffects, atAmplify);
        return { offset: at, share, expected: result.expected * share, crit: result.crit * share,
                 nonCrit: result.nonCrit * share, breakdown: result.breakdown,
                 split: atEffects !== effects || atAmplify !== amplify };
    });
}

/** A row whose hits saw different effects: its damage is the sum of theirs. */
function summedResult(result, instances) {
    const sum = field => instances.reduce((total, instance) => total + instance[field], 0);
    const expected = sum('expected');
    return { ...result, damage: expected, expected, crit: sum('crit'), nonCrit: sum('nonCrit'), splitByHitTime: true };
}

/**
 * resolveSkill, with the key's own row split into its timed game hits
 * (#111). Per-hit times belong to that row (a chain-added row has none). With
 * `effectsAtHit` / `amplifyAtHit` (offset -> effects / amplify entries, sim.js
 * effectsAtHitFor / amplifyAtHitFor) a hit that lands after a 'seconds' effect
 * or an Outro grant ran out is priced without it.
 */
export function resolveTimedSkill(args) {
    const resolved = resolveSkill(args);
    const { skillDef, activeEffects, amplifyContext = null, effectsAtHit = null, amplifyAtHit = null } = args;
    const hitTimes = skillDef?.damageIds?.length === 1 ? skillDef.hitTimes : null;
    const timedHit = resolved?.hits[0];
    if (!hitTimes || timedHit?.id !== skillDef.damageIds[0]) return resolved;
    const resultFor = (effects, amplify) => (effects === activeEffects && amplify === amplifyContext ? timedHit.result
        : resolveSkill({ ...args, activeEffects: effects, amplifyContext: amplify }).hits[0].result);
    const inputsAtHit = offset => ({ effects: effectsAtHit?.(offset) ?? activeEffects,
                                     amplify: amplifyAtHit?.(offset) ?? amplifyContext });
    const instances = timedInstances(hitTimes, activeEffects, amplifyContext, inputsAtHit, resultFor);
    const result = instances.some(instance => instance.split) ? summedResult(timedHit.result, instances) : timedHit.result;
    const hits = [{ ...timedHit, result, instances }, ...resolved.hits.slice(1)];
    const total = field => hits.reduce((sum, hit) => sum + hit.result[field], 0);
    return result === timedHit.result ? { ...resolved, hits }
        : { ...resolved, hits, totalExpected: total('expected'), totalCrit: total('crit'), totalNonCrit: total('nonCrit') };
}

export function resolveSkill({ skillDef, build, dataset, stats, target, amplifyContext = null, activeEffects = null, skillKey = null, targetContext = null, states, perPointCount = 0, trailStacks = null }) {
    if (!skillDef || !build || !dataset || !stats || !target) return null;

    // formulaType → skill level key (matches build.skillLevels keys).
    // basic/heavy/midair all use the Normal Attack level.
    // forte_basic/forte_heavy use the Forte Circuit level.
    const FORMULA_TO_SKILL_KEY = {
        basic: 'normal',
        heavy: 'normal',
        midair: 'normal',
        forte_basic: 'forte',
        forte_heavy: 'forte',
        skill: 'skill',
        liberation: 'liberation',
        intro: 'intro',
        outro: 'intro',   // outro upgrades together with intro
    };
    const formulaType = skillDef.formulaType ?? skillDef.skillType;
    const skillLvKey = FORMULA_TO_SKILL_KEY[formulaType] ?? formulaType;
    const skillLv = build.skillLevels?.[skillLvKey] ?? 10;
    const tableForReso = dataset.damageTable?.[String(build.resonatorId)] || [];

    const rows = (skillDef.damageIds || [])
        .map(id => tableForReso.find(row => row.id === id))
        .filter(Boolean);

    // Instances a Resonance Chain ADDS to this skill. They are ordinary damage
    // rows the game ships under a 共鸣N bullet, which no display row mentions —
    // so they carry their own multiplier and take this skill's buffs and type,
    // exactly like the hits already listed above. See
    // tools/preprocess/chain-extra-hits.mjs.
    for (const extra of chainExtraHitsFor(dataset.chainExtraHits?.[String(build.resonatorId)],
        build.chain ?? 0, skillKey)) {
        const row = tableForReso.find(candidate => candidate.id === extra.damageId);
        // Each pushed row is one bullet's instance (chain-extra-hits.mjs `count`).
        if (row) for (let instance = 0; instance < extra.count; instance++) rows.push({ ...row, hitCount: 1 });
    }
    if (rows.length === 0) return null;

    // Resonance Chain + Inherent Skill effects, folded per-hit so element-/
    // skillType-scoped effects apply correctly. The sim resolves these per step
    // (trigger × window) and passes them in via `activeEffects`. Without that
    // context (e.g. a single-skill damage card), only unconditional effects apply.
    const resonator = dataset.resonators?.find(resonator => resonator.id === build.resonatorId);
    const effects = activeEffects ?? collectActiveEffects(build, resonator, skillKey, stats);

    const hits = [...rows.map(row => {
        // Apply multiplierUp effects (chain DMG-multiplier increases) to the base multiplier.
        // multiplierUp matches the NODE skill type (skillDef.skillType), while
        // dmgBonus/amplify match the FORMULA type (how the hit is categorized for
        // damage bonuses). These can differ — e.g. Carlotta's Liberation deals
        // "Resonance Skill DMG" (formulaType=skill) but her S2 boosts the
        // "Resonance Liberation" multiplier (skillType=liberation).
        // `skillKey` goes to BOTH lenses: it is the hit's IDENTITY, not one of
        // its two type readings, and a clause that names its skills is scoped by
        // the name whatever stat it grants (S1's Crit. DMG on her two Heavy
        // Attacks resolves through the formula lens, not the node one).
        //
        // The FORMULA lens is fed the hit's ATTRIBUTION, not its `formulaType`:
        // for an all-echo row those differ, the second being only a mechanical
        // stand-in that picks the level table (see dmg-attribution.js). Exactly
        // one bucket, because the client reads exactly one.
        const dmgType = attributionOf(row, formulaType, { modes: resonator?.resonanceModes, resonanceMode: build.resonanceMode });
        const ctxFormula = resolveChainInherentContext(effects, { element: row.element, skillType: dmgType, skillKey });
        const ctxNode = resolveChainInherentContext(effects, { element: row.element, skillType: skillDef.skillType, skillKey });
        // A gauge-scaled row adds its per-point value for each point the step
        // consumed, before multiplierUp (Jinhsi's S6 scales both, as its row does).
        const baseMult = (row.mults?.[skillLv - 1] ?? 0) + (row.perPointMults?.[skillLv - 1] ?? 0) * perPointCount;
        const multiplier = baseMult * (1 + (ctxNode.multiplierUp ?? 0));

        const skill = {
            skillType: formulaType,
            dmgType,
            multiplier: multiplier,
            scaling: SCALING_BY_PROP[row.relatedProp] ?? 'atk',
            element: row.element,
        };

        // Amplify from Outro, gear and team scopes, each checked against this
        // hit's element and attribution. "All DMG" (elementId: null) matches
        // every hit.
        const hitScope = { element: row.element, dmgType };
        const amplify = (ctxFormula.amplify ?? 0) + amplifyOnHit(amplifyContext, hitScope);

        // Per-hit TARGET modifiers from gear (weapon/sonata DEF-ignore and RES
        // shred). Scoped exactly like amplify above, because the game scopes them
        // the same way — Everbright Polestar ignores DEF on Resonance Liberation
        // DMG only, so a whole-step number would credit it to every Basic too.
        let externalDefIgnore = 0, externalResReduce = 0;
        if (targetContext?.length) {
            for (const mod of targetContext) {
                if (!targetModApplies(mod, dmgType, row.element)) continue;
                externalDefIgnore += mod.defIgnore ?? 0;
                externalResReduce += mod.resReduce ?? 0;
            }
        }

        // Merge chain/inherent context with outro amplify.
        const context = {
            amplify,
            deepen: ctxFormula.deepen,
            dmgBonus: ctxFormula.dmgBonus,
            critRateBonus: ctxFormula.critRateBonus,
            critDmgBonus: ctxFormula.critDmgBonus,
            scalingRatio: ctxFormula.atkRatio,   // ATK% buffs scale the attacker stat
            scalingFlat: scalingFlatOf(skill.scaling, ctxFormula, stats),
        };
        // `context.defIgnore` REPLACES `target.defIgnore` in the formula, so the
        // target's own (team DEF-ignore gates) has to be carried in rather than
        // shadowed. Left undefined when nothing external applies, so the
        // no-gear path stays byte-identical.
        // The wielder's OWN kit clauses land in the same two buckets, resolved by
        // resolveChainInherentContext so they inherit its skill-name scoping,
        // element gate and conditional resolution.
        const kitDefIgnore = ctxFormula.defIgnore ?? 0;
        const kitResReduce = ctxFormula.resReduce ?? 0;
        if (externalDefIgnore || kitDefIgnore) {
            context.defIgnore = (target.defIgnore ?? 0) + externalDefIgnore + kitDefIgnore;
        }
        if (externalResReduce || kitResReduce) context.resReduce = externalResReduce + kitResReduce;
        // A row's game hit count is null when the data ships none (#94).
        return { id: row.id, hitCount: row.hitCount ?? null, skill, result: computeDamage({ stats, skill, target, context: { ...context, fixedCrit: tuneRuptureFixedCrit(dmgType, build, resonator) } }) };
    }), ...castExtraHits({ skillDef, build, dataset, stats, target, amplifyContext, activeEffects, skillKey, targetContext, states, trailStacks }, resonator)];

    // Also resolve any support rows (heal/shield) attached to this skillDef.
    const supportOutput = resolveSupport({ skillDef, build, dataset, stats });

    return {
        skillLv,
        hits,
        totalExpected: hits.reduce((sum, hit) => sum + hit.result.expected, 0),
        totalCrit: hits.reduce((sum, hit) => sum + hit.result.crit, 0),
        totalNonCrit: hits.reduce((sum, hit) => sum + hit.result.nonCrit, 0),
        supportOutput,   // null | [{ rowType, value, flat, ratioAmount, scalingStat }]
    };
}

/**
 * Resolve support (heal / shield) rows for a skillDef, without damage.
 * Returns null if the skillDef has no supportIds.
 * Used both as a subroutine of resolveSkill and standalone for pure-heal steps.
 */
export function resolveSupport({ skillDef, build, dataset, stats }) {
    const ids = skillDef?.supportIds;
    if (!ids?.length || !stats) return null;

    const tableForReso = dataset.supportTable?.[String(build.resonatorId)] ?? [];
    const SKILL_TO_KEY = {
        basic: 'normal', heavy: 'normal', midair: 'normal',
        forte_basic: 'forte', forte_heavy: 'forte',
        skill: 'skill', liberation: 'liberation',
        intro: 'intro', outro: 'intro',
    };
    const skillType = skillDef.skillType ?? skillDef.formulaType ?? 'skill';
    const lvKey = SKILL_TO_KEY[skillType] ?? skillType;
    const skillLv = build.skillLevels?.[lvKey] ?? 10;

    const results = [];
    for (const id of ids) {
        const row = tableForReso.find(row => row.id === id);
        if (!row) continue;
        results.push(computeSupport({ stats, row, skillLv }));
    }
    return results.length > 0 ? results : null;
}

// Resolve the damage of an equipped echo's active skill ("cast echo skill").
// Unlike character skills, echo skills scale off a fixed multiplier table
// (activeSkill.rateByLevel) carried on the echo itself — not the character's
// damageTable or skill levels. The multiplier is picked by the echo's level
// tier; for a maxed echo we use the final entry.
//
//   resolveEchoSkill({ echo, dataset, stats, target }) -> ResolvedSkill | null
//
// `echo` is a build echo slot ({ id, level, ... }); the dataset echo entry
// carries activeSkill. Returns null if the echo has no active skill data.
export function resolveEchoSkill({ echo, dataset, stats, target }) {
    if (!echo || !dataset || !stats || !target) return null;

    const echoDef = dataset.echoes?.find(candidate => candidate.id === echo.id);
    const active = echoDef?.activeSkill;
    if (!active || !Array.isArray(active.rateByLevel) || active.rateByLevel.length === 0) {
        return null;
    }

    // Echo active skills have one multiplier table; the highest entry is the
    // value at the echo's max skill rank (a maxed echo). Lower-level echoes
    // would index earlier, but the simulator assumes maxed echoes by default.
    const multiplier = active.rateByLevel[active.rateByLevel.length - 1] ?? 0;

    const skill = {
        // Echo skills get their own DMG bonus bucket; tag as 'echo' so the
        // formula / buff system can target echo-skill bonuses specifically.
        // It is no longer the ONLY hit that reads that bucket — a resonator's own
        // rows tagged Echo Skill DMG do too (dmg-attribution.js) — so the
        // attribution is stated the same way here as it is for those.
        skillType: 'echo',
        dmgType: 'echo',
        multiplier: multiplier,
        scaling: SCALING_BY_PROP[active.relatedPropId] ?? 'atk',
        element: active.element,
    };
    const result = computeDamage({ stats, skill, target });

    return {
        skillLv: null,
        echoName: echoDef.name,
        // An echo's active skill ships one multiplier and no per-hit count.
        hits: [{ id: `echo_${echo.id}`, hitCount: null, skill, result }],
        totalExpected: result.expected,
        totalCrit: result.crit,
        totalNonCrit: result.nonCrit,
    };
}

export const __test__ = { SCALING_BY_PROP };