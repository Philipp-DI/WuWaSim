/**
 * Team rotation simulator (Phase 9).
 *
 * Sequences each member's saved rotation in order, inserting Intro/Outro
 * handoffs at the boundaries. One "pass" visits all occupied slots in order;
 * the caller controls how many passes to simulate (default 1).
 *
 * Handoff model (matches in-game):
 *   Outgoing member → [Outro: timed buffer, no damage] → Incoming member → [Intro: has damage] → Incoming rotation
 *
 * Pure function — no DOM, no fetch, no global state.
 *
 * Output shape (TeamSimResult):
 *   {
 *     segments: [{
 *       slotIndex,            // 0-2
 *       resonatorId,
 *       resonatorName,
 *       buildId,
 *       kind:  'intro' | 'rotation' | 'outro',
 *       startTime,            // seconds from team rotation start
 *       endTime,
 *       damage,               // 0 for outro (no damage params)
 *       steps,                // step array from simulateRotation (rotation only)
 *       buffed,               // true if a sonata/conditional buff was active
 *       simResult,            // full SimResult (rotation segments only)
 *     }],
 *     memberTotals: [{ slotIndex, damage, time, introDamage, stepCount }],
 *     statusDamageGaps: [{ status, applications, reason }],   // 2026-08-01 — statuses
 *                        // that DO deal damage but have no confirmed per-stack
 *                        // multiplier yet, so their damage is absent, not zero
 *     memberBuffWindows: Map<resonatorId, [{ name, startStep, endStep,
 *       startTime, endTime }]>,          // flat boolean-presence view (deriveBuffWindows)
 *     memberStackedBuffWindows: Map<resonatorId, [{  // 2026-07-14 — stack-aware,
 *       name, sonataName, trigger, bonusPct, bonusKind, element, dmgType,   // team-TIME
 *       maxStacks, start, end,          // (vs. memberBuffWindows' per-member-local time)
 *       samples: [{ start, end, stacks }],   // one entry per step, covers the WHOLE
 *     }]>,                                    // window incl. zero-stack gaps (ramp/decay)
 *     memberEnergy: Map<resonatorId, {   // P13 — informational, never gates damage
 *       er, liberationCost,              // this member's built ER + gauge cost
 *       trace: [{ t, pass, energyBefore, energyAfter,
 *                 isLiberation, liberationCastable,
 *                 label, own, sourceName }],   // label = what was actually cast;
 *     }>,                                      // own=false → sourceName's 50% share

 *     cooldownViolations: [{             // 2026-07-12 — diagnostic overlay
 *       resonatorId, index, skillKey, label,
 *       t, deficit, blockedUntil,        // team-time seconds
 *     }],                                // per-step detail on step.cd (see cooldowns.js)
 *     openerAdjustments: [{              // energy shortfalls (opener.js) — REPORT
 *       resonatorId, pass,               // ONLY: the rotation always runs as
 *       shortfalls: [{ key, deficit, requiredEr }],   // authored, nothing spliced
 *       requiredEr,                      // and nothing gated. Present only when
 *     }],                                // deriveOpeners is on AND a cast is short
 *     concerto: {                        // P13 — swap-gauge economy
 *       enforced,                        // whether readiness gated the handoffs
 *       max,                             // gauge size (100)
 *       swaps: [{ time, pass, outgoingId, incomingId, gauge, ready }],
 *     },
 *     totals: {
 *       damage,               // combined across all members + intros
 *       time,                 // wall-clock rotation time
 *       dps,                  // damage / time
 *       memberCount,
 *       passCount,
 *     },
 *   }
 */

import { ECHO_STEP_KEY, TUNE_BREAK_STEP_KEY, echoStepTimeOf, phraseTypesForStep } from './sim.js';
import { effectiveSkillMap } from './skill-map.js';
import { computeBuffWindows, deriveBuffWindows, windowStacksAtStep, shortBuffLabel } from './buffs/buff-windows.js';
import { hasRupturousTrail } from './rupturous-trail.js';
import { TUNE_CONCORD_RESPONSE, resolveTuneStrain, tuneConcordResponses } from './tune-break.js';
import { DERIVED_SOURCE, derivedGrantValue } from './buffs/external-buffs.js';
import { resolveTotalStats } from './stats.js';
import { resolveTeamSlots } from './team.js';
import { runSegment, SEGMENT_KIND, emptyCarry } from './team-segment.js';
import { creditTeamGaugeIncome, offFieldActionEvents, outroCastGauges, swapOutGauges, teamIncomeDefsOf } from './team-gauge-income.js';
import { computeOffFieldContribution, offFieldActionIsSimulable, fieldHitTimes, OUTRO_SWAP } from './off-field.js';
import { computeDamage } from './formula.js';
import { amplifyOnHit } from './skill.js';
import { computeStateTimeline } from './rotation-state.js';
import { resourceDefsForResonator, stateDefsForResonator } from './rotation-rules.js';
import { statusesInflictedBy, applicationsFromSteps, statusApplyRules, buildEnemyStatusTimeline, distinctApplicators, capRaiseWindowsFromSteps, capRaiseGateWindows, capRaiseOutroGates, capRaiseWindowsFromInflicts,
    statusDamageGaps, resolveEnemyStatusDamage, statusAmplifyWindows, JUST_BEFORE_SECONDS, NEGATIVE_STATUS_DEFS, tickStackKeepers,
    defIgnoreOutroGates, defIgnoreForMemberAt } from './enemy-status.js';
import { teamWideContribution, teamWideWindowSpecs, mergeTeamBundles, isTeamWideBuff } from './buffs.js';
import { damageHitsOf, fireTimes, refreshedWindows, teamWindowOf, triggerEventsOf } from './buffs/weapon-team-windows.js';
import { incomingResonatorContribution, distinctApplicatorTierContribution, distinctApplicatorStatusAmplifies, distinctApplicatorExtraInstance, teammateInflicterGrantBundle, teammateWeaponBundles, weaponTeamWindowSpecs } from './buffs/conditional-buffs.js';
import { collectEnergyEvents, accumulateEnergy, applyEnergyEvent, OFF_FIELD_SHARE } from './team-energy.js';
import { annotateStepCooldowns } from './cooldowns.js';
import { deriveEnergyShortfalls } from './opener.js';
import { DEFAULT_RESONATOR_LEVEL } from './target.js';

// Havoc Bane has no DoT — it reduces enemy DEF for the WHOLE team (−2%/stack).
// It feeds the DefMult bucket of computeDamage via target.defShred
// (docs/NEGATIVE-STATUS-REFERENCE.md §5), not the negative-status DoT path.
// The stack COUNT is whatever the shared enemy timeline reports, which is
// already clamped to the cap in force — base 3, or more while a kit's raise
// window is open (enemy-status.js STATUS_CAP_RAISES).
const HAVOC_BANE_PER_STACK = NEGATIVE_STATUS_DEFS.havoc_bane?.defReductionPerStack ?? 0.02;

// Time allotted for the Outro animation (no damage output — just the handoff
// window). If we later add Outro damage params we can extend this.
const OUTRO_CAST_TIME = 1.0;

// Two buff-window edges within this tolerance touch.
const WINDOW_EDGE_TOLERANCE = 1e-6;

// Concerto (swap) gauge size — see simulateTeamRotation's enforceConcerto note.
const CONCERTO_MAX = 100;

// Intro/Outro casts always fire automatically on swap (never a player choice
// to sequence), so the team sim ignores any manually-placed step of these
// types in a member's own rotation and relies solely on the auto-injected
// handoff segments below. The build editor (single-resonator damage
// experimentation) is unaffected — it calls simulateRotation directly on the
// unfiltered build and still allows these to be placed freely.
const AUTO_CAST_SKILL_TYPES = new Set(['intro', 'outro']);

/**
 * Simulate a full team rotation for `passCount` passes.
 *
 * @param {object}   args
 * @param {object}   args.team          — Team object (slots: [buildId|null × 3])
 * @param {Function} args.resolveBuild  — (buildId) → build | null
 * @param {object}   args.dataset
 * @param {object}   args.target        — { level, atkLv, resistances }
 * @param {number}   [args.passCount=1] — how many full passes through the roster
 * @returns {TeamSimResult}
 */
