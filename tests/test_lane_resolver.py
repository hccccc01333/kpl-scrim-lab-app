"""分路归一的规则：营地合法就用营地，不合法退回选手卡，都没有就标未标注。"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import lane_resolver as lr  # noqa: E402


def test_lane_codes():
    assert lr.lane_of_code(0) == '对抗路'
    assert lr.lane_of_code('4') == '游走'
    assert lr.lane_of_code(None) == ''
    assert lr.lane_of_code(9) == ''


def test_valid_camp_shape_is_used_as_is():
    result = lr.resolve_side_lanes([0, 1, 2, 3, 4], ['游走'] * 5)
    assert [r['lane'] for r in result] == list(lr.LANES)
    assert all(r['source'] == 'camp' for r in result)


def test_duplicate_camp_falls_back_to_roster():
    """营地把两个人记成对抗路 → 缺的人用选手卡补成中路。"""
    camp = [0, 2, 3, 2, 4]              # 两个发育路(2)，缺中路(1)
    cards = ['中路', '对抗路', '打野', '发育路', '游走']
    result = lr.resolve_side_lanes(camp, cards)
    lanes = [r['lane'] for r in result]
    assert sorted(lanes) == sorted(lr.LANES)
    assert result[0] == {'lane': '中路', 'source': 'roster'}
    sources = {r['source'] for r in result}
    assert 'roster' in sources


def test_opponent_without_card_is_unlabelled_not_guessed():
    """对手没有卡时，缺的那一路留空，绝不用英雄或历史补。"""
    camp = [0, 0, 3, 2, 4]
    cards = ['', '', '', '', '']
    result = lr.resolve_side_lanes(camp, cards)
    assert result[1]['lane'] == ''
    assert result[1]['source'] == 'none'
    assert result[0]['lane'] == '对抗路'


def test_remake_like_three_same_lane_is_corrected_by_cards():
    camp = [3, 3, 3, 1, 3]
    cards = ['游走', '对抗路', '中路', '打野', '发育路']
    result = lr.resolve_side_lanes(camp, cards)
    assert [r['lane'] for r in result] == ['游走', '对抗路', '中路', '打野', '发育路']


def test_roster_cannot_double_book_a_lane():
    """卡里两个人同一条路时，第二个人不能硬塞，标未标注。"""
    camp = [0, 0, 3, 2, 4]
    cards = ['中路', '中路', '', '', '']
    result = lr.resolve_side_lanes(camp, cards)
    lanes = [r['lane'] for r in result]
    assert lanes.count('中路') == 1
    assert lanes[1] == '对抗路'


def test_report_counts():
    sides = [
        lr.resolve_side_lanes([0, 1, 2, 3, 4], [''] * 5),
        lr.resolve_side_lanes([0, 2, 3, 2, 4], ['中路', '对抗路', '打野', '发育路', '游走']),
        lr.resolve_side_lanes([0, 0, 3, 2, 4], [''] * 5),
    ]
    report = lr.merge_report(sides)
    assert report['sides'] == 3
    assert report['fixedByRoster'] == 1
    assert report['withUnlabelled'] == 1
