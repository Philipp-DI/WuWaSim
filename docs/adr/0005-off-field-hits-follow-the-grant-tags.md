# Off-field hits read the Outro grants the game keeps off the field

An Outro cast and an off-field hit are priced by their own segments (`team-segment.js`), with their owner off the field. They read an Outro grant only if the game still pays it there (maintainer, 2026-12-31, #147: "follow the game's tags").

- The answer is the grant's own row, never a name list: `paysOffField` needs a stated duration and no on-field tag, neither as a condition to keep the buff (`RemovalTagIgnores`, `keptOnlyWithTags`) nor to have it work (`OngoingTagRequirements`, `activeOnlyWithTags`).
- An Outro's hits land in the next member's Intro. The swap has by then taken the on-field tag from the caster, and with it every grant kept on-field only.
- Each hit is judged at its own game time, so a grant that expires inside a teammate's turn stops paying there.

## Consequences

- The off-field and Outro segments declare `amplifyContext` in `TEAM_INPUTS_READ`.
- A grant with no duration in the data pays nothing off the field: Yangyang: Xuanling's, until #159 settles it.
