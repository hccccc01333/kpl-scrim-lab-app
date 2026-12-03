"""队内占比：用营地原始量算，口径与营地 App 一致（分子=对英雄输出）。"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from analysis_data import attach_share_fields  # noqa: E402


def side(camp, rows):
    return [{'camp': camp, 'label': name, **values} for name, values in rows]


def test_shares_sum_to_hundred():
    players = side('blue', [
        ('甲', {'damage': 50.0, 'taken': 10.0, 'gold': 20.0}),
        ('乙', {'damage': 30.0, 'taken': 30.0, 'gold': 20.0}),
        ('丙', {'damage': 20.0, 'taken': 60.0, 'gold': 60.0}),
    ])
    attach_share_fields(players)
    assert players[0]['damageShare'] == 50.0
    assert players[2]['takenShare'] == 60.0
    assert abs(sum(p['goldShare'] for p in players) - 100) < 0.01


def test_sides_are_computed_separately():
    players = side('blue', [('甲', {'damage': 100.0})]) + side('red', [('乙', {'damage': 100.0})])
    attach_share_fields(players)
    assert players[0]['damageShare'] == 100.0
    assert players[1]['damageShare'] == 100.0


def test_missing_value_is_not_faked():
    players = side('blue', [('甲', {'damage': None}), ('乙', {'damage': 10.0})])
    attach_share_fields(players)
    assert 'damageShare' not in players[0]
    assert players[1]['damageShare'] == 100.0


def test_zero_total_is_skipped():
    players = side('blue', [('甲', {'damage': 0.0}), ('乙', {'damage': 0.0})])
    attach_share_fields(players)
    assert all('damageShare' not in p for p in players)
