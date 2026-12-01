/* 同分路选手对比的共享指标目录（2026-11）
 *
 * 目标：四个页面（指标观察 / 选手对比 / 对局复盘分路对位 / 分路×英雄达标）
 * 共用一份指标 key、一份按分路的默认清单、一套自定义选择器与四档评级。
 *
 * 默认清单来自赛训组口述；暂时算不出的指标仍列在目录里，但 available=false，
 * 界面置灰注明原因，不造数。保存沿用 /api/v3/grade-rules 的 revision 乐观锁，
 * 只是往同一个文档里多写一个顶层 viewMetrics，不新增配置体系。
 */
import { gradeValue } from './metrics-engine.js?v=20261129metrics2';

export const DEFAULT_API_BASE = (() => {
  try { return new URL('../..', import.meta.url).pathname.replace(/\/$/, ''); }
  catch { return '/v3'; }
})();

export const LANES = [
  { key: '对抗路', label: '对抗路' },
  { key: '发育路', label: '发育路' },
  { key: '中路', label: '中路' },
  { key: '打野·坦野', label: '打野 · 坦野' },
  { key: '打野·野核', label: '打野 · 野核' },
  { key: '游走', label: '游走（辅助）' },
];

/* 一份目录：key 与 grade_rules.VIEW_KEYS 对齐；direction 只用于无规则时的提示。 */
export const METRIC_CATALOG = [
  { key: 'damageShare', label: '输出占比', unit: '%', direction: 'up' },
  { key: 'takenShare', label: '承伤占比', unit: '%', direction: 'down' },
  { key: 'goldShare', label: '经济占比', unit: '%', direction: 'up' },
  { key: 'towerShare', label: '对塔伤害占比', unit: '%', direction: 'up' },
  { key: 'controlShare', label: '控制占比', unit: '%', direction: 'up' },
  { key: 'winRate', label: '胜率', unit: '%', direction: 'up' },
  { key: 'kda', label: 'KDA', unit: '', direction: 'up' },
  { key: 'gpm', label: '分均经济', unit: '金/分', direction: 'up' },
  { key: 'dpm', label: '分均输出', unit: '伤害/分', direction: 'up' },
  { key: 'hdpm', label: '分均对英雄输出', unit: '伤害/分', direction: 'up' },
  { key: 'tpm', label: '分均承伤', unit: '伤害/分', direction: 'down' },
  { key: 'dtpm', label: '分均承伤', unit: '伤害/分', direction: 'down' },
  { key: 'participation', label: '参团率', unit: '%', direction: 'up' },
  { key: 'damageConversion', label: '经济转输出', unit: '比值', direction: 'up' },
  { key: 'takenPerDeath', label: '每死承伤', unit: '伤害', direction: 'down' },
  { key: 'invade_gold', label: '反野经济', unit: '金', direction: 'up' },
  { key: 'cs', label: '补兵数', unit: '个', direction: 'up' },
  { key: 'deathsPerGame', label: '场均死亡', unit: '次', direction: 'down' },
  { key: 'killsPerGame', label: '场均击杀', unit: '次', direction: 'up' },
  { key: 'assistsPerGame', label: '场均助攻', unit: '次', direction: 'up' },
  { key: 'controlPerGame', label: '场均控制时长', unit: '秒', direction: 'up' },
  { key: 'cutC', label: '切 C 率', unit: '%', direction: 'up', available: false, capability: 'replayKills',
    reason: '需回放击杀事件；口径＝切 C 次数÷本人总击杀' },
  { key: 'csPassRate', label: '补刀达标率', unit: '%', direction: 'up', available: false, capability: 'csStandards',
    reason: '仅对抗路 / 发育路 / 中路有分钟补刀标准' },
  { key: 'enemyJungleGoldAvg', label: '平均对方野怪经济', unit: '金', direction: 'up' },
  { key: 'dragonRate', label: '控龙率', unit: '%', direction: 'up', available: false,
    reason: '待明确个人或队伍归属；当前只有团队资源事件' },
  { key: 'neutralControlRate', label: '中立资源控制率', unit: '%', direction: 'up', available: false,
    reason: '待明确分子/分母；营地只给掌控次数，不作率' },
];

