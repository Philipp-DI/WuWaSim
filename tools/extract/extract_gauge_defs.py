"""
Gauge definitions for every resonator, from the game's own tables.

    python tools/extract/extract_gauge_defs.py <export-root> [-o data/gauge-defs.json]

A gauge is one SpecialEnergy channel of a resonator. A channel is a gauge when
the battle UI shows it (DT_SpecialEnergyBarInfo), when a cast moves it, or when
a bullet hit moves it (data/gauge-income.json `cast` / `bullets`). Casts are
bound to rotation-step keys through data/skill-join.json; caps come from
data/forte-data.json (SpecialEnergy{N}Max).

A bullet hit (`hitGains`, signed, per cast) is bound to a key by montage
identity, never by skill-join.json (its 1205005 row names both True Sight keys):
  damageId  the bullet's own damage ids: one grant per hit of them in the key's
            hit-map list (one stage per hit against one target). Refused when
            another bullet shares a damage id without the same buff.
  montage   a bullet with no damage id (Changli's two energy bullets): the
            damage ids its montage's other bullets apply must name exactly one
            key, every montage of that key must fire it, and as often. Only a
            one-stage bullet (每个单位总作用次数 1) is counted.
A buff gated on tag `<role>.共鸣.共鸣N` is credited from chain N
(`chainHitGains`); any other tag gate is refused.

A damage instance (`damageEnergy`, damage id -> {channel: signed amount}) moves
the attacker's SpecialEnergyN by its row's own SpecialEnergy1..5
(BaseDamageComponent, data/bindata/damage.json), but only when a bullet applies
it (`IsAddEnergy`; effect-sourced damage never moves a gauge). An id a bullet's
row dispatches to (`(ExecDamage <id>)`, tools/extract/damage-dispatch.mjs) lands
from that same bullet with the same parameters, so it counts too. A row no bullet
applies, or one with a `Condition` (the DoDamageExpression path, unverified),
is listed under `damageEnergyRefused`.

Bars reach a resonator three ways, each recorded as `via`:
  roleinfo  RoleInfo.SpecialEnergyBarId, the bar shown on swap-in
  tag       a bar's TagEnergyBarIdMap, the bar a state tag swaps to
  idPrefix  a six-digit bar id whose first four digits are the resonator id
            (hypothesis, unverified: the bar's own Name agrees on every row)

Amounts stay in raw channel units: the divisor to a kit's own points is a
curated fact (RESOURCE_DEFS `unit`). A cast row this file cannot state exactly
is listed under `refused` with its reason, never guessed.

Generated file; do not hand-edit.
"""
import argparse
import json
import os
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from ue_tagged import parse_datatable
from extract_gauge_income import CHANNEL_OF, MAX_CHANNEL_OF

DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'data')
BAR_TABLE = 'Content/Aki/Data/Fight/UI/DT_SpecialEnergyBarInfo'
EXEC_DAMAGE = re.compile(r'ExecDamage\s+(\d+)')


def load_data(name):
    with open(os.path.join(DATA_DIR, name), encoding='utf-8') as handle:
        return json.load(handle)


def read_bar_table(root):
    base = os.path.join(root, BAR_TABLE)
    _pkg, _props, _count, rows, _why = parse_datatable(base + '.uasset', base + '.uexp')
    if not rows:
        raise SystemExit(f'{BAR_TABLE} did not parse')
    return rows


def bars_of(resonator_id, roleinfo_bar_id, bar_rows):
    """Every bar the resonator can show, with how it was reached."""
    reached = {}
    queue = [(str(roleinfo_bar_id), 'roleinfo')] if roleinfo_bar_id else []
    queue += [(bar_id, 'idPrefix') for bar_id in bar_rows
              if len(bar_id) == 6 and bar_id[:4] == resonator_id]
    while queue:
        bar_id, via = queue.pop(0)
        if bar_id in reached or bar_id not in bar_rows:
            continue
        reached[bar_id] = via
        for entry in bar_rows[bar_id].get('TagEnergyBarIdMap') or []:
            queue.append((str(entry['value']), 'tag'))
    return [{
        'id': bar_id,
        'name': bar_rows[bar_id]['Name'],
        'channel': CHANNEL_OF.get(bar_rows[bar_id]['AttributeId']),
        'slots': bar_rows[bar_id]['SlotNum'],
        'via': via,
    } for bar_id, via in sorted(reached.items())]


