"""Extract every resonator's Outro grants from the game's own tables.

The structural join settled in #97, with no tooltip matching anywhere:

    DT_SkillInfo (one per role, keyed by its TABLE)
      -> the rows tagged 角色.Common.技能通用标识.延奏技能 (the Outro skill tag)
      -> SkillGA                      the Outro's gameplay ability blueprint
           -> EX_Int64Const literals passed to a buff-ADD call   (seeds)
         SkillStartBuff               buff ids the row adds itself (Sigrika)
      -> db_buff, walked along the edges the client itself follows
      -> grant leaves (value, scope, duration, policy, gates)

WHY THE ROLE IS KEYED BY ITS TABLE. Calcharo's table keys its Outro rows
1303701/1303702, which is Yuanwu's prefix; the table's MAJORITY prefix (24 of
28 rows are 1301…) is his. A row-key prefix rule would hand his Outro to Yuanwu.

WHY ONLY ADD CALLS SEED THE WALK. An Outro GA also passes buff ids to calls that
REMOVE or test a buff (Hsin's `RemoveBuffById 1311400010`, Suisui's
`RemoveBuffById 1110001019`). Walking those would credit grants the Outro never
adds. Each literal is attributed to the nearest preceding named call in the
ubergraph bytecode; the Blueprint compiler hoists pure calls into temporaries,
so a literal argument is never separated from its call by another named call.

THE EDGES are the client's own parameter layouts (ExtraEffectAddBuffTrigger.js,
ExtraExecutionEffect.js): EE2 AddBuffTrigger ids at [2]; EE5 ExecuteBulletOrBuff
ids at [1] only when GoalType [0] is 0 (1 spawns bullets, 2 REMOVES buffs);
EE24 AddBuffToAdjacentRoleExecution ids at [2] (default: the buff itself); EE58
PeriodAddBuffToAdjacentEntity ids at [1]; EE28 ExecuteAddBuffByStackCount every
param; EE35 AddPassiveSkill through db_PassiveSkill (SkillAction AddBuff);
plus Premature/RoutineExpirationEffects, OverflowEffects and the Related*BuffId
rows whose config runs as part of the holder. Any other routing
effect met on the walk fails the run: an unknown edge is never guessed past.

HEALS BEHIND A CUE (Suisui's Plume Steps, #175). A periodic row can execute a buff
that only grants a tag; an ability of the same role waiting on that tag then adds
the buffs that spawn a healing bullet. `healTicks` follows that chain by exact ids.
Her Outro picks the periodic row by the gauge it reads (`healGate.floors`, one per
tick) and only while she holds a tag a timed buff of hers grants (`healGate.buffId`,
`seconds`). A gate that does not pair up one to one fails the run.

WHAT IS EMITTED. Facts, not verdicts. A grant carries its raw scope
(ElementTypes / DamageTypes / DamageSubTypes requirements), its gates (stack
gates, target tags, receiver and source tags), the holder tags that drop or end
a copy (`ignoredOnHolders`, `keptOnlyWithTags`), the GIVER's tags that keep it
(`keptOnlyWithGiverTags`) and the path that reached it. A
role's `ownTags` are those holder tags a buff in its own id range grants.
`tools/preprocess/outro-buffs.mjs` decides what the sim credits.

    python tools/extract/extract_outro_buffs.py <export-root>

Output: data/outro-buffs.json (committed).
"""
import json
import math
import os
import struct
import sys
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from configdb import ConfigDB                    # noqa: E402
from extract_gauge_income import CHANNEL_OF       # noqa: E402
from ue_asset import load                        # noqa: E402
from ue_tagged import parse_datatable            # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ROLE_DIR = os.path.join('Content', 'Aki', 'Character', 'Role')

OUTRO_SKILL_TAG = '角色.Common.技能通用标识.延奏技能'
# Kismet opcodes (UE4.26 EExprToken).
EX_INT_CONST = 0x1D
EX_FLOAT_CONST = 0x1E
EX_INT64_CONST = 0x35
EX_CALL_MATH = 0x68
NAMED_CALL_OPCODES = (0x1B, 0x45, 0x46)   # Virtual / LocalVirtual / LocalFinal function by FName
# The two call names that ADD a buff by id. The second is a Blueprint helper
# ("add a buff to an object by id") that Suisui's GA uses instead.
BUFF_ADD_CALLS = ('AddBuffFromGA', '通过 ID给对象添加Buff')