export function simulateTeamRotation({
    team, resolveBuild, dataset, target, passCount = 1,
    // P13 Concerto (swap gauge, max 100): built by the ACTIVE member's casts
    // (per-hit element_power from the dataset). In-game a swap only fires the
    // Outro→Intro handoff (outro buffs, incoming transfer, real Intro Skill)
    // when the OUTGOING member's gauge is full — the cast consumes it.
    // `enforceConcerto` gates the handoff on the modeled gauge; it defaults
    // OFF because the modeled income has known gaps (echo skills carry no
    // source field; several kits generate 0 on skill casts), so enforcement
    // would fabricate scarcity for rotations that fill the gauge in-game.
    // The gauge + per-swap readiness are always reported (result.concerto).
    enforceConcerto = false,
    initialConcerto = 0,
    // Derived openers (2026-07-12, maintainer direction partially revoking
    // "energy never gates damage"): when ON, a member's pass whose consuming
    // Liberation would arrive with a short gauge gets that member's OWN
    // pre-Liberation cycle spliced in as real filler casts (energy shortfall
    // becomes TIME, honestly), or — when no filler can generate energy — the
    // Liberation is GATED (dropped + reported). Default OFF at the engine
    // level for a stable contract; the app's team page and the offline team
    // ranking opt IN (the breakpoint sims stay OFF so `minViableEr` keeps
    // meaning "the ER at which the authored rotation loops clean").
    deriveOpeners = false,
    // Two-clock timing model (docs/TIMING_MODEL.md): 'toa' honors each
    // ability's freezeTime (cooldowns + the DPS denominator pause during a
    // frozen Liberation/Tune-Break animation, matching the benchmark content
    // community DPS figures are measured against); 'open' ignores freezeTime
    // (single real-time clock).
    timingMode = 'toa',
} = {}) {
    // ── 1. Resolve occupied slots ─────────────────────────────────────────────
    const allSlots = resolveTeamSlots(team, resolveBuild);
    const occupied = allSlots.filter(slot => slot.build != null);

    if (occupied.length === 0) {
        return emptyResult();
    }

    // Per-member precomputation (stats, inflicts, flat team-wide bundles,
    // window specs, energy/echo constants) — see the stage's header comment.
    const {
        memberStats, memberInflicts, memberTeamWide, echoTeamBuffs,
        memberWindowSpecs, memberWeaponSpecs, memberCost, memberEchoGain, memberEchoCooldown, memberEchoLock,
    } = resolveMemberContext(occupied, dataset);
    const statusApplications = [];   // per-cast applications, team-time ordered
    const statusCapRaises = [];      // kit windows that LIFT a status's base cap
    const raiseGates = [];           // enclosing windows an inflict-triggered raise needs open
    // Thread-of-Bane-style DEF IGNORE (enemy-status.js DEF_IGNORE_GRANTS): the
    // OUTRO-opened gates inside which a status-inflicting member holds the buff.
    // Only the gates are accumulated — see defIgnoreForMemberAt for why the buff
    // is resolved from the gate rather than from realised applications.
    const defIgnoreGates = [];
    // A teammate's inflicter-gated grants (Kumokiri, Forged Dwarf Star) reach
    // this member only if this member inflicts one of their statuses (#93),
    // and each such buff only once, from whoever was on field last (#127). Flat
    // only when its triggers are unreadable: weaponTeamRuns windows the rest (#145).
    const flatGatedGrants = (j) => memberStats[j].stats.inflicterGatedTeamWide
        .filter(grant => !teamWindowOf(grant, occupied[j].build.resonatorId));
    const externalTeamBuffs = (memberIndex) => {
        const others = memberStats.map((_, j) => j).filter(j => j !== memberIndex);
        const weaponBundleOf = (j) => ({ weaponId: occupied[j].build.weapon?.id, bundle: memberStats[j].stats.weaponTeamWide });
        const latestFirst = [...others.filter(j => j < memberIndex).reverse(), ...others.filter(j => j > memberIndex).reverse()];
        return mergeTeamBundles([
            ...others.map(j => memberTeamWide[j]),
            ...teammateWeaponBundles(latestFirst.map(weaponBundleOf), weaponBundleOf(memberIndex)),
            teammateInflicterGrantBundle(
                latestFirst.map(flatGatedGrants),
                memberStats[memberIndex]?.stats?.inflicterGatedTeamWide,
                memberInflicts[memberIndex]),
        ]);
    };

    // Team-buff TIMELINE (2026-07-15, maintainer-directed literal-overlap
    // model — docs/history/archive/TEAM-BUFF-TIMELINE-PLAN.md): every team-wide WINDOW buff a
    // member's segment produces (sonata window-path "ATK of all party members",
    // echo shield auras) is accrued here in TEAM time as constant-stack runs,
    // and each LATER-simulated segment receives the accumulated runs as
    // externalBuffWindows — so a teammate is credited a buff only for the steps
    // that literally fall inside its live window. Accumulation order equals
    // simulation order equals chronological order, so "already on the timeline"
    // is exactly "started before this segment plays". The wielder's own copy
    // applies natively inside their own sim (from their casts, carried across
    // segments: #171), so schedule application skips same-source entries — no double-count.
    // The team-buff timeline context — the one shared mutable accumulator the
    // turn stages append to (accrueSegmentWindowsToTimeline /
    // accrueChainEffectWindowsToTimeline) and read back (timelineWindowsFor).
    const timeline = { runs: [], memberStackedBuffWindows: new Map() };
    const memberStackedBuffWindows = timeline.memberStackedBuffWindows;

    // ── 2. Walk passes × members via the turn stages (below) ─────────────────
    // `sim` is the pipeline's shared state — everything the per-turn stages
    // read or advance. `cursor` (team time) and `prevSwapReady` (Concerto
    // readiness carried across the outro → next-intro boundary) are the two
    // mutable scalars; the rest are accumulating collections.
    const sim = {
        dataset, target, passCount, timingMode, enforceConcerto, deriveOpeners,
        occupied, memberStats, memberInflicts, memberWindowSpecs, memberWeaponSpecs, statusApplications, statusCapRaises, raiseGates,
        defIgnoreGates, statusAmplifies: [], extraInstanceWindows: [],
        externalTeamBuffs, timeline,
        memberCost, memberEchoGain, memberEchoCooldown, memberEchoLock,
        // A live per-member Resonance Energy ledger, advanced segment-by-segment
        // with the SAME rule the reported trace uses (see creditTraceToLedger).
        //
        // IT STARTS FULL (2026-08-14, maintainer-directed): in Tower of Adversity every resonator enters
        // with a full Resonance Energy meter. Starting at zero made the FIRST
        // Liberation of a rotation unpayable, and the engine bought the
        // shortfall with derived filler — 50.4s of it on the benchmark team,
        // against arabwuwa's entire cold-start cost of 1.59s.
        //
        // OVERCAP IS NOT POSSIBLE, and here that is load-bearing rather than
        // incidental: `applyEnergyEvent` already clamps to `liberationCost`, and
        // since the cost IS the meter's size, a full start means every point
        // generated before the first Liberation is SPILLED. That is correct and
        // cheap — a Liberation is placed for its buff window, not for its energy
        // efficiency (Chisa's feeds the +120% on Sawring Blitz; a support's is
        // cast late so it spans the next two members' turns) — and it is exactly
        // what makes the ER target meaningful: the target is the ER at which a
        // full meter is REBUILT within one loop, so the cast can be placed where
        // the kit wants it rather than where the gauge allows.
        //
        // Concerto and the Forte/SpecialEnergy gauges deliberately do NOT get
        // this treatment: they start empty, which is why pass 1 is still the
        // weakest pass (no Concerto banked, no buff ramp, nothing built up).
        memberGauge: occupied.map((_, index) => memberCost[index] ?? 0),
        // Per member, the CROSS-SEGMENT CARRY (team-segment.js): what a character
        // keeps from one segment to the next, in TEAM time.
        //   - fires: the trigger-fire ledger, carried across that member's team
        //     cycles (2026-08-02). A member's own timed effects resolve inside
        //     their segment's isolated simulateRotation, so without it a 30s
        //     self-buff opened late in one cycle silently restarts when they
        //     swap back in. Team-WIDE buffs live on `timeline` with their true end.
        //   - resources: curated gauge levels. A turn is several rotations — the
        //     auto-injected Intro is its own segment — but a gauge belongs to the
        //     character, not to a segment: Denia earns a Dark Core on Intro and
        //     spends it in the segment after.
        //   - resourceTicks: how far each gauge's TICK CLOCK has run; a clock
        //     restarted per segment re-fires its opening tick every swap-in.
        // Each segment kind reads and writes the subset `CARRY_READ` /
        // `CARRY_WRITTEN` name; `runSegment` returns the updated carry.
        memberCarry: occupied.map(() => emptyCarry()),
        // Per member, the gauges filled by the whole team's hits and casts
        // (team-gauge-income.js, #19); credited into `memberCarry` per segment.
        teamIncomeDefs: occupied.map(slot => teamIncomeDefsOf(slot.build, dataset)),
        segments: [],
        // Team time is GAME time: it stands still while a freeze stops the
        // instance timer and every unit's buffs and cooldowns (docs/TIMING_MODEL.md,
        // #62, #169). `realCursor` only labels segments and steps for the UI.
        cursor: 0,
        realCursor: 0,
        // Per giver, the team-wide grants of their last Outro (#91).
        teamOutroGrants: occupied.map(() => null),
        concertoGauge: occupied.map(() => initialConcerto),
        concertoSwaps: [],
        prevSwapReady: true,
        // Per-member set of off-field trigger categories actually FIRED so far
        // (see applyOffFieldContributions' header for the maintainer rule).
        firedTriggers: occupied.map(() => new Set()),
        openerAdjustments: [],
        // Tune Break is capped at one per PASS for the whole team; surplus
        // slotted responses are recorded here so the UI can say what it dropped.
        tuneBreakUsedInPass: false,
        tuneBreaksDropped: [],
        // The Tune Strain chain, resolved once for the whole roster. Tune Breaks
        // LANDED equals the pass count when any member slots one, because the
        // cap above guarantees exactly one per pass.
        tuneStrain: resolveTuneStrain({
            members: occupied.map(slot => ({
                resonatorId: slot.build.resonatorId,
                chain: slot.build.chain ?? 0,
                resonanceMode: slot.build.resonanceMode ?? null,
                rotation: slot.build.rotation ?? [],
            })),
            dataset,
            tuneBreaks: occupied.some(slot => (slot.build.rotation ?? []).includes(TUNE_BREAK_STEP_KEY))
                ? passCount : 0,
            shifting: occupied.some((slot, index) => memberInflicts[index]?.has('tune_strain')),
        }),
        // Per-member accumulators (across all passes)
        memberAcc: occupied.map(slot => ({
            slotIndex:    slot.slotIndex,
            resonatorId:  slot.build.resonatorId,
            buildId:      slot.build.id,
            damage:       0,
            introDamage:  0,
            offFieldDmg:  0,
            statusDmg:    0,
            heal:         0,
            shield:       0,
            time:         0,   // on-field seconds of real time
            gameTime:     0,
            stepCount:    0,
        })),
    };

    for (let pass = 0; pass < sim.passCount; pass++) {
        // One Tune Break per PASS, for the whole team — not one per member. The
        // response is to the TARGET's Off-Tune bar, and the bar refills once per
        // cycle, so three members moving through one pass share a single
        // opportunity (maintainer ruling 2026-08-03). Reset here rather than
        // per member, which is the whole point.
        sim.tuneBreakUsedInPass = false;
        for (let memberIndex = 0; memberIndex < occupied.length; memberIndex++) {
            const turn = beginTurn(sim, pass, memberIndex);
            runIntroSegment(sim, turn);
            endTurn(sim, turn, runRotationSegment(sim, turn));
        }
    }
    const { segments, memberAcc, concertoSwaps, openerAdjustments } = sim;
    recordWeaponWindowStrips(sim);

    // Per-member step arrays: the display reads them, and a kit-triggered
    // affliction fires on a specific CAST, so the pricing below reads them too.
    const { memberSteps, memberBuffWindows } = collectMemberSteps(segments);

    // ── 2b. Status damage, priced once on the team's one enemy timeline ──────
    // Segments priced none (`sharedEnemy`); every application and cap raise
    // they produced is on the timeline now, so ticks know how long a status
    // survived and bursts know the cap in force. Each instance is credited to
    // the member who created the status instance; an affliction to the member
    // whose cast consumed it. Each meets the enemy as it lands: Havoc Bane's
    // shred then, and its owner's DEF ignore then (#71).
    const finalEnemy = buildEnemyStatusTimeline(sim.statusApplications, sim.statusCapRaises);
    const enemy = resolveEnemyStatusDamage({
        applications: sim.statusApplications, capRaises: sim.statusCapRaises, amplifies: sim.statusAmplifies,
        extraInstanceWindows: sim.extraInstanceWindows,
        roster: sim.occupied.map(slot => ({ build: slot.build, steps: memberSteps.get(slot.build.resonatorId) ?? [] })),
        target, dataset, endTime: sim.cursor,
        targetAt: (applicatorId, time) => {
            const memberIndex = sim.occupied.findIndex(slot => slot.build.resonatorId === applicatorId);
            return memberIndex < 0 ? target : memberTargetAt(sim, memberIndex, time, finalEnemy);
        },
    });
    for (const instance of enemy.instances) {
        const index = sim.occupied.findIndex(slot => slot.build.resonatorId === instance.applicatorId);
        if (index < 0) continue;
        sim.memberAcc[index].statusDmg += instance.damage;
        sim.memberAcc[index].damage    += instance.damage;
    }
    // Statuses that DO deal damage but have no confirmed multiplier yet —
    // reported rather than silently contributing nothing (Aemeath's whole kit).
    const statusGaps = statusDamageGaps(enemy.timeline, dataset);

    // ── 3. Aggregate totals ───────────────────────────────────────────────────
    const totalDamage   = memberAcc.reduce((sum, member) => sum + member.damage, 0);
    const totalOffField = memberAcc.reduce((sum, member) => sum + member.offFieldDmg, 0);
    const totalStatusDmg = memberAcc.reduce((sum, member) => sum + member.statusDmg, 0);
    const totalHeal     = memberAcc.reduce((sum, member) => sum + member.heal, 0);
    const totalShield   = memberAcc.reduce((sum, member) => sum + member.shield, 0);
    const totalTime     = sim.realCursor;

    // ── 4. Per-member buff windows (P11 §4; the step arrays are built above) ──
    // memberStackedBuffWindows (stack-aware TEAM-TIME windows for the UI) is
    // accrued in-loop per segment (accrueSegmentBuffWindows) — the SAME
    // extraction feeds the team-buff timeline, so display and cross-member
    // damage credit can never disagree. The echo shield aura needs no special
    // handling here anymore: it's a normal window from the wielder's own sim
    // (computeBuffWindows' synthetic echo buff), and receivers get it (plus
    // per-step activeBuffNames) via their externalBuffWindows.

    // ── 4b. Cooldown overlay on the team's game clock (see stage header) ──────
    const cooldownViolations = annotateTeamCooldowns(memberSteps, memberStats, dataset);

    // ── 5. Team energy (P13) — informational only, never gates damage ─────────
    const memberEnergy = computeMemberEnergy(segments, memberStats, dataset);

    return {
        segments,
        memberTotals: memberAcc,
        statusInstances: enemy.instances,
        statusDamageGaps: statusGaps,
        memberSteps,
        memberBuffWindows,
        memberStackedBuffWindows,
        teamWideEchoBuffs: echoTeamBuffs,   // 2026-07-15 — echo shield/aura DMG-boost auras (Bell-Borne etc.)
        memberEnergy,
        cooldownViolations,
        openerAdjustments,
        tuneBreaksDropped: sim.tuneBreaksDropped,
        // The Tune Strain chain, so the UI can show WHY a responder is amplified
        // (cap, stacks, and each member's Boost points) rather than only the
        // damage it produced.
        tuneStrain: {
            cap: sim.tuneStrain.cap,
            stacks: sim.tuneStrain.stacks,
            members: [...sim.tuneStrain.perMember].map(([resonatorId, entry]) => ({ resonatorId, ...entry })),
        },
        concerto: { enforced: enforceConcerto, max: CONCERTO_MAX, swaps: concertoSwaps },
        totals: (() => {
            const gameTime = sim.cursor;
            return {
                damage:       totalDamage,
                offFieldDmg:  totalOffField,
                statusDmg:    totalStatusDmg,
                heal:         totalHeal,
                shield:       totalShield,
                time:         totalTime,
                gameTime,
                dps:          gameTime > 0 ? totalDamage / gameTime : 0,
                memberCount:  occupied.length,
                passCount,
            };
        })(),
    };
}

// ── Pipeline stages (S4.3) ────────────────────────────────────────────────────
// simulateTeamRotation is a pipeline; these are its named stages. Each takes
// exactly the state it reads and returns exactly what it produces. The
// team-buff `timeline` context ({ runs, memberStackedBuffWindows }) is the
// one shared mutable accumulator, threaded explicitly.

/**
 * Stage: per-member precomputation, done once up front.
 *
 * - memberStats: resolved TotalStats (avoids re-computing per pass; makes
 *   off-field contribution lookup O(1) per window).
 * - memberInflicts (P13 Team Effect Model L1+L2): the statuses each member
 *   inflicts (kit + resonance mode). A member's status-conditional buffs are
 *   un-gated when the enemy carries the status from ANY member.
 * - memberTeamWide (L3, the FLAT timing-independent half): a receiving member
 *   sees the UNION of the OTHER members' bundles. Two disjoint sources remain
 *   flat (window derivation planned — docs/history/archive/TEAM-BUFF-TIMELINE-PLAN.md):
 *   teamWideContribution (chain/inherent kit effects) and sonataTeamWide
 *   (sonata CONDITIONAL clauses). A weapon's half (weaponTeamWide) is handed
 *   out apart, one per weapon name (#160). Sonata WINDOW-PATH buffs and echo
 *   auras live on the timeline-aware path instead (literal overlap, not flat).
 * - echoTeamBuffs: echo team-wide DMG Boost aura carriers (informational
 *   result field; damage/display flow through the member's own sim windows).
 * - memberWindowSpecs: WINDOWABLE team-wide chain/inherent effects — effects
 *   with a resolvable castMatch trigger + seconds window (e.g. Changli S4);
 *   non-windowable ones stay in the FLAT memberTeamWide path.
 * - memberWeaponSpecs: the weapon team grants whose triggers the data states
 *   (weaponTeamWindowSpecs); the rest stay in weaponTeamWide.
 * - memberCost/memberEchoGain/memberEchoCooldown/memberEchoLock: Resonance
 *   Energy constants for the per-member Resonance Energy ledger (opener.js
 *   greedyFiller — and charges it the same timeline time the sim does).
 */
