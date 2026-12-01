/* 战队详情 · 03 阵容与风格（2026-11-28 赛训组反馈重做）
   ============================================================
   旧版只数频次（边野搭配条 / 核数环 / 五路堆叠），没有回答
   「这支队打什么阵容、什么风格」。本模块把后端已经在逐局返回的
   game.style（单核↔多核 / 打架↔运营 / 四象限）和
   sides.enemy.lineup（核 / 前排 / 控制 / 开团 / 保护 / 输出）真正用起来：
     结论卡 → 五路骨架 → 风格雷达 + 风格象限 → 边野热力矩阵 → 结构分布。
   纯计算 + 注入式渲染，不 import 任何模块，可被 Node 直接 import 做单测。
   口径：opponentWin === true 表示被分析队（页面里的「对手」）赢。
   ============================================================ */

const LANES = ['对抗路', '打野', '中路', '发育路', '游走'];
const EDGE_ROWS = ['战边', '坦边'];
const JUNGLE_COLS = ['刺野', '战野', '坦野'];
const UNLABELED = ['待分类', '未标注', '未知', ''];
const QUADRANTS = ['单核进攻', '多点进攻', '保核运营', '多线牵制'];
const SHORT_TYPE = {
  '战边': '战', '坦边': '坦', '刺野': '刺', '战野': '战', '坦野': '坦',
  '工具人': '工', '法刺': '法', '游射': '游', '呆射': '呆',
  '开团辅': '开', '保护辅': '保', '功能辅': '功',
};
const RADAR_AXES = [
  { key: 'cores', label: '核心', cap: 5, needCaps: false },
  { key: 'front', label: '前排', cap: 5, needCaps: true },
  { key: 'controls', label: '控制', cap: 5, needCaps: true },
  { key: 'engage', label: '开团', cap: 5, needCaps: true },
  { key: 'peel', label: '保护', cap: 5, needCaps: true },
  { key: 'damage', label: '输出', cap: 5, needCaps: true },
];

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const meanOf = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const normArch = (v) => (v === '法核' ? '法刺' : v);
const knownType = (v) => Boolean(v) && !UNLABELED.includes(v);
const picksOf = (game) => (game?.sides?.enemy?.picks || [])
  .map((pick) => ({ ...pick, archetype: normArch(pick.archetype) }));
const pickOfLane = (game, lane) => picksOf(game).find((pick) => pick.lane === lane) || null;
const lineupOf = (game) => game?.sides?.enemy?.lineup || null;
const isWin = (game) => game?.opponentWin === true;

function quadrantOf(x, y) {
  if (!finite(x) || !finite(y)) return null;
  if (x < 50) return y >= 50 ? '单核进攻' : '保核运营';
  return y >= 50 ? '多点进攻' : '多线牵制';
}

/* ── 纯分析 ───────────────────────────────────────────────────── */