AMPLIFY_ON_HIT, AMPLIFY_ON_BE_HIT = 37, 38
ADD_BUFF_TRIGGER, EXECUTE_DAMAGE, EXECUTE_BULLET_OR_BUFF, ADD_PASSIVE_SKILL = 2, 4, 5, 35
HEAL = 1   # db_damage CalculateType
ADD_BUFF_TO_ADJACENT, ADD_BUFF_BY_STACK, PERIOD_ADD_TO_ADJACENT = 24, 28, 58
GOAL_ADD_BUFF, GOAL_SPAWN_BULLET, GOAL_REMOVE_BUFF = 0, 1, 2
BULLET_BUFFS_ON_VICTIM = '命中后对受击者应用GE的Id'
REMOVE_IF_GIVER_LACKS_ANY, REMOVE_IF_GIVER_LACKS_ALL = 3, 4   # BuffAction types
REMOVE_IF_HOLDER_LACKS_BUFF = 111   # EBuffActionType.RemoveBuffWhenVictimNotHasSomeBuff
EXPIRY_EDGES = ('PrematureExpirationEffects', 'RoutineExpirationEffects', 'OverflowEffects')
# A related row's effect/attribute config runs AS PART OF the holder buff
# (BuffExtraEffectLibrary.vQo / WCC push the related configs beside the buff's
# own), so it is reached whenever the holder is.
RELATED_EDGES = ('RelatedExtraEffectBuffId', 'RelatedAttributeBuffId')

# ExtraEffectRequirements (data/extra-effects.json `requirement`).
REQUIREMENT_ELEMENT_TYPES = 7
REQUIREMENT_TARGET_TAGS = 9
REQUIREMENT_DAMAGE_TYPES = 12
REQUIREMENT_STACK_GATE = 14          # BuffId#RequireTargetType#MinStack#MaxStack
REQUIREMENT_DAMAGE_SUB_TYPES = 17    # IncludeType#SubType…
# The shared Outro buff family, 20022NNxx (#97).
FAMILY_LOW, FAMILY_HIGH = 2002200000, 2002300000


def _ids(text):
    return [int(part) for part in str(text).split('#') if part.strip().isdigit()]


def table_role(rows):
    return Counter(key[:4] for key in rows).most_common(1)[0][0]


def outro_rows(export_root):
    """role id -> [(table, row id, row)] for every row carrying the Outro tag."""
    found = {}
    base = os.path.join(export_root, ROLE_DIR)
    for dirpath, _dirs, files in os.walk(base):
        if 'DT_SkillInfo.uasset' not in files:
            continue
        stem = os.path.join(dirpath, 'DT_SkillInfo')
        try:
            _pkg, _props, _count, rows, _end = parse_datatable(stem + '.uasset', stem + '.uexp')
        except AssertionError:
            continue   # story/test tables with no row map; they hold no combat kit
        table = os.path.relpath(dirpath, base).replace(os.sep, '/')
        for row_id, row in rows.items():
            tags = [tag.get('TagName') for tag in row.get('SkillTag', []) if isinstance(tag, dict)]
            if OUTRO_SKILL_TAG in tags:
                found.setdefault(int(table_role(rows)), []).append((table, row_id, row))
    return found


def ga_paths(row):
    return [path for path in (row.get('SkillGA') or {}) if not path.startswith('__')]


def load_ga(export_root, ga_path):
    stem = os.path.join(export_root, ga_path.split('.')[0].replace('/Game/', 'Content/', 1))
    return load(stem + '.uasset', stem + '.uexp')


def ubergraphs(asset):
    """(start, end) of each ubergraph's bytes in the asset's uexp."""
    for export in asset.exports:
        if export['object_name'].startswith('ExecuteUbergraph_'):
            start = export['serial_offset'] - asset.total_header_size
            yield start, start + export['serial_size']


