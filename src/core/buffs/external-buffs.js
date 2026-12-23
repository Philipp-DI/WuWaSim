// src/core/buffs/external-buffs.js — the game's OWN buff rows, routed by
// attribute id instead of parsed out of English.
//
// An "external" buff is one a resonator receives from gear rather than from its
// own kit: a weapon passive, a sonata set bonus, an echo skill. The text readers
// in this directory derive those from tooltips, which fails three ways at once —
// a value written before its stat is unread, a source stating two grants can
// only carry one, and a stat the reader cannot classify is applied as a flat
// multiplier. `data/external-buffs.json` removes the guessing: one row per
// grant, each carrying the attribute id the game itself modifies.
//
// This module is deliberately only a TRANSLATOR. It answers "which engine bucket
// does game attribute N belong to, and what does this grant add to it" — nothing
// about uptime, triggers or stacking, which stay with the callers that already
// model them. Keeping it that narrow is what lets it slot under the existing
// contribution shape without changing any call site.
//
// The attribute ids are the client's own (`Proto_*` in Protocol.js) and are the
// SAME numbers `stats.js` PROP already uses — 7 Atk, 8 Crit, 9 CritDamage,
// 21..27 the element DMG bonuses, 35 HealChange. tests/external-buffs.test.mjs
// pins that so the two can never drift apart silently.

import { isActiveOnHit } from '../hit-modifier.js';

// Element DMG bonus: attribute 21 + elementId (22 = Glacio … 27 = Havoc), the
// same offset CLAUDE.md fixes for echo main stats.
const ELEMENT_DMG_BASE = 21;
// The TARGET's resistance, one attribute per element (28 physical, 29 = Glacio
// … 34 = Havoc). The game writes a resistance SHRED as a negative value here,
// which is why Everbright Polestar's "ignores 10% Fusion RES" arrives as -0.10
// on attribute 30 rather than as an ignore attribute.
const ELEMENT_RES_BASE = 28;
// Attacker-side resistance IGNORE, same layout (100 physical, 101 = Glacio …).
const ELEMENT_RES_IGNORE_BASE = 100;

// Skill-type DMG bonuses. These four ids are confirmed by the game's own substat
// names in `dataset.echoSubStats`: 14 "Resonance Skill DMG Bonus", 17 "Basic
// Attack DMG Bonus", 18 "Heavy Attack DMG Bonus", 19 "Resonance Liberation DMG
// Bonus". 20 (Qte) is the Intro Skill lane, which has no echo substat and so had
// no propId in PROP at all.
const SKILL_TYPE_BY_ATTRIBUTE = Object.freeze({
    14: 'skill',
    17: 'basic',
    18: 'heavy',
    19: 'liberation',
    20: 'intro',
    114: 'echo',
});

const SIMPLE_BY_ATTRIBUTE = Object.freeze({
    7: 'atkRatio',
    9: 'critDmg',
    10: 'defRatio',
    8: 'critRate',
    11: 'energyRegen',
});

/**
 * The engine bucket a game attribute belongs to.
 *
 * Returns null for anything the damage pipeline does not model (Proto_Energy,
 * Proto_ElementEnergy, Proto_HealChange …). A null is a deliberate SKIP, not a
 * failure: crediting an unmodelled attribute as a generic damage bonus is the
 * exact over-crediting the text path already does.
 *
 * @param {number} attribute — the game's Proto_* attribute id
 * @returns {{bucket:string, key?:string|number}|null}
 */