export function buildCompStyle(games) {
  const all = Array.isArray(games) ? games.filter(Boolean) : [];
  const coverage = {
    total: all.length,
    withPicks: all.filter((game) => picksOf(game).length).length,
    withLineup: all.filter((game) => lineupOf(game)?.total).length,
    withStyle: all.filter((game) => finite(game?.style?.x) && finite(game?.style?.y)).length,
    capabilityKnown: all.filter((game) => (lineupOf(game)?.known || 0) > 0).length,
  };

  /* 1. 五路阵容模板：按五路类型签名聚合；缺路用 '－' 占位并标记完整度。 */
  const templateMap = new Map();
  for (const game of all) {
    const picks = picksOf(game);
    if (!picks.length) continue;
    const lanes = {};
    for (const lane of LANES) lanes[lane] = normArch(pickOfLane(game, lane)?.archetype) || '';
    const key = LANES.map((lane) => lanes[lane] || '－').join('|');
    const row = templateMap.get(key) || {
      key, lanes, short: LANES.map((lane) => SHORT_TYPE[lanes[lane]] || '·').join('·'),
      complete: LANES.every((lane) => knownType(lanes[lane])), games: 0, wins: 0, sampleGames: [],
    };
    row.games++;
    if (isWin(game)) row.wins++;
    row.sampleGames.push(game);
    templateMap.set(key, row);
  }
  const templates = [...templateMap.values()]
    .map((row) => ({
      ...row,
      winRate: row.games ? (row.wins / row.games) * 100 : null,
      share: coverage.withPicks ? (row.games / coverage.withPicks) * 100 : null,
    }))
    .sort((a, b) => Number(b.complete) - Number(a.complete)
      || b.games - a.games || String(a.key).localeCompare(String(b.key), 'zh'));
  const primary = templates.find((row) => row.complete && row.games > 0) || templates[0] || null;

  /* 2. 五路骨架：每路的主类型、类型占比、高频英雄。 */
  const skeleton = LANES.map((lane) => {
    const typed = all.filter((game) => knownType(pickOfLane(game, lane)?.archetype));
    const typeCount = new Map();
    const heroCount = new Map();
    for (const game of all) {
      const pick = picksOf(game).filter((row) => row.lane === lane)[0];
      if (!pick) continue;
      if (knownType(pick.archetype)) {
        const type = normArch(pick.archetype);
        const cell = typeCount.get(type) || { key: type, count: 0, games: [] };
        cell.count++;
        cell.games.push(game);
        typeCount.set(type, cell);
      }
      if (pick.name) heroCount.set(pick.name, (heroCount.get(pick.name) || 0) + 1);
    }
    const segments = [...typeCount.values()]
      .map((cell) => ({ ...cell, share: typed.length ? (cell.count / typed.length) * 100 : null }))
      .sort((a, b) => b.count - a.count || String(a.key).localeCompare(String(b.key), 'zh'));
    const topHeroes = [...heroCount.entries()]
      .map(([hero, count]) => ({ hero, count }))
      .sort((a, b) => b.count - a.count || String(a.hero).localeCompare(String(b.hero), 'zh'))
      .slice(0, 2);
    return { lane, total: typed.length, segments, topHeroes,
      dominant: segments[0]?.key || null, dominantShare: segments[0]?.share || null };
  });

  /* 3. 边野热力矩阵：行=对抗路类型，列=打野类型。 */
  const edgeMap = new Map();
  let edgeTotal = 0;
  for (const game of all) {
    const edge = pickOfLane(game, '对抗路')?.archetype;
    const jungle = pickOfLane(game, '打野')?.archetype;
    if (!knownType(edge) || !knownType(jungle)) continue;
    const key = `${edge}|${jungle}`;
    const cell = edgeMap.get(key) || { edge, jungle, games: 0, wins: 0, sampleGames: [] };
    cell.games++;
    if (isWin(game)) cell.wins++;
    cell.sampleGames.push(game);
    edgeMap.set(key, cell);
    edgeTotal++;
  }
  const edgeCells = [...edgeMap.values()].map((cell) => ({
    ...cell, winRate: (cell.wins / cell.games) * 100,
    share: edgeTotal ? (cell.games / edgeTotal) * 100 : null,
  }));
  const edgeMatrix = EDGE_ROWS.map((edge) => ({
    edge,
    cols: JUNGLE_COLS.map((jungle) => edgeCells.find((cell) => cell.edge === edge && cell.jungle === jungle) || null),
  }));
  const topEdge = edgeCells.slice().sort((a, b) => b.games - a.games || String(a.edge).localeCompare(String(b.edge), 'zh'))[0] || null;
  const secondEdge = edgeCells.slice().sort((a, b) => b.games - a.games || String(a.edge).localeCompare(String(b.edge), 'zh'))[1] || null;

  /* 4. 风格雷达：赢局 / 输局结构均值。能力维度只在有能力表的局计入。 */
  const radarGroups = { win: [], loss: [] };
  for (const game of all) {
    const lineup = lineupOf(game);
    if (!lineup) continue;
    if (isWin(game)) radarGroups.win.push(game);
    else if (game?.opponentWin === false) radarGroups.loss.push(game);
  }
  const axisMean = (list, axis) => meanOf(list.map((game) => {
    const lineup = lineupOf(game);
    if (!lineup || (axis.needCaps && !(lineup.known > 0))) return null;
    return finite(lineup[axis.key]) ? lineup[axis.key] : null;
  }).filter(finite));
  const radar = {
    axes: RADAR_AXES,
    winN: radarGroups.win.length, lossN: radarGroups.loss.length,
    win: RADAR_AXES.map((axis) => {
      const raw = axisMean(radarGroups.win, axis);
      return { key: axis.key, label: axis.label, raw, value: raw == null ? null : clamp01(raw / axis.cap) };
    }),
    loss: RADAR_AXES.map((axis) => {
      const raw = axisMean(radarGroups.loss, axis);
      return { key: axis.key, label: axis.label, raw, value: raw == null ? null : clamp01(raw / axis.cap) };
    }),
  };

  /* 5. 风格象限：直接消费逐局 game.style 的 x / y，缺值不拿 0 冒充。 */
  const points = [];
  const styleCounts = Object.fromEntries(QUADRANTS.map((name) => [name, 0]));
  const styleWins = Object.fromEntries(QUADRANTS.map((name) => [name, 0]));
  const fightRates = [], macroRates = [];
  all.forEach((game, index) => {
    const style = game?.style;
    if (!style || !finite(style.x) || !finite(style.y)) return;
    const quadrant = QUADRANTS.includes(style.quadrant) ? style.quadrant : quadrantOf(style.x, style.y);
    if (quadrant) {
      styleCounts[quadrant]++;
      if (isWin(game)) styleWins[quadrant]++;
    }
    if (finite(style.fightPerMin)) fightRates.push(style.fightPerMin);
    if (finite(style.macroPerMin)) macroRates.push(style.macroPerMin);
    points.push({ x: style.x, y: style.y, win: game.opponentWin === true ? true : game.opponentWin === false ? false : null,
      quadrant, index, game });
  });
  const styleTopName = QUADRANTS.slice().sort((a, b) => styleCounts[b] - styleCounts[a])[0];
  const quadrant = {
    points,
    counts: styleCounts,
    winRates: Object.fromEntries(QUADRANTS.map((name) => [name,
      styleCounts[name] ? (styleWins[name] / styleCounts[name]) * 100 : null])),
    top: styleCounts[styleTopName] ? {
      name: styleTopName, games: styleCounts[styleTopName],
      share: points.length ? (styleCounts[styleTopName] / points.length) * 100 : null,
    } : null,
    avgFight: meanOf(fightRates), avgMacro: meanOf(macroRates),
    missing: coverage.total - points.length,
  };

  /* 6. 兼容旧图：核数分布 + 五路类型明细。 */
  const cores = [1, 2, 3, 4, 5].map((core) => {
    const sampleGames = all.filter((game) => lineupOf(game)?.cores === core);
    return { key: `${core} 核`, core, count: sampleGames.length, games: sampleGames };
  }).filter((item) => item.count);
  const laneTypes = LANES.map((lane) => {
    const typed = all.filter((game) => knownType(pickOfLane(game, lane)?.archetype));
    return { lane, total: typed.length, segments: skeleton.find((row) => row.lane === lane).segments };
  });

  return { coverage, templates, primary, skeleton, edgeMatrix, edgeCells, edgeTotal,
    topEdge, secondEdge, radar, quadrant, cores, laneTypes, insights: buildInsights({ coverage, primary, quadrant, topEdge, secondEdge, edgeTotal, radar, all }) };
}

