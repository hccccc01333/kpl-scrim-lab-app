"""复盘页分路纠正的回归：营地重复 → 按选手卡落位，不重复扣人。"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from analysis_data import resolve_players_lanes  # noqa: E402


def side(names, lanes):
    return [{'camp': 'blue', 'label': name, 'position': lane}
            for name, lane in zip(names, lanes)]


def test_unique_camp_lanes_are_untouched():
    players = side(['甲', '乙', '丙', '丁', '戊'],
                   ['对抗路', '中路', '发育路', '打野', '游走'])
    out = resolve_players_lanes(players, {'甲': '游走'})
    assert [p['position'] for p in out] == ['对抗路', '中路', '发育路', '打野', '游走']
    assert all(p['positionSource'] == 'camp' for p in out)


def test_duplicate_lane_uses_card_and_keeps_everyone():
    players = side(['甲', '乙', '丙', '丁', '戊'],
                   ['发育路', '对抗路', '游走', '打野', '发育路'])
    out = resolve_players_lanes(players, {'甲': '中路'})
    lanes = [p['position'] for p in out]
    assert out[0]['position'] == '中路' and out[0]['positionSource'] == 'roster'
    assert out[4]['position'] == '发育路' and out[4]['positionSource'] == 'camp'
    assert len(lanes) == 5                       # 一个都不丢


def test_player_without_card_is_unlabelled_not_guessed():
    players = side(['甲', '乙', '丙', '丁', '戊'],
                   ['发育路', '对抗路', '游走', '打野', '发育路'])
    out = resolve_players_lanes(players, {})
    assert out[0]['position'] == '发育路'
    assert out[4]['position'] == '未标注'
    assert out[4]['positionSource'] == 'none'


def test_incomplete_side_is_left_alone():
    players = side(['甲', '乙'], ['发育路', '发育路'])
    out = resolve_players_lanes(players, {'甲': '中路'})
    assert [p['position'] for p in out] == ['发育路', '发育路']
