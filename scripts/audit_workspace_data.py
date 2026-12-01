"""只读数据巡查：核对「前端已落盘的关系」与后端各表是否一致。

为什么需要它：自动更新是「清装程序、保留 data/」，所以旧版本写坏的数据会
一直留在库里。代码修好之后，那些遗留行不会自己消失，表现就是教练已经在
匹配页把对手/选手都匹配过了，战队页还是跳出「未命名对手 / 待命名战队 #N」。

这个脚本只读不写（SQLite 以 ``mode=ro`` 打开），把这类不一致逐类列出来：
每类给判据、局数、样例和处置建议。它既是排查工具，也可以放进发版前的自检。

用法::

    python scripts/audit_workspace_data.py                  # 自动找 data/training.sqlite3
    python scripts/audit_workspace_data.py --db data/x.sqlite3
    python scripts/audit_workspace_data.py --json           # 机器可读
    python scripts/audit_workspace_data.py --strict         # 有异常就返回退出码 1

装了安装版的机器上，用内置运行时跑（把本文件放到安装目录即可）::

    runtime\\python.exe scripts\\audit_workspace_data.py
"""
from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# 占位名口径与 workspace_store.TEAM_PLACEHOLDER_PREFIX / LEGACY_TEAM_PLACEHOLDERS 保持一致。
PLACEHOLDER_NAMES = ('待命名', '待命名战队', '待命名队伍', '未命名战队', '未命名队伍', '未标注对手')


def find_db(explicit: str | None) -> Path | None:
    if explicit:
        return Path(explicit).resolve()
    for candidate in (ROOT / 'data' / 'training.sqlite3', ROOT / 'data' / 'studio.sqlite3'):
        if candidate.is_file():
            return candidate
    candidate = ROOT / 'data' / 'training.sqlite3'
    return candidate if candidate.is_file() else None


def connect_readonly(path: Path) -> sqlite3.Connection:
    """只读打开：巡查绝不能顺手改到别人的库。"""
    connection = sqlite3.connect(f'file:{path.as_posix()}?mode=ro', uri=True)
    connection.row_factory = sqlite3.Row
    return connection


def one(connection, sql, args=()):
    return connection.execute(sql, args).fetchone()[0]


def rows(connection, sql, args=(), limit=5):
    return [dict(row) for row in connection.execute(sql + f' LIMIT {int(limit)}', args)]


def ph_list() -> str:
    return ','.join(f"'{name}'" for name in PLACEHOLDER_NAMES)


# --------------------------------------------------------------------------- 检查项
# 每项: id / title / severity / explain / action / run(connection) -> (count, samples)
def check_placeholder_teams(connection):
    """活跃的占位战队行：战队页「未命名」的直接来源。"""
    sql = ("SELECT id, name, status FROM teams WHERE status='active' "
           f"AND (name LIKE '待命名%' OR name IN ({ph_list()}))")
    count = one(connection, f'SELECT COUNT(*) FROM ({sql})')
    return count, rows(connection, sql)


def check_dangling_enemy(connection):
    """对局对手 ID 悬空：匹配过的战队卡被删/合并后留下的历史 ID。"""
    sql = ("SELECT enemy_team_id, COUNT(*) AS matches, MIN(date) AS first_date, "
           "MAX(date) AS last_date FROM match_records "
           "WHERE IFNULL(enemy_team_id,'') != '' "
           "AND enemy_team_id NOT IN (SELECT id FROM teams) "
           "GROUP BY enemy_team_id ORDER BY matches DESC")
    count = one(connection, f'SELECT COUNT(*) FROM ({sql})')
    return count, rows(connection, sql)


def check_dangling_own(connection):
    """本队 ID 悬空：本队战队卡被重建后，历史对局的 own_team_id 对不上。"""
    sql = ("SELECT own_team_id, COUNT(*) AS matches FROM match_records "
           "WHERE IFNULL(own_team_id,'') != '' "
           "AND own_team_id NOT IN (SELECT id FROM teams) GROUP BY own_team_id")
    count = one(connection, f'SELECT COUNT(*) FROM ({sql})')
    return count, rows(connection, sql)


