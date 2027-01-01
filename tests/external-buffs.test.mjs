/**
 * External buff grants read from the game's own tables (data/external-buffs.json).
 *
 *   node tests/external-buffs.test.mjs
 *
 * What this pins, and why each one is worth a test:
 *
 *  1. The game's attribute ids ARE our PROP ids. The whole routing rests on it —
 *     if they ever diverge, every grant lands in the wrong bucket at once.
 *  2. A grant reachable from SEVERAL trigger paths appears ONCE. Everbright
 *     Polestar's DEF-ignore is added by two passives (one listening for Tune
 *     Rupture - Shifting, one for Fusion Burst); emitting per path would double
 *     it, and inflation is the failure mode that looks like nothing is wrong.
 *  3. The SCOPE survives. The weapon states "the wielder's Resonance Liberation
 *     DMG ignores 32% DEF" as a DamageTypes requirement; dropping it would credit
 *     the ignore to Basic Attacks and to the Tune Break response as well.
 *  4. `stackLimit` is part of the VALUE. Kumokiri's Liberation bonus is "8%,
 *     stacking up to 3 times" — 24% at cap, which is what the sim credits.
 *  5. A SCOPED crit grant stays scoped. Flamewing's Shadow's two 20% Crit Rate
 *     rows are Heavy-only and Echo-only while its tooltip says a flat "20%", so
 *     the per-type buckets are the difference between crediting the grant and
 *     crediting it to every hit the wielder lands.
 */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { PROP, resolveTotalStats } from '../src/core/stats.js';
import {
    bucketForAttribute, foldExternalGrants, weaponExternalGrants, targetModApplies,
    sonataExternalGrants, sonataWindowGrants, derivedGrantValue, DERIVED_SOURCE,
    sonataConditionalGrants,
} from '../src/core/buffs/external-buffs.js';
import { incomingResonatorContribution } from '../src/core/buffs/conditional-buffs.js';
import { computeBuffWindows } from '../src/core/buffs/buff-windows.js';
import { computeDamage } from '../src/core/formula.js';
import { createBuild, setChain, setEcho } from '../src/core/build.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataset = JSON.parse(readFileSync(resolve(__dirname, '../data/wuwa-data.json'), 'utf8'));

let passed = 0, failed = 0;
function assert(name, cond) { if (cond) passed++; else { failed++; console.error(`  ✗ FAIL: ${name}`); } }

const names = dataset.externalBuffs?.attributeNames ?? {};

// ── 1. The game's attribute ids are our PROP ids ─────────────────────────────
{
    assert('attribute 7 is ATK (PROP.ATK_FLAT)', names[String(PROP.ATK_FLAT)] === 'Proto_Atk');
    assert('attribute 8 is Crit Rate (PROP.CRIT_RATE)', names[String(PROP.CRIT_RATE)] === 'Proto_Crit');
    assert('attribute 9 is Crit DMG (PROP.CRIT_DMG)', names[String(PROP.CRIT_DMG)] === 'Proto_CritDamage');
    assert('attribute 11 is Energy Regen (PROP.ENERGY_REGEN)',
        names[String(PROP.ENERGY_REGEN)] === 'Proto_EnergyEfficiency');
    assert('attribute 35 is Healing Bonus (PROP.HEALING_BONUS)',
        names[String(PROP.HEALING_BONUS)] === 'Proto_HealChange');
    // The element DMG bonuses sit at PROP.DMG_ELEMENT_BASE + elementId, the same
    // 22..27 = Glacio..Havoc mapping CLAUDE.md fixes for echo main stats.
    for (let element = 1; element <= 6; element++) {
        assert(`element ${element} DMG bonus is attribute ${PROP.DMG_ELEMENT_BASE + element}`,
            names[String(PROP.DMG_ELEMENT_BASE + element)] === `Proto_DamageChangeElement${element}`);
    }
    // The four skill-type ids are confirmed by the game's own substat names.
    const subName = (propId) => (dataset.echoSubStats ?? [])
        .find(stat => stat.propId === propId)?.name ?? null;
    assert('attribute 17 is the Basic Attack DMG substat', subName(PROP.DMG_BASIC) === 'Basic Attack DMG Bonus');
    assert('attribute 18 is the Heavy Attack DMG substat', subName(PROP.DMG_HEAVY) === 'Heavy Attack DMG Bonus');
    assert('attribute 14 is the Resonance Skill DMG substat', subName(PROP.DMG_SKILL) === 'Resonance Skill DMG Bonus');
    assert('attribute 19 is the Resonance Liberation DMG substat',
        subName(PROP.DMG_LIBERATION) === 'Resonance Liberation DMG Bonus');
}

// ── 2. Routing ───────────────────────────────────────────────────────────────
{
    assert('99 routes to defIgnore', bucketForAttribute(99).bucket === 'defIgnore');
    assert('23 routes to Fusion DMG bonus',
        bucketForAttribute(23).bucket === 'dmgByElement' && bucketForAttribute(23).key === 2);
    assert('30 routes to the target Fusion resistance',
        bucketForAttribute(30).bucket === 'resistanceByElement' && bucketForAttribute(30).key === 2);
    assert('19 routes to the liberation DMG type',
        bucketForAttribute(19).bucket === 'dmgBySkillType' && bucketForAttribute(19).key === 'liberation');
    assert('95 routes to the multiplicative amplify lane', bucketForAttribute(95).bucket === 'amplifyAll');
    // An attribute the damage pipeline does not model is a deliberate SKIP.
    assert('Proto_Energy (60) is not routed', bucketForAttribute(60) === null);
}

