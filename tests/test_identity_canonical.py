import json
import sqlite3

import analysis_data
import identity_canonical
import identity_service
import workspace_store


def _workspace(tmp_path):
    db = tmp_path / 'training.sqlite3'
    ws = workspace_store.Workspace(db).ensure_schema()
    team = ws.upsert_team(None, name='测试战队')
    return db, ws, team


def test_roster_rule_and_pool_precedence(tmp_path):
    db, ws, team = _workspace(tmp_path)
    ws.upsert_player('roster', team_id=team, name='逐局确认', position='中路')
    ws.upsert_player('rule', team_id=team, name='规则选手', position='中路')
    ws.upsert_player('pool', team_id=team, name='昵称池选手', position='中路')
    connection = sqlite3.connect(db)
    connection.execute(
        "INSERT INTO matching_rules(id,side,nickname,player_id,team_id,scope,enabled,created_at,updated_at) "
        "VALUES('r1','enemy','同名','rule',?,?,1,0,0)", (team, team))
    connection.execute(
        "INSERT INTO player_nickname_pool(id,side,player_id,nickname,source,created_at) "
        "VALUES('n1','enemy','pool','同名','camp',0)")
    connection.execute(
        "INSERT INTO match_rosters(match_key,team_id,player_id,side,slot) "
        "VALUES('match-1',?,'roster','enemy',0)", (team,))
    connection.commit()
    connection.close()

    index = identity_canonical.load_index(db)
    roster = identity_canonical.resolve(index, match_key='match-1', side='enemy', slot=0, nickname='同名')
    rule = identity_canonical.resolve(index, match_key='match-2', side='enemy', slot=0, nickname='同名', scope=team)
    assert roster['id'] == 'roster' and roster['identitySource'] == 'match_roster'
    assert rule['id'] == 'rule' and rule['identitySource'] == 'rule'


def test_merge_migrates_identity_refs_and_undo_restores(tmp_path):
    db, ws, team = _workspace(tmp_path)
    ws.upsert_player('source', team_id=team, name='旧名', aliases=['旧昵称'], position='中路')
    ws.upsert_player('target', team_id=team, name='新名', position='中路')
    connection = sqlite3.connect(db)
    connection.execute(
        "INSERT INTO player_nickname_pool(id,side,player_id,nickname,source,created_at) "
        "VALUES('n1','own','source','旧昵称','camp',0)")
    connection.execute(
        "INSERT INTO matching_rules(id,side,nickname,player_id,team_id,scope,enabled,created_at,updated_at) "
        "VALUES('r1','own','旧昵称','source',?,'',1,0,0)", (team,))
    connection.execute(
        "INSERT INTO match_rosters(match_key,team_id,player_id,side,slot) "
        "VALUES('match-1',?,'source','own',2)", (team,))
    connection.execute(
        "INSERT INTO team_roster_versions(id,team_id,player_ids) VALUES('v1',?,?)",
        (team, json.dumps(['source', 'target'], ensure_ascii=False)))
    connection.commit()
    connection.close()

    merged = ws.merge_players('source', 'target')
    connection = sqlite3.connect(db)
    assert connection.execute("SELECT player_id FROM player_nickname_pool WHERE id='n1'").fetchone()[0] == 'target'
    assert connection.execute("SELECT player_id FROM matching_rules WHERE id='r1'").fetchone()[0] == 'target'
    assert connection.execute("SELECT player_id FROM match_rosters WHERE match_key='match-1'").fetchone()[0] == 'target'
    assert json.loads(connection.execute("SELECT player_ids FROM team_roster_versions WHERE id='v1'").fetchone()[0]) == ['target']
    connection.close()

    ws.undo_merge(merged['mergeId'])
    connection = sqlite3.connect(db)
    assert connection.execute("SELECT player_id FROM player_nickname_pool WHERE id='n1'").fetchone()[0] == 'source'
    assert connection.execute("SELECT player_id FROM matching_rules WHERE id='r1'").fetchone()[0] == 'source'
    assert connection.execute("SELECT player_id FROM match_rosters WHERE match_key='match-1'").fetchone()[0] == 'source'
    assert json.loads(connection.execute("SELECT player_ids FROM team_roster_versions WHERE id='v1'").fetchone()[0]) == ['source', 'target']
    connection.close()


def test_roster_blue_red_side_is_normalized(tmp_path):
    db, ws, own_team = _workspace(tmp_path)
    enemy_team = ws.upsert_team(None, name='对手战队')
    ws.upsert_player('own-player', team_id=own_team, name='本队选手', position='中路')
    connection = sqlite3.connect(db)
    connection.execute('INSERT INTO match_records(match_key,own_team_id,enemy_team_id,own_side) VALUES(?,?,?,?)',
                       ('match-1', own_team, enemy_team, 'red'))
    connection.execute(
        "INSERT INTO match_rosters(match_key,team_id,player_id,side,slot) VALUES('match-1',?,'own-player','red',0)",
        (own_team,))
    connection.commit()
    connection.close()
    index = identity_canonical.load_index(db)
    resolved = identity_canonical.resolve(index, match_key='match-1', side='own', slot=0, nickname='别的昵称')
    assert resolved['id'] == 'own-player' and resolved['identitySource'] == 'match_roster'


def test_unknown_own_camp_does_not_bind_everyone_as_enemy(tmp_path):
    db, ws, team = _workspace(tmp_path)
    ws.upsert_player('enemy-player', team_id=team, name='对手选手', position='中路')
    connection = sqlite3.connect(db)
    connection.execute(
        "INSERT INTO matching_rules(id,side,nickname,player_id,team_id,scope,enabled,created_at,updated_at) "
        "VALUES('r1','enemy','同名','enemy-player',?,'',1,0,0)", (team,))
    connection.commit()
    connection.close()
    repo = analysis_data.AnalysisRepository(db, tmp_path / 'matches', tmp_path / 'imports')
    repo._identity_index = identity_canonical.load_index(db)
    match = {'key': 'm1', 'players': [{'camp': 'blue', 'slot': 0, 'label': '同名'}]}
    repo._apply_canonical_identity([match])
    assert not match['players'][0].get('playerId')


def test_new_account_nickname_is_kept_as_player_alias(tmp_path):
    db, ws, team = _workspace(tmp_path)
    result = identity_service.name_account(db, account_id='ACC1', nickname='营地昵称',
                                           name='真名', team_id=team)
    connection = sqlite3.connect(db)
    aliases = json.loads(connection.execute('SELECT aliases FROM players WHERE id=?',
                                            (result['playerId'],)).fetchone()[0])
    connection.close()
    assert '营地昵称' in aliases