def _match_meta_rows(connection):
    """逐局读 match_meta，返回 (match_key, opponentTeamId, opponent 文本, 战队名)。"""
    names = {row['id']: row['name'] for row in connection.execute('SELECT id, name FROM teams')}
    try:
        meta_rows = connection.execute('SELECT match_key, body FROM match_meta').fetchall()
    except sqlite3.Error:
        return []
    out = []
    for row in meta_rows:
        try:
            body = json.loads(row['body'] or '{}')
        except (TypeError, ValueError):
            continue
        team_id = str(body.get('opponentTeamId') or '').strip()
        text = str(body.get('opponent') or '').strip()
        out.append({'matchKey': row['match_key'], 'teamId': team_id,
                    'text': text, 'team': names.get(team_id, '')})
    return out


def check_missing_opponent_text(connection):
    """对手 ID 已落盘但对手文本是空的 —— 匹配页保存只写了一半。

    按文本分组的页面（对手分析、系列赛洞察、周报）因此把这些局算成「未命名
    对手」，看起来就像从来没匹配过。这是当前最常见的一类。
    """
    found = [{'matchKey': item['matchKey'], 'team': item['team'] or item['teamId']}
             for item in _match_meta_rows(connection)
             if item['teamId'] and not item['text']]
    return len(found), found[:5]


def check_dangling_meta_team(connection):
    """match_meta 里的对手 ID 在战队表里不存在（这份不查 match_records，容易被漏掉）。"""
    found = [{'matchKey': item['matchKey'], 'opponentTeamId': item['teamId']}
             for item in _match_meta_rows(connection)
             if item['teamId'] and not item['team']]
    return len(found), found[:5]


def check_stale_opponent_text(connection):
    """对手文本还是占位名或旧名，但对手 ID 已经指向真实战队。"""
    placeholder, mismatch = [], []
    for item in _match_meta_rows(connection):
        if not item['teamId'] or not item['team'] or not item['text']:
            continue
        if item['text'].startswith('待命名') or item['text'] in PLACEHOLDER_NAMES:
            placeholder.append({'matchKey': item['matchKey'], 'text': item['text'],
                                'team': item['team']})
        elif item['text'] != item['team']:
            mismatch.append({'matchKey': item['matchKey'], 'text': item['text'],
                             'team': item['team']})
    found = placeholder + mismatch
    return len(found), found[:5]


def check_split_camp_channel(connection):
    """同一局有 channel-* 和 camp:* 两条记录，只有一条写了对手。"""
    try:
        sql = ("SELECT a.match_key AS channelKey, b.match_key AS campKey, a.enemy_team_id AS teamId "
               "FROM match_records a "
               "JOIN channels ch ON 'channel-' || ch.id = a.match_key "
               "JOIN match_records b ON b.match_key = 'camp:' || json_extract(ch.body, '$.match.gameSeq') "
               "WHERE a.match_key LIKE 'channel-%' "
               "AND IFNULL(a.enemy_team_id,'') != '' AND IFNULL(b.enemy_team_id,'') = ''")
        found = rows(connection, sql, limit=5)
        count = one(connection, f'SELECT COUNT(*) FROM ({sql})')
    except sqlite3.Error:
        return 0, []
    return count, found


def check_dangling_rules(connection):
    """匹配规则挂在不存在的战队上：命名规则还在，但归属丢了。"""
    sql = ("SELECT id, side, nickname, team_id FROM matching_rules "
           "WHERE IFNULL(team_id,'') != '' AND team_id NOT IN (SELECT id FROM teams)")
    count = one(connection, f'SELECT COUNT(*) FROM ({sql})')
    return count, rows(connection, sql)


def check_dangling_aliases(connection):
    """旧对手 ID 别名表指向不存在的战队：映射规则失效。"""
    sql = ("SELECT old_id, team_id FROM team_aliases "
           "WHERE team_id NOT IN (SELECT id FROM teams)")
    count = one(connection, f'SELECT COUNT(*) FROM ({sql})')
    return count, rows(connection, sql)


