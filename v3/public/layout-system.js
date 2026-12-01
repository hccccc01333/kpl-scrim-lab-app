/* Presentation adapters for the existing page modules.
 * The adapters add a shared component vocabulary without moving controls,
 * recreating nodes, or touching their event handlers and business state.
 */
const COMPONENTS = {
  'ui-page-shell': '.page, .comp-page, .rc-page, .gr-page, .cp-page, .lt-page, .pf-page, .capv-page, .mo-page, .mn-page, .ds-page, .sh-page',
  'ui-page-header': '.page-header-unified, .arch-head, .rc-head',
  'ui-toolbar': '.archive-controls, .arch-bar, .tb-toolbar, .hero-filterbar, .capv-filters, .cp-toolbar, .gr-toolbar, .mo-toolbar, .mn-toolbar, .xw-controls',
  'ui-panel': '.section, .mo-panel, .pf-section, .rp-chart, .bps-panel, .pv-panel, .tb-panel, .ds-section, .help-card, .comp-card, .pbr-card',
  'ui-section-heading': '.section-heading, .rc-section-head, .pf-section-head, .pbr-section-title, .comp-section-head, .xw-sec-head, .mo-panel-head, .arch-team-head',
  'ui-tabs': '.rc-tabs, .capv-tabs, .gr-subjects, .cp-tabs, .thd-combo-tabs, .xw-tabs, .sx-tabs',
  'ui-action-group': '.intro-actions, .page-head-actions, .rc-panel-actions, .rc-read-actions, .rc-save-actions, .pf-head-actions, .cfg-tools',
  'ui-metric-strip': '.archive-summary, .arch-hero-stats, .pbr-kpis, .tb-stats',
  'ui-metric': '.archive-summary .mo-cell, .arch-hero-stat, .pbr-kpi, .tb-stat',
  'ui-data-scroll': '.table-wrap, .dx-table-wrap, .comp-table-wrap, .gr-table-wrap, .oe-table-wrap, .pf-table-wrap, .arch-table-wrap, .rc-table-wrap, .bps-table-wrap, .tp-table-wrap',
};

export function applyLayoutSystem(root, routeName) {
  if (!root || root.closest('.report-sheet--weekly') || routeName === 'weekly') return;
  root.dataset.uiRoute = routeName;
  for (const [component, selector] of Object.entries(COMPONENTS)) {
    for (const node of root.querySelectorAll(selector)) {
      if (component === 'ui-panel' && node.classList.contains('ui-page-header')) {
        node.classList.remove('ui-panel');
        continue;
      }
      if (!node.closest('dialog, .report-sheet--weekly, .report-page, .md-page')) node.classList.add(component);
    }
  }
  for (const node of root.querySelectorAll('.ui-data-scroll')) {
    if (node.closest('dialog, .report-sheet--weekly, .report-page')) continue;
    if (!node.hasAttribute('tabindex')) node.tabIndex = 0;
    if (!node.hasAttribute('role')) node.setAttribute('role', 'region');
    if (!node.hasAttribute('aria-label') && !node.hasAttribute('aria-labelledby')) {
      const label = node.querySelector('caption')?.textContent || node.closest('section')?.querySelector('h2, h3')?.textContent || '数据表格';
      node.setAttribute('aria-label', label.trim());
    }
  }
}
