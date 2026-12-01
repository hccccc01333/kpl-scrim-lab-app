import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

const app = read('v3/public/app.js');
const css = read('v3/public/page-header.css');
const html = read('v3/public/index.html');

/* JS：所有常规页都要有同一副页头骨架，周报/单局复盘/对话框除外。 */
assert.match(app, /page-header-unified/, 'JS 必须给常规页头加统一容器类');
assert.match(app, /page-h1-host/, 'JS 必须给标题父级加宿主类');
assert.doesNotMatch(app, /page-h1-kicker/, '页头不再生成金色眉题（面包屑已给出分组/页面）');
assert.match(app, /routeName !== 'weekly'/, '周报页头必须排除');
assert.match(app, /ENTITY_ROUTES = new Set\(\['playerdetail', 'team', 'match', 'hero', 'player', 'session', 'competition', 'report'\]\)/, '详情页的数据型 h1 必须排除');
assert.match(app, /!ENTITY_ROUTES\.has\(routeName\)/, '详情页路由必须跳过统一页头');
assert.match(app, /closest\('\.report-sheet--weekly, dialog, \.md-page'\)/, '报告、对话框与单局复盘容器必须排除');

/* 页框：全站只有一条内容边线，页面外壳不得再自定宽度/边距。 */
assert.match(css, /--ui-page-max: 1560px/, '页宽必须收敛到唯一值 1560');
assert.match(css, /--ui-page-gutter: clamp\(18px, 2\.8vw, 48px\)/, '页边距必须用同一组 clamp');
assert.match(css, /#app > #content:not\(:has\(\.report-sheet--weekly\)\):not\(:has\(\.md-page\)\) \{\s*inline-size: 100%;\s*max-inline-size: var\(--ui-page-max\)/, '页框必须由 #content 持有，并压过顶栏外壳的 width:100%');
assert.match(css, /max-inline-size: none !important;[\s\S]*?padding-inline: 0 !important;/, '页面外壳必须放弃自己的宽度与左右边距');
assert.match(css, /\.page:has\(\.cap-page\)::before \{ display: none !important; \}/, '采集页顶部色块必须移除，页头保持平面');

/* 字阶：一级/二级标题只允许在契约里定义一次。 */
assert.match(css, /--ui-page-title-font: var\(--serif/, '一级标题必须使用全站宋体字栈');
assert.match(css, /--ui-page-title-size: clamp\(/, '一级标题字号必须用 rem 型 clamp');
assert.match(css, /--ui-h2-size: 1\.25rem/, '二级标题必须是 20px 一档');
assert.match(css, /h2\.comp-section-title/, '赛事页分区标题必须进二级标题登记表');
assert.match(css, /#content:not\(:has\(\.md-page\)\):not\(:has\(\.report-sheet--weekly\)\)\s+:is\(\.section-heading/, '单局复盘与周报必须排除在二级标题之外');
assert.match(css, /font-size: var\(--ui-h2-size\) !important/, '二级标题字号必须由契约强制');
assert.match(css, /text-wrap: balance/, '标题必须均衡换行');
assert.match(css, /border-block-end: 1px solid var\(--ui-page-rule\)/, '页头必须有统一分隔线');
assert.match(css, /\.desk-h1-tri/, '旧装饰三角必须隐藏');
assert.match(css, /\[class\*="kicker"\]/, '旧页面自带眉题必须隐藏');
assert.match(css, /forced-colors: active/, '页头必须有强制颜色回退');

/* 加载顺序：契约必须压在全部历史视觉层之后。 */
assert.match(html, /page-header\.css\?v=20261128frame8/, 'index.html 必须加载新版版面契约');
assert.match(html, /app\.js\?v=[^"']+/, 'index.html 必须带 app.js 版本戳');

console.log('page header unification: all assertions passed');
