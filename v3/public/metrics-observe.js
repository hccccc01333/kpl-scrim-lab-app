/* 本队选手指标观察 · 视图层（hash: #metrics-observe）
 *
 * 选手一律以选手ID出现（营地游戏名只在 lookupName 里供取数）。
 * 栏数由选了几个对象决定：选几个就画几栏，不再提供排版开关；
 * 对比方式固定为分栏对比；数据源可选本队选手 / 本队 vs 战队（本队选手在该队的样本）/
 * 对手选手（选队后挑该队自己的选手，用于赛前侦察）/ KPL 分路平均；
 * 指标与四档阈值取赛训组 grade-rules；
 * 筛选 BO × 赛事 × 类型 × 时间窗；趋势含巅峰分 / 段位 / 英雄战力（占位）。
 * 数据逻辑在 modules/metrics-engine.js，本文件只负责控件、渲染与事件。
 *
 * 外壳接线（由 app.js 负责）：
 *   import { createMetricsObservePage } from './metrics-observe.js';
 *   mods.metricsObserve = createMetricsObservePage({ esc, API_BASE, notify });
 *   // sections['metrics-observe'] = () => '<div data-mo-root></div>'
 *   // 切换路由时 mods.metricsObserve?.mount(document.querySelector('[data-mo-root]'))
 *   // 离开路由时 mods.metricsObserve?.dispose()
 *
 * 本文件同时导出顶层 render()，返回整页外壳 HTML，便于外壳直接插入后再 mount。
 */
import {
  createMetricsEngine, lineChartSvg,
  MAX_POINTS, BO_OPTIONS, TYPE_OPTIONS, WINDOW_OPTIONS, DEFAULT_FILTERS,
} from './modules/metrics-engine.js?v=20261129metrics2';
import { glyph, deco } from './ui-icons.js';
import { viewMetricsOf, catalogOf, metricPickerHtml, bindPicker } from './modules/lane-metrics.js?v=20261129metrics2';

export const HASH = 'metrics-observe';

const defaultEsc = (v) => String(v ?? '').trim().replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[ch]));
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const SOURCES = [['own', '本队选手'], ['team', '本队 vs 战队'], ['opponent', '对手选手'], ['kpl', 'KPL 分路平均']];
const LANES = ['', '对抗路', '发育路', '中路', '打野·野核', '打野·坦野', '游走'];
const laneLabel = (lane) => (lane ? ({ '打野·野核': '打野 · 野核', '打野·坦野': '打野 · 坦野' }[lane] || lane) : '全部分路');
const sourceLabel = (source) => (SOURCES.find((s) => s[0] === source) || ['', '未知'])[1];

/** 刷新图标：外层若提供 icon('refresh') 优先沿用；否则用套件的循环箭头（arrow-up 是趋势箭头，不用）。 */
function refreshGlyph(h = {}) {
  return (typeof h?.icon === 'function' && h.icon('refresh')) || glyph('refresh', { size: 18 });
}

