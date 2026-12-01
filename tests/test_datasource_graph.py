import json
import sqlite3
from pathlib import Path

import datasource_graph


def _create_db(path: Path) -> None:
    connection = sqlite3.connect(path)
    connection.executescript('''
        CREATE TABLE competitions (id TEXT PRIMARY KEY, name TEXT, status TEXT, date TEXT,
            end_date TEXT, team_ids TEXT, own_player_ids TEXT, key_match_keys TEXT, opponent_team_id TEXT);
        CREATE TABLE teams (id TEXT PRIMARY KEY, name TEXT, short_name TEXT, aliases TEXT,
            coach TEXT, status TEXT);
        CREATE TABLE team_clusters (key TEXT PRIMARY KEY, body TEXT NOT NULL, updated_at REAL NOT NULL);
        CREATE TABLE team_aliases (old_id TEXT PRIMARY KEY, team_id TEXT);
        CREATE TABLE match_records (match_key TEXT PRIMARY KEY, competition_id TEXT, series_id TEXT,
            schedule_id TEXT, own_team_id TEXT, enemy_team_id TEXT, enemy_cluster_id TEXT,
            opponent TEXT, session TEXT, status TEXT, date TEXT, excluded_at TEXT);
        CREATE TABLE match_meta (match_key TEXT PRIMARY KEY, body TEXT, updated_at TEXT);
        CREATE TABLE training_series (id TEXT PRIMARY KEY, competition_id TEXT, opponent TEXT,
            opponent_team_id TEXT, schedule_id TEXT, status TEXT);
        CREATE TABLE training_series_games (series_id TEXT, match_key TEXT);
        CREATE TABLE settings (id TEXT PRIMARY KEY, body TEXT);
        CREATE TABLE workspace_meta (key TEXT PRIMARY KEY, value TEXT);
    ''')
    connection.execute('INSERT INTO competitions VALUES (?,?,?,?,?,?,?,?,?)',
                       ('comp-1', '测试赛事', 'active', '2026-11-01', '2026-11-30', '[]', '[]', '[]', 'team-1'))
    connection.execute('INSERT INTO teams VALUES (?,?,?,?,?,?)',
                       ('team-1', '高校队12', '', '[]', '', 'active'))
    connection.execute('INSERT INTO team_clusters VALUES (?,?,?)',
                       ('team-1', json.dumps({'name': '高校队12', 'aliases': ['旧队名']}, ensure_ascii=False), 0))
    connection.execute('INSERT INTO team_clusters VALUES (?,?,?)',
                       ('merged-source', json.dumps({'mergedInto': 'team-1'}, ensure_ascii=False), 0))
    connection.execute('INSERT INTO team_aliases VALUES (?,?)', ('old-team-id', 'team-1'))
    rows = [
        ('match-id', 'comp-1', 'series-1', '', '', 'team-1', 'team-1', '', '', 'draft', '2026-11-23', ''),
        ('match-alias', 'comp-1', '', '', '', '', '', '', '', 'draft', '2026-11-23', ''),
        ('match-no-meta', 'comp-1', '', '', '', 'team-1', '', '', '', 'draft', '2026-11-23', ''),
        ('match-series', 'comp-1', 'series-1', '', '', '', '', '', '', 'draft', '2026-11-23', ''),
        ('match-excluded', 'comp-1', '', '', '', 'team-1', '', '', '', 'draft', '2026-11-23', '2026-11-24T00:00:00Z'),
    ]
    connection.executemany('INSERT INTO match_records VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', rows)
    metas = [
        ('match-id', json.dumps({'opponent': '旧队名', 'opponentTeamId': 'team-1'}, ensure_ascii=False)),
        ('match-alias', json.dumps({'opponent': '旧队名'}, ensure_ascii=False)),
        ('match-excluded', json.dumps({'opponent': '旧队名', 'opponentTeamId': 'team-1'}, ensure_ascii=False)),
    ]
    connection.executemany('INSERT INTO match_meta VALUES (?,?,?)', [(key, body, '') for key, body in metas])
    connection.executemany('INSERT INTO training_series VALUES (?,?,?,?,?,?)', [
        ('series-1', 'comp-1', '', '', '', 'active'),
        ('series-empty', 'comp-1', '', '', '', 'active'),
    ])
    connection.executemany('INSERT INTO training_series_games VALUES (?,?)', [
        ('series-1', 'match-id'), ('series-1', 'match-no-meta'), ('series-1', 'match-series'),
    ])
    connection.execute('INSERT INTO settings VALUES (?,?)', ('1', json.dumps({'teamName': '本队', 'roster': []}, ensure_ascii=False)))
    connection.commit()
    connection.close()