def ga_literals(asset, buffs):
    """[(buffId, callName)] for every int64 buff-id literal in the GA ubergraph."""
    code = asset.uexp
    literals = []
    for start, end in ubergraphs(asset):
        for offset in range(start, end - 9):
            if code[offset] != EX_INT64_CONST:
                continue
            value = struct.unpack_from('<q', code, offset + 1)[0]
            if value in buffs:
                literals.append((value, _call_before(asset, code, start, offset)))
    return literals


def _call_before(asset, code, start, offset):
    for position in range(offset - 1, start, -1):
        if code[position] not in NAMED_CALL_OPCODES:
            continue
        index, number = struct.unpack_from('<II', code, position + 1)
        if number == 0 and index < len(asset.names):
            return asset.names[index]
    return None


def gauge_floors(asset):
    """{channel: ascending floors} the GA compares a gauge with: a literal gauge
    attribute read by `GetAttributeCurrentValue`, then `GreaterEqual_FloatFloat`
    against a float literal."""
    code, floors = asset.uexp, {}
    for start, end in ubergraphs(asset):
        for offset in range(start, end - 5):
            channel = CHANNEL_OF.get(struct.unpack_from('<i', code, offset + 1)[0])
            if code[offset] != EX_INT_CONST or channel is None \
                    or _call_before(asset, code, start, offset) != 'GetAttributeCurrentValue':
                continue
            compare = next(at for at in range(offset + 5, end - 5) if code[at] == EX_CALL_MATH
                           and _object_name(asset, code, at + 1) == 'GreaterEqual_FloatFloat')
            constant = code.index(bytes([EX_FLOAT_CONST]), compare + 5)
            floors.setdefault(channel, set()).add(struct.unpack_from('<f', code, constant + 1)[0])
    return {channel: sorted(values) for channel, values in floors.items()}


def _object_name(asset, code, offset):
    resolved = asset.resolve(struct.unpack_from('<i', code, offset)[0])
    return resolved[1] if resolved else None


def role_abilities(export_root, table):
    """The abilities beside a role's `Data` table folder."""
    folder = os.path.join(export_root, ROLE_DIR, os.path.dirname(table), 'Abilities')
    for dirpath, _dirs, files in os.walk(folder):
        for name in sorted(files):
            if name.startswith('GA_') and name.endswith('.uasset'):
                stem = os.path.join(dirpath, name[:-len('.uasset')])
                yield load(stem + '.uasset', stem + '.uexp')


def bullet_victim_buffs(export_root, table):
    """bullet id -> the buffs its hit applies to whom it hits."""
    stem = os.path.join(export_root, ROLE_DIR, table, 'DT_ReBulletDataMain')
    if not os.path.exists(stem + '.uasset'):
        return {}
    _pkg, _props, _count, rows, _end = parse_datatable(stem + '.uasset', stem + '.uexp')
    return {int(bullet_id): [int(x) for x in (row.get('执行逻辑') or {}).get(BULLET_BUFFS_ON_VICTIM) or []]
            for bullet_id, row in rows.items()}


def trigger_of(passive):
    """The passive's trigger, as the client hands it to `AddTrigger` (facts only)."""
    return {'passiveId': int(passive['Id']), 'type': passive.get('TriggerType'),
            'preset': list(passive.get('TriggerPreset') or []),
            'formula': passive.get('TriggerFormula'), 'instigatorType': passive.get('InstigatorType')}


