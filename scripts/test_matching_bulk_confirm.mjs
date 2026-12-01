/** 匹配页侧栏「一键确认」回归：node scripts/test_matching_bulk_confirm.mjs */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const js = readFileSync(new URL('../v3/public/matching-page.js', import.meta.url), 'utf8');
const css = readFileSync(new URL('../v3/public/matching.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../v3/public/app.js', import.meta.url), 'utf8');

assert.match(js, /function reviewPendingSide\(game, camp\)/, '必须按阵营限制批量复核范围');
assert.match(js, /data-mb-confirm-all=/, '侧栏必须渲染一键确认按钮');
assert.match(js, /rows\.forEach\(\(row\) => \{ row\.confidence = 'manual'; \}\)/, '批量确认必须写 manual 置信度');
assert.match(js, /game\.dirty = true/, '批量确认后必须标记 dirty 等待保存');
assert.match(js, /select\.dataset\.mbCamp !== camp/, '只更新当前阵营的行，不能跨阵营误改');
assert.match(js, /可点侧栏「一键确认」批量复核/, '复核提示必须告诉教练有批量入口');
assert.match(css, /\.mb-confirm-all:disabled/, '禁用态要有可辨识样式');
assert.match(css, /\.mb-side > header \{[^}]*flex-wrap: wrap/, '窄屏侧栏标题与按钮要能换行');
assert.match(app, /matching-page\.js\?v=20261130fixes1/, '模块版本戳必须更新，避免旧缓存');
assert.match(js, /<td class="mb-rule-map-cell"[^>]*>/, '映射列必须保留 td 表格语义');
assert.match(js, /<div class="mb-rule-map">/, '映射内容用内部网格对齐文字与箭头');
assert.match(js, /<td class="mb-rule-ops-cell"><div class="mb-rule-ops">/, '操作列必须保留 td 表格语义');
assert.match(css, /\.mb-rule-table tbody th, \.mb-rule-table tbody td \{[^}]*vertical-align: middle/, '规则表单元格必须统一垂直居中');
assert.match(css, /#content \.mb-rule-table :is\(thead th, tbody th, tbody td\) \{[^}]*border-color: var\(--mb-line\) !important/, '规则表行线必须覆盖全局 td 边框色');

console.log('matching bulk confirm: all assertions passed');