function buildInsights({ coverage, primary, quadrant, topEdge, secondEdge, edgeTotal, radar, all }) {
  const out = [];
  const pctText = (value) => (finite(value) ? `${value.toFixed(1)}%` : '—');
  if (!coverage.withPicks) {
    return [{ tone: 'quiet', text: '这批局没有可用的选人明细，阵容与风格都还不能下结论。' }];
  }
  /* 结论 1：主力阵容模板。 */
  if (primary && primary.games >= 3 && primary.share >= 30) {
    out.push({ tone: 'good', text: `${coverage.total} 局里 ${primary.games} 局（${pctText(primary.share)}）沿用「${primary.short}」五路骨架，对手胜率 ${pctText(primary.winRate)}，是当前最稳定的阵容模板。` });
  } else if (primary) {
    out.push({ tone: 'quiet', text: `五路骨架分散，TOP1 模板「${primary.short}」只占 ${pctText(primary.share)}（${primary.games}/${coverage.withPicks} 局），还没形成固定阵容，先看边野变体。` });
  }
  /* 结论 2：风格象限（用逐局 game.style，不自己造坐标）。 */
  if (quadrant.top) {
    const fight = finite(quadrant.avgFight) ? `每分钟击杀+助攻 ${quadrant.avgFight.toFixed(1)}` : '';
    const macro = finite(quadrant.avgMacro) ? `每分钟推塔+控龙 ${quadrant.avgMacro.toFixed(2)}` : '';
    const evidence = [fight, macro].filter(Boolean).join('，');
    const winCores = radar.win.find((axis) => axis.key === 'cores')?.raw;
    const lossCores = radar.loss.find((axis) => axis.key === 'cores')?.raw;
    const coreDiff = finite(winCores) && finite(lossCores)
      ? `；赢局平均 ${winCores.toFixed(1)} 核，输局 ${lossCores.toFixed(1)} 核` : '';
    out.push({ tone: 'style', text: `风格上「${quadrant.top.name}」占 ${pctText(quadrant.top.share)}（${quadrant.top.games}/${quadrant.points.length} 局）${coreDiff}${evidence ? `；${evidence}` : ''}。` });
  } else if (quadrant.missing === coverage.total) {
    out.push({ tone: 'quiet', text: '这批局没有可用的单局风格坐标（经济分配 / 打架运营），风格结论暂时空缺。' });
  }
  /* 结论 3：边野搭配。 */
  if (topEdge && edgeTotal) {
    const gap = secondEdge ? topEdge.winRate - secondEdge.winRate : null;
    const gapText = secondEdge && finite(gap)
      ? `；次高搭配「${secondEdge.edge}+${secondEdge.jungle}」${secondEdge.games} 局，对手胜率 ${pctText(secondEdge.winRate)}，相差 ${Math.abs(gap).toFixed(1)} 个百分点` : '';
    out.push({ tone: 'good', text: `边野以「${topEdge.edge}+${topEdge.jungle}」为主（${topEdge.games} 局 / ${pctText(topEdge.share)}，对手胜率 ${pctText(topEdge.winRate)}）${gapText}。` });
  }
  /* 结论 4：无前排局（描述性，不下因果结论）。 */
  const noFront = all.filter((game) => lineupOf(game)?.front === 0);
  if (noFront.length >= 2) {
    const wins = noFront.filter(isWin).length;
    out.push({ tone: 'warn', text: `无前排阵容 ${noFront.length} 局，对手胜率 ${pctText((wins / noFront.length) * 100)}，值得复盘。` });
  }
  return out.slice(0, 4);
}