class Walker:
    def __init__(self, buffs, passives, routing):
        self.buffs = buffs
        self.passives = passives
        self.routing = routing
        # buff id -> the rows that REMOVE it (EE5 GoalType 2), and buff id -> the
        # passives whose action adds it: a premature expiry fired by a removal is
        # gated by whatever fires the remover (Rover: Electro's Electro Core).
        self.removers = {}
        for row in buffs.values():
            params = row.get('ExtraEffectParameters') or []
            if row.get('ExtraEffectID') == EXECUTE_BULLET_OR_BUFF and len(params) > 1 \
                    and str(params[0]) == str(GOAL_REMOVE_BUFF):
                for removed in _ids(params[1]):
                    self.removers.setdefault(removed, []).append(int(row['Id']))
        self.adders = {}
        for group in passives.values():
            for passive in group:
                if passive.get('SkillAction') == 'AddBuff':
                    for param in passive.get('SkillActionParams') or []:
                        for added in _ids(param):
                            self.adders.setdefault(added, []).append(passive)

    def removal_triggers(self, row):
        """What removes `row` early, as one condition: `anyOf` the triggers that
        fire a remover row (passiveId None where no passive adds the remover),
        with the row's own tag removals beside them so the preprocess can tell a
        trigger-only removal from one a tag can also cause. [] when no row
        removes it."""
        causes = []
        for remover in self.removers.get(int(row['Id']), []):
            for passive in self.adders.get(remover, []) or [None]:
                causes.append({'remover': remover, **(trigger_of(passive) if passive else {'passiveId': None})})
        if not causes:
            return []
        return [{'via': 'removal', 'removedBuff': int(row['Id']),
                 'removalTagRequirements': list(row.get('RemovalTagRequirements') or []),
                 'removalTagIgnores': list(row.get('RemovalTagIgnores') or []), 'anyOf': causes}]

    def children(self, row):
        """[(childId, edge, conditions)] the client adds from this row. Each
        condition is one passive trigger set (`anyOf`) that must fire for the
        edge to be taken; a route's conditions all hold together."""
        removal = self.removal_triggers(row)
        out = [(child, field, removal if field == 'PrematureExpirationEffects' else [])
               for field in EXPIRY_EDGES + RELATED_EDGES
               for child in (int(x) for x in row.get(field) or [])]
        effect = row.get('ExtraEffectID')
        params = row.get('ExtraEffectParameters') or []
        if effect == ADD_BUFF_TRIGGER and len(params) > 2:
            out += [(child, 'trigger', []) for child in _ids(params[2])]
        elif effect == EXECUTE_BULLET_OR_BUFF:
            if params and str(params[0]) == str(GOAL_ADD_BUFF):
                out += [(child, 'execute', []) for child in _ids(params[1])]
        elif effect == ADD_BUFF_TO_ADJACENT:
            targets = _ids(params[2]) if len(params) > 2 else [int(row['Id'])]
            out += [(child, 'adjacent', []) for child in targets if child != int(row['Id'])]
        elif effect == PERIOD_ADD_TO_ADJACENT and len(params) > 1:
            out += [(child, 'adjacent', []) for child in _ids(params[1])]
        elif effect == ADD_BUFF_BY_STACK:
            out += [(child, 'byStack', []) for param in params for child in _ids(param)]
        elif effect == ADD_PASSIVE_SKILL:
            for passive_id in (pid for param in params for pid in _ids(param)):
                for passive in self.passives.get(passive_id, []):
                    if passive.get('SkillAction') == 'AddBuff':
                        out += [(child, 'passive', [{'via': 'passive', 'anyOf': [trigger_of(passive)]}])
                                for param in passive.get('SkillActionParams') or [] for child in _ids(param)]
        elif effect in self.routing:
            raise AssertionError('buff %d routes through ExtraEffect %d, which this walk does not '
                                 'read' % (int(row['Id']), effect))
        return [entry for entry in out if entry[0] in self.buffs]

    def walk(self, seeds):
        """{buffId: [(path, edges)]} — EVERY acyclic route from a seed to each
        row. A gate on one route does not gate the row when another route reaches
        it ungated (Rebecca's Overlimit stacks are added both through Lucy's
        tagged branch and through the untagged 0.2 s ticker), so no route is
        dropped in favour of the first one found."""
        routes = {}
        stack = [(seed, [seed], [], []) for seed in reversed(seeds)]
        while stack:
            buff_id, path, edges, triggers = stack.pop()
            routes.setdefault(buff_id, []).append((path, edges, triggers))
            for child, edge, edge_triggers in reversed(self.children(self.buffs[buff_id])):
                if child not in path:
                    stack.append((child, path + [child], edges + [edge], triggers + edge_triggers))
        return routes