function resolveMemberContext(occupied, dataset) {
    const resonatorOf = (slot) =>
        dataset.resonators.find(resonator => resonator.id === slot.build.resonatorId);
    const slot0EchoOf = (slot) => {
        const slotZeroEcho = slot.build.echoes?.[0];
        return slotZeroEcho ? dataset.echoes?.find(echo => echo.id === slotZeroEcho.id) : null;
    };

    const memberStats = occupied.map(slot => ({
        slotIndex: slot.slotIndex,
        build:     slot.build,
        stats:     resolveTotalStats(slot.build, dataset),
    }));
    const memberInflicts = occupied.map(slot =>
        statusesInflictedBy(resonatorOf(slot), dataset, slot.build.resonanceMode ?? null));
    const memberTeamWide = occupied.map((slot, memberIndex) =>
        mergeTeamBundles([
            teamWideContribution(slot.build, resonatorOf(slot)),
            memberStats[memberIndex]?.stats?.sonataTeamWide,
        ]));
    const echoTeamBuffs = occupied.map((slot) => {
        if (!slot.build.rotation?.includes(ECHO_STEP_KEY)) return null;
        const def = slot0EchoOf(slot);
        const boost = def?.activeSkill?.teamBuff?.dmgBoost ?? 0;
        if (!(boost > 0)) return null;
        return {
            echoName: def.name, resonatorId: slot.build.resonatorId,
            memberName: resonatorOf(slot)?.name ?? '?',
            dmgBoost: boost, duration: def.activeSkill.teamBuff.duration ?? null,
        };
    }).filter(Boolean);
    const memberWindowSpecs = occupied.map(slot => teamWideWindowSpecs(slot.build, resonatorOf(slot)));
    const memberWeaponSpecs = occupied.map(slot => weaponTeamWindowSpecs(slot.build, dataset));
    const memberCost = occupied.map(slot =>
        dataset.baseStats?.[String(slot.build.resonatorId)]?.energyMax ?? null);
    const memberEchoGain = occupied.map(slot => slot0EchoOf(slot)?.activeSkill?.energyGain ?? 0);
    const memberEchoCooldown = occupied.map(slot => slot0EchoOf(slot)?.activeSkill?.cooldown ?? 0);
    // Timeline time the echo step costs — 0 for a parallel echo, ECHO_CAST_TIME
    // for a Transform echo. Same classifier the sim uses, so the opener's
    // energy projection is paced like the rotation it pads.
    const memberEchoLock = occupied.map(slot => echoStepTimeOf(slot0EchoOf(slot)));

    return {
        memberStats, memberInflicts, memberTeamWide, echoTeamBuffs,
        memberWindowSpecs, memberWeaponSpecs, memberCost, memberEchoGain, memberEchoCooldown, memberEchoLock,
    };
}

/**
 * Stage: accrue one just-simulated segment's stack-aware windows onto the
 * team-buff timeline + the per-member display map. The SAME extraction feeds
 * both, so display and cross-member damage credit can never disagree.
 */
function accrueSegmentWindowsToTimeline(timeline, segment, memberName) {
    const entries = stackedWindowsForSegment(segment);
    if (!entries.length) return;
    const list = timeline.memberStackedBuffWindows.get(segment.resonatorId) ?? [];
    list.push(...entries);
    timeline.memberStackedBuffWindows.set(segment.resonatorId, list);
    for (const entry of entries) {
        if (!entry.teamWide) continue;
        for (const run of constantStackRuns(entry.samples)) {
            timeline.runs.push({
                start: run.start, end: run.end, stacks: run.stacks,
                bonusPct: entry.bonusPct, bonusKind: entry.bonusKind,
                element: entry.element, dmgType: entry.dmgType,
                label: `${entry.name} · ${memberName}`, sonataName: entry.sonataName,
                sourceId: segment.resonatorId, external: true,
                buffKey: entry.buffKey, stackLimit: entry.stackLimit,
            });
        }
    }
}

/**
 * Stage: the accumulated timeline as one member's LOCAL-time external windows.
 * Same-source entries are skipped — the wielder's own copy applies natively
 * inside their own sim — EXCEPT `selfApplicable` ones (outro-triggered chain
 * effects): an Outro writes no fires (team-segment.js CARRY_WRITTEN), so the
 * wielder's own copy has no other path. `weaponRuns` are the weapon team buffs;
 * `offField` leaves out the ones the game pays to the active Resonator only.
 */
function timelineWindowsFor(sim, resonatorId, segStart, { offField = false, weaponRuns = weaponTeamRuns(sim) } = {}) {
    const memberIndex = sim.occupied.findIndex(slot => slot.build.resonatorId === resonatorId);
    const ownWeapons = new Set(sim.memberWeaponSpecs[memberIndex].map(spec => spec.weaponId));
    return [
        ...sim.timeline.runs.filter(window => (window.sourceId !== resonatorId || window.selfApplicable) && !(offField && window.onFieldOnly)),
        ...weaponRuns.filter(window => !ownWeapons.has(window.weaponId) && !(offField && window.onFieldOnly)
            && (window.recipientId == null || window.recipientId === resonatorId)),
    ].filter(window => window.end > segStart + WINDOW_EDGE_TOLERANCE)
        .map(window => ({ ...window, start: window.start - segStart, end: window.end - segStart }));
}

/**
 * Every weapon team buff's windows, from what the team has done so far (#8, #145).
 * `playing` is a segment not recorded yet. A grant the game hands to whoever
 * inflicts (`recipientInflicts`, #93) opens per recipient, on its own inflicts.
 *
 * Simplification (CLAUDE.md, "Effects exact, timing within budget"): a benched member's
 * off-field inflicts open such a grant only after the turn that holds them. Cost: unmeasured.
 */
function weaponTeamRuns(sim, playing = null) {
    const specs = sim.memberWeaponSpecs.flat();
    if (!specs.length) return [];
    if (!playing && sim.weaponRuns?.segmentCount === sim.segments.length) return sim.weaponRuns.runs;

    const eventsOf = new Map(sim.occupied.map(({ build }, memberIndex) => {
        const segments = [...sim.segments, ...(playing ? [playing] : [])].filter(segment => segment.resonatorId === build.resonatorId);
        const inflictsOf = steps => statusApplicationsOf(sim, steps, memberIndex);
        return [build.resonatorId, triggerEventsOf({ build, dataset: sim.dataset, segments, inflictsOf })];
    }));
    const runs = [...new Set(specs.map(spec => spec.buffKey))].flatMap(buffKey => {
        const copies = specs.filter(spec => spec.buffKey === buffKey);
        // A wielder of the same weapon holds its own copy (#160), which is in its stats.
        const recipients = copies[0].recipientInflicts
            ? [...eventsOf.keys()].filter(id => !copies.some(spec => spec.sourceId === id)) : [null];
        return recipients.flatMap(recipientId => refreshedWindows(copies.flatMap(spec =>
            fireTimes(spec.firedBy, eventsOf.get(spec.sourceId), eventsOf.get(recipientId ?? spec.sourceId))
                .map(time => ({ time, spec }))),
        ).map(({ start, end, spec }) => ({
            start, end, stacks: 1, stackLimit: 1, external: true, buffKey, recipientId, spec,
            bonusPct: spec.bonusPct, bonusKind: spec.bonusKind, element: spec.element, dmgType: spec.dmgType,
            label: `${shortBuffLabel(spec)} · ${spec.sourceName}`, sonataName: spec.label,
            sourceId: spec.sourceId, weaponId: spec.weaponId, onFieldOnly: spec.onFieldOnly,
        })));
    });
    if (!playing) sim.weaponRuns = { segmentCount: sim.segments.length, runs };
    return runs;
}

/** The weapon team buffs' display strips: in the wielder's lane, or in the recipient's for a grant it opened itself. */
function recordWeaponWindowStrips(sim) {
    const strips = new Map();
    for (const run of weaponTeamRuns(sim)) {
        const { spec, recipientId } = run;
        const laneId = recipientId ?? spec.sourceId;
        const id = `${laneId}|${spec.sourceId}|${run.buffKey}`;
        if (!strips.has(id)) {
            strips.set(id, { laneId, strip: {
                name: shortBuffLabel(spec), sonataName: `WEAPON · ${spec.label}`, trigger: spec.firedBy[0].event,
                bonusPct: spec.bonusPct, bonusKind: spec.bonusKind, element: spec.element, dmgType: spec.dmgType,
                maxStacks: 1, start: run.start, samples: [], teamWide: recipientId == null, raw: spec.raw } });
        }
        const { strip } = strips.get(id);
        strip.samples.push({ start: run.start, end: run.end, stacks: 1 });
        strip.end = run.end;
    }
    const lanes = sim.timeline.memberStackedBuffWindows;
    for (const { laneId, strip } of strips.values()) lanes.set(laneId, [...(lanes.get(laneId) ?? []), strip]);
}

/**
 * Stage: derive REAL windows for a member's windowable team-wide chain/
 * inherent effects from this segment's team-time cast events (2026-07-15,
 * Increment 2 of the timeline plan) — each trigger fire opens
 * [fireEnd, fireEnd + seconds]; overlapping fires merge (the same
 * most-recent-fire semantics the wielder's own effect resolution uses).
 * Works across segment KINDS: intro/outro casts live in auto-injected
 * segments the wielder's own rotation sim never sees, so cast events — not
 * simResult.effectWindows — are the honest source.
 */
/**
 * Merge per-fire windows [f, f+seconds] into union intervals: a re-trigger
 * refreshes the duration. A stacking spec (maxStacks > 1) also gains a stack
 * per fire inside the interval, up to its cap, and starts again from 1 once the
 * interval lapses. Each interval carries its constant-stack `samples`.
 *
 * Simplification (CLAUDE.md, "Effects exact, timing within budget"): a
 * re-trigger refreshes EVERY stack's duration, where the game may let each
 * stack expire on its own. Cost: unmeasured.
 */
function mergeFireWindows(fires, seconds, maxStacks) {
    const intervals = [];
    for (const fireTime of [...fires].sort((timeA, timeB) => timeA - timeB)) {
        const last = intervals[intervals.length - 1];
        if (!last || fireTime > last.end + WINDOW_EDGE_TOLERANCE) {
            intervals.push({ start: fireTime, end: fireTime + seconds,
                samples: [{ start: fireTime, end: fireTime + seconds, stacks: 1 }] });
            continue;
        }
        last.end = fireTime + seconds;
        const current = last.samples.at(-1);
        if (current.stacks < maxStacks) {
            current.end = fireTime;
            last.samples.push({ start: fireTime, end: last.end, stacks: current.stacks + 1 });
        }
        last.samples.at(-1).end = last.end;
    }
    return intervals;
}

/**
 * A derived grant's spec with the value the giver's stats set at its cast in
 * this segment (the game snapshots it there), or null when nothing casts it.
 * Simplification (CLAUDE.md, "Effects exact, timing within budget"): a segment
 * that casts it twice keeps the first value. Cost: 0.00% on every suggested
 * team (each casts it once per pass).
 */
function withGiverValue(spec, segment) {
    if (!spec.derived) return spec;
    const cast = (segment.steps ?? []).find(step => step.derivedSources && castTriggersSpec(step, spec));
    const bonusPct = cast ? derivedGrantValue(spec.derived, cast.derivedSources) : 0;
    return bonusPct > 0 ? { ...spec, bonusPct } : null;
}

function castTriggersSpec(step, spec) {
    return spec.triggerSkillKeys
        ? spec.triggerSkillKeys.includes(step.skillKey)
        : phraseTypesForStep(step.skillType).includes(spec.triggerSkillType);
}

function accrueChainEffectWindowsToTimeline(timeline, windowSpecs, segment, memberName) {
    for (const spec of windowSpecs.map(windowSpec => withGiverValue(windowSpec, segment)).filter(Boolean)) {
        // Trigger fire END times inside this segment (team time). Outro
        // segments carry no steps — the auto-injected Outro cast itself is
        // the fire.
        const fires = segment.kind === SEGMENT_KIND.OUTRO
            ? (spec.firesOnOutro ? [segment.endTime] : [])
            : (segment.steps ?? []).filter(step => castTriggersSpec(step, spec)).map(step => step.endTime);
        if (!fires.length) continue;
        const maxStacks = spec.maxStacks ?? 1;
        const intervals = mergeFireWindows(fires, spec.seconds, maxStacks);
        const samples = intervals.flatMap(interval => interval.samples);
        const dispName = shortBuffLabel(spec);
        // Simplification (CLAUDE.md, "Effects exact, timing within budget"): a trigger that is an
        // Outro OR another cast (Verina) never pays her own hits after the Outro. Cost: at most
        // 0.10 % on team 1106-1503-1210 at S6.
        const selfApplicable = spec.selfApplicable ?? spec.triggerSkillType === 'outro';
        const buffKey = [segment.resonatorId, spec.key, spec.bonusKind, spec.element, spec.dmgType].join(':');
        // A derived grant replaces its own earlier copy, whose value may differ.
        if (spec.derived) {
            for (const run of timeline.runs) {
                if (run.buffKey === buffKey) run.end = Math.min(run.end, samples[0].start);
            }
        }
        for (const sample of samples) {
            timeline.runs.push({
                start: sample.start, end: sample.end, stacks: sample.stacks,
                bonusPct: spec.bonusPct, bonusKind: spec.bonusKind,
                element: spec.element, dmgType: spec.dmgType,
                label: `${dispName} · ${memberName}`, sonataName: spec.label,
                sourceId: segment.resonatorId, external: true, selfApplicable,
                buffKey, stackLimit: spec.stackLimit ?? maxStacks, onFieldOnly: spec.onFieldOnly,
            });
        }
        const list = timeline.memberStackedBuffWindows.get(segment.resonatorId) ?? [];
        list.push({
            name: dispName, sonataName: `KIT · ${spec.label}`, trigger: spec.triggerSkillType ?? 'cast',
            bonusPct: spec.bonusPct, bonusKind: spec.bonusKind, element: spec.element, dmgType: spec.dmgType,
            maxStacks, start: intervals[0].start, end: intervals[intervals.length - 1].end,
            samples,
            teamWide: true, raw: spec.raw,
        });
        timeline.memberStackedBuffWindows.set(segment.resonatorId, list);
    }
}

/**
 * Stage: per-member team-time step arrays + presence buff windows.
 * memberSteps: resonatorId → all steps across that member's segments
 * (intro + rotation), in team-rotation time order. memberBuffWindows:
 * resonatorId → contiguous buff windows derived from those steps.
 */
function collectMemberSteps(segments) {
    const memberSteps = new Map();
    for (const segment of segments) {
        if (segment.steps && segment.steps.length) {
            const existing = memberSteps.get(segment.resonatorId) ?? [];
            memberSteps.set(segment.resonatorId, [...existing, ...segment.steps]);
        }
    }
    const memberBuffWindows = new Map();
    for (const [rid, steps] of memberSteps) {
        memberBuffWindows.set(rid, deriveBuffWindows(steps));
    }
    return { memberSteps, memberBuffWindows };
}

/**
 * Stage: cooldown overlay (2026-07-12) — re-annotate each member's steps in
 * TEAM time so group timers persist across passes and swap gaps (the
 * per-segment annotation inside simulateRotation can't see either; this
 * overwrites it on the team-time step copies). Diagnostic only — never
 * changes damage/time.
 * Team time is game time, so a teammate's freeze stops this member's cooldowns
 * too (#62).
 */
