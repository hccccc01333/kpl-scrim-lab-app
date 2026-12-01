---
name: 赛训数据 · 白蓝红
description: 白色主体、石墨正文与蓝红双方标记的赛训工作台
colors:
  primary: "#245dce"
  primary-hover: "#194baa"
  red: "#c73546"
  porcelain: "#fcfcfd"
  paper: "#ffffff"
  surface: "#f4f5f7"
  ink: "#252832"
  secondary-text: "#626874"
  quiet-text: "#6c727d"
  blue-wash: "#f1f5fd"
  red-wash: "#fff4f5"
  border: "#e6e8ed"
  input-border: "#8b919d"
typography:
  display:
    fontFamily: "Manrope, Microsoft YaHei UI, Microsoft YaHei, PingFang SC, Noto Sans SC, system-ui, sans-serif"
    fontSize: "1.875rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Manrope, Microsoft YaHei UI, Microsoft YaHei, PingFang SC, Noto Sans SC, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.4
  body:
    fontFamily: "Manrope, Microsoft YaHei UI, Microsoft YaHei, PingFang SC, Noto Sans SC, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.6
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
spacing:
  xs: "4px"
  sm: "8px"
  control-gap: "12px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  xxl: "48px"
  desktop-gutter: "40px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.paper}"
    rounded: "{rounded.sm}"
    height: "40px"
    padding: "8px 14px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
---

> **当前工作台规范（2026-11-29）**：frontmatter 与下方当前章节适用于 `v3/public/` 主工作台，优先于历史青瓷说明。颜色、尺寸与阴影以 `v3/public/ui-tokens.css` 为准；公共版式由 `ui-system.css`、`layout-system.js` 维护，历史兼容与对抗表现由 `visual-system.css` 维护。页面应用见 [v3/VISUAL_SYSTEM.md](v3/VISUAL_SYSTEM.md)。官网沿用独立规范。

# Design System: 赛训数据 · 白蓝红

## Overview

**Creative North Star: "白色承载数据，蓝红标记双方"**

白色与近白色构成工作台主体，中性石墨承担正文和普通图标。蓝红沿用实际阵营或明确的比较视角；层次来自对齐、字号与留白，减少重复套盒和装饰。视觉精修同时整理任务顺序与信息密度，保留现有功能、字段、计算口径和原始数据。

**Key Characteristics:**

- 白色与近白色为主体，中性文字和普通图标保持清晰。
- 蓝红成对标记双方，保留阵营名称或 A/B 文字。
- 无衬线字体、等宽数字与一致的页面边线构成阅读层级。
- 共享组件保留原节点、事件、业务状态和键盘操作。

## Colors

主要操作与焦点使用对抗蓝，另一侧比较标记使用对抗红。浅蓝和浅红仅用于局部状态或双方背景；普通导航选中使用中性灰底，正文和普通图标不随主色染蓝。画布、内容、正文、辅助文字与边界使用 frontmatter 中的中性令牌。

**The Side Label Rule.** 蓝红必须对应已有阵营或明确标注的本队/对手、A/B 视角；不能用颜色补造实际阵营。胜负、评级和异常保留原有语义与文字。

## Typography

标题、正文和控件共用 frontmatter 的无衬线字栈，英文与数字优先 Manrope，中文回退到系统雅黑 UI、微软雅黑、苹方与 Noto Sans SC。页面标题使用 display，分区标题使用 headline；窄屏页面标题由共享令牌降为 1.625rem。卡片标题使用 `--fs-3`，辅助文字使用 `--fs-1`，大读数使用 `--fs-6`；数字启用等宽数字特性。打印周报保留文档排版。

## Layout

共享页头、工具栏、分区与数据表共用内容边线。页头为平面标题、说明和操作；独立操作区或数据表按需要保留一层白底面板，内部区块依靠留白和分隔组织，不重复套盒。常规分区使用 `--sp-5`，窄屏使用 `--sp-4`，紧凑密度沿用共享变量覆盖。复杂表格在自身区域滚动。

选手对比优先呈现常用筛选、双方与语义指标表，快速选人折叠；复盘使用紧凑页头、比分、结论与阵容；BP 仅章节导航吸顶，手机步骤为两行横向轨道并保持当前项可见；战队先整体对照，再呈现教练笔记。详细页面约定见 `v3/VISUAL_SYSTEM.md`。

## Elevation & Depth

内容层次以留白、字号和中性边界为主，面板只使用 `--brand-shadow` 的轻微中性阴影，浮层使用 `--brand-shadow-pop`。确切阴影与状态时间保存在 `.impeccable/design.json` 扩展中，并与 CSS 一致。页头无阴影；移除内层面板投影，避免累积厚度。没有全站毛玻璃或装饰发光。

