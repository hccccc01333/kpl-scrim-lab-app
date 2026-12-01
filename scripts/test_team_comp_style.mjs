/** 03 阵容与风格内核回归：node scripts/test_team_comp_style.mjs */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { buildCompStyle, renderCompStyle } from '../v3/public/team-comp-style.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pick = (name, lane, archetype) => ({ name, lane, archetype, icon: '' });
const makeGame = ({ win = true, archetypes, cores = 3, front = 1, style = null, known = 5 } = {}) => {
  const defaults = {
    '对抗路': ['吕布', '战边'], '打野': ['赵云', '战野'], '中路': ['小乔', '法刺'],
    '发育路': ['马可波罗', '游射'], '游走': ['张飞', '保护辅'],
  };
  const picks = Object.entries({ ...defaults, ...(archetypes || {}) })
    .map(([lane, [name, arch]]) => pick(name, lane, arch));
  return {
    opponentWin: win, day: '11-20', bo: 5,
    sides: { enemy: { picks, lineup: { cores, front, controls: 4, engage: 2, peel: 1, damage: 5, known, total: 5 } } },
    style: style === null
      ? { x: 62, y: 58, quadrant: '多点进攻', fightPerMin: 3.2, macroPerMin: 1.1 }
      : style,
  };
};

/* 1. 五路模板：同骨架聚合，胜率按 opponentWin === true（被分析队赢）。 */
const standard = makeGame({ win: true });
const games = [
  standard,
  makeGame({ win: false }),
  makeGame({ archetypes: { '对抗路': ['廉颇', '坦边'], '打野': ['项羽', '坦野'] }, win: true }),
];
const m = buildCompStyle(games);
assert.equal(m.coverage.total, 3);
assert.equal(m.coverage.withPicks, 3);
assert.equal(m.coverage.withLineup, 3);
assert.equal(m.coverage.withStyle, 3);
assert.equal(m.templates.length, 2);
assert.equal(m.primary.short, '战·战·法·游·保');
assert.equal(m.primary.games, 2);
assert.equal(m.primary.wins, 1);
assert.equal(m.primary.winRate, 50);
assert.ok(Math.abs(m.primary.share - (2 / 3) * 100) < 1e-9);
assert.ok(Math.abs(m.templates.reduce((sum, row) => sum + row.share, 0) - 100) < 1e-9);

/* 2. 边野矩阵：有效局数守恒，胜率口径正确。 */
assert.equal(m.edgeTotal, 3);
const edgeTotal = m.edgeCells.reduce((sum, cell) => sum + cell.games, 0);
assert.equal(edgeTotal, m.edgeTotal);
assert.equal(m.topEdge.edge, '战边');
assert.equal(m.topEdge.jungle, '战野');
assert.equal(m.topEdge.winRate, 50);

/* 3. 雷达：六轴归一落在 [0,1]，能力维度缺表时剔除。 */
assert.equal(m.radar.axes.length, 6);
assert.equal(m.radar.winN, 2);
assert.equal(m.radar.lossN, 1);
for (const row of [...m.radar.win, ...m.radar.loss]) {
  assert.ok(Number.isFinite(row.value), `${row.label} 归一值必须有限`);
  assert.ok(row.value >= 0 && row.value <= 1, `${row.label} 归一值越界：${row.value}`);
}
const missingCaps = buildCompStyle([makeGame({ known: 0 }), makeGame({ known: 0 })]);
assert.ok(missingCaps.radar.win.every((row) => row.key === 'cores' ? Number.isFinite(row.value) : row.value === null));

/* 4. 风格象限：只消费 game.style 的 x/y，缺坐标不拿 0 冒充。 */
const partial = buildCompStyle([
  makeGame({ style: { x: 30, y: 70, quadrant: '单核进攻' } }),
  makeGame({ style: {} }),
]);
assert.equal(partial.quadrant.points.length, 1);
assert.equal(partial.quadrant.missing, 1);
assert.equal(partial.quadrant.counts['单核进攻'], 1);
assert.equal(partial.quadrant.top.name, '单核进攻');
assert.equal(partial.quadrant.top.share, 100);

/* 5. 空数据 / 全缺标注：安全空结果，没有 NaN。 */
const empty = buildCompStyle([]);
assert.equal(empty.coverage.total, 0);
assert.equal(empty.templates.length, 0);
assert.equal(empty.insights.length, 1);
assert.equal(buildCompStyle([{}]).quadrant.points.length, 0);

/* 6. 样本不足时不写绝对化结论。 */
const thin = buildCompStyle([makeGame({ win: true })]);
assert.equal(thin.primary.share, 100);
assert.ok(thin.insights.every((item) => !item.text.includes('最稳定')), '单局不应下「最稳定」结论');

/* 7. 渲染契约：结论 / 雷达 / 象限 / 矩阵 / 结构全部落地，且无 undefined / NaN。 */
const esc = (v) => String(v).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const fmt = (v, digits = 0) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : '—');
const pct = (v) => (typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(1)}%` : '—');
const h = {
  esc, fmt, pct,
  card: (title, meta, body, cls = '') => `<article class="tp-card ${cls}"><header>${title}</header>${body}</article>`,
  lack: (note) => `<p class="tp-lack">证据不足 · ${note}</p>`,
  gamesAttr: (list, title) => (list?.length ? ` data-tp-games="${esc(title)}"` : ''),
  heroChip: (hero, count, title) => `<a title="${esc(title || hero)}">${hero}</a>`,
  dataTable: (_headers, rows) => `<table>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</table>`,
  coreCard: () => '<article class="tp-card">核数</article>',
  laneTypeCard: () => '<article class="tp-card">五路类型</article>',
};
const html = renderCompStyle(games, h);
for (const needle of ['tcs-verdict', 'tcs-kpis', 'tcs-insights', 'tcs-ribbon', 'tcs-templates',
  'tcs-radar-wrap', 'tcs-quad-wrap', 'tcs-matrix', 'tcs-structure', 'data-tp-games']) {
  assert.ok(html.includes(needle), `渲染缺少 ${needle}`);
}
assert.ok(html.includes('多点进攻'));
assert.ok(!html.includes('undefined'), 'HTML 不应出现 undefined');
assert.ok(!html.includes('NaN'), 'HTML 不应出现 NaN');

/* 8. 接线契约：03 页签调用新渲染器，CSS 以未分层方式导入。 */
const dossier = readFileSync(resolve(root, 'v3/public/team-dossier.js'), 'utf8');
assert.match(dossier, /import \{ renderCompStyle \} from '\.\/team-comp-style\.js/);
assert.match(dossier, /section03[\s\S]{0,320}renderCompStyle\(games/);
const cssImport = readFileSync(resolve(root, 'v3/public/interface.css'), 'utf8');
assert.match(cssImport, /@import url\("\.\/team-comp-style\.css\?v=[^"]+"\);/);

console.log('team-comp-style: all checks passed');
