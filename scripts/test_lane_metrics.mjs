import assert from 'node:assert/strict';
import {
  VIEW_DEFAULTS, LANES, METRIC_CATALOG, viewMetricsOf, catalogOf,
  resolveValue, formatValue, gradeOf, metricPickerHtml, metricAvailable,
  metricRuleText, ruleLaneKey,
} from '../v3/public/modules/lane-metrics.js';

assert.equal(LANES.length, 6, '六个评分主体都要有');
for (const lane of LANES) {
  assert.ok(Array.isArray(VIEW_DEFAULTS[lane.key]) && VIEW_DEFAULTS[lane.key].length > 0, `${lane.key} 要有默认指标`);
}
assert.ok(VIEW_DEFAULTS['游走'].includes('assistsPerGame'), '游走默认含场均助攻');
assert.ok(VIEW_DEFAULTS['发育路'].includes('killsPerGame'), '发育路默认含场均击杀');
for (const key of ['cutC', 'csPassRate', 'dragonRate', 'neutralControlRate']) {
  const def = METRIC_CATALOG.find((m) => m.key === key);
  assert.ok(def && def.available === false && def.reason, `${key} 要按能力开放并说明原因`);
  assert.ok(!Object.values(VIEW_DEFAULTS).some((list) => list.includes(key)), `${key} 不能进默认清单`);
}
assert.equal(METRIC_CATALOG.find((m) => m.key === 'enemyJungleGoldAvg').available, undefined,
  '对方野怪经济已有数据来源，不再整体置灰');
assert.equal(ruleLaneKey('打野'), '打野·野核', '单局打野配置落到有效规则主体');
assert.equal(metricAvailable({ capability: 'replayKills' }, '打野', { replayKills: true }), true);
assert.equal(metricAvailable({ capability: 'replayKills' }, '打野', {}), false);
assert.equal(metricAvailable({ capability: 'csStandards' }, '中路', {}), true);
assert.equal(metricAvailable({ capability: 'csStandards' }, '游走', {}), false);

const doc = { revision: 3, subjects: {}, viewMetrics: { '中路': ['kda', 'gpm'] } };
assert.deepEqual(viewMetricsOf(doc, '中路'), ['kda', 'gpm'], '保存的自定义清单优先');
assert.deepEqual(viewMetricsOf(doc, '游走'), VIEW_DEFAULTS['游走'], '没有保存时用赛训组默认');

const ruleDoc = { subjects: { '中路': { kda: { key: 'kda', label: 'KDA', unit: '', direction: 'up', thresholds: [6, 4, 2], active: true } } } };
const defs = catalogOf(ruleDoc);
assert.ok(defs.some((m) => m.label === 'KDA' && m.key === 'kda'), '目录能复用规则字段');
assert.ok(defs.some((m) => m.key === 'cutC' && m.available === false), '不可用指标仍在目录里');

assert.equal(resolveValue('kda', { kills: 6, deaths: 2, assists: 6 }), 6);
assert.equal(resolveValue('deathsPerGame', { deaths: 10, games: 5 }), 2);
assert.equal(resolveValue('killsPerGame', { kills: 15, games: 5 }), 3);
assert.equal(resolveValue('assistsPerGame', { assists: 20, games: 5 }), 4);
assert.equal(resolveValue('gpm', { gold: 12000, minutes: 20 }), 600);
assert.equal(resolveValue('winRate', { result: 'win' }), 100);
assert.equal(resolveValue('winRate', { result: 'loss' }), 0);
assert.equal(resolveValue('hdpm', { heroDamage: 40000, minutes: 20 }), 2000);
assert.equal(resolveValue('takenPerDeath', { taken: 90000, deaths: 3 }), 30000);
assert.equal(resolveValue('controlPerGame', { ctrlTime: 150, games: 5 }), 30);
assert.equal(resolveValue('cutC', {}, { killInfo: { cutC: 2, kills: 4 } }), 50);
assert.equal(resolveValue('csPassRate', { csPassed: 7, csValid: 10 }), 70);
assert.equal(resolveValue('enemyJungleGoldAvg', { foes: [{ lane: '打野', jungleGold: 8000 }, { lane: '中路', jungleGold: 999 }] }), 8000);
assert.equal(resolveValue('neutralControlRate', {}), null, '暂无数据的指标返回 null');
assert.equal(formatValue('takenShare', null), '暂无数据');
assert.match(formatValue('takenShare', 28.42), /28\.4%/);
assert.match(formatValue('cutC', 50), /50\.0%/);

assert.deepEqual(gradeOf('kda', 5, ruleDoc, '中路'), { level: 'good', label: '优秀' });
assert.deepEqual(gradeOf('kda', 5, ruleDoc, '游走'), { level: 'na', label: '规则未配置' }, '没有对应规则时明确显示规则状态');
const controlDoc = { subjects: { '游走': { control_time: { key: 'control_time', label: '控制时长', unit: '秒', direction: 'up', thresholds: [30, 20, 12], active: true } } } };
assert.deepEqual(gradeOf('controlPerGame', 25, controlDoc, '游走'), { level: 'good', label: '优秀' }, '场均控制时长复用控制时长规则');
assert.match(metricRuleText('controlPerGame', controlDoc, '游走'), /复用控制时长/);
assert.match(metricRuleText('kda', ruleDoc, '游走'), /规则未配置/);

const html = metricPickerHtml({ lane: '中路', selected: VIEW_DEFAULTS['中路'], defs, ruleDoc, id: 'test-lm' });
assert.match(html, /data-lm-toggle/);
assert.match(html, /data-lm-option="kda" checked/);
assert.match(html, /data-lm-option="cutC"[^>]*disabled/, '无回放时切 C 率不可勾选');
assert.match(html, /暂无空间资源控制数据|待明确分子\/分母/, '置灰指标要说明原因');
assert.match(html, /class="lm-rule"/, '每个指标都显示规则状态');
assert.match(html, /data-lm-reset/);
assert.match(html, /data-lm-done/);

console.log('lane metrics: all assertions passed');