export function bucketForAttribute(attribute) {
    const id = Number(attribute);
    if (!Number.isFinite(id)) return null;

    if (SIMPLE_BY_ATTRIBUTE[id]) return { bucket: SIMPLE_BY_ATTRIBUTE[id] };
    if (SKILL_TYPE_BY_ATTRIBUTE[id]) return { bucket: 'dmgBySkillType', key: SKILL_TYPE_BY_ATTRIBUTE[id] };
    // Proto_DamageChange — a bonus scoped to nothing, i.e. every hit.
    if (id === 15) return { bucket: 'dmgAll' };
    // Proto_SpecialDamageChange — the multiplicative lane, our `amplify`.
    if (id === 95) return { bucket: 'amplifyAll' };
    if (id === 99) return { bucket: 'defIgnore' };
    if (id > ELEMENT_DMG_BASE && id <= ELEMENT_DMG_BASE + 6) {
        return { bucket: 'dmgByElement', key: id - ELEMENT_DMG_BASE };
    }
    if (id > ELEMENT_RES_BASE && id <= ELEMENT_RES_BASE + 6) {
        return { bucket: 'resistanceByElement', key: id - ELEMENT_RES_BASE };
    }
    if (id > ELEMENT_RES_IGNORE_BASE && id <= ELEMENT_RES_IGNORE_BASE + 6) {
        return { bucket: 'resistanceIgnoreByElement', key: id - ELEMENT_RES_IGNORE_BASE };
    }
    return null;
}

// ─── Derived grants: a magnitude that is a COEFFICIENT, not a percentage ─────
//
// `CalculationPolicy[0]` decides how `ModifierMagnitude` reads. Modes 0 and 1
// are flat and the extractor ships their value directly; modes 2, 4 and 9 make
// the grant a function of ANOTHER attribute, and the extractor marks those
// `derived` with the policy attached rather than guessing.
//
// The client states the arithmetic itself, in `BaseAttributeComponent.Cbr` —
// the function that evaluates every modifier on an attribute:
//
//     let source = SnapshotSource ?? GetAttrValue(set, SourceAttributeId, …);
//     if (Min && (source -= Min) <= 0) break;      // below the floor: nothing
//     if (Ratio) source /= Ratio;                  // per-unit divisor
//     if (Type === 9) { scaleBase += source * Value1 * 1e-4; break; }
//     flat = source * Value1 * 1e-4 + Value2;
//     if (Max && flat > Max) flat = Max;
//     …
//     return Math.floor(base * (scaleBase * 1e-4 + 1) + added);
//
// so a mode-9 grant lands in the SAME lane as a plain "scale base" modifier and
// its fraction is `source / Ratio * Value1 * 1e-8`. Our extracted `value` is
// already `Value1 / 1e4`, which is why the divisor below is 1e4 and not 1e8.
//
// THE POLICY SLOTS, named by the client's own destructuring (ActiveBuff.p__
// hands them to AddModifier under these names):
//   [0] Type   [1] SourceAttributeId   [2] 1 = read the INSTIGATOR's attribute
//   [3] SourceCalculationType   [4] SnapshotSource   [5] Min   [6] Ratio  [7] Max
//
// All three shipped derived grants reproduce their tooltip exactly:
//   sonata 25  [9,141,1,1,0,0,100,2500] × 20  → 100 × 20/1e4 = 0.20, cap 0.25
//              "every 1% of Off-Tune Buildup Rate grants a 0.2% ATK increase,
//               up to 25%" — Off-Tune Buildup Rate is 10000 (100%) on all 2,740
//               baseproperty rows, so 100 units of 1% × 0.2% = 20%.
//   sonata 24  [9,142,0,1,0,0,  1,1500] × 30  → points × 30/1e4, cap 0.15
//              "each point of Tune Break Boost … by 0.3%, up to 15%". Ratio 1,
//              because the source is counted in POINTS rather than percent.
//   sonata 33  [9, 11,1,1,0,0,100,2500] × 10  → ER% × 10/1e4, cap 0.25
//              "0.1% ATK … for every 1% of the Resonator's Energy Regen, up to
//               25%" — 100% Energy Regen is 10000, so the base pays 10%.
//
// ONE DELIBERATE DEPARTURE FROM THE CLIENT: `Cbr` never reads `Max` on the
// mode-9 branch (the `break` above precedes the cap). The cap is applied here
// anyway, because the tooltip and the `Max` field state the same number
// independently on all three sets, and honouring it can only under-credit —
// while ignoring it is the same class of error that made Halo of Starry
// Radiance read as +2000% ATK.
const CALCULATION_POLICY = Object.freeze({
    TYPE: 0, SOURCE_ATTRIBUTE: 1, MIN: 5, RATIO: 6, MAX: 7,
});
const SCALE_BASE_POLICY = 9;

/**
 * Source attribute ids a derived grant reads. Exported so callers name the
 * value they are supplying instead of passing a bare number.
 */
