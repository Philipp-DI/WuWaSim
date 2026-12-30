// src/core/ability-breakdown.js
/**
 * Rotation breakdown: the team page's axis and per-member DPS, read off a
 * finished team run (roadmap step 7, #105; decided in #59). Pure.
 *
 *   abilityBreakdown(teamResult) -> {
 *     span,          // seconds: the latest segment end on the team clock
 *     members: [{ slotIndex, resonatorId, damage, seconds, gameSeconds, dps }],
 *   }
 *
 * The team clock is game time: it stands still in a freeze, whoever cast it
 * (#62). Under 'open' nothing freezes and it equals real time.
 */
export function abilityBreakdown(teamResult) {
    const members = (teamResult.memberTotals ?? []).map(member => ({
        slotIndex: member.slotIndex,
        resonatorId: member.resonatorId,
        damage: member.damage,
        seconds: member.time,
        gameSeconds: member.gameTime,
        dps: member.gameTime > 0 ? member.damage / member.gameTime : 0,
    }));
    const span = (teamResult.segments ?? []).reduce((latest, segment) => Math.max(latest, segment.endTime), 0);
    return { span, members };
}