function annotateTeamCooldowns(memberSteps, memberStats, dataset) {
    const cooldownViolations = [];
    for (const [rid, steps] of memberSteps) {
        const memberStat = memberStats.find(member => member.build.resonatorId === rid);
        const slotZeroEcho = memberStat?.build.echoes?.[0];
        const echoDef = slotZeroEcho ? dataset.echoes?.find(echo => echo.id === slotZeroEcho.id) : null;
        const violations = annotateStepCooldowns(steps, {
            skillMap: effectiveSkillMap(dataset, rid) ?? {},
            echoCooldown: echoDef?.activeSkill?.cooldown ?? null,
        });
        for (const violation of violations) cooldownViolations.push({ resonatorId: rid, ...violation });
    }
    return cooldownViolations;
}

/**
 * Stage: per-member Resonance Energy over the team timeline — own casts +
 * the off-field 50% share of the active member's generation, each scaled by
 * the member's OWN ER (team-energy.js).
 */
function computeMemberEnergy(segments, memberStats, dataset) {
    const energyEvents = collectEnergyEvents(segments);
    const memberEnergy = new Map();
    for (const memberStat of memberStats) {
        const rid = memberStat.build.resonatorId;
        const liberationCost = dataset.baseStats?.[String(rid)]?.energyMax ?? null;
        const energyRegen = memberStat.stats.energyRegen;
        memberEnergy.set(rid, {
            er: energyRegen, liberationCost,
            trace: accumulateEnergy(energyEvents.get(rid) ?? [], { er: energyRegen, liberationCost }),
        });
    }
    return memberEnergy;
}

/** Total Concerto (swap-gauge) generation across one sim result's casts. */
function concertoGainOf(simResult) {
    return (simResult?.energyTrace ?? []).reduce((sum, event) => sum + (event.rawConcertoGen ?? 0), 0);
}

/**
 * Stage: advance every member's live Resonance Energy ledger with one
 * just-simulated result (2026-07-12, derived-opener support) — the SAME rule
 * the reported trace uses (team-energy.js applyEnergyEvent — own casts full,
 * others' at the off-field share, × own ER, reset on own consuming
 * Liberation, capped at own cost). It exists so the padding predictor sees
 * the exact gauge each member carries INTO their pass; collectEnergyEvents/
 * accumulateEnergy over the final segments reproduce the same numbers.
 */
function creditTraceToLedger(sim, simResult, activeMemberIndex) {
    for (const event of simResult?.energyTrace ?? []) {
        for (let j = 0; j < sim.occupied.length; j++) {
            const own = j === activeMemberIndex;
            const base = own ? (event.rawGen ?? 0) : OFF_FIELD_SHARE * (event.rawGen ?? 0);
            const isLiberation = own && event.isLiberation === true;
            if (base === 0 && !isLiberation) continue;
            sim.memberGauge[j] = applyEnergyEvent(sim.memberGauge[j], { base, isLiberation },
                { er: sim.memberStats[j].stats.energyRegen, liberationCost: sim.memberCost[j] }).gauge;
        }
    }
}

/**
 * Stage: resolve one turn's cast — who plays, who played before them, and
 * whether the Outro→Intro handoff fires (outgoing member's Concerto full, or
 * enforcement off — see simulateTeamRotation's enforceConcerto note).
 */
function beginTurn(sim, pass, memberIndex) {
    const slot  = sim.occupied[memberIndex];
    const build = slot.build;
    const resonator = sim.dataset.resonators.find(resonator => resonator.id === build.resonatorId);
    const isFirst = pass === 0 && memberIndex === 0;
    const prevSlot  = sim.occupied[(memberIndex - 1 + sim.occupied.length) % sim.occupied.length];
    const prevBuild = (!isFirst) ? prevSlot?.build : null;
    const prevReso  = prevBuild
        ? sim.dataset.resonators.find(resonator => resonator.id === prevBuild.resonatorId)
        : null;
    const handoffFired = !isFirst && (!sim.enforceConcerto || sim.prevSwapReady);
    const prevOutro = handoffFired ? (prevReso?.outroBuffs ?? []) : [];
    const outroGrantOf = (buffs) => ({ buffs, mode: prevBuild?.resonanceMode ?? null, swapTime: sim.cursor });
    if (prevOutro.some(isTeamGrant)) {
        const giverIndex = (memberIndex - 1 + sim.occupied.length) % sim.occupied.length;
        sim.teamOutroGrants[giverIndex] = outroGrantOf(prevOutro.filter(isTeamGrant));
    }
    return {
        pass, memberIndex, slot, build, resonator,
        name: resonator?.name ?? `Resonator ${build.resonatorId}`,
        accum: sim.memberAcc[memberIndex],
        isFirst, prevBuild, prevReso, handoffFired,
        // The PREVIOUS member's Outro grants to the incoming member alone; the
        // team-wide ones are in `sim.teamOutroGrants`.
        incomingGrant: outroGrantOf(prevOutro.filter(buff => !isTeamGrant(buff))),
    };
}

/** A grant the game shares with the whole team for a set time (#91). */
function isTeamGrant(buff) {
    return buff.teamWide === true && buff.duration > 0;
}

/**
 * The Outro amplify a member's next on-field segment reads: the grants handed
 * to it as the incoming member, plus the team-wide ones. `enemyStatuses` is what
 * the enemy carries at the segment's start plus what this member inflicts
 * (runRotationSegment's L2 set).
 */
function amplifyFor(sim, turn, enemyStatuses) {
    return payingGrants(sim, turn.memberIndex, enemyStatuses,
        [...grantsHeldAt(turn.incomingGrant, turn.resonator, sim.cursor), ...teamGrantsAt(sim, turn.memberIndex, sim.cursor)]);
}

/**
 * The Outro amplify a member's hit reads at team time `time` while that member
 * is off the field (#147; docs/adr/0005): the team-wide grants the game keeps
 * paying there (`paysOffField`). Its own Outro cast also passes the incoming
 * grant it holds. An enemy-gated grant reads the enemy as it stands then.
 */
function offFieldAmplifyAt(sim, memberIndex, time, enemyTimeline, incoming = []) {
    return payingGrants(sim, memberIndex, enemyTimeline.presentStatusesAt(time),
        [...incoming, ...teamGrantsAt(sim, memberIndex, time)].filter(buff => buff.paysOffField));
}

/** The grants whose gate is open (#126), as an `amplifyContext`; null when none is. */
function payingGrants(sim, memberIndex, enemyStatuses, grants) {
    const paying = grants.filter(buff => outroGateOpen(buff, enemyStatuses, sim.memberInflicts[memberIndex]));
    return paying.length ? paying : null;
}

/** The team-wide Outro grants a member holds at `time`; one marked `excludesGiver` skips its giver. */
function teamGrantsAt(sim, memberIndex, time) {
    return sim.teamOutroGrants.flatMap((grant, giverIndex) => grant
        ? grantsHeldAt({ ...grant, buffs: grant.buffs.filter(buff => !(buff.excludesGiver && giverIndex === memberIndex)) },
            resonatorAt(sim, memberIndex), time)
        : []);
}

function resonatorAt(sim, memberIndex) {
    return sim.dataset.resonators.find(entry => entry.id === sim.occupied[memberIndex].build.resonatorId);
}

/**
 * Does a gated Outro grant pay this member's segment (#126; CLAUDE.md,
 * "Conditional effects default OFF")? `enemyStatusGate`: one of its statuses is
 * on the enemy. `inflictGate`: the member holding the grant inflicts one of its
 * statuses (Rover: Electro's Electro Core, Yangyang: Xuanling's Havoc Bane).
 * // Simplification (CLAUDE.md, "Effects exact, timing within budget"): both are
 * // decided once per segment, at its start: an enemy status counts if present
 * // then or inflicted by this member at any point of its segment, and an inflict
 * // gate opens from the swap, not from the first inflict, its duration counted
 * // from the swap. Cost: unmeasured.
 */
function outroGateOpen(buff, enemyStatuses, inflicts) {
    if (buff.enemyStatusGate && !buff.enemyStatusGate.some(status => enemyStatuses.has(status))) return false;
    if (buff.inflictGate && !buff.inflictGate.some(status => inflicts.has(status))) return false;
    return true;
}

/** The statuses the enemy carries at `time` plus the ones this member inflicts (L2). */
function enemyStatusesFor(sim, memberIndex, time, enemyTimeline) {
    return new Set([...enemyTimeline.presentStatusesAt(time), ...sim.memberInflicts[memberIndex]]);
}

/** The team's one enemy timeline as it stands now. */
function teamEnemyTimeline(sim) {
    return buildEnemyStatusTimeline(sim.statusApplications, sim.statusCapRaises,
        { keepStacksOnTick: tickStackKeepers(sim.occupied.map(slot => slot.build)) });
}

/**
 * The buffs of one Outro grant that `recipient` still holds at `time`. An
 * ungated buff always applies; a mode-gated one only when the GIVER is in its
 * mode (four Outros are a menu keyed by mode, and only one branch can be live);
 * a `recipientRole`-gated one only when the recipient carries that role category
 * (Suoming's Unison Boon branch reaches Unison resonators only). A buff with a
 * duration ends that many game seconds after the swap; its `activeUntil` counts
 * from `time`, the clock of a segment starting then (#90). One without lasts
 * the receiver's whole turn.
 */
function grantsHeldAt({ buffs, mode, swapTime }, recipient, time) {
    return buffs.filter(buff => (!buff.mode || buff.mode === mode)
        && (!buff.recipientRole || (recipient?.roles ?? []).some(role => role.category === buff.recipientRole)))
        // Simplification (CLAUDE.md, "Effects exact, timing within budget"): a
        // stacking grant is credited at its cap from the swap. Rebecca's Overlimit
        // is 0.5% Heavy per stack, 1 stack every 0.2s up to 70 (35%), so the cap
        // lands 14s in. Cost: unmeasured.
        .map(buff => (buff.maxStacks > 1 ? { ...buff, value: buff.value * buff.maxStacks } : buff))
        .map(buff => (buff.duration > 0 ? { ...buff, activeUntil: swapTime + buff.duration - time } : buff))
        .filter(buff => buff.activeUntil == null || buff.activeUntil > 0);
}

/**
 * A segment's steps on the team clock (game time), with their real times
 * beside them for display. The segment-local game stamps are dropped: a team
 * step has one clock.
 */
function stepsOnTeamClock(steps, { cursor, realCursor }) {
    return steps.map(({ gameStartTime, gameEndTime, ...step }) => ({
        ...step,
        startTime: gameStartTime + cursor,
        endTime: gameEndTime + cursor,
        realStartTime: step.startTime + realCursor,
        realEndTime: step.endTime + realCursor,
    }));
}

/** What the team did to the target's Tune statuses before this instant, on a clock starting at `origin` (now, for a segment: rupturous-trail.js). */
function tuneHistoryOf(sim, resonatorId, origin = sim.cursor) {
    const steps = sim.segments.flatMap(segment => (segment.steps ?? [])
        .map(step => ({ resonatorId: segment.resonatorId, skillKey: step.skillKey, startTime: step.startTime - origin, endTime: step.endTime - origin })));
    return {
        members: sim.occupied.map(({ build }) => ({ resonatorId: build.resonatorId, resonanceMode: build.resonanceMode ?? null })),
        applications: sim.statusApplications.map(application => ({ ...application, t: application.t - origin })),
        breaks: steps.filter(step => step.skillKey === TUNE_BREAK_STEP_KEY).map(step => ({ start: step.startTime, end: step.endTime })),
        steps: steps.filter(step => step.resonatorId === resonatorId),
    };
}

/** An Intro's or Outro's steps on the team clock. */
function handoffSteps(result, sim) {
    return stepsOnTeamClock(result?.steps ?? [], sim).map(step => ({ ...step, isHandoff: true }));
}

/**
 * Stage: the auto-injected Intro segment (every member on every entry except
 * the very first). Advances the cursor by the Intro's own cast time.
 */
function runIntroSegment(sim, turn) {
    if (!turn.handoffFired) return;
    const { build, memberIndex, accum } = turn;
    // The returned carry hands the gauge on to the rotation segment of this same
    // turn — the Intro is a cast like any other and its income has to reach the
    // cast that spends it. A refused intro returns the carry unchanged.
    const enemyTimeline = teamEnemyTimeline(sim);
    const { result: introResult, carry, reason } = runSegment(SEGMENT_KIND.INTRO, { build }, {
        dataset: sim.dataset, timingMode: sim.timingMode, startTime: sim.cursor,
        target: memberTargetAt(sim, memberIndex, sim.cursor),
        amplifyContext: amplifyFor(sim, turn, enemyStatusesFor(sim, memberIndex, sim.cursor, enemyTimeline)),
        teamBuffs: memberTeamBuffsAt(sim, turn, sim.cursor).teamBuffs,
        externalBuffWindows: timelineWindowsFor(sim, build.resonatorId, sim.cursor),
        tuneStrainAmplify: teamTuneStrainAmplify(sim, build.resonatorId),
    }, sim.memberCarry[memberIndex]);
    sim.memberCarry[memberIndex] = carry;
    const introTime = introResult?.totals.gameTime ?? OUTRO_CAST_TIME;
    const introRealTime = introResult?.totals.time ?? OUTRO_CAST_TIME;
    // SKILL damage only — see the note on rotDmg below.
    const introDmg  = introResult?.totals.skillDamage ?? 0;
    sim.concertoGauge[memberIndex] = Math.min(CONCERTO_MAX, sim.concertoGauge[memberIndex] + concertoGainOf(introResult));

    // Offset every step's timestamps by the current cursor — introResult
    // is simulated in isolation (its own steps start at 0).
    const offsetIntroSteps = handoffSteps(introResult, sim);
    appendToEnemyTimeline(sim, offsetIntroSteps, memberIndex, introResult?.stateWindows);

    const segment = {
        slotIndex:     turn.slot.slotIndex,
        resonatorId:   build.resonatorId,
        resonatorName: turn.name,
        buildId:       build.id,
        kind:          SEGMENT_KIND.INTRO,
        pass:          turn.pass,
        startTime:     sim.cursor,
        endTime:       sim.cursor + introTime,
        realStartTime: sim.realCursor,
        realEndTime:   sim.realCursor + introRealTime,
        damage:        introDmg,
        steps:         offsetIntroSteps,
        simResult:     introResult,
        reason,
    };
    sim.segments.push(segment);
    creditTeamGaugeIncome(sim, segment);
    accrueSegmentWindowsToTimeline(sim.timeline, segment, turn.name);
    accrueChainEffectWindowsToTimeline(sim.timeline, sim.memberWindowSpecs[memberIndex], segment, turn.name);
    accum.introDamage += introDmg;
    accum.damage      += introDmg;
    accum.time        += introRealTime;
    accum.gameTime    += introTime;
    sim.cursor        += introTime;
    sim.realCursor    += introRealTime;
    creditTraceToLedger(sim, introResult, memberIndex);
}