/* ── SVG 图元（原生字符串，无依赖） ───────────────────────────── */

const svg = (w, h, inner, aria, esc) => `<svg class="tcs-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(aria)}">${inner}</svg>`;

function radarSvg(radar, h) {
  const { esc, fmt } = h;
  const size = 300, c = size / 2, r = 96;
  const n = radar.axes.length;
  const point = (index, ratio) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / n;
    return [c + Math.cos(angle) * r * ratio, c + Math.sin(angle) * r * ratio];
  };
  const polygon = (axisList) => {
    const valid = axisList.map((axis, index) => (axis.value == null ? null : point(index, axis.value))).filter(Boolean);
    if (valid.length < 3) return '';
    return `<polygon class="tcs-radar-poly" points="${valid.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}"/>`;
  };
  const rings = [0.25, 0.5, 0.75, 1].map((ratio) => `<polygon class="tcs-radar-grid" points="${radar.axes.map((_, index) => point(index, ratio).map((v) => v.toFixed(1)).join(',')).join(' ')}"/>`).join('');
  const spokes = radar.axes.map((_, index) => {
    const [x, y] = point(index, 1);
    return `<line class="tcs-radar-spoke" x1="${c}" y1="${c}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`;
  }).join('');
  const labels = radar.axes.map((axis, index) => {
    const [x, y] = point(index, 1.19);
    return `<text class="tcs-radar-label" x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" dominant-baseline="central">${esc(axis.label)}</text>`;
  }).join('');
  const dots = (axisList, cls) => axisList.map((axis, index) => {
    if (axis.value == null) return '';
    const [x, y] = point(index, axis.value);
    return `<circle class="${cls}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2"><title>${esc(`${axis.label} · ${axis.raw == null ? '—' : fmt(axis.raw, 1)}`)}</title></circle>`;
  }).join('');
  if (radar.winN + radar.lossN === 0) return '';
  return svg(size, size, `${rings}${spokes}
    <g class="tcs-radar-loss">${polygon(radar.loss)}${dots(radar.loss, 'tcs-radar-dot is-loss')}</g>
    <g class="tcs-radar-win">${polygon(radar.win)}${dots(radar.win, 'tcs-radar-dot is-win')}</g>
    ${labels}`, '赢局与输局的阵容结构雷达', esc);
}