## Shapes

控件、面板与浮层分别使用 frontmatter 的 sm、md、lg 圆角。圆角区分交互层级，不用于包裹每个指标或段落；分隔线沿用中性边界。

## Components

主要按钮使用 frontmatter 的 button-primary 与 hover 令牌。基础控件使用共享高度；紧凑密度、表格行操作和图表标记沿用其语义尺寸。输入框使用 input-border。普通侧栏导航以中性底色标记当前区域；二级导航可使用蓝色下划线。

所有可交互元素保留悬停、按下、禁用和键盘焦点状态。焦点为蓝色实线轮廓（2px，偏移 3px）；对话框与移动导航保留 Escape 关闭和焦点管理。减少动画偏好关闭相关过渡与平滑滚动；强制颜色模式使用系统色与轮廓标记。

## Do's and Don'ts

- Do 以对齐、字号和留白建立层次，蓝红只承担双方与必要操作状态。
- Do 共享变量和组件，保留原功能、字段、计算口径与原始数据。
- Do 保留阵营、胜负、异常、样本数与缺失原因的文字说明。
- Do 验证桌面、平板、手机和键盘操作。
- Don't 用截图替代实际文字、图表或控件。
- Don't 给每个段落重复套盒、加侧色条或增加装饰性大标题。
- Don't 为新增页面建立平行品牌变量或从颜色推断真实阵营。

# 历史设计说明：赛训数据 · 青瓷

> 以下内容仅保留历史决策及实现线索；青绿主色、衬线工作台标题、旧阴影、旧圆角与旧客户端共用要求不再适用于当前主工作台。历史“官网”章节继续以 `website/README.md` 的独立规范为准，不被本轮工作台同步改写。

## Overview

**Creative North Star: "青瓷赛训图谱"**

用户明确选择了青瓷浮雕视觉稿。首页像一件青瓷作品旁的赛训简报：大标题、真实战绩、立体峡谷与经济图表同处一张温润的白色画布。图像承担主视觉，控件安静而清楚。

分析页面使用同一套青白色、展示字体与数据字体。让战队、英雄、分路和真实对局内容构成页面，不把每个段落都拆成装饰卡片。

**Key Characteristics:**

- 一幅有实物质感的青瓷浮雕。
- 展示标题使用中文衬线，控件与密集数据使用无衬线。
- 战绩、时间轴与对局记录仍可操作、可追溯。
- 网页与客户端共享颜色、字体、素材和基础控件。

## Colors

青白底色与低饱和青绿构成主要画面。`v3/public/ui-tokens.css` 是实现的变量来源。

- 青绿用于主要操作、选中状态与本队曲线。
- 墨色用于标题与正文；次级文字保持可读。
- 胜负、异常和告警保留文字标记，不能只靠色彩区分。
- 深色主题使用独立的背景、文字与边界变量，浮雕保留原有釉色。

## Typography

`Celadon Serif` 是基于现有 Noto Serif SC 许可字体构建的本地子集。标题阶梯只有一份，定义在 `v3/public/page-header.css`：一级标题 `clamp(1.75rem, 1.35rem + 1.1vw, 2rem)`（28–32px，Songti/Celadon Serif，700），二级标题 1.25rem，三级/卡片标题 1.0625rem，页头说明 .875rem。页面不得再单独声明 `h1/h2` 字号。

中文正文使用 Noto Sans SC，英文与数字优先 Manrope。战绩大数字使用 Georgia，表格与指标启用等宽数字。图表与辅助信息跟随可用空间调整，不能把正文文字烘焙进图片。

## Layout

顶部导航高 72px，手机为 60px。主内容最大宽 1560px，左右边距 `clamp(18px, 2.8vw, 48px)`，由 `#content` 唯一持有；页面外壳（`.page`、`.comp-page`、`.mb-page`、`.mn-page` 等）一律 `max-width: none`、`padding-inline: 0`，不再各自居中或缩进。所有页面的标题、正文与卡片因此共用同一条左边缘。

### 版面契约（`page-header.css`，最后加载）

