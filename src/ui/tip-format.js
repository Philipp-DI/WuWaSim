/**
 * Shared hover-box description formatter (P11 §I).
 *
 * Highlights element names (each in its canonical element colour) and
 * multiplier/percent values inside a hover-box description, and renders
 * `## Heading` markdown-style lines (see extractSkillSection below) as
 * styled section headers. Used by every v2 hover-box — the build page
 * (`build-editor/`), the team-sim page (`team-editor-v2.js`), and the
 * echo picker (`echo-picker-v2.js`) — so the "pretty formatting" is
 * identical everywhere.
 *
 * IMPORTANT: operates on ALREADY-ESCAPED text (escape first, then format).
 * Element names, "12.5%" values, and "## " markers contain no HTML
 * metacharacters, so matching the escaped string and injecting the only
 * <span>/<div> tags here is XSS-safe.
 *
 * Pair with the `.bv2-tip-num` / `.bv2-tip-el` / `.bv2-tip-heading` rules in
 * styles/build-v2.css.
 */

// Canonical element-name → highlight colour token. Single source:
// styles/tokens.css --el-* (those are :root tokens, so they resolve even inside
// the body-appended hover-box, which is outside the themed .bv2 scope).
const ELEMENT_TIP_COLORS = Object.freeze({
    Glacio: 'var(--el-glacio)', Fusion: 'var(--el-fusion)', Electro: 'var(--el-electro)',
    Aero: 'var(--el-aero)', Spectro: 'var(--el-spectro)', Havoc: 'var(--el-havoc)',
});
const EL_RE = new RegExp(`\\b(${Object.keys(ELEMENT_TIP_COLORS).join('|')})\\b`, 'g');
const NUM_RE = /(\d+(?:\.\d+)?%)/g;
const HEADING_RE = /^## (.+)$/gm;

export function formatTipDesc(escapedDesc) {
    return String(escapedDesc ?? '')
        // Headings first so they don't fight the inline passes below — a
        // heading title never legitimately contains a "##" sequence itself.
        .replace(HEADING_RE, '<div class="bv2-tip-heading">$1</div>')
        // Numbers next so the element pass never re-scans a number span's markup.
        .replace(NUM_RE, '<span class="bv2-tip-num">$1</span>')
        .replace(EL_RE, (m) => `<span class="bv2-tip-el" style="color:${ELEMENT_TIP_COLORS[m]}">${m}</span>`);
}

// =============================================================================
// formatTimingFacts — the measured timing block shown at the head of a skill's
// hover box, above its description.
//
// Every value is extracted from the game's own animation assets
// (docs/TIMING_MODEL.md); a skill with no measured data gets an empty string
// rather than a block of "—" rows, so the estimated ~5% stay visibly silent
// instead of looking measured.
//
// Deliberately NOT a row per artifact field. "Lossless cancel after" would be
// the same number as "Fully resolves" — you can act at `nextAttAt`, and it is
// lossless exactly when nothing is still landing — so instead of two rows
// saying one thing, the cancel cost is stated only when it is nonzero, with
// the hits it would actually cost.
// =============================================================================

const secondsLabel = (seconds) => `${seconds.toFixed(2)}s`;

// Switching out has three authored outcomes, not two. The default (no tag) is
// that a committed animation finishes and still deals its damage; the two tags
// are the exceptions, and both are timed WINDOWS rather than flags.
//
// `sawTheAnimation` gates the default. Absence of a tag only means "keeps
// resolving" when we actually read the animation's tags — for a key resolved
// through the coarse skill-row route there is no montage at all, and claiming
// the default there would be asserting a fact from missing data.
function switchLine(switchBehavior, sawTheAnimation) {
    const endsOnSwitch = switchBehavior?.endsOnSwitch?.[0];
    const cannotSwitch = switchBehavior?.cannotSwitch?.[0];
    if (endsOnSwitch) {
        return `❌ Switching ends it from ${secondsLabel(endsOnSwitch.from)} — remaining damage is lost`;
    }
    if (cannotSwitch) {
        return `🔒 Cannot switch out from ${secondsLabel(cannotSwitch.from)}`;
    }
    return sawTheAnimation ? '✅ Keeps resolving after a switch' : '';
}

// `damageCount` counts distinct bullet fire instants (map-timings.mjs
// damageInstants), not game hits: a volley may land several hits (#94).
const volleys = count => `${count} bullet volley${count === 1 ? '' : 's'}`;

