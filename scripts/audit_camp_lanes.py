"""营地分路体检：把「同一分路多人」「分路与个人历史不符」的局列成清单。

    python scripts/audit_camp_lanes.py                 # 全部
    python scripts/audit_camp_lanes.py --json          # 机器可读
    python scripts/audit_camp_lanes.py --strict        # 有确定异常就返回退出码 1

为什么要做这个脚本
------------------
营地面板里每个人的 ``battleRecords.position`` 是分路的唯一来源，但自定义房间
（征召开房间）允许同一分路两人预选，偶尔会出现一个阵营里两个「发育路」、没有
「中路」。这类局会直接污染按分路做的所有分析，而页面上的表现只是「某一路写着
未匹配、有个选手不见了」，看起来像没采到数据，很难被发现。

脚本只读（mode=ro / 只读文件），不改任何数据。两级判定：

* **确定异常**：同一阵营 5 个人里分路不互斥（重复或缺失）。不管原因是什么，
  按分路排布/对位的结果一定是错的，必须回采集页核对。
* **可疑**：该选手在本库其它局里有稳定的主分路，这一局却是另一个分路。
  这是提示，不是判罪 —— 换线、抢英雄、临时位置都可能造成，需要人看一眼。

注意：**不要用英雄推断分路**。自定义房间会互相帮队友抢英雄，英雄和分路之间
没有可靠的一一对应。
"""
from __future__ import annotations

import argparse
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

LANE_BY_CODE = {0: '对抗路', 1: '中路', 2: '发育路', 3: '打野', 4: '游走'}
LANES = tuple(LANE_BY_CODE.values())


def lane_of(position):
    """营地 position → 分路；认不出返回空串（不猜成游走）。"""
    try:
        code = int(position)
    except (TypeError, ValueError):
        return ''
    return LANE_BY_CODE.get(code, '')


def _side_roles(data, key):
    roles = data.get(key) or []
    if len(roles) != 5:
        return []
    out = []
    for role in roles:
        basic = role.get('basicInfo') or {}
        record = role.get('battleRecords') or {}
        out.append({
            'name': str(basic.get('roleName') or '').strip(),
            'playerId': str(basic.get('playerId') or '').strip(),
            'lane': lane_of(record.get('position')),
            'hero': str((record.get('usedHero') or {}).get('heroName') or '').strip(),
        })
    return out


def collect(panels):
    """把面板摊成逐人记录，并统计每个选手在全库的主分路。"""
    games = []
    habit = defaultdict(Counter)
    for panel in panels:
        seq = str(panel.get('seq') or '')
        sides = panel.get('sides') or {}
        entry = {'seq': seq, 'date': str(panel.get('start') or ''), 'sides': {}}
        for key, camp in (('blue', 'blue'), ('red', 'red')):
            rows = sides.get(camp) or []
            entry['sides'][camp] = rows
            for row in rows:
                if row['lane']:
                    habit[row['name']][row['lane']] += 1
        games.append(entry)
    return games, habit


