"""全站选手身份解析：先确定稳定 playerId，再做统计聚合。

优先级（从高到低）：
1. match_rosters 的逐局人工确认；
2. account_player_links 的单局/时间化账号关系；
3. player_accounts 当前账号映射；
4. 启用的 matching_rules（先精确战队 scope，再空 scope）；
5. player_nickname_pool（规则/人工证据优先于采集票）；
6. players.aliases / 旧名字；
7. 旧 settings.aliases / enemyAliases。

只读数据库，不重写原始对局包。无法可靠解析时返回 None，保留原昵称分桶。
"""
from __future__ import annotations

import json
import sqlite3
import unicodedata
from datetime import date
from pathlib import Path


def clean_name(value) -> str:
    text = unicodedata.normalize('NFKC', str(value or ''))
    text = ''.join(ch for ch in text if unicodedata.category(ch) != 'Cf')
    return ' '.join(text.split())


def _json_list(raw) -> list:
    try:
        value = json.loads(raw or '[]')
    except (TypeError, ValueError):
        return []
    return [str(item) for item in value if str(item)] if isinstance(value, list) else []


def _date(value) -> str:
    return str(value or '')[:10]


def _in_range(day: str, start: str, end: str) -> bool:
    day = _date(day)
    if not day:
        return True
    return (not start or day >= _date(start)) and (not end or day <= _date(end))


