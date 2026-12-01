/* 选手对比：白色阅读面，A 蓝 / B 红。
   保留原指标与计分方向；解释有效/缺失/持平项，筛选不足时显示真实空态。
   比较对象、分区与草稿状态按各自生命周期保存，图表读数按需展开。
   数据来自 players-board 与赛训组共享评级规则。 */

import { glyph } from './ui-icons.js';
import {
  DEFAULT_API_BASE, viewMetricsOf, catalogOf, resolveValue, formatValue,
  gradeOf, gradeHtml, metricPickerHtml, bindPicker, metricRuleText,
} from './modules/lane-metrics.js?v=20261129metrics2';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const es = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const n0 = (v) => isNum(v) ? Math.round(v).toLocaleString('zh-CN') : '—';
const n1 = (v) => isNum(v) ? v.toFixed(1) : '—';
const pc = (v) => isNum(v) ? `${v.toFixed(1)}%` : '—';
const sg = (v) => { const r = Math.round(isNum(v) ? v : 0) || 0; return (r < 0 ? '−' : '+') + Math.abs(r).toLocaleString('zh-CN'); };
const sg1 = (v) => { if (!isNum(v)) return '—'; const r = Math.round(v * 10) / 10; return (r < 0 ? '−' : '+') + Math.abs(r).toFixed(1); };
const tip = (t) => `data-pc-tip="${es(t)}" tabindex="0"`;
const resWord = (r) => r === 'win' ? '胜' : r === 'loss' ? '负' : '—';
const heroListOf = (p) => (p.heroes || []).filter((x) => (x.games || 0) > 0)
  .slice().sort((x, y) => (y.games || 0) - (x.games || 0));
const ratingStats = (p) => {
  const recent = (p.recent || []).slice();
  const chrono = recent.slice().reverse();
  const ratings = chrono.map((r) => r.rating).filter(isNum);
  const sorted = ratings.slice().sort((x, y) => x - y);
  const med = sorted.length
    ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2)
    : null;
  const mean = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null;
  const sd = ratings.length > 1 ? Math.sqrt(ratings.reduce((a, b) => a + (b - mean) ** 2, 0) / ratings.length) : null;
  return { recent, chrono, ratings, min: sorted.length ? sorted[0] : null, max: sorted.length ? sorted[sorted.length - 1] : null, med, mean, sd };
};
const windowMean = (values) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

export function buildHeroPoolConclusion(a, b) {
  const la = heroListOf(a), lb = heroListOf(b);
  const mapA = new Map(la.map((x) => [x.hero, x])), mapB = new Map(lb.map((x) => [x.hero, x]));
  const both = [...mapA.keys()].filter((hero) => mapB.has(hero));
  const onlyA = [...mapA.keys()].filter((hero) => !mapB.has(hero));
  const onlyB = [...mapB.keys()].filter((hero) => !mapA.has(hero));
  const union = new Set([...mapA.keys(), ...mapB.keys()]).size;
  const gamesA = la.reduce((sum, x) => sum + (x.games || 0), 0);
  const gamesB = lb.reduce((sum, x) => sum + (x.games || 0), 0);
  const shareA = gamesA ? (la[0]?.games || 0) / gamesA * 100 : null;
  const shareB = gamesB ? (lb[0]?.games || 0) / gamesB * 100 : null;
  const overlapRate = union ? both.length / union * 100 : null;
  const enough = Math.min(gamesA, gamesB) >= 3 && la.length > 0 && lb.length > 0;
  let headline = '主要英雄结构存在差异';
  let advice = '结合逐局对手与阵容复盘，确认这些英雄是常规选择还是情境选择。';
  if (!enough) {
    headline = '主要英雄样本不足，暂不下池深结论';
    advice = '先补齐有效出场，再判断英雄池深度与替代关系；当前只描述主要英雄结构。';
  } else if (!both.length) {
    headline = '当前主要英雄清单没有重合';
    advice = '优先核对双方英雄标签与位置口径，再评估是否存在同位置替代或竞争。';
  } else if ((overlapRate || 0) >= 50) {
    headline = '主要英雄重合较高，需明确选择优先级';
    advice = '对重合英雄按对手阵容、分路和胜负样本分层复盘，避免只看总使用次数。';
  } else if (Math.max(shareA || 0, shareB || 0) >= 50) {
    headline = '主要英雄使用集中，需补充替代方案';
    advice = '围绕第一英雄安排至少一个可替代选项，并用相同对手样本验证效果。';
  } else {
    headline = '主要英雄结构较分散，重合有限';
    advice = '保留现有英雄选择，重点验证非重合英雄在相同对手条件下的表现。';
  }
  return {
    headline, advice, enough, both: both.length, onlyA: onlyA.length, onlyB: onlyB.length,
    overlapRate, shareA, shareB, gamesA, gamesB, heroesA: la.length, heroesB: lb.length,
    scope: '主要英雄 Top 6',
  };
}

export function buildTrendConclusion(a, b) {
  const sa = ratingStats(a), sb = ratingStats(b);
  const recentA = windowMean(sa.ratings.slice(-3)), recentB = windowMean(sb.ratings.slice(-3));
  const priorA = windowMean(sa.ratings.slice(-6, -3)), priorB = windowMean(sb.ratings.slice(-6, -3));
  const deltaA = recentA !== null && priorA !== null ? recentA - priorA : null;
  const deltaB = recentB !== null && priorB !== null ? recentB - priorB : null;
  const lastA = sa.ratings.length ? sa.ratings.at(-1) : null;
  const lastB = sb.ratings.length ? sb.ratings.at(-1) : null;
  const enough = sa.ratings.length >= 6 && sb.ratings.length >= 6;
  let headline = '近期评分走势可作观察，尚不足以判断稳定状态';
  let advice = '继续积累逐局评分，并结合对局来源检查评分变化是否来自对手强度或阵容差异。';
  if (!enough) {
    headline = '有效评分样本不足，暂不做趋势判断';
    advice = '当前只报告最近一局和样本数；至少补齐双方各 6 局后再做近 3 局与前 3 局比较。';
  } else if ((deltaA || 0) >= 0.5 && (deltaB || 0) <= -0.5) {
    headline = `${a.name} 近期评分上行，${b.name} 回落`;
    advice = '分别复盘双方近 3 局的共同失误与关键回合，不把评分变化直接归因于单一操作。';
  } else if ((deltaB || 0) >= 0.5 && (deltaA || 0) <= -0.5) {
    headline = `${b.name} 近期评分上行，${a.name} 回落`;
    advice = '分别复盘双方近 3 局的共同失误与关键回合，不把评分变化直接归因于单一操作。';
  } else if (Math.abs(deltaA || 0) < 0.5 && Math.abs(deltaB || 0) < 0.5) {
    headline = '双方近 3 局评分与前 3 局基本持平';
    advice = '把注意力转到逐局英雄、对手和胜负样本，寻找均值背后不同的比赛过程。';
  }
  return { headline, advice, enough, samplesA: sa.ratings.length, samplesB: sb.ratings.length,
    recentA, recentB, priorA, priorB, deltaA, deltaB, lastA, lastB, scope: '最近 12 局 · 近 3 局 vs 前 3 局' };
}

