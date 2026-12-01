"""只读诊断：为什么「战队分析」页还是显示未命名，尽管匹配已经保存过。

背景 —— 战队分析页的对手是**按营地面板逐局聚类**出来的，不是直接读你的战队卡表。
每一局的命运是：

    营地面板 seq
      └─ channels 表里 seq → 'channel-<id>'          （第 1 步：桥）
           └─ match_meta.opponentTeamId               （第 2 步：匹配页落的对手 ID）
              或 match_records.enemy_team_id（引用 '
                 channel-<id>' 或 'camp:<seq>' 两种 key）
                └─ teams 表里有这一行且名字不是占位名  （第 3 步：战队主数据）
                     └─ 不等于本队 own_team_id        （第 4 步）

任何一步断了，这一局就回落到「阵容签名」聚类，队名是空的 —— 页面上就是你看到的
「未命名 / 未标注对手」，而且**不会报错**。

这个脚本把上面四步逐局重放一遍，告诉你每一局断在哪，以及哪些已保存的匹配
「写进去了但战队分析页根本读不到」。只读（mode=ro），不改任何数据。

用法::

    python scripts/diagnose_team_resolution.py
    python scripts/diagnose_team_resolution.py --db data/training.sqlite3 --json
"""
from __future__ import annotations

import argparse
import json
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    # 从 scripts/ 目录直接运行时，下面要 import 的 team_clusters 在项目根。
    sys.path.insert(0, str(ROOT))

PLACEHOLDER_NAMES = {'待命名', '待命名战队', '待命名队伍', '未命名战队', '未命名队伍', '未标注对手'}

REASONS = {
    'ok': '正常：能解析出真实队名',
    'no_channel': '断在第 1 步：channels 表里没有这一局的 gameSeq，匹配页的归属接不上',
    'camp_only': '断在第 2 步：对手 ID 只写在 camp:<seq> 行，战队分析只读 channel-* 行',
    'no_team_id': '断在第 2 步：匹配页没有给这一局落对手 ID',
    'id_not_found': '断在第 3 步：对手 ID 在 teams 表里不存在（悬空）',
    'placeholder': '断在第 3 步：战队卡存在，但名字是占位名或空',
    'is_own': '断在第 4 步：这一局的对手 ID 指向了本队',
}


def find_db(explicit: str | None) -> Path | None:
    if explicit:
        return Path(explicit).resolve()
    for name in ('training.sqlite3', 'studio.sqlite3'):
        candidate = ROOT / 'data' / name
        if candidate.is_file():
            return candidate
    return None


def connect(path: Path) -> sqlite3.Connection:
    connection = sqlite3.connect(f'file:{path.as_posix()}?mode=ro', uri=True)
    connection.row_factory = sqlite3.Row
    return connection


def is_placeholder(name: str) -> bool:
    text = str(name or '').strip()
    return not text or text.startswith('待命名') or text in PLACEHOLDER_NAMES


def panel_seqs(camp_dir: Path) -> tuple[set[str], str]:
    """营地面板里出现过的 seq；解析不了就返回空集并说明原因。"""
    if not camp_dir.is_dir():
        return set(), f'营地目录不存在：{camp_dir}'
    try:
        import team_clusters  # noqa: PLC0415 - 装不上时降级为纯 DB 诊断
        panels = team_clusters.load_panels(camp_dir)
    except Exception as error:  # noqa: BLE001
        return set(), f'无法用 team_clusters.load_panels 解析（{error}），仅按数据库诊断'
    seqs = {str(panel.get('seq') or '') for panel in panels}
    return {seq for seq in seqs if seq}, ''