def gates_of(row):
    """The row's firing requirements, each read at its own index (CLAUDE.md,
    "ExtraEffectReqPara is indexed BY THE REQUIREMENT")."""
    requirements = row.get('ExtraEffectRequirements') or []
    paras = row.get('ExtraEffectReqPara') or []
    scope, gates = {}, []
    for index, requirement in enumerate(int(r) for r in requirements):
        para = str(paras[index]) if index < len(paras) else ''
        if requirement == REQUIREMENT_ELEMENT_TYPES:
            scope['elementTypes'] = _ids(para)
        elif requirement == REQUIREMENT_DAMAGE_TYPES:
            scope['damageTypes'] = _ids(para)
        elif requirement == REQUIREMENT_DAMAGE_SUB_TYPES:
            parts = _ids(para)
            scope['damageSubTypes'] = {'includeType': parts[0], 'subTypes': parts[1:]}
        elif requirement == REQUIREMENT_STACK_GATE:
            buff, target, low, high = (_ids(para) + [0, 0, 0, 0])[:4]
            gates.append({'kind': 'stack', 'buffId': buff, 'targetType': target,
                          'minStack': low, 'maxStack': high})
        elif requirement == REQUIREMENT_TARGET_TAGS:
            # ExtraEffectLibrary.js case 9: RequireTargetType#IsExist#tags…, and
            # ExtraEffectBase.js case 9 passes when HasAnyTag(tags) === IsExist.
            parts = para.split('#')
            gates.append({'kind': 'targetTags', 'targetType': int(parts[0]) if parts[0].isdigit() else None,
                          'isExist': parts[1] == '1' if len(parts) > 1 else None, 'tags': parts[2:]})
        else:
            gates.append({'kind': 'requirement', 'type': requirement, 'para': para})
    return scope, gates


def tags_of(rows):
    """Receiver (Ongoing/Application) and source tags on the leaf and every
    row above it: a tag gate anywhere on the path gates the grant."""
    receiver, source = [], []
    for row in rows:
        for tag in (row.get('OngoingTagRequirements') or []) + (row.get('ApplicationTagRequirements') or []):
            if tag not in receiver:
                receiver.append(tag)
        for tag in row.get('ApplicationSourceTagRequirements') or []:
            if tag not in source:
                source.append(tag)
    return receiver, source


def route_of(path, edges, triggers, buffs):
    route = {'path': path, 'edges': edges}
    if triggers:
        route['triggers'] = triggers
    receiver, source = tags_of([buffs[step] for step in path])
    if receiver:
        route['receiverTags'] = receiver
    if source:
        route['sourceTags'] = source
    return route


def giver_tags_of(row):
    """Tags the buff's GIVER must hold or the buff is removed (BuffAction 3: any
    missing removes it, 4: all missing; BaseBuffComponent.CheckRemoveAction)."""
    tags = []
    for action in row.get('BuffAction') or []:
        kind, *named = [part.strip() for part in str(action).split('#')]
        if kind == str(REMOVE_IF_GIVER_LACKS_ALL) and len(named) > 1:
            raise AssertionError('buff %d is kept by ANY of several giver tags, which '
                                 'keptOnlyWithGiverTags cannot say' % int(row['Id']))
        if kind in (str(REMOVE_IF_GIVER_LACKS_ANY), str(REMOVE_IF_GIVER_LACKS_ALL)):
            tags += named
    return tags


def seconds_of(row):
    duration = (row.get('DurationMagnitude') or [None])[0]
    return duration if duration and duration > 0 else None


def lifetime_of(row, buffs):
    """The buff's own duration, else that of the one buff its holder must keep (BuffAction 111)."""
    if seconds_of(row) is not None:
        return seconds_of(row)
    for action in row.get('BuffAction') or []:
        kind, *named = [part.strip() for part in str(action).split('#')]
        if kind == str(REMOVE_IF_HOLDER_LACKS_BUFF) and len(named) == 1:
            return seconds_of(buffs.get(int(named[0])) or {})
    return None