/* 赛训组清单映射；与 grade_rules.VIEW_METRICS 保持一致（后端 normalize 会兜底）。 */
export const VIEW_DEFAULTS = {
  '对抗路': ['damageShare', 'takenShare', 'winRate', 'kda', 'gpm', 'deathsPerGame', 'hdpm', 'participation'],
  '发育路': ['damageShare', 'deathsPerGame', 'participation', 'damageConversion', 'kda', 'gpm', 'winRate', 'killsPerGame'],
  '中路': ['gpm', 'deathsPerGame', 'damageShare', 'participation', 'kda', 'winRate'],
  '打野·坦野': ['damageShare', 'deathsPerGame', 'participation', 'gpm', 'invade_gold', 'kda', 'controlPerGame', 'winRate'],
  '打野·野核': ['damageShare', 'deathsPerGame', 'participation', 'gpm', 'invade_gold', 'kda', 'controlPerGame', 'winRate'],
  '游走': ['takenPerDeath', 'deathsPerGame', 'participation', 'winRate', 'kda', 'controlPerGame', 'assistsPerGame'],
};

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[ch]));
const num = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};
const firstNum = (...values) => {
  for (const value of values) {
    const n = num(value);
    if (n !== null) return n;
  }
  return null;
};
const mean = (values) => {
  const list = values.filter((value) => value !== null);
  return list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : null;
};

/** 单局页的“打野”在规则文档里统一落到野核主体，避免保存一个后端不认识的键。 */
export function ruleLaneKey(lane) {
  const key = String(lane || '');
  return key === '打野' ? '打野·野核' : key;
}

export function metricRule(key, ruleDoc, lane) {
  const rules = ((ruleDoc && ruleDoc.subjects) || {})[ruleLaneKey(lane)] || {};
  const direct = rules[key] || Object.entries(rules).find(([, rule]) => rule && String(rule.key || '') === key)?.[1];
  if (direct) return { rule: direct, alias: '' };
  /* 场均控制时长复用营地“控制时长”的同一套阈值，不另造一套重复规则。 */
  if (key === 'controlPerGame' && rules.control_time) return { rule: rules.control_time, alias: '控制时长' };
  return { rule: null, alias: '' };
}

export function metricRuleText(key, ruleDoc, lane) {
  const { rule, alias } = metricRule(key, ruleDoc, lane);
  if (!rule) return '规则未配置：需在规则中心设置阈值';
  if (rule.active === false) return '规则未生效：请在规则中心勾选';
  if (!Array.isArray(rule.thresholds) || rule.thresholds.length !== 3) return '规则未设阈值';
  const values = rule.thresholds.map((value) => Number(value)).filter(Number.isFinite);
  if (values.length !== 3) return '规则未设阈值';
  const symbol = rule.direction === 'down' ? '≤' : '≥';
  const unit = rule.unit ? ` ${rule.unit}` : '';
  return `规则${alias ? `（复用${alias}）` : ''}：${symbol}${values.join(' / ')}${unit}`;
}

export function metricAvailable(def, lane, capabilities = {}) {
  if (!def) return false;
  if (def.capability === 'replayKills') return Boolean(capabilities.replayKills);
  if (def.capability === 'csStandards') return ['对抗路', '发育路', '中路'].includes(ruleLaneKey(lane));
  return def.available !== false;
}

export function catalogOf(ruleDoc) {
  const defs = METRIC_CATALOG.map((m) => ({ ...m }));
  const byKey = new Map(defs.map((m) => [m.key, m]));
  const subjects = (ruleDoc && ruleDoc.subjects) || {};
  for (const rules of Object.values(subjects)) {
    for (const [field, rule] of Object.entries(rules || {})) {
      if (!rule || typeof rule !== 'object') continue;
      const key = String(rule.key || field);
      const existing = byKey.get(key);
      if (existing) {
        existing.label = String(rule.label || existing.label);
        existing.unit = String(rule.unit || existing.unit);
        existing.direction = rule.direction === 'down' ? 'down' : 'up';
        existing.fromRule = true;
        continue;
      }
      const def = { key, label: String(rule.label || key), unit: String(rule.unit || ''),
        direction: rule.direction === 'down' ? 'down' : 'up', fromRule: true };
      byKey.set(key, def);
      defs.push(def);
    }
  }
  return defs;
}