// What acting at the queue point actually costs. The timestamp alone does not
// say — the consequence does. "0 of N" reads as a contradiction next to a
// First-DMG time that rounds to the same number, so total loss is worded apart.
function cancelCostLine(def) {
    const landed = def.damageBeforeNextAtt;
    if (!(def.damageCount > 0) || !(landed < def.damageCount)) return null;
    if (landed > 0) return `⚠ Acting there lands only ${landed} of ${volleys(def.damageCount)}`;
    return def.damageCount === 1 ? '⚠ Acting there loses its 1 bullet volley'
        : `⚠ Acting there loses all ${volleys(def.damageCount)}`;
}

// The measured instants, in the order a player experiences them.
function timingLines(def) {
    const hits = def.damageCount > 1 ? ` (${volleys(def.damageCount)})` : '';
    return [
        typeof def.firstDamageAt === 'number' && `First DMG at ${secondsLabel(def.firstDamageAt)}`,
        typeof def.resolvesAt === 'number' && `Fully resolves at ${secondsLabel(def.resolvesAt)}${hits}`,
        typeof def.nextAttAt === 'number' && `Next action at ${secondsLabel(def.nextAttAt)}`,
        typeof def.nextAttAt === 'number' && cancelCostLine(def),
        typeof def.interruptLevel === 'number' && `Interrupt priority ${def.interruptLevel}`,
        def.staminaCost > 0 && `STA cost ${def.staminaCost}`,
    ].filter(Boolean);
}

/**
 * The words for a sim step's hit-timing reason code (#111): a step with no
 * extracted per-hit times has its buffs judged at the cast's start.
 *
 * @param {object} step  a sim step
 * @returns {string} '' when the step's hits are timed one by one
 */
export function formatHitTiming(step) {
    if (step?.hitTimingReason !== 'noPerHitTime') return '';
    return 'Timing per step · buffs are judged at the cast\'s start (no per-hit times for this ability)';
}

/**
 * A cast's game-hit count (#94; core `gameHitCount`), worded.
 *
 * @param {number|null} count  null when a damage row's count is not in the data
 */
export function formatHitCount(count) {
    if (count == null) return 'Hit count not in the data';
    return `${count} hit${count === 1 ? '' : 's'}`;
}

/**
 * The lines of a cast's hit breakdown (#94): a timed row splits into its game
 * hits, an untimed row is one line naming the hits it sums, and with any row's
 * count unknown every line is a row.
 *
 * @param {object[]} hits  ResolvedSkill.hits
 * @returns {{label: string, multiplier: number, nonCrit: number, crit: number, expected: number}[]}
 */
export function hitBreakdown(hits) {
    const rowLine = (hit, label) => ({ label, multiplier: hit.result.breakdown.multiplier,
        nonCrit: hit.result.nonCrit, crit: hit.result.crit, expected: hit.result.expected });
    if (hits.some(hit => hit.hitCount == null)) return hits.map((hit, index) => rowLine(hit, `Row ${index + 1}`));
    let first = 1;
    return hits.flatMap(hit => {
        const start = first;
        first += hit.hitCount;
        if (hit.instances) {
            return hit.instances.map((instance, index) => ({ label: `Hit ${start + index}`,
                multiplier: hit.result.breakdown.multiplier * instance.share,
                nonCrit: instance.nonCrit, crit: instance.crit, expected: instance.expected }));
        }
        return [rowLine(hit, hit.hitCount === 1 ? `Hit ${start}` : `Hits ${start}–${first - 1}`)];
    });
}

/**
 * @param {object} def  a skill-map entry (or a sim step — same field names)
 * @returns {string} plain text, newline-separated; '' when nothing is measured
 */
export function formatTimingFacts(def) {
    if (!def || def.timingSource === 'estimated' || def.timingSource == null) return '';
    const lines = timingLines(def);
    if (!lines.length) return '';
    // Deliberately hedged. `timingIsLoop` comes from a naming convention — the
    // montage carries no loop signal at all — and the two flagged cases differ:
    // Camellya's spin genuinely repeats from the top (both instants at t=0),
    // while Lumi's Glare spreads 21 ticks across a montage with its own
    // 8.33s EndSkill and looks self-contained. Asserting "these are ONE
    // iteration" would be right for the first and wrong for the second, so the
    // note reports the uncertainty instead of picking.
    if (def.timingIsLoop) lines.push('↻ Loop animation — a hold may repeat it; the repeat count is not in the data');
    const switchNote = switchLine(def.switchBehavior, def.damageCount > 0);
    if (switchNote) lines.push(switchNote);
    return lines.join('\n');
}

// =============================================================================
// extractSkillSection — picks the part of a combined move-family description
// that actually applies to one skill key, for the hover-box "detailed
// description" feature.
//
// Dataset reality (verified against data/wuwa-data.json's autoSkillMap):
// every skill key has a `desc` string, but it's not per-stage — it's one
// block shared by every key in the same move family, with "## Heading"
// markers separating sub-moves (e.g. Sanhua's basic_1/basic_2/basic_3, her
// Heavy Attack, Mid-air Attack, and Dodge Counter all share one identical
// desc with 4 headings). Picking the wrong heading would show actively
// misleading text, so this only ever commits to a single section when it
// has real signal; otherwise it widens to a safe superset rather than guess.
// =============================================================================