function quadrantSvg(quadrant, h) {
  const { esc } = h;
  const w = 360, hh = 300, pad = 30;
  const left = pad, top = pad, right = w - pad, bottom = hh - pad;
  const px = (x) => left + (x / 100) * (right - left);
  const py = (y) => top + ((100 - y) / 100) * (bottom - top);
  const zones = [
    { name: '保核运营', x: left, y: (top + bottom) / 2, w: (right - left) / 2, h: (bottom - top) / 2, cls: 'is-macro' },
    { name: '单核进攻', x: left, y: top, w: (right - left) / 2, h: (bottom - top) / 2, cls: 'is-fight' },
    { name: '多线牵制', x: (left + right) / 2, y: (top + bottom) / 2, w: (right - left) / 2, h: (bottom - top) / 2, cls: 'is-macro' },
    { name: '多点进攻', x: (left + right) / 2, y: top, w: (right - left) / 2, h: (bottom - top) / 2, cls: 'is-fight' },
  ].map((zone) => `<rect class="tcs-quad-zone ${zone.cls}" x="${zone.x}" y="${zone.y}" width="${zone.w}" height="${zone.h}"/>
    <text class="tcs-quad-name" x="${zone.x + zone.w / 2}" y="${zone.y + 16}" text-anchor="middle">${esc(zone.name)}</text>`).join('');
  const axes = `<line class="tcs-quad-axis" x1="${(left + right) / 2}" y1="${top}" x2="${(left + right) / 2}" y2="${bottom}"/>
    <line class="tcs-quad-axis" x1="${left}" y1="${(top + bottom) / 2}" x2="${right}" y2="${(top + bottom) / 2}"/>`;
  const points = quadrant.points.map((point) => {
    /* 坐标完全相同的局做确定性微偏移，避免叠成一个点；偏移不影响象限归属。 */
    const shift = ((point.index % 7) - 3) * 1.6;
    const x = px(point.x) + shift, y = py(point.y) - shift;
    const cls = point.win === true ? 'is-win' : point.win === false ? 'is-loss' : 'is-unknown';
    return `<circle class="tcs-quad-dot ${cls}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5"><title>${esc(`${point.quadrant || '未分类'} · 经济 ${point.x.toFixed(0)} / 打架 ${point.y.toFixed(0)}${point.win == null ? '' : point.win ? ' · 赢' : ' · 输'}`)}</title></circle>`;
  }).join('');
  const cap = `<text class="tcs-quad-cap" x="${right}" y="${hh - 8}" text-anchor="end">多核 →</text>
    <text class="tcs-quad-cap" x="${left}" y="${hh - 8}">← 单核</text>
    <text class="tcs-quad-cap" x="${left - 8}" y="${top + 10}" text-anchor="end">进攻 ↑</text>`;
  return svg(w, hh, `${zones}${axes}${points}${cap}`, '单局风格象限散点：单核到多核、运营到进攻', esc);
}

/* ── 渲染 ─────────────────────────────────────────────────────── */