/* 没有分路信息（或老数据分路为空）时退回通用八项，避免对比区直接空掉。 */
export const GENERAL_FALLBACK_KEYS = [
  'kda', 'gpm', 'dpm', 'participation', 'damageShare', 'goldShare', 'takenShare', 'dtpm',
];

export function viewMetricsOf(ruleDoc, lane) {
  const key = String(lane || '');
  const stored = ruleDoc && ruleDoc.viewMetrics && (ruleDoc.viewMetrics[key] || ruleDoc.viewMetrics[lane]);
  if (Array.isArray(stored)) return stored.filter((item) => typeof item === 'string');
  const defaults = VIEW_DEFAULTS[key] || (key.startsWith('打野') ? VIEW_DEFAULTS['打野·野核'] : null);
  if (defaults) return defaults.slice();
  return GENERAL_FALLBACK_KEYS.slice();
}

export function metricDef(key, ruleDoc, lane) {
  const defs = catalogOf(ruleDoc);
  return defs.find((m) => m.key === key) || { key, label: key, unit: '', direction: 'up', available: false,
    reason: '指标不在共享目录中' };
}

/** 从某一行（或聚合对象）取指标值；取不到返回 null，不补 0。 */
export function resolveValue(key, row, ctx = {}) {
  const r = row || {};
  const minutes = firstNum(r.minutes, ctx.minutes,
    r.duration != null ? Number(r.duration) / 60 : null,
    ctx.duration != null ? Number(ctx.duration) / 60 : null);
  const games = firstNum(r.games, ctx.games);
  switch (key) {
    case 'gpm':
    case 'dpm':
    case 'tpm':
    case 'dtpm': {
      const direct = firstNum(r[key], ctx.metrics && ctx.metrics[key]);
      if (direct !== null) return direct;
      const base = { gpm: 'gold', dpm: 'damage', tpm: 'taken', dtpm: 'taken' }[key];
      const value = firstNum(r[base], ctx.metrics && ctx.metrics[base]);
      return value !== null && minutes ? value / minutes : null;
    }
    case 'hdpm': {
      const direct = firstNum(r.hdpm, ctx.metrics && ctx.metrics.hdpm);
      if (direct !== null) return direct;
      const value = firstNum(r.heroDamage, ctx.metrics && ctx.metrics.heroDamage);
      return value !== null && minutes ? value / minutes : null;
    }
    case 'kda': {
      const direct = firstNum(r.kda, ctx.metrics && ctx.metrics.kda);
      if (direct !== null) return direct;
      const kills = firstNum(r.kills), assists = firstNum(r.assists), deaths = firstNum(r.deaths);
      return kills !== null && assists !== null && deaths !== null ? (kills + assists) / Math.max(1, deaths) : null;
    }
    case 'winRate': {
      const direct = firstNum(r.winRate, ctx.metrics && ctx.metrics.winRate);
      if (direct !== null) return direct;
      const wins = firstNum(r.wins), decided = firstNum(r.decided, r.games);
      if (wins !== null && decided) return wins / decided * 100;
      if (r.result === 'win') return 100;
      if (r.result === 'loss') return 0;
      return null;
    }
    case 'takenPerDeath': {
      const direct = firstNum(r.takenPerDeath, ctx.metrics && ctx.metrics.takenPerDeath);
      if (direct !== null) return direct;
      const taken = firstNum(r.taken, ctx.metrics && ctx.metrics.taken);
      const deaths = firstNum(r.deaths, ctx.metrics && ctx.metrics.deaths);
      return taken !== null && deaths !== null && deaths > 0 ? taken / deaths : null;
    }
    case 'deathsPerGame':
    case 'killsPerGame':
    case 'assistsPerGame': {
      const base = { deathsPerGame: 'deaths', killsPerGame: 'kills', assistsPerGame: 'assists' }[key];
      const direct = firstNum(r[key], ctx.metrics && ctx.metrics[key]);
      if (direct !== null) return direct;
      const value = firstNum(r[base], ctx.metrics && ctx.metrics[base]);
      return value !== null && games ? value / games : null;
    }
    case 'controlPerGame': {
      const direct = firstNum(r.controlPerGame, ctx.controlPerGame, ctx.metrics && ctx.metrics.controlPerGame);
      if (direct !== null) return direct;
      const value = firstNum(r.ctrlTime, r.control, ctx.control, ctx.metrics && (ctx.metrics.ctrlTime ?? ctx.metrics.control));
      if (value !== null && games) return value / games;
      const perMinute = firstNum(r.ctrlPerMin, ctx.metrics && ctx.metrics.ctrlPerMin);
      return perMinute !== null && minutes ? perMinute * minutes : null;
    }
    case 'cutC': {
      const direct = firstNum(r.cutCRate, r.cutC, ctx.metrics && ctx.metrics.cutCRate);
      if (direct !== null) return direct;
      const info = ctx.killInfo;
      const cuts = firstNum(info && info.cutC);
      const kills = firstNum(info && info.kills);
      return cuts !== null && kills !== null && kills > 0 ? cuts / kills * 100 : null;
    }
    case 'csPassRate': {
      const direct = firstNum(r.csPassRate, ctx.metrics && ctx.metrics.csPassRate);
      if (direct !== null) return direct;
      const passed = firstNum(r.csPassed, ctx.metrics && ctx.metrics.csPassed);
      const valid = firstNum(r.csValid, ctx.metrics && ctx.metrics.csValid);
      return passed !== null && valid !== null && valid > 0 ? passed / valid * 100 : null;
    }
    case 'enemyJungleGoldAvg': {
      const direct = firstNum(r.enemyJungleGoldAvg, ctx.metrics && ctx.metrics.enemyJungleGoldAvg);
      if (direct !== null) return direct;
      const foes = ctx.foes || r.foes || [];
      const values = foes.filter((foe) => foe && foe.lane === '打野')
        .map((foe) => firstNum(foe.jungleGold, foe.monsterCoin));
      return mean(values);
    }
    default: {
      const direct = firstNum(r[key], ctx.metrics && ctx.metrics[key]);
      if (direct !== null) return direct;
      const ruleKey = metricDef(key, ctx.ruleDoc, ctx.lane).key;
      return ruleKey && ruleKey !== key ? firstNum(r[ruleKey], ctx.metrics && ctx.metrics[ruleKey]) : null;
    }
  }
}

