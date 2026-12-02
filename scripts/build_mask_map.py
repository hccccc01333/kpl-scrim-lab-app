#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""扫描本地对局包，生成截图脱敏映射（真实昵称/队名 → 代号）。

    python scripts/build_mask_map.py --data data/matches --out .tmp_shots/mask.json

只读取，不修改数据。截图脚本会把这层映射应用到页面文字上。
"""
from __future__ import annotations

import argparse
import collections
import json
from pathlib import Path


def collect(folder: Path):
    nicks = collections.Counter()
    teams = set()
    for path in sorted(folder.glob('*.json')):
        try:
            data = json.loads(path.read_text(encoding='utf-8'))
        except Exception:
            continue
        match = data.get('match') or {}
        for key in ('opponent', 'team', 'opponentName', 'teamName'):
            value = match.get(key)
            if isinstance(value, str) and 1 < len(value) <= 24:
                teams.add(value)
            elif isinstance(value, dict):
                for k2 in ('name', 'title', 'nickname'):
                    v2 = value.get(k2)
                    if isinstance(v2, str) and 1 < len(v2) <= 24:
                        teams.add(v2)
        for side in ('blue', 'red'):
            for row in ((data.get('roster') or {}).get(side) or []):
                name = row.get('nickname') or row.get('nicknameRaw')
                if isinstance(name, str) and len(name) >= 2:
                    nicks[name] += 1
        for row in (data.get('players') or []):
            name = row.get('nickname') or row.get('nicknameRaw')
            if isinstance(name, str) and len(name) >= 2:
                nicks[name] += 1
    return nicks, teams


def collect_db_teams(db_path: Path) -> set[str]:
    """队伍名在对局包之外，存在 SQLite 的 teams 表里。"""
    if not db_path.is_file():
        return set()
    import sqlite3
    try:
        con = sqlite3.connect(f'file:{db_path}?mode=ro', uri=True)
        names = {row[0] for row in con.execute('select name from teams') if row[0]}
        con.close()
        return {n for n in names if 1 < len(n) <= 24}
    except Exception:
        return set()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--data', default='data/matches')
    parser.add_argument('--db', default='data/training.sqlite3')
    parser.add_argument('--out', default='.tmp_shots/mask.json')
    args = parser.parse_args()

    nicks, teams = collect(Path(args.data))
    teams |= collect_db_teams(Path(args.db))
    mapping: dict[str, str] = {}

    for index, (name, _) in enumerate(nicks.most_common(), start=1):
        mapping[name] = f'选手{index:02d}'

    ordered_teams = sorted(teams, key=len, reverse=True)
    for index, name in enumerate(ordered_teams, start=1):
        mapping[name] = f'对手战队{chr(64 + index)}' if index <= 26 else f'对手战队{index}'

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(mapping, ensure_ascii=False, indent=1), encoding='utf-8')
    print(f'昵称 {len(nicks)} 个，队名 {len(teams)} 个 -> {out}')


if __name__ == '__main__':
    main()
