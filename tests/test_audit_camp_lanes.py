"""营地分路体检脚本的判定口径。

重要背景：营地记的是这一局**实际站位**。坐标抽查（seq 1793710883）证实，
被记成同一路的两个人确实都在那条路上——所以「同一路 2 人」是战术，不是错误。
只有同一路 3 人以上、或分路认不出，才值得人工看一眼。
"""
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


def test_two_players_share_a_lane_is_normal_not_an_error():
    """同一路 2 人是真实战术（摇摆/双人路），只列为「并列站位」。"""
    blue = [row('a', '对抗路'), row('b', '发育路'), row('c', '打野'),
            row('d', '发育路'), row('e', '游走')]
    red = [row('x', '对抗路'), row('y', '中路'), row('z', '打野'),
           row('w', '发育路'), row('v', '游走')]
    report = audit.analyze([game('1', blue, red)])
    assert report['sharedLaneSides'] == 1
    assert report['warnings'] == 0
    notes = [i for i in report['issues'] if i['level'] == 'note']
    assert notes[0]['kind'] == 'shared-lane'
    assert notes[0]['missing'] == ['中路']
    assert set(notes[0]['players']) == {'b', 'd'}


def test_three_or_more_on_one_lane_is_flagged():
    blue = [row('a', '对抗路'), row('b', '对抗路'), row('c', '对抗路'),
            row('d', '发育路'), row('e', '游走')]
    report = audit.analyze([game('1', blue, [])])
    assert report['warnings'] == 1
    warns = [i for i in report['issues'] if i['level'] == 'warn']
    assert warns[0]['kind'] == 'suspect'


def test_unknown_lane_is_warning():
    blue = [row('a', '对抗路'), row('b', '中路'), row('c', '打野'),
            row('d', '发育路'), row('e', '')]
    report = audit.analyze([game('1', blue, [])])
    assert report['warnings'] == 1
    assert report['sharedLaneSides'] == 0
    warns = [i for i in report['issues'] if i['level'] == 'warn']
    assert warns[0]['kind'] == 'unlabelled'
    assert warns[0]['players'] == ['e']


def test_habit_mismatch_is_described_as_lane_swap():
    """连打 4 局打野，第 5 局被记成中路 —— 定性为换线，不是错误。"""
    panels = [game(f'g{i}',
                   [row('甲', '对抗路'), row('乙', '中路'), row('丙', '打野'),
                    row('丁', '发育路'), row('戊', '游走')], []) for i in range(4)]
    panels.append(game('g9',
                       [row('甲', '对抗路'), row('乙', '中路'), row('丙', '中路'),
                        row('丁', '发育路'), row('戊', '游走')], []))
    report = audit.analyze(panels)
    hints = [i for i in report['issues'] if i['kind'] == 'habit-mismatch']
    assert any('丙' in h['players'] for h in hints)
    assert all(h['level'] == 'info' for h in hints)
    assert all('换线' in h['detail'] for h in hints)


def test_clean_sides_produce_no_issues():
    blue = [row('a', '对抗路'), row('b', '中路'), row('c', '打野'),
            row('d', '发育路'), row('e', '游走')]
    report = audit.analyze([game('1', blue, [])])
    assert report['sharedLaneSides'] == 0
    assert report['warnings'] == 0
    assert report['issues'] == []


def test_short_remake_is_excluded_from_lane_checks():
    """51 秒的重开局：4 个打野是 BP 阶段的初始分配，不该当成异常。"""
    blue = [row('a', '打野'), row('b', '打野'), row('c', '打野'),
            row('d', '打野'), row('e', '中路')]
    panel = game('r1', blue, [])
    panel['usedTime'] = 51
    report = audit.analyze([panel])
    assert report['remakes'] == 1
    assert report['games'] == 0
    assert report['warnings'] == 0
    assert report['issues'] == []


def test_zero_kill_zero_gold_without_duration_is_remake():
    blue = [row('a', '打野'), row('b', '打野'), row('c', '打野'),
            row('d', '打野'), row('e', '中路')]
    panel = game('r2', blue, [])
    panel.update(usedTime=None, blueKills=0, redKills=0, blueMoney=1500, redMoney=1500)
    assert audit.is_remake(panel) is True


def test_missing_team_stats_is_not_remake():
    panel = game('n1', [row('a', '对抗路')], [])
    assert audit.is_remake(panel) is False


def test_normal_game_with_real_economy_is_not_remake():
    panel = game('n2', [row('a', '对抗路')], [])
    panel.update(usedTime=489, blueKills=0, redKills=10, blueMoney=19031, redMoney=12000)
    assert audit.is_remake(panel) is False