/** 整页外壳；mount 会把它写进挂载点。 */
export function render(h = {}) {
  const uid = 'mo-' + Math.random().toString(36).slice(2, 9);
  const refreshIcon = refreshGlyph(h);
  return `<div class="mo-page" data-mo-page data-mo-uid="${uid}">
    <a class="visually-hidden mo-skip" href="#${uid}-results">跳到对比结果</a>
    <header class="mo-head">
      <div class="mo-head-top"><span class="mo-kicker">TRAINING · METRICS OBSERVE</span>
        <span class="mo-scope" data-mo-scope>赛训组指标口径</span></div>
      ${deco('divider-title')}
      <h1>选手指标观察</h1>
    </header>

    <section class="mo-panel mo-setup" aria-labelledby="${uid}-setup-title">
      <div class="mo-panel-head"><h2 id="${uid}-setup-title">${glyph('chart', { size: 20 })}观察设置</h2>
        <div class="mo-head-actions"><span data-mo-picker></span>
          <button type="button" class="control mo-refresh" data-mo-refresh>${refreshIcon}<span data-mo-refresh-label>刷新数据</span></button></div></div>
      <div class="mo-setup-grid">
        <fieldset class="mo-fs mo-fs-filters"><legend>筛选与指标</legend>
          <div class="mo-fields">
            <div class="mo-field"><label for="${uid}-lane">分路</label>
              <select id="${uid}-lane" data-mo-lane>${LANES.map((l) => `<option value="${defaultEsc(l)}"${l ? '' : ' selected'}>${defaultEsc(laneLabel(l))}</option>`).join('')}</select></div>
            <div class="mo-field"><label for="${uid}-metric">趋势指标</label>
              <select id="${uid}-metric" data-mo-metric><option value="gpm">分均经济</option></select></div>
            <div class="mo-field"><label for="${uid}-bo">BO 赛制</label>
              <select id="${uid}-bo" data-mo-bo>${BO_OPTIONS.map(([v, l]) => `<option value="${defaultEsc(v)}">${defaultEsc(l)}</option>`).join('')}</select></div>
            <div class="mo-field"><label for="${uid}-comp">赛事</label>
              <select id="${uid}-comp" data-mo-comp><option value="">全部赛事</option></select></div>
            <div class="mo-field"><label for="${uid}-type">比赛类型</label>
              <select id="${uid}-type" data-mo-type>${TYPE_OPTIONS.map(([v, l]) => `<option value="${defaultEsc(v)}">${defaultEsc(l)}</option>`).join('')}</select></div>
            <div class="mo-field"><label for="${uid}-win">${glyph('calendar', { size: 16 })}时间窗</label>
              <select id="${uid}-win" data-mo-window>${WINDOW_OPTIONS.map(([v, l]) => `<option value="${defaultEsc(v)}">${defaultEsc(l)}</option>`).join('')}</select></div>
            <div class="mo-field" data-mo-custom hidden><label for="${uid}-from">${glyph('calendar', { size: 16 })}起始日期</label>
              <input id="${uid}-from" type="date" data-mo-from></div>
            <div class="mo-field" data-mo-custom hidden><label for="${uid}-to">${glyph('calendar', { size: 16 })}结束日期</label>
              <input id="${uid}-to" type="date" data-mo-to></div>
          </div>
        </fieldset>
      </div>
      <p class="mo-status" data-mo-status role="status" aria-live="polite">正在读取规则与选手名单…</p>
    </section>

    <section class="mo-panel" aria-labelledby="${uid}-slots-title">
      <div class="mo-panel-head"><h2 id="${uid}-slots-title">${glyph('compare', { size: 20 })}对比对象</h2></div>
      <div class="mo-columns" data-mo-slots></div>
    </section>

    <div id="${uid}-results" tabindex="-1">
      <section class="mo-results" data-mo-results aria-busy="true">
        <div class="mo-empty">${glyph('refresh', { size: 20, cls: 'mo-spin' })}正在汇总指标…</div>
      </section>
    </div>
  </div>`;
}

/**
 * 创建页面控制器。h: { esc, API_BASE, notify }
 * 返回 { html, render, mount, dispose, rerender, state }
 */