export const DERIVED_SOURCE = Object.freeze({
    ENERGY_REGEN: 11,
    OFF_TUNE_BUILDUP_RATE: 141,
    TUNE_BREAK_BOOST: 142,
});

// Off-Tune Buildup Rate reads 10000 (100%) on every one of the 2,740
// `baseproperty` rows and nothing in the engine's model raises it, so it needs
// no caller to supply it. The others genuinely vary per build or per team.
const DERIVED_SOURCE_DEFAULTS = Object.freeze({
    [DERIVED_SOURCE.OFF_TUNE_BUILDUP_RATE]: 10000,
});

/**
 * The fraction a `derived` grant is worth, or null when its source attribute is
 * one the caller could not supply.
 *
 * Null is the honest answer, not zero: it lets the caller leave the grant in
 * `unplaced` (visible) rather than credit it as nothing (silent).
 *
 * @param {object} grant   — a `derived: true` row of data/external-buffs.json
 * @param {object} sources — attribute id → the game's RAW value (1e4 fixed
 *        point for a percentage, plain units for a point count)
 */
export function derivedGrantValue(grant, sources = {}) {
    const policy = grant?.calculationPolicy;
    if (!Array.isArray(policy) || policy[CALCULATION_POLICY.TYPE] !== SCALE_BASE_POLICY) return null;
    const attribute = policy[CALCULATION_POLICY.SOURCE_ATTRIBUTE];
    const raw = sources?.[attribute] ?? DERIVED_SOURCE_DEFAULTS[attribute];
    if (!Number.isFinite(raw)) return null;

    let source = raw - (policy[CALCULATION_POLICY.MIN] || 0);
    if (source <= 0) return 0;
    const ratio = policy[CALCULATION_POLICY.RATIO] || 0;
    if (ratio) source /= ratio;

    const value = source * Number(grant.value) / 10000;
    const max = policy[CALCULATION_POLICY.MAX] || 0;
    return max ? Math.min(value, max / 10000) : value;
}

/**
 * What a grant contributes, derived or not — null when a derived grant's source
 * is unavailable.
 *
 * `stackLimit` is folded in here because the game states it per grant and it is
 * part of the value's MAGNITUDE, not its uptime: Kumokiri's Liberation bonus is
 * "8%, stacking up to 3 times", which is 24% at cap.
 */
function perStackValue(grant, sources) {
    const value = grant?.derived ? derivedGrantValue(grant, sources) : Number(grant?.value);
    return value != null && Number.isFinite(value) ? value : null;
}

const stackLimitOf = grant => Math.max(1, Number(grant.stackLimit) || 1);

function grantValue(grant, sources) {
    const value = perStackValue(grant, sources);
    return value == null ? null : value * stackLimitOf(grant);
}

// The game's own damage-type tag (`skill.damage[*].type`, and the parameter of
// an ExtraEffect DamageTypes requirement) → our formulaType.
const FORMULA_BY_DAMAGE_TYPE = Object.freeze({
    0: 'basic', 1: 'heavy', 2: 'liberation', 3: 'intro', 4: 'skill', 5: 'echo', 7: 'outro',
});

/**
 * `inhibitedBy` names the grants that switch this one off while they hold, so
 * the pair pays its larger side, never the sum (Moongazer's Sigil, #119).
 */
function withoutInhibitedPairs(grants, sources) {
    const dropped = new Set();
    for (const inhibited of grants.filter(grant => grant?.inhibitedBy)) {
        for (const inhibitor of grants.filter(grant => inhibited.inhibitedBy.includes(grant?.buffId))) {
            const inhibitorIsLarger = grantValue(inhibitor, sources) > grantValue(inhibited, sources);
            dropped.add(inhibitorIsLarger ? inhibited : inhibitor);
        }
    }
    return grants.filter(grant => !dropped.has(grant));
}