def collect(connection, own_id: str):
    team_rows = {str(row['id']): str(row['name'] or '') for row in
                 connection.execute('SELECT id, name FROM teams')}

    seq_to_channel: dict[str, str] = {}
    try:
        for row in connection.execute('SELECT id, body FROM channels'):
            try:
                doc = json.loads(row['body'] or '{}')
            except (TypeError, ValueError):
                continue
            seq = str((doc.get('match') or {}).get('gameSeq') or '').strip()
            if seq:
                seq_to_channel[seq] = 'channel-' + str(row['id'])
    except sqlite3.Error:
        pass

    meta_ids: dict[str, str] = {}
    try:
        for row in connection.execute('SELECT match_key, body FROM match_meta'):
            try:
                doc = json.loads(row['body'] or '{}')
            except (TypeError, ValueError):
                continue
            tid = str(doc.get('opponentTeamId') or '').strip()
            if tid:
                meta_ids[str(row['match_key'])] = tid
    except sqlite3.Error:
        pass

    record_ids: dict[str, str] = {}
    try:
        for row in connection.execute('SELECT match_key, enemy_team_id FROM match_records'):
            tid = str(row['enemy_team_id'] or '').strip()
            if tid:
                record_ids[str(row['match_key'])] = tid
    except sqlite3.Error:
        pass

    return team_rows, seq_to_channel, meta_ids, record_ids


def classify(seq, channel_key, own_id, team_rows, meta_ids, record_ids):
    if not channel_key:
        return 'no_channel', '', ''
    tid = meta_ids.get(channel_key) or record_ids.get(channel_key) or ''
    camp_key = 'camp:' + seq
    camp_tid = record_ids.get(camp_key) or meta_ids.get(camp_key) or ''
    if not tid and camp_tid:
        return 'camp_only', camp_tid, team_rows.get(camp_tid, '')
    if not tid:
        return 'no_team_id', '', ''
    name = team_rows.get(tid, '')
    if not tid or tid not in team_rows:
        return 'id_not_found', tid, ''
    if is_placeholder(name):
        return 'placeholder', tid, name
    if own_id and tid == own_id:
        return 'is_own', tid, name
    return 'ok', tid, name


def diagnose(db: Path, camp_dir: Path) -> dict:
    connection = connect(db)
    try:
        try:
            row = connection.execute(
                "SELECT value FROM workspace_meta WHERE key='own_team_id'").fetchone()
            own_id = str(row['value']) if row and row['value'] else ''
        except sqlite3.Error:
            own_id = ''
        team_rows, seq_to_channel, meta_ids, record_ids = collect(connection, own_id)
        panel_seq_set, panel_note = panel_seqs(camp_dir)

        all_seqs = sorted(set(seq_to_channel) | panel_seq_set)
        buckets: dict[str, list] = {}
        for seq in all_seqs:
            status, tid, name = classify(seq, seq_to_channel.get(seq), own_id,
                                         team_rows, meta_ids, record_ids)
            buckets.setdefault(status, []).append(
                {'seq': seq, 'channelKey': seq_to_channel.get(seq, ''), 'teamId': tid, 'teamName': name})

        # 写进了 match_records / match_meta、但 key 不是 channel-* 的归属：
        # 战队分析页按 channel-* 读，这些永远读不到。
        channel_keys = set(seq_to_channel.values())
        invisible = []
        for key, tid in {**record_ids, **meta_ids}.items():
            if key in channel_keys:
                continue
            if not key.startswith('channel-'):
                invisible.append({'matchKey': key, 'teamId': tid,
                                  'teamName': team_rows.get(tid, '')})

        # 同一局两种 key 都存在时，两边对手是否一致
        inconsistent = []
        for seq, channel_key in seq_to_channel.items():
            camp_tid = record_ids.get('camp:' + seq) or meta_ids.get('camp:' + seq) or ''
            channel_tid = record_ids.get(channel_key) or meta_ids.get(channel_key) or ''
            if camp_tid and channel_tid and camp_tid != channel_tid:
                inconsistent.append({'seq': seq, 'channelTeam': channel_tid,
                                     'campTeam': camp_tid})
    finally:
        connection.close()

    return {
        'db': str(db),
        'campDir': str(camp_dir),
        'campDirNote': panel_note,
        'ownTeamId': own_id,
        'panelSeqs': len(panel_seq_set),
        'channelSeqs': len(seq_to_channel),
        'totalSeqs': len(all_seqs),
        'buckets': buckets,
        'invisibleAssignments': invisible,
        'inconsistentAssignments': inconsistent,
    }