// ── 3. Everbright Polestar — dedupe, scope, and both grants present ──────────
{
    const grants = weaponExternalGrants(dataset, 21020076, 1) ?? [];
    assert('Everbright Polestar has exactly TWO grants at R1 (not four)', grants.length === 2);

    const defIgnore = grants.find(grant => grant.attribute === 99);
    const resistance = grants.find(grant => grant.attribute === 30);
    assert('…a 32% DEF ignore', Math.abs((defIgnore?.value ?? 0) - 0.32) < 1e-9);
    assert('…a -10% Fusion resistance (a shred, written as a negative)',
        Math.abs((resistance?.value ?? 0) + 0.10) < 1e-9);
    assert('…both lasting 8s', defIgnore?.durationSeconds === 8 && resistance?.durationSeconds === 8);
    assert('…both scoped to DamageType 2 (Resonance Liberation)',
        defIgnore?.scope?.damageTypes?.[0] === 2 && resistance?.scope?.damageTypes?.[0] === 2);

    // R5 walks the tooltip's own ladder.
    const r5 = weaponExternalGrants(dataset, 21020076, 5) ?? [];
    assert('R5 DEF ignore is 64%',
        Math.abs((r5.find(grant => grant.attribute === 99)?.value ?? 0) - 0.64) < 1e-9);

    const folded = foldExternalGrants(grants);
    assert('both land in targetMods, not in a stat bucket', folded.targetMods.length === 2);
    assert('nothing was left unplaced', folded.unplaced.length === 0);

    // The scope must actually gate: a Liberation hit takes it, a Basic does not.
    const ignoreMod = folded.targetMods.find(mod => mod.defIgnore);
    assert('the DEF ignore applies to a Liberation hit', targetModApplies(ignoreMod, 'liberation', 2));
    assert('…and NOT to a Basic Attack hit', !targetModApplies(ignoreMod, 'basic', 2));
    // A Tune Break response is not Liberation damage, which is why wiring this
    // must not move the gear-independent Tune Break anchor.
    assert('…and NOT to a Tune Break', !targetModApplies(ignoreMod, 'tuneBreak', 2));
}

// ── 4. Kumokiri — stack limit is part of the value, all six elements present ──
{
    const grants = weaponExternalGrants(dataset, 21010056, 1) ?? [];
    const liberation = grants.find(grant => grant.attribute === PROP.DMG_LIBERATION);
    assert('Kumokiri states 8% per stack', Math.abs((liberation?.value ?? 0) - 0.08) < 1e-9);
    assert('…stacking up to 3', liberation?.stackLimit === 3);

    const folded = foldExternalGrants(grants);
    assert('…so the credited Liberation bonus is 24% at cap',
        Math.abs((folded.dmgBySkillType.liberation ?? 0) - 0.24) < 1e-9);
    // "All-Attribute DMG Bonus" is shipped as SIX element rows, not one
    // standalone attribute — the reason routing has to be data-driven.
    for (let element = 1; element <= 6; element++) {
        assert(`…and the team bonus covers element ${element}`,
            Math.abs((folded.dmgByElement[element] ?? 0) - 0.24) < 1e-9);
    }
}

