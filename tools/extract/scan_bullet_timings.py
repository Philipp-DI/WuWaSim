"""
Damage-id -> animation-timing index, built by identity instead of by structure.

    python3 scan_bullet_timings.py <asset_root> [-o out.json]

WHY THIS EXISTS (and what it fixes about the DT_SkillInfo route)
  extract_timings.py joins by STRUCTURE: DT_SkillInfo row -> its Animations refs
  -> montage. That only works when a hit-map damage id decomposes into a known
  row id by prefix, which fails whenever a character's row-id scheme is unusual
  (Chixia's short ids) or nanoka's damage ids simply don't share a prefix with
  any row id (the stance-switch kits). ~19% of the roster's skillMap keys have
  no such decomposition and were left on fabricated defaults.

  This scanner joins by IDENTITY, following the link the game itself stores:

      montage notify  --子弹数据名-->  bullet id
      bullet table row --伤害ID/多伤害ID--> damage id   (== data/hit-map.json id)

  Phase 1 reads every TsAnimNotifyReSkillEvent_C notify object inside every
  montage; its `子弹数据名` ("bullet data name") field is the bullet the notify
  fires, and the notify's own trigger time is when it fires. Phase 2 reads every
  bullet table and records which damage ids each bullet row applies. Composing
  the two maps a damage id straight onto a real animation timeline -- no prefix
  arithmetic, no row table, nothing guessed.

  Verified on Baizhi (1103), whose four "unjoinable" keys all resolve through
  this chain: e.g. her intro damage id 1103160001 is applied by bullet
  11030160002 (a DIFFERENT number -- which is exactly why prefix matching could
  never have found it) fired by AM_QTE.

DETECTION IS BY CLASS, NOT BY FILENAME
  Montages are found via export[0].class == 'AnimMontage', pre-filtered only by
  a cheap byte test for the notify class name. An `AM_*` prefix filter would
  silently miss any differently-named montage -- the same shape of bug that made
  Chixia look absent from an export she was present in all along.

BULLET TABLES ARE AN EXPLICIT ALLOWLIST
  A full-roster export carries _Rogue/_Rouge/_MainLine variants of the bullet
  table for non-combat game modes, whose rows reuse the same id space with
  mode-specific numbers. Merging them would silently overwrite real timings, so
  they are excluded -- the same rule extract_timings.py applies to DT_SkillInfo.
"""
import argparse
import json
import os
import sys
from collections import defaultdict

from ue_asset import load, read_user_defined_enum
from ue_tagged import parse_datatable
from montage_timeline import montage_timeline

# --- phase 1: montages ----------------------------------------------------
# Fields naming a bullet, anywhere inside a notify object's properties. Three
# distinct notify classes fire bullets and each spells it differently:
#   TsAnimNotifyReSkillEvent_C        .子弹数据名               (a plain hit)
#   TsAnimNotifySkillBehavior_C       .技能行为[].SkillBehaviorActionGroup[]
#                                       .Bullets[].bulletRowName  (a gated hit)
#   TsAnimNotifyStateBulletDuration_C .BulletIds[]              (a sustained hit)
# The second is CONDITION-gated (SkillBehaviorConditionGroup), which is how
# alternate-form movesets are authored -- the same montage fires a different
# bullet depending on stance; reading only the first class is why the
# stance-switch kits (Denia/Lumi/Buling/Lucy) looked unreachable. The third
# holds a LIST, and covers held/channelled attacks (Baizhi's charged shot).
# Collection is recursive over every notify export and accepts a string or a
# list of strings, so a fourth spelling needs only an entry here. UNKNOWN_FIELD_HINT
# reports plausible-looking field names NOT in this list, so a future spelling
# surfaces in the report instead of silently becoming a coverage gap.
#   TsAnimNotifyReSkillEvent_C        .子弹id数组[]             (a multi-bullet hit)
BULLET_ID_FIELDS = ('子弹数据名', 'BulletDataName', 'bulletRowName', 'BulletIds',
                    '子弹id数组')