def test_data_map_resolves_names_and_hides_excluded_matches(tmp_path):
    db = tmp_path / 'training.sqlite3'
    _create_db(db)
    (tmp_path / 'matches').mkdir()
    (tmp_path / 'matches' / 'match-id.json').write_text('{}', encoding='utf-8')

    graph = datasource_graph.build(db, 'comp-1', scope_keys=['match-id', 'match-alias', 'match-no-meta', 'match-series', 'match-excluded'])
    pools = {pool['key']: pool for pool in graph['pools']}

    matches = {item['id']: item for item in pools['matches']['items']}
    assert set(matches) == {'match-id', 'match-alias', 'match-no-meta', 'match-series'}
    assert matches['match-id']['label'] == '高校队12'
    assert matches['match-id']['fields']['opponent'] == '高校队12'
    assert matches['match-id']['fields']['opponent_raw'] == '旧队名'
    assert matches['match-alias']['label'] == '高校队12'
    assert matches['match-no-meta']['label'] == '高校队12'
    assert matches['match-series']['label'] == '高校队12'
    assert '仅采集台账' not in matches['match-id']['badges']
    assert '仅采集台账' in matches['match-series']['badges']

    series = {item['id']: item for item in pools['series']['items']}
    assert series['series-1']['label'] == '高校队12'
    assert '按局内对手推定' in series['series-1']['badges']
    assert series['series-empty']['label'] == '未命名系列赛'

    clusters = {item['id']: item for item in pools['clusters']['items']}
    assert clusters['merged-source']['label'] == '已合并源聚类'
    assert clusters['merged-source']['detail'] == '合并到 高校队12'


def test_entity_links_always_carry_state_and_target_table(tmp_path):
    """字段有值就必须出线：连不上要给 broken，而不是让这条关系静默消失。"""
    db = tmp_path / 'training.sqlite3'
    _create_db(db)
    (tmp_path / 'matches').mkdir()
    with sqlite3.connect(db) as connection:
        connection.execute(
            "UPDATE match_records SET series_id='missing-series' WHERE match_key='match-alias'")

    graph = datasource_graph.build(
        db, 'comp-1',
        scope_keys=['match-id', 'match-alias', 'match-no-meta', 'match-series'])
    links_by_id = {item['id']: item['links'] for item in graph['entityLinks']}
    assert all({'state', 'targetTable'} <= set(link)
               for links in links_by_id.values() for link in links)

    def series_link(match_key):
        return next(link for link in links_by_id[match_key]
                    if link['label'] == '对局 → 系列赛')

    broken = series_link('match-alias')
    assert broken['state'] == 'broken'
    assert broken['targetTable'] == 'training_series'
    assert broken['value'] == 'missing-series'
    assert broken['peers'] == []
    assert broken['total'] == 0

    linked = series_link('match-id')
    assert linked['state'] == 'linked'
    assert linked['targetTable'] == 'training_series'
    assert linked['total'] >= 1
    assert all(peer['table'] == 'training_series' for peer in linked['peers'])

    # 空字段不该产生空值的「幽灵线」。
    assert all(link['value'] for link in links_by_id['match-alias'])