const DIMS = [
  ['kda', 'KDA'], ['gpm', '分均经济'], ['dpm', '分均输出'],
  ['participation', '参团率'], ['damageShare', '输出占比'], ['takenShare', '承伤占比'],
];

export function createPlayerCompare({ esc = es, portrait = () => '' } = {}) {
  const state = { board: null, lane: '', nameA: '', nameB: '', source: 'own', team: '', step: '01', rules: null };
  let rulesLoading = false;
  let rulesStatus = 'idle', rulesError = '';
  let notice = '', noticeTone = 'info';
  let renderCache = {};
  const chartModels = new Map();
  try {
    const saved = JSON.parse(sessionStorage.getItem('pc-view-v1') || '{}');
    for (const key of ['source', 'team', 'lane', 'nameA', 'nameB', 'step']) {
      if (typeof saved[key] === 'string') state[key] = saved[key];
    }
    if (!['own', 'team'].includes(state.source)) state.source = 'own';
  } catch { /* 存储不可用时仍可正常比较。 */ }
  const persistView = () => {
    try { sessionStorage.setItem('pc-view-v1', JSON.stringify(Object.fromEntries(
      ['source', 'team', 'lane', 'nameA', 'nameB', 'step'].map((key) => [key, state[key]])))); } catch {}
  };
  const ruleLane = (a, b) => {
    const lane = String((a && a.lane) || (b && b.lane) || '');
    return lane.startsWith('打野') ? '打野·野核' : lane;
  };
  async function ensureRules(force = false) {
    if (rulesLoading || (!force && rulesStatus !== 'idle')) return;
    rulesLoading = true;
    rulesStatus = 'loading'; rulesError = '';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(`${DEFAULT_API_BASE}/api/v3/grade-rules`, {
        headers: { Accept: 'application/json' }, cache: 'no-store', signal: controller.signal,
      });
      if (!response.ok) throw new Error(`规则读取失败（${response.status}）`);
      state.rules = await response.json();
      rulesStatus = 'ready';
    } catch (error) {
      rulesStatus = 'error';
      rulesError = error.name === 'AbortError' ? '规则读取超时' : '暂时无法读取评级规则';
    } finally { clearTimeout(timer); rulesLoading = false; rerender(); }
  }

  /* 全站口径：分析页只显示选手ID，不显示营地游戏名。
     游戏名 → 选手ID 的映射只在「匹配与编组」维护，board 里带 memberId 的
     一律换成选手主数据上的名字；原游戏名留在 gameName 供追溯。 */
  const members = () => {
    const identity = state.board && state.board.identity || {};
    return [...(identity.members || []), ...(identity.allMembers || [])];
  };
  const idOf = (p) => {
    const list = members();
    if (p.memberId) {
      const owner = list.find((m) => m.id === p.memberId);
      if (owner) return owner;
    }
    const raw = String(p.name || '');
    return list.find((m) => m.camp_user_id === raw
      || (Array.isArray(m.aliases) && m.aliases.includes(raw))
      || m.name === raw || m.label === raw) || null;
  };
  const rawAll = () => {
    if (renderCache.raw) return renderCache.raw;
    const byId = new Map();
    for (const p of (state.board && state.board.players) || []) {
      if ((p.games || 0) < 1) continue;
      const owner = idOf(p);
      if (!owner) continue; /* 还没建选手ID的营地号不进分析页，先去匹配与编组建档 */
      const name = owner.label || owner.name || p.name;
      const previous = byId.get(name);
      if (!previous || (p.games || 0) > (previous.games || 0)) {
        byId.set(name, {...p, gameName: p.name, name, bound: true});
      }
    }
    return renderCache.raw = [...byId.values()];
  };
  /* 对比数据源只保留两条真实路径：自家选手 / 指定战队选手。
     战队模式直接列该队已绑定选手，不再把“本队对该队的切片”伪装成战队名单。 */
  const all = () => {
    if (renderCache.all) return renderCache.all;
    const base = rawAll();
    if (state.source === 'team') {
      return renderCache.all = base.filter((p) => p.side === 'enemy'
        && String(p.teamName || '') === String(state.team || ''));
    }
    return renderCache.all = base.filter((p) => p.side === 'own');
  };
  const sourceBar = () => `<label class="hc-filter"><span>数据源</span><select data-pc-source aria-label="对比数据源">
      <option value="own"${state.source === 'own' ? ' selected' : ''}>自家</option>
      <option value="team"${state.source === 'team' ? ' selected' : ''}>战队选手</option></select></label>
    ${state.source === 'team' ? `<label class="hc-filter"><span>战队</span><select data-pc-team aria-label="选择战队">
      ${((state.board && state.board.opponents) || []).map((o) => `<option value="${esc(o.name)}"${state.team === o.name ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</select></label>` : ''}`;
  const pool = () => {
    if (renderCache.pool) return renderCache.pool;
    const base = all();
    const narrow = base.filter((p) => !state.lane || p.lane === state.lane);
    return renderCache.pool = narrow;
  };
  const find = (n) => pool().find((p) => p.name === n);
  const pctOf = (p, key) => (p && p.percent && isNum(p.percent[key]) ? p.percent[key] : null);

  /* ── 派生量 ─────────────────────────────────────────────────── */
  function statOf(p) { return ratingStats(p); }

  /* 把「分位」翻成教练组看得懂的「同位置第几 / 共几人」。 */
  function rankOf(p, key) {
    if (!isNum(p && p[key])) return null;
    const peers = all().filter((x) => x.lane === p.lane && isNum(x[key]));
    if (peers.length < 2) return null;
    const ahead = peers.filter((x) => x[key] > p[key]).length;
    return { rank: ahead + 1, total: peers.length };
  }
  function rankSummary(p) {
    const rs = DIMS.map(([k]) => rankOf(p, k)).filter(Boolean);
    if (!rs.length) return null;
    return {
      rank: rs.reduce((s, x) => s + x.rank, 0) / rs.length,
      total: rs.reduce((s, x) => s + x.total, 0) / rs.length,
    };
  }

  /* 同分路指标一律读赛训组共享配置；规则还没到时先用内置默认清单。 */
  function metricsFor(a, b) {
    const keys = viewMetricsOf(state.rules, ruleLane(a, b));
    const defs = catalogOf(state.rules);
    return keys.map((key) => defs.find((m) => m.key === key)).filter(Boolean);
  }

  /* ── 通用零件 ───────────────────────────────────────────────── */
  function shell(id, panes) {
    const body = panes.map(([label, html], i) => `<section class="hcv-pane${i ? ' is-b' : ''}"><div class="hcv-pane-cap"><span class="hcv-pane-no">${es(id)}</span>${es(label)}</div>${html}</section>`).join('');
    return `<div class="hcv" data-pc-viz="${id}"><div class="hcv-stage">${body}<div class="pcv-tip" hidden></div></div></div>`;
  }
  const view = (big, body) => `<div class="hcv-view"><div class="hcv-hero">${big}</div><div class="hcv-body">${body}</div></div>`;
  const big = (v, label, cls = '') => `<div class="hcv-figure ${cls}"><b>${es(v)}</b><span>${es(label)}</span></div>`;

  function card(id, name, title, chart) {
    return `<article class="hc-card" id="pc-analysis-${id}">
      <div class="hc-card-head">
        <div class="hc-card-heading">${glyph('compare', { label: '选手对比', size: 18 })}<span class="hc-card-no">${id}</span><div>
          <span class="hc-card-name">${es(name)}</span>
          <h3 class="hc-card-title">${title}</h3>
        </div></div>
      </div>
      <div class="hc-card-canvas">${chart}</div>
    </article>`;
  }

  function conclusionBlock(kind, model) {
    const evidence = kind === 'hero'
      ? `主要英雄 Top 6：重合 ${model.both} 个，${model.onlyA} / ${model.onlyB} 个独占；第一英雄占比 ${pc(model.shareA)} / ${pc(model.shareB)}；样本 ${model.gamesA} / ${model.gamesB} 局。`
      : `有效评分 ${model.samplesA} / ${model.samplesB} 局；近 3 局均分 ${n1(model.recentA)} / ${n1(model.recentB)}，前 3 局 ${n1(model.priorA)} / ${n1(model.priorB)}；变化 ${sg1(model.deltaA)} / ${sg1(model.deltaB)}。`;
    return `<section class="pc-conclusion" data-pc-conclusion="${kind}" aria-labelledby="pc-conclusion-${kind}">
      <div class="pc-conclusion-head"><h4 id="pc-conclusion-${kind}">专业结论</h4><span>${esc(model.scope)}</span></div>
      <p class="pc-conclusion-claim">${esc(model.headline)}</p>
      <p class="pc-conclusion-evidence">${esc(evidence)}</p>
      <p class="pc-conclusion-advice"><b>训练建议：</b>${esc(model.advice)}</p>
    </section>`;
  }

  /* ── 01 位置指标对位：去掉细横条，数字放大、赢家就地高亮 ───────── */
  function analysis01(a, b) {
    const mets = metricsFor(a, b);
    const lane = ruleLane(a, b);
    let ungraded = 0;
    const reading = (key, value, grade) => {
      if (value === null) return '<span class="ui-value-missing" title="当前样本没有此项读数">—<span class="pc-sr-only">暂无数据</span></span>';
      if (grade.level === 'na') ungraded += 1;
      const formatted = formatValue(key, value);
      const parts = formatted.match(/^([+−-]?[\d,.]+)(.*)$/);
      const valueHtml = parts ? `<span class="pc-value-number">${esc(parts[1])}</span><small class="pc-value-unit">${esc(parts[2])}</small>` : esc(formatted);
      return `${valueHtml}${gradeHtml(grade)}`;
    };
    const readings = mets.map((m) => ({ m,
      va: resolveValue(m.key, a, { ruleDoc: state.rules, lane, games: a.games }),
      vb: resolveValue(m.key, b, { ruleDoc: state.rules, lane, games: b.games }),
    })).sort((x, y) => Number(x.va === null || x.vb === null) - Number(y.va === null || y.vb === null));
    const rows = readings.map(({ m, va, vb }) => {
      const ok = va !== null && vb !== null;
      const better = m.direction === 'down' ? (x, y) => x < y : (x, y) => x > y;
      const win = ok ? (better(va, vb) ? 'a' : better(vb, va) ? 'b' : '') : '';
      const showA = reading(m.key, va, gradeOf(m.key, va, state.rules, lane));
      const showB = reading(m.key, vb, gradeOf(m.key, vb, state.rules, lane));
      return `<tr class="pc-vs-row ${win}" data-pc-metric="${esc(m.key)}" ${tip(`${m.label} · ${a.name} ${formatValue(m.key, va)} / ${b.name} ${formatValue(m.key, vb)} · ${metricRuleText(m.key, state.rules, lane)}`)}>
        <th scope="row" class="pc-vs-key">${esc(m.label)}</th>
        <td><b class="pc-vs-val a${win === 'a' ? ' is-win' : ''}">${showA}${win === 'a' ? '<i>领先</i>' : ''}</b></td>
        <td><b class="pc-vs-val b${win === 'b' ? ' is-win' : ''}">${showB}${win === 'b' ? '<i>领先</i>' : ''}</b></td>
      </tr>`;
    }).join('') || '<tr><td colspan="3">当前分路没有选择对比指标，点上方「自定义指标」勾选。</td></tr>';
    const head = `<tr class="pc-vs-head"><th scope="col">本位置指标</th><th scope="col" class="a">${esc(a.name)}</th><th scope="col" class="b">${esc(b.name)}</th></tr>`;
    const label = mets.length > 4 ? `${esc(a.lane || '位置')}看这些指标` : '按位置挑的指标';
    return `<div class="pc-metric-reading"><div class="pc-metric-tools"><p class="pc-metric-note">${mets.length} 项指标${ungraded ? ' · 未设阈值的读数仅展示原值' : ' · 按方向标注领先项'}</p>
      ${metricPickerHtml({ lane, displayLane: a.lane || lane || '全部分路', selected: viewMetricsOf(state.rules, lane),
        defs: catalogOf(state.rules), ruleDoc: state.rules, id: 'pc-lm' })}</div>
      <div class="pc-metric-scroll" tabindex="0" role="region" aria-label="${label}">
      <table class="pc-vs-table"><thead>${head}</thead><tbody>${rows}</tbody></table></div></div>`;
  }

  /* ── 02 位置排名：雷达保留，分位全部翻成「第几 / 共几人」 ─────── */
  function radar(a, b) {
    const size = 320, cx = size / 2, cy = size / 2 + 4, R = size / 2 - 54;
    const n = DIMS.length;
    const pt = (i, r) => {
      const ang = -Math.PI / 2 + i * 2 * Math.PI / n;
      return [cx + Math.cos(ang) * r, cy + Math.sin(ang) * r];
    };
    const ring = (k) => `<polygon class="pc-rad-ring${Math.abs(k - 0.5) < 1e-6 ? ' is-mid' : ''}" points="${DIMS.map((_, i) => pt(i, R * k).map((v) => v.toFixed(1)).join(',')).join(' ')}"/>`;
    const spokes = DIMS.map((_, i) => { const [x, y] = pt(i, R); return `<line class="pc-rad-spoke" x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`; }).join('');
    const labels = DIMS.map(([key, label], i) => {
      const [x, y] = pt(i, R + 26);
      return `<text class="pc-rad-label" x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle">${esc(label)}</text>`;
    }).join('');
    const series = [{ p: a, cls: 'a' }, { p: b, cls: 'b' }];
    const poly = series.map((s) => {
      const vals = DIMS.map(([key]) => clamp(pctOf(s.p, key) ?? 0, 0, 100));
      return `<polygon class="pc-rad-area ${s.cls}" points="${vals.map((v, i) => pt(i, R * v / 100).map((x) => x.toFixed(1)).join(',')).join(' ')}"/>`;
    }).join('');
    const dots = series.map((s) => DIMS.map(([key, label], i) => {
      const v = pctOf(s.p, key);
      if (!isNum(v)) return '';
      const [x, y] = pt(i, R * clamp(v, 0, 100) / 100);
      const rk = rankOf(s.p, key);
      const rankText = rk ? `同位置第 ${rk.rank} / ${rk.total}` : '排名样本不足';
      return `<circle class="pc-rad-dot ${s.cls}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.8" ${tip(`${s.p.name} · ${label} · ${rankText}`)}></circle>`;
    }).join('')).join('');
    return `<svg class="pc-rad-svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="同位置排名雷达">
      ${[0.25, 0.5, 0.75, 1].map(ring).join('')}${spokes}${poly}${dots}${labels}
    </svg>`;
  }

  function analysis02(a, b) {
    const ra = rankSummary(a), rb = rankSummary(b);
    const avg = ra && rb ? `第 ${n0(ra.rank)} / 第 ${n0(rb.rank)}` : '—';
    const A = view(big(avg, `同位置平均排名 · ${a.name} / ${b.name}`, ra && rb && ra.rank < rb.rank ? 'red' : 'blue'),
      `<div class="pc-rad-wrap">${radar(a, b)}<div class="pc-legend"><span><i class="a"></i>${esc(a.name)}</span><span><i class="b"></i>${esc(b.name)}</span></div></div>`);

    const rows = DIMS.map(([key, label]) => {
      const rka = rankOf(a, key), rkb = rankOf(b, key);
      const pos = (r) => r && r.total > 1 ? clamp((r.rank - 1) / (r.total - 1) * 100, 0, 100) : 50;
      const win = rka && rkb ? (rka.rank < rkb.rank ? 'a' : rkb.rank < rka.rank ? 'b' : '') : '';
      return `<div class="pc-ladder-row ${win}" ${tip(`${label} · ${a.name} 同位置第 ${rka ? rka.rank : '—'} / ${rka ? rka.total : '—'} 人 · ${b.name} 第 ${rkb ? rkb.rank : '—'} / ${rkb ? rkb.total : '—'} 人`)}>
        <span class="pc-ladder-label">${esc(label)}</span>
        <i class="pc-ladder"><em></em>
          ${rka ? `<b class="a" style="left:${pos(rka).toFixed(1)}%"></b>` : ''}
          ${rkb ? `<b class="b" style="left:${pos(rkb).toFixed(1)}%"></b>` : ''}
        </i>
        <b class="pc-ladder-val a">${rka ? `第${n0(rka.rank)}` : '—'}</b>
        <b class="pc-ladder-val b">${rkb ? `第${n0(rkb.rank)}` : '—'}</b>
      </div>`;
    }).join('');
    const better = ra && rb ? (ra.rank < rb.rank ? a.name : rb.rank < ra.rank ? b.name : '两人持平') : '样本不足';
    const B = view(big(esc(better), '同位置平均排名更靠前的一方', 'blue'),
      `<div class="pc-ladders"><div class="pc-ladder-head"><span></span><span>同位置排名：越靠左越强</span><span>${esc(a.name)}</span><span>${esc(b.name)}</span></div>${rows}</div>`);
    return shell('02', [['位置排名雷达', A], ['位置排名刻度', B]]);
  }

  /* ── 03 英雄池：重合 + 集中度 ───────────────────────────────── */
  function analysis03(a, b) {
    const listOf = (p) => (p.heroes || []).filter((x) => (x.games || 0) > 0).slice().sort((x, y) => (y.games || 0) - (x.games || 0));
    const la = listOf(a), lb = listOf(b);
    const mapA = new Map(la.map((x) => [x.hero, x]));
    const mapB = new Map(lb.map((x) => [x.hero, x]));
    const both = [...mapA.keys()].filter((h) => mapB.has(h));
    const onlyA = [...mapA.keys()].filter((h) => !mapB.has(h));
    const onlyB = [...mapB.keys()].filter((h) => !mapA.has(h));
    const chip = (h, games) => `<span class="pc-chip">${portrait(h)}<b>${esc(h)}</b><em>${n0(games)} 局</em></span>`;
    const gamesOf = (h, source) => (source.get(h) || {}).games || 0;
    const col = (title, heroes, cls, source) => `<div class="pc-pool-col ${cls}"><b>${esc(title)}</b>
      ${heroes.length ? heroes.slice(0, 6).map((h) => chip(h, gamesOf(h, source))).join('') : `<div class="pc-pool-zero"><b>0</b><span>个英雄</span></div>`}
    </div>`;
    const A = view(big(`${both.length}`, `两人都用过的英雄（${a.name} ${la.length} 个 / ${b.name} ${lb.length} 个）`, 'red'),
      `<div class="pc-pool">${col('仅 ' + a.name, onlyA, 'only-a', mapA)}${col('两人都用', both, 'is-both', mapA)}${col('仅 ' + b.name, onlyB, 'only-b', mapB)}</div>`);

    const topShare = (p, list) => list.length ? (list[0].games || 0) / list.reduce((s, x) => s + (x.games || 0), 0) * 100 : null;
    const sa = topShare(a, la), sb = topShare(b, lb);
    const concCol = (p, list, cls) => `<div class="pc-conc-col ${cls}"><b>${esc(p.name)}<small>${n0(list.reduce((s, x) => s + (x.games || 0), 0))} 人次</small></b>
      ${list.length ? list.slice(0, 6).map((x) => {
        const share = (x.games || 0) / list.reduce((s, y) => s + (y.games || 0), 0) * 100;
        return `<div class="pc-conc-row">${portrait(x.hero)}<span>${esc(x.hero)}</span><i class="pc-conc"><em class="${cls === 'a' ? 'a' : 'b'}" style="width:${share.toFixed(1)}%"></em></i><b>${share.toFixed(1)}%</b></div>`;
      }).join('') : '<div class="pc-pool-empty">没有出场英雄</div>'}</div>`;
    const B = view(big(`${sa !== null ? sa.toFixed(1) : '—'}% / ${sb !== null ? sb.toFixed(1) : '—'}%`, `第一英雄占自己出场比重 · ${a.name} / ${b.name}`, 'blue'),
      `<div class="pc-conc-grid">${concCol(a, la, 'a')}${concCol(b, lb, 'b')}</div>`);
    return `${shell('03', [['英雄重合', A], ['英雄集中度', B]])}${conclusionBlock('hero', buildHeroPoolConclusion(a, b))}`;
  }

  /* ── 04 状态走势：按局，不再按天 ─────────────────────────────── */
  function lineSvg(series, opts) {
    const W = 720, H = 216, padL = 38, padR = 16, padT = 14, padB = 26;
    const values = series.flatMap((s) => s.pts.map((p) => p.y)).filter(isNum);
    if (!values.length) return '<div class="pc-empty">还没有逐局评分。</div>';
    const lo = Math.floor(Math.min(...values) - 1);
    const hi = Math.ceil(Math.max(...values) + 1);
    const maxLen = Math.max(1, ...series.map((s) => s.pts.length));
    const X = (i) => padL + (maxLen === 1 ? (W - padL - padR) / 2 : i / (maxLen - 1) * (W - padL - padR));
    const Y = (v) => padT + (1 - (v - lo) / Math.max(0.001, hi - lo)) * (H - padT - padB);
    const grid = [0, 0.25, 0.5, 0.75, 1].map((k) => {
      const y = padT + k * (H - padT - padB);
      const v = hi - k * (hi - lo);
      return `<line class="pc-line-grid" x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"/>
        <text class="pc-line-tick" x="${padL - 8}" y="${(y + 3.4).toFixed(1)}" text-anchor="end">${v.toFixed(1)}</text>`;
    }).join('');
    const paths = series.map((s) => {
      const pts = s.pts.filter((p) => isNum(p.y));
      if (!pts.length) return '';
      const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(s.pts.indexOf(p)).toFixed(1)} ${Y(p.y).toFixed(1)}`).join(' ');
      const dots = pts.map((p) => `<circle class="pc-line-dot ${s.cls}" cx="${X(s.pts.indexOf(p)).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="3.4" role="img" aria-label="${esc(p.tip)}" ${tip(p.tip)}></circle>`).join('');
      return `<path class="pc-line-path ${s.cls}" d="${d}" fill="none"/>${dots}`;
    }).join('');
    const xLabels = (opts && opts.xLabels) || [];
    const labels = xLabels.slice(0, maxLen).map((t, i) =>
      `<text class="pc-line-tick" x="${X(i).toFixed(1)}" y="${H - 6}" text-anchor="middle">${esc(t)}</text>`).join('');
    chartModels.set(opts?.key || 'scores', series);
    return `<svg class="pc-line-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="按局评分走势">${grid}${paths}${labels}</svg>
      <details class="pc-chart-values" data-pc-chart-key="${esc(opts?.key || 'scores')}" data-pc-chart-values><summary>查看逐局读数与对局来源</summary><div class="ui-data-scroll" tabindex="0" role="region" aria-label="逐局评分明细"></div></details>`;
  }

  function analysis04(a, b) {
    const sources = new Map((state.board.games || []).map((game) => [String(game.id), game.match]));
    const sa = statOf(a), sb = statOf(b);
    const serA = { cls: 'a', pts: sa.chrono.slice(-12).map((r) => ({ y: r.rating, key: sources.get(String(r.gameId)) || '', tip: `${a.name} · 第${sa.chrono.indexOf(r) + 1}局 · ${r.hero || ''} · 评分 ${n1(r.rating)} · ${resWord(r.result)}` })) };
    const serB = { cls: 'b', pts: sb.chrono.slice(-12).map((r) => ({ y: r.rating, key: sources.get(String(r.gameId)) || '', tip: `${b.name} · 第${sb.chrono.indexOf(r) + 1}局 · ${r.hero || ''} · 评分 ${n1(r.rating)} · ${resWord(r.result)}` })) };
    const lastA = sa.chrono.length ? sa.chrono[sa.chrono.length - 1].rating : null;
    const lastB = sb.chrono.length ? sb.chrono[sb.chrono.length - 1].rating : null;
    const A = view(big(`${n1(lastA)} / ${n1(lastB)}`, `最近一局评分 · ${a.name} / ${b.name}`, (lastA || 0) >= (lastB || 0) ? 'red' : 'blue'),
      `${lineSvg([serA, serB], { key: 'recent' })}<div class="pc-legend"><span><i class="a"></i>${esc(a.name)} 最近 12 局</span><span><i class="b"></i>${esc(b.name)} 最近 12 局</span></div>`);

    const roll = (vals, w) => vals.map((_, i) => {
      const s = vals.slice(Math.max(0, i - w + 1), i + 1);
      return s.reduce((x, y) => x + y, 0) / s.length;
    });
    const rA = roll(sa.ratings, 3), rB = roll(sb.ratings, 3);
    const trend = (p, st, series, cls) => ({
      cls,
      pts: series.map((y, i) => ({ y, tip: `${p.name} · 第${i + 1}局 · 3 局滚动评分 ${n1(y)}` })),
    });
    const B = view(big(`${sa.ratings.length} / ${sb.ratings.length}`, `有效评分局数 · ${a.name} / ${b.name}`, 'blue'),
      rA.length || rB.length
        ? `${lineSvg([trend(a, sa, rA, 'a'), trend(b, sb, rB, 'b')], { key: 'rolling' })}<div class="pc-legend"><span><i class="a"></i>${esc(a.name)} 按局走势</span><span><i class="b"></i>${esc(b.name)} 按局走势</span><span>3 局滚动，抹掉单局偶然</span></div>`
        : '<div class="pc-empty">还没有足够的逐局评分。</div>');
    return `${shell('04', [['逐局评分', A], ['按局走势', B]])}${conclusionBlock('trend', buildTrendConclusion(a, b))}`;
  }

  /* ── 页面 ───────────────────────────────────────────────────── */
  const NAMES = [
    ['01', '位置指标'], ['02', '位置排名'], ['03', '英雄池'],
    ['04', '状态走势'],
  ];

  function initKeys() {
    if (pool().length < 2) return;
    const list = pool().slice().sort((x, y) => (y.games || 0) - (x.games || 0) || (y.score || 0) - (x.score || 0));
    const solid = list.filter((p) => (p.games || 0) >= 2);
    const pick = solid.length >= 2 ? solid : list;
    if (!find(state.nameA)) state.nameA = (pick[0] || {}).name || '';
    const a = find(state.nameA);
    const sameLane = a ? pick.filter((p) => p.name !== a.name && p.lane === a.lane) : [];
    if (!find(state.nameB) || state.nameB === state.nameA) {
      state.nameB = (sameLane[0] || pick.find((p) => p.name !== state.nameA) || list.find((p) => p.name !== state.nameA) || {}).name || state.nameA;
    }
  }

  function controls(a, b) {
    const count = pool().length;
    return `<details class="pc-controls" data-pc-filters${globalThis.matchMedia?.('(min-width: 621px)').matches !== false ? ' open' : ''}>
      <summary>${esc(state.source === 'team' ? state.team || '战队选手' : '自家')} · ${esc(state.lane || '全部位置')} · ${count} 名选手 <span>修改筛选</span></summary>
      <search class="hc-controlbar" aria-label="选手对比筛选"><div class="hc-controlbar-filters">
        ${sourceBar()}
        <label class="hc-filter"><span>对路</span><select data-pc-lane aria-label="对路"><option value="">全部位置</option>${['对抗路', '打野', '中路', '发育路', '游走'].map((lane) => `<option value="${esc(lane)}"${state.lane === lane ? ' selected' : ''}>${esc(lane)}</option>`).join('')}</select></label>
        <button type="button" class="control pc-refresh" data-action="refresh">${glyph('refresh', { size: 18 })} 刷新数据</button>
      </div></search>
    </details>`;
  }
  function notices() {
    return `<div class="pc-notices" role="status" aria-live="polite">
      ${rulesStatus === 'error' ? `<p class="ui-inline-status is-error">${esc(rulesError)}，原始读数仍可查看。<button type="button" class="control" data-pc-rules-retry>重试读取规则</button></p>` : ''}
      ${notice ? `<p class="ui-inline-status${noticeTone === 'error' ? ' is-error' : ''}">${esc(notice)}</p>` : ''}
    </div>`;
  }
  const pageHead = () => `<header class="pc-page-head"><div><h1>选手对比</h1><p>对照位置指标、英雄池与近期状态。</p></div><span class="hc-hero-scope">当前 ${n0(pool().length)} / 历史 ${n0(all().length)} 名</span></header>`;

  function render(value) {
    renderCache = {};
    if (value) {
      state.board = value;
      if (state.step !== '01' && typeof requestAnimationFrame === 'function') requestAnimationFrame(() => {
        document.getElementById(`pc-analysis-${state.step}`)?.scrollIntoView({ behavior: 'auto', block: 'start' });
      });
    }
    if (!state.board) return `<div class="page"><div class="loading">${glyph('players', { size: 18 })} 正在汇总选手面板…</div></div>`;
    if (rulesStatus === 'idle') ensureRules();
    initKeys();
    const a = find(state.nameA), b = find(state.nameB);
    if (!a || !b || a === b) {
      const why = state.source === 'team'
        ? `「${state.team || '当前战队'}」还没有可对比的已绑定选手，请先完成选手ID绑定或更换战队。`
        : '当前筛选下不足两名选手，放宽对路再看。';
      return `<div class="page hc-page pc-page">${pageHead()}${controls(a, b)}${notices()}
        <div class="pc-results"><div class="empty"><b>${esc(why)}</b>
        <p>当前范围 ${n0(pool().length)} 名选手，至少需要两名选手才能比较。</p>
        ${state.lane ? '<button type="button" class="control" data-pc-clear-filter>清除对路筛选</button>' : ''}</div></div></div>`;
    }
    const sa = statOf(a), sb = statOf(b);
    const mets = metricsFor(a, b);
    const scoreLane = ruleLane(a, b);
    const leads = mets.reduce((acc, m) => {
      const va = resolveValue(m.key, a, { ruleDoc: state.rules, lane: scoreLane, games: a.games });
      const vb = resolveValue(m.key, b, { ruleDoc: state.rules, lane: scoreLane, games: b.games });
      if (va === null || vb === null) { acc.missing += 1; return acc; }
      acc.comparable += 1;
      if (va === vb) { acc.tied += 1; return acc; }
      const aWins = m.direction === 'down' ? va < vb : va > vb;
      acc[aWins ? 'a' : 'b'] += 1;
      return acc;
    }, { a: 0, b: 0, comparable: 0, missing: 0, tied: 0 });
    const leadA = leads.a, leadB = leads.b;
    const ra = rankSummary(a), rb = rankSummary(b);
    const overlap = (() => {
      const ma = new Set((a.heroes || []).filter((x) => (x.games || 0) > 0).map((x) => x.hero));
      return (b.heroes || []).filter((x) => (x.games || 0) > 0 && ma.has(x.hero)).length;
    })();

    const cards = [
      card('01', '位置指标', `${esc(a.lane || '本位置')} · 逐项读数`, analysis01(a, b)),
      card('02', '位置排名', ra && rb ? `同位置平均排名 <em>第 ${n0(ra.rank)}</em> 对 <em>第 ${n0(rb.rank)}</em>` : '同位置排名样本不足', analysis02(a, b)),
      card('03', '英雄池', `两人重合 <em>${overlap}</em> 个英雄；集中度见右栏`, analysis03(a, b)),
      card('04', '状态走势', `最近一局 <em>${n1(sa.chrono.length ? sa.chrono[sa.chrono.length - 1].rating : null)}</em> 对 <em>${n1(sb.chrono.length ? sb.chrono[sb.chrono.length - 1].rating : null)}</em>`, analysis04(a, b)),
    ].join('');

    return `<div class="page hc-page pc-page">
      ${pageHead()}${controls(a, b)}${notices()}
      <div class="pc-results">
      ${head(a, b, leadA, leadB, leads)}
      <nav class="hc-index pc-steps" aria-label="分析步骤">${NAMES.map(([id, name]) => `<button type="button" data-pc-jump="${id}"${state.step === id ? ' aria-current="location"' : ''}><i aria-hidden="true">${id}</i>${esc(name)}</button>`).join('')}</nav>
      <section class="hc-cards">${cards}</section>
      <p class="hc-source">选手一律按选手ID显示：营地游戏名通过「匹配与编组」的绑定反查，还没建ID的账号不进对比页；同一个ID的多个号合并取场次最多的一份。数据来源：王者营地十人面板与逐局结算；数据源＝${{own: '自家', team: `战队选手 ${state.team || ''}`}[state.source] || '自家'}；同位置排名只在本位置内比较。</p></div>
    </div>`;
  }

  /* ── 浅白红蓝对决头 ─────────────────────────────────────────── */
  function head(a, b, leadA, leadB, counts) {
    const opts = (value) => {
      const groups = (list, label) => {
        const rows = list.slice().sort((x, y) => (y.games || 0) - (x.games || 0) || (y.score || 0) - (x.score || 0))
          .map((x) => `<option value="${esc(x.name)}"${x.name === value ? ' selected' : ''}>${esc(x.name)} · ${esc(x.lane || '位置未知')} · ${n0(x.games)} 局</option>`).join('');
        return rows ? `<optgroup label="${label}">${rows}</optgroup>` : '';
      };
      const cur = pool().find((p) => p.name === value);
      const list = pool().slice();
      if (cur) list.sort((x, y) => (x.lane === cur.lane ? -1 : 0) - (y.lane === cur.lane ? -1 : 0) || (y.games || 0) - (x.games || 0));
      const rows = list.map((x) => `<option value="${esc(x.name)}"${x.name === value ? ' selected' : ''}>${esc(x.name)} · ${esc(x.lane || '位置未知')} · ${n0(x.games)} 局</option>`).join('');
      return rows;
    };
    const sameLane = a.lane && a.lane === b.lane;
    const mono = (name, cls) => `<span class="pc-mono player-avatar ${cls}" aria-hidden="true">${esc(String(name || '?').trim().slice(0, 1) || '?')}</span>`;
    const side = (p, cls, which) => `<div class="hc-duel-side ${cls}">
      <div class="hc-duel-id">${mono(p.name, cls)}<div><span>${cls === 'a' ? '蓝方' : '红方'} · 选手 ${which}</span><b>${esc(p.name)}</b><small>${esc(p.lane || '位置未知')} · ${n0(p.games)} 局 · 胜率 ${pc(p.winRate)}</small></div></div>
      <div class="hc-duel-num"><b>${n1(p.score)}</b><span>表现分</span></div>
      <select data-pc-select="${which === 'A' ? 'a' : 'b'}" aria-label="选手 ${which}">${opts(p.name)}</select>
    </div>`;
    const claim = `<b class="pc-score" data-pc-score-a="${leadA}" data-pc-score-b="${leadB}"><span class="a">${leadA}</span><i aria-hidden="true">:</i><span class="b">${leadB}</span></b>`;
    const fact = sameLane
      ? `同为${esc(a.lane)}，第 2 张卡的名次可直接横着读；换人时同位置选手排在前面。`
      : `${esc(a.name)} 是${esc(a.lane || '未知位置')}，${esc(b.name)} 是${esc(b.lane || '未知位置')}；不同位置只比原始值，名次各按各的位置算。`;
    const winner = leadA === leadB ? '' : leadA > leadB ? 'a' : 'b';
    return `<section class="hc-hero pc-hero${sameLane ? '' : ' is-cross-lane'}" aria-label="双方选手对比">
      <div class="hc-duel">
        ${side(a, 'a', 'A')}
        <div class="hc-vs ${winner}"><span class="hc-vs-tag">领先项数</span>${claim}<small>${sameLane ? '同位置' : '跨位置逐项对照'}</small></div>
        ${side(b, 'b', 'B')}
      </div>
      <details class="pc-context" data-pc-context>
        <summary data-pc-comparable="${counts.comparable}" data-pc-missing="${counts.missing}" data-pc-tied="${counts.tied}">配置 ${metricsFor(a, b).length} 项 · 可比 ${counts.comparable} · 缺失 ${counts.missing} · 持平 ${counts.tied}<span>${sameLane ? '同位置' : '跨位置'}</span></summary>
        <p class="hc-fact pc-score-rule">${fact} 领先项数按指标方向计分，缺失与持平不计入双方领先项数，不代表综合实力评级。</p>
      </details>
    </section>`;
  }

  /* ── 交互 ───────────────────────────────────────────────────── */
  function rerender() {
    const page = document.querySelector('.pc-page');
    if (!page) return;
    persistView();
    const focused = page.contains(document.activeElement) ? document.activeElement : null;
    const token = focused && [...focused.attributes].find((attr) => /^(data-pc-|data-lm-)/.test(attr.name));
    const open = new Map([...page.querySelectorAll('details')].map((el) => [el.dataset.pcChartKey || el.className, el.open]));
    const holder = document.createElement('template'); holder.innerHTML = render(null);
    const next = holder.content.firstElementChild;
    for (const selector of ['.pc-page-head', '.pc-controls', '.pc-notices', '.pc-results']) {
      const before = page.querySelector(selector), after = next?.querySelector(selector);
      if (selector === '.pc-page-head' && before?.textContent === after?.textContent) continue;
      if (before && after && (selector === '.pc-results' || before.outerHTML !== after.outerHTML)) before.replaceWith(after);
    }
    page.querySelectorAll('details').forEach((el) => { const key = el.dataset.pcChartKey || el.className; if (open.has(key)) el.open = open.get(key); });
    if (token) requestAnimationFrame(() => {
      page.querySelector(`[${token.name}="${CSS.escape(token.value)}"]`)?.focus({ preventScroll: true });
    });
  }
  let tipOwner = null, pinnedTip = false;
  function hideTip() {
    document.getElementById('pc-readout')?.remove();
    tipOwner?.removeAttribute('aria-describedby'); tipOwner = null; pinnedTip = false;
  }
  function showTip(target, event) {
    const page = target.closest('.pc-page');
    if (!page) return;
    if (tipOwner !== target) { hideTip(); tipOwner = target; }
    let box = document.getElementById('pc-readout');
    if (!box) { box = document.createElement('div'); box.id = 'pc-readout'; box.className = 'ui-chart-readout'; box.setAttribute('role', 'tooltip'); page.append(box); }
    box.textContent = target.dataset.pcTip || '';
    target.setAttribute('aria-describedby', box.id);
    const rect = target.getBoundingClientRect();
    const left = event?.clientX ?? rect.left;
    const top = event?.clientY ?? rect.bottom;
    box.style.left = `${clamp(left + 8, 8, Math.max(8, innerWidth - box.offsetWidth - 8))}px`;
    box.style.top = `${clamp(top + 10, 8, Math.max(8, innerHeight - box.offsetHeight - 8))}px`;
  }

  document.addEventListener('click', (event) => {
    const t = event.target;
    if (!t.closest || !t.closest('.pc-page')) { hideTip(); return; }
    if (t.closest('[data-pc-rules-retry]')) { ensureRules(true); return; }
    if (t.closest('[data-pc-clear-filter]')) { state.lane = ''; notice = '已清除对路筛选。'; rerender(); return; }
    const point = t.closest('[data-pc-tip]');
    if (point) { if (tipOwner === point && pinnedTip) hideTip(); else { showTip(point); pinnedTip = true; } return; }
    hideTip();
    const jump = t.closest('[data-pc-jump]');
    if (jump) {
      state.step = jump.dataset.pcJump; persistView();
      document.querySelectorAll('[data-pc-jump]').forEach((button) => {
        if (button === jump) button.setAttribute('aria-current', 'location'); else button.removeAttribute('aria-current');
      });
      document.getElementById(`pc-analysis-${state.step}`)?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      return;
    }
  });
  document.addEventListener('change', (event) => {
    const t = event.target;
    if (!t.closest || !t.closest('.pc-page')) return;
    noticeTone = 'info';
    if (t.hasAttribute('data-pc-select')) {
      const isA = t.dataset.pcSelect === 'a';
      if (isA) state.nameA = t.value;
      else state.nameB = t.value;
      /* 无论改的是 A 还是 B，只要两侧撞成同一人就会自动换掉 B；
         必须显式告知，否则用户会以为自己选的 B 生效了。 */
      let noticeText = '';
      if (state.nameB === state.nameA) {
        const alt = pool().find((x) => x.name !== t.value && x.name !== state.nameA);
        if (alt) {
          state.nameB = alt.name;
          noticeText = `两侧不能为同一人，B 已调整为 ${state.nameB}。`;
        }
      }
      notice = noticeText;
      rerender();
      return;
    }
    if (t.hasAttribute('data-pc-source')) {
      state.source = t.value;
      if (state.source === 'team' && !state.team) {
        state.team = (((state.board && state.board.opponents) || [])[0] || {}).name || '';
      }
      state.nameA = ''; state.nameB = '';
      rerender();
      return;
    }
    if (t.hasAttribute('data-pc-team')) {
      state.team = t.value;
      state.nameA = ''; state.nameB = '';
      rerender();
      return;
    }
    if (t.hasAttribute('data-pc-lane')) { state.lane = t.value; rerender(); return; }
  });
  document.addEventListener('toggle', (event) => {
    const details = event.target;
    if (!details.matches?.('.pc-page [data-pc-chart-values]') || !details.open) return;
    const holder = details.querySelector('.ui-data-scroll');
    if (holder.children.length) return;
    const series = chartModels.get(details.dataset.pcChartKey) || [];
    const length = Math.max(0, ...series.map((item) => item.pts.length));
    holder.innerHTML = `<table class="pc-chart-table"><thead><tr><th scope="col">局次</th>${series.map((item) => `<th scope="col">${esc(item.pts[0]?.tip.split(' · ')[0] || (item.cls === 'a' ? '选手 A' : '选手 B'))}</th>`).join('')}</tr></thead>
      <tbody>${Array.from({ length }, (_, i) => `<tr><th scope="row">${i + 1}</th>${series.map((item) => { const point = item.pts[i]; return `<td>${point ? `${esc(point.tip)}${point.key ? ` <a href="#match/${encodeURIComponent(point.key)}">查看对局</a>` : ''}` : '—'}</td>`; }).join('')}</tr>`).join('')}</tbody></table>`;
  }, true);
  document.addEventListener('pointermove', (event) => {
    if (pinnedTip || event.pointerType === 'touch') return;
    const point = event.target.closest?.('.pc-page [data-pc-tip]');
    if (point) showTip(point, event); else if (!document.activeElement?.hasAttribute('data-pc-tip')) hideTip();
  });
  document.addEventListener('focusin', (event) => {
    const point = event.target.closest?.('.pc-page [data-pc-tip]');
    if (point) showTip(point); else if (!pinnedTip) hideTip();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hideTip();
    if ((event.key === 'Enter' || event.key === ' ') && event.target.hasAttribute?.('data-pc-tip')) {
      event.preventDefault(); showTip(event.target); pinnedTip = true;
    }
  });

  bindPicker({ root: document, apiBase: DEFAULT_API_BASE, idPrefix: 'pc-lm-',
    getState: () => ({ doc: state.rules, lane: ruleLane(find(state.nameA), find(state.nameB)) }),
    onRulesLoaded: () => rerender(),
    onSaved: async (_, result) => { noticeTone = 'info'; notice = `${result.lane || '当前分路'}对比指标已保存，全组生效。`; await ensureRules(true); },
    onError: (error) => {
      noticeTone = 'error'; notice = `上次指标保存失败：${error.message || '请重试。'}`;
      const slot = document.querySelector('.pc-page .pc-notices');
      if (slot) {
        const holder = document.createElement('template'); holder.innerHTML = notices();
        slot.innerHTML = holder.content.firstElementChild.innerHTML;
      }
    } });
  document.addEventListener('grade-rules:saved', () => ensureRules(true));

  return { render };
}