def print_report(report: dict) -> None:
    print(f"数据库：{report['db']}")
    print(f"营地目录：{report['campDir']}")
    if report['campDirNote']:
        print(f"  说明：{report['campDirNote']}")
    print(f"本队 ID：{report['ownTeamId'] or '（未设置）'}")
    print(f"面板 seq：{report['panelSeqs']} 个 / channels 能对上：{report['channelSeqs']} 个 / 合计：{report['totalSeqs']} 个")
    print('-' * 78)

    problems = 0
    for status in ('no_channel', 'camp_only', 'no_team_id', 'id_not_found', 'placeholder', 'is_own'):
        items = report['buckets'].get(status) or []
        if not items:
            continue
        problems += len(items)
        print(f"[{len(items)}] {REASONS[status]}")
        for item in items[:5]:
            print(f"      seq={item['seq']}  channel={item['channelKey'] or '—'}  "
                  f"team={item['teamId'] or '—'}  name={item['teamName'] or '—'}")

    ok_items = report['buckets'].get('ok') or []
    print(f"[{len(ok_items)}] 正常：能解析出真实队名")
    for item in ok_items[:3]:
        print(f"      seq={item['seq']}  →  {item['teamName']}")

    if report['invisibleAssignments']:
        print()
        print(f"[{len(report['invisibleAssignments'])}] 已保存但战队分析页读不到的归属"
              '（key 不是 channel-*）')
        for item in report['invisibleAssignments'][:5]:
            print(f"      {item['matchKey']}  →  {item['teamName'] or item['teamId']}")

    if report['inconsistentAssignments']:
        print()
        print(f"[{len(report['inconsistentAssignments'])}] 同一局两种 key 指向不同战队")
        for item in report['inconsistentAssignments'][:5]:
            print(f"      seq={item['seq']}  channel={item['channelTeam']}  camp={item['campTeam']}")

    print('-' * 78)
    if problems == 0 and not report['invisibleAssignments'] and not report['inconsistentAssignments']:
        print('结论：链路完整，战队分析页应该能显示真实队名。')
        print('      若页面仍显示未命名，问题在渲染层或缓存层，请清 data/.studio-cache 后重启再试。')
    else:
        print(f'结论：{problems} 局断在链路上，另有 {len(report["invisibleAssignments"])} 处归属'
              '战队分析页读不到。')
        print('      修法：把断掉的归属补齐（camp: → channel-*、悬空 ID 重新映射、占位卡命名），'
              '并让战队分析同时认 camp:<seq> 与 channel-<id> 两种 key。')


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description='战队分析页未命名对手的链路诊断（只读）')
    parser.add_argument('--db', help='SQLite 路径（默认自动找 data/training.sqlite3）')
    parser.add_argument('--camp-dir', help='营地面板目录（默认 data/camp_details）')
    parser.add_argument('--json', action='store_true', help='输出 JSON')
    parser.add_argument('--strict', action='store_true', help='有断点就返回退出码 1')
    args = parser.parse_args(argv)

    db = find_db(args.db)
    if db is None or not db.is_file():
        print('找不到数据库：请用 --db 指定 data/training.sqlite3')
        return 2
    camp_dir = Path(args.camp_dir) if args.camp_dir else db.parent / 'camp_details'
    report = diagnose(db, camp_dir)
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print_report(report)
    broken = sum(len(report['buckets'].get(key) or []) for key in
                 ('no_channel', 'camp_only', 'no_team_id', 'id_not_found', 'placeholder', 'is_own'))
    if args.strict and (broken or report['invisibleAssignments']):
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