def load_index(db_path, *, legacy_settings=None) -> dict:
    path = Path(db_path)
    index = {
        'players': {}, 'canonical': {}, 'byAccount': {}, 'byGameAccount': {},
        'byGameSlot': {}, 'byRule': {}, 'byPool': {}, 'byAlias': {'own': {}, 'enemy': {}},
        'legacyOwn': {}, 'legacyEnemy': {}, 'matchScope': {}, 'warnings': [],
    }
    if not path.is_file():
        return index
    connection = sqlite3.connect(f'file:{path.as_posix()}?mode=ro', uri=True)
    connection.row_factory = sqlite3.Row

    def rows(sql, params=()):
        try:
            return [dict(row) for row in connection.execute(sql, params).fetchall()]
        except sqlite3.Error:
            return []

    try:
        team_rows = rows('SELECT id, name, status FROM teams')
        team_names = {str(row['id']): str(row.get('name') or '') for row in team_rows}
        own_team_ids = set()
        own_meta = rows("SELECT value FROM workspace_meta WHERE key='own_team_id'")
        if own_meta and own_meta[0].get('value'):
            own_team_ids.add(str(own_meta[0]['value']))
        own_name = clean_name((legacy_settings or {}).get('teamName'))
        if own_name:
            own_team_ids.update(str(row['id']) for row in team_rows
                                if clean_name(row.get('name')) == own_name)
        player_rows = rows('SELECT id, team_id, name, position, positions, aliases, status FROM players')
        for row in player_rows:
            player_id = str(row['id'])
            index['players'][player_id] = {
                'id': player_id, 'name': clean_name(row.get('name')),
                'teamId': str(row.get('team_id') or ''),
                'teamName': team_names.get(str(row.get('team_id') or ''), ''),
                'position': str(row.get('position') or ''), 'positions': _json_list(row.get('positions')),
                'aliases': [clean_name(item) for item in _json_list(row.get('aliases'))],
                'status': str(row.get('status') or 'active'),
            }

        # 已应用的选手合并链；历史引用即使仍写源 ID，也归并到目标。
        merge_rows = rows("SELECT from_player_id, to_player_id FROM identity_merge_logs WHERE status='applied'")
        for row in merge_rows:
            source, target = str(row.get('from_player_id') or ''), str(row.get('to_player_id') or '')
            if source and target and source != target:
                index['canonical'][source] = target

        def canonical(player_id):
            seen = set()
            current = str(player_id or '')
            while current in index['canonical'] and current not in seen:
                seen.add(current)
                current = index['canonical'][current]
            return current

        for player_id in list(index['canonical']):
            target = canonical(player_id)
            if target in index['players'] and index['players'][target]['status'] == 'active':
                index['canonical'][player_id] = target
            else:
                index['canonical'].pop(player_id, None)
                index['warnings'].append(f'选手合并目标不可用：{player_id} → {target}')

        matchScope = {}
        for table in ('match_records', 'matches'):
            for row in rows(f'SELECT match_key, own_team_id, enemy_team_id, own_side FROM {table}'):
                key = str(row.get('match_key') or '')
                if key:
                    matchScope.setdefault(key, {
                        'own': clean_name(row.get('own_team_id')),
                        'enemy': clean_name(row.get('enemy_team_id')),
                        'ownSide': clean_name(row.get('own_side')),
                    })
        index['matchScope'] = matchScope

        for row in rows('SELECT platform, account_id, player_id, last_seen FROM player_accounts'):
            account = clean_name(row.get('account_id'))
            platform = str(row.get('platform') or 'camp')
            player_id = canonical(row.get('player_id'))
            if account and player_id in index['players']:
                player = index['players'][player_id]
                account_side = 'own' if (not player['teamId'] or player['teamId'] in own_team_ids) else 'enemy'
                index['byAccount'][(platform, account)] = {
                    'playerId': player_id, 'lastSeen': _date(row.get('last_seen')), 'side': account_side,
                }

        for row in rows('SELECT platform, account_id, player_id, valid_from, valid_to, game_match_key, side, undone_at '
                        'FROM account_player_links WHERE undone_at IS NULL'):
            account = clean_name(row.get('account_id'))
            player_id = canonical(row.get('player_id'))
            if not account or player_id not in index['players']:
                continue
            item = {**row, 'player_id': player_id}
            platform = str(row.get('platform') or 'camp')
            if row.get('game_match_key'):
                index['byGameAccount'].setdefault((str(row['game_match_key']), platform, account), []).append(item)
            else:
                index['byGameAccount'].setdefault(('*', platform, account), []).append(item)

        for row in rows('SELECT match_key, side, slot, player_id, team_id FROM match_rosters'):
            player_id = canonical(row.get('player_id'))
            if player_id in index['players']:
                try:
                    slot = int(row.get('slot') or 0)
                except (TypeError, ValueError):
                    slot = 0
                key = str(row.get('match_key') or '')
                raw_side = str(row.get('side') or '')
                scope = matchScope.get(key, {})
                team_id = clean_name(row.get('team_id'))
                derived_side = raw_side
                if raw_side in ('blue', 'red'):
                    if team_id and scope.get('own') and team_id == scope['own']:
                        derived_side = 'own'
                    elif team_id and scope.get('enemy') and team_id == scope['enemy']:
                        derived_side = 'enemy'
                    elif scope.get('ownSide') in ('blue', 'red'):
                        derived_side = 'own' if raw_side == scope['ownSide'] else 'enemy'
                    else:
                        derived_side = 'own' if raw_side == 'blue' else 'enemy'
                for side_key in {raw_side, derived_side}:
                    if side_key:
                        index['byGameSlot'][(key, side_key, slot)] = {**row, 'player_id': player_id}

        for row in rows("SELECT id, side, nickname, player_id, scope, enabled FROM matching_rules WHERE enabled=1"):
            player_id = canonical(row.get('player_id'))
            nickname = clean_name(row.get('nickname'))
            if not nickname or player_id not in index['players']:
                continue
            index['byRule'].setdefault((str(row.get('side') or ''), clean_name(row.get('scope')), nickname), []).append({
                'playerId': player_id, 'ruleId': str(row.get('id') or ''), 'scope': clean_name(row.get('scope')),
            })

        pool_columns = {row.get('name') for row in rows('PRAGMA table_info(player_nickname_pool)')}
        rule_select = 'rule_id' if 'rule_id' in pool_columns else 'NULL AS rule_id'
        pool_rows = rows(f'SELECT side, player_id, nickname, account_id, source, confidence, {rule_select} '
                         'FROM player_nickname_pool WHERE player_id IS NOT NULL AND player_id<>\'\'')
        for row in pool_rows:
            player_id = canonical(row.get('player_id'))
            nickname = clean_name(row.get('nickname'))
            if not nickname or player_id not in index['players']:
                continue
            source = str(row.get('source') or 'camp')
            priority = 3 if row.get('rule_id') else 2 if source == 'manual' else 1
            index['byPool'].setdefault((str(row.get('side') or ''), nickname), []).append({
                'playerId': player_id, 'priority': priority, 'source': source,
                'confidence': str(row.get('confidence') or 'medium'),
            })

        alias_owners = {'own': {}, 'enemy': {}}
        for player_id, player in index['players'].items():
            if player['status'] != 'active':
                continue
            side_key = 'own' if (not player['teamId'] or player['teamId'] in own_team_ids) else 'enemy'
            for alias in [player['name'], *player['aliases']]:
                alias = clean_name(alias)
                if alias:
                    alias_owners[side_key].setdefault(alias, set()).add(player_id)
        for side_key, aliases_for_side in alias_owners.items():
            for alias, owners in aliases_for_side.items():
                if len(owners) == 1:
                    index['byAlias'][side_key][alias] = next(iter(owners))
                elif owners:
                    index['warnings'].append(f'{side_key} 选手别名冲突：{alias} → {sorted(owners)}')

        settings = legacy_settings or {}
        for nickname, player_id in (settings.get('aliases') or {}).items():
            target = canonical(player_id)
            if target in index['players']:
                index['legacyOwn'][clean_name(nickname)] = target
        for nickname, player_id in (settings.get('enemyAliases') or {}).items():
            target = canonical(player_id)
            if target in index['players']:
                index['legacyEnemy'][clean_name(nickname)] = target
    finally:
        connection.close()
    return index