def grant_of(row, routes, buffs):
    effect = row.get('ExtraEffectID')
    grow = row.get('ExtraEffectParametersGrow1') or []
    attribute = int(row.get('GameAttributeID') or 0)
    if effect in (AMPLIFY_ON_HIT, AMPLIFY_ON_BE_HIT) and grow and grow[0]:
        kind, value = ('amplify' if effect == AMPLIFY_ON_HIT else 'targetAmplify'), grow[0] / 10000.0
    elif attribute and row.get('ModifierMagnitude'):
        kind, value = 'attribute', row['ModifierMagnitude'][0] / 10000.0
    else:
        return None
    scope, gates = gates_of(row)
    grant = {
        'buffId': int(row['Id']),
        'kind': kind,
        'value': round(value, 6),
        'scope': scope,
        'durationSeconds': lifetime_of(row, buffs),
        'stackLimit': int(row.get('StackLimitCount') or 1),
        'formationPolicy': int(row.get('FormationPolicy') or 0),
    }
    if attribute:
        grant['attribute'] = attribute
    if gates:
        grant['gates'] = gates
    # Tags on the HOLDER that drop or end its copy: a holder carrying an
    # `ignoredOnHolders` tag gets no effect (OngoingTagIgnores) or loses the buff
    # (RemovalTagRequirements); one lacking a `keptOnlyWithTags` tag loses it
    # (RemovalTagIgnores). They decide which copies of a shared grant pay.
    ignored = (row.get('OngoingTagIgnores') or []) + (row.get('RemovalTagRequirements') or [])
    if ignored:
        grant['ignoredOnHolders'] = list(dict.fromkeys(ignored))
    if row.get('RemovalTagIgnores'):
        grant['keptOnlyWithTags'] = list(row['RemovalTagIgnores'])
    # Kept, but without effect, while the holder lacks one of these tags.
    if row.get('OngoingTagRequirements'):
        grant['activeOnlyWithTags'] = list(row['OngoingTagRequirements'])
    if giver_tags_of(row):
        grant['keptOnlyWithGiverTags'] = giver_tags_of(row)
    # Least-gated route first; the preprocess credits the first one it can honour.
    grant['routes'] = sorted((route_of(path, edges, triggers, buffs) for path, edges, triggers in routes),
                             key=lambda route: (len(route.get('receiverTags', [])) +
                                                len(route.get('sourceTags', [])) +
                                                len(route.get('triggers', [])), len(route['path'])))
    return grant


def executes_heal(row, damage):
    instances = [i for param in row.get('ExtraEffectParameters') or [] for i in _ids(param)]
    return row.get('ExtraEffectID') == EXECUTE_DAMAGE \
        and any(damage.get(i, {}).get('CalculateType') == HEAL for i in instances)


def cued_heal_ticks(export_root, table, reached, buffs, damage):
    """[[seconds]] per reached periodic row whose period grants a tag that cues a
    heal: an ability of the role waits on the tag and adds a buff that spawns a
    bullet applying a heal to whom it hits. Fewest ticks first.
    Simplification (CLAUDE.md, "Effects exact, timing within budget"): the heal
    lands on the cue, not a bullet spawn later. Cost: 0.00 % on 91 Suisui teams at 0.1 s late."""
    cues = {}
    for buff_id in reached:
        row = buffs[buff_id]
        params = row.get('ExtraEffectParameters') or []
        if row.get('Period') and row.get('ExtraEffectID') == EXECUTE_BULLET_OR_BUFF \
                and str(params[0]) == str(GOAL_ADD_BUFF):
            cues[buff_id] = {tag for child in _ids(params[1]) for tag in buffs[child].get('GrantedTags') or []}
    if not any(cues.values()):
        return []
    healing_bullets = {bullet for bullet, applied in bullet_victim_buffs(export_root, table).items()
                       if any(executes_heal(buffs[buff], damage) for buff in applied if buff in buffs)}
    healing_tags = set()
    for asset in role_abilities(export_root, table):
        waited = set(asset.names) & set().union(*cues.values())
        if not waited or 'WaitGameplayTagAdd' not in asset.names:
            continue
        added = [buffs[value] for value, call in ga_literals(asset, buffs) if call in BUFF_ADD_CALLS]
        if any(row.get('ExtraEffectID') == EXECUTE_BULLET_OR_BUFF
               and str(row['ExtraEffectParameters'][0]) == str(GOAL_SPAWN_BULLET)
               and healing_bullets & set(_ids(row['ExtraEffectParameters'][1])) for row in added):
            healing_tags |= waited
    ticks = []
    for buff_id, tags in cues.items():
        if not tags & healing_tags:
            continue
        (path, edges, triggers), *others = reached[buff_id]
        if triggers or others:
            raise AssertionError('Cued Outro heal %d has a trigger or several routes' % buff_id)
        ticks.append([round(tick, 3) for tick in _route_times([buffs[step] for step in path], edges)])
    return sorted(ticks, key=len)