export function formatValue(key, value) {
  const def = METRIC_CATALOG.find((m) => m.key === key);
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '暂无数据';
  const n = Number(value);
  const digits = /Share|Rate$|WinRate|Participation|^cutC$/.test(key) ? 1 : (['kda', 'damageConversion'].includes(key) ? 2 : 0);
  const body = n.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return def && def.unit ? `${body}${def.unit === '%' ? '%' : ` ${def.unit}`}` : body;
}

/** 复用 metrics-engine 的四档评级；缺规则与缺数据分开提示，不再把状态吞掉。 */
export function gradeOf(key, value, ruleDoc, lane) {
  const number = num(value);
  if (number === null) return { level: 'na', label: '暂无数据' };
  const { rule } = metricRule(key, ruleDoc, lane);
  if (!rule) return { level: 'na', label: '规则未配置' };
  if (rule.active === false) return { level: 'na', label: '规则未生效' };
  if (!Array.isArray(rule.thresholds) || rule.thresholds.length !== 3) {
    return { level: 'na', label: '规则未设阈值' };
  }
  return gradeValue(number, {
    thresholds: rule.thresholds, direction: rule.direction === 'down' ? 'down' : 'up', fromRule: true,
  });
}

export function gradeHtml(grade) {
  if (!grade || !grade.level) return '';
  return `<em class="lm-grade is-${esc(grade.level)}" title="${esc(grade.label || '')}">${esc(grade.label || '')}</em>`;
}

/* Drafts belong to a picker and a lane, not to a transient DOM node. */
const pickerDrafts = new Map();
const pickerJobs = new Map();
const pickerErrors = new Map();
const draftKey = (id, lane) => `${id}\u0000${lane}`;