function emptyBuckets() {
    return {
        atkRatio: 0, defRatio: 0, critRate: 0, critDmg: 0, energyRegen: 0,
        dmgAll: 0, amplifyAll: 0,
        dmgByElement: {}, dmgBySkillType: {},
        // A SCOPED amplify has a real per-hit home (sim.js weaponAmplifyScopes →
        // skill.js), so it is kept keyed here rather than widened into
        // `amplifyAll` or dropped. See `placeableScopedAmplify`.
        amplifyByElement: {}, amplifyByType: {},
        // A SCOPED crit has one too (formula.js reads these beside
        // `dmgBonusBySkillType`, per hit). Only the sonata lane used them until
        // 3.6 shipped the first weapon stating one — Thousandfold Deliverance's
        // "Crit. Rate of Heavy Attack DMG is increased by 12%".
        critRateBySkillType: {}, critDmgBySkillType: {},
    };
}

/** An empty external-grant bundle. Mirrors the conditional-contribution shape. */
export function emptyExternal() {
    return {
        ...emptyBuckets(),
        // A grant the game hands to the TEAM lands in both bundles at the same
        // value: `teamWide` for distribution to the other members, and the self
        // buckets because the wielder is themselves one of "Resonators in the
        // team". Same clause, credited once per recipient — not doubled on the
        // wielder.
        teamWide: emptyBuckets(),
        // Per-hit TARGET modifiers, each carrying the scope the game states.
        // These are kept as a list rather than summed into a bucket because they
        // apply to some hits and not others — Everbright Polestar's DEF ignore is
        // stated for Resonance Liberation DMG only (DamageTypes [2]), so folding
        // it into a single number would credit it to her Basics too.
        targetMods: [],
        // Grants the routing understood but could not place; counted rather than
        // dropped silently, so a new shape shows up instead of going missing.
        unplaced: [],
    };
}

function scopeOf(grant) {
    const types = grant?.scope?.damageTypes ?? null;
    const elements = grant?.scope?.elementTypes ?? null;
    if (!types && !elements) return null;
    return {
        skillTypes: types ? types.map(type => FORMULA_BY_DAMAGE_TYPE[type]).filter(Boolean) : null,
        elementIds: elements ? elements.slice() : null,
    };
}

/**
 * Which scoped amplify grants may be PLACED into the per-scope amplify buckets.
 *
 * A scoped amplify HAS a home — `amplifyByElement`/`amplifyByType`, which
 * `sim.js weaponAmplifyScopes` turns into per-hit scopes and `skill.js` matches
 * against each hit's own element and attribution, byte-identically to how the
 * sibling DEF-ignore grant of the same weapon is already decided. What the rows
 * do NOT say is which of them is a GRANT and which a CAP: Lux & Umbra ships
 * +24% scoped to Heavy, +24% scoped to Echo Skill and +24% scoped to BOTH, which
 * is the tooltip's "DMG Amplification on each attack is capped at 24%" written
 * as three mutually-exclusive BuffAction branches. Summed, that reads 72%
 * against a stated 24% ceiling.
 *
 * OVERLAPPING SCOPES ARE THE SIGNATURE. Two grants that can both apply to one
 * hit are alternatives, not addends — the game would otherwise double-pay every
 * hit in the overlap. So if any two of a source's scoped amplify grants share a
 * scope key, ALL of them are refused and the source falls through to the text
 * reader exactly as before. Refusing the whole set rather than the colliding
 * pair is deliberate: a partial placement makes `hasPlaceableValue` true, which
 * suppresses the text fallback and loses the refused half silently.
 *
 * A scope naming BOTH dimensions, or one whose damage tags are all unmapped
 * (`scopeOf` filters those out and leaves an empty list, which every downstream
 * reader treats as "applies to everything"), is refused for the same reason the
 * crit lane refuses one — no single bucket can express it, and widening is the
 * failure direction that inflates.
 */
// The scope keys one amplify grant occupies, or null when no single bucket can
// express it: BOTH dimensions at once, or a damage tag `scopeOf` could not map
// (which leaves an empty list, and every downstream reader treats an empty scope
// list as "applies to everything").
function amplifyScopeKeys(scope) {
    if (scope.skillTypes && scope.elementIds) return null;
    const keys = scope.skillTypes
        ? scope.skillTypes.map(type => `type:${type}`)
        : (scope.elementIds ?? []).map(elementId => `element:${elementId}`);
    return keys.length ? keys : null;
}

