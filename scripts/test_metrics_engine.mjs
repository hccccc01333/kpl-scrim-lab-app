import assert from 'node:assert/strict';
import { createMetricsEngine } from '../v3/public/modules/metrics-engine.js';

const rules = {
  saved: true,
  subjects: {
    '发育路': {
      gpm: { key: 'gpm', label: '分均经济', unit: '金/分', direction: 'up', source: 'player', thresholds: [700, 600, 500], active: true },
      cs: { key: 'cs', label: '补兵数', unit: '个', direction: 'up', source: 'player', thresholds: [130, 110, 90], active: true,
        minuteStandard: { '18': '96', '20': '108', '25': '120' } },
      control_time: { key: 'control_time', label: '控制时长', unit: '秒', direction: 'up', source: 'tile', thresholds: [30, 20, 12], active: true },
    },
  },
};
rules.defaults = rules;
const board = {
  identity: { members: [{ id: 'pa', name: 'A', label: 'A', camp_user_id: '账号A' }] },
  players: [{ name: '账号A', memberId: 'pa', side: 'own', lane: '发育路', games: 2 }],
  games: [], opponents: [],
};
const rows = [
  { gameId: 'g1', day: '2026-11-01', hero: '后羿', lane: '发育路', result: 'win', gold: 12000, damage: 30000,
    taken: 90000, deaths: 3, kills: 6, assists: 4, minutes: 20, ctrlTime: 30, cs: 100,
    enemyJungleGoldAvg: 8000, gpm: 600, dpm: 1500, dtpm: 4500 },
  { gameId: 'g2', day: '2026-11-02', hero: '鲁班七号', lane: '发育路', result: 'loss', gold: 15000, damage: 36000,
    taken: 100000, deaths: 4, kills: 7, assists: 5, minutes: 25, ctrlTime: 40, cs: 120,
    enemyJungleGoldAvg: 9000, gpm: 600, dpm: 1440, dtpm: 4000 },
];
const payloads = [
  ['/api/v3/grade-rules', rules],
  ['/api/v3/players-board', board],
  ['/api/studio/workspace/competitions', { competitions: [] }],
  ['/api/v3/kpl/lane-baseline', { lanes: {} }],
  ['/api/metadata/icons', { heroTypes: {} }],
  ['/api/v3/player-detail?player=%E8%B4%A6%E5%8F%B7A', { rows }],
];
const fetchImpl = async (input) => {
  const url = String(input);
  const hit = payloads.find(([suffix]) => url.endsWith(suffix));
  if (!hit) throw new Error(`unexpected fetch: ${url}`);
  return { ok: true, status: 200, json: async () => structuredClone(hit[1]) };
};

const engine = createMetricsEngine({ apiBase: '/v3', fetchImpl });
await engine.loadSources();
const [subject] = engine.listSubjects({ source: 'own', lane: '发育路' });
assert.equal(subject.name, 'A');
const result = await engine.buildComparison({ subjects: [subject], metricKey: 'gpm', lane: '发育路' });
const valueOf = (key) => result.coreTable.find((row) => row.key === key)?.cells[0]?.value;
assert.equal(valueOf('gpm'), 600, '分均经济按总量÷总分钟');
assert.ok(Math.abs(valueOf('takenPerDeath') - 190000 / 7) < 1e-6, '每死承伤按总承伤÷总死亡');
assert.equal(valueOf('controlPerGame'), 35, '场均控制时长按总局数平均');
assert.equal(valueOf('deathsPerGame'), 3.5, '场均死亡按总局数平均');
assert.equal(valueOf('csPassRate'), 50, '补刀达标率按分钟标准汇总');
assert.equal(valueOf('enemyJungleGoldAvg'), 8500, '对方野怪经济按有效局平均');
assert.equal(result.coreTable.filter((row) => row.key === 'gpm').length, 1, '规则字段与补充字段不能重复');

console.log('metrics engine: all assertions passed');