def check_dangling_series(connection):
    """系列赛对手 ID 悬空或与文本不一致。"""
    sql = ("SELECT id, opponent, opponent_team_id FROM training_series "
           "WHERE IFNULL(opponent_team_id,'') != '' "
           "AND opponent_team_id NOT IN (SELECT id FROM teams)")
    count = one(connection, f'SELECT COUNT(*) FROM ({sql})')
    return count, rows(connection, sql)


def check_orphan_series_games(connection):
    """系列赛成员指向不存在的对局。"""
    sql = ("SELECT series_id, match_key FROM training_series_games "
           "WHERE match_key NOT IN (SELECT match_key FROM match_records)")
    count = one(connection, f'SELECT COUNT(*) FROM ({sql})')
    return count, rows(connection, sql)


def check_duplicate_team_names(connection):
    """活跃战队重名：合并没做干净时会出现两张同名卡，匹配容易选错。"""
    sql = ("SELECT name, COUNT(*) AS teams, GROUP_CONCAT(id) AS ids FROM teams "
           "WHERE status='active' GROUP BY name HAVING COUNT(*) > 1")
    found = rows(connection, sql, limit=10)
    return len(found), found


def check_merged_into(connection):
    """聚类 mergedInto 指向不存在的战队：撤销/合并后的断链。"""
    broken = []
    try:
        cluster_rows = connection.execute('SELECT key, body FROM team_clusters').fetchall()
    except sqlite3.Error:
        return 0, []
    ids = {row['id'] for row in connection.execute('SELECT id FROM teams')}
    for row in cluster_rows:
        try:
            body = json.loads(row['body'] or '{}')
        except (TypeError, ValueError):
            continue
        target = str(body.get('mergedInto') or '').strip()
        if target and target not in ids:
            broken.append({'cluster': row['key'], 'mergedInto': target})
    return len(broken), broken[:5]


CHECKS = [
    ('placeholder_teams', '活跃占位战队行', '高', check_placeholder_teams,
     '战队页会把它们显示成「未命名对手 / 待命名战队 #N」。',
     '在设置页命名队列里改真名；若是重复卡，用「合并战队」并到目标队，再归档。'),
    ('dangling_enemy', '对局对手 ID 悬空', '高', check_dangling_enemy,
     '对局的 enemy_team_id 在战队表里不存在，页面读不到队名，回退成「未标注对手」。',
     '首页「待处理」→「对局对手未映射」里逐个应用映射（旧 ID → 真实战队卡）。'),
    ('dangling_own', '本队 ID 悬空', '中', check_dangling_own,
     '历史对局的 own_team_id 不在战队表，本队视角的统计会漏掉这些局。',
     '确认本队卡 id 后做一次归属修复。'),
    ('missing_opponent_text', '对手已匹配但文本为空', '高', check_missing_opponent_text,
     '匹配页只把对手 ID 落盘、没落队名文本；按文本分组的对手分析、系列赛洞察、周报'
     '因此把这些局算成「未命名对手」，看起来像没匹配过。',
     '按已落盘的对手 ID 回写队名（派生字段，可安全自动修复）；同时修保存逻辑，'
     '避免新匹配继续只写一半。'),
    ('dangling_meta_team', 'match_meta 对手 ID 悬空', '高', check_dangling_meta_team,
     '这一份只存在于 match_meta，不在 match_records，待办卡片统计不到它。',
     '在「对局对手未映射」或对局档案里重新指定对手。'),
    ('stale_opponent_text', '对局文本未跟随战队改名', '高', check_stale_opponent_text,
     '对手 ID 已指向真实战队，但文本还是占位名或旧名。',
     '按已落盘的对手 ID 回写文本（文本属于派生字段，可自动修复）。'),
    ('split_camp_channel', '同局双记录只写了一条', '中', check_split_camp_channel,
     '同一局有 channel-* 和 camp:* 两条记录，只有一条写了对手，另一条页面读不到。',
     '把对手归属同步到另一条记录。'),
    ('dangling_rules', '匹配规则挂空战队', '中', check_dangling_rules,
     '命名/归属规则还在，但对应战队不存在，规则不会生效。',
     '把规则改挂到真实战队，或删除失效规则。'),
    ('dangling_aliases', '旧对手别名失效', '中', check_dangling_aliases,
     'team_aliases 指向不存在的战队，历史 ID 映射不上。',
     '改挂到真实战队，或删除该别名后重新映射。'),
    ('dangling_series', '系列赛对手悬空', '中', check_dangling_series,
     '系列赛的 opponent_team_id 不在战队表，系列赛页会显示未命名对手。',
     '重新给系列赛指定对手。'),
    ('orphan_series_games', '系列赛成员对局缺失', '低', check_orphan_series_games,
     '系列赛挂着已经不存在的对局（多为删除对局后的残留）。',
     '清理无效成员行。'),
    ('duplicate_team_names', '活跃战队重名', '低', check_duplicate_team_names,
     '两张同名活跃卡，匹配时容易选错，统计被拆成两份。',
     '合并战队后归档多余卡片。'),
    ('merged_into', '聚类合并断链', '低', check_merged_into,
     'mergedInto 指向不存在的战队，撤销合并可能失败。',
     '按 change_log 重建合并边（启动时会自愈，失败才会残留）。'),
]