- **页框**：一个页面只有一条内容边线（1560 / 48）。嵌套外壳不再叠加左右留白。
- **页头**：宋体主标题 → 一行说明；右侧只放动作。平面、无底色、无圆角、无阴影，只有一条分隔线。分组与页面由顶部面包屑承担，页头不再生成第二枚金色眉题；旧三角、英文眉题、标题图标全部隐藏。
- **二级标题登记表**：`.section-heading`、`.pbr-section-title`、`.comp-section-title`、`.capv-panel-title`、`.sc-section-head`、`.xw-sec-title`、`.pf-section-head`、`.pf-head-top`、`.sb-section-title`。新页面必须复用这些容器，否则视为卡片标题（不进 L2）。
- **例外**：周报（`report-sheet--weekly`）、单局复盘（`.md-page`）、长文档（`.help-top`）、对话框不套用页框与页头。
- **写法**：选择器统一带 `#app #content` 前缀，压过历史页面里的两层 ID `!important`；对齐属性用 `:where()` 降到零优先级，让各页窄屏纵排规则仍能生效。改动由 `scripts/test_page_header_unified.mjs` 守住。

网页版首页以用户提供的“赛训周期简报”截图为结构基准：标题与青瓷浮雕、周期工具栏、战况与约训/覆盖、8 项指标、重点发现、复盘卡片。保留原统计口径和操作，不增加经济走势或最近对局模块。760px 以下标题与浮雕单栏排列。

青瓷封面为新增展示层。网页原有周期、视角、对比范围、战况、下一场约训、数据覆盖、指标、发现与复盘操作完整保留；客户端保留原有首页区块及其 ID、顺序、统计口径、打印和布局模式。

对局档案按训练日分组，每局显示结果、比分、时长、阵容与编辑入口。窄屏收起阵容列。复杂数据表在自身区域滚动，不撑宽整个页面。

选手名册（`#playerarchive`，`v3/public/player-archive.css`）横向上限 1640px，与顶部导航同宽，不再把内容缩在 1560 的中间。结构是一条横向工作台：报头两栏（左边一句结论 + 四个事实，右边认领进度面板）→ 四个「最高」→ 吸顶工具条 → 按战队分框的卡片墙（本队一框、每支对手一框，框内全部游戏名都是卡片，一队先铺 18 张、其余就地展开）。窄屏依次降到两栏、一栏；工具条在 1180px 以下不再吸顶。

桌面客户端保留原生窗口操作区域；宽度不足时将主导航放到第二行。所有一级功能可经导航或命令搜索访问。

## Elevation & Depth

浮雕本身的光影构成主要立体层次，使用低对比的落地阴影。普通数据表面以留白与边界区分，弹窗使用更明显的柔和阴影。没有全站毛玻璃和装饰发光。

选手名册的卡是这套里唯一允许「厚度」的表面：釉面渐变（青瓷底 + 纸白高光）、内高光、两层落地阴影。悬停抬升 3px 并换成青绿描边，勾选对比时描 2px 青绿边、底色换成釉色，右下角勾选填实。工具条吸顶时用 96% 纸白 + 背景模糊，避免和下面的卡糊在一起。

## Shapes

控件、面板、浮层分别引用 7px、10px、12px 的基础圆角。对局和指标账本使用共享分隔线。浮雕的有机轮廓来自带透明通道的 WebP，不用 CSS 多边形模拟。

选手名册把圆角提到 16–18px（卡、看点、认领面板、工具条），控件保持 10–12px，这样「大面 16、小件 10」在同一页里分得开，不会所有东西都圆成一片。

## Components

按钮和表单统一使用 40px 基础高度，首页主要操作为 48px。控件具备悬停、按下、禁用与键盘焦点状态；主操作使用青绿实底。

搜索和移动导航使用原生 `dialog.showModal()`，由浏览器处理焦点约束与 Escape。搜索支持 Ctrl/Cmd K、上下选择、Enter 打开、无结果和清空。

加载状态保留结构。次要图表接口失败时仅替换对应区域，并保留重试入口；晚到的数据不重建正在编辑的简报控件。客户端按页面加载代码，页面错误保留导航与恢复操作。

浮雕素材位于 `v3/public/media/celadon-valley.webp`。图库式展示只用于首页开场，分析区域继续以实际数据和内容为中心。

## 官网

营销站是独立版面，不复用工作台的卡片与图表组件：暖纸底 + 宋体展示标题 + 青瓷主色，珊瑚只做信号色。
页面结构、token 与字体子集见 `website/README.md`；改站点文案后需重跑
`python scripts/build_website_fonts.py`，否则新字会回退到系统宋体。

## Do's and Don'ts

- Do 以已选定的青瓷视觉稿校对首页构图与材质。
- Do 共享变量、组件与素材，并在浏览器验证桌面、平板和手机。
- Do 标注图表样本数；没有回放时解释缺失原因。
- Don't 用页面截图替代真实文字、图表或控件。
- Don't 把装饰浮雕当作本局实际地图或比赛证据。
- Don't 给每个分析区重复放置浮雕或装饰性大标题。