def heal_gate(role, assets, ticks, buffs):
    """What the Outro asks before it starts the cued heals of `ticks` (one list per
    alternative): the gauge floor of each tick, and the timed state it must hold."""
    floors = [entry for asset in assets for entry in gauge_floors(asset).items()]
    names = {name for asset in assets for name in asset.names}
    states = [row for buff_id, row in buffs.items() if str(buff_id).startswith(str(role))
              and (row.get('DurationMagnitude') or [0])[0] > 0 and names & set(row.get('GrantedTags') or [])]
    nested = all(ticks[-1][:index + 1] == one for index, one in enumerate(ticks))
    if len(floors) != 1 or len(floors[0][1]) != len(ticks) or not nested or len(states) != 1:
        raise AssertionError('role %d: the Outro heals %s do not pair with gauge floors %s and one timed state %s'
                             % (role, ticks, floors, [int(row['Id']) for row in states]))
    channel, values = floors[0]
    return {'channel': channel, 'floors': values, 'buffId': int(states[0]['Id']),
            'seconds': states[0]['DurationMagnitude'][0]}


def heal_ticks(reached, buffs, damage):
    """Seconds after the Outro at which it heals: every reached row that executes
    a heal instance, timed by the periods and expiries on its route. A tick that
    falls exactly on its buff's expiry is left out; whether it fires is unknown."""
    ticks = set()
    for buff_id, routes in reached.items():
        if not executes_heal(buffs[buff_id], damage):
            continue
        for path, edges, triggers in routes:
            if triggers:
                raise AssertionError('Outro heal %d waits on a trigger, which has no time here' % buff_id)
            ticks.update(_route_times([buffs[step] for step in path], edges))
    return sorted(round(tick, 3) for tick in ticks)


def _route_times(rows, edges):
    times = [0.0]
    for row, edge in zip(rows, list(edges) + ['execute']):
        duration = (row.get('DurationMagnitude') or [0])[0]
        period = row.get('Period') or 0
        if edge == 'RoutineExpirationEffects':
            if duration < 0:
                return []   # never expires by itself; its removal is another route
            times = [time + duration for time in times]
        elif edge == 'execute' and period:
            first = 0 if row.get('BExecutePeriodicEffectOnApplication') else 1
            times = [time + count * period for time in times
                     for count in range(first, math.ceil(duration / period))]
    return times


def extract(export_root):
    db = ConfigDB(export_root)
    damage = {int(row['Id']): row for row in db.read('db_damage', 'Damage')}
    buffs = {int(row['Id']): row for row in db.read('db_buff', 'Buff')}
    passives = {}
    for passive in db.read('db_PassiveSkill', 'PassiveSkill'):
        passives.setdefault(int(passive['Id']), []).append(passive)
    with open(os.path.join(ROOT, 'data', 'extra-effects.json'), encoding='utf-8') as handle:
        routing = {int(effect) for effect in json.load(handle)['routing']}
    walker = Walker(buffs, passives, routing)
    granters = tag_granters(buffs)

    resonators = {}
    for role, rows in sorted(outro_rows(export_root).items()):
        seeds, skill_rows, assets = [], [], []
        for table, row_id, row in rows:
            entry = {'table': table, 'skillId': int(row_id), 'abilities': [], 'startBuffs': []}
            for path in ga_paths(row):
                assets.append(load_ga(export_root, path))
                literals = ga_literals(assets[-1], buffs)
                added = [value for value, call in literals if call in BUFF_ADD_CALLS]
                entry['abilities'].append({
                    'path': path.split('.')[0],
                    'addedBuffs': list(dict.fromkeys(added)),
                    'otherBuffLiterals': sorted({value for value, call in literals
                                                 if call not in BUFF_ADD_CALLS}),
                })
                seeds += added
            start = [int(x) for x in row.get('SkillStartBuff') or [] if int(x) in buffs]
            entry['startBuffs'] = start
            seeds += start
            skill_rows.append(entry)
        seeds = list(dict.fromkeys(seeds))
        reached = walker.walk(seeds)
        grants = [grant for buff_id, routes in reached.items()
                  if (grant := grant_of(buffs[buff_id], routes, buffs))]
        for grant in grants:
            for gate in grant.get('gates', []):
                if gate['kind'] == 'targetTags':
                    gate['grantedBy'] = {tag: tag_holders(tag, granters) for tag in gate['tags']}
        own = own_granted_tags(role, grants, granters)
        heals = heal_ticks(reached, buffs, damage)
        cued = cued_heal_ticks(export_root, rows[0][0], reached, buffs, damage)
        if heals and cued:
            raise AssertionError('role %d: both cued and direct Outro heals' % role)
        resonators[str(role)] = {'skillRows': skill_rows, 'seeds': seeds,
                                 'reached': sorted(reached), 'grants': grants,
                                 **({'healTicks': heals} if heals else {}),
                                 **({'healTicks': cued[-1], 'healGate': heal_gate(role, assets, cued, buffs)}
                                    if cued else {}),
                                 **({'ownTags': own} if own else {})}
    return resonators, unreached_family(buffs, resonators)