export function metricPickerHtml({ lane, selected, defs, id = 'lm', ruleDoc = null,
  capabilities = {}, displayLane = '' }) {
  const configLane = ruleLaneKey(lane);
  const key = draftKey(id, configLane);
  const keys = new Set(pickerDrafts.get(key) || selected || []);
  const job = pickerJobs.get(id), error = pickerErrors.get(key);
  const busy = Boolean(job), disabled = busy ? ' disabled' : '';
  const message = job ? `正在处理 ${job.lane} 的指标，请稍候…` : error?.message || (pickerDrafts.has(key) ? '勾选尚未保存，保存后全组生效。' : '');
  const options = defs.map((m) => {
    const unavailable = !metricAvailable(m, configLane, capabilities);
    const checked = keys.has(m.key) && !unavailable;
    const ruleText = metricRuleText(m.key, ruleDoc, configLane);
    return `<label class="lm-option${unavailable ? ' is-disabled' : ''}">
      <input type="checkbox" data-lm-option="${esc(m.key)}"${checked ? ' checked' : ''}${unavailable ? ' data-lm-unavailable disabled' : disabled}>
      <span><b>${esc(m.label)}</b>${unavailable ? `<small>${esc(m.reason || '暂无数据')}</small>` : ''}<small class="lm-rule">${esc(ruleText)}</small></span>
    </label>`;
  }).join('');
  const count = defs.filter((m) => keys.has(m.key) && metricAvailable(m, configLane, capabilities)).length;
  return `<div class="lm-picker" data-lm-picker data-lm-id="${esc(id)}" data-lm-lane="${esc(configLane)}"${busy ? ' aria-busy="true"' : ''}>
    <button type="button" class="control lm-picker-btn" data-lm-toggle aria-expanded="false" aria-controls="${esc(id)}-pop">
      自定义指标 <span class="lm-picker-count" data-lm-count>${count}</span>
    </button>
    <div class="lm-pop" id="${esc(id)}-pop" data-lm-pop hidden>
      <div class="lm-pop-head"><b>${esc(displayLane || lane)} · 对比指标</b><small>默认可改，勾选后保存全组生效</small></div>
      <div class="lm-pop-list">${options}</div>
      <div class="lm-pop-foot">
        <button type="button" class="control" data-lm-reset${disabled}>恢复默认</button>
        <button type="button" class="control" data-lm-reload${error?.status === 409 ? '' : ' hidden'}${disabled}>读取最新规则</button>
        <button type="button" class="primary" data-lm-done${disabled}>保存</button>
      </div>
      <p class="lm-feedback" data-lm-feedback role="status" aria-live="polite"${error ? ' data-tone="error"' : ''}${message ? '' : ' hidden'}>${esc(message)}</p>
    </div>
    <span class="lm-announcement" data-lm-announcement role="status" aria-live="polite"></span>
  </div>`;
}