/**
 * Stage: the member's own rotation segment. Strips any manually-placed
 * Intro/Outro step (those casts are accounted for exclusively by the
 * auto-injected segments, so keeping them would double-count), applies
 * team-aware status gating + team-wide buff bundles + Havoc Bane DEF shred,
 * reports any Resonance Energy shortfall when enabled, and advances the cursor.
 *
 * Returns { segmentDuration, memberTarget } — the on-field window the off-field
 * stage needs — or null when the member has no rotation.
 */
function runRotationSegment(sim, turn) {
    const { build, memberIndex, accum } = turn;
    const turnBuild = withOpeningRotation(build, turn.pass);
    const teamBuild = capTuneBreaksPerPass(withoutAutoCastSteps(turnBuild, sim.dataset), sim, turn);
    if (!teamBuild.rotation?.length) return null;

    // Team-aware status gating (L2): statuses present at this point in the
    // team rotation (from earlier members, persisting) PLUS the ones THIS
    // member inflicts during its own window.
    const enemyTimeline = teamEnemyTimeline(sim);
    const enemyStatuses = enemyStatusesFor(sim, memberIndex, sim.cursor, enemyTimeline);
    const { teamBuffs, prevIncoming } = memberTeamBuffsAt(sim, turn, sim.cursor);

    const memberTarget = memberTargetAt(sim, memberIndex, sim.cursor, enemyTimeline);

    // Derived opener (2026-07-12): pad or gate this pass's consuming
    // Liberations against the member's LIVE gauge — see opener.js.
    // REPORT-ONLY. The rotation runs exactly as authored either way; this names
    // the Liberations the build cannot pay for and the ER that would fund them.
    const energy = sim.deriveOpeners ? deriveEnergyShortfalls({
        rotation: teamBuild.rotation,
        skillMap: effectiveSkillMap(sim.dataset, build.resonatorId) ?? {},
        echoEnergyGain: sim.memberEchoGain[memberIndex],
        er: sim.memberStats[memberIndex].stats.energyRegen,
        liberationCost: sim.memberCost[memberIndex],
        gaugeStart: sim.memberGauge[memberIndex],
    }) : null;
    // The rotation is never rewritten now — no filler spliced, no cast dropped.
    const simBuild = teamBuild;

    // Conditional chain/inherent effects auto-resolve from the rotation
    // (trigger × window) — one resolution path for both sims.
    // externalBuffWindows: team-wide buff windows already live on the
    // team-buff timeline (earlier members/passes), shifted to this segment's
    // local time — literal team-time overlap.
    const teamContext = {
        dataset: sim.dataset, timingMode: sim.timingMode, startTime: sim.cursor,
        target: memberTarget, amplifyContext: amplifyFor(sim, turn, enemyStatuses), enemyStatuses, teamBuffs,
        externalBuffWindows: timelineWindowsFor(sim, build.resonatorId, sim.cursor),
        tuneStrainAmplify: teamTuneStrainAmplify(sim, build.resonatorId),
        tuneHistory: hasRupturousTrail(build) ? tuneHistoryOf(sim, build.resonatorId) : null,
    };
    let { result: simResult, carry } = runSegment(SEGMENT_KIND.ROTATION, { build: simBuild }, teamContext, sim.memberCarry[memberIndex]);
    // The window's length is known only once the segment has run; a gauge level
    // never moves a step's timing, so the rerun keeps the same window.
    const teamHits = teammateHitsInWindow(sim, memberIndex, simResult.totals.gameTime, memberTarget);
    // A buff this member's own inflicts open (Kumokiri, Forged Dwarf Star) needs the same rerun.
    const opensOwnBuff = sim.memberWeaponSpecs.some((specs, index) => index !== memberIndex && specs.some(spec => spec.recipientInflicts));
    if (teamHits.length || opensOwnBuff) {
        const weaponRuns = weaponTeamRuns(sim, { resonatorId: build.resonatorId, steps: stepsOnTeamClock(simResult.steps, sim) });
        const externalBuffWindows = timelineWindowsFor(sim, build.resonatorId, sim.cursor, { weaponRuns });
        ({ result: simResult, carry } = runSegment(SEGMENT_KIND.ROTATION, { build: simBuild },
            { ...teamContext, teamHits, externalBuffWindows }, sim.memberCarry[memberIndex]));
    }
    // Hand this segment's ending ledger to this member's NEXT segment.
    sim.memberCarry[memberIndex] = carry;
    const segmentDuration = simResult.totals.gameTime;
    // A segment prices no status damage (`sharedEnemy`): the team's enemy
    // timeline does, once, when the run ends.
    const rotDmg  = simResult.totals.skillDamage;
    sim.concertoGauge[memberIndex] = Math.min(CONCERTO_MAX, sim.concertoGauge[memberIndex] + concertoGainOf(simResult));

    // Offset every step's timestamps by the current cursor
    const offsetSteps = stepsOnTeamClock(simResult.steps, sim);
    if (energy) {
        sim.openerAdjustments.push({
            resonatorId: build.resonatorId, pass: turn.pass,
            shortfalls: energy.shortfalls,
            // The ER that would fund every underfunded cast in this pass — the
            // single number a build page can act on.
            requiredEr: energy.shortfalls.reduce(
                (worst, one) => one.requiredEr == null ? worst : Math.max(worst ?? 0, one.requiredEr), null),
        });
    }

    // Cap raises this member's casts arm, on the SHARED enemy: recorded before
    // status damage so a stack landing under the raise is capped correctly.
    sim.statusCapRaises.push(...capRaiseWindowsFromSteps(
        offsetSteps, build.resonatorId, build.chain ?? 0));

    recordApplicatorTierWindows(sim, memberIndex, segmentDuration);
    appendToEnemyTimeline(sim, offsetSteps, memberIndex, simResult.stateWindows);

    const segment = {
        slotIndex:     turn.slot.slotIndex,
        resonatorId:   build.resonatorId,
        resonatorName: turn.name,
        buildId:       build.id,
        kind:          SEGMENT_KIND.ROTATION,
        pass:          turn.pass,
        startTime:     sim.cursor,
        endTime:       sim.cursor + segmentDuration,
        realStartTime: sim.realCursor,
        realEndTime:   sim.realCursor + simResult.totals.time,
        damage:        rotDmg,
        steps:         offsetSteps,
        simResult,
        ...(energy ? { energyShortfalls: energy.shortfalls } : {}),
    };
    sim.segments.push(segment);
    creditTeamGaugeIncome(sim, segment);
    accrueSegmentWindowsToTimeline(sim.timeline, segment, turn.name);
    accrueChainEffectWindowsToTimeline(sim.timeline, sim.memberWindowSpecs[memberIndex], segment, turn.name);
    if (prevIncoming) attachIncomingTransferDisplay(sim, turn, prevIncoming, offsetSteps, segmentDuration);

    accum.damage    += rotDmg;
    accum.time      += simResult.totals.time;
    accum.gameTime  += segmentDuration;
    accum.stepCount += simResult.totals.stepCount;
    // Accumulate healing and shielding from this member's steps
    for (const step of simResult.steps) {
        accum.heal   += step.stepHeal   ?? 0;
        accum.shield += step.stepShield ?? 0;
    }
    sim.cursor += segmentDuration;
    sim.realCursor += simResult.totals.time;
    creditTraceToLedger(sim, simResult, memberIndex);
    // Record which off-field trigger categories this member has now actually
    // cast (not just "had a turn") — see applyOffFieldContributions.
    for (const step of simResult.steps) {
        const trigger = triggerOfSkillType(step.skillType);
        if (trigger) sim.firedTriggers[memberIndex].add(trigger);
    }
    return { segmentDuration, memberTarget };
}

/**
 * The team buffs a member's segment starting at `time` reads: the teammates'
 * flat team-wide bundles, the previous member's incoming-resonator transfer and
 * this member's distinct-applicator tier. Intro, rotation and Outro all read it
 * (roadmap step 16, #114); the per-hit scope match decides which hits it pays.
 */
function memberTeamBuffsAt(sim, turn, time) {
    const { build, memberIndex } = turn;
    // Team-wide auras (L3) + the PREVIOUS member's incoming-resonator
    // transfer (e.g. a Wishes wielder's Snowfall Outro → +25% Glacio DMG to
    // whoever swaps in — gated on the prev member's own inflict).
    // Pact of Neonlight Leap's second half scales off the Tune Break Boost of
    // the resonator swapping IN — which is THIS member, not the one handing the
    // buff over (the game reads the buff HOLDER's attribute set, policy[2] = 0).
    // `sim.tuneStrain.perMember` already holds each member's total for the whole
    // team, so this reads it rather than recomputing a second, divergable one.
    const incomingSources = {
        [DERIVED_SOURCE.TUNE_BREAK_BOOST]:
            sim.tuneStrain?.perMember?.get(build.resonatorId)?.points ?? 0,
    };
    const prevIncoming = (turn.handoffFired && turn.prevReso)
        ? incomingResonatorContribution(turn.prevBuild, sim.dataset, turn.prevReso, incomingSources) : null;
    const ownTier = distinctApplicatorTierContribution(
        build.resonatorId, build.resonanceMode ?? null, distinctApplicatorCounter(sim, memberIndex, time), build.chain ?? 0);
    const teamBuffs = mergeTeamBundles([sim.externalTeamBuffs(memberIndex), prevIncoming, ownTier]);

    return { teamBuffs, prevIncoming };
}

// Distinct-applicator tier (Snow Rust-style): how many distinct teammates
// have, by this point, inflicted a qualifying status — counting earlier
// members from the shared timeline PLUS this member itself if its own kit
// inflicts one (same "assume this member's own inflicts apply for its
// whole window" approximation as runRotationSegment's enemyStatuses).
function distinctApplicatorCounter(sim, memberIndex, time) {
    return (statuses) => {
        const applicatorIds = distinctApplicators(sim.statusApplications, statuses, time);
        if (statuses.some(status => sim.memberInflicts[memberIndex].has(status))) {
            applicatorIds.add(sim.occupied[memberIndex].build.resonatorId);
        }
        return applicatorIds;
    };
}

/**
 * The target a member's segment starting at `time` is priced against: the plain
 * target plus the DEF the team has taken off the enemy by then. Every segment
 * kind a member plays (Intro, rotation, Outro) reads it; the off-field lane
 * shares the on-field member's.
 *
 * Havoc Bane DEF shred (L4): a teammate's Havoc Bane lowers enemy DEF for
 * everyone. statusStacksAt already clamps to the cap in force at this instant,
 * which a teammate's raise may have lifted above the base (enemy-status.js
 * STATUS_CAP_RAISES), so clamping again to the BASE here would undo it.
 *
 * Thread-of-Bane DEF IGNORE (L4b): a SEPARATE multiplicative factor from
 * defShred (the formula is (1-defShred)(1-defIgnore)), earned by THIS member's
 * own inflicts inside the granting kit's Outro gate. Both are point-sampled at
 * segment start: a window opening mid-segment is credited from the NEXT segment
 * on, never retroactively.
 */
function memberTargetAt(sim, memberIndex, time,
    enemyTimeline = buildEnemyStatusTimeline(sim.statusApplications, sim.statusCapRaises)) {
    const build = sim.occupied[memberIndex].build;
    const havocStacks = enemyTimeline.statusStacksAt('havoc_bane', time);
    const memberDefIgnore = defIgnoreForMemberAt(
        sim.defIgnoreGates,
        sim.occupied.map(slot => ({ resonatorId: slot.build.resonatorId, chain: slot.build.chain ?? 0 })),
        sim.memberInflicts[memberIndex],
        time,
        build.resonatorId);
    if (havocStacks <= 0 && memberDefIgnore <= 0) return sim.target;
    return { ...sim.target,
        ...(havocStacks > 0 ? { defShred: havocStacks * HAVOC_BANE_PER_STACK } : {}),
        ...(memberDefIgnore > 0 ? { defIgnore: (sim.target.defIgnore ?? 0) + memberDefIgnore } : {}) };
}

/**
 * What this member's applicator tiers put on the enemy while it is the active
 * Resonator (status amplifies, an extra instance per application): this
 * rotation segment, up to but not including its swap-out instant, which belongs
 * to the next member. Its own Intro is outside: no rule derives one there yet.
 *
 * Simplification (CLAUDE.md, "Effects exact, timing within budget"): a tier
 * that outlasts the segment (`offField`, Hiyuki S6) opens with it, not when its
 * stack lands in a teammate's. Cost: at most 0.19 % (1110-1509-1108 S6).
 */
function recordApplicatorTierWindows(sim, memberIndex, segmentDuration) {
    const { build } = sim.occupied[memberIndex];
    const window = { start: sim.cursor, end: sim.cursor + segmentDuration - JUST_BEFORE_SECONDS };
    const tierArguments = [build.resonatorId, build.resonanceMode ?? null,
        distinctApplicatorCounter(sim, memberIndex, sim.cursor), build.chain ?? 0];
    for (const { offField, ...amplify } of distinctApplicatorStatusAmplifies(...tierArguments)) {
        sim.statusAmplifies.push({ ...amplify, ...window, ...(offField ? { end: Infinity } : {}) });
    }
    const extra = distinctApplicatorExtraInstance(...tierArguments);
    const multiplier = sim.dataset.afflictionDamage?.multipliers.find(row => row.buffId === extra?.buffId)?.byStacks['1'];
    if (multiplier) {
        sim.extraInstanceWindows.push({ ...window, status: extra.status, anyApplicator: extra.anyApplicator, multiplier,
            ownerId: build.resonatorId, ownerLevel: build.level ?? DEFAULT_RESONATOR_LEVEL });
    }
}