function placeableScopedAmplify(grants) {
    const scoped = [];
    for (const grant of grants ?? []) {
        if (bucketForAttribute(grant?.attribute)?.bucket !== 'amplifyAll') continue;
        const scope = scopeOf(grant);
        if (scope) scoped.push({ grant, scope });
    }
    const seen = new Set();
    for (const { scope } of scoped) {
        const keys = amplifyScopeKeys(scope);
        if (!keys) return new Set();
        for (const key of keys) {
            if (seen.has(key)) return new Set();
            seen.add(key);
        }
    }
    return new Set(scoped.map(entry => entry.grant));
}

/**
 * Fold a list of grants (one row of `data/external-buffs.json` each) into a
 * bundle.
 *
 * `stackLimit` is applied here because the game states it per grant and it is
 * part of the value's MAGNITUDE, not its uptime — Kumokiri's Liberation bonus is
 * "8%, stacking up to 3 times", which is 24% at cap. Uptime stays the caller's
 * problem; this returns the at-cap value, matching how the existing weapon and
 * sonata conditional paths already credit their buffs.
 *
 * ~~A grant that states a SCOPE and is not a target modifier is left unplaced:
 * the stat buckets are whole-build numbers with nowhere to record "…but only on
 * Heavy Attacks". No weapon needs this today, so the list is expected to stay
 * empty.~~ Both halves were false. Ten scoped amplify grants ship across eight
 * weapons, and a scoped AMPLIFY does have a per-hit home — the same one
 * `targetMods` uses — so it is now placed into `amplifyByElement`/`amplifyByType`
 * (see `placeableScopedAmplify` for the grant-vs-cap guard that keeps Lux &
 * Umbra out). What stays unplaced is what no bucket can express: a scope naming
 * two dimensions, an all-unmapped damage tag, and any other bucket's scoped
 * grant. Those are counted, never silently dropped.
 *
 * ~~CRIT is the one exception with a home … Nothing this function feeds ships a
 * scoped crit grant, so the routing is deliberately not duplicated here. A
 * scoped crit grant arriving on a weapon or an echo needs it adding.~~ 3.6
 * shipped one: Thousandfold Deliverance (Jingran's signature) states "the Crit.
 * Rate of Heavy Attack DMG is increased by 12%" as attribute 8 scoped
 * `damageTypes:[1]`, gated in the data on Nature's Order at 6 stacks
 * (`ExtraEffectRequirements [12, 14]`). It is routed with the sonata lane's own
 * `critScopeTypes` — the same refusals (an element scope, an unmapped tag) and
 * the same WIELDER-ONLY rule, because the team-wide merge in stats.js carries
 * whole-build crit only, so a team-wide scoped crit would have to widen to be
 * credited at all and stays unplaced instead.
 *
 * `sources` supplies the raw attribute values a DERIVED grant scales off (see
 * derivedGrantValue). A derived grant whose source the caller cannot supply
 * stays unplaced.
 */
export function foldExternalGrants(grants, into = emptyExternal(), sources = {}) {
    const placeable = placeableScopedAmplify(grants);
    for (const grant of withoutInhibitedPairs(grants ?? [], sources)) {
        const route = bucketForAttribute(grant?.attribute);
        if (!route) continue;
        const value = grantValue(grant, sources);
        // A derived grant with no source value is left visible rather than
        // credited as zero — the caller can see what it could not answer.
        if (value == null) { into.unplaced.push(grant); continue; }
        if (!Number.isFinite(value) || value === 0) continue;
        const scope = scopeOf(grant);

        if (route.bucket === 'defIgnore') {
            into.targetMods.push({ scope, defIgnore: value });
            continue;
        }
        // A resistance attribute holds the target's RES, so the game writes a
        // shred as a NEGATIVE value; `resReduce` is the positive amount removed.
        if (route.bucket === 'resistanceByElement') {
            into.targetMods.push({ scope, elementId: Number(route.key), resReduce: -value });
            continue;
        }
        if (route.bucket === 'resistanceIgnoreByElement') {
            into.targetMods.push({ scope, elementId: Number(route.key), resReduce: value });
            continue;
        }

        if (scope) {
            if (route.bucket === 'amplifyAll' && placeable.has(grant)) {
                const bundles = grant.teamWide ? [into, into.teamWide] : [into];
                for (const bundle of bundles) {
                    if (scope.skillTypes) {
                        for (const type of scope.skillTypes) bundle.amplifyByType[type] = (bundle.amplifyByType[type] ?? 0) + value;
                    } else {
                        for (const elementId of scope.elementIds) bundle.amplifyByElement[elementId] = (bundle.amplifyByElement[elementId] ?? 0) + value;
                    }
                }
                continue;
            }
            const perTypeCrit = PER_TYPE_CRIT_BUCKET[route.bucket];
            const critTypes = perTypeCrit && !grant.teamWide ? critScopeTypes(grant.scope) : null;
            if (critTypes) {
                for (const type of critTypes) into[perTypeCrit][type] = (into[perTypeCrit][type] ?? 0) + value;
                continue;
            }
            into.unplaced.push({ ...grant, bucket: route.bucket });
            continue;
        }
        const targets = grant.teamWide ? [into, into.teamWide] : [into];
        for (const bundle of targets) {
            if (route.key == null) bundle[route.bucket] += value;
            else bundle[route.bucket][route.key] = (bundle[route.bucket][route.key] ?? 0) + value;
        }
    }
    return into;
}