export function bindPicker({ root, apiBase = DEFAULT_API_BASE, getState, onSaved, onError, onRulesLoaded, idPrefix = '' }) {
  if (!root) return () => {};
  const api = String(apiBase || DEFAULT_API_BASE).replace(/\/$/, '');
  const owns = (picker) => Boolean(picker) && (!idPrefix || picker.querySelector('[data-lm-pop]')?.id.startsWith(idPrefix));
  const current = (picker) => [...root.querySelectorAll('[data-lm-id]')].find((node) => node.dataset.lmId === picker.dataset.lmId) || picker;
  let pending = false;
  const feedback = (picker, message, tone = 'info') => {
    const node = current(picker).querySelector('[data-lm-feedback]');
    if (node) { node.textContent = message; node.hidden = !message; node.dataset.tone = tone; }
  };
  const selectedKeys = (picker) => [...picker.querySelectorAll('[data-lm-option]:checked')]
    .filter((box) => !box.hasAttribute('data-lm-unavailable')).map((box) => box.dataset.lmOption);
  const remember = (picker) => {
    const keys = selectedKeys(picker);
    const key = draftKey(picker.dataset.lmId, picker.dataset.lmLane);
    pickerDrafts.set(key, keys);
    if (pickerErrors.get(key)?.status !== 409) pickerErrors.delete(key);
    const count = picker.querySelector('[data-lm-count]');
    if (count) count.textContent = String(keys.length);
    feedback(picker, pickerErrors.get(key)?.message || '勾选尚未保存，保存后全组生效。');
    return keys;
  };
  const run = async (picker, operation, kind) => {
    if (pending || pickerJobs.has(picker.dataset.lmId)) return;
    pending = true;
    const { lmId: id, lmLane: lane } = picker.dataset;
    const key = draftKey(id, lane);
    pickerJobs.set(id, { lane, kind });
    picker.setAttribute('aria-busy', 'true');
    picker.querySelectorAll('button:not([data-lm-toggle]), input').forEach((el) => { el.disabled = true; });
    let succeeded = false;
    try { await operation(); succeeded = true; }
    catch (error) {
      pickerErrors.set(key, { message: error.message, status: error.status });
      const live = current(picker);
      const message = `${live.dataset.lmLane === lane ? '' : `${lane}：`}${error.message || '网络连接中断，请重试。'}`;
      feedback(live, message, 'error');
      const reload = live.querySelector('[data-lm-reload]');
      if (reload) reload.hidden = error.status !== 409;
      if (onError) onError(new Error(message));
    } finally {
      pending = false;
      pickerJobs.delete(id);
      const live = current(picker);
      live.removeAttribute('aria-busy');
      live.querySelectorAll('button, input').forEach((el) => { el.disabled = el.hasAttribute('data-lm-unavailable'); });
      if (succeeded && kind === 'save') {
        feedback(live, pickerDrafts.has(draftKey(id, live.dataset.lmLane)) ? '当前分路有未保存的勾选。' : '');
        live.querySelector('[data-lm-announcement]').textContent = `${lane}指标已保存，全组生效。`;
        if (live.dataset.lmLane === lane) {
          live.querySelector('[data-lm-pop]').hidden = true;
          live.querySelector('[data-lm-toggle]').setAttribute('aria-expanded', 'false');
          requestAnimationFrame(() => current(live).querySelector('[data-lm-toggle]')?.focus({ preventScroll: true }));
        }
      }
    }
  };
  const closePickers = (returnFocus = false) => {
    root.querySelectorAll('[data-lm-pop]:not([hidden])').forEach((pop) => {
      if (!owns(pop.closest('[data-lm-picker]'))) return;
      pop.hidden = true;
      const toggle = pop.closest('[data-lm-picker]')?.querySelector('[data-lm-toggle]');
      toggle?.setAttribute('aria-expanded', 'false');
      if (returnFocus) toggle?.focus({ preventScroll: true });
    });
  };
  const onClick = (event) => {
    const picker = event.target.closest('[data-lm-picker]');
    if (!picker) { closePickers(); return; }
    if (!owns(picker)) return;
    if (event.target.closest('[data-lm-toggle]')) {
      const pop = picker.querySelector('[data-lm-pop]');
      pop.hidden = !pop.hidden;
      picker.querySelector('[data-lm-toggle]').setAttribute('aria-expanded', String(!pop.hidden));
      return;
    }
    if (pending || pickerJobs.has(picker.dataset.lmId)) return;
    if (event.target.closest('[data-lm-reset]')) {
      const lane = ruleLaneKey(picker.dataset.lmLane || getState().lane);
      const defaults = VIEW_DEFAULTS[lane] || [];
      picker.querySelectorAll('[data-lm-option]').forEach((box) => { if (!box.disabled) box.checked = defaults.includes(box.dataset.lmOption); });
      remember(picker); return;
    }
    if (event.target.closest('[data-lm-reload]')) {
      run(picker, async () => {
        feedback(picker, '正在读取最新规则…');
        const { response, payload } = await timedJson(`${api}/api/v3/grade-rules`, { cache: 'no-store' });
        if (!response.ok) throw new Error(`规则读取失败（${response.status}），请重试。`);
        const doc = getState().doc;
        if (!doc) throw new Error('请先在页面中重试读取规则，再保存指标。');
        Object.assign(doc, payload);
        for (const [key, error] of pickerErrors) if (key.startsWith(`${picker.dataset.lmId}\u0000`) && error.status === 409) pickerErrors.delete(key);
        current(picker).querySelector('[data-lm-reload]').hidden = true;
        if (onRulesLoaded) await onRulesLoaded(payload);
        feedback(picker, '已读取最新规则，本次勾选已保留。请确认后保存。');
      }, 'reload');
      return;
    }
    if (event.target.closest('[data-lm-done]')) {
      const state = { ...getState(), lane: ruleLaneKey(picker.dataset.lmLane || getState().lane) };
      const keys = remember(picker);
      const key = draftKey(picker.dataset.lmId, picker.dataset.lmLane);
      run(picker, async () => {
        if (!state.doc) throw new Error('规则尚未读取，请先在页面中重试读取规则。勾选已保留。');
        feedback(picker, '正在保存…');
        const result = await saveViewMetrics({ apiBase: api, doc: state.doc, lane: state.lane, keys });
        pickerDrafts.delete(key); pickerErrors.delete(key);
        document.dispatchEvent(new CustomEvent('lane-metrics:saved', {
          detail: { lane: state.lane, viewMetrics: result.viewMetrics, revision: result.revision },
        }));
        if (onSaved) await onSaved(keys, result);
      }, 'save');
    }
  };
  const onChange = (event) => {
    const picker = event.target.closest?.('[data-lm-picker]');
    if (!pending && !pickerJobs.has(picker?.dataset.lmId) && event.target.matches?.('[data-lm-option]') && owns(picker)) remember(picker);
  };
  const onKeydown = (event) => {
    if (event.key === 'Escape' && root.querySelector('[data-lm-pop]:not([hidden])')) { event.preventDefault(); closePickers(true); }
  };
  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  root.addEventListener('keydown', onKeydown);
  return () => { root.removeEventListener('click', onClick); root.removeEventListener('change', onChange); root.removeEventListener('keydown', onKeydown); };
}

