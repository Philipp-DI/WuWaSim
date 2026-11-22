/**
 * DT_SkillInfo's own SkillGenre enum, decoded from the row names it labels
 * (0 基础普攻 basic, 3 大招 ultimate, 4 QTE, 13 延奏技能 outro, 14 破弱 Tune Break).
 *
 * NOT the damage-type tag skill.damage[*].type uses, which is
 * {0 basic, 1 heavy, 2 liberation, 3 intro, 4 skill, 5 echo}. The two agree on
 * 0 and 1 and diverge from 2 on, so reading one as the other silently swaps
 * skill and liberation (CLAUDE.md, "`SkillGenre` is a THIRD enum").
 */
export const GENRE_CATEGORY = {
    0: 'basic', 1: 'heavy', 2: 'skill', 3: 'liberation', 4: 'intro',
    5: 'dodgeCounter', 6: 'dodge', 7: 'perfectDodge', 8: 'passive',
    9: 'transform', 10: 'sprint', 11: 'airDodge', 12: 'stance',
    13: 'outro', 14: 'tuneBreak',
};

/** "ESkillGenre::NewEnumerator3" -> "liberation"; null when unreadable. */
export function genreCategoryOf(genre) {
    const ordinal = String(genre ?? '').match(/(\d+)$/);
    return ordinal ? GENRE_CATEGORY[Number(ordinal[1])] ?? null : null;
}