UNKNOWN_FIELD_HINT = ('bullet', 'Bullet', '子弹')
# Bullet-ish field names that are NOT bullet ids, checked and excluded on
# purpose so the tripwire reports only genuinely new spellings:
#   bulletName          -- TsAnimNotifyDestroySpecBullet_C DESTROYS a bullet;
#                          reading it would stamp a hit time on a despawn.
#   Bullets             -- the container whose members carry bulletRowName (read).
#   使用子弹id数组      -- a bool flag ("use the bullet id array"), not an id.
#   bulletCount, 子弹出生位置偏移, 子弹初速度偏移, 子弹数组Tag条件,
#   是否召唤子子弹, 立即销毁子弹特效 -- counts, offsets, flags.
IGNORED_BULLET_FIELDS = frozenset({
    'Bullets', 'bulletCount', 'bulletName', '使用子弹id数组', '子弹出生位置偏移',
    '子弹初速度偏移', '子弹数组Tag条件', '是否召唤子子弹', '立即销毁子弹特效',
})
# Notify-bearing animation assets. AnimSequence matters as much as AnimMontage:
# Mortefi's mid-air attacks live in AirAttack/AirAttack01_FR, a bare sequence,
# and an AnimMontage-only filter drops them. Both expose Notifies + SequenceLength,
# so montage_timeline() reads either unchanged.
ANIMATION_CLASSES = ('AnimMontage', 'AnimSequence')
NOTIFY_CLASS_PREFIXES = ('TsAnimNotify', 'AnimNotify')
# Cheap byte pre-filter, so only plausible assets get a full parse. The ASCII
# field names appear verbatim in the name table; Chinese ones are stored UTF-16LE.
PREFILTERS = tuple(
    field.encode('ascii') if field.isascii() else field.encode('utf-16-le')
    for field in BULLET_ID_FIELDS
)

# --- phase 2: bullet tables -----------------------------------------------
BULLET_TABLE_NAMES = {'DT_ReBulletDataMain.uasset', 'CDT_Bullet.uasset'}
# '伤害ID' = damage id, '多伤害ID' = multi damage id (a list). Both live nested
# inside the row's 基础设置 ("base settings") struct, and child-bullet configs
# repeat them, so the search is recursive over the whole row.
DAMAGE_ID_FIELDS = ('伤害ID', '多伤害ID')
# '子子弹设置[].召唤子弹ID' = "child bullet settings[].summon bullet id". A montage
# often fires a carrier bullet that deals no damage itself and spawns the one
# that does -- e.g. Encore's AM_Attack01 fires 1203600101 ("basic attack 1 --
# ground-detection bullet", damage id none), whose child 1203600001 ("basic
# attack 1") is the hit-map id. Resolving damage ids therefore needs the
# transitive closure over this edge, not just the row's own fields.
CHILD_BULLET_FIELDS = ('召唤子弹ID',)
# '子弹名称' = the designer's own label for the bullet ("安可普攻1正式" = "Encore
# basic attack 1, final"). Carries no timing, but it is the single most useful
# field for triaging a damage id that has no montage: it says in the game's own
# words whether the thing is a player swing or a turret/field tick.
BULLET_NAME_FIELD = '子弹名称'

# --- attacker hit-stop (#109) ---------------------------------------------
# What a hit does to the ATTACKER's own clock, and when the hits land. Read
# for every row that can matter to that clock: a row with an attacker
# hit-stop, or with children (a carrier can spawn one that has it).
#   基础设置.碰撞判定延迟 / 作用间隔 / 每个单位总作用次数 / 总作用次数限制 /
#   持续时间 / 碰撞判定时长 -- the hit schedule (#72: hit k at
#   max(delay,0) + k x interval, cut by the counts, the duration and the
#   collision window).
#   时间膨胀.攻击顿帧 {时长, 值, 优先级, 变化曲线} -- the attacker hit-stop
#   (CharacterHitComponent.iwr -> SetTimeScale, #74).
#   时间膨胀.攻击顿帧忽略攻击者 -- the hit-stop goes on the bullet instead (#74).
#   时间膨胀.是否跟随攻击者顿帧 -- the bullet's own clock runs at the attacker's
#   scale (#72 §2b).
#   子子弹设置[] {召唤子弹ID, 召唤子弹延迟, 召唤子弹数量, 召唤子弹间隔, 召唤触发}
#   -- BulletDataChild; 召唤触发 is EBulletChildrenType, whose value is the
#   number the client compares (BulletActionChild / BulletActionSummonBullet /
#   BulletActionDestroyBullet).
HIT_STOP_CURVE_CLASS = 'CurveFloat'
#   逻辑设置.预设 -> a BulletLogicType asset; its 子弹碰撞单位销毁
#   (DestroyOnHitCharacter) destroys the bullet on its first hit. An asset stores
#   only what differs from the class default, so an absent flag is false.
CHILD_TRIGGER_ENUM = '/Game/Aki/Core/Fight/EBulletChildrenType'