// ── 5. Coverage ──────────────────────────────────────────────────────────────
{
    const weapons = dataset.externalBuffs?.weapons ?? {};
    assert('the dataset carries external buffs for the weapon roster',
        Object.keys(weapons).length >= 90);
    // ~~A scoped grant that is NOT a target modifier has nowhere to go, so all
    // eight scoped-amplify weapons are left unplaced.~~ A scoped AMPLIFY does
    // have a per-hit home — `amplifyByElement`/`amplifyByType`, which
    // `sim.js weaponAmplifyScopes` turns into the same per-hit scopes the
    // sibling DEF-ignore grant of the very same weapon already uses — so seven
    // of the eight are now PLACED with their scope intact.
    //
    // Lux & Umbra is the one that stays, and it is the reason the guard exists:
    // it ships +24% scoped to Heavy, +24% scoped to Echo Skill and +24% scoped
    // to BOTH, which is the tooltip's "DMG Amplification on each attack is
    // capped at 24%" written as three mutually-exclusive BuffAction branches.
    // Summed that reads 72%. Overlapping scopes are the signature of a branch,
    // so the fold refuses the whole set and the weapon falls through to the text
    // reader exactly as before. The list is a CONTRACT: it may shrink, and
    // anything joining it must be understood, not absorbed.
    const KNOWN_UNPLACED = ['21030036'];
    const unplaced = Object.entries(weapons)
        .filter(([, entry]) => foldExternalGrants(entry.ranks?.['1'] ?? []).unplaced.length)
        .map(([id]) => id)
        .sort();
    assert(`exactly the known scoped-amplify weapons are unplaced (got ${unplaced.join(',')})`,
        unplaced.join(',') === [...KNOWN_UNPLACED].sort().join(','));

    // The seven that DO place must land in the bucket their scope names, keyed —
    // never widened into the whole-build `amplifyAll`, which is the failure
    // direction that inflates.
    const PLACED = {
        '21020046': { amplifyByElement: { 4: 0.10 } },   // Bloodpact's Pledge, team-wide Aero
        '21020086': { amplifyByElement: { 1: 0.28 } },   // Frostburn, Glacio
        '21020096': { amplifyByType: { heavy: 0.36 } },  // Azure Oath
        '21030056': { amplifyByType: { heavy: 0.30 } },  // Spectral Trigger
        '21040056': { amplifyByType: { basic: 0.20 } },  // Daybreaker's Spine
        '21040066': { amplifyByType: { echo: 0.32 } },   // Solsworn Ciphers
        '21050066': { amplifyByType: { echo: 0.32 } },   // Lethean Elegy
    };
    for (const [id, want] of Object.entries(PLACED)) {
        const folded = foldExternalGrants(weapons[id]?.ranks?.['1'] ?? []);
        for (const [bucket, entries] of Object.entries(want)) {
            for (const [key, value] of Object.entries(entries)) {
                assert(`${id}: ${bucket}[${key}] = ${value}`,
                    Math.abs((folded[bucket][key] ?? 0) - value) < 1e-9);
            }
        }
        assert(`${id}: the scoped amplify is NOT widened to amplifyAll`, folded.amplifyAll === 0);
        assert(`${id}: nothing left unplaced`, folded.unplaced.length === 0);
    }

    // A SCOPED CRIT on a weapon — the first one, shipped in 3.6. Thousandfold
    // Deliverance states "the Crit. Rate of Heavy Attack DMG is increased by
    // 12%" as attribute 8 scoped damageTypes:[1], gated in the data on Nature's
    // Order at 6 stacks. It lands in the per-type crit bucket formula.js reads
    // per hit, never in the whole-build critRate (which would pay every Basic,
    // Intro and Liberation too), and the weapon is no longer unplaced.
    const deliverance = foldExternalGrants(weapons['21010076']?.ranks?.['1'] ?? []);
    assert('Thousandfold Deliverance: 12% Crit Rate scoped to Heavy',
        Math.abs((deliverance.critRateBySkillType.heavy ?? 0) - 0.12) < 1e-9);
    assert('...and NOT widened into the whole-build critRate', deliverance.critRate === 0);
    assert('...its Heavy DEF ignore still routes per hit (15% x 2 stacks)',
        deliverance.targetMods.some(mod => Math.abs(mod.defIgnore - 0.30) < 1e-9 && mod.scope?.skillTypes?.includes('heavy')));
    assert('...and nothing is left unplaced', deliverance.unplaced.length === 0);
    // ~~The game's own row for its Crit DMG is 600 (6%) per stack, where the
    // tooltip says "4%, up to 24%" — data outranks tooltip.~~ The 600 was the
    // LAUNCH-DAY row: an export built from Content/Paks alone is version 3.6.0,
    // and the 3.6.15 hotfix under Client/Saved/Resources re-shipped db_buff with
    // 400/500/600/700/800 across ranks — exactly the tooltip, exactly the
    // maintainer's stat sheet (24% at 6 stacks, 4% each). The contradiction was
    // never data-vs-behaviour; it was a stale export. This pins the LIVE value.
    assert('...Crit DMG is 4% x 6 stacks = 24%, the 3.6.15 row and the tooltip agreeing',
        Math.abs(deliverance.critDmg - 0.24) < 1e-9);

    // THE TOOLTIP CAN BE WRONG IN THE OTHER DIRECTION TOO. Novaburst's row is
    // attribute 7, ModifierMagnitude [300], CalculationPolicy [1] (scale BASE),
    // 3 stacks — 3% of base ATK per stack — where the tooltip says "4%". At
    // 3.6.15, the row is live and the maintainer measured it in game
    // (2026-09-16): Aalto lv1 base 54 gained +1/+3/+4 over the weapon's own
    // secondary stat at 1/2/3 stacks, Chixia lv15 base 85 gained +2/+5/+7. Both
    // sets of floors admit only a per-stack value in (1.85%, 3.09%) resp.
    // (2.35%, 3.14%) of base — 3% fits, 4% is impossible for either. The
    // tooltip's "4%" is `WeaponConf.DescParams[].ArrayString[rank-1]`, a
    // hand-authored STRING the client substitutes into the sentence; it never
    // reads the buff row, so the two can disagree either way. The stat sheet is
    // the only arbiter, and this pins what it showed.
    const novaburst = foldExternalGrants(weapons['21030064']?.ranks?.['1'] ?? []);
    assert('Novaburst: 3% ATK x 3 stacks = 9% of BASE, the in-game measurement, not the tooltip\'s 12%',
        Math.abs(novaburst.atkRatio - 0.09) < 1e-9);
    assert('...and the 3 stacks are already folded (an at-cap value, like every stacking grant)',
        weapons['21030064'].ranks['1'].some(grant => grant.attribute === 7 && grant.stackLimit === 3 && Math.abs(grant.value - 0.03) < 1e-9));

    // Lux & Umbra's three branches must ALL be refused — a partial placement
    // would make hasPlaceableValue true and silently suppress the text fallback
    // that currently carries the weapon.
    const luxUmbra = foldExternalGrants(weapons['21030036']?.ranks?.['1'] ?? []);
    assert('Lux & Umbra: all three cap branches refused', luxUmbra.unplaced.length === 3);
    assert('Lux & Umbra: nothing placed into the amplify buckets',
        Object.keys(luxUmbra.amplifyByType).length === 0
        && Object.keys(luxUmbra.amplifyByElement).length === 0
        && luxUmbra.amplifyAll === 0);

    // A team-wide scoped amplify reaches the teamWide bundle too, keyed — the
    // wielder is one of "Resonators in the team", so it lands in both.
    const pledge = foldExternalGrants(weapons['21020046']?.ranks?.['1'] ?? []);
    assert('a team-wide scoped amplify is credited to the team bundle, keyed',
        Math.abs((pledge.teamWide.amplifyByElement[4] ?? 0) - 0.10) < 1e-9);
    // Whatever cannot be placed must still be READ by the text path, so the
    // weapon is never left with nothing at all.
    assert('every unplaced weapon still has a text effect to fall back on',
        unplaced.every(id => {
            const weapon = (dataset.weapons ?? []).find(entry => String(entry.id) === id);
            return typeof weapon?.effect === 'string' && weapon.effect.length > 0;
        }));
}