/**
 * Sub-stage: append this member's per-cast status applications, and the cap
 * raises they and its casts arm, to the team's one enemy timeline (L1), so
 * later members see them persist. Nothing is priced here: team-sim prices the
 * whole timeline once, when the run ends (`resolveEnemyStatusDamage`).
 *
 * A stack hit (Glacio Chafe) keeps the stack count the timeline holds as it is
 * appended (`stackPricing`, kept on purpose by #106); the enemy it meets is
 * read when it lands, at pricing (#71).
 */
function appendToEnemyTimeline(sim, offsetSteps, memberIndex, stateWindows) {
    const build = sim.occupied[memberIndex].build;
    const own = statusApplicationsOf(sim, offsetSteps, memberIndex);

    // Cap raises on the SHARED enemy, recorded BEFORE any stack lands so a stack
    // gained under a raise is capped correctly. Three kinds, in order:
    //   1. gates this member's casts open, which outlive its segment;
    //   2. raises this member's own casts arm;
    //   3. raises the applications themselves arm, for ANY member owning an
    //      inflict-triggered raise — a raise belongs to the enemy, so one
    //      teammate's Ceaseless Landscape lifts the cap for whoever inflicts.
    sim.raiseGates.push(...capRaiseGateWindows(offsetSteps, build.resonatorId, build.chain ?? 0));
    sim.statusCapRaises.push(...capRaiseWindowsFromSteps(offsetSteps, build.resonatorId, build.chain ?? 0));
    sim.statusCapRaises.push(...capRaiseWindowsFromInflicts(
        own,
        sim.occupied.map(slot => ({ resonatorId: slot.build.resonatorId, chain: slot.build.chain ?? 0 })),
        sim.raiseGates));

    // Status amplifies this member's states hold: they pay every member's
    // instances of that status (statusAmplifyWindows).
    sim.statusAmplifies.push(...statusAmplifyWindows(stateWindows, build,
        sim.dataset.resonators.find(entry => entry.id === build.resonatorId), sim.cursor));

    const capRaiseCount = sim.statusCapRaises.length;
    for (const application of own) {
        sim.statusApplications.push({ ...application, stackPricing: { capRaiseCount } });
    }
}

/**
 * The statuses a member's steps inflict. An Intro or Outro (`isHandoff`) inflicts
 * only by a rule: the every-damaging-step fallback would invent stacks the kit
 * does not grant (#130).
 */
function statusApplicationsOf(sim, offsetSteps, memberIndex) {
    const build = sim.occupied[memberIndex].build;
    const rules = statusApplyRules(build.resonatorId, build.resonanceMode ?? null, sim.dataset, build.chain ?? 0);
    return applicationsFromSteps(rules ? offsetSteps : offsetSteps.filter(step => !step.isHandoff), sim.memberInflicts[memberIndex],
        build.resonatorId, build.level ?? DEFAULT_RESONATOR_LEVEL, rules);
}

/**
 * Sub-stage: incoming-resonator transfer DISPLAY (2026-07-15, closing the
 * "transfers are unrendered" gap): the Outro→Intro handoff bundle (e.g.
 * Wishes' "+25% Glacio DMG to the incoming Resonator") is applied FLAT to
 * this whole rotation by the teamBuffs merge — so its honest strips span
 * exactly this segment, in the RECEIVING member's own lane (it buffs this
 * member specifically, not the team). Display-only: never accrued to the
 * team-buff timeline (it's already applied), never team-wide. Steps list it
 * for tooltip transparency.
 */
function attachIncomingTransferDisplay(sim, turn, prevIncoming, offsetSteps, segmentDuration) {
    const entries = incomingDisplayEntries(prevIncoming, sim.cursor, sim.cursor + segmentDuration, turn.prevReso?.name ?? '?');
    if (!entries.length) return;
    const list = sim.timeline.memberStackedBuffWindows.get(turn.build.resonatorId) ?? [];
    list.push(...entries);
    sim.timeline.memberStackedBuffWindows.set(turn.build.resonatorId, list);
    for (const step of offsetSteps) {
        for (const entry of entries) (step.activeBuffNames ??= []).push(`${entry.name} · from ${entry.sourceName}`);
    }
}

/**
 * What one benched member's off-field actions land over an on-field window of
 * `segmentDuration` game seconds (computeOffFieldContribution), or null when its kit has none.
 *
 * Simplification (CLAUDE.md, "Effects exact, timing within budget"): no action
 * lands in a freeze. Zhezhi's and Cantarella's hits are ticks of a buff, which
 * pause with the clock (#174); the hit-triggered rest would add one hit per
 * freeze. Cost: at most +0.24 % (Mortefi/Shorekeeper/Jiyan, 352 suggested teams).
 */
function offFieldContributionOf(sim, offMemberIndex, windowStart, segmentDuration, memberTarget) {
    const offSlot = sim.occupied[offMemberIndex];
    const offFieldResonator = sim.dataset.resonators.find(resonator => resonator.id === offSlot.build.resonatorId);
    if (!offFieldResonator?.offFieldActions?.length) return null;

    // Compute states ever active in the off-field member's rotation,
    // used to gate requiresState actions.
    const offStateDefs = stateDefsForResonator(offSlot.build.resonatorId, offSlot.build.chain);
    let offMemberStates = null;
    if (offStateDefs.length > 0) {
        const offSkillMap = effectiveSkillMap(sim.dataset, offSlot.build.resonatorId) ?? {};
        const timeline = computeStateTimeline(offSlot.build.rotation ?? [], offSkillMap, offStateDefs);
        offMemberStates = new Set();
        for (const stateSet of timeline.activeAt) for (const stateName of stateSet) offMemberStates.add(stateName);
    }
    const enemyTimeline = teamEnemyTimeline(sim);
    return computeOffFieldContribution({
        build:         offSlot.build,
        dataset:       sim.dataset,
        stats:         sim.memberStats[offMemberIndex].stats,
        windowSeconds: segmentDuration,
        target:        memberTarget,   // shares the window's Havoc Bane DEF shred
        computeDamage,
        memberStates:  offMemberStates,
        firedTriggers: sim.firedTriggers[offMemberIndex],
        amplifyAt: (offset, hit) => amplifyOnHit(offFieldAmplifyAt(sim, offMemberIndex, windowStart + offset, enemyTimeline), hit),
    });
}

/**
 * The benched teammates' off-field hits over the on-field member's own window,
 * on the segment clock, for a member whose gauge fills on any member's damage
 * (Jinhsi): her walk takes them, so a Stella Glamor late in her turn sees them.
 */
function teammateHitsInWindow(sim, memberIndex, segmentDuration, memberTarget) {
    if (!sim.teamIncomeDefs[memberIndex].some(def => def.onDamage)) return [];
    return sim.occupied.flatMap((_, offMemberIndex) => {
        if (offMemberIndex === memberIndex) return [];
        const contribution = offFieldContributionOf(sim, offMemberIndex, sim.cursor, segmentDuration, memberTarget);
        return contribution ? offFieldActionEvents(contribution.actions, 0) : [];
    });
}

/**
 * Stage: every OTHER occupied member's off-field damage while the current
 * member was on-field (turrets, coordinated attacks, companion summons, …),
 * computed from each off-field member's pre-resolved stats + offFieldActions.
 *
 * An action requires its SPECIFIC trigger to have actually fired at least
 * once — OffFieldAction.trigger ('liberation'|'outro'|'skill'|'forte') names
 * the cast that sets the mechanic up (maintainer-confirmed 2026-07-11:
 * "needs actual condition verification if the off-field damage has been
 * activated e.g. by a Liberation cast", not merely "has ever been on-field"
 * — a member who has only Basic-Attacked so far hasn't set up their
 * Liberation-gated mechanic yet). sim.firedTriggers tracks the categories
 * each member has fired, populated as their own segments simulate.
 */
function applyOffFieldContributions(sim, turn, { segmentDuration, memberTarget }) {
    for (let offMemberIndex = 0; offMemberIndex < sim.occupied.length; offMemberIndex++) {
        if (offMemberIndex === turn.memberIndex) continue;   // skip the on-field member
        const offSlot  = sim.occupied[offMemberIndex];
        const offFieldResonator = sim.dataset.resonators.find(resonator => resonator.id === offSlot.build.resonatorId);
        const contribution = offFieldContributionOf(sim, offMemberIndex, sim.cursor - segmentDuration, segmentDuration, memberTarget);
        if (!contribution) continue;

        // Re-price every action the pipeline CAN resolve (one with a real
        // skillKey) through the ordinary damage lane, so it takes the owner's
        // buffs and can drive triggers/conditions like any other cast. The bare
        // formula figure is replaced, never added to.
        const { damage: simulatedDamage, steps: offFieldSteps } =
            simulateOffFieldActions(sim, offMemberIndex, contribution, memberTarget, segmentDuration);
        const bareDamage = contribution.actions
            .filter(entry => !offFieldSteps.some(step => step.offFieldAction === entry.action))
            .reduce((sum, entry) => sum + entry.damage, 0);
        const totalDamage = bareDamage + simulatedDamage;

        if (totalDamage > 0) {
            sim.memberAcc[offMemberIndex].offFieldDmg += totalDamage;
            sim.memberAcc[offMemberIndex].damage      += totalDamage;

            const segment = {
                slotIndex:     offSlot.slotIndex,
                resonatorId:   offSlot.build.resonatorId,
                resonatorName: offFieldResonator.name,
                buildId:       offSlot.build.id,
                kind:          SEGMENT_KIND.OFF_FIELD,
                pass:          turn.pass,
                // The on-field member's walk already took these hits (teammateHitsInWindow).
                onFieldResonatorId: turn.build.resonatorId,
                startTime:     sim.cursor - segmentDuration,
                endTime:       sim.cursor,
                damage:        totalDamage,
                steps:         offFieldSteps,
                offFieldActions: contribution.actions,
                simResult:     null,
            };
            sim.segments.push(segment);
            creditTeamGaugeIncome(sim, segment);
            // Real steps mean real status applications: an Erosion Field tick is
            // a damaging instance from its owner, so it builds Fusion Burst the
            // same way her on-field casts do — which is most of why the lane
            // matters (more stacks → more detonations), not the tick damage.
            if (offFieldSteps.length) appendToEnemyTimeline(sim, offFieldSteps, offMemberIndex);
        }
    }
}

/**
 * Stage: what follows a member's own casts in a turn — teammates' off-field
 * damage over that window, every field hit landed so far, then the swap.
 */
function endTurn(sim, turn, onFieldWindow) {
    if (onFieldWindow) applyOffFieldContributions(sim, turn, onFieldWindow);
    runFieldSummons(sim, turn.pass);
    runConcordResponses(sim, turn.pass);
    recordOutroSwap(sim, turn);
    swapOutGauges(sim, turn.memberIndex);
}

/**
 * Stage: every field hit that landed since the last call, for every member
 * whose kit spawns one (`fieldSummons`, off-field.js fieldHitTimes). A field
 * hits on its own clock from the cast that spawned it, whoever is on-field, so
 * it is priced here rather than per teammate window. Each hit is its own
 * off-field cast at its own time: it takes the owner's buffs then, lands on
 * the shared enemy (it applies the owner's statuses like any other hit), and
 * occupies no slice of the timeline. A hit past the fight's end never lands.
 *
 * A field its owner's Outro spawns (#92) is spawned by each Outro swap, which
 * is a segment, never a step; one a teammate's cast overloads (Rebecca's turret
 * and Lucy's Intro) is handed that teammate's casts of that kind.
 */
function runFieldSummons(sim, pass) {
    // Per member, the team time up to which its field hits are priced.
    sim.fieldPricedUntil ??= sim.occupied.map(() => 0);
    sim.occupied.forEach((slot, memberIndex) => {
        const build = slot.build;
        const resonator = sim.dataset.resonators.find(entry => entry.id === build.resonatorId);
        if (!resonator?.fieldSummons?.length) return;
        const own = sim.segments.filter(segment => segment.resonatorId === build.resonatorId);
        const casts = [
            ...own.filter(segment => segment.kind === SEGMENT_KIND.INTRO || segment.kind === SEGMENT_KIND.ROTATION).flatMap(segment => segment.steps),
            ...own.filter(segment => segment.kind === SEGMENT_KIND.OUTRO).map(({ startTime, realStartTime }) => ({ skillKey: OUTRO_SWAP, startTime, realStartTime })),
        ];
        const teamCasts = castsHoldingBulletsOf(sim, build.resonatorId);
        const from = sim.fieldPricedUntil[memberIndex];
        for (const field of resonator.fieldSummons) {
            const overloadCasts = field.overload ? sim.segments
                .filter(segment => segment.resonatorId === field.overload.castBy && segment.kind === field.overload.castKind) : [];
            const hits = fieldHitTimes(casts, field, build.chain ?? 0, overloadCasts, teamCasts)
                .filter(hit => hit.time >= from && hit.time < sim.cursor);
            if (hits.length) priceFieldHits(sim, memberIndex, field, hits, pass);
        }
        sim.fieldPricedUntil[memberIndex] = sim.cursor;
    });
}

/**
 * Stage: every Tune Concord response since the last call (#164), priced like a field hit: beside the
 * timeline, at its own time, on what its owner holds then.
 */
function runConcordResponses(sim, pass) {
    const from = sim.concordPricedUntil ?? 0;
    sim.concordPricedUntil = sim.cursor;
    const { members, applications, breaks } = tuneHistoryOf(sim, null, 0);
    if (!breaks.length || !applications.some(({ status }) => status === 'tune_concord')) return;
    const hits = sim.segments.flatMap(({ resonatorId, steps }) =>
        (steps ?? []).flatMap(damageHitsOf).map(hit => ({ ...hit, resonatorId })));
    const responses = tuneConcordResponses({ members, applications, breaks, hits })
        .filter(({ time }) => time >= from && time < sim.cursor);
    sim.occupied.forEach(({ build }, memberIndex) => {
        const own = responses.filter(({ resonatorId }) => resonatorId === build.resonatorId);
        if (own.length) priceFieldHits(sim, memberIndex, { name: TUNE_CONCORD_RESPONSE }, own, pass);
    });
}

