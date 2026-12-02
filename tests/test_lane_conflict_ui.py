"""分路冲突口径守门：同一分路多人时不许丢人、不许把未知分路当游走。

背景（赛训组真机反馈）：营地面板里同一阵营偶尔出现两个「对抗路」，从来没有「中路」。
原因是自定义房间会互相抢英雄/换线，采集侧的分路字段会记串。
前端以前按「一格一人」塞进 Map，第二个人被静默丢弃 —— 复盘页那一路显示
「未匹配」，实际是有一名选手整行消失。

这些口径要跑真实营地数据 + 浏览器才能验证，成本高；这里守源码不回退。
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / 'v3' / 'public' / 'app.js'
MATCHING = ROOT / 'v3' / 'public' / 'matching-page.js'
CSS = ROOT / 'v3' / 'public' / 'match-summary.css'
MATCHING_CSS = ROOT / 'v3' / 'public' / 'matching.css'


def test_unknown_lane_is_not_disguised_as_roam():
    """认不出的分路标「未标注」，不能冒充游走（会再撞一次真游走）。"""
    source = APP.read_text(encoding='utf-8')
    assert "const MS_NO_LANE = '未标注';" in source
    assert "msLanes.includes(p.position) ? p.position : MS_NO_LANE" in source
    assert "msLanes.includes(p.position) ? p.position : '游走'" not in source


def test_same_lane_players_are_grouped_not_dropped():
    """同一分路必须按数组分组：任何人都不许被 `!map.has(lane)` 吞掉。"""
    source = APP.read_text(encoding='utf-8')
    assert 'map.get(lane).push(p)' in source
    assert "if (!map.has(lane)) map.set(lane, p)" not in source
    assert 'msLaneGroup' in source or 'ms-lane-group' in source
    assert '分路冲突' in source


def test_unlabelled_lane_gets_its_own_row():
    """「未标注」也要有一行，否则认不出分路的人照样看不见。"""
    source = APP.read_text(encoding='utf-8')
    assert '[...msLanes, MS_NO_LANE].map' in source


def test_match_page_flags_duplicate_lanes():
    """匹配与编组页要把分路重复的局挑出来提示，且不猜真实分路。"""
    source = MATCHING.read_text(encoding='utf-8')
    assert 'mb-lane-warn' in source
    assert 'mb-pos-dup' in source
    assert '这一侧营地分路重复' in source
    assert '已按选手卡纠正' in source


def test_styles_exist_for_conflict_states():
    assert '.ms-lane-flag' in CSS.read_text(encoding='utf-8')
    assert '.ms-lane-warn' in CSS.read_text(encoding='utf-8')
    matching_css = MATCHING_CSS.read_text(encoding='utf-8')
    assert '.mb-pos-dup' in matching_css
    assert '.mb-lane-warn' in matching_css
