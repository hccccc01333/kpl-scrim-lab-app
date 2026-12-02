"""分路归一：营地给的分路不合法时，退回赛训组维护的选手卡。

背景
----
营地每局给每人一个 ``battleRecords.position``（0–4，对应五个分路），大部分时候
是一组互不重复的五路。但它没有「五人必须分列五路」的约束：双人路、放路、摇摆、
重开局都可能给出重复值，甚至缺一路。

这种情况我们不改写原始数据，而是按下面的优先级决定**分析用的分路**：

1. 营地这一局给的是合法的五路互斥 → 以营地为准（它是实际站位）；
2. 不合法 → 逐人退回赛训组建的选手卡（``players.position``），本队与对手一视同仁；
3. 选手卡也没填 / 填了但同样冲突 → 该选手标「未标注」，不猜。

注意：选手卡没有的分路就是没有，不要用英雄或历史推断补一个出来——自定义房间
会互相帮队友抢英雄，英雄和分路之间没有可靠对应。
"""
from __future__ import annotations

LANES = ('对抗路', '中路', '发育路', '打野', '游走')
LANE_BY_CODE = {0: '对抗路', 1: '中路', 2: '发育路', 3: '打野', 4: '游走'}
UNLABELLED = '未标注'


def lane_of_code(code) -> str:
    """营地 position → 分路；认不出返回空串。"""
    try:
        return LANE_BY_CODE.get(int(code), '')
    except (TypeError, ValueError):
        return ''


def is_full_shape(lanes) -> bool:
    """五个分路是否恰好各一次（合法的五路互斥）。"""
    values = [lane for lane in lanes if lane]
    return len(values) == 5 and set(values) == set(LANES)


def resolve_side_lanes(camp_codes, card_lanes) -> list[dict]:
    """算出一侧的五个分路。

    参数
    ----
    camp_codes: 五个营地 position（按面板顺序，认不出的给 None/空）
    card_lanes: 同序的选手卡主位置（没有就 None/空）

    返回同序的 [{ 'lane': 分路或空串, 'source': 'camp'|'roster'|'none' }]。
    """
    camp = [lane_of_code(code) for code in (camp_codes or [])]
    cards = [str(lane or '').strip() if lane in LANES else '' for lane in (card_lanes or [])]

    # 1) 营地合法 → 照用
    if is_full_shape(camp):
        return [{'lane': lane, 'source': 'camp'} for lane in camp]

    # 2) 营地不合法 → 先用选手卡（赛训组维护的权威），剩下的再用营地补
    used: set[str] = set()
    out: list[dict] = [{'lane': '', 'source': 'none'} for _ in camp]
    for index, lane in enumerate(cards):
        if lane and lane not in used:
            out[index] = {'lane': lane, 'source': 'roster'}
            used.add(lane)
    for index, lane in enumerate(camp):
        if out[index]['lane']:
            continue
        if lane and lane in LANES and lane not in used:
            out[index] = {'lane': lane, 'source': 'camp'}
            used.add(lane)
    return out


def merge_report(sides) -> dict:
    """给一批已结算的侧做统计（体检/日志用）。"""
    total = fixed = blank = 0
    for side in sides:
        total += 1
        if any(item['source'] == 'roster' for item in side):
            fixed += 1
        if any(not item['lane'] for item in side):
            blank += 1
    return {'sides': total, 'fixedByRoster': fixed, 'withUnlabelled': blank}