// ── 6. Sonata lane ───────────────────────────────────────────────────────────
{
    const sonatas = dataset.externalBuffs?.sonatas ?? {};
    assert('every sonata with a 5pc buff row is extracted', Object.keys(sonatas).length >= 30);

    // Trailblazing Star states TWO grants in one tier — the exact shape the text
    // parser cannot hold, since one ParsedBuff carries one value.
    const trail = sonataExternalGrants(dataset, 27, 5) ?? [];
    assert('Trailblazing Star yields BOTH of its grants', trail.length === 2);
    assert('…+20% Crit Rate for 8s',
        trail.some(g => g.attribute === PROP.CRIT_RATE && Math.abs(g.value - 0.2) < 1e-9 && g.durationSeconds === 8));
    assert('…and +20% Fusion DMG for 8s',
        trail.some(g => g.attribute === PROP.DMG_ELEMENT_BASE + 2 && Math.abs(g.value - 0.2) < 1e-9 && g.durationSeconds === 8));
    // Only the element half may reach the WINDOW path; the crit half belongs to
    // sonataConditionalContribution, and taking both would double it.
    const trailWindow = sonataWindowGrants(trail);
    assert('only the element half reaches the window path (crit is the other lane)',
        trailWindow.length === 1 && trailWindow[0].bonusKind === 'element' && trailWindow[0].element === 2);

    // Chromatic Foam: a self grant and a hand-off the game routes elsewhere.
    const foam = sonataExternalGrants(dataset, 28, 5) ?? [];
    assert('Chromatic Foam yields both of its grants', foam.length === 2);
    assert('…the self 10% Fusion DMG for 15s',
        foam.some(g => Math.abs(g.value - 0.1) < 1e-9 && g.durationSeconds === 15 && !g.recipient));
    // The 25% is the Outro→Intro transfer, and the GAME says so: the grant sits
    // behind an AddBuffTrigger whose EventType is the QTE handoff and whose
    // TargetType is that event's counterparty — the resonator swapping IN.
    // "Opponent" in `GetTargetByType` is not "the enemy"; `BuffEffectBase.Check`
    // fills it from whichever entity the firing event supplies.
    assert('…and the 25% routed to the INCOMING resonator',
        foam.some(g => Math.abs(g.value - 0.25) < 1e-9 && g.recipient === 'incoming'));
    assert('only the SELF grant reaches the window path', sonataWindowGrants(foam).length === 1);

    // Rejuvenating Glow buffs "all party members" — FormationPolicy says so.
    const glow = sonataExternalGrants(dataset, 7, 5) ?? [];
    assert('Rejuvenating Glow grants ATK', glow.some(g => g.attribute === PROP.ATK_FLAT));
    assert('…and is marked team-wide', glow.every(g => g.teamWide === true));

    // The trigger override must stay narrow: only a status inflict can never be
    // a cast. Rejuvenating Glow's DamageTrigger keeps the text's "upon healing",
    // which is what gates its team distribution.
    assert('Chromatic Foam\'s self grant fires on a status inflict',
        foam.find(g => !g.recipient)?.triggerType === 'BuffInstigatorTrigger');
    assert('Rejuvenating Glow does NOT fire on a status inflict (keeps its healing trigger)',
        glow.every(g => g.triggerType !== 'BuffInstigatorTrigger'));

    // Crown of Valor's 3-piece reaches its grants through TargetType 2
    // (Instigator). For a SELF-applied shield the instigator is the wielder, so
    // these are self grants — the tooltip agrees ("increase the Resonator's
    // ATK…"), EventType 7 is fired by CharacterShieldComponent with its OWN buff
    // component, and the CD/stack values match the sentence exactly.
    const crown = sonataExternalGrants(dataset, 20, 3) ?? [];
    assert('Crown of Valor 3pc grants ATK and Crit DMG', crown.length === 2);
    assert('…6% ATK, 4s, 5 stacks',
        crown.some(g => g.attribute === PROP.ATK_FLAT && Math.abs(g.value - 0.06) < 1e-9
            && g.durationSeconds === 4 && g.stackLimit === 5));
    assert('…4% Crit DMG, 4s, 5 stacks',
        crown.some(g => g.attribute === PROP.CRIT_DMG && Math.abs(g.value - 0.04) < 1e-9
            && g.durationSeconds === 4 && g.stackLimit === 5));
    assert('…and both are SELF, not unrouted', crown.every(g => !g.recipient));

    // With that settled, nothing in the sonata tables is left unrouted: every
    // grant is either the wielder's or the incoming resonator's.
    const unrouted = [];
    for (const [id, entry] of Object.entries(sonatas)) {
        for (const [pieces, tier] of Object.entries(entry.tiers ?? {})) {
            for (const grant of tier.grants ?? []) {
                if (grant.recipient && grant.recipient !== 'incoming') {
                    unrouted.push(`${id}/${pieces}`);
                }
            }
        }
    }
    assert(`no sonata grant is left unrouted (got ${unrouted.join(',') || 'none'})`, unrouted.length === 0);

    // ── DERIVED magnitudes: the FORMULA, not the raw number ─────────────────
    // `CalculationPolicy[0]` 2/4/9 means the magnitude is a coefficient in a
    // runtime formula, not a percentage. The client evaluates it in
    // `BaseAttributeComponent.Cbr`: subtract Min (policy[5]), divide by Ratio
    // (policy[6]), multiply by the magnitude, cap at Max (policy[7]).
    //
    // Every one of these expected values is the SET'S OWN TOOLTIP, so the
    // arithmetic is checked against the game's words rather than against
    // itself. Reading the magnitude flat instead put a HEALER at 3.6M damage on
    // the team page — 21x her real output.
    const halo = sonataExternalGrants(dataset, 25, 5) ?? [];
    const atkGrant = halo.find(grant => grant.attribute === PROP.ATK_FLAT);
    assert('Halo of Starry Radiance\'s ATK grant is marked derived', atkGrant?.derived === true);
    assert('…and its raw magnitude really is the absurd one (2000%)',
        Math.abs((atkGrant?.value ?? 0) - 20) < 1e-9);
    // "every 1% of Off-Tune Buildup Rate grants a 0.2% ATK increase … up to
    // 25%". Off-Tune Buildup Rate is 10000 (100%) on all 2,740 baseproperty
    // rows and nothing raises it, so this resolves with no caller input at all.
    assert('…but resolves to the tooltip\'s 20% ATK',
        Math.abs(derivedGrantValue(atkGrant) - 0.20) < 1e-9);
    const haloFolded = foldExternalGrants(halo);
    assert('…which is what lands in the ATK bucket',
        Math.abs(haloFolded.atkRatio - 0.20) < 1e-9);
    assert('…with nothing left unplaced', haloFolded.unplaced.length === 0);
    assert('…and the sonata window path carries it too',
        sonataWindowGrants(halo).some(grant => grant.bonusKind === 'atk'
            && Math.abs(grant.bonusPct - 0.20) < 1e-9));

    // Song of Feathered Trace: "0.1% ATK … for every 1% of the Resonator's
    // Energy Regen, up to 25%". 100% Energy Regen is 10000 in the game's fixed
    // point, so the floor is 10% and the cap binds at 250% ER.
    const feathered = (sonataExternalGrants(dataset, 33, 5) ?? [])
        .find(grant => grant.derived);
    for (const [regen, expected] of [[1.00, 0.10], [1.80, 0.18], [2.50, 0.25], [4.00, 0.25]]) {
        assert(`Song of Feathered Trace at ${regen * 100}% ER → ${expected * 100}% ATK`,
            Math.abs(derivedGrantValue(feathered,
                { [DERIVED_SOURCE.ENERGY_REGEN]: regen * 10000 }) - expected) < 1e-9);
    }

    // Pact of Neonlight Leap: "each point of Tune Break Boost the incoming
    // Resonator has additionally increases their ATK by 0.3%, up to 15%". Its
    // Ratio is 1, not 100 — the game divides a PERCENT source by 100 and a
    // POINT source by 1, so the Ratio itself says which kind of quantity the
    // source is.
    const pact = (sonataExternalGrants(dataset, 24, 5) ?? []).find(grant => grant.derived);
    assert('Pact of Neonlight Leap counts POINTS, not percent',
        pact?.calculationPolicy?.[6] === 1);
    for (const [points, expected] of [[0, 0], [10, 0.03], [40, 0.12], [50, 0.15], [90, 0.15]]) {
        assert(`Pact of Neonlight Leap at ${points} Tune Break Boost → ${expected * 100}% ATK`,
            Math.abs(derivedGrantValue(pact,
                { [DERIVED_SOURCE.TUNE_BREAK_BOOST]: points }) - expected) < 1e-9);
    }

    // A source the caller cannot supply stays VISIBLE. Crediting it as zero
    // would be a silent under-read; unplaced is a number someone can look at.
    const noSource = foldExternalGrants([feathered, pact]);
    assert('a derived grant with no source value stays unplaced',
        noSource.unplaced.length === 2 && noSource.atkRatio === 0);

    // Roster-wide: every derived grant must be a shape this formula can read.
    // Vow for Tomorrow (40) is the exception: mode 2 (a flat add), and it needs a
    // wearer who heals the team AND deducts their own HP, which the sim does not
    // check. It must stay unplaced, or every wearer would be paid 10%+ ungated.
    const vow = sonatas['40'].tiers['5'].grants;
    const regen = { [DERIVED_SOURCE.ENERGY_REGEN]: 10000 };
    assert('Vow for Tomorrow is refused, not credited ungated', vow.length === 6
        && vow.every(grant => grant.calculationPolicy[0] === 2)
        && sonataWindowGrants(vow, regen).length === 0
        && foldExternalGrants(vow, undefined, regen).unplaced.length === 6);
    const unreadable = [];
    for (const [id, entry] of Object.entries(sonatas).filter(([sonataId]) => sonataId !== '40')) {
        for (const [pieces, tier] of Object.entries(entry.tiers ?? {})) {
            for (const grant of (tier.grants ?? []).filter(one => one.derived)) {
                const value = derivedGrantValue(grant, {
                    [DERIVED_SOURCE.ENERGY_REGEN]: 10000,
                    [DERIVED_SOURCE.TUNE_BREAK_BOOST]: 10,
                });
                // A readable grant is a real, bounded fraction — never the
                // order-of-magnitude number the raw magnitude would have given.
                if (!(value > 0 && value <= 1)) unreadable.push(`${id}/${pieces}`);
            }
        }
    }
    assert(`every derived grant resolves to a sane fraction (bad: ${unreadable.join(',') || 'none'})`,
        unreadable.length === 0);

    // The transfer must reach the incoming-resonator lane, which is what
    // actually pays it. The text reader scored ZERO here for as long as it has
    // existed, because the tier writes the value BEFORE the stat.
    const denia = dataset.resonators.find(entry => entry.id === 1211);
    let build = setChain(createBuild(denia), 0);
    [4, 3, 3, 1, 1].forEach((cost, index) => {
        build = setEcho(build, index, { id: null, cost, level: 25, mainStat: null, subStats: [], sonataId: 28 });
    });
    const transfer = incomingResonatorContribution(build, dataset, denia);
    assert('Chromatic Foam hands the incoming resonator 25% Fusion DMG',
        Math.abs((transfer.dmgByElement?.[2] ?? 0) - 0.25) < 1e-9);
    assert('…and does not also hand over the wielder\'s own 10%',
        Math.abs((transfer.dmgByElement?.[2] ?? 0) - 0.35) > 1e-9);
}