/**
 * Every on-field cast so far, with the seconds it stops `ownerId`'s bullets. The
 * hold stops everyone's but the caster's own (client `TimeController.StopInner`, #174).
 * Hypothesis, unverified: a benched owner's bullets are held too. If not: 34 of 352 suggested teams move, at most +1.83 %.
 */
function castsHoldingBulletsOf(sim, ownerId) {
    return sim.segments
        .filter(segment => segment.kind === SEGMENT_KIND.INTRO || segment.kind === SEGMENT_KIND.ROTATION)
        .flatMap(({ resonatorId, steps }) => {
            const skillMap = effectiveSkillMap(sim.dataset, resonatorId) ?? {};
            return steps.map(step => ({ ...step, bulletHold: resonatorId === ownerId ? 0 : bulletHoldOf(step, skillMap[step.skillKey]) }));
        });
}

/** A step whose animation another step already paid the freeze of (`freezeSource`) holds nothing either. */
function bulletHoldOf(step, skillDef) {
    const paidElsewhere = skillDef?.freezeTime > 0 && !(step.freezeTime > 0);
    return paidElsewhere ? undefined : skillDef?.bulletHoldTime;
}

function priceFieldHits(sim, memberIndex, field, hits, pass) {
    const build = sim.occupied[memberIndex].build;
    const resonator = resonatorAt(sim, memberIndex);
    const enemyTimeline = teamEnemyTimeline(sim);
    let damage = 0;
    const steps = [];
    for (const hit of hits) {
        const result = simulateOffFieldHit(sim, memberIndex, hit.skillKey ?? field.skillKey, hit.time,
            memberTargetAt(sim, memberIndex, hit.time), enemyTimeline);
        damage += result.totals.skillDamage;
        const fieldSteps = result.steps.map(step => ({
            ...step, startTime: hit.time, endTime: hit.time, stepDuration: 0, freezeTime: 0,
            offField: true, fieldSummon: field.name,
        }));
        steps.push(...fieldSteps);
        appendToEnemyTimeline(sim, fieldSteps, memberIndex);
    }
    sim.memberAcc[memberIndex].offFieldDmg += damage;
    sim.memberAcc[memberIndex].damage      += damage;
    const segment = {
        slotIndex:     sim.occupied[memberIndex].slotIndex,
        resonatorId:   build.resonatorId,
        resonatorName: resonator?.name ?? `Resonator ${build.resonatorId}`,
        buildId:       build.id,
        kind:          SEGMENT_KIND.OFF_FIELD,
        pass,
        startTime:     hits[0].time,
        endTime:       hits[hits.length - 1].time,
        damage,
        steps,
        offFieldActions: [],
        simResult:     null,
    };
    sim.segments.push(segment);
    creditTeamGaugeIncome(sim, segment);
}

/**
 * One off-field hit through the ordinary damage lane, on everything its owner
 * holds at `time`. The carry is read, never written back: the hit is not a
 * segment of the member's own timeline.
 */
function simulateOffFieldHit(sim, memberIndex, skillKey, time, target, enemyTimeline) {
    const build = sim.occupied[memberIndex].build;
    return runSegment(SEGMENT_KIND.OFF_FIELD, { build: { ...build, rotation: [skillKey], rotationMeta: [{}] } }, {
        dataset: sim.dataset, timingMode: sim.timingMode, startTime: time, target,
        amplifyContext: offFieldAmplifyAt(sim, memberIndex, time, enemyTimeline),
        enemyStatuses: sim.memberInflicts[memberIndex],
        teamBuffs: sim.externalTeamBuffs(memberIndex),
        externalBuffWindows: timelineWindowsFor(sim, build.resonatorId, time, { offField: true }),
        tuneStrainAmplify: teamTuneStrainAmplify(sim, build.resonatorId),
    }, sim.memberCarry[memberIndex]).result;
}

/**
 * Sub-stage: re-price the off-field actions the pipeline can actually resolve.
 *
 * An off-field hit is ORDINARY damage that happens to land while its owner is
 * benched. The bare `computeOffFieldDamage` path prices it with a naked
 * computeDamage call, which skips everything that makes damage correct here —
 * the owner's conditional effects and buff windows, the team-wide bundles, the
 * DMG-type bucket, and (the part that compounds) status application. So any
 * action naming a real `skillKey` is simulated instead, with exactly the context
 * its owner's own rotation segment would get.
 *
 * Two things deliberately do NOT follow:
 *   - TIME. Off-field damage occupies no slice of the shared timeline: each
 *     synthesized step sits at its own hit's time and never advances the cursor.
 *   - ENERGY / CONCERTO. creditTraceToLedger is not called: the gauge model
 *     credits an off-field member a 50% share of the ACTIVE member's generation
 *     (team-energy.js OFF_FIELD_SHARE) and crediting these casts as well would
 *     double-count the same benched member.
 *
 * @returns {{ damage: number, steps: Array }}
 */
function simulateOffFieldActions(sim, offMemberIndex, contribution, memberTarget, segmentDuration) {
    const skillMap = effectiveSkillMap(sim.dataset, sim.occupied[offMemberIndex].build.resonatorId) ?? {};
    const windowStart = sim.cursor - segmentDuration;
    const enemyTimeline = teamEnemyTimeline(sim);

    let damage = 0;
    const steps = [];
    for (const { action, landings } of contribution.actions) {
        if (!offFieldActionIsSimulable(action, skillMap)) continue;
        for (const { offset, share } of landings) {
            if (share < 1) continue;
            const time = windowStart + offset;
            const result = simulateOffFieldHit(sim, offMemberIndex, action.skillKey, time, memberTarget, enemyTimeline);
            damage += result.totals.skillDamage;
            steps.push(...result.steps.map(step => ({
                ...step, startTime: time, endTime: time, stepDuration: 0, freezeTime: 0, offField: true, offFieldAction: action,
            })));
        }
    }
    return { damage, steps };
}

/**
 * An Outro that heals keeps opening the wearer's heal-triggered team buffs after
 * the swap, once per tick (#96). Each step ends on a tick, so the windows that
 * count casts count the heals. Lucielle's Moby Jr. is unpaid: its heal runs on
 * the server, so whether it counts as hers is unknown (#175).
 * The wearer's own copy comes from her carry, so the ticks join it (#171).
 */
function accrueOutroHealWindows(sim, turn, ticks) {
    const steps = ticks.map((tick, index) => {
        const previous = ticks[index - 1] ?? 0;
        return { index, startTime: previous, endTime: tick, gameStartTime: previous, gameEndTime: tick, stepHeal: 1 };
    });
    const buffWindows = computeBuffWindows(turn.build, sim.dataset, steps)
        .filter(window => window.teamWide && window.stacksByStepIndex);
    accrueSegmentWindowsToTimeline(sim.timeline,
        { resonatorId: turn.build.resonatorId, startTime: sim.cursor, simResult: { steps, buffWindows } }, turn.name);
    const carry = sim.memberCarry[turn.memberIndex];
    if (!ticks.length || !carry.fires) return;
    const heals = ticks.map(tick => ({ gameEndTime: sim.cursor + tick, stepHeal: 1 }));
    sim.memberCarry[turn.memberIndex] = { ...carry, fires: { ...carry.fires, casts: [...carry.fires.casts, ...heals] } };
}

/**
 * The Outro's heal ticks this swap earns. A gated Outro (Suisui's Plume Steps,
 * `outroHealGate`) heals tick i only if the gauge she swaps out with reaches
 * floor i, and only while the field her kit deploys is still up (`raiseGates`).
 * Simplification (CLAUDE.md, "Effects exact, timing within budget"): her return
 * pauses the dance in game; here its later ticks still land. Cost: 0.00 % on the
 * 8 suggested teams where she returns within 18 s (Drizzle rotation).
 */
function paidOutroHealTicks(sim, { memberIndex, build, resonator }) {
    const ticks = resonator.outroHealTicks ?? [];
    const gate = resonator.outroHealGate;
    if (!gate) return ticks;
    const def = resourceDefsForResonator(build.resonatorId, sim.dataset, build.chain ?? 0)
        .find(entry => entry.channel === gate.channel);
    const held = sim.memberCarry[memberIndex].resources?.get(def.name.toLowerCase()) ?? 0;
    const fieldEnd = Math.max(-Infinity, ...sim.raiseGates
        .filter(field => field.resonatorId === build.resonatorId && field.start <= sim.cursor + WINDOW_EDGE_TOLERANCE)
        .map(field => field.end));
    return ticks.filter((tick, index) => held >= gate.floors[index] && sim.cursor + tick <= fieldEnd + WINDOW_EDGE_TOLERANCE);
}

/**
 * Stage: the Outro swap boundary (every member that has a successor). Fires
 * only on a FULL Concerto gauge (consumed by the cast); the readiness is
 * recorded per swap either way, and gates the segment only under
 * enforceConcerto.
 *
 * The Outro plays IN PARALLEL with the incoming member's Intro Skill (both
 * animations run concurrently on swap), not before it — so it must not push
 * the shared cursor forward; only the following Intro's own cast time
 * advances the timeline (maintainer-directed 2026-07-12). The segment keeps
 * its own OUTRO_CAST_TIME-wide display window (a real block on the timeline
 * chart), it just overlaps the next Intro segment instead of preceding it.
 * `accum.time` (this member's own active-time tally) is left untouched for
 * the same reason — the window isn't exclusively theirs.
 */
function recordOutroSwap(sim, turn) {
    const { memberIndex, build } = turn;
    const hasNext = memberIndex < sim.occupied.length - 1 || turn.pass < sim.passCount - 1;
    if (!hasNext) return;
    const nextSlot = sim.occupied[(memberIndex + 1) % sim.occupied.length];
    const ready = sim.concertoGauge[memberIndex] >= CONCERTO_MAX;
    sim.concertoSwaps.push({
        time: sim.cursor, pass: turn.pass,
        outgoingId: build.resonatorId,
        incomingId: nextSlot.build.resonatorId,
        gauge: Math.round(sim.concertoGauge[memberIndex] * 10) / 10,
        ready,
    });
    if (ready) sim.concertoGauge[memberIndex] = 0;   // the handoff consumes it
    sim.prevSwapReady = ready;

    if (!sim.enforceConcerto || ready) {
        // 13 Outro Skills deal real damage (up to 795% of ATK). Their rows were
        // invisible until 2026-08-07 — an Outro node's `level` map is empty, so
        // preprocess walked no params and produced nothing, and this segment
        // scored a hard-coded 0 for every swap in every team.
        const { result: outroResult, reason } = runSegment(SEGMENT_KIND.OUTRO, { build }, {
            dataset: sim.dataset, timingMode: sim.timingMode, startTime: sim.cursor,
            target: memberTargetAt(sim, memberIndex, sim.cursor),
            // Its hits land in the next member's Intro, when the caster is off the field.
            amplifyContext: offFieldAmplifyAt(sim, memberIndex, sim.cursor, teamEnemyTimeline(sim),
                grantsHeldAt(turn.incomingGrant, turn.resonator, sim.cursor)),
            teamBuffs: memberTeamBuffsAt(sim, turn, sim.cursor).teamBuffs,
            externalBuffWindows: timelineWindowsFor(sim, build.resonatorId, sim.cursor, { offField: true }),
            tuneStrainAmplify: teamTuneStrainAmplify(sim, build.resonatorId),
        }, sim.memberCarry[memberIndex]);
        const outroDmg = outroResult?.totals.skillDamage ?? 0;
        const offsetOutroSteps = handoffSteps(outroResult, sim);
        appendToEnemyTimeline(sim, offsetOutroSteps, memberIndex, outroResult?.stateWindows);
        const segment = {
            slotIndex:     turn.slot.slotIndex,
            resonatorId:   build.resonatorId,
            resonatorName: turn.name,
            buildId:       build.id,
            kind:          SEGMENT_KIND.OUTRO,
            pass:          turn.pass,
            startTime:     sim.cursor,
            endTime:       sim.cursor + OUTRO_CAST_TIME,
            realStartTime: sim.realCursor,
            realEndTime:   sim.realCursor + OUTRO_CAST_TIME,
            damage:        outroDmg,
            healTicks:     paidOutroHealTicks(sim, turn),
            steps:         offsetOutroSteps,
            simResult:     outroResult,
            reason,
        };
        sim.segments.push(segment);
        creditTeamGaugeIncome(sim, segment);
        accrueChainEffectWindowsToTimeline(sim.timeline, sim.memberWindowSpecs[memberIndex], segment, turn.name);
        accrueOutroHealWindows(sim, turn, segment.healTicks);
        sim.firedTriggers[memberIndex].add('outro');
        outroCastGauges(sim, memberIndex, sim.cursor);
        // A cap raise the kit hangs on the OUTRO (Chisa's Resonant Thread of
        // Closure) opens its gate here — the swap is the cast, and it is never a
        // step. Pushed before the next member's rotation segment consumes gates.
        sim.raiseGates.push(...capRaiseOutroGates(sim.cursor, build.resonatorId, build.chain ?? 0));
        // The SAME Outro opens the Thread of Bane gate — one node, two bullets.
        sim.defIgnoreGates.push(...defIgnoreOutroGates(sim.cursor, build.resonatorId, build.chain ?? 0));
        // Credited to the OUTGOING member, and NOT to accum.time: the cast runs
        // in parallel with the incoming Intro, so it occupies no exclusive slice
        // of the timeline (see this function's own note on the cursor).
        turn.accum.damage += outroDmg;
        creditTraceToLedger(sim, outroResult, memberIndex);
    }
}


// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * This member's Tune Strain amplify, for every segment it plays. The chain is a
 * TEAM fact — the stack cap is the sum of the responders present and the Boost
 * points are pooled — so it is resolved once for the roster and handed to each
 * member, never re-derived from one build in isolation.
 */
function teamTuneStrainAmplify(sim, resonatorId) {
    return sim.tuneStrain.perMember.get(resonatorId)?.amplify ?? 0;
}