export function createMetricsObservePage(h = {}) {
  const esc = typeof h.esc === 'function' ? h.esc : defaultEsc;
  const API_BASE = h.API_BASE || (() => {
    try { return new URL('..', import.meta.url).pathname.replace(/\/$/, ''); } catch { return '/v3'; }
  })();
  const notify = typeof h.notify === 'function' ? h.notify : null;
  const engine = createMetricsEngine({ apiBase: API_BASE, esc });
  const uid = 'mo-' + Math.random().toString(36).slice(2, 9);

  const state = {
    lane: '', metric: 'gpm', source: 'own', team: '', picks: [],
    mode: 'split', /* 对比方式固定分栏，不再提供叠加曲线开关 */
    filters: { ...DEFAULT_FILTERS },
    result: null, loading: false, error: '',
  };
  let root = null, bound = null, generation = 0, statusNode = null, unbindPicker = null;

  /* ── 工具 ─────────────────────────────────────────────────────────── */
  const $ = (sel) => (root ? root.querySelector(sel) : null);
  const $$ = (sel) => (root ? [...root.querySelectorAll(sel)] : []);
  const mono = (name) => `<span class="mo-ava player-avatar" aria-hidden="true">${esc(String(name || '?').trim().slice(0, 1) || '?')}</span>`;
  function announce(message, isError = false) {
    if (!statusNode || !statusNode.isConnected) return;
    statusNode.textContent = message;
    statusNode.classList.toggle('is-error', isError);
    if (notify) notify(message);
  }
  /** 刷新按钮的加载态：同步 disabled / aria-busy / 文案，避免重复点击。 */
  function setRefreshBusy(busy) {
    const btn = $('[data-mo-refresh]');
    if (!btn) return;
    btn.disabled = busy;
    btn.setAttribute('aria-busy', String(busy));
    const label = btn.querySelector('[data-mo-refresh-label]');
    if (label) label.textContent = busy ? '刷新中…' : '刷新数据';
  }
  function fmtVal(metric, value) {
    if (!isNum(value)) return '—';
    const unit = metric && metric.unit;
    let out;
    if (unit === '%') out = value.toFixed(1) + '%';
    else if ((metric && metric.key) === 'kda') out = value.toFixed(2);
    else if ((metric && metric.key) === 'rating') out = value.toFixed(1);
    else if (Math.abs(value) >= 100) out = Math.round(value).toLocaleString('zh-CN');
    else out = (Math.round(value * 10) / 10).toString();
    return out + (unit && unit !== '%' ? ` <small>${esc(unit)}</small>` : '');
  }
  function firstOf() {
    return engine.listSubjects({ source: state.source, lane: state.lane, team: state.team })[0] || null;
  }
  function subjects() {
    return state.picks.map((p, i) => ({ ...p, __slot: i }));
  }
  function scopeText(includeLane = true) {
    const f = state.filters;
    const bits = includeLane ? [laneLabel(state.lane)] : [];
    if (f.bo) bits.push(f.bo);
    if (f.comp) {
      const comp = ((engine.sources && engine.sources.competitions) || []).find((c) => String(c.id) === String(f.comp));
      bits.push(comp ? comp.name : '指定赛事');
    }
    bits.push(f.type === 'training' ? '训练赛' : f.type === 'formal' ? '正式赛' : '全部类型');
    if (f.window === 'custom') bits.push(`${f.from || '—'} ~ ${f.to || '—'}`);
    else if (f.window !== 'all') bits.push((WINDOW_OPTIONS.find((o) => o[0] === f.window) || [])[1] || f.window);
    return bits.filter(Boolean).join(' · ');
  }

  /* ── 渲染：控件 ───────────────────────────────────────────────────── */
  function paintMetricOptions() {
    const sel = $('[data-mo-metric]');
    if (!sel) return;
    const all = engine.listMetrics(state.lane);
    const groups = [
      ['分路核心指标（赛训组规则）', all.core.filter((m) => m.fromRule)],
      ['逐局事实补充（未设阈值）', all.core.filter((m) => !m.fromRule)],
    ];
    const options = groups.filter(([, list]) => list.length).map(([label, list]) => `<optgroup label="${esc(label)}">${list.map((m) =>
      `<option value="${esc(m.key)}"${m.key === state.metric ? ' selected' : ''}>${esc(m.label)}${m.placeholder ? '（占位）' : ''}</option>`).join('')}</optgroup>`).join('');
    sel.innerHTML = options;
    if (!all.core.concat(all.attrs).some((m) => m.key === state.metric)) state.metric = all.core[0] ? all.core[0].key : 'gpm';
    sel.value = state.metric;
  }
  function paintPicker() {
    const host = $('[data-mo-picker]');
    if (!host) return;
    const doc = engine.sources && engine.sources.rules;
    const lane = state.lane || '';
    host.innerHTML = lane
      ? metricPickerHtml({ lane, selected: viewMetricsOf(doc, lane), defs: catalogOf(doc), ruleDoc: doc, id: `${uid}-lm` })
      : '<span class="mo-picker-hint">先选择分路，再配置对比指标</span>';
  }
  function paintCompetitions() {
    const sel = $('[data-mo-comp]');
    if (!sel) return;
    const comps = (engine.sources && engine.sources.competitions) || [];
    sel.innerHTML = `<option value="">全部赛事</option>` + comps.map((c) =>
      `<option value="${esc(c.id)}"${String(c.id) === String(state.filters.comp) ? ' selected' : ''}>${esc(c.name)}</option>`).join('');
  }
  function sourceHint() {
    if (state.source === 'team') return ' · 本队选手 × 所选战队';
    if (state.source === 'opponent') return ' · 所选战队自己的选手';
    if (state.source === 'kpl') return ' · KPL 分路平均，无逐局样本';
    return '';
  }
  function pickOptions() {
    const list = engine.listSubjects({ source: state.source, lane: state.lane, team: state.team });
    const suffix = state.source === 'team' ? ` · 对 ${state.team}` : (state.source === 'opponent' ? ` · ${state.team}` : '');
    return list.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} · ${esc(p.lane || '位置未知')} · ${Number(p.games) || 0} 局${esc(suffix)}</option>`).join('');
  }
  function teamOptions() {
    const teams = engine.listTeams();
    return teams.map((t) => `<option value="${esc(t.name)}"${state.team === t.name ? ' selected' : ''}>${esc(t.name)} · ${Number(t.games) || 0} 局</option>`).join('');
  }
  function chipsHtml() {
    if (!state.picks.length) return `<li class="mo-chip is-empty">${glyph('players', { size: 20 })}<b>还没有对比对象</b><span>在上方选择选手ID加入</span></li>`;
    return state.picks.map((p, i) => `<li class="mo-chip is-${esc(p.source)}">
      ${mono(p.name)}<span>${esc(p.name)}</span><small>${esc(sourceLabel(p.source))}${p.opponentTeam ? ` · 对 ${esc(p.opponentTeam)}` : ''}${p.teamName ? ` · ${esc(p.teamName)}` : ''}</small>
      <button type="button" data-mo-remove="${i}" data-mo-name="${esc(p.name)}" aria-label="移除 ${esc(p.name)}">×</button>
    </li>`).join('');
  }
  function paintSubjects() {
    const box = $('[data-mo-slots]');
    if (!box) return;
    box.dataset.cols = String(Math.max(1, state.picks.length));
    box.innerHTML = `<fieldset class="mo-slot" data-mo-slot="0">
      <legend>对比对象 <span class="mo-slot-count">${state.picks.length} 名 · ${state.picks.length} 栏</span></legend>
      <div class="mo-slot-controls">
        <div class="mo-field mo-source-control"><label for="${uid}-source-0">数据源</label>
          <select id="${uid}-source-0" data-mo-source aria-describedby="${uid}-source-note-0">${SOURCES.map(([v, l]) =>
            `<option value="${v}"${state.source === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
          <span id="${uid}-source-note-0" class="mo-source-note">${glyph('warning', { size: 16 })}切换数据源会清空已选${sourceHint()}</span></div>
        ${['team', 'opponent'].includes(state.source) ? `<div class="mo-field"><label for="${uid}-team-0">${state.source === 'opponent' ? '对手战队' : '战队'}</label>
          <select id="${uid}-team-0" data-mo-team><option value="">选择战队…</option>${teamOptions()}</select></div>` : ''}
        <div class="mo-field"><label for="${uid}-pick-0">追加选手</label>
          <select id="${uid}-pick-0" data-mo-pick aria-describedby="${uid}-pick-hint-0">
            <option value="">选择后加入…</option>${['team', 'opponent'].includes(state.source) && !state.team ? '' : pickOptions()}</select>
          <span id="${uid}-pick-hint-0" class="visually-hidden">选中后按选手ID加入，可添加多名，选几个就画几栏</span></div>
      </div>
      <ul class="mo-chips" data-mo-chips="0">${chipsHtml()}</ul>
    </fieldset>`;
  }
  function resetPicks() {
    const available = engine.listSubjects({ source: state.source, lane: state.lane, team: state.team });
    const ids = new Set(available.map((p) => p.id));
    state.picks = state.picks.filter((p) => ids.has(p.id));
    if (!state.picks.length) {
      const first = available[0];
      if (first) state.picks = [first];
    }
  }

  /* ── 渲染：结果 ───────────────────────────────────────────────────── */
  function tableHtml(table, capId) {
    // 属性字段还没有真实逐局样本，整张占位表不展示。
    if (table.placeholder) return '';
    // 已选指标即使暂时无样本也保留行，显示“暂无数据”和规则状态，避免自定义项像被吞掉。
    const rows = table.rows || [];
    if (!rows.length) return '';
    const names = ((rows[0] && rows[0].cells) || []).map((c) => c.subject);
    return `<div class="mo-table-wrap" tabindex="0" role="region" aria-labelledby="${capId}">
      <table class="mo-table" style="--mo-c0:&quot;指标&quot;;${names.map((n, i) => `--mo-c${i + 1}:&quot;${esc(n)}&quot;`).join(';')}">
        <caption id="${capId}">${table.placeholder ? '属性趋势' : '分路核心指标 · 赛训组规则'}</caption>
        <thead><tr><th scope="col">指标</th>${names.map((n, i) => `<th scope="col"><span class="mo-swatch s${i % 6}" aria-hidden="true"></span>${esc(n)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map((row) => `<tr><th scope="row">${esc(row.label)}${row.unit ? ` <small>${esc(row.unit)}</small>` : ''}</th>
          ${row.cells.map((c, i) => `<td><b class="mo-val ${i ? `s${i % 6}` : ''}">${c.display ? esc(c.display) : fmtVal(row, c.value)}</b>
            <span class="mo-grade is-${esc(c.grade.level)}">${esc(c.grade.label)}</span>
            <small class="mo-samples">${c.samples ? `${c.samples} 局` : ''}</small></td>`).join('')}</tr>`).join('')}</tbody>
      </table></div>`;
  }
  function chartHtml(list, metric, index) {
    const series = list.map((s, i) => ({ name: s.subject.name, cls: `s${(index + i) % 6}`, pts: s.points }));
    // 无数据点时只输出空态，不再渲染图注 / 图例（否则会出现「没有数据」却仍讲达标线的矛盾）
    if (!series.some((s) => (s.pts || []).length)) {
      const msg = list.every((s) => s.baseline) ? 'KPL 分路平均没有逐局趋势，指标见下方表格。' : '当前筛选没有可画的数据点。';
      return `<div class="mo-empty">${glyph('chart', { size: 20 })}${esc(msg)}</div>`;
    }
    const rule = metric && metric.fromRule && metric.thresholds.length >= 3 ? { v: Number(metric.thresholds[2]), label: '达标线' } : null;
    const svg = lineChartSvg(series, {
      esc, ref: rule,
      title: `${metric ? metric.label : '指标'}趋势 · ${scopeText()}${list.some((s) => s.placeholder) ? '（含占位属性）' : ''}`,
      desc: series.map((s) => {
        const pts = s.pts || []; const last = pts[pts.length - 1];
        const note = list.find((x) => x.subject.name === s.name);
        return `${s.name}：${pts.length} 点${note && note.placeholder ? '（占位数据）' : ''}，末值 ${last ? last.y : '无'}`;
      }).join('；'),
    });
    return `<figure class="mo-figure">
      ${svg}
      <figcaption>${esc(metric ? metric.label : '指标')}随时间变化 · ${esc(scopeText())}
        ${rule ? ' · 虚线为赛训组达标线' : ''}${list.some((s) => s.placeholder) ? ' · 含属性占位数据' : ''}
        · 每条曲线最多 ${MAX_POINTS} 点（等距抽样）</figcaption>
      <ul class="mo-legend">${series.map((s, i) => `<li><span class="mo-swatch ${s.cls}" aria-hidden="true"></span>${esc(s.name)}</li>`).join('')}</ul>
    </figure>`;
  }
  function paintResults() {
    const box = $('[data-mo-results]');
    if (!box || !state.result) return;
    const r = state.result;
    const metric = r.metric || engine.findMetric(r.effectiveLane, state.metric) || { key: state.metric, label: state.metric };
    const figs = [];
    const hasPoints = (r.series || []).some((s) => (s.points || []).length);
    if (hasPoints) {
      /* 选几个对象就画几栏：每个对象一栏，栏数直接来自 picks.length。 */
      for (let i = 0; i < state.picks.length; i++) {
        const list = r.series.filter((s) => s.subject.__slot === i);
        if (list.length) figs.push(`<div class="mo-fig-col"><div class="mo-fig-head"><h3>第 ${i + 1} 栏 · ${esc(list.map((s) => s.subject.name).join(' / '))}</h3></div>${chartHtml(list, metric, i * 2)}</div>`);
      }
    }
    box.style.setProperty('--mo-cols', String(Math.max(1, state.picks.length)));
    const viewKeys = viewMetricsOf(engine.sources && engine.sources.rules, r.effectiveLane || state.lane);
    const coreRows = (r.coreTable || []).filter((row) => viewKeys.includes(row.key));
    const capBase = `${uid}-core-cap`;
    box.innerHTML = `<div class="mo-result-head"><div><h2>${deco('section-triangle')}指标对比结果</h2>
        <p>规则主体：${esc(r.ruleSubject || '未取到赛训组规则')} · 生效分路：${esc(laneLabel(r.effectiveLane))} · ${esc(scopeText(false))}</p></div>
        ${state.lane ? metricPickerHtml({ lane: state.lane, selected: viewMetricsOf(engine.sources && engine.sources.rules, state.lane),
          defs: catalogOf(engine.sources && engine.sources.rules), ruleDoc: engine.sources && engine.sources.rules,
          id: `${uid}-results-lm` }) : ''}</div>
      <div class="mo-figures">${figs.length ? figs.join('') : `<div class="mo-empty">${glyph('chart', { size: 20 })}${r.series.every((s) => s.baseline) ? 'KPL 分路平均没有逐局趋势，指标见下方表格。' : '当前筛选没有可画的数据点。'}</div>`}</div>
      <div class="mo-tables">
        ${coreRows.length ? tableHtml({ rows: coreRows }, capBase)
          : `<p class="mo-empty">当前分路没有选择对比指标，点「自定义指标」勾选。</p>`}
        ${tableHtml({ rows: r.attrTable, placeholder: true }, `${uid}-attr-cap`)}
      </div>`;
    box.setAttribute('aria-busy', 'false');
  }

  /* ── 取数 ─────────────────────────────────────────────────────────── */
  async function refresh({ silent = false } = {}) {
    const gen = ++generation;
    state.loading = true;
    const box = $('[data-mo-results]');
    if (box) box.setAttribute('aria-busy', 'true');
    if (!silent) announce('正在重算指标与曲线…');
    try {
      const list = subjects();
      if (!list.length) {
        state.result = null;
        state.error = '';
        if (box) {
          box.setAttribute('aria-busy', 'false');
          box.innerHTML = `<div class="mo-empty">${glyph('players', { size: 20 })}当前筛选下没有可对比对象，请调整数据源、分路或先完成选手绑定。</div>`;
        }
        announce('当前筛选下没有可对比对象');
        return;
      }
      const result = await engine.buildComparison({ subjects: list, metricKey: state.metric, filters: state.filters,
        lane: state.lane, mode: state.mode });
      if (gen !== generation || !root) return;
      result.metric = engine.findMetric(result.effectiveLane, state.metric) || { key: state.metric, label: state.metric, unit: '' };
      result.series.forEach((s) => {
        if (s.subject.__slot == null) {
          const match = list.find((x) => x.id === s.subject.id)
            || list.find((x) => x.name === s.subject.name && (x.opponentTeam || '') === (s.subject.opponentTeam || ''));
          s.subject.__slot = match ? match.__slot : 0;
        }
      });
      state.result = result;
      state.error = '';
      paintResults();
      const n = Object.values(result.samples).reduce((a, b) => a + b, 0);
      announce(`已更新：${list.length} 名对象 · ${n} 局样本 · 指标「${result.metric.label}」`);
    } catch (error) {
      if (gen !== generation || !root) return;
      state.error = error.message || '数据读取失败';
      announce(`读取失败：${state.error}`, true);
      if (box) { box.setAttribute('aria-busy', 'false'); box.innerHTML = `<div class="mo-empty is-error">${glyph('warning', { size: 20 })}${esc(state.error)}。请检查服务后点「刷新数据」。</div>`; }
    } finally {
      if (gen === generation) state.loading = false;
    }
  }
  async function load() {
    announce('正在读取规则与选手名单…');
    try {
      await engine.loadSources();
      if (!root) return;
      paintCompetitions();
      if (!state.lane) {
        const own = engine.listSubjects({ source: 'own' })[0];
        const rawLane = own && own.lane ? own.lane : '中路';
        state.lane = rawLane === '打野' ? '打野·野核' : rawLane;
        const sel = $('[data-mo-lane]'); if (sel) sel.value = state.lane;
      }
      paintMetricOptions();
      paintPicker();
      resetPicks();
      paintSubjects();
      await refresh({ silent: true });
    } catch (error) {
      announce(`初始化失败：${error.message || '未知错误'}`, true);
      const box = $('[data-mo-results]');
      if (box) box.innerHTML = `<div class="mo-empty is-error">${glyph('warning', { size: 20 })}${esc(error.message || '数据读取失败')}</div>`;
    }
  }

  /* ── 事件 ─────────────────────────────────────────────────────────── */
  function onClick(event) {
    const t = event.target;
    if (t.closest('[data-mo-refresh]')) {
      setRefreshBusy(true);
      engine.invalidate();
      load().finally(() => setRefreshBusy(false));
      return;
    }
    const rm = t.closest('[data-mo-remove]');
    if (rm) {
      const i = Number(rm.dataset.moRemove);
      const name = rm.dataset.moName;
      state.picks.splice(i, 1);
      const box = $('[data-mo-chips="0"]');
      if (box) box.innerHTML = chipsHtml();
      paintSubjects();
      announce(`已移除 ${name}`);
      refresh({ silent: true });
    }
  }
  function onChange(event) {
    const t = event.target;
    if (!root || !t.dataset) return;
    if (t.hasAttribute('data-mo-lane')) {
      state.lane = t.value;
      paintMetricOptions(); paintPicker(); resetPicks(); paintSubjects(); refresh();
      return;
    }
    if (t.hasAttribute('data-mo-metric')) { state.metric = t.value; refresh(); return; }
    if (t.hasAttribute('data-mo-bo')) { state.filters.bo = t.value; refresh(); return; }
    if (t.hasAttribute('data-mo-comp')) { state.filters.comp = t.value; refresh(); return; }
    if (t.hasAttribute('data-mo-type')) { state.filters.type = t.value; refresh(); return; }
    if (t.hasAttribute('data-mo-window')) {
      state.filters.window = t.value;
      $$('[data-mo-custom]').forEach((el) => { el.hidden = t.value !== 'custom'; });
      refresh(); return;
    }
    if (t.hasAttribute('data-mo-from')) { state.filters.from = t.value; refresh(); return; }
    if (t.hasAttribute('data-mo-to')) { state.filters.to = t.value; refresh(); return; }
    if (t.hasAttribute('data-mo-source')) {
      state.source = t.value;
      state.team = ['team', 'opponent'].includes(state.source) ? (engine.listTeams()[0] || {}).name || '' : '';
      state.picks = [];
      resetPicks(); paintSubjects(); refresh();
      return;
    }
    if (t.hasAttribute('data-mo-team')) {
      state.team = t.value;
      state.picks = [];
      resetPicks(); paintSubjects(); refresh();
      return;
    }
    if (t.hasAttribute('data-mo-pick')) {
      const name = t.value;
      if (!name) return;
      const picked = engine.listSubjects({ source: state.source, lane: state.lane, team: state.team })
        .find((p) => p.id === name);
      if (picked && !state.picks.some((p) => p.id === picked.id)) {
        state.picks.push(picked);
        paintSubjects();
        announce(`已将 ${picked.name} 加入第 ${state.picks.length} 栏`);
        refresh({ silent: true });
      }
      t.value = '';
    }
  }
  /* 规则中心保存/快照恢复后，指标观察的 sources 缓存必须跟着失效。 */
  function onRulesSaved() {
    if (!root) return;
    engine.invalidate();
    load();
  }
  function onViewSaved() {
    if (!root) return;
    engine.invalidate();
    load();
  }
  function bind(node) {
    if (bound === node) return;
    if (bound) dispose();
    bound = node;
    node.addEventListener('click', onClick);
    node.addEventListener('change', onChange);
    // grade-rules.js / rule-snapshots.js / lane-metrics.js 都把事件派发在 document 上且不冒泡。
    document.addEventListener('grade-rules:saved', onRulesSaved);
    document.addEventListener('lane-metrics:saved', onViewSaved);
    unbindPicker = bindPicker({ root: node, apiBase: API_BASE,
      getState: () => ({ doc: engine.sources && engine.sources.rules, lane: state.lane }),
      onSaved: () => announce('对比指标已保存，全组生效。'),
      onError: (error) => announce(error.message || '指标保存失败', true) });
  }
  function dispose() {
    if (bound) {
      bound.removeEventListener('click', onClick);
      bound.removeEventListener('change', onChange);
      document.removeEventListener('grade-rules:saved', onRulesSaved);
      document.removeEventListener('lane-metrics:saved', onViewSaved);
      if (unbindPicker) { unbindPicker(); unbindPicker = null; }
      bound = null;
    }
    generation++;
    root = null; statusNode = null;
  }
  function mount(node) {
    if (!node) return;
    if (root && root !== node) dispose();
    root = node;
    root.innerHTML = render(h);
    statusNode = $('[data-mo-status]');
    bind(root);
    load();
  }
  function rerender() { if (state.result) paintResults(); }

  return { html: render, render, mount, bind, dispose, rerender, state, engine };
}

export default createMetricsObservePage;
