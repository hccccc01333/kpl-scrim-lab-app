import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

const deep = read('v3/public/match-deep.js');
const app = read('v3/public/app.js');
const css = read('v3/public/platinum-ds.css');

assert.match(deep, /<details class="md-fight-details" data-md-fight-details>/, '团战地图必须使用原生折叠区域');
assert.match(deep, /md-bprev-lede md-analysis-conclusion/, '团战与掉点结论必须使用独立结论样式');
assert.match(deep, /先手权与团战结果高度一致/, '团战结论必须重写为可读判断');
assert.match(deep, /本局掉点端\$\{netImpact >= 0 \? '净赚' : '净亏'\}/, '掉点结论必须先给净收益判断');
assert.match(deep, /disclosure\.open = true/, '关键团战跳转必须自动展开地图');
assert.match(app, /<p class="md-cut-conclusion">\$\{cutConclusion\}<\/p>/, '切 C 区必须输出结论句');
assert.match(app, /match-deep\.js\?v=20261129metrics2/, '深度分析模块必须更新版本戳');
assert.match(deep, /getState: \(\) => \(\{ doc: ruleDoc, lane: ruleLaneKey\(panelLane\) \}\)/, '单局指标保存必须使用当前分路');
assert.match(deep, /capabilities: \{ replayKills: Boolean\(killStats\) \}/, '切 C 率必须按回放能力开放');
assert.match(app, /view\.hidden = .*view\.dataset\.mdLaneView !== lane/, '展开详细数据时必须同步当前分路卡片可见状态');
assert.match(css, /\.md-fight-details > summary/, '折叠入口必须有可见样式与焦点反馈');
assert.match(css, /\.md-analysis-conclusion/, '分析结论必须有放大排版');
assert.match(css, /\.md-cut-conclusion/, '切 C 结论必须有独立排版');
assert.match(app, /class="section-heading md-section-heading"/, '单局页区块标题必须使用统一标题类');
assert.match(deep, /<h2>阶段对比<\/h2>/, '阶段对比必须使用 h2 语义');
assert.doesNotMatch(app, /<div class="rate-none">无对位样本<\/div>/, '对位卡不得重复输出空态大标题');
assert.match(css, /§37\.5 单局复盘：统一区块标题/, '必须有单局页标题统一收口规则');

console.log('match event analysis: all assertions passed');
