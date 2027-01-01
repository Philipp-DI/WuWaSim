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

Until 2026-12-31 (#145): "and team-sim hands each teammate the copy only on the same test (`enemy-status.js inflicterGrantReaches`), never through the flat `teamWide` bundle."

## A weapon's UNCONDITIONAL leading stat is not in ConfigDB

2026-12-29: the blueprint guess is replaced by what the 4.0 client code shows
(`docs/history/2026-12-29-weapon-leading-stat.md`). The superseded row, verbatim:

    | A weapon's UNCONDITIONAL leading stat is not in ConfigDB | "ATK is increased by 12%" / "Increases All-Attribute DMG Bonus by 12%" appears nowhere in the weapon's buff chain, behind the rank tags it grants, or in `WeaponConf.FirstPropId`/`SecondPropId` (those are base ATK and the secondary stat) — and **0 of 127** rank-1 `WeaponReson` rows carry a permanent attribute buff. It most likely lives in the ability blueprints. So `weapon-buffs.js weaponPassiveStats` keeps that clause (reliable: always first, always unconditional) and the data path owns the CONDITIONAL grants, which is where the text reader actually fails |

## A team-wide Outro grant pays every member, and a holder tag can drop a copy

2026-12-31 (#147): the row's last sentence, verbatim, was true until off-field hits read the grants:

    Outro and off-field hits read no Outro amplify yet

Shortened the same day, verbatim: "that tag marks the giver; the text says so for all five (Aemeath, Hiyuki, Hsin, Zani, Cartethyia)".

## A healing Outro opens healing sets off field

Until #175 (2026-12-31):

| A healing Outro opens healing sets off field | Baizhi's, Verina's and Buling's Outros heal after the swap, and every tick fires the wearer's heal-triggered team grant and restarts it (#96; client code and tables). The tick times are data: `extract_outro_buffs.py heal_ticks` walks to each row that executes a heal instance (`db_damage.CalculateType` 1) and times it by the periods and expiries on its route → `resonator.outroHealTicks` → `team-sim.js accrueOutroHealWindows`. A tick exactly on its buff's expiry (Baizhi's 30 s) is left out: unknown. Off-field heals outside that walk are missing (#175) |

## A member holds one team buff per WEAPON NAME (superseded 2026-12-31, #145)

Flat grants: `conditional-buffs.js teammateWeaponBundles`. Cast-timed grants (Emerald Sentence): a new window ends the earlier one, and a wielder receives none (`team-sim.js`).