def analyze(panels):
    """返回体检报告。panels 每项需含 seq/start/sides{blue,red}。"""
    games, habit = collect(panels)
    issues = []
    for game in games:
        for camp, rows in game['sides'].items():
            if not rows:
                continue
            counts = Counter(row['lane'] for row in rows if row['lane'])
            duplicated = {lane: n for lane, n in counts.items() if n > 1}
            missing = [lane for lane in LANES if lane not in counts]
            if duplicated:
                names = [r['name'] for r in rows
                         if r['lane'] and duplicated.get(r['lane'], 0) > 1]
                issues.append({
                    'seq': game['seq'], 'date': game['date'], 'camp': camp,
                    'kind': 'duplicate', 'level': 'error',
                    'lanes': sorted(duplicated), 'missing': missing,
                    'players': names,
                    'detail': '同一分路多人：' + '、'.join(
                        f'{lane} {n} 人' for lane, n in sorted(duplicated.items())),
                })
            elif any(r['lane'] == '' for r in rows):
                issues.append({
                    'seq': game['seq'], 'date': game['date'], 'camp': camp,
                    'kind': 'unlabelled', 'level': 'warn',
                    'lanes': [], 'missing': missing,
                    'players': [r['name'] for r in rows if not r['lane']],
                    'detail': '有选手分路认不出（position 缺失或越界），按「未标注」处理',
                })
            for row in rows:
                if not row['lane'] or not row['name']:
                    continue
                counter = habit.get(row['name']) or Counter()
                if sum(counter.values()) < 3:
                    continue
                top, top_n = counter.most_common(1)[0]
                if top != row['lane'] and top_n >= 3:
                    issues.append({
                        'seq': game['seq'], 'date': game['date'], 'camp': camp,
                        'kind': 'habit-mismatch', 'level': 'info',
                        'lanes': [row['lane']], 'missing': [],
                        'players': [row['name']],
                        'detail': (f'{row["name"]} 本局记成{row["lane"]}，'
                                   f'他在这批数据里 {top} 有 {top_n} 局'),
                    })
    errors = [i for i in issues if i['level'] == 'error']
    warns = [i for i in issues if i['level'] == 'warn']
    infos = [i for i in issues if i['level'] == 'info']
    return {
        'games': len(games),
        'sides': sum(len(g['sides']) for g in games),
        'duplicateSides': len({(i['seq'], i['camp']) for i in errors}),
        'unlabelledSides': len({(i['seq'], i['camp']) for i in warns}),
        'habitMismatches': len(infos),
        'issues': issues,
    }


def load_panels(camp_dir: Path):
    """直接读面板文件；已删除的对局按删除标记跳过。"""
    import team_clusters  # noqa: PLC0415 - 只在运行时导入，脚本保持轻量
    removed = team_clusters.load_deleted_seqs(camp_dir)
    panels = []
    for path in sorted(camp_dir.glob('*.json')):
        if path.stem in removed:
            continue
        try:
            doc = json.loads(path.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            continue
        data = doc.get('data') if isinstance(doc, dict) else None
        if not isinstance(data, dict):
            continue
        battle = data.get('battle') or {}
        panels.append({
            'seq': path.stem,
            'start': str(battle.get('startTime') or battle.get('dtEventTime') or ''),
            'sides': {'blue': _side_roles(data, 'blueRoles'),
                      'red': _side_roles(data, 'redRoles')},
        })
    return panels


def print_report(report: dict) -> None:
    print(f"对局：{report['games']} 局 / {report['sides']} 个阵营")
    print(f"确定异常（分路不互斥）：{report['duplicateSides']} 个阵营")
    print(f"分路认不出：{report['unlabelledSides']} 个阵营")
    print(f"与个人历史不符（提示）：{report['habitMismatches']} 人次")
    print('-' * 78)
    for level, title in (('error', '必须回采集页核对'),
                         ('warn', '分路缺失'),
                         ('info', '仅提示，可能是换线/抢英雄')):
        items = [i for i in report['issues'] if i['level'] == level]
        if not items:
            continue
        print(f'[{len(items)}] {title}')
        for item in items[:20]:
            who = '、'.join(item['players'][:5])
            print(f"      {item['date'][:5]:6} seq={item['seq']:12} {item['camp']:4} "
                  f"{item['detail']}" + (f"  ← {who}" if who else ''))
        if len(items) > 20:
            print(f'      …另有 {len(items) - 20} 条，用 --json 看全量')
        print()


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description='营地分路体检（只读）')
    parser.add_argument('--camp-dir', help='营地面板目录（默认 data/camp_details）')
    parser.add_argument('--json', action='store_true', help='输出 JSON')
    parser.add_argument('--strict', action='store_true', help='有确定异常就返回退出码 1')
    args = parser.parse_args(argv)

    camp_dir = Path(args.camp_dir) if args.camp_dir else ROOT / 'data' / 'camp_details'
    if not camp_dir.is_dir():
        print(f'找不到营地面板目录：{camp_dir}')
        return 2
    report = load_panels(camp_dir)
    report = analyze(report)
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print_report(report)
    if args.strict and report['duplicateSides']:
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
