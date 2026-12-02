"""营地洞察的对位口径：按分路配对，不按数组下标。

实测背景：90 局 180 个阵营里，blueRoles/redRoles 按 position 升序排列的是 0 个，
而且两侧顺序互不相同。原来 `opp_roles[me_role['index']]` 等于随手挑一个对手
来对比，输出却写着「同序位对位」。
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
sys.path.insert(0, str(ROOT))

import camp_insights  # noqa: E402


def role(position):
    return {'battleRecords': {'position': position}}


def test_pairs_by_position_not_by_index():
    me = role(2)                       # 我 = 发育路
    opp = [role(4), role(0), role(1), role(3), role(2)]   # 顺序与分路无关
    assert camp_insights._pair_opponent(2, opp) is opp[4]


def test_same_index_order_must_not_decide():
    """两侧数组顺序不同时，按下标会配错；按分路必须配到同路那个人。"""
    opp = [role(0), role(1), role(2), role(3), role(4)]
    assert camp_insights._pair_opponent(2, opp) is opp[2]
    shuffled = [role(3), role(2), role(0), role(4), role(1)]
    assert camp_insights._pair_opponent(2, shuffled) is shuffled[1]


def test_duplicate_lane_on_opposite_side_is_unpaired():
    """对面同一路有两个人时，不猜是哪一个人。"""
    opp = [role(2), role(2), role(0), role(3), role(4)]
    assert camp_insights._pair_opponent(2, opp) is None


def test_missing_lane_is_unpaired():
    opp = [role(0), role(1), role(3), role(4)]
    assert camp_insights._pair_opponent(2, opp) is None
    assert camp_insights._pair_opponent(None, opp) is None
    assert camp_insights._pair_opponent(2, []) is None


def test_no_index_based_pairing_left_in_source():
    source = (ROOT / 'tools' / 'camp_insights.py').read_text(encoding='utf-8')
    assert "opp_roles[me_role['index']]" not in source
    assert '_pair_opponent' in source