def cast_amount(row, caps):
    """(shape, amount) for a cast row, or (None, reason) when it is not exact."""
    effect = row['effect']
    if effect['kind'] == 'spendAll':
        return 'spendAll', None
    if effect['kind'] == 'add':
        return ('gain', effect['amount']) if effect['amount'] > 0 else ('spend', -effect['amount'])
    if effect['kind'] == 'addFraction':
        source_channel = MAX_CHANNEL_OF.get(row['policy'][1])
        cap = caps.get(str(row['channel']))
        if source_channel != row['channel'] or cap is None:
            return None, 'fraction of another attribute'
        amount = effect['fraction'] * cap
        return ('gain', amount) if amount > 0 else ('spend', -amount)
    return None, f"effect kind {effect['kind']}"


def gauge_moves(resonator_id, gauge_income, skill_join, caps):
    """Cast rows of any id space that join to this resonator's own keys.

    A Rover's rows sit under both genders' ids (identical buffs), so every row
    is tried, duplicates collapse on (key, channel, field, buff), and an own row
    whose twin joined is not reported as refused."""
    join = skill_join.get(resonator_id, {})
    moves, refused, seen, unjoined = {}, [], set(), []
    for row_resonator_id, rows in gauge_income.items():
        for row in rows['cast']:
            if row['channel'] is None or row['isCap']:
                continue
            if row['skillId'] not in join:
                if row_resonator_id == resonator_id:
                    unjoined.append(row)
                continue
            keys = join[row['skillId']]['keys']
            signature = (tuple(keys), row['channel'], row['field'], row['buffId'])
            if signature in seen:
                continue
            seen.add(signature)
            shape, amount = cast_amount(row, caps)
            if len(keys) != 1:
                shape, amount = None, 'row joins several keys'
            if shape is None:
                refused.append({'channel': row['channel'], 'skillId': row['skillId'],
                                'keys': keys, 'reason': amount})
                continue
            gauge = moves.setdefault(row['channel'], {'gains': {}, 'spend': {}, 'spendAll': []})
            if shape == 'spendAll':
                gauge['spendAll'].append(keys[0])
            else:
                bucket = gauge['gains' if shape == 'gain' else 'spend']
                bucket[keys[0]] = bucket.get(keys[0], 0) + amount
    joined_buffs = {(field, buff) for _keys, _channel, field, buff in seen}
    refused += [{'channel': row['channel'], 'skillId': row['skillId'], 'keys': [],
                 'reason': 'row not joined to a rotation key'}
                for row in unjoined if (row['field'], row['buffId']) not in joined_buffs]
    return moves, refused


CHAIN_TAG = re.compile(r'\.共鸣\.共鸣(\d)$')


class BulletJoin:
    """Joins a gauge-moving bullet to the rotation keys whose casts make it hit."""

    def __init__(self, gauge_bullets, bullet_timings, hit_map):
        self.gauge_bullets = gauge_bullets
        self.timings = bullet_timings['bulletTimings']
        self.damage_closure = bullet_timings['bulletDamageIds']
        self.hit_map = hit_map
        self.keys_of_damage = defaultdict(set)
        for resonator_id, key_map in hit_map.items():
            for key, damage_ids in key_map.items():
                for damage_id in damage_ids:
                    self.keys_of_damage[damage_id].add((resonator_id, key))
        self.bullets_carrying = defaultdict(set)
        for bullet_id, schedule in bullet_timings['bulletHitSchedules'].items():
            for damage_id in [schedule.get('damageId'), *(schedule.get('multiDamageIds') or [])]:
                if damage_id:
                    self.bullets_carrying[str(damage_id)].add(bullet_id)
        self.montage_bullets = defaultdict(set)
        for bullet_id, fires in self.timings.items():
            for fire in fires:
                self.montage_bullets[fire['montage']].add(bullet_id)
        self.montage_key = {}
        for montage in self.montage_bullets:
            keys = self.keys_fired_by(montage)
            if len(keys) == 1:
                self.montage_key[montage] = next(iter(keys))
        self.montages_of_key = defaultdict(set)
        for montage, key in self.montage_key.items():
            self.montages_of_key[key].add(montage)

    def keys_fired_by(self, montage):
        keys = set()
        for bullet_id in self.montage_bullets[montage]:
            for damage_id in self.damage_closure.get(bullet_id, []):
                keys |= self.keys_of_damage.get(damage_id, set())
        return keys

    def hits_per_cast(self, bullet_id, rows):
        """{(resonatorId, key): grants per cast}, or (None, reason)."""
        if rows[0]['damageIds']:
            return self.by_damage_id(bullet_id, rows)
        return self.by_montage(bullet_id, rows[0])

    def by_damage_id(self, bullet_id, rows):
        own_buffs = sorted(row['buffId'] for row in rows)
        for damage_id in rows[0]['damageIds']:
            for other in self.bullets_carrying.get(damage_id, ()):
                other_buffs = sorted(row['buffId'] for row in self.gauge_bullets.get(other, []))
                if other != bullet_id and other_buffs != own_buffs:
                    return None, f'damage id {damage_id} is also applied by bullet {other}'
        hits = {}
        for resonator_id, key_map in self.hit_map.items():
            for key, damage_ids in key_map.items():
                count = sum(damage_ids.count(damage_id) for damage_id in rows[0]['damageIds'])
                if count:
                    hits[(resonator_id, key)] = count
        return (hits, None) if hits else (None, 'damage id in no hit-map key')

    def by_montage(self, bullet_id, row):
        if row['hitsPerTarget'] != 1:
            return None, 'no damage id and more than one stage'
        fires = Counter(fire['montage'] for fire in self.timings.get(bullet_id, []))
        if not fires:
            return None, 'no damage id and no montage fires it'
        hits = {}
        for montage, count in fires.items():
            key = self.montage_key.get(montage)
            if key is None:
                return None, f'{montage} fires damage of no single key'
            if hits.get(key, count) != count:
                return None, f'montages of {key[1]} fire it a different number of times'
            if self.montages_of_key[key] - set(fires):
                return None, f'{key[1]} is also cast by a montage that does not fire it'
            hits[key] = count
        return hits, None