def run_checks(connection):
    results = []
    for check_id, title, severity, func, explain, action in CHECKS:
        try:
            outcome = func(connection)
        except sqlite3.Error as error:
            results.append({'id': check_id, 'title': title, 'severity': severity,
                            'count': None, 'samples': [], 'explain': explain,
                            'action': action, 'skipped': f'表/列缺失: {error}'})
            continue
        count, samples = outcome
        results.append({'id': check_id, 'title': title, 'severity': severity,
                        'count': count, 'samples': samples,
                        'explain': explain, 'action': action})
    return results


def summarize(db: Path, results) -> dict:
    issues = [item for item in results if item.get('count')]
    return {
        'db': str(db),
        'checkedAt': __import__('time').strftime('%Y-%m-%d %H:%M:%S'),
        'totalIssues': sum(item['count'] for item in issues),
        'problemChecks': len(issues),
        'skippedChecks': len([item for item in results if item.get('skipped')]),
        'results': results,
    }


def print_report(report: dict) -> None:
    print(f"数据巡查：{report['db']}")
    print(f"时间：{report['checkedAt']}")
    print('-' * 72)
    clean = True
    for item in report['results']:
        count = item.get('count')
        if item.get('skipped'):
            print(f"[跳过] {item['title']}：{item['skipped']}")
            continue
        if not count:
            print(f"[正常] {item['title']}")
            continue
        clean = False
        detail = item.get('detail') or {}
        extra = ''
        if detail:
            extra = '（占位文本 ' + str(detail.get('placeholderText')) + \
                    ' / 旧队名文本 ' + str(detail.get('oldNameText')) + '）'
        print(f"[{item['severity']}] {item['title']}：{count}{extra}")
        print(f"       原因：{item['explain']}")
        print(f"       处理：{item['action']}")
        for sample in item.get('samples') or []:
            print(f"       · {sample}")
    print('-' * 72)
    if clean:
        print('结论：没有发现遗留不一致。')
    else:
        print(f"结论：{report['problemChecks']} 类问题、合计 {report['totalIssues']} 处，"
              '按上面「处理」列逐项消化。')


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description='工作区数据只读巡查')
    parser.add_argument('--db', help='SQLite 路径（默认自动找 data/training.sqlite3）')
    parser.add_argument('--json', action='store_true', help='输出 JSON')
    parser.add_argument('--strict', action='store_true', help='发现问题时返回退出码 1')
    args = parser.parse_args(argv)

    db = find_db(args.db)
    if db is None or not db.is_file():
        print('找不到数据库：请用 --db 指定 data/training.sqlite3')
        return 2
    connection = connect_readonly(db)
    try:
        results = run_checks(connection)
    finally:
        connection.close()
    report = summarize(db, results)
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print_report(report)
    if args.strict and report['totalIssues']:
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