export async function saveViewMetrics({ apiBase = DEFAULT_API_BASE, doc, lane, keys }) {
  const base = String(apiBase || DEFAULT_API_BASE).replace(/\/$/, '');
  const configLane = ruleLaneKey(lane);
  if (!configLane) throw new Error('请先选择具体分路，再保存对比指标。');
  const viewMetrics = { ...((doc && doc.viewMetrics) || {}) };
  viewMetrics[configLane] = (keys || []).filter((key) => typeof key === 'string');
  const { response, payload } = await timedJson(`${base}/api/v3/grade-rules`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ revision: Number(doc?.revision) || 0, subjects: (doc && doc.subjects) || {}, viewMetrics }),
  });
  if (response.status === 409) {
    const error = new Error('规则已被其他人更新。本次勾选已保留，请读取最新规则后再保存。');
    error.status = 409; throw error;
  }
  if (!response.ok) throw new Error(payload.detail || `保存失败（${response.status}）`);
  if (!Number.isFinite(Number(payload.revision)) || Number(payload.revision) < 1) throw new Error('返回结果缺少规则版本，请读取最新规则后确认保存状态。');
  if (doc) { doc.revision = Number(payload.revision); doc.viewMetrics = viewMetrics; }
  return { revision: Number(payload.revision), viewMetrics, lane: configLane };
}

/* The deadline covers response headers AND response body; even a stalled reader releases the UI lock. */
async function timedJson(url, options) {
  const controller = new AbortController();
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('请求超时，勾选已保留，请重试。'));
      controller.abort();
    }, 12000);
  });
  const request = (async () => {
    let response;
    try { response = await fetch(url, { ...options, signal: controller.signal }); }
    catch { throw new Error('网络连接中断，勾选已保留，请重试。'); }
    let payload;
    try { payload = await response.json(); }
    catch { if (response.ok) throw new Error('返回内容无法读取，请读取最新规则后确认保存状态。'); payload = {}; }
    return { response, payload: payload || {} };
  })();
  try { return await Promise.race([request, deadline]); }
  finally { clearTimeout(timer); }
}