// ── LANE 4: the conditional lane reads the tables too ──────────────────────
//
// `sonataConditionalGrants` is the exact COMPLEMENT of `sonataWindowGrants`:
// between them they must partition a tier's grants, because a bucket in neither
// is dropped and a bucket in both is counted twice.
{
    const both = [];
    for (const [id, entry] of Object.entries(dataset.externalBuffs?.sonatas ?? {})) {
        for (const [pieces, tier] of Object.entries(entry.tiers ?? {})) {
            const grants = tier.grants ?? [];
            const window = sonataWindowGrants(grants);
            const conditional = sonataConditionalGrants(grants);
            // A tier's crit can only be claimed by ONE lane.
            const windowHasCrit = window.some(g => g.bonusKind === 'crit');
            if (windowHasCrit && conditional) both.push(`${id}/${pieces}`);
        }
    }
    assert(`no sonata grant is claimed by BOTH lanes (${both.join(',') || 'none'})`, both.length === 0);

    // The five tiers the TEXT reader scored as zero. Each value is the set's own
    // tooltip; every one of them was silently missing before the data path.
    // Resolved BY NAME: a set's numeric id is not stable knowledge and guessing
    // one silently tests a different set.
    const sonataNamed = (name) => dataset.sonatas.find(one => one.name === name)?.id ?? null;
    const zeroedByText = [
        ['Eternal Radiance', 5, 'critRate', 0.20],
        ['Windward Pilgrimage', 5, 'critRate', 0.10],
        ['Crown of Valor', 3, 'critDmg', 0.20],
        ['Song of Feathered Trace', 5, 'critRate', 0.20],
        ["Heart of Evil's Purge", 5, 'critDmg', 0.20],
    ];
    for (const [name, pieces, bucket, expected] of zeroedByText) {
        const id = sonataNamed(name);
        const lane = sonataConditionalGrants(sonataExternalGrants(dataset, id, pieces));
        assert(`${name} ${pieces}pc: ${bucket} reads ${expected * 100}% from the tables`,
            id != null && lane != null && Math.abs(lane[bucket] - expected) < 1e-9);
    }

    // Lamp of Nether Road is 5% x 4 stacks; the sentence carries only the 5%.
    const lamp = sonataConditionalGrants(sonataExternalGrants(dataset, sonataNamed('Lamp of Nether Road'), 5));
    assert('a stacking crit grant is credited at cap (5% x 4), not per stack',
        lamp != null && Math.abs(lamp.critRate - 0.20) < 1e-9);

    // teamWide comes from the GRANT. No sonata crit grant is team-wide today, so
    // this pins the CURRENT truth rather than a hoped-for one — if one ships,
    // this test says so instead of a sentence quietly deciding.
    let teamWideCrit = 0;
    for (const entry of Object.values(dataset.externalBuffs?.sonatas ?? {})) {
        for (const tier of Object.values(entry.tiers ?? {})) {
            const lane = sonataConditionalGrants(tier.grants ?? []);
            if (lane && (lane.teamWide.critRate || lane.teamWide.critDmg)) teamWideCrit++;
        }
    }
    assert('no sonata crit grant is team-wide (per the tables, not the prose)', teamWideCrit === 0);
}