def tag_granters(buffs):
    """tag -> ids of the buffs whose GrantedTags carry it."""
    out = {}
    for buff_id, row in buffs.items():
        for tag in row.get('GrantedTags') or []:
            out.setdefault(tag, set()).add(buff_id)
    return out


def tag_holders(tag, granters):
    """The buffs whose GrantedTags match `tag` the way a gameplay-tag query does:
    the tag itself or any child of it (Glacio Chafe's 10011000 grants
    `…霜渐效应.霜渐效应`, a child of the `…霜渐效应` Cartethyia's gate names)."""
    return sorted({buff_id for granted, ids in granters.items()
                   if granted == tag or granted.startswith(tag + '.') for buff_id in ids})


def own_granted_tags(role, grants, granters):
    """The holder tags this role's grants name that a buff in the role's OWN id
    range grants (Aemeath's 1210011030 grants the tag her Outro amplify ignores).
    Hypothesis, unverified beyond the roster: such a tag marks the giver herself."""
    named = [tag for grant in grants for tag in grant.get('ignoredOnHolders', []) + grant.get('keptOnlyWithTags', [])]
    return sorted({tag for tag in named
                   if any(str(buff_id).startswith(str(role)) for buff_id in granters.get(tag, ()))})


def unreached_family(buffs, resonators):
    """The 20022NN family rows no Outro reaches, by reason. They are never
    credited: a whole family no Outro reaches (NN19) has no owner, and an
    unreached row inside a reached family (NN51's 5102-5106, which carry another
    resonator's cue) has none the join can prove."""
    reached = {buff_id for entry in resonators.values() for buff_id in entry['reached']}
    family = sorted(buff_id for buff_id in buffs if FAMILY_LOW <= buff_id < FAMILY_HIGH)
    reached_families = {buff_id // 100 for buff_id in reached if FAMILY_LOW <= buff_id < FAMILY_HIGH}
    out = {'outroFamilyUnreached': [], 'outroRowUnreached': []}
    for buff_id in family:
        if buff_id in reached:
            continue
        key = 'outroRowUnreached' if buff_id // 100 in reached_families else 'outroFamilyUnreached'
        out[key].append(buff_id)
    return out


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    resonators, unreached = extract(sys.argv[1])
    out = {
        '_doc': ('Every Outro\'s grants, read from the game by the #97 join: DT_SkillInfo rows '
                 'tagged as the Outro (role keyed by its table) -> SkillGA -> int64 buff ids '
                 'passed to a buff-add call, plus SkillStartBuff -> db_buff walked along the '
                 'client\'s own edges. Facts only: scope is the raw requirement lists, gates '
                 'and tags are carried as found. tools/preprocess/outro-buffs.mjs decides what '
                 'the sim credits. Generated by tools/extract/extract_outro_buffs.py; do not '
                 'hand-edit.'),
        'resonators': resonators,
        'unreached': unreached,
    }
    destination = os.path.join(ROOT, 'data', 'outro-buffs.json')
    with open(destination, 'w', encoding='utf-8', newline='\n') as handle:
        json.dump(out, handle, indent=1, ensure_ascii=False)
        handle.write('\n')
    print('roles with an Outro row: %d' % len(resonators))
    print('roles with a grant: %d' % sum(1 for r in resonators.values() if r['grants']))
    print('Wrote', destination)


if __name__ == '__main__':
    main()