def curve_path(asset, objref):
    """An import objref -> the curve asset's /Game/... package path, or None."""
    if not objref or objref >= 0:
        return None
    entry = asset.imports[-objref - 1]
    if entry['class_name'] != HIT_STOP_CURVE_CLASS or entry['outer'] >= 0:
        return None
    return asset.imports[-entry['outer'] - 1]['object_name']


def destroyed_on_hit(content_root, preset, cache):
    """Does the row's logic preset destroy the bullet on its first hit?"""
    if preset not in cache:
        stem = asset_stem(content_root, preset.split('.')[0])
        props, _, _ = load(stem + '.uasset', stem + '.uexp').read_export(0)
        cache[preset] = bool(props.get('子弹碰撞单位销毁'))
    return cache[preset]


def hit_schedule_of(row, asset, child_triggers):
    """The bullet row's hit schedule and attacker hit-stop, or None if the row
    deals no damage and neither it nor any child it spawns can touch the
    attacker's clock.

    A damaging row is kept for its hit times (#111). Its damage ids are kept in
    the client's order: when 多伤害ID (MultiDamageId) is set, hit k applies
    entry k and the bullet stops hitting past the end of the list; otherwise
    every hit applies 伤害ID (BulletCollisionSystem.js, the MultiDamageId
    branch of the hit loop)."""
    base = row.get('基础设置') or {}
    dilation = row.get('时间膨胀') or {}
    attack = dilation.get('攻击顿帧') or {}
    children = [{
        'bulletId': str(child.get('召唤子弹ID')),
        'delay': child.get('召唤子弹延迟'),
        'count': child.get('召唤子弹数量'),
        'interval': child.get('召唤子弹间隔'),
        'trigger': child_triggers[child.get('召唤触发')],
    } for child in (row.get('子子弹设置') or [])
        if isinstance(child, dict) and child.get('召唤子弹ID')]
    damage_id = base.get('伤害ID')
    damage_id = str(damage_id) if isinstance(damage_id, int) and damage_id else None
    multi_damage_ids = [str(value) for value in (base.get('多伤害ID') or [])
                        if isinstance(value, int) and value]
    duration = attack.get('时间膨胀时长') or 0
    if duration <= 0 and not children and not damage_id and not multi_damage_ids:
        return None
    curve_ref = (attack.get('时间膨胀变化曲线') or {}).get('__objref') or 0
    return {
        'delay': base.get('碰撞判定延迟'),
        'interval': base.get('作用间隔'),
        'hitsPerVictim': base.get('每个单位总作用次数'),
        'hitsMax': base.get('总作用次数限制'),
        'duration': base.get('持续时间'),
        'collisionDuration': base.get('碰撞判定时长'),
        # 共享父子弹次数 (CountByParent): the hit-count check reads the PARENT's
        # count (BulletHitCountUtil.CheckHitCountTotal), which decides whether
        # a trigger-3 child can spawn.
        'countsWithParent': bool(base.get('共享父子弹次数')),
        'followsAttackerHitStop': bool(dilation.get('是否跟随攻击者顿帧')),
        'attackerHitStop': None if duration <= 0 else {
            'duration': duration,
            'value': attack.get('时间膨胀值'),
            'priority': attack.get('优先级'),
            'curve': curve_path(asset, curve_ref),
            # A curve reference that is not a CurveFloat import cannot be
            # evaluated; flagged so the mapper falls back and says so.
            'curveUnresolved': bool(curve_ref) and curve_path(asset, curve_ref) is None,
            'ignoresAttacker': bool(dilation.get('攻击顿帧忽略攻击者')),
        },
        'children': children,
        'damageId': damage_id,
        'multiDamageIds': multi_damage_ids,
    }


def content_root_of(root):
    """The export's Content directory, which /Game/ paths are relative to."""
    parts = os.path.abspath(root).replace('\\', '/').split('/')
    if 'Content' not in parts:
        return None
    return '/'.join(parts[:len(parts) - parts[::-1].index('Content')])


def asset_stem(content_root, game_path):
    return content_root + '/' + game_path[len('/Game/'):]