/**
 * Does a target modifier apply to this hit? An absent scope applies to every
 * hit; a stated one must match the hit's own damage type and element.
 *
 * `dmgType` is the hit's ATTRIBUTION (dmg-attribution.js), which for an all-echo
 * row is 'echo' and not its mechanical `formulaType` — so a `damageTypes:[5]`
 * scope reaches such a row, and a `[2]` scope no longer does.
 */
export function targetModApplies(mod, dmgType, elementId) {
    const scope = { element: mod.elementId, elementIds: mod.scope?.elementIds, dmgTypes: mod.scope?.skillTypes };
    return isActiveOnHit({ scope }, { element: Number(elementId), dmgType });
}

/**
 * The sonata-tier grants the WINDOW path may credit, shaped as that path's own
 * ParsedBuff fields.
 *
 * The sonata lanes are disjoint by construction and must stay that way: the
 * window path (`sonata-buffs.js` → `buff-windows.js`) owns element / ATK /
 * skill-type DMG, and `conditional-buffs.js sonataConditionalContribution` owns
 * crit, amplify and DEF-ignore. So this returns ONLY the window path's buckets —
 * handing it a Crit Rate grant would double-count Trailblazing Star's +20%,
 * which the conditional path already credits.
 *
 * Two other exclusions, both deliberate:
 *   - `recipient: 'other'` grants. The game routes these to someone who is not
 *     the wielder (Chromatic Foam's 25% hand-off targets `TargetType 1`), and
 *     which teammate is not yet derived — crediting them to the wielder would
 *     be wrong in a way that inflates.
 *   - a scoped grant, for the same reason as on the weapon side: a window
 *     carries no room for "…but only on Heavy Attacks".
 *
 * A DERIVED grant is included once `sources` can answer its source attribute,
 * and silently skipped when it cannot — a window is a timeline entry, so there
 * is nowhere to surface an unplaced one; `foldExternalGrants` is the path that
 * keeps them visible.
 *
 * @returns {Array<{bonusPct, bonusKind, element, dmgType, duration, stacks, teamWide}>}
 */
export function sonataWindowGrants(grants, sources = {}) {
    const out = [];
    for (const grant of grants ?? []) {
        if (grant?.recipient) continue;
        if (grant?.scope) continue;
        const route = bucketForAttribute(grant?.attribute);
        if (!route) continue;
        const value = perStackValue(grant, sources);
        if (value == null || value === 0) continue;

        // crit / amplify / defIgnore belong to the other sonata lane and are
        // skipped here — crediting them in both would double them.
        if (!['dmgByElement', 'atkRatio', 'dmgBySkillType'].includes(route.bucket)) continue;
        const bonusKind = route.bucket === 'dmgByElement' ? 'element'
            : route.bucket === 'atkRatio' ? 'atk' : 'dmgType';
        const element = route.bucket === 'dmgByElement' ? Number(route.key) : null;
        const dmgType = route.bucket === 'dmgBySkillType' ? route.key : null;

        const window = {
            bonusPct: value,
            bonusKind, element, dmgType,
            duration: grant.durationSeconds ?? null,
            stacks: stackLimitOf(grant),
            teamWide: !!grant.teamWide,
            buffId: grant.buffId ?? null,
            triggerType: grant.triggerType ?? null,
        };
        // Rows differing only in buffId are stacks of one buff (Void Thunder ships its 2 stacks as 2 rows).
        const twin = out.find(entry => isSameWindowGrant(entry, window));
        if (twin) twin.stacks += window.stacks;
        else out.push(window);
    }
    return out;
}

