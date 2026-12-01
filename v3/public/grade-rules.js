/* 评级规则设置页（2026-11）
 *
 * 赛训组自己维护「分路 × 字段」的 4 档评级阈值：卓越 / 优秀 / 达标 / 待提升。
 * 规则优先级最高——保存后，对局复盘的选手字段评级与经济档位都按这里取数。
 * 数据来自 GET/POST /api/v3/grade-rules，沿用 combo-pool 的 revision 乐观锁。
 *
 * 外壳（app.js）只给挂载点：<div data-gr-root></div>
 */
import { glyph } from './ui-icons.js';
import { currentCompetitionId, currentCompetitionName, saveSnapshot } from './rule-snapshots.js?v=20261124snap';

const DEFAULT_API_BASE = new URL('..', import.meta.url).pathname.replace(/\/$/, '');

const text = (value) => String(value ?? '').trim();
const defaultEsc = (value) => text(value).replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[ch]));

const LEVELS = [
  { level: 'elite', label: '卓越' },
  { level: 'good', label: '优秀' },
  { level: 'pass', label: '达标' },
  { level: 'low', label: '待提升' },
];
const SUBJECTS = [
  { key: '对抗路', label: '对抗路' },
  { key: '发育路', label: '发育路' },
  { key: '中路', label: '中路' },
  { key: '打野·坦野', label: '打野 · 坦野' },
  { key: '打野·野核', label: '打野 · 野核' },
  { key: '游走', label: '游走（辅助）' },
];
export function createGradeRulesPage(h = {}) {
  const esc = h.esc || defaultEsc;
  const API_BASE = h.API_BASE ?? DEFAULT_API_BASE;
  const icon = typeof h.icon === 'function' ? h.icon : () => '';
  const notify = typeof h.notify === 'function' ? h.notify : null;
  const LIST_URL = `${API_BASE}/api/v3/grade-rules`;
  const uid = 'gr-' + Math.random().toString(36).slice(2, 9);

  let root = null;
  let controller = null;
  let generation = 0;
  let liveNode = null;
  let bound = null;
  let defaults = null;             // 服务端返回的默认文档快照，供「恢复默认」用

  const state = { ready: false, loading: false, revision: 0, updatedAt: '', subjects: {}, viewMetrics: {}, saved: false };
  const ui = { subject: '游走', saving: false, notice: '', error: false, draft: null, onlyActive: false, minutesOpen: false, view: 'table' };

  /* ── 播报 ─────────────────────────────────────────────────────────── */
  function announce(message) {
    if (notify) { notify(message); return; }
    if (!liveNode || !liveNode.isConnected) {
      liveNode = document.createElement('div');
      liveNode.setAttribute('role', 'status');
      liveNode.setAttribute('aria-live', 'polite');
      liveNode.style.cssText = 'position:fixed;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
      document.body.append(liveNode);
    }
    liveNode.textContent = message;
  }
  function setNotice(message, { error = false, quiet = false } = {}) {
    ui.notice = text(message);
    ui.error = Boolean(error);
    paintStatus();
    if (!quiet && ui.notice) announce(ui.notice);
  }

  /* ── 数据 ─────────────────────────────────────────────────────────── */
  function applyPayload(payload) {
    if (!payload || typeof payload !== 'object') return;
    state.revision = Number(payload.revision) || 0;
    state.updatedAt = text(payload.updatedAt);
    state.subjects = payload.subjects && typeof payload.subjects === 'object' ? payload.subjects : {};
    state.viewMetrics = payload.viewMetrics && typeof payload.viewMetrics === 'object' ? payload.viewMetrics : {};
    state.saved = Boolean(payload.saved);
    // 服务端显式下发内置默认档位；保存过后 state.subjects 是上次保存值，不能当默认。
    if (!defaults) defaults = JSON.parse(JSON.stringify(payload.defaults || state.subjects));
    ui.draft = JSON.parse(JSON.stringify(state.subjects));
  }
  async function load({ quiet = false, keepNotice = false } = {}) {
    if (!root) return;
    const gen = ++generation;
    state.loading = true;
    if (!keepNotice) setNotice('正在读取评级规则…', { quiet: true });
    try {
      const response = await fetch(LIST_URL, { headers: { Accept: 'application/json' }, cache: 'no-store', signal: controller?.signal });
      if (!response.ok) throw new Error(`读取评级规则失败（${response.status}）`);
      const payload = await response.json();
      if (gen !== generation || !root) return;
      applyPayload(payload);
      state.ready = true;
      paintAll();
      if (!quiet) {
        const total = Object.values(state.subjects).reduce((n, fields) => n + Object.keys(fields || {}).length, 0);
        const active = Object.values(state.subjects).reduce(
          (n, fields) => n + Object.values(fields || {}).filter((r) => r.active !== false).length, 0);
        setNotice(state.saved ? `规则已读取：修订 ${state.revision}，${total} 个字段（${active} 个生效）。`
          : `已载入内置默认规则：${total} 个字段（${active} 个生效，其余列出但默认不生效）。改完点保存才会生效。`);
      }
      else if (!keepNotice) setNotice('', { quiet: true });
    } catch (error) {
      if (gen !== generation || !root || keepNotice) return;
      setNotice(error.message || '评级规则读取失败，请点「重新读取」重试。', { error: true });
    } finally {
      if (gen === generation) state.loading = false;
    }
  }
  async function save() {
    if (ui.saving || !ui.draft) return false;
    /* 保存前校验全部阈值：非数字 / 档位顺序错误都阻止提交，聚焦首个错误。 */
    if (!validateAll()) return false;
    ui.saving = true;
    paintFoot();
    try {
      const response = await fetch(LIST_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ revision: state.revision, subjects: ui.draft, viewMetrics: state.viewMetrics }),
      });
      if (response.status === 409) {
        const detail = await response.json().catch(() => ({}));
        throw new Error(text(detail.detail) || '保存冲突：规则已被其他人修改，请点「重新读取」后再试。');
      }
      if (!response.ok) {
        const detail = await response.json().catch(() => ({}));
        throw new Error(text(detail.detail) || `保存失败（${response.status}）`);
      }
      const payload = await response.json().catch(() => ({}));
      state.revision = Number(payload.revision) || state.revision + 1;
      state.updatedAt = text(payload.updatedAt) || new Date().toISOString();
      state.subjects = JSON.parse(JSON.stringify(ui.draft));
      state.saved = true;
      setNotice(`规则已保存并生效（修订 ${state.revision}）。`);
      document.dispatchEvent(new CustomEvent('grade-rules:saved'));
      return true;
    } catch (error) {
      setNotice(error.message || '保存失败，请稍后重试。', { error: true });
      return false;
    } finally {
      ui.saving = false;
      paintFoot();
    }
  }

  /** 先把草稿保存并生效，再把整份评级规则打包到当前赛事快照。 */
  async function snapshotCurrent() {
    const compId = currentCompetitionId();
    if (!compId) { setNotice('请先在顶栏选择赛事，再保存快照。', { error: true }); return; }
    if (!(await save())) return;
    try {
      const result = await saveSnapshot('grade_rules', compId, '规则设置 · 赛事快照', API_BASE);
      setNotice(`已把评级规则存到「${currentCompetitionName() || compId}」快照（第 ${result.revision} 版）。`);
    } catch (error) {
      setNotice(error.message || '赛事快照保存失败。', { error: true });
    }
  }

  /* ── 草稿编辑 ─────────────────────────────────────────────────────── */
  function fieldsOf(subject) {
    // 字段顺序完全由后端规则文档决定（已列全 FIELDS），前端不再硬编码清单。
    return Object.keys(ui.draft?.[subject] || {});
  }
  function activeCount(subject) {
    return Object.values(ui.draft?.[subject] || {}).filter((r) => r?.active !== false).length;
  }
  function setActive(subject, field, checked) {
    const rule = ui.draft?.[subject]?.[field];
    if (!rule) return;
    rule.active = Boolean(checked);
    if (ui.onlyActive) { paintTable(); paintMinutes(); }
    else {
      const holder = root?.querySelector(`[data-gr-active="${field}"]`)?.closest('[data-gr-rule], tr');
      holder?.classList.toggle('is-off', !rule.active);
    }
    paintTabs(); paintFoot();
  }
  function setAllActive(checked) {
    if (ui.saving) return;
    const fields = ui.draft?.[ui.subject] || {};
    Object.values(fields).forEach((rule) => { rule.active = Boolean(checked); });
    /* 「全部停用」后若仍只看生效，会得到没有解释的空表。
       自动回到全量视图，让教练能立刻重新勾选。 */
    if (!checked) ui.onlyActive = false;
    paintTable(); paintMinutes(); paintTabs(); paintFoot();
    announce(`「${SUBJECTS.find((s) => s.key === ui.subject)?.label || ui.subject}」已${checked ? '全部生效' : '全部停用'}（仅当前分路，还没保存）`);
  }
  function setThreshold(subject, field, index, value) {
    const rule = ui.draft?.[subject]?.[field];
    if (!rule) return;
    if (!Array.isArray(rule.thresholds)) rule.thresholds = [null, null, null];
    const raw = text(value);
    /* 空值代表「未配置」，不能 Number('') 悄悄变成真实 0。
       保存前会明确拦截未配置项，避免向后端现有数值契约发送 null。 */
    rule.thresholds[index] = raw === '' ? null : Number(raw);
  }
  function resetSubject() {
    if (!defaults?.[ui.subject]) return;
    ui.draft[ui.subject] = JSON.parse(JSON.stringify(defaults[ui.subject]));
    paintTable(); paintMinutes();
    setNotice(`「${SUBJECTS.find((s) => s.key === ui.subject)?.label || ui.subject}」已恢复默认阈值（还没保存）。`);
  }
  function dirty() {
    return JSON.stringify(ui.draft) !== JSON.stringify(state.subjects);
  }

  /* ── 渲染 ─────────────────────────────────────────────────────────── */
  const SUBJECT_ICON = ['shield', 'pick', 'heroes', 'bp', 'compare', 'coach'];
  function subjectTabs() {
    return SUBJECTS.map((s, i) => {
      const count = Object.keys(ui.draft?.[s.key] || {}).length;
      const on = activeCount(s.key);
      return `<button type="button" class="gr-subject${s.key === ui.subject ? ' is-on' : ''}"
        data-gr-subject="${esc(s.key)}" aria-pressed="${s.key === ui.subject}">${glyph(SUBJECT_ICON[i] || 'heroes', { size: 16 })}${esc(s.label)}<span class="gr-tab-count" title="${on} 个生效 / 共 ${count} 个字段">${on}/${count}</span></button>`;
    }).join('');
  }
  function paintTabs() {
    root?.querySelectorAll('[data-gr-subject]').forEach((node) => {
      const key = node.dataset.grSubject;
      const on = key === ui.subject;
      node.setAttribute('aria-pressed', String(on));
      node.classList.toggle('is-on', on);
      // 字段数由后端数据决定，load 完成后补画（首屏 html() 时 draft 还没到）。
      const count = Object.keys(ui.draft?.[key] || {}).length;
      const active = activeCount(key);
      const badge = node.querySelector('.gr-tab-count');
      if (badge) {
        badge.textContent = `${active}/${count}`;
        badge.title = `${active} 个生效 / 共 ${count} 个字段`;
      }
    });
  }
  function paintTable() {
    const body = root?.querySelector('[data-gr-tbody]');
    const cards = root?.querySelector('[data-gr-cards]');
    if (!body || !cards || !ui.draft) return;
    const subject = ui.subject;
    const allFields = fieldsOf(subject);
    const isCards = ui.view === 'cards';
    const target = isCards ? cards : body;
    /* 两套视图共用同一批 data-* 控件：只渲染当前视图，避免隐藏副本产生重复 id。 */
    if (isCards) body.innerHTML = ''; else cards.innerHTML = '';
    if (!allFields.length) {
      target.innerHTML = isCards
        ? '<p class="gr-empty">这个评分主体还没有字段。请点「恢复本分路默认」。</p>'
        : '<tr><td colspan="7" class="gr-empty">这个评分主体还没有字段。请点「恢复本分路默认」。</td></tr>';
      if (isCards) { cards.scrollLeft = 0; syncCardNav(); }
      paintView();
      return;
    }
    const fields = ui.onlyActive
      ? allFields.filter((field) => ui.draft[subject][field]?.active !== false)
      : allFields;
    const rules = fields.map((field) => {
      const rule = ui.draft[subject][field];
      const label = rule.label || field;
      const t = Array.isArray(rule.thresholds) ? rule.thresholds : [];
      /* 补刀按分钟定档时，四档阈值不参与评级；折叠分钟表挂在该字段内部。 */
      const minuteTable = field === 'cs' && rule.minuteStandard
        && typeof rule.minuteStandard === 'object' && Object.keys(rule.minuteStandard).length > 0;
      return {
        subject, field, rule, label, thresholds: t, minuteTable,
        minuteCount: minuteTable ? Object.keys(rule.minuteStandard).length : 0,
        down: rule.direction === 'down',
        unit: rule.unit || '',
        estimate: rule.estimate
          ? '<span class="gr-estimate" title="营地卡片无公开基准，默认阈值仅供参考，请按实战数据校准">待校准</span>' : '',
        source: rule.source === 'tile'
          ? '<small class="gr-src gr-src-tile">营地卡片</small>' : '<small class="gr-src">基础字段</small>',
        on: rule.active !== false,
      };
    });
    target.innerHTML = (isCards ? rules.map(ruleCardHtml) : rules.map(ruleRowHtml)).join('')
      || (isCards
        ? '<p class="gr-empty gr-filter-empty">当前分路没有生效字段。取消「只看生效」可查看并重新勾选。</p>'
        : '<tr><td colspan="7" class="gr-empty gr-filter-empty">当前分路没有生效字段。取消「只看生效」可查看并重新勾选。</td></tr>');
    const title = root.querySelector('[data-gr-subject-title]');
    if (title) title.textContent = SUBJECTS.find((s) => s.key === ui.subject)?.label || ui.subject;
    const toggle = root.querySelector('[data-gr-only-active]');
    if (toggle) toggle.checked = ui.onlyActive;
    const toggleLabel = root.querySelector('[data-gr-only-active-label]');
    if (toggleLabel) toggleLabel.textContent = `只看生效 (${activeCount(subject)}/${allFields.length})`;
    if (isCards) { cards.scrollLeft = 0; syncCardNav(); }
    paintView();
  }
  function cardStep() {
    const cards = root?.querySelector('[data-gr-cards]');
    const first = cards?.firstElementChild;
    if (!cards || !first) return 0;
    const gap = parseFloat(getComputedStyle(cards).columnGap || getComputedStyle(cards).gap) || 0;
    return first.getBoundingClientRect().width + gap;
  }
  function cardIndex() {
    const cards = root?.querySelector('[data-gr-cards]');
    const step = cardStep();
    return step > 0 ? Math.min(Math.max(Math.round((cards?.scrollLeft || 0) / step), 0), Math.max((cards?.children.length || 1) - 1, 0)) : 0;
  }
  function syncCardNav() {
    const cards = root?.querySelector('[data-gr-cards]');
    const count = cards?.children.length || 0;
    const index = cardIndex();
    const label = root?.querySelector('[data-gr-card-count]');
    if (label) label.textContent = `${count ? index + 1 : 0} / ${count}`;
    const prev = root?.querySelector('[data-gr-card-prev]');
    const next = root?.querySelector('[data-gr-card-next]');
    if (prev) prev.disabled = index <= 0;
    if (next) next.disabled = count === 0 || index >= count - 1;
  }
  function scrollCard(delta) {
    const cards = root?.querySelector('[data-gr-cards]');
    if (!cards) return;
    const target = Math.min(Math.max(cardIndex() + delta, 0), Math.max(cards.children.length - 1, 0));
    cards.scrollTo({ left: target * cardStep(), behavior: 'smooth' });
    syncCardNav();
  }
  function inCards(event) {
    const cards = root?.querySelector('[data-gr-cards]');
    return Boolean(cards && event.target instanceof Node && cards.contains(event.target));
  }
  function onCardScroll(event) {
    if (event.target !== root?.querySelector('[data-gr-cards]')) return;
    syncCardNav();
  }
  /* 触摸/滚轮滑动结束后补一次同步，兼容不派发 scroll 的 WebView。 */
  function onCardGesture(event) {
    if (!inCards(event)) return;
    window.setTimeout(syncCardNav, 120);
  }
  function onCardKey(event) {
    if (!inCards(event) || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    scrollCard(event.key === 'ArrowLeft' ? -1 : 1);
  }
  function paintView() {
    const tableWrap = root?.querySelector('[data-gr-table-wrap]');
    const carousel = root?.querySelector('[data-gr-carousel]');
    if (tableWrap) tableWrap.hidden = ui.view === 'cards';
    if (carousel) carousel.hidden = ui.view !== 'cards';
    root?.querySelectorAll('[data-gr-view]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.grView === ui.view));
    });
  }
  function minuteToggleMarkup(count) {
    return `<button type="button" class="gr-minute-toggle" data-gr-minute-toggle="${count}"
      aria-expanded="${ui.minutesOpen}" aria-controls="${uid}-minutes-panel">
      <span>按分钟标准评级</span>
      <small class="gr-minute-toggle-meta">${count} 个分钟档 · ${ui.minutesOpen ? '收起' : '展开'}</small>
      <svg class="gr-chev" viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>`;
  }
  function directionMarkup(down) {
    return `<span class="gr-dir ${down ? 'is-down' : 'is-up'}" title="${down ? '数值越低评级越高' : '数值越高评级越高'}">${down ? '↓ 越低越好' : '↑ 越高越好'}<small class="gr-direction-help">${down ? '卓越 ≤ 达标' : '卓越 ≥ 达标'}</small></span>`;
  }
  function activeInput(d) {
    return `<input type="checkbox" class="gr-active" data-gr-active="${esc(d.field)}"
      ${d.on ? 'checked' : ''} aria-label="启用字段「${esc(d.label)}」">`;
  }
  function ruleRowHtml(d) {
    const cells = d.minuteTable
      ? `<td colspan="3" class="gr-minute-mode">${minuteToggleMarkup(d.minuteCount)}</td>`
      : levelInputs(d.subject, d.field, d.thresholds);
    return `<tr data-gr-rule="${esc(d.field)}" class="${d.on ? '' : 'is-off'}">
      <th scope="row">${esc(d.label)}${d.estimate}${d.source}</th>
      <td class="gr-active-cell">${activeInput(d)}<span class="visually-hidden">${d.on ? '已生效' : '未生效'}</span></td>
      <td>${directionMarkup(d.down)}</td>
      ${cells}
      <td><span class="gr-unit">${esc(d.unit)}</span></td>
    </tr>${d.minuteTable ? `<tr class="gr-minute-row"${ui.minutesOpen ? '' : ' hidden'}><td colspan="7"><div id="${uid}-minutes-panel" data-gr-minute-panel></div></td></tr>` : ''}`;
  }
  function ruleCardHtml(d) {
    const levels = d.minuteTable
      ? `<div class="gr-card-minute">${minuteToggleMarkup(d.minuteCount)}</div>`
      : levelFields(d.subject, d.field, d.thresholds);
    return `<article class="gr-card${d.on ? '' : ' is-off'}" data-gr-rule="${esc(d.field)}" role="listitem">
      <header class="gr-card-head">
        <div class="gr-card-title"><h3>${esc(d.label)}${d.estimate}${d.source}</h3>${directionMarkup(d.down)}</div>
        <label class="gr-card-active">${activeInput(d)}<span>${d.on ? '已生效' : '未生效'}</span></label>
      </header>
      <div class="gr-card-levels">${levels}</div>
      <div class="gr-card-unit">单位 <b>${esc(d.unit || '—')}</b></div>
      ${d.minuteTable ? `<div class="gr-minute-block" data-gr-minute-wrap${ui.minutesOpen ? '' : ' hidden'}>
        <div id="${uid}-minutes-panel" data-gr-minute-panel></div></div>` : ''}
    </article>`;
  }
  function levelField(subject, field, thresholds, i, showLabel) {
    const lv = LEVELS[i];
    const id = `${uid}-${subject}-${field}-${lv.level}`.replace(/[^\w-]/g, '-');
    const value = thresholds[i];
    const configured = value !== null && value !== undefined && text(value) !== '';
    const caption = showLabel
      ? `<span class="gr-lv gr-lv-${lv.level}">${esc(lv.label)}</span>`
      : `<span class="visually-hidden">${esc(lv.label)}阈值</span>`;
    return `<label class="gr-th-field" for="${id}">${caption}
      <input id="${id}" type="text" inputmode="decimal" data-gr-th="${esc(field)}" data-gr-index="${i}"
        value="${configured ? esc(value) : ''}" placeholder="未配置" aria-invalid="false"
        aria-label="${esc(lv.label)}阈值${configured ? '' : '，未配置'}"></label>`;
  }
  function levelInputs(subject, field, thresholds) {
    return LEVELS.slice(0, 3).map((lv, i) => `<td>${levelField(subject, field, thresholds, i, false)}</td>`).join('');
  }
  function levelFields(subject, field, thresholds) {
    return LEVELS.slice(0, 3).map((lv, i) => levelField(subject, field, thresholds, i, true)).join('');
  }
  /* 补刀是特殊的「按局时长匹配」指标：分钟表与四档阈值并存，
     规则里保留 minuteStandard，保存后对局页按 minutes 选档（不足 19 分钟按 18 分钟）。 */
  function minutePanelHtml() {
    const rule = ui.draft?.[ui.subject]?.cs;
    if (!rule || !rule.minuteStandard || typeof rule.minuteStandard !== 'object') return '';
    const rows = Object.entries(rule.minuteStandard)
      .map(([minute, val]) => [Number(minute), val])
      .filter(([minute]) => Number.isFinite(minute))
      .sort((a, b) => a[0] - b[0]);
    if (!rows.length) return '';
    const cells = rows.map(([minute, val]) => `<tr>
      <th scope="row">${esc(minute)} 分钟</th>
      <td><input type="text" inputmode="numeric" data-gr-minute-val="${esc(minute)}"
        value="${esc(val)}" aria-label="${esc(minute)} 分钟标准补刀数"></td>
      <td><button type="button" class="control gr-minute-del" data-gr-minute-del="${esc(minute)}"
        aria-label="删除 ${esc(minute)} 分钟标准">删除</button></td>
    </tr>`).join('');
    return `<section class="gr-minutes" aria-label="按分钟标准">
      <p class="gr-minutes-note">发育路 / 对抗路：高于标准显示金色，低于显示红色，等于显示蓝色「达标」；中路固定蓝色参考。
      不足 19 分钟统一按 18 分钟档，可继续添加 21、22、23… 分钟。</p>
      <div class="gr-table-wrap" tabindex="0" role="region" aria-labelledby="${uid}-minutes-cap">
        <table class="gr-table gr-minute-table"><thead><tr>
          <th scope="col">比赛分钟</th><th scope="col">标准补刀数</th><th scope="col">操作</th>
        </tr></thead><tbody>${cells}</tbody></table>
      </div>
      <div class="gr-minute-add">
        <label>分钟<input type="text" inputmode="numeric" data-gr-minute-new-min aria-label="新分钟"></label>
        <label>标准补刀数<input type="text" inputmode="numeric" data-gr-minute-new-val aria-label="新标准补刀数"></label>
        <button type="button" class="control" data-gr-minute-add>添加分钟档</button>
      </div>
    </section>`;
  }
  function paintMinutes() {
    const node = root?.querySelector('[data-gr-minute-panel]');
    if (node) node.innerHTML = minutePanelHtml();
  }
  function setMinuteValue(minute, value) {
    const table = ui.draft?.[ui.subject]?.cs?.minuteStandard;
    if (!table) return;
    table[String(minute)] = value;
  }
  function addMinute() {
    const minInput = root?.querySelector('[data-gr-minute-new-min]');
    const valInput = root?.querySelector('[data-gr-minute-new-val]');
    const minute = Number(text(minInput?.value));
    const value = Number(text(valInput?.value));
    if (!Number.isInteger(minute) || minute < 1 || minute > 240
        || !Number.isFinite(value) || value < 0) {
      setNotice('分钟填 1–240 的整数，标准补刀数填非负数字。', { error: true });
      return;
    }
    setMinuteValue(minute, Math.round(value));
    paintMinutes(); paintFoot();
    announce(`已添加 ${minute} 分钟补刀标准（还没保存）`);
  }
  function paintStatus() {
    const node = root?.querySelector('[data-gr-status]');
    if (!node) return;
    node.textContent = ui.notice;
    node.classList.toggle('is-error', ui.error);
    node.hidden = !ui.notice;
  }
  function paintFoot() {
    const save = root?.querySelector('[data-gr-save]');
    if (save) {
      save.disabled = ui.saving || !dirty();
      save.innerHTML = `${glyph('pick', { size: 18 })}<span>${ui.saving ? '保存中…' : '保存并生效'}</span>`;
    }
    const reset = root?.querySelector('[data-gr-reset]');
    if (reset) reset.disabled = ui.saving;
    const rev = root?.querySelector('[data-gr-rev]');
    if (rev) {
      const isDirty = dirty();
      rev.textContent = ui.saving ? '保存中…'
        : isDirty ? '有未保存更改'
          : state.saved ? `已保存 · 修订 ${state.revision}` : '内置默认 · 尚未保存';
      rev.classList.toggle('is-saved', state.saved && !isDirty && !ui.saving);
      rev.classList.toggle('is-dirty', isDirty || ui.saving);
    }
  }
  function paintAll() {
    paintTabs(); paintTable(); paintMinutes(); paintStatus(); paintFoot();
  }

  /* ── 页面骨架：静态标记 + 事件委托，无内联脚本 ───────────────────── */
  function html() {
    return `<div class="gr-page">
      <section class="section gr-lead">
        <div class="section-heading"><div><h1>规则设置</h1></div>
          <div class="gr-lead-actions">
            <button type="button" class="control" data-gr-snapshot>${glyph('export', { size: 18 })}存为当前赛事快照</button>
            <button type="button" class="control" data-gr-reload>${glyph('refresh', { size: 18 })}重新读取</button>
          </div></div>
        <span class="gr-rev" id="${uid}-save-state" data-gr-rev role="status" aria-live="polite"></span>
        <p class="gr-status" data-gr-status hidden></p>
      </section>

      <section class="section gr-editor">
        <div class="gr-toolbar">
          <div class="gr-subjects" role="group" aria-label="选择评分主体">${subjectTabs()}</div>
          <div class="gr-toolbar-actions">
            <div class="gr-view-switch" role="group" aria-label="规则展示方式">
              <button type="button" data-gr-view="table" aria-pressed="true">表格</button>
              <button type="button" data-gr-view="cards" aria-pressed="false">卡片</button>
            </div>
            <label class="gr-only-active"><input type="checkbox" data-gr-only-active><span data-gr-only-active-label>只看生效</span></label>
            <button type="button" class="control" data-gr-all-on title="将当前分路的全部字段设为生效">${glyph('pick', { size: 18 })}本分路全部生效</button>
            <button type="button" class="control" data-gr-all-off title="只停用当前分路的全部字段，并回到全量视图">${glyph('ban', { size: 18 })}本分路全部停用</button>
          </div>
        </div>
        <div class="gr-table-wrap" data-gr-table-wrap tabindex="0" role="region" aria-labelledby="${uid}-table-cap">
          <table class="gr-table">
            <caption id="${uid}-table-cap" class="visually-hidden"><span data-gr-subject-title>游走</span> 的评级阈值</caption>
            <thead><tr>
              <th scope="col">字段</th><th scope="col" title="勾上才生效">生效</th><th scope="col">方向</th>
              <th scope="col"><span class="gr-lv gr-lv-elite">卓越</span></th>
              <th scope="col"><span class="gr-lv gr-lv-good">优秀</span></th>
              <th scope="col"><span class="gr-lv gr-lv-pass">达标</span></th>
              <th scope="col">单位</th>
            </tr></thead>
            <tbody data-gr-tbody></tbody>
          </table>
        </div>
        <div class="gr-carousel" data-gr-carousel hidden>
          <div class="gr-card-nav" role="group" aria-label="切换字段卡片">
            <button type="button" class="control" data-gr-card-prev aria-label="上一张字段卡片">‹</button>
            <span data-gr-card-count aria-live="polite">1 / 1</span>
            <button type="button" class="control" data-gr-card-next aria-label="下一张字段卡片">›</button>
          </div>
          <div class="gr-cards" data-gr-cards tabindex="0" role="list" aria-label="评级阈值卡片，左右滑动切换"></div>
        </div>
        <div class="gr-foot">
          <button type="button" class="control" data-gr-reset>${glyph('refresh', { size: 18 })}恢复本分路默认</button>
          <button type="button" class="primary" data-gr-save disabled>${glyph('pick', { size: 18 })}<span>保存并生效</span></button>
        </div>
      </section>
    </div>`;
  }

  /* ── 事件 ─────────────────────────────────────────────────────────── */
  function onClick(event) {
    if (event.target.closest('[data-gr-card-prev]')) { scrollCard(-1); return; }
    if (event.target.closest('[data-gr-card-next]')) { scrollCard(1); return; }
    const view = event.target.closest('[data-gr-view]');
    if (view) {
      ui.view = text(view.dataset.grView) === 'cards' ? 'cards' : 'table';
      paintTable(); paintMinutes(); paintFoot();
      return;
    }
    const tab = event.target.closest('[data-gr-subject]');
    if (tab) {
      ui.subject = text(tab.dataset.grSubject);
      ui.minutesOpen = false;
      paintTabs(); paintTable(); paintMinutes();
      announce(`已切换到${SUBJECTS.find((s) => s.key === ui.subject)?.label || ui.subject}`);
      return;
    }
    const minuteToggle = event.target.closest('[data-gr-minute-toggle]');
    if (minuteToggle) {
      ui.minutesOpen = !ui.minutesOpen;
      minuteToggle.setAttribute('aria-expanded', String(ui.minutesOpen));
      const meta = minuteToggle.querySelector('.gr-minute-toggle-meta');
      if (meta) meta.textContent = `${minuteToggle.dataset.grMinuteToggle} 个分钟档 · ${ui.minutesOpen ? '收起' : '展开'}`;
      const row = minuteToggle.closest('tr')?.nextElementSibling;
      if (row?.classList.contains('gr-minute-row')) row.hidden = !ui.minutesOpen;
      const cardPanel = minuteToggle.closest('[data-gr-rule]')?.querySelector('[data-gr-minute-wrap]');
      if (cardPanel) cardPanel.hidden = !ui.minutesOpen;
      if (ui.minutesOpen) paintMinutes();
      return;
    }
    if (event.target.closest('[data-gr-reload]')) { load(); return; }
    if (event.target.closest('[data-gr-snapshot]')) { snapshotCurrent(); return; }
    if (event.target.closest('[data-gr-all-on]')) { setAllActive(true); return; }
    if (event.target.closest('[data-gr-all-off]')) { setAllActive(false); return; }
    if (event.target.closest('[data-gr-reset]')) { resetSubject(); paintFoot(); return; }
    if (event.target.closest('[data-gr-minute-add]')) { addMinute(); return; }
    const del = event.target.closest('[data-gr-minute-del]');
    if (del) {
      const minute = text(del.dataset.grMinuteDel);
      const table = ui.draft?.[ui.subject]?.cs?.minuteStandard;
      if (table && Object.prototype.hasOwnProperty.call(table, minute)) {
        delete table[minute];
        paintMinutes(); paintFoot();
        announce(`已删除 ${minute} 分钟补刀标准（还没保存）`);
      }
      return;
    }
    if (event.target.closest('[data-gr-save]')) { save(); return; }
  }
  function onInput(event) {
    const minuteInput = event.target.closest('[data-gr-minute-val]');
    if (minuteInput) {
      const value = Number(text(minuteInput.value));
      if (Number.isFinite(value) && value >= 0) {
        setMinuteValue(text(minuteInput.dataset.grMinuteVal), Math.round(value));
        if (ui.error) setNotice('', { quiet: true });
        paintFoot();
      }
      return;
    }
    const input = event.target.closest('[data-gr-th]');
    if (!input) return;
    // 输入时只更新草稿、清错误，不重画表格（避免丢焦点/光标）；保存时才校验数值。
    setThreshold(ui.subject, text(input.dataset.grTh), Number(input.dataset.grIndex), input.value);
    if (ui.error) setNotice('', { quiet: true });
    paintFoot();
  }
  /* 单个阈值输入的校验：非空数字 + 档位顺序（up 递减 / down 递增由方向决定）。
     视觉用 .is-invalid，程序态用 aria-invalid，二者同步（见 accessible-error-announcement）。 */
  function validateInput(input) {
    const field = text(input.dataset.grTh);
    const index = Number(input.dataset.grIndex);
    const rule = ui.draft?.[ui.subject]?.[field];
    const number = Number(input.value);
    let bad = text(input.value) === '' || !Number.isFinite(number);
    if (!bad && rule) {
      // 同一行的三档按 index 相邻比较：up 要求 t0≥t1≥t2；down 要求 t0≤t1≤t2。
      const row = input.closest('[data-gr-rule], tr');
      const siblings = row ? [...row.querySelectorAll('[data-gr-th]')] : [];
      const values = siblings.map((n) => text(n.value) === '' ? NaN : Number(n.value));
      const down = rule.direction === 'down';
      if (index > 0 && Number.isFinite(values[index - 1])) {
        bad = down ? values[index - 1] > number : values[index - 1] < number;
      }
      if (index < 2 && Number.isFinite(values[index + 1])) {
        bad = bad || (down ? number > values[index + 1] : number < values[index + 1]);
      }
    }
    input.classList.toggle('is-invalid', Boolean(bad));
    input.setAttribute('aria-invalid', bad ? 'true' : 'false');
    return !bad;
  }
  function validateAll() {
    if (!root) return true;
    // 未勾选生效的字段不参与评级口径，阈值留空也不拦保存。
    const inputs = [...root.querySelectorAll('[data-gr-th]')].filter((input) => {
      const field = text(input.dataset.grTh);
      return ui.draft?.[ui.subject]?.[field]?.active !== false;
    });
    const bad = inputs.filter((input) => !validateInput(input));
    if (bad.length) {
      bad[0].focus();
      return false;
    }
    // 后端现有契约要求每个字段恰好 3 个数字；未配置必须显式补值，
    // 想表达真实 0 就输入 0，不能把空值静默转换成 0。
    for (const [subject, fields] of Object.entries(ui.draft || {})) {
      for (const [field, rule] of Object.entries(fields || {})) {
        if (!rule) continue;
        const ts = rule.thresholds;
        if (!Array.isArray(ts) || ts.length !== 3
            || !ts.every((v) => v !== null && v !== undefined && text(v) !== '' && Number.isFinite(Number(v)))) {
          setNotice(`${subject} · ${rule?.label || field} 有未配置或非数字阈值；请填写数字，真实 0 请输入 0。`, { error: true });
          if (subject === ui.subject) {
            const first = [...root.querySelectorAll(`[data-gr-th="${field}"]`)]
              .find((input) => text(input.value) === '');
            (first || root.querySelector(`[data-gr-th="${field}"]`))?.focus();
          }
          return false;
        }
        const [a, b, c] = ts.map(Number);
        const ok = rule.direction === 'down' ? (a <= b && b <= c) : (a >= b && b >= c);
        if (ok) continue;
        if (subject === ui.subject) {
          root.querySelector(`[data-gr-th="${field}"]`)?.focus();
        }
        setNotice(`${subject} · ${field} 的阈值顺序与档位方向不符（${rule.direction === 'down' ? '卓越应≤达标' : '卓越应≥达标'}）`, { error: true });
        return false;
      }
    }
    // 补刀分钟表：至少一档，分钟 1–240，标准值非负数字。
    for (const subject of ['对抗路', '发育路', '中路']) {
      const table = ui.draft?.[subject]?.cs?.minuteStandard;
      if (!table || typeof table !== 'object' || !Object.keys(table).length) {
        setNotice(`${subject} 的补刀分钟标准不能为空。`, { error: true });
        return false;
      }
      for (const [minute, value] of Object.entries(table)) {
        const m = Number(minute), v = Number(value);
        if (!Number.isInteger(m) || m < 1 || m > 240 || !Number.isFinite(v) || v < 0) {
          setNotice(`${subject} · ${minute} 分钟的补刀标准不合法。`, { error: true });
          return false;
        }
      }
    }
    return true;
  }
  function onChange(event) {
    const active = event.target.closest('[data-gr-active]');
    if (active) {
      setActive(ui.subject, text(active.dataset.grActive), active.checked);
      return;
    }
    const only = event.target.closest('[data-gr-only-active]');
    if (only) {
      ui.onlyActive = Boolean(only.checked);
      paintTable(); paintMinutes();
      return;
    }
    const input = event.target.closest('[data-gr-th]');
    if (!input) return;
    validateInput(input);
    if (!input.classList.contains('is-invalid') && ui.error) setNotice('', { quiet: true });
  }
  function onBlur(event) {
    const minuteInput = event.target.closest('[data-gr-minute-val]');
    if (minuteInput) {
      const value = Number(text(minuteInput.value));
      const bad = !Number.isFinite(value) || value < 0;
      minuteInput.classList.toggle('is-invalid', bad);
      minuteInput.setAttribute('aria-invalid', bad ? 'true' : 'false');
      return;
    }
    const input = event.target.closest('[data-gr-th]');
    if (input) validateInput(input);
  }
  const onSnapshotRestored = (event) => {
    if (event.detail?.module === 'grade_rules') load({ quiet: true });
  };
  function bind(node) {
    if (bound === node) return;
    document.addEventListener('rule-snapshots:restored', onSnapshotRestored);
    if (bound) dispose();
    bound = node;
    node.addEventListener('click', onClick);
    node.addEventListener('input', onInput);
    node.addEventListener('change', onChange);
    node.addEventListener('focusout', onBlur);
    /* scroll 不冒泡，用捕获监听卡片容器的横向滚动来同步「第几张」。 */
    node.addEventListener('scroll', onCardScroll, true);
    node.addEventListener('wheel', onCardGesture, { passive: true, capture: true });
    node.addEventListener('pointerup', onCardGesture, true);
    node.addEventListener('touchend', onCardGesture, true);
    node.addEventListener('keydown', onCardKey);
  }
  function dispose() {
    document.removeEventListener('rule-snapshots:restored', onSnapshotRestored);
    if (bound) {
      bound.removeEventListener('click', onClick);
      bound.removeEventListener('input', onInput);
      bound.removeEventListener('change', onChange);
      bound.removeEventListener('focusout', onBlur);
      bound.removeEventListener('scroll', onCardScroll, true);
      bound.removeEventListener('wheel', onCardGesture, true);
      bound.removeEventListener('pointerup', onCardGesture, true);
      bound.removeEventListener('touchend', onCardGesture, true);
      bound.removeEventListener('keydown', onCardKey);
      bound = null;
    }
    controller?.abort();
    controller = null;
    root = null;
    defaults = null;
    ui.draft = null;
  }
  function mount(node, data) {
    if (!node) return;
    if (root && root !== node) dispose();
    root = node;
    if (data) applyPayload(data);
    root.innerHTML = html();
    bind(root);
    controller = new AbortController();
    paintAll();
    load();
  }
  function rerender() { paintAll(); }

  return { html, render: html, mount, bind, dispose, rerender, state, announce };
}

export default createGradeRulesPage;