def decode_curve(content_root, game_path):
    """/Game/... CurveFloat -> {'keys': [...]} or {'error': ...}."""
    stem = asset_stem(content_root, game_path)
    if not (os.path.exists(stem + '.uasset') and os.path.exists(stem + '.uexp')):
        return {'error': 'curve asset not in the export'}
    try:
        asset = load(stem + '.uasset', stem + '.uexp')
        props, _, _ = asset.read_export(0)
    except Exception as ex:
        return {'error': str(ex)[:140]}
    keys = (props.get('FloatCurve') or {}).get('Keys')
    if not isinstance(keys, list) or not keys:
        return {'error': f'no decodable FloatCurve.Keys ({keys!r})'[:140]}
    return {'keys': keys}


def norm(name):
    return (name or '').removesuffix('_C')


def collect_bullet_ids(node, out, unknown=None):
    """Recursively pull every bullet-id field value out of a notify's properties.

    `unknown` collects field names that LOOK like they name a bullet but are not
    in BULLET_ID_FIELDS -- a tripwire, so a spelling we have not seen shows up in
    the report rather than silently reducing coverage.
    """
    if isinstance(node, dict):
        for key, value in node.items():
            if key in BULLET_ID_FIELDS:
                if isinstance(value, str) and value.strip():
                    out.add(value.strip())
                elif isinstance(value, list):
                    out.update(v.strip() for v in value
                               if isinstance(v, str) and v.strip())
            elif (unknown is not None and key not in IGNORED_BULLET_FIELDS
                    and any(h in key for h in UNKNOWN_FIELD_HINT)):
                unknown.add(key)
            collect_bullet_ids(value, out, unknown)
    elif isinstance(node, list):
        for value in node:
            collect_bullet_ids(value, out, unknown)


def bullet_ids_by_export(asset, unknown=None):
    """export index -> {bullet id, ...}, for every notify object in the package."""
    out = {}
    for k, exp in enumerate(asset.exports):
        if not norm(exp['class'] or '').startswith(NOTIFY_CLASS_PREFIXES):
            continue
        try:
            props, _, _ = asset.read_export(k)
        except Exception:
            continue
        found = set()
        collect_bullet_ids(props, found, unknown)
        if found:
            out[k] = found
    return out


def scan_animation(uasset, uexp, unknown=None):
    """-> (timeline, [(bullet_id, fire_time_s), ...]) or None if not applicable."""
    asset = load(uasset, uexp)
    if not asset.exports or norm(asset.exports[0]['class']) not in ANIMATION_CLASSES:
        return None
    ids_by_export = bullet_ids_by_export(asset, unknown)
    if not ids_by_export:
        return None

    props, _, _ = asset.read_export(0)
    fires = []
    for ev in props.get('Notifies', []) or []:
        if not isinstance(ev, dict):
            continue
        # FPackageIndex: a positive value means export[value - 1]. Instant
        # notifies carry the object in Notify, state notifies in NotifyStateClass.
        for field in ('Notify', 'NotifyStateClass'):
            objref = (ev.get(field) or {}).get('__objref') or 0
            if objref <= 0:
                continue
            for bullet_id in sorted(ids_by_export.get(objref - 1, ())):
                t = (ev.get('LinkValue') or 0.0) + (ev.get('TriggerTimeOffset') or 0.0)
                fires.append((bullet_id, round(t, 4)))
    if not fires:
        return None
    return montage_timeline(uasset, uexp), fires


def collect_ids(node, fields, out):
    """Recursively pull every value of the named int/int-list fields out of a row."""
    if isinstance(node, dict):
        for key, value in node.items():
            if key in fields:
                if isinstance(value, int) and value:
                    out.add(str(value))
                elif isinstance(value, list):
                    out.update(str(v) for v in value if isinstance(v, int) and v)
            collect_ids(value, fields, out)
    elif isinstance(node, list):
        for value in node:
            collect_ids(value, fields, out)


def close_over_children(direct_damage, children):
    """bullet -> every damage id reachable through its child-bullet chain.

    Iterative with an explicit stack and a visited set: child configs can point
    back at an ancestor (a bullet that re-summons its own carrier), so a naive
    recursive walk would not terminate.
    """
    effective = {}
    for bullet_id in set(direct_damage) | set(children):
        found, seen, stack = set(), {bullet_id}, [bullet_id]
        while stack:
            current = stack.pop()
            found |= direct_damage.get(current, set())
            for child in children.get(current, ()):
                if child not in seen:
                    seen.add(child)
                    stack.append(child)
        if found:
            effective[bullet_id] = found
    return effective