// ── A crit value the game SCOPES to a damage type ────────────────────────────
//
// `ExtraEffectRequirements` type 12 (DamageTypes) scopes a grant to the game's
// own 0..5 tag, and two sonata tiers use it for Crit Rate. Their tooltips state
// the value flatly, so the text reader credits it to every hit the wielder
// lands — an over-credit the DATA can see and the whole-build `critRate` stat
// cannot express. The per-type buckets are where it goes.
{
    const sonataNamed = (name) => dataset.sonatas.find(one => one.name === name)?.id ?? null;
    const laneFor = (name, pieces) =>
        sonataConditionalGrants(sonataExternalGrants(dataset, sonataNamed(name), pieces));

    // Flamewing's Shadow states BOTH halves and scopes each one:
    // "Dealing Echo Skill DMG increases Heavy Attack Crit. Rate by 20% for 6s.
    //  Dealing Heavy Attack DMG increases Echo Skill Crit. Rate by 20% for 6s."
    const flamewing = laneFor("Flamewing's Shadow", 3);
    assert("Flamewing's Shadow: 20% Crit Rate on Heavy Attacks",
        Math.abs((flamewing?.critRateBySkillType.heavy ?? 0) - 0.20) < 1e-9);
    assert("Flamewing's Shadow: 20% Crit Rate on Echo Skills",
        Math.abs((flamewing?.critRateBySkillType.echo ?? 0) - 0.20) < 1e-9);
    assert("Flamewing's Shadow: nothing lands in the whole-build crit stat",
        flamewing?.critRate === 0 && flamewing?.critDmg === 0);

    // Sound of True Name scopes its only crit grant, so the whole tier's crit is
    // Echo-Skill-only: "increases the Resonator's Echo Skill Crit. Rate by 20%".
    const trueName = laneFor('Sound of True Name', 5);
    assert('Sound of True Name: 20% Crit Rate on Echo Skills only',
        Math.abs((trueName?.critRateBySkillType.echo ?? 0) - 0.20) < 1e-9
        && Object.keys(trueName?.critRateBySkillType ?? {}).length === 1
        && trueName?.critRate === 0);

    // NOT SILENTLY DROPPED. Every scoped crit grant in the tables reaches a
    // per-type bucket — the count is the contract, so a set shipping a shape the
    // routing cannot honour fails here instead of falling back to its prose.
    let scopedCritGrants = 0, creditedPerType = 0;
    for (const entry of Object.values(dataset.externalBuffs?.sonatas ?? {})) {
        for (const tier of Object.values(entry.tiers ?? {})) {
            for (const grant of tier.grants ?? []) {
                const route = bucketForAttribute(grant.attribute);
                if (grant.scope && (route?.bucket === 'critRate' || route?.bucket === 'critDmg')) scopedCritGrants++;
            }
            const lane = sonataConditionalGrants(tier.grants ?? []);
            creditedPerType += Object.keys(lane?.critRateBySkillType ?? {}).length
                + Object.keys(lane?.critDmgBySkillType ?? {}).length;
        }
    }
    assert(`all ${scopedCritGrants} scoped sonata crit grants reach a per-type bucket`,
        scopedCritGrants === 3 && creditedPerType === scopedCritGrants);

    // REFUSALS, on synthetic grants — the data ships neither shape today, and
    // both would be credited to hits the game excludes if they were let through.
    // An empty skill-type list is the dangerous one: everywhere downstream reads
    // "no types" as "no restriction".
    const unknownTag = sonataConditionalGrants([
        { attribute: 8, value: 0.2, stackLimit: 1, scope: { damageTypes: [6] } }]);
    assert('a crit grant scoped to an UNMAPPED damage tag is refused, not widened',
        unknownTag === null);
    const elementScoped = sonataConditionalGrants([
        { attribute: 8, value: 0.2, stackLimit: 1, scope: { elementTypes: [2] } }]);
    assert('a crit grant scoped to an ELEMENT is refused (no per-element crit bucket)',
        elementScoped === null);
    const teamScoped = sonataConditionalGrants([
        { attribute: 8, value: 0.2, stackLimit: 1, teamWide: true, scope: { damageTypes: [1] } }]);
    assert('a TEAM-WIDE scoped crit grant is left to the text (the team lane is whole-build)',
        teamScoped === null);

    // END TO END: the wielder's build total is untouched and the Heavy bucket
    // holds the grant. 0.13 (Aemeath's base + tree) is what she reads with no
    // echoes at all — before this lane she read 0.33 on every hit.
    const flame = dataset.sonatas.find(one => one.name === "Flamewing's Shadow");
    const aemeath = dataset.resonators.find(one => one.name === 'Aemeath');
    const pool = dataset.echoes.filter(echo => (echo.sonataIds ?? []).includes(flame.id));
    let build = createBuild(aemeath);
    for (let slot = 0; slot < 3; slot++) {
        build = setEcho(build, slot, { id: pool[slot].id, sonataId: flame.id, level: 25, cost: pool[slot].cost });
    }
    const bare = resolveTotalStats(createBuild(aemeath), dataset);
    const worn = resolveTotalStats(build, dataset);
    assert('wearing Flamewing does not raise the build-wide Crit Rate',
        Math.abs(worn.critRate - bare.critRate) < 1e-9);
    assert('…and the 20% is in the Heavy bucket instead',
        Math.abs((worn.critRateBySkillType.heavy ?? 0) - 0.20) < 1e-9);

    // The formula is the only place it is spent, and only on a matching hit.
    const hit = (skillType) => computeDamage({
        stats: worn, target: { level: 90, resistances: {} },
        skill: { skillType, multiplier: 1, scaling: 'atk', element: 2 },
    });
    assert('a Heavy hit crits 20pp more often than the build-wide rate',
        Math.abs(hit('heavy').breakdown.critRate - (worn.critRate + 0.20)) < 1e-9);
    assert('a Basic hit does not', Math.abs(hit('basic').breakdown.critRate - worn.critRate) < 1e-9);
    assert('and a Heavy hit therefore deals more than a Basic of the same multiplier',
        hit('heavy').expected > hit('basic').expected);
}

