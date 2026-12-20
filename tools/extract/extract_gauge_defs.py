"""
Gauge definitions for every resonator, from the game's own tables.

    python tools/extract/extract_gauge_defs.py <export-root> [-o data/gauge-defs.json]

A gauge is one SpecialEnergy channel of a resonator. A channel is a gauge when
the battle UI shows it (DT_SpecialEnergyBarInfo) or when a cast moves it
(data/gauge-income.json). Casts are bound to rotation-step keys through
data/skill-join.json; caps come from data/forte-data.json (SpecialEnergy{N}Max).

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
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from ue_tagged import parse_datatable
from extract_gauge_income import CHANNEL_OF, MAX_CHANNEL_OF

DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'data')
BAR_TABLE = 'Content/Aki/Data/Fight/UI/DT_SpecialEnergyBarInfo'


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


def extract(root):
    bar_rows = read_bar_table(root)
    roleinfo = {str(row['Id']): row for row in load_data('bindata/roleinfo.json')}
    gauge_income = load_data('gauge-income.json')['resonators']
    skill_join = load_data('skill-join.json')['resonators']
    all_caps = load_data('forte-data.json')['_specialEnergyCaps']
    roster = sorted(load_data('wuwa-data.json')['resonators'], key=lambda entry: entry['id'])

    resonators = {}
    for entry in roster:
        resonator_id = str(entry['id'])
        caps = all_caps.get(resonator_id, {})
        bars = bars_of(resonator_id, roleinfo.get(resonator_id, {}).get('SpecialEnergyBarId'), bar_rows)
        moves, refused = gauge_moves(resonator_id, gauge_income, skill_join, caps)
        channels = {bar['channel'] for bar in bars if bar['channel']} | set(moves)
        channels |= {row['channel'] for row in refused}
        gauges = []
        for channel in sorted(channels):
            gauge = {'channel': channel, 'cap': caps.get(str(channel)),
                     'bars': [bar['id'] for bar in bars if bar['channel'] == channel]}
            for field, value in moves.get(channel, {}).items():
                if value:
                    gauge[field] = sorted(value) if field == 'spendAll' else dict(sorted(value.items()))
            gauges.append(gauge)
        resonators[resonator_id] = {'bars': bars, 'gauges': gauges, 'refused': refused}

    return {
        '_doc': ('Per resonator: `bars` (DT_SpecialEnergyBarInfo rows it can show, `via` says '
                 'how each was reached), `gauges` (one per SpecialEnergy channel a bar shows or a '
                 'cast moves; amounts in raw channel units, keys from skill-join.json) and '
                 '`refused` (cast rows not stated exactly, with the reason). Generated by '
                 'tools/extract/extract_gauge_defs.py; do not hand-edit.'),
        'generatedAt': datetime.now(timezone.utc).isoformat(timespec='seconds'),
        'source': {'barRows': len(bar_rows)},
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