function isSameWindowGrant(first, second) {
    return ['bonusPct', 'bonusKind', 'element', 'dmgType', 'duration', 'teamWide', 'triggerType']
        .every(field => first[field] === second[field]);
}

// The buckets the WINDOW path owns. Its complement is the conditional lane's,
// and the two must partition the grants exactly — a bucket in neither is
// dropped, a bucket in both is counted twice.
const WINDOW_LANE_BUCKETS = Object.freeze(['dmgByElement', 'atkRatio', 'dmgBySkillType']);

/**
 * The sonata-tier grants the CONDITIONAL path may credit — the exact complement
 * of `sonataWindowGrants`.
 *
 * That lane (`conditional-buffs.js sonataConditionalContribution`) owns crit,
 * amplify and DEF-ignore, and derived them by parsing the tier's English. The
 * text misses more than half of them: measured over the 11 tiers that state one,
 * it reads FIVE as zero outright (Eternal Radiance's 20% Crit Rate, Windward
 * Pilgrimage's 10%, Crown of Valor's 20% Crit DMG, Song of Feathered Trace's
 * 20%, Heart of Evil's Purge's 20% Crit DMG) and gets two more wrong by dropping
 * the stack multiplier (Lamp of Nether Road is 5% × 4) or a sibling grant
 * (Flamewing's Shadow ships the 20% twice).
 *
 * `teamWide` comes from the GRANT, never from the sentence — the same per-grant
 * rule the window path needed. Today no sonata crit grant is team-wide, so this
 * changes no distribution; it is here so that when one ships, the sentence
 * cannot overrule it.
 *
 * A crit grant the game SCOPES to damage types goes to the per-type buckets
 * (`critScopeTypes`); every other scoped grant is skipped, because an
 * amplify/DEF-ignore bucket here is a whole-build number with no room for
 * "…but only on Heavy Attacks".
 *
 * @returns {{critRate, critDmg, critRateBySkillType, critDmgBySkillType,
 *            amplifyAll, defIgnore, teamWide:{…}}|null}
 *          null when the tier states nothing in this lane (caller keeps text).
 */
export function sonataConditionalGrants(grants, sources = {}) {
    const empty = () => ({
        critRate: 0, critDmg: 0, amplifyAll: 0, defIgnore: 0,
        critRateBySkillType: {}, critDmgBySkillType: {},
    });
    const out = empty();
    const teamWide = empty();
    let found = false;
    for (const grant of grants ?? []) {
        if (grant?.recipient) continue;     // the incoming-resonator lane's
        const route = bucketForAttribute(grant?.attribute);
        if (!route || WINDOW_LANE_BUCKETS.includes(route.bucket)) continue;
        if (!(route.bucket in out)) continue;   // resistance mods route per-hit
        const value = grantValue(grant, sources);
        if (value == null || !Number.isFinite(value) || value === 0) continue;

        if (grant.scope) {
            // Only crit has somewhere to hold a scope, and only for the wielder:
            // the team lane carries whole-build numbers, so a team-wide scoped
            // crit grant would have to widen to be credited at all. None exists
            // today; if one ships it stays unclaimed here and the tier keeps its
            // text, which is the same answer as before this branch existed.
            const perType = PER_TYPE_CRIT_BUCKET[route.bucket];
            const scopedTypes = perType && !grant.teamWide ? critScopeTypes(grant.scope) : null;
            if (!scopedTypes) continue;
            found = true;
            for (const type of scopedTypes) {
                out[perType][type] = (out[perType][type] ?? 0) + value;
            }
            continue;
        }

        found = true;
        out[route.bucket] += value;
        if (grant.teamWide) teamWide[route.bucket] += value;
    }
    return found ? { ...out, teamWide } : null;
}