// ── A weapon trigger's SCOPE is not its grant's RECIPIENT ───────────────────
//
// `TriggerPreset[0] === '1'` says a TEAMMATE MAY FIRE the passive;
// `InstigatorType` says who receives what it grants ('Owner' the wielder,
// 'Attacker' whoever fired it). Only both together mean team-wide. Phasic
// Homogenizer and Boson Astrolabe are the counterexample the game ships: "After
// a Resonator in the team casts a Tune Break skill, it grants … TO THE WIELDER"
// — team trigger, self grant. Reading the preset alone handed their buffs to
// all three members.
{
    const teamWideAt = (weaponId) => (weaponExternalGrants(dataset, weaponId, 1) ?? [])
        .some(grant => grant.teamWide);
    const named = (name) => dataset.weapons.find(weapon => weapon.name === name)?.id ?? null;

    for (const name of ['Phasic Homogenizer', 'Boson Astrolabe']) {
        const id = named(name);
        assert(`${name}: a team TRIGGER does not make its grant team-wide`,
            id != null && !teamWideAt(id));
    }
    for (const name of ['Kumokiri', 'Forged Dwarf Star']) {
        const id = named(name);
        assert(`${name}: names the team in its tooltip AND is team-wide`,
            id != null && teamWideAt(id));
    }
    // Every team-wide weapon must actually say so in its own tooltip. This is
    // the roster-wide guard: the mechanism is data, but the tooltip is the
    // independent witness, and they may not disagree.
    const TEAM_PHRASE = /resonators? in the team|all team|teammates?|party members?|all resonators|other resonators|nearby resonators/i;
    const silent = [];
    for (const [weaponId, entry] of Object.entries(dataset.externalBuffs?.weapons ?? {})) {
        if (!(entry.ranks?.['1'] ?? []).some(grant => grant.teamWide)) continue;
        const weapon = dataset.weapons.find(one => one.id === Number(weaponId));
        if (!TEAM_PHRASE.test(String(weapon?.effect ?? ''))) silent.push(weapon?.name ?? weaponId);
    }
    assert(`every team-wide weapon names the team in its tooltip (${silent.join(',') || 'none'})`,
        silent.length === 0);
}