/**
 * Team-TIME, stack-aware buff windows per member (2026-07-14) — the data the
 * UI needs to plot a stacking sonata buff's real ramp/decay on the team
 * timeline, instead of memberBuffWindows' flat boolean-presence blocks.
 *
 * Each team-sim segment already carries BOTH a team-time-shifted `steps`
 * array AND the original `simResult` (with sim.js's rich, LOCAL-time
 * `buffWindows[*].stacksByStepIndex`) — `segment.steps[i]` and
 * `segment.simResult.steps[i]` are the same step, index-aligned, shifted by the
 * constant `segment.startTime` (team-sim.js always builds `segment.steps` as
 * `stepsOnTeamClock(simResult.steps, sim)`). So a rich window's
 * LOCAL [start,end] converts to TEAM time by adding that same shift, and its
 * per-step stack count (windowStacksAtStep, sim.js — the SAME function that
 * already drives damage scaling, so display can never disagree with damage)
 * converts to a team-time sample by pairing it with `segment.steps[i]`.
 *
 * Each segment states a window still running from an earlier one again (#171).
 * `stacksWithinLimit` pays such a pair once, which is exact only for a team-wide
 * buff with a limit of 1 stack (all of them; tests/team-buffs.test.mjs).
 *
 * Called PER SEGMENT, in-loop, right after the segment simulates
 * (accrueSegmentBuffWindows) — the same entries feed both the display map
 * and the team-buff timeline, so what the UI shows and what teammates are
 * credited can never disagree. RECEIVED (external) windows are skipped:
 * the granting member's own segment already emits them.
 *
 * @param {object} segment — one TeamSimResult segment (must carry simResult)
 * @returns {Array<{name, sonataName, trigger, bonusPct, bonusKind, element,
 *   dmgType, maxStacks, start, end, teamWide, raw,
 *   samples:Array<{start,end,stacks}>}>}
 */
function stackedWindowsForSegment(segment) {
    const rich = segment.simResult?.buffWindows;
    const localSteps = segment.simResult?.steps;
    if (!rich?.length || !localSteps?.length) return [];
    const shift = segment.startTime;
    const lastLocalEnd = localSteps[localSteps.length - 1].gameEndTime;
    const list = [];
    for (const richWindow of rich) {
        const window = { ...richWindow, start: richWindow.gameStart, end: richWindow.gameEnd };
        if (window.external) continue;   // received from a teammate — not ours to emit
        if (!(window.bonusPct > 0)) continue;
        // TEAM-WIDE tag (2026-07-15): a buff whose recipient is the whole
        // team ("ATK of all party members") reaches every member — the UI
        // renders it in a shared team-wide lane, and the team-buff timeline
        // schedules it into later segments. Structurally-tagged windows (the
        // echo team buff) carry the flag; parsed sonata buffs are classified
        // from the same raw text the timeline distribution uses.
        const teamWide = window.teamWide ?? isTeamWideBuff(window.raw ?? '');
        const samples = localSteps.map(step => ({
            start: step.gameStartTime + shift,
            end: Math.max(step.gameStartTime, Math.min(step.gameEndTime, window.end)) + shift,
            stacks: windowStacksAtStep(richWindow, step),
        }));
        // A TEAM-WIDE buff whose life outlasts the wielder's own segment
        // (e.g. a 30s team-ATK buff triggered late in the rotation) keeps
        // benefiting whoever is on-field AFTER the wielder switches out — so
        // its strip must CONTINUE past the segment boundary to the buff's
        // real end, not cut off at the resonator switch (2026-07-15). Tail
        // stack level: `w.end` for a trigger-derived window is last-gain +
        // duration, and gains are step-END times ≤ the segment end — so a
        // window with w.end past the segment is PROVABLY ≥1 stack live through
        // the whole tail (the final gain's own life), even when no step START
        // ever sampled it (a buff gained on the wielder's very last cast —
        // e.g. a 1-step __echo__ rotation). max(lastStacks, 1) also keeps a
        // higher multi-stack level when the last sample saw one. Self buffs
        // stay capped: once their wielder is off-field they do nothing.
        const lastStacks = samples.length ? samples[samples.length - 1].stacks : 0;
        let end = Math.min(window.end, lastLocalEnd);
        if (teamWide && window.end > lastLocalEnd + WINDOW_EDGE_TOLERANCE) {
            samples.push({ start: lastLocalEnd + shift, end: window.end + shift, stacks: Math.max(lastStacks, 1) });
            end = window.end;
        }
        list.push({
            name: window.label, sonataName: window.sonataName, trigger: window.trigger,
            bonusPct: window.bonusPct, bonusKind: window.bonusKind, element: window.element, dmgType: window.dmgType,
            maxStacks: Math.max(0, ...samples.map(sample => sample.stacks)),
            start: Math.max(window.start, localSteps[0].gameStartTime) + shift, end: end + shift,
            samples,
            teamWide, buffKey: window.buffKey, stackLimit: window.stackLimit,
            raw: window.raw ?? '',
        });
    }
    return list;
}

// Incoming-resonator transfer bundle → display window entries for the
// RECEIVING member's lane (2026-07-15). The transfer is applied FLAT to the
// receiving member's whole rotation segment (the teamBuffs merge), so each
// non-zero bucket renders as one strip spanning exactly [segStart, segEnd] —
// the display shows what the damage model actually credits. `sourceName`
// names the granting (outgoing) member in the tooltip; the "flat" note
// discloses the duration approximation (transfer clause durations are
// unparsed — the honest v1).
function incomingDisplayEntries(bundle, segStart, segEnd, sourceName) {
    const pct = (value) => { const percent = value * 100; return percent % 1 === 0 ? String(percent) : percent.toFixed(1); };
    const ELEMENT_NAMES = ['', 'Glacio', 'Fusion', 'Electro', 'Aero', 'Spectro', 'Havoc'];
    const DMG_TYPE_NAMES = { basic: 'Basic Attack', heavy: 'Heavy Attack', skill: 'Resonance Skill', liberation: 'Resonance Liberation', echo: 'Echo', intro: 'Intro Skill', outro: 'Outro Skill' };
    const parts = [];
    if (bundle.atkRatio > 0) parts.push({ name: `+${pct(bundle.atkRatio)}% ATK`, bonusPct: bundle.atkRatio, bonusKind: 'atk', element: null, dmgType: null, bucket: 'atkRatio', bucketKey: null });
    if (bundle.critRate > 0) parts.push({ name: `+${pct(bundle.critRate)}% Crit Rate`, bonusPct: bundle.critRate, bonusKind: 'crit', element: null, dmgType: null, bucket: 'critRate', bucketKey: null });
    if (bundle.critDmg > 0) parts.push({ name: `+${pct(bundle.critDmg)}% Crit DMG`, bonusPct: bundle.critDmg, bonusKind: 'crit', element: null, dmgType: null, bucket: 'critDmg', bucketKey: null });
    for (const [el, value] of Object.entries(bundle.dmgByElement ?? {})) if (value > 0)
        parts.push({ name: `+${pct(value)}% ${ELEMENT_NAMES[el] ?? '?'} DMG`, bonusPct: value, bonusKind: 'element', element: Number(el), dmgType: null, bucket: 'dmgByElement', bucketKey: Number(el) });
    for (const [type, value] of Object.entries(bundle.dmgBySkillType ?? {})) if (value > 0)
        parts.push({ name: `+${pct(value)}% ${DMG_TYPE_NAMES[type] ?? type} DMG`, bonusPct: value, bonusKind: 'unknown', element: null, dmgType: type, bucket: 'dmgBySkillType', bucketKey: type });
    const amp = (bundle.amplifyAll ?? 0)
        + Object.values(bundle.amplifyByElement ?? {}).reduce((sum, value) => sum + value, 0)
        + Object.values(bundle.amplifyByType ?? {}).reduce((sum, value) => sum + value, 0);
    if (amp > 0) parts.push({ name: `+${pct(amp)}% DMG Amplify`, bonusPct: amp, bonusKind: 'amplify', element: null, dmgType: null, bucket: 'amplifyAll', bucketKey: null });

    // WHAT ADDS UP TO THAT NUMBER. A strip reading "+37% Fusion DMG" is two
    // unrelated pieces of gear — Chromatic Foam's 25% and a Reminiscence: Denia
    // echo's 12% — and the sum alone tells a reader neither which set earned it
    // nor which piece to change. Only split when there IS more than one addend;
    // a single source repeated under the headline is noise.
    return parts.map(({ bucket, bucketKey, ...part }) => {
        const addends = (bundle.sources ?? [])
            .filter(source => source.bucket === bucket && source.key === bucketKey);
        return {
            ...part, sourceName,
            breakdown: addends.length > 1
                ? addends.map(source => ({ label: source.label, value: source.value }))
                : null,
            sonataName: `${sourceName} · Outro transfer (flat)`, trigger: 'outro',
            maxStacks: 1, start: segStart, end: segEnd,
            samples: [{ start: segStart, end: segEnd, stacks: 1 }],
            teamWide: false, raw: '',
        };
    });
}

// Merge adjacent same-level ACTIVE samples (stacks > 0) into constant-stack
// runs — the shape the team-buff timeline schedules into later segments
// (windowStacksAtStep reads flat {start,end,stacks} windows directly).
function constantStackRuns(samples) {
    const runs = [];
    let current = null;
    for (const sample of (samples ?? [])) {
        if ((sample.stacks ?? 0) > 0) {
            if (current && current.stacks === sample.stacks && Math.abs(current.end - sample.start) < WINDOW_EDGE_TOLERANCE) current.end = sample.end;
            else { current = { start: sample.start, end: sample.end, stacks: sample.stacks }; runs.push(current); }
        } else current = null;
    }
    return runs;
}

/**
 * Simulate only the Intro Skill for a build.
 * Returns a SimResult with a single step, or null if no intro data.
 */
// Maps a step's mechanical skillType to the OffFieldAction.trigger category
// it satisfies ('liberation'|'outro'|'skill'|'forte' — see off-field.js).
// 'outro' is handled separately (team-sim auto-injects Outro casts as their
// own segment kind, never a step inside a member's own rotation). Everything
// else (basic/heavy/midair/intro) sets up no off-field mechanic.
function triggerOfSkillType(skillType) {
    if (skillType === 'liberation') return 'liberation';
    if (skillType === 'skill') return 'skill';
    if (skillType?.startsWith('forte')) return 'forte';
    return null;
}

/**
 * The rotation this member performs on THIS pass.
 *
 * `build.openerRotation` is an OPTIONAL curated opening pass; `build.rotation`
 * is the steady-state loop. Pass 0 uses the opener when one exists, every later
 * pass the loop.
 *
 * Why it has to be curated rather than derived: the first member on field never
 * gets an Intro (nobody swapped out), so a loop written to open off its own
 * Intro is unplayable on the opening pass — Chisa's arabwuwa loop begins on
 * `basic_2`, which her Intro unlocks and nothing else does. The player's real
 * answer is a DIFFERENT sequence (hers opens on the Resonance Skill), not the
 * same one with filler bolted on. Deriving it was tried and retired; see
 * opener.js. Absent, nothing changes and nothing is invented.
 *
 * It is deliberately not restricted to slot 0. A kit can want a different first
 * pass for its own reasons — a gauge that starts empty, a mode it has to enter
 * once — and the opener is simply "what this resonator does the first time they
 * are on field".
 */
function withOpeningRotation(build, pass) {
    if (pass !== 0 || !build?.openerRotation?.length) return build;
    return { ...build, rotation: [...build.openerRotation], rotationMeta: build.openerRotation.map(() => ({})) };
}

// Drop any Intro/Outro-type step from a member's own authored rotation
// before simulating it in team context (see AUTO_CAST_SKILL_TYPES above).
function withoutAutoCastSteps(build, dataset) {
    const skillMap = effectiveSkillMap(dataset, build.resonatorId);
    if (!skillMap || !build.rotation?.length) return build;
    const filtered = build.rotation.filter(key => !AUTO_CAST_SKILL_TYPES.has(skillMap[key]?.skillType));
    return filtered.length === build.rotation.length ? build : { ...build, rotation: filtered };
}

/**
 * Keep at most ONE Tune Break per pass, across the whole team.
 *
 * A Tune Break is a response to the TARGET's Off-Tune bar, not a cast off a
 * gauge of ours, so the opportunity belongs to the fight rather than to any
 * member: three members moving through one pass share one bar. Without the cap
 * a three-member team would take three, and since the animation stops the
 * combat clock (measured — see sim.js resolveFreezeSchedule) each extra one is
 * damage at zero game-time cost, which compounds straight into DPS.
 *
 * Enforced by REMOVING the surplus steps rather than zeroing them, so nothing
 * downstream — energy, cooldowns, buff windows, the clock — sees a cast that
 * did not happen. The count is reported (`tuneBreaksDropped`) so the UI can say
 * the rotation asked for more than the fight allows.
 */
function capTuneBreaksPerPass(build, sim, turn) {
    const rotation = build.rotation ?? [];
    if (!rotation.includes(TUNE_BREAK_STEP_KEY)) return build;
    const kept = [];
    let dropped = 0;
    for (const key of rotation) {
        if (key !== TUNE_BREAK_STEP_KEY) { kept.push(key); continue; }
        if (sim.tuneBreakUsedInPass) { dropped++; continue; }
        sim.tuneBreakUsedInPass = true;
        kept.push(key);
    }
    if (!dropped) return { ...build, rotation: kept };
    sim.tuneBreaksDropped.push({
        pass: turn.pass, memberIndex: turn.memberIndex,
        resonatorId: build.resonatorId, resonatorName: turn.name, dropped,
    });
    return { ...build, rotation: kept };
}

function emptyResult() {
    return {
        segments:     [],
        memberTotals: [],
        statusDamageGaps: [],
        memberSteps:       new Map(),
        memberBuffWindows: new Map(),
        memberStackedBuffWindows: new Map(),
        teamWideEchoBuffs: [],
        memberEnergy:      new Map(),
        cooldownViolations: [],
        openerAdjustments:  [],
        tuneBreaksDropped:  [],
        tuneStrain:         { cap: 0, stacks: 0, members: [] },
        concerto:     { enforced: false, max: 100, swaps: [] },
        totals: {
            damage: 0, time: 0, gameTime: 0, dps: 0, memberCount: 0, passCount: 0,
        },
    };
}