def chain_gate(rows):
    """(minimum chain, None), or (None, reason) for a gate this file cannot model."""
    tags = {tag for row in rows for tag in row['tagRequirements']}
    chains = [CHAIN_TAG.search(tag) for tag in tags]
    if not all(chains):
        return None, f"tag gate {sorted(tags)}"
    return max((int(match.group(1)) for match in chains), default=0), None


def hit_moves(gauge_bullets, bullet_timings, hit_map):
    """resonatorId -> ({channel: {'hitGains', 'chainHitGains'}}, refused rows)."""
    join = BulletJoin(gauge_bullets, bullet_timings, hit_map)
    moves = defaultdict(dict)
    refused = defaultdict(list)
    paid = set()
    for bullet_id, rows in sorted(gauge_bullets.items()):
        min_chain, reason = chain_gate(rows)
        hits = None
        if reason is None:
            hits, reason = join.hits_per_cast(bullet_id, rows)
        if reason is None and any(row['effect']['kind'] != 'add' for row in rows):
            reason = 'effect is not a flat add'
        if reason:
            refused[bullet_id[:4]] += [{'channel': row['channel'], 'bulletId': bullet_id,
                                        'buffId': row['buffId'], 'reason': reason} for row in rows]
            continue
        for (resonator_id, key), count in hits.items():
            for row in rows:
                # `count` is every hit of the damage id in the cast, whichever
                # bullet lands it, so bullets sharing the id must not each pay it.
                payment = (resonator_id, key, row['buffId'], *(row['damageIds'] or [bullet_id]))
                if payment in paid:
                    continue
                paid.add(payment)
                gauge = moves[resonator_id].setdefault(row['channel'], {'hitGains': {}, 'chainHitGains': {}})
                bucket = gauge['hitGains'] if min_chain == 0 \
                    else gauge['chainHitGains'].setdefault(str(min_chain), {})
                bucket[key] = bucket.get(key, 0) + row['effect']['amount'] * count
    return moves, refused


def dispatched(damage_ids, damage_rows):
    """`damage_ids` with every id their rows' `(ExecDamage <id>)` reaches."""
    reached, pending = set(damage_ids), list(damage_ids)
    while pending:
        condition = damage_rows.get(pending.pop(), {}).get('Condition')
        for target in EXEC_DAMAGE.findall(str(condition or '')):
            if target not in reached:
                reached.add(target)
                pending.append(target)
    return reached


def damage_energy(hit_ids, damage_rows, bullet_applied):
    """({damageId: {channel: amount}}, refused) for the damage ids a resonator's keys hit."""
    energy, refused = {}, []
    for damage_id in sorted(hit_ids):
        row = damage_rows.get(damage_id)
        if row is None:
            continue
        moves = {}
        for channel in range(1, 6):
            values = row.get(f'SpecialEnergy{channel}')
            values = values if isinstance(values, list) else [values or 0]
            if len(set(values)) > 1:
                refused.append({'damageId': damage_id, 'channel': channel, 'reason': 'level-varying value'})
            elif values[0]:
                moves[str(channel)] = values[0]
        if not moves:
            continue
        reason = ('row has a Condition' if row.get('Condition')
                  else None if damage_id in bullet_applied else 'no bullet applies this damage id')
        if reason:
            refused += [{'damageId': damage_id, 'channel': int(channel), 'reason': reason} for channel in moves]
        else:
            energy[damage_id] = moves
    return energy, refused