def scan(root, verbose=True):
    montages = defaultdict(list)      # bullet id -> [timing source, ...]
    montage_meta = {}                 # montage rel path -> per-ANIMATION facts
    direct_damage = defaultdict(set)  # bullet id -> {damage id it applies itself}
    children = defaultdict(set)       # bullet id -> {child bullet id it summons}
    names = {}                        # bullet id -> designer label
    schedules = {}                    # bullet id -> hit schedule + attacker hit-stop
    unknown_fields = set()            # tripwire: bullet-ish field names not read
    errors = []
    scanned = candidates = montage_count = table_count = 0
    content_root = content_root_of(root)
    if not content_root:
        raise SystemExit(f'no Content directory above {root}')
    enum_stem = asset_stem(content_root, CHILD_TRIGGER_ENUM)
    logic_presets = {}                # logic preset path -> destroyed on hit?
    child_triggers = read_user_defined_enum(load(enum_stem + '.uasset', enum_stem + '.uexp'))

    for dirpath, dirs, files in os.walk(root):
        # Game-mode copies of a moveset (CommonAnim_RoleTower, Data_RoleTower) are
        # not the real cast; see extract_timings.py build_index.
        dirs[:] = [d for d in dirs if not d.endswith('_RoleTower')]
        for fn in files:
            if not fn.endswith('.uasset'):
                continue
            full = os.path.join(dirpath, fn)
            uexp = full[:-len('.uasset')] + '.uexp'
            if not os.path.exists(uexp):
                continue
            rel = os.path.relpath(full, root).replace('\\', '/')

            if fn in BULLET_TABLE_NAMES:
                table_count += 1
                try:
                    _pkg, _obj, _n, rows, _end = parse_datatable(full, uexp)
                    imports = load(full)
                except Exception as ex:
                    errors.append({'file': rel, 'phase': 'bullet-table',
                                   'error': str(ex)[:140]})
                    continue
                for bullet_id, row in rows.items():
                    label = row.get(BULLET_NAME_FIELD)
                    if isinstance(label, str) and label.strip():
                        names.setdefault(str(bullet_id), label.strip())
                    damage_ids, child_ids = set(), set()
                    collect_ids(row, DAMAGE_ID_FIELDS, damage_ids)
                    collect_ids(row, CHILD_BULLET_FIELDS, child_ids)
                    # A row with neither is inert; keeping it would only pad the
                    # index. A row with only children is NOT inert -- it is the
                    # carrier case the closure exists for.
                    if damage_ids:
                        direct_damage[str(bullet_id)] |= damage_ids
                    if child_ids:
                        children[str(bullet_id)] |= child_ids
                    schedule = hit_schedule_of(row, imports, child_triggers)
                    if schedule:
                        schedule['destroyedOnHit'] = destroyed_on_hit(
                            content_root, row['逻辑设置']['预设'], logic_presets)
                        schedules.setdefault(str(bullet_id), schedule)
                continue

            scanned += 1
            try:
                blob = open(full, 'rb').read()
            except OSError as ex:
                errors.append({'file': rel, 'phase': 'read', 'error': str(ex)[:140]})
                continue
            if not any(needle in blob for needle in PREFILTERS):
                continue
            candidates += 1
            try:
                res = scan_animation(full, uexp, unknown_fields)
            except Exception as ex:
                errors.append({'file': rel, 'phase': 'montage', 'error': str(ex)[:140]})
                continue
            if not res:
                continue
            montage_count += 1
            timeline, fires = res
            derived = timeline['derived']
            # Facts that belong to the ANIMATION, not to one bullet fire.
            # Stored once per montage rather than repeated on every source
            # record -- gameplay_tags on ~2,200 montages x their bullet fires
            # would multiply the artifact several times over for no new data.
            # freeze_windows: when the montage's TimeStop notifies run, which
            # is when the caster's hit-stop is suspended (#75, #76).
            meta = {field: derived[field] for field in ('gameplay_tags', 'freeze_windows')
                    if derived.get(field)}
            if meta:
                montage_meta[rel] = meta
            for bullet_id, fire_time in fires:
                montages[bullet_id].append({
                    'montage': rel,
                    # Provenance only -- nothing downstream reads it (map-timings
                    # keys on `montage`). It used to echo the root string as
                    # handed to the scanner, so a relative invocation wrote
                    # "Role\X\AM_Y" and an absolute one wrote the whole machine
                    # path into a committed file. Derived from `rel` instead, so
                    # the artifact does not depend on how the tool was invoked.
                    'asset': rel[:-len('.uasset')],
                    'fire_time_s': fire_time,
                    'actionable_at_s': derived['actionable_at_s'],
                    'cancel_window_opens_s': derived['cancel_window_opens_s'],
                    'cancel_window_dur_s': derived['cancel_window_dur_s'],
                    'skill_end_s': derived['skill_end_s'],
                    'idle_return_s': derived['idle_return_s'],
                    'is_phase': derived['is_phase'],
                    'freeze_total_s': derived['freeze_total_s'],
                    'freeze_combat_clock_s': derived['freeze_combat_clock_s'],
                    'hit_times_s': derived['hit_times_s'],
                    'hit_count': derived['hit_count'],
                    'sequence_length_s': timeline['sequence_length_s'],
                })
            if verbose and montage_count % 300 == 0:
                print(f'  ... {montage_count} montages, {len(montages)} bullets',
                      file=sys.stderr)

    bullets = close_over_children(direct_damage, children)
    curves = {}
    for schedule in schedules.values():
        path = (schedule['attackerHitStop'] or {}).get('curve')
        if path and path not in curves:
            curves[path] = decode_curve(content_root, path)
    damage_ids = set()
    for ids in bullets.values():
        damage_ids |= ids
    if verbose:
        print(f'[scan] {scanned} .uasset | {candidates} montage candidates | '
              f'{montage_count} montages firing {len(montages)} bullets | '
              f'{table_count} bullet tables -> {len(bullets)} bullets '
              f'({len(children)} with children), {len(damage_ids)} damage ids',
              file=sys.stderr)

    return {
        '_meta': {
            'asset_root': os.path.abspath(root),
            'assets_scanned': scanned,
            'prefilter_candidates': candidates,
            'montages_firing_bullets': montage_count,
            'bullet_tables_parsed': table_count,
            'bullets_with_timing': len(montages),
            'bullets_with_damage_ids': len(bullets),
            'bullets_with_children': len(children),
            'distinct_damage_ids': len(damage_ids),
            'montages_with_gameplay_tags': len(montage_meta),
            'bullets_with_hit_schedule': len(schedules),
            'hit_stop_curves': len(curves),
            'hit_stop_curves_undecoded': sorted(p for p, c in curves.items() if 'error' in c),
            'chain': 'montage notify (子弹数据名 | bulletRowName) -> bullet id -> bullet row '
                     '伤害ID/多伤害ID, transitively through 子子弹设置.召唤子弹ID -> damage id',
            'bulletIdFields': list(BULLET_ID_FIELDS),
            'unreadBulletLikeFields': sorted(unknown_fields),
            'bullet_tables': sorted(BULLET_TABLE_NAMES),
            'errors': errors,
        },
        # bullet id -> every damage id it applies, itself or via a child bullet
        'bulletDamageIds': {k: sorted(v) for k, v in sorted(bullets.items())},
        # bullet id -> the child bullets it summons (provenance for the closure)
        'bulletChildren': {k: sorted(v) for k, v in sorted(children.items())},
        # bullet id -> the designer's own label, for triaging gaps by hand
        'bulletNames': dict(sorted(names.items())),
        # bullet id -> every montage that fires it, with that montage's timeline
        'bulletTimings': {k: v for k, v in sorted(montages.items())},
        # montage rel path -> facts that describe the ANIMATION rather than any
        # one bullet it fires. gameplay_tags carries the authored switch
        # behaviour (切人结束技能 "switching ends the skill", 不能切人 "cannot
        # switch out"), which is a WINDOW with its own start and duration, not a
        # property of the whole montage.
        'montageMeta': dict(sorted(montage_meta.items())),
        # bullet id -> its hit schedule, attacker hit-stop and child spawns,
        # for every row that can slow the attacker's montage (#109). Read by
        # tools/extract/hit-stop.mjs.
        'bulletHitSchedules': dict(sorted(schedules.items())),
        # /Game/... CurveFloat path -> its decoded keys (FRichCurveKey), or the
        # reason it could not be decoded.
        'hitStopCurves': dict(sorted(curves.items())),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('root')
    ap.add_argument('-o', '--out', default='bullet-timings.json')
    a = ap.parse_args()
    res = scan(a.root)
    json.dump(res, open(a.out, 'w', encoding='utf-8', newline='\n'), ensure_ascii=False, indent=1)
    print(f"wrote {a.out}", file=sys.stderr)


if __name__ == '__main__':
    main()