export function renderCompStyle(games, h) {
  const m = buildCompStyle(games);
  const { esc, fmt, pct, card, lack, gamesAttr, heroChip, dataTable, coreCard, laneTypeCard } = h;
  const p = (v) => pct(v);
  const attr = (list, title, lanes = []) => gamesAttr(list, title, lanes);
  if (!m.coverage.total) return card('阵容与风格', '', lack('当前筛选内没有对局。'));

  /* 结论卡 */
  const topName = m.quadrant.top?.name || '风格待补';
  const headline = `${m.primary ? m.primary.short : '阵容未成形'} · ${topName}`;
  const kpis = [
    { label: '主力阵容占比', value: p(m.primary?.share), note: m.primary ? `${m.primary.games}/${m.coverage.withPicks} 局` : '—' },
    { label: '该阵容对手胜率', value: p(m.primary?.winRate), note: m.primary ? m.primary.short : '—' },
    { label: '主导风格占比', value: p(m.quadrant.top?.share), note: m.quadrant.top ? `${m.quadrant.top.games}/${m.quadrant.points.length} 局` : '—' },
    { label: '选人明细覆盖', value: p(m.coverage.withPicks ? (m.coverage.withPicks / m.coverage.total) * 100 : null), note: `${m.coverage.withPicks}/${m.coverage.total} 局` },
  ].map((tile) => `<div class="tcs-kpi"><small>${esc(tile.label)}</small><b>${tile.value}</b><span>${esc(tile.note)}</span></div>`).join('');
  const insights = m.insights.map((item, index) => `<li class="tcs-insight is-${item.tone}"><i>${fmt(index + 1)}</i><span>${esc(item.text)}</span></li>`).join('');
  const verdict = `<section class="tcs-verdict" aria-label="阵容与风格结论">
    <header class="tcs-verdict-head"><div><span class="tcs-eyebrow">赛训结论 · 当前筛选</span><h3>${esc(headline)}</h3></div><span class="tcs-verdict-count">${fmt(m.coverage.total)} 局</span></header>
    <div class="tcs-kpis">${kpis}</div>
    ${insights ? `<ol class="tcs-insights">${insights}</ol>` : ''}
    <p class="tcs-method">口径：「对手胜率」即被分析队胜率；样本 ${fmt(m.coverage.total)} 局，选人明细 ${fmt(m.coverage.withPicks)} 局，风格坐标 ${fmt(m.quadrant.points.length)} 局。历史关联不是因果。</p>
  </section>`;

  /* 五路骨架 */
  const ribbon = m.skeleton.map((row) => {
    const laneIndex = LANES.indexOf(row.lane);
    const segments = row.segments.map((seg) => `<span class="tcs-ribbon-seg" style="width:${(seg.share || 0).toFixed(2)}%;--tcs-seg:var(--c-type-${seg.key})"><title>${esc(`${row.lane} · ${seg.key} · ${fmt(seg.count)} 局`)}</title></span>`).join('');
    const heroes = row.topHeroes.map((hero) => heroChip(hero.hero, hero.count, `${row.lane} · ${hero.hero} · ${fmt(hero.count)} 次`)).join('');
    return `<div class="tcs-ribbon-col"><header><i class="tp-lane-${laneIndex}"></i><b>${esc(row.lane)}</b><small>${fmt(row.total)} 局</small></header>
      <div class="tcs-ribbon-top"><b>${esc(row.dominant || '—')}</b><span>${p(row.dominantShare)}</span></div>
      <div class="tcs-ribbon-bar">${segments || '<i class="tcs-ribbon-empty"></i>'}</div>
      <div class="tcs-ribbon-heroes">${heroes || '<span class="tcs-quiet">—</span>'}</div></div>`;
  }).join('');
  const templateRows = m.templates.slice(0, 3).map((row, index) => {
    const gid = attr(row.sampleGames, `阵容模板 · ${row.short}`, LANES);
    const heroes = [...new Set(row.sampleGames.flatMap((game) => picksOf(game).map((pick) => pick.name).filter(Boolean)))]
      .slice(0, 5).map((hero) => heroChip(hero)).join('');
    return `<div class="tcs-tpl${gid ? ' is-drill' : ''}"${gid} title="${esc(`${row.short} · ${fmt(row.games)} 局 · 占比 ${p(row.share)} · 对手胜率 ${p(row.winRate)}`)}">
      <span class="tcs-tpl-rank">${fmt(index + 1)}</span>
      <span class="tcs-tpl-short">${esc(row.short)}${row.complete ? '' : '<em>缺路</em>'}</span>
      <span class="tcs-tpl-heroes">${heroes}</span>
      <span class="tcs-tpl-n"><b>${fmt(row.games)}</b><small>局 · ${p(row.share)}</small></span>
      <span class="tcs-tpl-win"><b>${p(row.winRate)}</b><small>对手胜率</small></span></div>`;
  }).join('');
  const skeletonCard = card('五路骨架 · 主力阵容', `${fmt(m.coverage.withPicks)}/${fmt(m.coverage.total)} 局有选人`, `
    <div class="tcs-ribbon">${ribbon}</div>
    ${templateRows ? `<div class="tcs-templates"><div class="tcs-templates-head"><span>阵容模板</span><span>常见英雄</span><span>出现</span><span>对手胜率</span></div>${templateRows}</div>` : lack('选人明细不足，无法归纳阵容模板。')}`,
    'tcs-card is-skeleton');

  /* 风格雷达 */
  const radarBody = m.radar.winN + m.radar.lossN
    ? `<div class="tcs-radar-wrap">${radarSvg(m.radar, h)}</div>
      <div class="tcs-radar-legend"><span class="is-win">赢局 ${fmt(m.radar.winN)}</span><span class="is-loss">输局 ${fmt(m.radar.lossN)}</span><em>六维按 5 人满配归一</em></div>
      ${dataTable(['维度', '赢局均值', '输局均值'], m.radar.axes.map((axis, index) => [
        esc(axis.label), esc(m.radar.win[index].raw == null ? '—' : fmt(m.radar.win[index].raw, 1)),
        esc(m.radar.loss[index].raw == null ? '—' : fmt(m.radar.loss[index].raw, 1)),
      ]), '能力维度只统计有能力表的局；控制/开团/保护/输出按 5 封顶。')}`
    : lack('这批局没有可用的阵容结构标注。');
  const radarCard = card('风格雷达 · 赢局 vs 输局', `${fmt(m.radar.winN)} 赢 / ${fmt(m.radar.lossN)} 输`, radarBody, 'tcs-card is-radar');

  /* 风格象限 */
  const quadrantBody = m.quadrant.points.length
    ? `<div class="tcs-quad-wrap">${quadrantSvg(m.quadrant, h)}</div>
      <div class="tcs-quad-legend"><span class="is-win">赢</span><span class="is-loss">输</span><em>每点 1 局 · ${fmt(m.quadrant.missing)} 局缺坐标</em></div>
      <div class="tcs-quad-dist">${QUADRANTS.map((name) => {
        const count = m.quadrant.counts[name];
        const winRate = m.quadrant.winRates[name];
        const gid = attr(m.quadrant.points.filter((point) => point.quadrant === name).map((point) => point.game), `风格 · ${name}`);
        return `<div class="tcs-quad-row${gid ? ' is-drill' : ''}"${gid}><span>${esc(name)}</span><i><b style="width:${m.quadrant.points.length ? (count / m.quadrant.points.length * 100).toFixed(1) : 0}%"></b></i><em>${fmt(count)} 局 · ${p(winRate)}</em></div>`;
      }).join('')}</div>`
    : lack('这批局没有可用的单局风格坐标（经济分配 / 打架运营）。');
  const quadrantCard = card('风格象限 · 单核↔多核 × 运营↔进攻', `${fmt(m.quadrant.points.length)}/${fmt(m.coverage.total)} 局有坐标`, quadrantBody, 'tcs-card is-quadrant');

  /* 边野热力矩阵 */
  const maxCell = Math.max(1, ...m.edgeCells.map((cell) => cell.games));
  const matrix = `<div class="tcs-matrix"><div class="tcs-matrix-corner">对抗路 \\ 打野</div>
    ${JUNGLE_COLS.map((jungle) => `<div class="tcs-matrix-col">${esc(jungle)}</div>`).join('')}
    ${m.edgeMatrix.map((row) => `<div class="tcs-matrix-row">${esc(row.edge)}</div>` + row.cols.map((cell) => {
      if (!cell) return '<div class="tcs-matrix-cell is-empty">—</div>';
      const gid = attr(cell.sampleGames, `${cell.edge} + ${cell.jungle}`, ['对抗路', '打野']);
      const strength = (cell.games / maxCell).toFixed(3);
      return `<div class="tcs-matrix-cell${gid ? ' is-drill' : ''}"${gid} style="--tcs-strength:${strength}" title="${esc(`${cell.edge}+${cell.jungle} · ${fmt(cell.games)} 局 · 占比 ${p(cell.share)} · 对手胜率 ${p(cell.winRate)}`)}">
        <b>${fmt(cell.games)}</b><small>${p(cell.winRate)}</small></div>`;
    }).join('')).join('')}</div>
    <p class="tcs-matrix-note">底色深浅＝局数，角标＝对手胜率；点格子看具体对局。共 ${fmt(m.edgeTotal)} 局边野类型可判。</p>`;
  const matrixCard = card('边野热力矩阵 · 前排与切入', `${fmt(m.edgeTotal)} 局`, m.edgeTotal ? matrix : lack('对抗路 / 打野的类型还没标注。'), 'tcs-card is-matrix');

  /* 结构分布：保留原核数环图与五路堆叠条（含下钻）。 */
  const structure = `<div class="tcs-structure">${coreCard(games)}${laneTypeCard(games)}</div>`;

  return `${verdict}${skeletonCard}<div class="tcs-grid">${radarCard}${quadrantCard}${matrixCard}${structure}</div>`;
}