def _pick(candidates):
    if not candidates:
        return None
    best = max(item.get('priority', 0) for item in candidates)
    winners = {item['playerId'] for item in candidates if item.get('priority', 0) == best}
    return next(iter(winners)) if len(winners) == 1 else None


def resolve(index, *, match_key='', side='', slot=None, account_id='', nickname='', day='', scope='', platform='camp') -> dict | None:
    side = str(side or '')
    try:
        slot = int(slot or 0)
    except (TypeError, ValueError):
        slot = 0
    match_key = str(match_key or '')
    account = clean_name(account_id)
    platform = str(platform or 'camp')
    nick = clean_name(nickname)
    scope = clean_name(scope or (index.get('matchScope', {}).get(match_key, {}).get(side, '')))
    player_id = None
    source = ''

    if match_key and (match_key, side, slot) in index.get('byGameSlot', {}):
        row = index['byGameSlot'][(match_key, side, slot)]
        player_id, source = row['player_id'], 'match_roster'
    if not player_id and account:
        links = index.get('byGameAccount', {}).get((match_key, platform, account), [])
        links = [item for item in links if _in_range(day, item.get('valid_from'), item.get('valid_to'))
                 and (not item.get('side') or item.get('side') == side)]
        if len({item['player_id'] for item in links}) == 1:
            player_id, source = links[0]['player_id'], 'account_link'
    if not player_id and account:
        current = index.get('byAccount', {}).get((platform, account))
        if current and current.get('side') == side and (not day or not current.get('lastSeen') or day >= current['lastSeen']):
            player_id, source = current['playerId'], 'account'
    if not player_id and account:
        links = index.get('byGameAccount', {}).get(('*', platform, account), [])
        links = [item for item in links if _in_range(day, item.get('valid_from'), item.get('valid_to'))
                 and (not item.get('side') or item.get('side') == side)]
        if len({item['player_id'] for item in links}) == 1:
            player_id, source = links[0]['player_id'], 'account_link'
    if not player_id and nick:
        for rule_scope in (scope, ''):
            candidates = index.get('byRule', {}).get((side, rule_scope, nick), [])
            owners = {item['playerId'] for item in candidates}
            if len(owners) == 1:
                player_id, source = next(iter(owners)), 'rule'
                break
        if not player_id:
            # 营地逐局面板没有赛事 scope，但教练建的规则自带 side + team_id。
            # 只要同一侧同名规则只指向一个选手，就照旧消费；多队撞名时保持未解析，
            # 不靠猜来串人。
            owners = {item['playerId']
                      for (rule_side, _rule_scope, rule_nick), items in index.get('byRule', {}).items()
                      if rule_side == side and rule_nick == nick for item in items}
            if len(owners) == 1:
                player_id, source = next(iter(owners)), 'rule'
    if not player_id and nick:
        player_id = _pick(index.get('byPool', {}).get((side, nick), []))
        if player_id:
            source = 'pool'
    if not player_id:
        player_id = index.get('byAlias', {}).get(side, {}).get(nick)
        if player_id:
            source = 'alias'
    if not player_id:
        table = index.get('legacyEnemy' if side == 'enemy' else 'legacyOwn', {})
        player_id = table.get(nick)
        if player_id:
            source = 'legacy'
    if not player_id:
        return None
    player = index['players'].get(player_id)
    if not player or player.get('status') != 'active':
        return None
    label = player['name']
    if side == 'enemy' and player['teamName'] and not player['teamName'].startswith('待命名') \
            and not label.startswith(player['teamName'] + '.'):
        label = f"{player['teamName']}.{label}"
    return {**player, 'label': label, 'identitySource': source}
