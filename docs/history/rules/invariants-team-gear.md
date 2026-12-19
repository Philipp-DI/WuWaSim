# invariants-team-gear.md — rule history

## A tier's SECOND grant needs its own group key

2026-12-19 (#141): a data grant now ramps by its own `stackLimit` at its
per-stack value, and `sonataWindowGrants` counts rows differing only in `buffId`
as stacks. Before, `grantValue` folded the stack limit into the value and
`parseSonataBuffs` ramped it again by the text's count (Havoc Eclipse paid
+120 % Havoc instead of +30 %). The superseded sentence, verbatim:

`buffId` deliberately does NOT: Void Thunder's two rows differ only there and must stay MERGED, because its "stacks up to 2 times" is read from the TEXT and doubles the single merged window.

## A team grant fired by INFLICTING reaches only inflicters

2026-11-22 (#93): the rule follows Kumokiri's `TriggerPreset[1]` list as
extracted. It supersedes the 2026-11-21 triage decision, which kept Tune Strain
and Tune Rupture counting as negative statuses for Kumokiri's gate. The evidence
that settled it: Kumokiri's inflict triggers (`110036106`/`110036107` and their
rank siblings) list `10011000#10021000#10031000#10041000#10051000#10061000`, the
six element status buffs and nothing else, while Forged Dwarf Star's
(`110049103` and siblings) list `10021000#3160`, naming Tune Strain - Shifting
when the game wants it to count. The superseded clause, as drafted in the
#93 working tree (never on main), verbatim:

    A list naming all six element statuses also accepts Tune Rupture and Tune Strain: maintainer decision 2026-11-21 (#93), hypothesis, unverified, and the data leans against it (Kumokiri's trigger does not list 3159/3160; Forged Dwarf Star's names 3160).
