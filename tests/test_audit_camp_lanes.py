"""营地分路体检脚本的判定口径。"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
sys.path.insert(0, str(ROOT))

import audit_camp_lanes as audit  # noqa: E402


def row(name, lane, hero='—'):
    return {'name': name, 'playerId': name, 'lane': lane, 'hero': hero}


def game(seq, blue, red, date='11-01 20:00'):
    return {'seq': seq, 'start': date, 'sides': {'blue': blue, 'red': red}}


def test_lane_code_mapping_is_not_lenient():
    assert audit.lane_of(0) == '对抗路'
    assert audit.lane_of('4') == '游走'
    assert audit.lane_of(None) == ''
    assert audit.lane_of('') == ''
    assert audit.lane_of(9) == ''


def test_duplicate_lane_is_reported_as_error():
    blue = [row('a', '对抗路'), row('b', '对抗路'), row('c', '打野'),
            row('d', '发育路'), row('e', '游走')]
    red = [row('x', '对抗路'), row('y', '中路'), row('z', '打野'),
           row('w', '发育路'), row('v', '游走')]
    report = audit.analyze([game('1', blue, red)])
    errors = [i for i in report['issues'] if i['level'] == 'error']
    assert report['duplicateSides'] == 1
    assert errors[0]['kind'] == 'duplicate'
    assert errors[0]['camp'] == 'blue'
    assert errors[0]['missing'] == ['中路']
    assert set(errors[0]['players']) == {'a', 'b'}


def test_clean_side_has_no_issue():
    blue = [row('a', '对抗路'), row('b', '中路'), row('c', '打野'),
            row('d', '发育路'), row('e', '游走')]
    report = audit.analyze([game('1', blue, [])])
    assert report['duplicateSides'] == 0
    assert [i for i in report['issues'] if i['level'] == 'error'] == []


def test_unknown_lane_is_warning_not_error():
    blue = [row('a', '对抗路'), row('b', '中路'), row('c', '打野'),
            row('d', '发育路'), row('e', '')]
    report = audit.analyze([game('1', blue, [])])
    warns = [i for i in report['issues'] if i['level'] == 'warn']
    assert report['duplicateSides'] == 0
    assert report['unlabelledSides'] == 1
    assert warns[0]['players'] == ['e']


def test_habit_mismatch_is_only_a_hint():
    """某人连打 4 局打野，第 5 局被记成中路 —— 只提示，不判错。"""
    panels = []
    for i in range(4):
        panels.append(game(f'g{i}',
                           [row('甲', '对抗路'), row('乙', '中路'), row('丙', '打野'),
                            row('丁', '发育路'), row('戊', '游走')], []))
    panels.append(game('g9',
                       [row('甲', '对抗路'), row('乙', '中路'), row('丙', '中路'),
                        row('丁', '发育路'), row('戊', '游走')], []))
    report = audit.analyze(panels)
    hints = [i for i in report['issues'] if i['kind'] == 'habit-mismatch']
    # 丙：4 次打野 + 1 次中路 → 提示一条；同侧还因此多了一个中路（属确定异常）
    assert any('丙' in h['players'] for h in hints)
    assert all(h['level'] == 'info' for h in hints)


def test_duplicates_do_not_hide_other_sides():
    blue = [row('a', '对抗路'), row('b', '对抗路'), row('c', '打野'),
            row('d', '发育路'), row('e', '游走')]
    red = [row('x', '中路'), row('y', '中路'), row('z', '打野'),
           row('w', '发育路'), row('v', '游走')]
    report = audit.analyze([game('1', blue, red)])
    assert report['duplicateSides'] == 2