// The whole-build crit buckets → their per-damage-type counterparts. Only these
// two stats have a per-type home (formula.js reads them beside
// `dmgBonusBySkillType`); every other bucket in this lane is whole-build only.
const PER_TYPE_CRIT_BUCKET = Object.freeze({
    critRate: 'critRateBySkillType', critDmg: 'critDmgBySkillType',
});

/**
 * The formulaTypes a grant's scope names, or null when this engine cannot honour
 * the scope exactly.
 *
 * Refusing is the safe answer in both refusal cases, because an unhonoured scope
 * is a grant credited to hits the game does not give it to:
 *   - an ELEMENT scope has no per-type bucket to land in;
 *   - a damage tag we do not map (6, 9–12 are unmapped; #116) would filter to
 *     an empty list, and an empty list of skill types reads as "no restriction"
 *     everywhere downstream.
 */
function critScopeTypes(scope) {
    const types = scope?.damageTypes;
    if (!types?.length) return null;
    if (scope.elementTypes?.length) return null;
    const mapped = types.map(type => FORMULA_BY_DAMAGE_TYPE[type]);
    if (mapped.some(type => !type)) return null;
    return mapped;
}

/** A sonata tier's grants from the dataset, or null when there is no row. */
export function sonataExternalGrants(dataset, sonataId, pieces) {
    const tier = dataset?.externalBuffs?.sonatas?.[String(sonataId)]?.tiers?.[String(pieces)];
    return tier?.grants ?? null;
}

/**
 * The grants a weapon's passive applies at a refinement rank, or null when the
 * dataset carries no row for it (callers then fall back to the text reader).
 *
 * Only the CONDITIONAL grants are here. A weapon's unconditional leading stat
 * ("ATK is increased by 12%") is not in the game's ConfigDB at all — verified
 * across all 127 rank-1 rows — and stays with `weaponPassiveStats`.
 */
export function weaponExternalGrants(dataset, weaponId, rank = 1) {
    const entry = dataset?.externalBuffs?.weapons?.[String(weaponId)];
    if (!entry) return null;
    const clamped = Math.min(Math.max(Number(rank) || 1, 1), 5);
    return entry.ranks?.[String(clamped)] ?? null;
}

// Event 2 fires as a skill BEGINS (extract_external_buffs.py EVENT_SKILL_CAST).
// Only the genres whose casts map cleanly onto one skillType are read
// (CLAUDE.md, "`SkillGenre` is a THIRD enum").
const SKILL_CAST_EVENT = 2;
const CAST_TRIGGER_BY_SKILL_GENRE = Object.freeze({ 3: 'liberation', 4: 'intro' });
const WINDOWED_TEAM_BUCKETS = Object.freeze(['dmgByElement', 'dmgBySkillType']);

/**
 * A team grant the timeline can window (#8): fired by casting a genre, timed by
 * its own duration, landing in an element or skill-type DMG bucket. Returns its
 * window spec in team-sim's shape, or null for the flat residue.
 */
export function teamCastWindowOf(grant) {
    if (!grant?.teamWide || grant.recipientInflicts || grant.scope || grant.derived) return null;
    if (grant.triggerEvent !== SKILL_CAST_EVENT || !(grant.durationSeconds > 0)) return null;
    const triggers = (grant.triggerSkillGenres ?? []).map(genre => CAST_TRIGGER_BY_SKILL_GENRE[genre]);
    if (triggers.length !== 1 || !triggers[0]) return null;
    const route = bucketForAttribute(grant.attribute);
    if (!WINDOWED_TEAM_BUCKETS.includes(route?.bucket)) return null;
    const value = Number(grant.value);
    if (!(value > 0)) return null;
    return {
        bonusPct: value,
        bonusKind: route.bucket === 'dmgByElement' ? 'element' : 'unknown',
        element: route.bucket === 'dmgByElement' ? Number(route.key) : null,
        dmgType: route.bucket === 'dmgBySkillType' ? route.key : null,
        maxStacks: stackLimitOf(grant),
        triggerSkillType: triggers[0], triggerSkillKeys: null,
        seconds: grant.durationSeconds,
    };
}
