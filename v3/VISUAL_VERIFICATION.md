# 第二轮视觉与交互验收

日期：2026-11-29。主前端：`v3/public/`，本地服务：`http://127.0.0.1:8766/`。

## 交付范围

以白色与近白色承载阅读，基础文字、边界、普通图标和侧栏选中态回归中性；蓝红成对标识双方。统一字号、间距、圆角、控件、焦点与阴影，并调整实际阅读顺序。

- 选手对比：常用筛选、双方选择、领先项数、对比口径与指标表连贯呈现；快速比较收进原生折叠区域。
- 单局复盘：压缩顶部无效留白，比分先于经济结论，继而是阵容、资源与五路对位；移除大面积对抗渐变和重复套盒。
- BP：仅章节导航吸顶；手机前置步骤使用两行横向轨道，保留全部手序；当前章节与选中步骤自动进入轨道可见范围。
- 战队档案：整体对照置于笔记之前，页签可横向滚动，去除每行重复侧色条。
- 交互：原生表头按钮可键盘排序，重绘保持焦点、折叠和步骤轨道滚动；指标选择器限定监听范围并支持 Escape 关闭与焦点返回；详情页保持所属侧栏栏目选中。

## 浏览器验证

脚本：`scripts/verify_visual_round2.py`。详细结果：`_shots/round2/verification.json`。

- Chromium headless，宽度 1440 / 1024 / 768 / 390；手机高度 844，其余高度 1000。
- **90 项布局检查通过**，无文档横向溢出；核心页面、复盘4页签、战队4分区、BP7分区及12个共享路由均覆盖。
- **5 组交互通过**：选手换人/分路/焦点/折叠/指标浮层；复盘页签/方向键/五路详情；战队页签/时间过滤；BP章节/18手/排序/焦点/重绘/浮层；减少动态效果与强制颜色焦点。
- 新增验证：详情侧栏父栏目、当前BP章节横向可见、步骤轨道高度不超过160px、键盘选择最后一步后保持选中与水平滚动。
- 浏览器 pageerror：**0**。
- 所有 API POST 请求均被拦截。共享页面加载时自动触发的营地授权检查 `/api/camp/auth/check` 也被拦截；没有提交保存、采集、删除、标签、备注或指标配置。
- BP使用明确标注的隔离演示数据，其余核心截图使用现有本地数据；没有为截图向真实库补样本。

## 代码检查

以下9项 Node 回归均通过：`test_lane_metrics`、`test_ui_system`、`test_page_header_unified`、`test_overview_ui_workbench_fixes`、`test_ui_roster_fixes`、`test_match_event_analysis`、`test_bp_ui`、`test_biggame_bp_render`、`test_team_bp_fingerprint`。主要改动 JS 语法检查通过。

`pytest tests/test_v3_index_shell.py -q`：6 passed。存在 FastAPI 既有 `on_event` 弃用提示。

## 审查与限制

独立视觉审查先提出3项局部修复：移动BP操作距离、详情页栏目定位、重复侧色条。修复后已重新截图与操作验证。独立复评 disposition 为 `ship`，三项均为 `resolved`；该复评结论只覆盖这三项修复，不扩张为全部业务流程已验证。

验证覆盖显示、浏览、筛选与键盘操作，没有执行真实保存或删除流程。没有以截图和无溢出检查代替业务计算测试；已有指标方向与BP手序测试继续保留。未修改服务端业务计算与真实数据。本轮没有删除文件。

截图位于 `_shots/round2/`，`*-final.png` 是本轮最终视口；分区截图是跳转至该分区后的画面，非页面顶部。

## Modern Web Guidance

- `responsive-table`：以真实行列标题承载对比表，并为滚动区域提供键盘焦点与名称。依据：“Use standard `<table>` elements with `<thead>`, `<tbody>`, and `<th>` elements.”
- `css-layout`：用 `minmax(0, 1fr)` 等弹性轨道约束窄屏，避免依赖整页裁切。依据：“Reach for intrinsic sizing (`min-content`, `max-content`, `fit-content()`) and flexible tracks (`fr`, `minmax()`) before fixed `width`/`height`”。
- `content-first-noise-reduction`：常用筛选随内容滚动，仅章节导航吸顶，次要选人使用 `details`。依据：“Keep every fixed or sticky bar under 12% of the viewport height.”、“It starts closed, and its `summary` works with the keyboard and screen readers without JavaScript.”

通用营销页检测器不作为本工作台验收依据；实际浏览器回归与独立Operate视觉审查负责本轮验收。工具可能清理缓存文件的额外检测未运行，以遵守本项目删除须批准的约定。