// ── LANE 5: the echo MAIN-SLOT passive ──────────────────────────────────────
//
// "The Resonator with this Echo equipped in the main slot gains 12% Fusion DMG
// Bonus and 12% Resonance Liberation DMG Bonus." Always on, no trigger. Thirty
// echoes state one and the engine credited NONE, so every carry running a
// cost-4 main echo was short roughly 12% element plus 12% skill-type DMG.
{
    const withMain = dataset.echoes.filter(echo => echo.activeSkill?.mainSlotBuffs);
    // 32 since 3.7: Reminiscence: Suhsin the Inevitable (+10% Electro DMG Bonus)
    // and Formrender (+10% Energy Regen), both through the value cross-check.
    // 36 since 4.0 (each through the value cross-check): Ceto, Reminiscence: Satoris, and
    // both Wreckborn Sirens.
    assert(`36 echoes carry a main-slot passive (got ${withMain.length})`, withMain.length === 36);

    // THE CROSS-CHECK, RE-DERIVED HERE. The extractor supplies values and the
    // description supplies the gate; the warrant for crediting either is that
    // they AGREE. Re-deriving it in the test rather than trusting the pipeline
    // is the point — if preprocess ever stops checking, this fails.
    const mismatched = [];
    for (const echo of withMain) {
        const active = echo.activeSkill;
        const sentence = String(active.desc ?? '').split(/\n+|(?<=[.!])\s+/)
            .find(part => /equipped in (?:the|their) main slot/i.test(part));
        const params = active.params?.[active.params.length - 1] ?? [];
        const stated = [];
        for (const match of String(sentence ?? '').matchAll(/\{(\d+)\}/g)) {
            const percent = String(params[Number(match[1])] ?? '').match(/^([\d.]+)\s*%/);
            if (percent) stated.push(Math.round(Number(percent[1]) * 1e4));
        }
        const got = active.mainSlotBuffs.grants.map(grant => Math.round(grant.value * 1e6));
        const key = (list) => list.slice().sort((left, right) => left - right).join(',');
        if (key(stated) !== key(got)) mismatched.push(echo.name);
    }
    assert(`every credited passive matches its own sentence (${mismatched.join(',') || 'none'})`,
        mismatched.length === 0);

    // The five the cross-check must REFUSE. Each is a different way the data and
    // the prose disagree, and crediting any of them would over-credit.
    for (const name of ['Glacio Dreadmane',            // no main-slot sentence — that row is its mid-air bonus
                        'Reminiscence: Fleurdelys',    // 3 rows for 1 stated value (the Rover/Cartethyia branch)
                        'Twin Nova: Collapsar Blade',  // 3 rows for 2 stated values
                        'Nightmare: Lampylumen Myriad' // states a Coordinated Attack bonus that is no attribute row
                       ]) {
        const echo = dataset.echoes.find(one => one.name === name);
        assert(`${name}: refused rather than guessed at`,
            echo != null && !echo.activeSkill?.mainSlotBuffs);
    }

    // Sigillum is the one restriction the game states ONLY in prose — its 25%
    // Liberation row is identical in shape to Lioness of Glory's 12%.
    const sigillum = dataset.echoes.find(one => one.name === 'Sigillum');
    const aemeath = dataset.resonators.find(one => one.name === 'Aemeath');
    assert('Sigillum is gated to Aemeath by name',
        sigillum?.activeSkill?.mainSlotBuffs?.requiresResonatorId === aemeath.id);

    const equip = (resonatorId, echoName, slot = 0) => {
        const resonator = dataset.resonators.find(one => one.id === resonatorId);
        const echo = dataset.echoes.find(one => one.name === echoName);
        let build = createBuild(resonator);
        build.level = 90;
        [4, 3, 3, 1, 1].forEach((cost, index) => {
            build = setEcho(build, index, { id: index === slot ? echo.id : null, cost,
                level: 25, sonataId: null, mainStat: null, subStats: [] });
        });
        return resolveTotalStats(build, dataset);
    };
    const AEMEATH = aemeath.id, DENIA = dataset.resonators.find(one => one.name === 'Denia').id;

    // Lioness of Glory: 12% Fusion + 12% Resonance Liberation, its own tooltip.
    const lioness = equip(AEMEATH, 'Lioness of Glory');
    assert('Lioness of Glory grants its wielder 12% Fusion DMG',
        Math.abs((lioness.dmgBonusByElement[2] ?? 0) - 0.12) < 1e-9);
    assert('…and 12% Resonance Liberation DMG',
        Math.abs((lioness.dmgBonusBySkillType.liberation ?? 0) - 0.12) < 1e-9);

    // SLOT 0 ONLY — "main slot" is what the sentence says, and what the echo
    // skill itself already assumes (sim.js resolveEchoSkill).
    const offSlot = equip(AEMEATH, 'Lioness of Glory', 1);
    assert('an echo in slot 1 grants no main-slot passive',
        (offSlot.dmgBonusByElement[2] ?? 0) === 0
        && (offSlot.dmgBonusBySkillType.liberation ?? 0) === 0);

    // The name gate, both ways.
    assert('Sigillum pays Aemeath its 25% Resonance Liberation DMG',
        Math.abs((equip(AEMEATH, 'Sigillum').dmgBonusBySkillType.liberation ?? 0) - 0.25) < 1e-9);
    assert('…and pays a different resonator nothing',
        (equip(DENIA, 'Sigillum').dmgBonusBySkillType.liberation ?? 0) === 0);
}

// ── Moongazer's Sigil: two routes to ONE DEF ignore (#119) ───────────────────
// Five Shield stacks of 7.2 % and the Intro's immediate 36 % are never paid
// together: the Shield buff is inhibited while the Intro buff's tag is held.
{
    const sigil = dataset.weapons.find(weapon => weapon.name === "Moongazer's Sigil").id;
    [0.36, 0.42, 0.48, 0.54, 0.60].forEach((cap, index) => {
        const ignores = foldExternalGrants(weaponExternalGrants(dataset, sigil, index + 1)).targetMods
            .reduce((sum, mod) => sum + (mod.defIgnore ?? 0), 0);
        assert(`Moongazer's Sigil R${index + 1} ignores ${cap * 100} % DEF, once (got ${ignores})`, Math.abs(ignores - cap) < 1e-9);
    });
}

// ── A set buff the game ends off field does not outlive the swap (#171) ──────
// Removal tags on the buff row: 31000024011/12 and 31000039003 need the on-field tag.
{
    const ending = Object.entries(dataset.externalBuffs.sonatas).flatMap(([id, { tiers }]) =>
        Object.values(tiers).flatMap(tier => tier.grants.filter(grant => grant.endsOffField).map(grant => `${id}:${grant.buffId}`)));
    assert(`only sets 24 and 39 state a grant that ends off field (${ending})`,
        ending.join() === '24:31000024011,24:31000024012,39:31000039003');

    const wearing = sonataId => ({ resonatorId: 1404, echoes: Array.from({ length: 5 }, () => ({ sonataId })) });
    const steps = [{ index: 0, skillType: 'basic', startTime: 0, endTime: 1, gameStartTime: 0, gameEndTime: 1 }];
    const carried = (data, sonataId, skillType) =>
        computeBuffWindows(wearing(sonataId), data, steps, null, {}, [{ skillType, gameEndTime: -1 }]).length;
    assert('Sierra Gale, which only time ends, is carried', carried(dataset, 4, 'intro') === 1);
    const sierraEndsOffField = structuredClone({ sonatas: dataset.sonatas, resonators: [], externalBuffs: { sonatas: dataset.externalBuffs.sonatas } });
    sierraEndsOffField.externalBuffs.sonatas['4'].tiers['5'].grants[0].endsOffField = true;
    assert('the same grant with a removal tag is not', carried(sierraEndsOffField, 4, 'intro') === 0);
    assert('Lingering Tunes, "While on the field", is not', carried(dataset, 9, 'outro') === 0);
}

console.log(`external-buffs: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
