"""删除已采集对局：bundle / 营地面板 / 两套 key 必须一起清掉。

项目组反馈：采集中删掉一局后，选手/战队/英雄等分析页仍有这一局。
原因是同一局在库里有两套身份——
  * 数据包 key：``channel-<id>``（对局列表、分析快照）
  * 营地 key：``camp:<gameSeq>``（营地面板、选手榜）
删除接口只按传入 key 清一边，营地详情 ``data/camp_details/<seq>.json``
也只在 ``camp:`` key 时删除；于是 bundle 删了，选手榜仍从面板里读得到这一局。
"""
import json
import os
import sys
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
TMP = ROOT / 'test-results' / f'camp-delete-{uuid.uuid4().hex}'
TMP.mkdir(parents=True, exist_ok=True)
os.environ['TRAINING_DB'] = str(TMP / 'training.sqlite3')
os.environ['ANALYSIS_MATCHES'] = str(TMP / 'matches')
os.environ['CAMP_DETAIL_DIR'] = str(TMP / 'camp_details')
os.environ['CAMP_SYNC_STATE'] = str(TMP / 'camp_sync_state.json')
os.environ['CAMP_CONFIG_FILE'] = str(TMP / 'camp_config.json')

from fastapi.testclient import TestClient

import server
import workspace_store
from server import app, db

MATCH_SCHEMA = 'kpl-match-data-v1'


class CampDeleteSyncTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        workspace_store.Workspace(server.DB_PATH).ensure_schema()
        cls.detailPatch = patch.object(server, '_camp_detail_path',
                                        lambda seq: TMP / 'camp_details' / f'{seq}.json')
        cls.detailPatch.start()
        cls.client = TestClient(app, base_url='http://localhost')

    @classmethod
    def tearDownClass(cls):
        cls.detailPatch.stop()

    def _bundle(self, key, seq):
        path = server.MATCHES_DIR / f'{key}.json'
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({
            'schema': MATCH_SCHEMA,
            'match': {
                'key': key,
                'campBp': {'gameSeq': seq},
                'officialReplay': {'id': f'camp-{seq}'},
            },
        }, ensure_ascii=False), encoding='utf-8')
        return path

    def _panel(self, seq):
        path = TMP / 'camp_details' / f'{seq}.json'
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({'data': {'head': {'acntCamp': 1}}}), encoding='utf-8')
        return path

    def _record(self, key):
        with db() as connection:
            connection.execute(
                'INSERT OR REPLACE INTO match_records (match_key, date, source, status) '
                'VALUES (?, ?, ?, ?)', (key, '2026-11-25', 'bundle', 'draft'))

    def _keys(self):
        with db() as connection:
            return {row[0] for row in connection.execute('SELECT match_key FROM match_records')}

    def test_bundle_key_deletes_camp_panel_and_camp_record(self):
        key, seq = 'channel-delete-test-1', '1700000001'
        bundle, panel = self._bundle(key, seq), self._panel(seq)
        self._record(key)
        self._record(f'camp:{seq}')

        response = self.client.post('/api/camp/delete-match', json={'matchKey': key})

        self.assertEqual(response.status_code, 200, response.text)
        self.assertFalse(bundle.exists(), '数据包必须删除')
        self.assertFalse(panel.exists(), '营地详情面板必须删除，否则选手榜仍会读到这一局')
        keys = self._keys()
        self.assertNotIn(key, keys)
        self.assertNotIn(f'camp:{seq}', keys)

    def test_camp_key_deletes_the_bundle_too(self):
        key, seq = 'channel-delete-test-2', '1700000002'
        bundle, panel = self._bundle(key, seq), self._panel(seq)
        self._record(f'camp:{seq}')

        response = self.client.post('/api/camp/delete-match', json={'matchKey': f'camp:{seq}'})

        self.assertEqual(response.status_code, 200, response.text)
        self.assertFalse(bundle.exists(), '按营地 key 删除也要清掉同一局的数据包')
        self.assertFalse(panel.exists())


    def test_deleting_last_game_dissolves_empty_series(self):
        """编组空壳：删掉编组里最后一局时，0 局的编组框要自动解散。

        以前删对局只清 training_series_games 的成员行，training_series 留下一个
        空壳，教练还得手动去删编组。
        """
        key_a, seq_a = 'channel-series-test-a', '1700000101'
        key_b, seq_b = 'channel-series-test-b', '1700000102'
        self._bundle(key_a, seq_a)
        self._panel(seq_a)
        self._bundle(key_b, seq_b)
        self._panel(seq_b)
        self._record(key_a)
        self._record(key_b)
        workspace = workspace_store.Workspace(server.DB_PATH)
        series = workspace.create_series(best_of=3, games=[key_a, key_b])
        series_id = series['id']

        # 删掉第一局：还剩 1 局，编组必须保留
        first = self.client.post('/api/camp/delete-match', json={'matchKey': key_a})
        self.assertEqual(first.status_code, 200, first.text)
        self.assertIsNotNone(workspace.get_series(series_id), '还有成员时不能解散编组')

        # 删掉最后一局：编组自动解散
        second = self.client.post('/api/camp/delete-match', json={'matchKey': key_b})
        self.assertEqual(second.status_code, 200, second.text)
        self.assertIn(series_id, second.json().get('dissolvedSeries') or [])
        self.assertIsNone(workspace.get_series(series_id), '0 局的编组框必须自动解散')


if __name__ == '__main__':
    unittest.main()
