import { RESOURCE_DEFS } from '../../src/core/rotation-rules.js';
import { extractDurationSeconds, parseEffectsFromDesc } from './effects.mjs';

/**
 * The description a skill node's effects are parsed from, or '' to skip it. An
 * Outro node's grants are the OUTRO lane's when `outroBuffs` carries them
 * (CLAUDE.md, "Team-buff paths are disjoint"); read as skill-node effects too
 * they were a second, self-targeted copy — live on Hsin, inert elsewhere. A
 * REFUSED amplify grant (`outroBuffRefusals`, kind 'amplify') is still the outro
 * lane's: reading it here would hand the wielder the grant the outro lane
 * refused. A refused stat or enemy-side grant is not an amplify the lane could
 * ever carry, so it does not take the node away from the text (Phoebe's
 * Absolution multiplier lives there).
 */
function skillNodeDesc(def, resonator) {
    const outroLaneOwns = resonator.outroBuffs?.length
        || resonator.outroBuffRefusals?.some(refusal => refusal.kind === 'amplify');
    if (def?.skillType === 'outro' && outroLaneOwns) return '';
    return def?.desc ?? '';
}

/**
 * The window of a skill-node effect re-anchored onto its own node's casts.
 *
 * A value scaled by what a cast CONSUMES belongs to that cast and to no other,
 * so its window is 'thisCast'. 'persist' would be wrong in both directions
 * there: its castMatch check reads strictly EARLIER steps, so the effect would
 * be dark on the very cast it is for unless some sibling key happened to fire
 * first, and live on every step after it.
 *
 * A HELD count of a CURATED gauge needs no window either: it is zero until the
 * gauge is granted and again once it is spent (Luuk Herssen's Endnotes
 * clause), and `nodeSeconds` is the first duration anywhere in the node, which
 * for him is an unrelated 25s Tune Strain. An uncurated gauge is excluded:
 * scaleEffect credits it an assumed 1 stack, which a persist window would hold
 * on for the whole rotation.
 */
function skillNodeWindow(stackTrigger, nodeSeconds, resonatorId) {
    if (stackTrigger?.consumed === true) return { type: 'thisCast' };
    const curated = (RESOURCE_DEFS[resonatorId] ?? []).some(gauge =>
        gauge.name.toLowerCase() === String(stackTrigger?.resource).toLowerCase());
    if (stackTrigger?.type === 'resource' && curated) return { type: 'persist' };
    return nodeSeconds != null ? { type: 'seconds', seconds: nodeSeconds } : { type: 'persist' };
}

/**
 * Skill-node effects (2026-08-10): give each resonator its `skillNodeEffects`.
 * A buff the game states INSIDE a Resonance Liberation / Resonance Skill /
 * Forte Circuit node was never read at all: parseEffectsFromDesc ran on
 * inherentSkills and resonanceChain only, so an effect whose source is a
 * CAST had nowhere to live. Chisa's "Woven Myriad - Convergence" (+120% on
 * her whole Sawring chain, granted by her own Liberation) is the live case,
 * and it is worth ~24% of her shortfall against the external benchmark.
 *
 * Two things make this structural rather than a wider prose sweep, and both
 * matter more than the parsing itself:
 *
 *  1. THE UNIT IS THE NODE, NOT THE SKILL KEY. One node's description is
 *     shared by every key derived from it — Chisa's 28 keys carry only 5
 *     distinct descriptions, 11 of them sharing the Forte text — so parsing
 *     per key would multiply one clause elevenfold. Keys are grouped by
 *     description and each node is parsed exactly once.
 *
 *  2. THE TRIGGER COMES FROM WHERE THE TEXT LIVES, not from the prose. An
 *     effect stated in a node is granted by CASTING that node; that is a
 *     structural fact about the data, not a reading of English. The parser's
 *     "unconditional / always-on" default is correct for a chain or inherent
 *     node (both are passive) and wrong here, so an untriggered effect is
 *     re-anchored onto a castMatch over the node's OWN keys, for the
 *     duration the node states. An effect the parser DID find a trigger for
 *     keeps it — that came from real text.
 *
 * Slot keys are `SK{node}.{index}`, a NEW namespace: `S`/`IH` keys are
 * frozen before effect-overrides.json and saved builds' effectStacks read
 * them (CLAUDE.md), and nothing here renumbers either.
 *
 * Shared with tools/effect-slot-pins.mjs, whose replay must build the same nodes.
 */
export function addSkillNodeEffects(resonators, autoSkillMap) {
    for (const resonator of resonators) {
        const rid = String(resonator.id);
        const byDesc = new Map();
        for (const [key, def] of Object.entries(autoSkillMap[rid] ?? {})) {
            const desc = skillNodeDesc(def, resonator);
            if (!desc) continue;
            if (!byDesc.has(desc)) byDesc.set(desc, []);
            byDesc.get(desc).push(key);
        }
        const nodes = [];
        for (const [desc, keys] of byDesc) {
            const parsed = parseEffectsFromDesc(desc, resonator.name) ?? [];
            if (!parsed.length) continue;
            const nodeSeconds = extractDurationSeconds(desc);
            const effects = parsed.map(effect => {
                // Already triggered by something the text stated — leave it be.
                if (effect.trigger && effect.trigger.type !== 'none') return effect;
                return {
                    ...effect,
                    // `trigger.skillKeys` is what the matcher reads (buffs.js
                    // castMatchFiredBefore) — which casts FIRE this effect.
                    // Distinct from the effect's own top-level `skillKeys`,
                    // which bindSkillScopes fills in with what it APPLIES TO.
                    trigger: { type: 'castMatch', skillKeys: keys.slice() },
                    window: skillNodeWindow(effect.stackTrigger, nodeSeconds, resonator.id),
                    // It is no longer unconditional: it needs its own cast.
                    defaultActive: false,
                    defaultAssume: false,
                };
            });
            // `desc` travels with the node because bindSkillScopes re-splits it
            // to recover each clause (effect.condition is truncated to 120 chars
            // for display) — without it an unscoped multiplierUp would multiply
            // the WHOLE kit, which is the one failure mode here that inflates
            // silently. See CLAUDE.md, "An UNSCOPED multiplierUp".
            nodes.push({ desc, skillKeys: keys.slice(), effects });
        }
        if (nodes.length) resonator.skillNodeEffects = nodes;
    }
}