// Only basic/heavy/midair (and dodge-counter, detected via the key) have a
// truly generic, game-wide heading vocabulary — every other move type
// (skill/liberation/forte/intro/outro) is bespoke-named per character, so
// they skip straight to the distinctive-word tier below.
const MOVE_BUCKET_BY_SKILL_TYPE = { basic: 'basic attack', heavy: 'heavy attack', midair: 'mid-air attack' };

// Generic vocabulary stripped from both the skill key and each heading
// before scoring distinctive-word overlap — what's left is what actually
// distinguishes one sub-move from another (e.g. "wooly"/"strike",
// "death"/"knell", "glacier"/"burst").
const GENERIC_WORDS = new Set([
    'basic', 'heavy', 'mid', 'air', 'midair', 'attack', 'dodge', 'counter',
    'resonance', 'skill', 'liberation', 'intro', 'outro', 'forte', 'damage', 'stage',
]);

function tokenize(s) {
    return String(s ?? '')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(t => t && !/^\d+$/.test(t));
}
function distinctiveTokens(s) {
    return tokenize(s).filter(t => !GENERIC_WORDS.has(t));
}
// Exact match, or a shared 4+ char prefix (tolerates "wooly" vs "woolies").
function tokensMatch(a, b) {
    if (a === b) return true;
    return a.length >= 4 && b.length >= 4 && a.slice(0, 4) === b.slice(0, 4);
}
function overlapScore(tokensA, tokensB) {
    let score = 0;
    for (const a of tokensA) if (tokensB.some(b => tokensMatch(a, b))) score++;
    return score;
}

/** Split "## Heading\nbody\n\n## Heading2\nbody2" into [{heading, full}]. */
function splitSections(desc) {
    const text = String(desc ?? '');
    const matches = [...text.matchAll(/^## (.+)$/gm)];
    if (matches.length === 0) return [{ heading: null, full: text }];
    const sections = [];
    for (let i = 0; i < matches.length; i++) {
        const start = matches[i].index;
        const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
        sections.push({ heading: matches[i][1], full: text.slice(start, end).trimEnd() });
    }
    return sections;
}

// Among `candidates`, find the one whose heading's distinctive words best
// overlap with the skill key's distinctive words. Returns null (no
// confident pick) when nothing scores, or when the top score is tied.
function pickByDistinctiveOverlap(candidates, skillKey) {
    const keyTokens = distinctiveTokens(skillKey.replace(/_/g, ' '));
    if (keyTokens.length === 0) return null;
    let best = null, bestScore = 0, tie = false;
    for (const c of candidates) {
        const score = overlapScore(keyTokens, distinctiveTokens(c.heading));
        if (score > bestScore) { best = c; bestScore = score; tie = false; }
        else if (score === bestScore && score > 0) tie = true;
    }
    return (best && !tie) ? best : null;
}

/**
 * Resolve the section of `desc` relevant to `skillKey`/`skillType`. See the
 * module-level comment above for the full tiered rationale.
 *
 * @param {string} desc       raw (unescaped) desc text from the skill map
 * @param {string} skillKey   e.g. "basic_1", "liberation_death_knell"
 * @param {string} skillType  e.g. "basic", "heavy", "midair", "liberation"
 * @returns {string} the resolved description (still raw/unescaped)
 */
export function extractSkillSection(desc, skillKey, skillType) {
    const sections = splitSections(desc);
    if (sections.length <= 1) return String(desc ?? '');

    const bucket = skillKey.includes('dodge') ? 'dodge counter' : MOVE_BUCKET_BY_SKILL_TYPE[skillType];
    if (bucket) {
        const candidates = sections.filter(s => s.heading.toLowerCase().includes(bucket));
        if (candidates.length === 1) return candidates[0].full;
        if (candidates.length > 1) {
            const picked = pickByDistinctiveOverlap(candidates, skillKey);
            return picked ? picked.full : candidates.map(c => c.full).join('\n\n');
        }
        // Zero bucket candidates is unexpected for these skillTypes, but
        // stay safe and fall through to the distinctive-word tier below.
    }

    const picked = pickByDistinctiveOverlap(sections, skillKey);
    return picked ? picked.full : String(desc ?? '');
}

export const __test__ = { ELEMENT_TIP_COLORS, splitSections, pickByDistinctiveOverlap, distinctiveTokens, switchLine };