def extract(root):
    bar_rows = read_bar_table(root)
    roleinfo = {str(row['Id']): row for row in load_data('bindata/roleinfo.json')}
    income = load_data('gauge-income.json')
    gauge_income = income['resonators']
    bullet_timings = load_data('bullet-timings.json')
    hit_map = load_data('hit-map.json')['map']
    hits, hits_refused = hit_moves(income['bullets'], bullet_timings, hit_map)
    damage_rows = {str(row['Id']): row for row in load_data('bindata/damage.json')}
    bullet_applied = dispatched({damage_id for ids in bullet_timings['bulletDamageIds'].values()
                                 for damage_id in ids}, damage_rows)
    skill_join = load_data('skill-join.json')['resonators']
    all_caps = load_data('forte-data.json')['_specialEnergyCaps']
    roster = sorted(load_data('wuwa-data.json')['resonators'], key=lambda entry: entry['id'])

    resonators = {}
    for entry in roster:
        resonator_id = str(entry['id'])
        caps = all_caps.get(resonator_id, {})
        bars = bars_of(resonator_id, roleinfo.get(resonator_id, {}).get('SpecialEnergyBarId'), bar_rows)
        moves, refused = gauge_moves(resonator_id, gauge_income, skill_join, caps)
        hit = hits.get(resonator_id, {})
        hit_ids = {damage_id for ids in hit_map.get(resonator_id, {}).values() for damage_id in ids}
        energy, energy_refused = damage_energy(hit_ids, damage_rows, bullet_applied)
        channels = {bar['channel'] for bar in bars if bar['channel']} | set(moves) | set(hit)
        channels |= {int(channel) for moves_of_row in energy.values() for channel in moves_of_row}
        channels |= {row['channel'] for row in refused}
        gauges = []
        for channel in sorted(channels):
            gauge = {'channel': channel, 'cap': caps.get(str(channel)),
                     'bars': [bar['id'] for bar in bars if bar['channel'] == channel]}
            for field, value in {**moves.get(channel, {}), **hit.get(channel, {})}.items():
                if value:
                    gauge[field] = sorted(value) if field == 'spendAll' else dict(sorted(value.items()))
            gauges.append(gauge)
        resonators[resonator_id] = {'bars': bars, 'gauges': gauges, 'refused': refused,
                                    'hitRefused': hits_refused.get(resonator_id, []),
                                    'damageEnergy': energy, 'damageEnergyRefused': energy_refused}

    return {
        '_doc': ('Per resonator: `bars` (DT_SpecialEnergyBarInfo rows it can show, `via` says '
                 'how each was reached), `gauges` (one per SpecialEnergy channel a bar shows or a '
                 'cast moves; amounts in raw channel units, keys from skill-join.json; '
                 '`hitGains`/`chainHitGains` are signed per-cast bullet-hit grants joined by '
                 'montage identity), `refused` (cast rows not stated exactly) and `hitRefused` '
                 '(gauge-moving bullets not joined exactly), each with the reason; `damageEnergy` '
                 '(damage id -> signed SpecialEnergy per instance, bullet-sourced rows with no '
                 'Condition) and `damageEnergyRefused`. Generated by '
                 'tools/extract/extract_gauge_defs.py; do not hand-edit.'),
        'generatedAt': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'source': {'barRows': len(bar_rows)},
        # Bullet rows whose id prefix is no roster resonator (male Rover twins).
        'hitRefusedOutsideRoster': {prefix: rows for prefix, rows in sorted(hits_refused.items())
                                    if prefix not in resonators},
        'hitJoinedOutsideRoster': sorted(prefix for prefix in hits if prefix not in resonators),
        'resonators': resonators,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[1])
    parser.add_argument('root', help='FModel export root (holds Content/)')
    parser.add_argument('-o', '--out', default=os.path.join(DATA_DIR, 'gauge-defs.json'))
    args = parser.parse_args()
    result = extract(args.root)
    with open(args.out, 'w', encoding='utf-8', newline='\n') as handle:
        handle.write(json.dumps(result, ensure_ascii=False, indent=1) + '\n')
    gauges = sum(len(entry['gauges']) for entry in result['resonators'].values())
    print(f'[out] {len(result["resonators"])} resonators, {gauges} gauges -> {args.out}', file=sys.stderr)


if __name__ == '__main__':
    main()
