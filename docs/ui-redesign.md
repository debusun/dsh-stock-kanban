# UI 重构：功能清单 · 设计现状 · 重构方案（2026-11-10）

> 本文是「优雅界面重设计」的基准文档：先逐项盘点**实际功能面**（以代码为准，非 README
> 转述），再列设计现状问题，最后给重构方案与执行记录。

## 1. 实际功能清单（以 client/*.mjs + tests/ 为准）

### A. 悬浮胶囊（capsule.mjs + float-prefs.mjs + drag.mjs）

| # | 功能 | 实现要点 |
|---|---|---|
| A1 | 展示自选标的 | 名称 + 现价 + 涨跌幅（涨跌语义三档：默认红涨绿跌、设置可切换，ADR-0009；2026-11-16 目验撤方向符号；tabular-nums） |
| A2 | 触价标记 | 买恒取涨色、卖恒取跌色，随涨跌语义档换向；native 档按标的所在市场取色（拉丁字母，B26；ADR-0009） |
| A3 | 行情过期诚实降级 | stale/no-data → 显示「行情旧」，title 说明，不伪装实时 |
| A4 | 自由拖动 + 位置记忆 | grab/slop(6/10)/rAF 管线；落盘 `dsh-stock-kanban:float-position`；视口钳位（safe-area + Windows 标题栏带） |
| A5 | quota-watch 合并胶囊（CEP v1） | 股票段｜分隔线｜额度段（G/C 百分比、>80 琥珀 >95 危险、待处理兑换小点）；整枚同拖、位置双键互认；点额度段唤起 qw 面板 |
| A6 | 键盘可达 | Enter/Space toggle；focus-visible ring |
| A7 | 开关面板 | 点股票段开/关（再点关闭）；Esc 关；面板外点关（胶囊按压豁免、额度段不豁免） |
| A8 | 窄屏降级 | ≤480px 带 `skc-compact`（隐藏名称留价格）；≤520 防溢出 |

### B. 面板框架（panel.mjs）

| # | 功能 | 实现要点 |
|---|---|---|
| B1 | 头部 | 标题「盯盘」+ meta（N 个自选 · 实例共享 / 行情服务异常） |
| B2 | 锚定弹出几何 | 股票段矩形水平推出优先（右→左）→ 两侧放不下垂直回退（下→上翻）→ 钳位；≤480px 底部 sheet |
| B3 | 列表常驻 | 详情是覆盖层；返回保市场 Tab/筛选/滚动 |
| B4 | footer 动作区 | 胶囊标的 picker（select）+ 隐私/添加/设置/刷新/关闭 图标钮 + quota 合并开关（仅能力在线渲染）+ hint（延迟提示、隐私态） |
| B5 | 对话框层 | 添加、设置（涨跌配色 radio 组 + 备份导入导出）覆盖在面板内渲染（ADR-0009） |
| B6 | toast | 3.8s 自动消失；全局行情错误条另列 |

### C. 列表视图（list.mjs）

| # | 功能 | 实现要点 |
|---|---|---|
| C1 | 四市场 Tab | A股/港股/美股/加密货币 固定分组 + 计数徽章 |
| C2 | 只看持仓 | checkbox 筛选；持仓行加 ★ |
| C3 | 行内容 | 名称+代码（去 sh/sz/bj/hk 前缀）· 现价 · 涨跌幅（ADR-0009；2026-11-16 目验撤方向符号） |
| C4 | 持仓模式 | 只看持仓时行尾显示盈亏金额/比例（隐私态 `••••` 遮挡） |
| C5 | 目标价徽章 | 未触发时显示 B/S 触发徽章或 休/旧/无 状态徽章（带 title 说明） |
| C6 | 空态 | 「暂无自选，点＋添加」/「该市场暂无持仓」 |

### D. 详情视图（detail.mjs + charts.mjs）

| # | 功能 | 实现要点 |
|---|---|---|
| D1 | 头部 | 返回、名称、代码·市场·ETF·报价币、删除（confirm） |
| D2 | 行情头 | 大字价格 + 涨跌幅（ADR-0009 三档；2026-11-16 目验撤方向符号、降级说明收 tooltip）；**行情时间与拉取时间分开标注**；过期徽章 |
| D3 | 图表 | 分时/日K/周K/月K；SVG 自绘无 CDN；分时含均价线+昨收虚线+量柱；K线含 MA5/10/20/60+量柱；MA 图例 chip 显隐；复权标注（前复权/不复权，如实） |
| D4 | 持仓编辑 | 数量（股/币语境）+ 平均成本 → 市值/浮动盈亏/比例；存/清持仓 |
| D5 | 目标价编辑 | 买目标（≤触发B）/卖目标（≥触发S）；阈值重叠显式确认 |
| D6 | fetchKey 守卫 | 快速切标的/周期无串数据 |

### E. 添加对话框（add.mjs）

| # | 功能 | 实现要点 |
|---|---|---|
| E1 | 市场 Tab | 默认当前市场 |
| E2 | 搜索 | 300ms 防抖；本地池+smartbox/OKX；结果行（已添加禁用+徽章）；失败/无匹配明确提示，不展示虚构结果 |
| E3 | 直连代码 | 输入 + 校验并添加（须过行情校验）；重复 409 提示 |

### F. 设置对话框（backup.mjs）

| # | 功能 | 实现要点 |
|---|---|---|
| F1 | 导出 | 下载 JSON（schemaVersion 1） |
| F2 | 导入 | 文件选择 → 预读校验 → 覆盖确认（数量+明文警示）→ 服务端全量校验 |

### G. 横切能力

| # | 功能 | 实现要点 |
|---|---|---|
| G1 | 双语 i18n | 跟随 `<html lang>` 实时切换 |
| G2 | 隐私模式 | 实例级；展示层遮挡（非加密） |
| G3 | 轮询 | 随开休市三档：任一市场开市时收起 30s / 展开 15s，全部休市 60s（§12.33）；页面隐藏暂停；服务端 TTL 合并 |
| G4 | rev 乐观锁 | 409 → 刷新+明确提示，不静默覆盖 |
| G5 | 数据边界 | 业务数据存 DSH 实例；界面偏好按浏览器 |

## 2. 设计现状问题（重构动机）

1. **四个失效令牌**：样式引用 `--dsw-alias-border-secondary` / `bg-elevated` / `bg-hover` /
   `label-warning`——DSH 主题（dsh-client-ui-theme 0.2.2-rc.1，114 个 alias）中**不存在**，
   恒走硬编码 fallback → 边线、悬停面、警示色从不跟随 DSH 主题/皮肤。
2. **图标系统混乱**：footer 用 emoji 字形（👁 🙈 ＋ ⚙ ⟳ ⊞ ✕），跨平台渲染不一致、
   线条粗细与 DSH 图标语言脱节。
3. **层级语言未对齐 DSH**：面板是单一 `bg-elevated` 叠涂，未用 DSH 的
   `layer-1/2/3 → overlay` 表面阶梯与 `border-l1..l3` hairline 体系；选中态、悬停态
   与 DSH 菜单/设置页的交互反馈（interactive-bg-hover）不一致。
4. **排版细节**：标题/节标题/徽章字重与字距不成系统；Tab 是纯文字 pill，
   计数弱；对话框头部与正文节奏松散。
5. **图表色板为深底设计**：MA5 白线 `#e8e8e8` 在浅色面板不可读；轴文字/昨收线
   颜色写死浅色 rgba，不随主题。
6. 测试契约：`client-dom.test.mjs` 钉死一批 CSS 连续段与 DOM 类名（见 §4），
   重构必须在其上做加法。

## 3. 重构方案（设计方向：克制金融终端 × DSH 表面阶梯）

- **令牌对齐**：全面切换到真实存在的 alias——`border-l1/l2/l3`、`bg-layer-1/2/3`、
  `bg-overlay`、`interactive-bg-hover/active`、`label-primary/secondary/tertiary/caption`、
  `button-primary-fill`、`state-error-*`、`state-warn-label`、`toast-bg/label`、
  `tooltip-bg`、`switch-thumb`；每处保留可用 fallback。被测试钉死的三处字符串
  （`--dsw-alias-label-warning` / `--dsw-alias-brand-primary` 回退串）原样保留。
- **表面阶梯**：胶囊 = layer-2 86% + blur(10px)；面板 = layer-2 94% + blur(14px)
  + 顶部 hairline 高光 + 双层阴影；对话框 = overlay 面 + blur(20px)。
- **图标**：footer/筛选栏全部换 inline SVG（currentColor、14px、stroke 1.6、圆帽），
  与 DSH 线性图标语言一致。
- **控件**：Tab 改分段控件（active = layer-3 面 + hairline + 主文本色）；按钮统一
  ghost/soft-primary/danger 三态；输入框 focus ring 用 brand 22% 双层。
- **图表**：轴文字/昨收虚线改 `style` 属性 + `var(--dsw-alias-label-tertiary)` /
  `var(--dsw-alias-border-l3)`（跟随主题）；MA5 换中性灰蓝 `#94a3b8`（浅深皆可读），
  其余 MA 色保留金融惯例。
- **运动**：保留 pinned 的 150ms slide 与 qpulse；入场曲线统一 cubic-bezier(0.2, 0.8, 0.2, 1)；
  数据行不做动画原则不变。

## 4. 测试钉住的样式契约（重构时必须原样保留的字符串）

- `:host { position: fixed; z-index: 2147483000; }`
- `.skc-capsule {` 与连续段 `height:26px; padding:0 10px; border-radius:999px; touch-action:none; cursor:grab;`
- `.skc-capsule::before { content:""; position:absolute; inset:-9px; }`
- `.skc-capsule:focus-visible{…outline…}`
- `.skc-panel { position:fixed; z-index:2147483000; }`
- `@media print { :host { display:none !important } }`
- `@media (prefers-reduced-motion: no-preference)` 存在；`.skc-panel--slide` 与
  `.skc-qpulse`、`@keyframes skc-qpulse` 须在守卫块内；`150ms` 必须出现
- `.skc-stack { display:flex; flex-direction:column; gap:6px; }`、`.skc-stack{align-items:flex-start}`
- `.skc-capsule [data-seg]{flex-shrink:0}`、`.skc-capsule{width:max-content}`
- `.skc-capsule--quota{cursor:pointer}`、`.skc-qval{font-variant-numeric:tabular-nums}`
- `.skc-qwarn{color:var(--dsw-alias-label-warning,#d29922)}`、`.skc-qdanger{color:var(--dsw-alias-label-warning,#d29922)}`
- `.skc-quota-merge-on{color:var(--dsw-alias-brand-primary,#5b8def)}`
- `.skc-capsule-mark{font-weight:500}`
- `[data-seg="quota"]::before{…inset:-10px…}`、`[data-seg="quota"]{…align-self:stretch…}`

DOM 契约：`.skc-footer [data-action="close"]`、`[data-action="quota-merge"]`
（aria-pressed/title/`skc-quota-merge-on`）、列表 `.skc-row/.skc-tab-active/.skc-badge-buy/.skc-badge-sell/.skc-pnl-amt`、
胶囊 `B`/`S` 字面、添加 `input[data-field="query"|"direct"]`、备份 `a[href="/stock-kanban/export"]`、
面板锚定数学（MARGIN=8、宽回退 320（第三轮，原 400）、高回退 160、间隙 8）。

## 5. 执行记录（2026-11-10）

- `styles.mjs` 全量重写（保留 §4 全部钉住串）；
- `panel.mjs`：footer/设置对话框头部换 SVG 图标、header 加品牌点与状态点；
- `list.mjs`：筛选栏刷新按钮图标化；
- `detail.mjs`：返回/删除按钮统一新按钮体系；
- `charts.mjs`：轴文字/昨收线走主题令牌，MA5 色修正；
- `npm test` 198/198 全绿；`npm run build` 产出 lib/client.js（client-only，HMR 免重启）。

## 6. Round 2 — impeccable polish（2026-11-10，按 pbakaus/impeccable 审美体系）

本面为 **Operate**（工具面板）：scanability、一致性、原生预期优先于表达，品牌感收敛在
精确细节里。以 craft-floor 的 Verify/Refuse 清单 + operate.md 的组件状态矩阵 +
polish.md 的分诊顺序（功能缺陷 → 缺失状态 → 层级漂移 → 视觉一致性）过了一遍，落地：

1. **浏览器原生面随主题**（craft-floor 点名最易被跳过的一项）：
   `::selection` 用 accent 24% 染色、输入框 `caret-color: var(--skc-accent)`。
2. **组件状态矩阵补齐**（operate.md：每个交互件应有 default/hover/focus/active/disabled…）：
   `.skc-btn:disabled`（透明底 + 基线边 + 45% 不透明）、`.skc-select:hover`、
   筛选 checkbox `:focus-visible`。
3. **加载态骨架化**（operate.md「skeleton, not spinners」）：图表加载从文字改为
   双段 shimmer 骨架（价格区 + 量区 + 读屏文案），shimmer 在 reduced-motion 守卫内。
4. **空态教学化**（operate.md「empty states teach」）：自选空态加虚线圆座 plus 图形，
   持仓空态保持纯文案。
5. **键盘可达**（polish.md「preserve visible keyboard focus」）：列表行 `tabIndex=0`
   + Enter/Space 激活详情 + `:focus-visible` 内描边 ring。
6. **读屏语义**：toast 加 `role="status"` + `aria-live="polite"`；图标钮补 `aria-label`。
7. **运动一致性**：对话入场统一 150ms + 同族 ease-out；骨架 shimmer 1.4s 限守卫块。
   （面板 150ms 滑入为唯一 authored moment，数据行零动画原则不变。）

Refuse 清单自查：无 eyebrow/kicker、无彩色粗左边线、无渐变文字、无 emoji 图标
（Round 1 已换 SVG）、blur/玻璃为功能性地板（浮层可读性）而非装饰；Operate 密度下
的小节标题保留（结构必需，非营销 kicker）。

**测试与部署**：新增 `tests/client-restyle.test.mjs` 9 例（图标契约、footer 图标化、
quote-error 状态类、令牌卫生、原生面/状态面、行键盘可达），全套 207/207 绿；
构建指纹探针（know-how 037 §7）：`plugins/??dsh-stock-kanban/client.js&rev=5087049fc711`
下发字节与 `lib/client.js` 逐字前缀相等（+73B sourceMappingURL 尾注），`skc-footer-main`
/`skc-shimmer` 标记在场——client-only 变更经 HMR 生效，免重启。

## 7. 实拍验证与 hidden 击穿修复（2026-11-10，headless Chrome CDP）

按 impeccable「verify by looking at the rendered result」跑了真实浏览器截图三轮
（列表 / 窄屏 sheet / 详情，CDP `Page.captureScreenshot`，构建指纹探针先确认页面
跑的是新构建）。实拍**抓获一个存在性 bug 并已修复**：

- **`[hidden]` 被作者规则击穿**：`.skc-layer{display:flex}` 的作者优先级压过 UA 的
  `[hidden]{display:none}`，列表视图下详情覆盖层（「标的不存在或已被删除」）恒
  渲染在列表之下、详情视图下列表层又不隐藏——vanilla 重写（11-09）引入、此前
  jsdom 断言测不出（hidden 属性存在与否 ≠ 实际渲染）的渲染层 bug。
- **修复**：`:host [hidden]{display:none !important}` 全局守卫（唯一一处 important，
  只作用于带 hidden 属性的元素），列表/详情互斥恢复，面板高度回落（339→303px）。
- **顺手修**：footer「胶囊标的」label 窄面板下换行（picker `white-space:nowrap` +
  select 限宽 150px）。
- **回归钉**：restyle 契约 +1（hidden 守卫串），全套 208 用例（`node --test`
  全绿；其中 restyle 10/10）。
- **复拍确认**：列表视图单层干净、详情视图独占、footer 单行、图表/分段控件/
  图标钮在深色主题下全部按新设计语言渲染；合并胶囊（股票段+GLM/Copilot 额度段）
  正常。

运维侧记：本轮 headless Chrome 实拍把整机负载顶到 45（esbuild 卡 D 态、npm test
从 22s 拖到 700s）——Chrome 用完即杀；`pkill` 自匹配坑（012）再踩一次（忘加括号
trick 被 SIGTERM），`&` 内联起 Chrome 导致输出管道吊挂（037 同类教训）均复录在案。

## 8. 第三轮：面板紧凑化与二级页排版（2026-11-10）

反馈来源：主人四张截图 + 整体 review 请求，归纳为四条：① 主面板偏宽，信息不够紧凑自然；② 添加标的二级页功能齐全，但窗口尺寸、排版与文案不佳；③ 添加/设置二级页文字过小（10px），基本看不清；④ 整体 review，找出值得重构与优化之处。

### 8.1 已落地

**尺寸与排版**
- 面板宽 400 → 320px（第四轮改为 360px，见 §8.5）；锚定回退宽 `WIDTH_FALLBACK` 同步为 320（第四轮同步为 360）。
- 字号阶梯：正文/控件 13px、辅助说明 12px、徽章与计数 11px；全插件不再出现 10px（`styles · 第三轮` 用例守护）。
- 辅助文案改用 label-secondary（浅色主题约 5.8:1）；tertiary/caption（约 3.7:1）只留给装饰。占位符与 Tab 计数去掉了 0.85 透明度，避免落到 4.5:1 以下。
- 对话框改为流内布局：打开时面板加 `skc-panel--dialog`，只显示对话框，高度随内容。根因：旧对话框是 `position:absolute; inset:0`，高度被列表视图锁死（约 287px）；`.skc-tabs` 作为 flex 子项被 `overflow-x:auto` 收缩，「A 股」Tab 截半；「校验并添加」只剩 64px 宽，被挤成两行。
- 底栏：「胶囊标的」改「胶囊显示」，选项只显示名称（同名跨市场才补市场）；图标钮 24 → 26px。

**添加标的**
- 未搜索：按市场给出示例（教学空态），如「输入名称或代码开始搜索，例如「贵州茅台」「600519」」。
- 无匹配：回显关键词并给恢复路径；搜索失败：说明原因并指向直连输入。
- 直连代码：按钮「校验并添加」→「添加」，说明改为「添加前会先取一次行情做校验，取到有效价才加入自选。」；重复、校验失败以内联错误呈现在输入区下方，输入即清除（此前只有底部 toast）。
- 打开时桌面端聚焦搜索框（仅精细指针；触屏不主动弹软键盘）。
- 搜索竞态：只采用最新一次请求的结果，慢响应不再覆盖新结果。
- 结果行：去掉 sh/sz 等前缀（与列表一致），加号图标替代裸「+」，已添加显示徽章。

**设置**
- 导出说明（中性）与导入覆盖警示（warn 色，常显）分层呈现；警示文案：「导入会覆盖当前全部数据，请先导出备份。」
- 「合并显示 quota」→「合并显示额度」；说明与页脚改为口语化句子，保留测试钉住的「免费」「DSH 实例」关键词。
- 页脚两条说明合为一组，行距收紧。

**详情与图表**
- 图表宽随详情内宽自适应（面板 320 时约 280px；sheet 变宽时封顶 372）。
- 轴标签 9px → 11px，颜色 tertiary → secondary（此前 SVG 按比例缩小后约 7px，几乎不可读）。

**状态与正确性**
- 客户端 store：`addSymbol` 改为静默，失败由添加对话框呈现；重复添加（409 duplicate）不再走版本冲突分支——此前会先刷新状态、闪出「数据已被其他页面更新」，随后才被覆盖。版本冲突（rev-conflict）仍刷新并提示。
- 列表与添加结果行：`role=button`；轮询重绘后键盘焦点按 id 归还（此前 Tab 停在行上的焦点每 15 秒丢失，是第二轮键盘可达的回归）。

### 8.2 验证

- `npm test`：225/225，含新增 `tests/client-round3.test.mjs`（12 例：宽度与字号、对话框模式、教学空态、内联错误、搜索竞态、store 重复/冲突分支、焦点归还、图表字号、新 key 双侧存在）。
- 锚定数学的断言随宽度更新：右侧放不下 → 左侧 `900−320−8 = 572px`；两个垂直回退用例把水平锚点调到 left=200，保持「两侧都放不下」的语义。
- 已有的 CSS 钉串与 DOM 契约全部保留，restyle 与 dom 两套契约测试原样通过。
- `impeccable detect --json` 对改动的 7 个 UI 源文件：无发现。
- 构建：`npm run build` 产出 `lib/client.js`（159 KB）。DSH 当前下发字节与其逐字相等（末尾 73 B 为 sourceMappingURL 尾注，符合 know-how 037 §7）——client-only 变更，刷新页面即可，无需重启。
- 实拍（夹具 harness，不触碰真实 DSH 实例；headless Chrome shell；中文字体为 WenQuanYi / Droid Sans Fallback，字形与 PingFang 略有差异，宽度为近似值）：

| 视图 | 改前 | 改后 |
|---|---|---|
| 列表 | 400×287 | 320×248 |
| 添加（输入 0001） | 400×287；「A 股」Tab 截半；按钮 64px 两行 | 320×393；Tab 完整；按钮单行 |
| 设置（额度未在线） | 400×287；10px 脚注 | 320×235；12px 说明 |
| 设置（额度在线，合并显示额度行） | — | 320×328 |
| 详情 | 400×668；轴 9px 缩放至约 7px | 320×801（纵向变长，内容可滚动）；轴 11px |
| sheet（390 视口） | 374 宽 | 374 宽；表头计数按 ≤520 隐藏 |

截图与指标 JSON 存于 `/tmp/skc-preview/out/`（`before-*` / `after-*` / `after2-*`）。

### 8.3 未覆盖的边界

- 只在 headless Chrome 夹具中实拍，未在主人的真实皮肤（玻璃、粉色品牌色）与真实数据上复拍，以真机刷新为准。
- 夹具的 DSH 令牌取自主题包的浅色取值，皮肤不同时对比度会随之变化。
- 详情视图变窄后更高（801px）；视口高度不足时由详情层内部滚动。

### 8.4 整体 review：值得继续做的重构与优化（本轮未实施）

P1（体验与正确性）
1. 列表与添加结果在每次快照（含 15 秒行情轮询）时整段 `replaceChildren` 重建，悬停态丢失。本轮只修了焦点；根治是按 id 复用行节点做增量 patch。
2. `renderAll` 对任何快照都更新全部视图（胶囊、额度嵌入、面板、列表、详情、添加、备份）。建议按切片（ui / business / quotes）订阅，轮询只刷新行情相关视图。
3. 面板 `render()` 每次都调用 `placePanel()`，读取 `getComputedStyle` 与 `offsetWidth`（强制同步布局）。建议仅在打开、窗口 resize、内容高度变化（ResizeObserver）时定位。
4. 详情「删除」使用 `window.confirm()`（detail.mjs:81），与自绘界面割裂；建议改为行内二次确认。
5. 反馈位置：toast 固定在视口底部居中，离操作点远（添加后在面板里看不到反馈）；建议在面板 footer 上方呈现。
6. 无障碍：对话框缺 `aria-modal` 与焦点陷阱；分段 Tab 缺 `role=tablist/tab` 与 `aria-selected`。

P2（可维护性）
7. `styles.mjs` 约 330 行 CSS 写在 JS 模板字符串里，无静态检查；部分选择器分成两条规则（其中有的是测试钉住的串，如 `.skc-stack`、`.skc-quota-merge-on`）。建议拆为 `client/styles/*.css`，构建期以 text loader 注入，钉串测试保留。
8. 大量 `createElement` 样板，可引入极小的 `h()` 辅助（仍是 vanilla），先在骨架稳定的添加/备份视图试点。

P3（产品，需主人决定）
9. 「只看持仓」藏在底栏（钱包图标），发现性差；可移到分段 Tab 行右侧做筛选 chip。
10. 开启「合并显示额度」时标签用 accent 着色（12.23 钉过的开态样式），视觉上接近链接；可考虑只让开关表达状态、标签保持正文色——需要主人确认。
11. 文案中的 `quota`（外部插件名）与「胶囊」仍偏内部术语，可结合 `GLOSSARY.md` 统一口语化。

### 8.5 第四轮：主人反馈（2026-11-10）

主人看深色界面的截图后提出三条，已全部落地：

1. **面板 320 → 360px**：二级页文案不再换行。夹具实拍（深色）：添加页教学空态「输入名称或代码开始搜索，例如「贵州茅台」「600519」」与直连提示「添加前会先取一次行情做校验，取到有效价才加入自选。」均为单行（`guideLines = 1`、`directHintLines = 1`）；面板本体 360×375（添加）/ 360×248（列表）/ 360×235（设置）。`WIDTH_FALLBACK` 同步为 360，锚定期望随之改为 `900−360−8 = 532px`。
2. **设置按钮：滑杆 → 齿轮**：`icons.mjs` 的 `settings` 改为 6 齿外轮廓 + 中心孔（14 单位，stroke 1.6，与其它线性图标同族）。3× 特写确认齿槽可辨、与旁边图标风格一致。
3. **合并显示额度开关隐藏，默认合并**：设置对话框不再渲染该开关（`[data-action="quota-merge"]` 已删除）。取舍：
   - `ui.quotaMerge` 改为**会话态、不落盘**（`UI_PERSIST_KEYS` 去掉 `quotaMerge`）。原因：开关隐藏后，之前在某个浏览器里存下的 `false` 会变成无法撤销的「突兀」状态；不落盘后每次加载都是默认合并。旧存储里的 `quotaMerge` 被忽略。
   - `store.setQuotaMerge` 保留为代码级会话开关（无 UI），quota-embed 的运行时逻辑与 CEP 降级矩阵不变。
   - 退役的 UI 与样式：`quota.merge` / `quota.merge.hint` 文案键，`.skc-switch*`、`.skc-setting-row`、`.skc-setting-label`、`.skc-quota-merge-on`（§4 的钉住串随之退役）。`quota.merge.on/off` 保留（既有文案测试）。
   - 测试改写：`client-ui`（持久化语义改为「不落盘、旧值被忽略」）、`client-quota-integration`（原先经开关点击驱动的「拆分/合并」用例改为基于 guest 生命周期：移除再出现即重新 engage）、`client-dom`（合并开关用例改为「额度在线也无开关」）、`i18n`（key 列表）。新增 2 条：齿轮结构、设置无合并开关。

另：设置页脚注加 `text-wrap: balance`，两行长度均衡（不改文案），消除「共享。」单字落行。

**验证**：`npm test` 227/227；`lib/client.js` 已重新构建，DSH 下发字节与之前缀逐字一致（尾部 73 字节 sourceMappingURL，入口 rev `f31b9f070178`）；实拍截图与指标存于 `/tmp/skc-preview/out/r4-*`。深色截图用的是近似的深色令牌，并非主人的真实皮肤，最终以刷新后的真机为准。

**未提交**：本轮改动留在工作区，待主人确认后再提交。

### 8.6 第五轮：二级菜单加宽（2026-11-10）

主人反馈：一级菜单 360 没问题；二级菜单（添加标的、设置、详情）的宽度可以更宽容一些，宽度要动态设定，参照截图中的二级卡片。

- **实现**：面板宽度改由表面决定。`panel.mjs` 每次渲染写入 `data-surface`（`list` / `detail` / `dialog`）；列表 `--skc-panel-w: 360px`，详情、添加、设置统一 `--skc-panel-w: 420px`；视口更窄时仍取 `min(var(--skc-panel-w), 100vw − 16)`，移动端 sheet 不变。要调二级宽度只需改 `styles.mjs` 里这一处 `420px`。
- **二级卡片**：添加结果行内边距 10×12、最小高 48，名称与代码之间更松；详情图表封顶由 372 提到 400（面板 420 时实际约 380–392），目标价等标签不再换行。
- **验证**：`npm test` 228/228（新增「表面随视图切换」用例）。深色实拍：列表 360×248、添加 420×375、详情 420×784、设置 420×217、移动端 sheet（390 视口）374×248，控制台 0 错误。
- **未提交**：本轮改动留在工作区。

### 8.7 中英文双语排版复核（2026-11-10）

主人提醒：中英文效果都要考虑。英文文案普遍更长，前面的实拍只看了中文，这一节补上英文。

- **方法**：夹具支持 `<html lang="en">`，客户端即走英文字典；拉丁字体分两组——Liberation Sans（Arial 字宽，接近 Windows / macOS 的系统字）做常规复核，DejaVu Sans（明显更宽）做压力测试。文字审计统计各类文案的行数，并检出越出面板、被截断（ellipsis）、被裁切或横向滚动的元素。
- **发现并修复**：
  1. 英文页眉副标题 "5 symbols · shared across browsers" 在较宽字体下被截断 → 改为 "{n} symbols · synced"（中文不变）。
  2. 英文设置按钮 "Export / Import" 语义不完整 → "Export backup / Import backup"，与中文一致；2 列网格下放得下。
  3. 英文直连提示、空态引导、错误提示末行出现孤字（如 "back."）→ `.skc-hint` / `.skc-guide` / `.skc-error` 加 `text-wrap: balance`，只影响换行，不改文案。
- **结果**：英文（Liberation）列表 360、添加 420、设置 420、详情 420、移动端 sheet 374，均无越界、无截断、无横向滚动；DejaVu 压力测试无截断；中文回归无新问题（提示均为一行）。
- **已知**：极宽字体下英文详情的报价行会折成多行（价格 / 涨跌 / 时间戳），但不截断、不越界，可以接受。
- **验证**：`npm test` 228/228；DSH 下发字节与 `lib/client.js` 前缀逐字一致（入口 rev `8772f31bc487`，尾部 73 字节 sourceMappingURL）。

### 8.8 详情周期切换文字不居中（2026-11-10）

主人截图（BTC 的 K 线页）：分时 / 日K / 周K / 月K 的文字不居中。

- **根因（实测）**：周期按钮与 MA 图例、"前复权" 挤在同一个 flex 行里。K 线模式下每个周期按钮被压到约 33px，而按钮左右内边距 10px 加文字约 44px，超出了按钮宽度。文字溢出后 `text-align: center` 失效，整体右移 4–6px。分时模式下按钮宽度足够，所以之前的检查没有暴露。
- **修复**：
  1. 周期切换改为独立一行的四段等宽分段控件，与列表 Tab 同族（`.skc-period-tabs` 为分段轨道）。
  2. `.skc-tab` 全局改为 `display:flex; align-items:center; justify-content:center`，水平、垂直居中不再依赖字体的行高。MA 小胶囊同样处理。
  3. MA 图例与复权标注另起一行（`.skc-period-meta`），分时模式下整行隐藏。
- **验证**：夹具量测按钮内文字中心相对按钮中心的偏移（`dx` / `dy`）。修前 K 线模式 `dx` 为 +4.4 到 +6.4；修后分时与日K、中文与英文的四段全部为 `dx = 0`、`dy = 0`，每段 96px。`npm test` 228/228；DSH 下发指纹一致（入口 rev `2a579755f18d`）。

### 8.9 详情头部：长名称不再把删除钮挤到单独一行（2026-11-10）

主人反馈：标的名称太长时，红色「删除」被挤到单独一行，过于突兀。

- **根因**：详情头部是一个可换行的 flex 行（返回 / 标题 / 代码 / 占位 / 删除）。名称一长，删除钮就换到下一行；而它是红色实心的危险样式，单独成行后格外显眼。
- **修复**：
  1. 头部改为不换行的单行：返回 | 标题区 | 删除。
  2. 标题区分两行：名称单行省略，完整名称放进 `title` 提示；代码、市场、类型、币种放第二行。
  3. 删除改为中性的幽灵按钮（文字色 `text-2`、无边框），只有悬停或聚焦时才转危险色。删除前的二次确认保持不变。
- **验证**：夹具量测四种情况（中文常规名、中文超长名、英文超长名、移动端 sheet 374px）。返回钮、标题首行、删除钮的中线相同，即同一行；删除钮右侧留 13px，没有越界；英文超长名正常省略。`npm test` 228/228；DSH 下发指纹一致（入口 rev `7540365b0906`）。

### 8.10 详情的持仓与目标价：分段 + 误操作修补 + 信息增强（2026-11-10）

主人在方案页拍板（B、区块内确认、中性主按钮、距现价与实时市值盈亏），本节为实施记录。

- **结构（方案 B）**：持仓 | 目标价 分段二选一显示，放在图表下方；段上打点（有数据为灰点，未保存为橙点）。会话态记住最后选的段，切换标的保留。头部、行情、图表不变。
- **误操作修补（第一批）**：
  - 清除持仓是文字按钮，点后在区块内出现确认条；留空保存且原有持仓，同样走确认条，不直接清空。
  - 保存钮在未改动或输入非法时禁用，区块内显示「有未保存的修改」。保存中也禁用，防重复提交。
  - 持仓与目标价各自是真正的 `<form>`，回车即提交。
  - 非法值在字段下方内联报错（「须为正数」），不再只靠底部 toast。
  - 目标价重叠（买入不低于卖出）改为区块内确认条，取代原生 `confirm()`。删除标的仍用系统确认框，本轮未改。
  - 文案：数量与平均成本的单位放进输入框右侧；占位符给示例；标签改为「买入提醒价」「卖出提醒价」，「≤ 此价显示 B」「≥ 此价显示 S」放在输入框下方；说明行放在段的顶部；按钮为「保存持仓」「清除持仓」「保存目标价」。列表页的 B/S 悬停提示仍用原来的 `detail.buy-target` 文案。
  - 主按钮改为中性实色，红色只留给涨跌与告警。
- **信息增强（第二批）**：
  - 目标价输入下方显示「距现价 ±x.xx%」，无行情时显示「无行情」。
  - 持仓摘要按草稿数量与成本实时计算市值与盈亏（经 `positionMetrics`，与服务端口径一致；隐私模式打码）。
- **工程细节**：
  - 编辑中轮询到的行情，只原位刷新派生数字（距现价、摘要），输入框节点不重建，沿用软键盘保活。
  - 保存成功后只收敛已保存的字段；其余未保存的草稿保留。
  - 新增全局 `[hidden]{display:none!important}`。原因：`.skc-btn` 等类的 `display` 会盖过 UA 的 `hidden`，导致「清除持仓」在无持仓时仍显示，分时模式下的 MA 图例行也会留出空白。
- **验证**：新增 `tests/client-detail-r6.test.mjs` 10 例（分段切换、打点、保存禁用与内联报错、回车提交、清除确认、留空即清除确认、距现价、实时摘要、重叠确认、编辑中行情刷新）。`npm test` 238/238。深色夹具中英文截图无控制台错误，面板宽 420，文字审计无越界、截断或横向滚动。DSH 下发指纹一致（入口 rev `5fdaafe6820c`，尾部 73 字节）。
- **未提交**：本轮改动留在工作区。

### 8.11 目标价清除与「≤ 此价显示 B（距现价）」同一行（2026-11-10）

主人反馈：
- 持仓已有「保存持仓 VS 清除持仓」，目标价也要有「保存目标价 VS 清除目标价」。
- 距现价百分比与「≤ 此价显示 B」放一行，形如「≤ 此价显示 B（距现价 -0.89%）」。

实施：
- **清除目标价**：文字按钮与「保存目标价」同排，仅在已有买入或卖出提醒价时出现；点击后在区块内出现确认条，确认后买入与卖出提醒价一并清空。与清除持仓同一套交互，不弹原生窗口。
- **留空即清除**：买入与卖出两项都留空、且原有目标价时，保存走确认条，不直接清空（与持仓一致）。
- **单列表单**：目标价段由两列改为单列，每个提醒价独占一行。两列时宽度不够放下「≤ 此价显示 B（距现价 -0.89%）」。
- **一行提示**：提示与距现价合为一行，格式为「{提示}（距现价 ±x.xx%）」；无行情时括注「无行情」，未填价时只显示提示。英文为「B shows at or below this (vs price +6.56%)」。
- **文案**：新增 `detail.clear-targets`、`detail.confirm.clear-targets`、`detail.hint-dist`、`toast.targets-cleared`（中英文同步）。

验证：`npm test` 241/241（新增 3 例：清除目标价的确认与提交、留空即清除确认、单列布局与清除按钮的显隐；距现价与编辑中刷新两例改为断言整行文案）。深色夹具中英文目标价段截图无控制台错误，面板宽 420，文字审计无溢出或截断。DSH 下发指纹一致（入口 rev `4ce0218470fe`，尾部 73 字节）。
- **未提交**：本轮改动留在工作区。

### 8.12 目标价回到两列，距现价移到标签行；两段等高（2026-11-10）

主人反馈：
- 页面太长。把红框处的距现价信息挪到蓝框处（“卖出提醒价”标签的同一行、右侧）。
- 持仓段与目标价段的高度要一致，切换标签时不跳动。

实施（取代 §8.11 的单列布局与「≤ 此价显示 B（距现价）」一行写法）：
- **目标价回到两列**：距现价放在标签行右侧（`.skc-field-head` 左名称、右 `.skc-field-meta`），两列也放得下。输入框下方只保留提示「≤ 此价显示 B」「≥ 此价显示 S」。
- **两段同挂一个网格格子**（`.skc-seg-stack`，`grid-area: 1 / 1`）：非当前段 `visibility:hidden` 仍占位，容器高度取两段中较高者；非当前段 `inert` + `aria-hidden`，键盘与读屏都进不去。切换分段时页面高度不变。
- 持仓与目标价的交互逻辑不变；两段的数据和待确认条各自独立渲染。

验证：`npm test` 241/241（分段用例改为断言两段同挂与 inert；距现价用例改为断言标签行右侧与提示行）。深色夹具中英文实测：持仓段与目标价段的占位高度相同（中文 146px、英文 164px），切换前后详情层高度不变（558px / 576px），控制台无错误，文字审计无溢出或截断。DSH 下发指纹一致（入口 rev `e1323ae8284a`，尾部 73 字节）。
- **未提交**：本轮改动留在工作区。

### 8.13 缺陷修复：卡面打开时拖动胶囊，卡面必须收起（2026-11-10）

现象：卡面（一级列表或二级详情）打开时，按住胶囊拖动，卡面没有收起，停在远处（胶囊与卡面的锚点已分离），并且仍保持打开状态。预期（与 qw 胶囊一致）：按住并拖动胶囊时，卡面自动收起，不论一级还是二级卡片。

原因：胶囊的按压不算外点（S6b），切换只在轻点（点击）时发生；拖动后不会触发点击，于是卡面既不收起、也不重新定位。

修复：
- `attachFloatDrag` 新增可选回调 `onDragStart`，在拖拽真正开始（超过拖动阈值）时调用一次。
- 胶囊把它接到 `collapsePanel`：仅当卡面打开时调用 `store.closePanel()`（卡面关闭时不写状态）。轻点仍走原来的切换语义（`togglePanel`）。

验证：
- `tests/client-capsule-drag-close.test.mjs` 3 例：卡面打开时拖拽超阈值收起一次；卡面关闭时拖拽不写状态；轻点仍为切换。`npm test` 244/244。
- 浏览器（夹具，深色）：卡面打开时拖动胶囊（+102, +30），拖动中与松手后卡面均为 `display:none`；一级列表与二级详情两种情况都通过。
- DSH 下发指纹一致（入口 rev `bf958b6e55e7`，尾部 73 字节）。
- **未提交**：本轮改动留在工作区。

### 8.14 设置页脚注精简；README 整理（2026-11-10）

主人建议：删除设置页最后一句「界面偏好只存本浏览器；自选与持仓存于 DSH 实例，跨浏览器共享。」，倒数第二句「行情来自免费源，可能有延迟。」弱化显示；若最后一句的信息重要，写入 README。

分析与取舍：
- 「跨浏览器共享」已在列表头部副标题中出现，删除设置页这句的后半部分不丢信息。
- 「界面偏好只存本浏览器」是唯一的新信息，但不影响设置页内的任何操作，不适合放在对话框里。它与「存于 DSH 实例」一并移入 README「数据与隐私」，该节已逐项列出存放位置。
- 弱化方式：11px 辅助字号，颜色保留 `text-2`。不用 `--skc-text-3`：浅色主题约 3.7:1，低于说明文字的对比要求（见令牌对比说明）。行情延迟是免责声明，仍需清晰可读。

实施：
- `panel.mjs` 删除 `noteBoundary`；延迟脚注加 `skc-setting-footnote--weak`（11px / 16px 行高）。
- `i18n` 删除 `app.note.boundary`（zh / en）。
- 测试：`client-restyle` 脚注用例改为断言只剩一条且带弱化类；`i18n` 删去对已删 key 的断言。
- README 整理：修正过时描述（合并开关已删，额度段默认合并且不落盘；「只看持仓」作用于列表而非胶囊；devDependencies 含 `jsdom`），按「功能 / 安装 / 数据与隐私 / 行情来源 / quota-watch 联动 / 开发 / 文档索引」重排。

验证：`npm test` 244/244；中英文设置页深色实拍无溢出或截断；DSH 下发指纹一致（入口 rev `54564c3ada2d`，尾部 73 字节）。

### 8.15 详情图表随视口收缩；滚动提示（2026-11-10）

主人反馈：电脑浏览器窗口较矮时，二级详情超出视口，持仓与目标价等下半部分看不全；内滚条几乎看不见，用户不知道可以滚。

分析：卡片本身可内滚，但详情高于常见的浏览器视口（分时约 655px，日 K 约 720px）。拖动头部不能解决「卡片比窗口高」的问题（移动只是换一个被截的位置），因此先做适配与提示，拖动作为后续可选项。

实施：
- **图表高度随视口收缩**：`clamp(min, 视口 − 24 − 固定区高度, max)`。分时 190（上限）/ 120（下限），K 线 230 / 140。固定区高度按界面语言取值（中文 466 / 494，英文 483 / 511，实测）。窗口 resize 后详情整段重绘，图表高度随之重算。
- **滚动提示**：可滚区域（列表行、详情、添加对话框结果区）内容未到底时，底部 28px 渐隐（`skc-scroll-more`）；到底，或溢出不足 8px 时撤掉。面板在根节点捕获 scroll 事件；图表异步到达等内容变化由 MutationObserver 触发刷新。滚动条颜色改为次要文字色（`--skc-text-3`），粗细 thin。
- `i18n.getLang()` 导出，供布局按语言取常量。

验证（深色夹具，视口高度即卡片可用高度）：

| 模式 | 视口高度 | 图表高度 | 卡片 | 页脚 | 仍需滚动 | 渐隐提示 |
|---|---|---|---|---|---|---|
| 分时（中文） | 680 | 190 | 整卡 | 可见 | 0 | 否 |
| 分时（中文） | 630 | 140 | 整卡 | 可见 | 0 | 否 |
| 分时（中文） | 580 | 120 | 内滚 | 可见 | 35px | 是 |
| 分时（中文） | 520 | 120 | 内滚 | 可见 | 95px | 是 |
| 日 K（中文） | 680 | 162 | 整卡 | 可见 | 0 | 否 |
| 日 K（中文） | 630 | 140 | 内滚 | 可见 | 27px | 是 |
| 分时（英文） | 630 | 123 | 整卡 | 可见 | 0 | 否 |
| 日 K（英文） | 630 | 140 | 内滚 | 可见 | 45px | 是 |

- `npm test` 251/251。新增 `tests/client-detail-fit.test.mjs` 7 例：图表上下限与中间值（分时、日 K）、resize 重算、滚动提示出现与撤掉、英文固定区。
- 无头浏览器会隐藏滚动条，因此滚动条样式用计算样式核对（`scrollbar-color`、`scrollbar-width: thin`、`overflow-y: auto`）。
- DSH 下发指纹一致（入口 rev `ed28d0460ec9`，尾部 73 字节）。
- **未提交**：本轮改动留在工作区。

### 8.16 缺陷修复：内容变高后卡片重新定位；添加对话框底部可见（2026-11-10）

现象（用户反馈）：
1. 详情页先显示分时（卡片较矮），切到日 K 后多出一行均线选择，卡片变高，底部的持仓 / 目标价段与页脚越出视口。
2. 添加对话框输入「1」后候选很多，结果区变高，底部「直接输入代码」区越出视口。

原因：面板的位置只在面板自身重绘时计算（`placePanel`）。内容在详情 / 添加视图内部变高（均线行、图表异步到达、候选增多）时不会触发面板重绘，位置沿用了旧高度，底部就超出了视口。另外，详情读的是全局 `window`；宿主运行时取不到时回退为 768，图表始终满高（230px）。

修复：
- 面板用 `ResizeObserver` 监听自身尺寸，变化即重新定位；没有 `ResizeObserver` 的环境回退为子树变化监听。
- 面板最大高度改为 JS 按实际视口与安全区计算（视口 − 16 − 安全区），不再只依赖 CSS 的 `100dvh`。
- 详情接收注入的 `win`（`main.mjs` 传入），图表高度与窗口监听都改用它。

验证（夹具，视口 630px）：
- 中文：分时加载完成 → 切 Targets 段 → 点日 K：卡片顶部 31 → 8px，底部超出 7px、页脚不可见 → 底部 622px、页脚可见。英文同样的操作，页脚可见。
- 添加对话框（英文，候选 12 条）：底部超出 32px → 不超出；「直接输入代码」区在 494–609px 可见，结果区内滚。
- `npm test` 253/253。新增 2 例：注入 `win` 的图表高度；内容变高后的重新定位与最大高度。
- DSH 下发指纹一致（入口 rev `adac6b129ff3`，尾部 73 字节）。
- **未提交**：本轮改动留在工作区。


- **未提交**：本轮改动留在工作区。






### 8.17 第 13 轮：详情 hero 左对齐数据栈 + 底部空白/触控/删除撤销（2026-11-15）

本轮为 impeccable 评审（22/40）+ 独立评审代理（reviewer-r13，3 轮 + 终审 8 项发现全闭环，唯一阻断项 F-4）后的实施轮；实施计划见 `docs/plans/2026-11-15-detail-typography-overhaul-implementation-plan.md`，评审台账与探针 log 在 workspace `.dsh-research/plan-review-r13-scratch/`。

改动清单：
1. **hero 方向 A 三行数据栈**（主人拍板）：价格 28px 左对齐独占行 / 变动行「涨跌额 + 涨跌幅」同色同 baseline 成列 / 新鲜度行「HH:mm:ss · 源」+ 徽章；§12.54 居中轴退役；styles.mjs:185 旧注释 §12.53 笔误随本轮更正。
2. **涨跌额直用上游 `changeAmount`**（六适配器全填、routes:322 透传、client 原零消费——评审 R2 成链）；缺失/非有限值隐藏退化，不新增取数路径。
3. **数据源脚注改「仅降级态出现」**（detailSourceText 正常态返回 null）；`detail.quote-time`/`detail.source` 两键退役，双时间戳降级为 quoteLine tooltip。
4. **CHART_H.fixed zh 494→521**（cdp-shot 溢出差分实测：scroll−client=+1px，复测归零）、**en 511→538**（解析 511+27，未真机实测——遗留）。
5. **≤520px 视口 seg-stack 隐藏段 display:none**（桌面等高占位不变）——移动端单列下半屏死白消除（评审 P0-1）。
6. **icon-btn 命中区 ::before 外扩 26→40px**（胶囊同技法；相邻钮 1px 交叠落中线）。
7. **footer「刷新」钮退役**（与自动轮询/可见性恢复/切市场即时拉取冗余，评审 P2-5）；`list.refresh` 键删除。
8. **删除弃用 window.confirm → 区块内 danger 确认条**（pending="remove"，插在报价区之前，重建时补挂不双挂）；删除后 toast 6 秒撤销（store 捕获被删记录，`undoRemoveSymbol` 以同 market+code 经 symbols/add 复原同 id；sort 落组尾为已接受取舍）；`detail.confirm.remove` 文案改写（zh/en）。
9. **i18n 新键六枚**：detail.freshness / detail.quote-tip / detail.confirm.remove-ok / toast.removed / toast.undo / toast.restored（zh/en 双字典同步，parity 守卫过）。

验证：
- 全量 `npm test` **458/458**（基线 441 + 17；计划账 +16，T9 实拆 6 用例多 1——据实记录）。
- cdp-shot 实拍（zh 详情 1024 / 移动 sheet 390 / 列表 / 设置 / 胶囊特写）：hero 三行左对齐、涨跌额在位（-118.74 -3.02% / -3.25 -3.46%）、新鲜度行、is-off display:none、footer 三钮；console 0 错误；构建指纹 page==local==`e34bde4f1d82`。实拍产物 `/tmp/skc-preview/out/r13*`。
- craft-floor 复核：无眉题/无卡片套卡片/无装饰渐变，tabular-nums 延续。

**未提交**：本轮改动留在工作区。

#### 8.17.1 主人反馈迭代：hero 双栏化（2026-11-15 当日）

主人看实拍后提出：hero 左栏右侧的大片空白应该利用起来，蓝框（新鲜度行）整体升入红框区。评估「三行摆一行」：420 面板内容宽 ~394px，价格 28px（~125px）+ 变动组（~115px）+ 新鲜度（~115px）+ 徽章（~56px）+ 间距 ≈ 447px，390 sheet 更放不下，且单行混排宽度随标的/语言漂移——正是 §12.54「布局随内容抖动」的原罪，不做。落地方案 = **双栏网格**：

- `skc-quote-line` 改 grid：`grid-template-areas:"price meta" "move meta"`，`align-items:end`，列距 12px；价格栈（价格 28px + 变动行）居左，新鲜度集群（时刻 · 源 + 徽章 + 降级源注）右对齐升入右栏、与变动行底对齐。
- markup 零改动（price/move/meta 三个既有子元素由 grid-area 归位）；右栏 `flex-wrap` 内换行兜底（en 降级长名不撑破）。
- hero 三行→两行，`CHART_H.fixed` 再校准：**zh 521→497**（vh720 差分实测：svg=175、面板余量 24 → C_true=497；落码复测 svg=199、溢出 0、面板 704 顶格）、**en 538→487**（解析 −24，未真机实测——遗留沿用）。
- fit 测试改组：680→159（未钳位档）、日K 730→209、resize 159→140、骨架占位 159px。

验证：hero/dom/fit 单文件全绿后全量 **458/458**；实拍 `detail-2col-desktop.png` / `detail-2col-sheet390.png`（桌面双栏右对齐、390 sheet 双栏成立、红框区已利用、蓝框行消失）；构建指纹 page==local。**未提交**：本轮改动留在工作区。

#### 8.17.2 主人反馈迭代二：新鲜度降密 + 来源缩写（2026-11-15 当日）

主人再反馈：红框内三段信息能否同一行。对账：420 面板 `25,136.27(≈165px) + -229.82 -0.91%(≈106px) + 18:16 · 东方财富(≈115px) + 休市中(≈56px) + 间距(≈26px) ≈ 468px > 394px`，纯排版放不下——按主人两条建议降密后 ≈ 392px，恰入：

1. **新鲜度降为 `HH:mm`**（秒数已在 `detail.quote-tip` tooltip 里：悬停即见「行情 HH:mm · 拉取 HH:mm:ss」，与主人建议一致）；
2. **来源缩写 ≤2 字**：新键 `providerShort.*`（zh：腾讯/东财/美腾(tencent-us)/雅虎/OKX/新浪；en：TC/EM/TU/YH/OKX/Sina），hero 新鲜度行与降级源注（detailSourceText）切用缩写；`provider.*` 全称键保留。指数极端例（千分位价）徽章在右栏内换第二行（grid meta 区跨两行，高度足够，不溢出不抖动）。

验证：真机逐行量测 4 标的——meta 单行（高 20px=徽章自身高，换行态应为 ~42px）、meta 左缘 343 > 价格右缘 331 无碰撞；指数详情实拍 `202611-15T1022-detail.png`：`18:23 · 腾讯 [休市中]` 单行居右。全量 **458/458**。**未提交**：本轮改动留在工作区。

#### 8.17.3 主人反馈迭代三：hero 单行终版（2026-11-15 当日）

主人终版拍板：变动组（蓝框 `-118.74 -3.02%`）升到价格旁，与新鲜度集群（`18:29 · 腾讯 [休市中]`）**全部同一行**。落地：

- `skc-quote-line` 改 **flex 单行 baseline**（`align-items:baseline; gap:12px; flex-wrap:wrap`）：价格（flex:none）+ 变动组（flex:none, gap 6）+ 元数据集群（`flex:1 1 auto` 右对齐）；放不下时 **meta 整簇落到右对齐第二行**（wrap 兜底，不裁切不逐项乱换——§12.54 教训的确定性替代）。
- **长价降档两级**（主人点名极端情形：万点/十万点指数）：格式化价 ≥9 字符（BTC 64,486.70 / 纳指 25,136.27）→ `--sm` 24px；≥12 字符（1,234,567.89）→ `--xs` 22px。真机 flex 上下文字形实测：25,136.27@24px = **105px**、1,234,567.89@22px = **126px**、90.55@28px = 69px。
- **预算定案**：纳指最坏例 `105 + 101 + 63 + 45 + 间距 ≈ 337px ≤ 394px`（桌面余量 57px）；390 sheet（350px）万点级仍单行，十万点级才落兜底行。
- **CHART_H.fixed 再校准**：hero 单行 lineH 32 → **zh 497→475**（vh720 差分实测：svg=199@C=497、面板余量 22 → C_true=475；复测 svg=221=720−24−475、溢出 0）、**en 538→492**（解析链 +27/−24/−22 与 zh 同步；§8.17.1/§8.17.2 曾记 487/469 系链算与量测笔误，本轮一并更正，未真机实测——遗留②）。
- fit 测试改组：680→197（未钳位）、日K 730→227、resize 197→140、骨架 197px。

验证：hero/dom/fit 全绿后全量 **458/458**；实拍 `detail-singleline-index.png`（`3,813.19 -118.74 -3.02% …… 18:36 · 腾讯 [休市中]` 同一行）、`detail-singleline-sheet390.png`（390 sheet 同样单行）；console 0 错误。**未提交**：本轮改动留在工作区。

#### 8.17.4 主人反馈迭代四：状态徽章迁头部 + 来源还原全称（2026-11-15 当日）

主人两条建议（并要求钢人结论）：①休市中类徽章迁头部蓝框位（开卡立知状态、手机不再因徽章换行）；②同意①后，来源还原经典全称（缩写本是给徽章腾位的权宜）。钢人裁决：**两条都值得做**——徽章语义是标的级状态（归身份区比归数值区正确）且迁走后 hero 换行边角案例消失；缩写（东财/美腾/YH）中「美腾」系自造词、en 码为内部约定，理由消失即退役。落地：

1. **徽章迁头部蓝框位**：`skc-detail-head` 在 titleCol 与删除钮之间加 `skc-badge` 槽（`align-self:center`），`paintQuoteLine` 切换显隐与文案（closed/stale/no-data），meta 行不再挂徽章。
2. **镜像垫片经实拍否决**：首版配同宽隐形垫片保标题居中，实拍发现垫片（双倍徽章宽 ~110px）把代码行挤到截断（丢 `指数 · HKD`）——取舍弃用：徽章在场时标题中心偏移 ~28px 属纯视觉（随状态消失），代码行少截 56px（`hkHSTECH · 港股 · 指数 · HKD` 复现完整）。
3. **来源还原全称**：hero 新鲜度行与降级源注切回 `provider.*`（东方财富/腾讯美股…），`providerShort.*` 六键退役（存续半天的历史见 §8.17.2）；`美腾` 自造词与 en 内部码（TC/EM/TU/YH）隐患一并消除。
4. 宽度复账：hero 单行最坏指数例（千分位价+东财全称）394px 桌面单行成立；390 sheet 贴边时元数据集群落右对齐第二行（既有 wrap 兜底）。

验证：hero/r6/dom/fit 单文件全绿后全量 **458/458**；实拍 `202611-15T1056-detail.png`：徽章在蓝框位、代码行完整（`hkHSTECH · 港股 · 指数 · HKD`）、hero 单行 `18:56 · 腾讯`；console 0 错误；构建指纹 page==local==`57402739535e`。**未提交**：本轮改动留在工作区。

#### 8.17.5 主人反馈迭代五：徽章与标的名同行 + 双行居中（2026-11-15 当日）

主人再反馈：徽章应与标的名**同一行**（`恒生科技指数 [休市中]`），且该行与下方代码行**都居中**（消除迭代四头排偏左观感）。落地：

1. 徽章从头部横排槽移入 titleCol 首行新容器 `skc-detail-titlerow`（flex `align-items:center; justify-content:center; gap:6px`）——名称+徽章**整组**与代码行同轴居中；长名时标题省略、徽章钉右端（flex:none）自然退化。
2. 头部横排不再占徽章宽度 → **代码行宽度全额归还**（`hkHSTECH · 港股 · 指数 · HKD` 复现完整，迭代四的截断代价归零）。
3. `skc-detail-head .skc-badge` 槽规则与 headSpacer 残留全部退役（迭代四中间态清账）。

验证：hero/dom/fit 全绿后全量 **458/458**；实拍 `202611-15T1101-detail.png`：名称+徽章整组居中、代码行居中且完整、hero 单行不变；console 0 错误。**未提交**：本轮改动留在工作区。

#### 8.17.6 主人反馈迭代六：涨跌额精度混合规则（2026-11-15 当日）

主人问：为何不同 ETF 的涨跌额小数位不一（`-0.004000` 六位 / `-0.0820` 四位 / `-21.48` 两位）？现行标准 = 按**涨跌额自身量级**三档自适应（≥1 元 2 位、0.01~1 元 4 位、<0.01 元 6 位），初衷是低价 ETF 的分厘波动不被截成 `-0.00`——但主人圈出的观感属实：**同行混尺度 + 拖零**。三案对审后落主人选定的**混合规则**：档位 = `max(自身量级档, 价格显示档位)`，`minimumFractionDigits: 2` 保底、超档裁拖零——`-0.004000 → -0.004`、`-0.0820 → -0.082`、`-21.48` 不变；不出 `-0.00`、不拖零、与同行价格小数位不打架。实现：fmt.mjs 抽出 `priceDigits(p)`（fmtPrice 共用）+ `fmtChange(v, refDigits)` 参考档参数，paintQuoteLine 传价格档位。验证：hero 单测五例（含富国/创业板/指数三案例回归）+ render-identity + 全量 **458/458**。**未提交**：本轮改动留在工作区。

#### 8.17.7 主人拍板：6s 删除撤销退役（2026-11-15 当日，v0.3.7）

主人看删除确认条截图后判定「删除后可短暂撤销」半句与 6s 撤销机制鸡肋，要求钢人结论后再动手。钢人裁决（双向最强论证对审）：**全删，确认条保留**——§8.17 第 8 条的双层防护里，区块内 danger 确认条才是真防线；undo 防的是确认条已防住的失误（确认按错 × 6s 内察觉 × 点中 toast 小钮三事件齐发概率趋近零）；复原本身有损（sort 落组尾、addedAt 重置、单槽只记最后一次、窗口远短于人发现失误的延迟）；确认文案的软化半句反降慎重度（moral hazard），与破坏性确认的警示职责相悖；指数标的（截图例上证指数）本就不带持仓/目标价，undo 在最常见场景保护 ≈0。保留方论点如实入档：删除级联掉的是手工输入的持仓/目标价且服务端硬删无回收站，undo 是唯一自动恢复路径——但复原思路已备案于 §12.55（同 market+code 经 symbols/add 复原同 id），未来需要可低成本低重温；唯一用户显性负反馈权重最高。

落地：store `lastRemoved`/`undoRemoveSymbol` 退役（`removeSymbol` 成功回纯文本「已删除 {name}」toast；`setToast` action 参数退役，固定 3800ms 守卫/4000ms 定时）；panel toast action 钮分支退役（纯文本）；`.skc-toast-action` 样式退役；i18n `toast.undo`/`toast.restored` ×2 字典退役、`detail.confirm.remove` 收短为「删除「{name}」？持仓与目标价一并移除。」（zh/en 同步）；`tests/client-undo.test.mjs`（6 例）退役 → `tests/client-remove-toast.test.mjs`（3 例契约钉：纯文本 toast + undoRemoveSymbol 接口面退役钉 / setToast 默认窗口停表钉 / 撤销钮永不复活钉）；i18n 用例原位改写（退役键钉「缺键回退键名」惯例 + confirm.remove 新钉值）。

#### 8.17.8 主人反馈迭代八：删除确认条与头排零间距贴合修复（2026-11-15 当日，v0.3.8）

主人实拍反馈：删除确认条上缘与头排删除钮边框「小重合」。CDP 探针量测裁决：**非真重叠，系零间距贴合**——`.skc-confirm` 无 margin，条顶边与头排底边（`align-items:stretch` 下删除钮 stretch 至 38px）同线（实测 gap=0.0），两条 hairline 边框叠读成重合。修复：confirmStrip 助手加 `page` 修饰位（两个 remove 创建点共用），`.skc-confirm--page{margin:10px 0 0}`——上缘 10px 呼吸（仓内既有 10px 节奏档）；下邻报价行自带 `margin-top:10px`，条上下 10/10 对称；表单内联条（清除持仓/目标价/阈值重叠）不带修饰、不受扰。测试：r6 两处原位加钉（整幅条含 `skc-confirm--page` / 表单内联条不含）；impeccable layout 机械扫描零发现；前后探针对照 gap 0→10px（实拍 `/tmp/skc-strip-probe/`）。

### 8.18 第 14 轮：涨跌语义三档切换（2026-11-16，ADR-0009）

主人提出涨跌配色可切换需求，grilling 十一题逐项拍板 + 独立评审代理两轮对审后立 **ADR-0009**（正式推翻 2026-11-15 P1-3「全局红涨不做 per-market」）：三档 `trendColorMode`（red-up 红涨绿跌=默认现状 / green-up 红跌绿涨 / native 原生语义——A股红涨绿跌，港/美/币绿涨红跌，指数随所属市场），存服务端 settings 随 DSH 实例走，备份导入导出携带；默认档升级零感知。机制两层：red-up/green-up 由 main.mjs 把 `trendModeVars(mode)` 写 host 内联 `--skc-up/--skc-down`（custom property 优先级高于 shadow 内 :host 规则，写前比对缓存、tick 零冗余写）；native 档走 `trendClass(v, market, mode)` 市场分支类（`skc-up-cn/…/skc-up-g`）+ B/S side 类（capsule 由 update 路径逐帧重写 className；list 全量重建与 tick 徽标列重建两路径均穿 mode，产出评审 P1 勘误）+ SVG `trendDirVar` 直取物理 var。SVG 图表着色全部改 style 属性 var 引用（AXIS_TEXT_STYLE 先例），UP/DOWN 常量与 rgba 字面量退役，量柱改 color-mix 等价配方——默认档视觉恒等。物理色对单点权威 `client/colors.mjs`（styles.mjs 插值 + main.mjs 复用）；`--skc-danger` 同 hex 陷阱全程规避。设置对话框新增「涨跌配色」组：竖排 radio 三行 + 每行内嵌真实预览（`fmtTrendPct` 真渲染；行3「同涨不同色」沪红/美绿），写入走 `store.setTrendColorMode`（mutate 管道：rev 冲突自动刷新、失败复用 toast.op-failed）；无乐观更新，aria 以快照为准。方向符号 ▲▼ 仅加在涨跌幅字段（胶囊/列表行/hero，Q11 拍板），平盘不加、价格/涨跌额/盈亏幅不加——颜色+符号双编码（色弱冗余）。实现纪律：TDD 红→绿逐任务（model/routes/store → colors/fmt → styles → charts → 消费点 → panel → main）；`tests/client-colorsem.test.mjs`（语义矩阵）与 `tests/client-settings-colorsem.test.mjs`（radio 交互+挂载翻向）新建，model/routes/store/dom/hero/round3 原位扩展；既有钉段唯二预期破裂面（settings 形状 deepEqual、hero pct 文本）随新规格更新。**已提交**：b816aba（T1–T7 checkpoint）+ da02357（T8–T10）；产出独立评审（impl-reviewer）副本亲跑 487/487、产物重建 diff 空、红灯复演 4/4、冻结面零触及，开题 P1 tick 徽标列 mode 漏穿（修复 + round3 回归钉）/P2 本节与 §12.64 文档失真（本轮勘误）/P3 tag 药丸底（已补）/P4 副标备注（保留），评审修复随本笔 fix 提交入库；未 push（发版链不在本任务范围）。

### 8.19 第 15 轮：目验反馈第一轮——去符号 · 设置组 polish · 降级句收纳 · hk 指数分时修复（2026-11-16）

热部署上线后主人四图目验，四项反馈一轮落齐：

1. **方向符号全撤（Q1，ADR-0009 决定 6 撤销）**：▲▼ 上线后主人目验判「UI 臃肿且丑」，拍板一切位置撤除（胶囊/列表/详情/设置页预览）——`fmtTrendPct` 退役，四处涨跌幅回 `fmtPct` 纯颜色编码，测试断言随新规格更新（round3/hero/settings/colorsem）。色弱冗余诉求如实入档 ADR 修订节：主人显式权衡视觉密度 > 无障碍冗余，非疏漏。
2. **设置组 polish（Q2，impeccable Operate 精修）**：新增 `skc-colorsem-wrap`（标题-行组 4px 节奏）；radio 点 14→12px、选中内环 2.5→2px；行 gap 10→8、padding 8→9px；main 行距 1→2px；预览 gap 6→5px。44px 命中区与 aria 语义不动。
3. **降级句收纳（Q3）**：数据源降级串（「腾讯美股（级来自东方财富）」）内联渲染把「时间 · 数据源」挤到次排——收进 quote-line tooltip（`\n` 追加段），行内小字 `.skc-source-note` 退役；非降级态 title 无追加段。诚实降级不丢面，悬停可得。
4. **hk 指数分时修复（Q4）**：恒生科技指数（hkHSTECH）分时恒空而 K 线正常——根因 `tencent.fetchMinuteDetail` 对 code `toLowerCase()`，minute 端点按请求原样解析：小写请求得空壳（`data:["  0"]`）→ 0 点 no-data，休市时段 UI 以「休市中」遮掩真实 no-data。修复：代码原样透传（cn/hk 存量本小写零回归）；curl 双向取证（大写全量分时 / 小写空壳）；回归钉 providers-tencent 大小写保真用例。

### 8.20 第 16 轮：目验反馈第二轮——设置组三卡行内次序统一（2026-11-17）

主人截图圈注：红涨绿跌/红跌绿涨两卡的副标（A股惯例/国际惯例）占卡首行、选择框（radio+label）退居次行，与原生卡「标签在顶」不一致。拍板三卡行内次序统一为 **选择框 → 副标（如有）→ 预览**（首行恒 radio+label，三卡同构）：

1. **实现（Q1）**：`client/panel.mjs` colorsem 行内 append 次序调整——`skc-colorsem-head` 先于 `skc-colorsem-sub` 落卡（原生卡本就 head 在顶零改动；CSS 不动，column flex 视觉序即 DOM 序）。选中描边/加粗/预览真渲染等既有语义全部不动。
2. **测试（Q2）**：`tests/client-settings-colorsem.test.mjs` 新增三卡行内次序 deepEqual 钉（head→sub→preview 两卡 + head→preview 原生卡），先红后绿锁定；全量见 verification §12.68。

### 8.21 第 17 轮：添加对话框单输入框归并 + 对话框表面收回 360px（2026-11-25）

主人两张截图圈注两个问题：①「直接输入代码」输入框是否已被上方搜索框完全替代；②添加/设置两个对话框宽度能否与主面板一致。深入分析（上游依赖不对称：美股搜索仅腾讯 smartbox 单源、加密搜索仅 25 币表 + OKX 清单，行情链分别三源/双源；BTC-USDT 全码搜索实测不命中）后 grill 两轮九问定案 + 独立评审代理三轮八项（P1–P8）全闭环：

1. **归并（Q1/Q6/Q7）**：常驻直连区块退役，搜索框唯一输入；无匹配/搜索失败且 `normalizeInputCode` 归一化成功时结果区出「按代码添加」动作行（结果行同款样式，已添加徽章禁点，落焦点归还扫描）；初始教学空态与结果行存在态不出；失败反馈统一 toast（conflict 守卫保留）；Enter 语义不变（只搜索）。服务端 `/symbols/add` 与 `resolveDirect` 行为不变——两条路本就同过行情校验，直连区从来只是"跳过发现"入口。文案随之改写：无匹配「没有找到「{q}」」、失败「搜索暂时不可用：{e}」，恢复语义移交动作行。
2. **口径补齐（Q2/Q3）**：`searchCrypto` 剥交易对报价后缀按 base 匹配（BTC-USDT 直连占位格式此前恒搜不到）；`resolveDirect` 拒收港柜 8xxxx（CNY 与 HKD 身份模型不符）与美股点号类别股（报价链按点号切分取错标的），与搜索侧门禁同口径，拒收短路不触行情链（chainNever 桩钉死）。
3. **宽度（Q4）**：`--skc-panel-w` 按表面拆分——`data-surface="dialog"`（添加+设置）收回 360px 与一级列表一致（打开对话框零宽度跳动，ResizeObserver 重锚定的 60px 横移消除）；`data-surface="detail"` 保持 420（图表封顶 400 与 hero 双栏按其排版）。设置页 en 副标 "CN convention"→"CN"（360 下面卡内宽 ~92px 压线裁尾；zh「A股惯例」不动）。
4. **测试与契约变化**：round3 直连块（内联错误/重复提示）整体改写为动作行契约八断言；styles 面板宽钉改精确串（`.skc-panel[data-surface="dialog"]{--skc-panel-w:360px}` / `[detail]=420px`）；i18n 退役 8 键、改写 2 键、新增 `add.direct-add`（zh/en 对称）；`.skc-direct*` 六条 CSS 规则退役；cdp-shot 新增 ⑤ 添加轮与 `--lang`（html lang 通道 + 可观测门）。GLOSSARY：行情链「直连添加校验」→「添加校验」、报价校验补门禁句、新增「按代码添加」。
5. **验证**：见 verification §12.70（511/511；zh/en 实拍；动作行真 DOM 探针；favicon 404 宿主噪声定性）。**未发版**（主人拍板先落仓目验）。

### 8.22 第 18 轮：impeccable critique 29/40 → 三簇修（2026-11-26）

`/impeccable critique` 双代理评审（A 设计总监亲读 12 图 + B 探测器/CDP，shadow DOM 不可达如实声明）29/40（Good），钢人辩证裁定：撤销/手动刷新退役**维持**（daily 分母论据留档，主人裁决不重开）、玻璃配方与零动画纪律**驳回立案**（主人钉死/纪律级）、三簇**成立**并经主人选题全做：

1. **P1 触屏知识层**：持仓开关开态由纯 accent 着色改为「持仓」文字 chip（`.skc-toggle-chip` 第二通道，关态回 wallet 图标；aria-pressed 既有）；B/S 触价徽章（列表/胶囊）补 aria 可读名（新键 `badge.buy/sell.aria`，title hover-only 对触屏不可达）；触价徽章首现行内解释（`list.badge-hint` 新键 + localStorage 一次性，`dsh-stock-kanban:badge-hint-seen`）；`app.drag` 死键退役（两字典零渲染实证）；holdings 钮补进语言实时跟随循环（既有遗漏）；空市场 Tab 空态市场限定变体（`list.empty.watch.market`，全空仍通用态）。
2. **P1 图表读值锚点**：分时/K线末根收盘价 chip（fmtPrice + 表面色 halo `paint-order:stroke`，贴近顶缘自动落线下侧）；昨收虚线右端标注（与末点价 y 距 ≥14px 才画，防重叠）；量柱透明度 40→60 / 35→55 提档。不动极简骨架与零动画纪律。
3. **P3 zh/en 文案等价簇**：en `add.guide.*` 补名称示例（对齐 zh 双例结构；crypto 教 BTC-USDT 对格式）；en "Time"→"Intraday"；en 句首大写统一（No quote / Cost unset / Add symbols first）；`app.meta` en 补 across browsers（与 zh 机制声明对齐）；quota.merge zh 去英文夹字（「额度」，沿 §8.1「合并显示额度」口径，B37 测试钉同步）；对话框 X 可读名「收起」→`app.close`「关闭」（面板 header 收起语义不变）。

**验证**：verification §12.71（514/514；实拍因机器冻结事故部分完成，视觉目验转主人刷新直看）。

**目验修正（2026-11-26 当日）**：主人刷新直看后拍板——分时/K线**末根收盘价 chip 移除**（小图压趋势观察，评审建议与真实观感冲突，目验裁决优先）；昨收右端标注与量柱提档保留。负向钉入位防回归（charts 文本无 10.40 形态/K线无 600 字重文本）。

**目验修正二（2026-11-28）**：主人目验拍板——B/S 触发行内解释行**移除**（破坏列表密度节奏，且触发时机恰是价值时刻；解释缺口已被配置流程覆盖：徽章触发 ⟹ 设置过目标价 ⟹ 详情表单常驻提示已读）。B/S 知识通道保留三层：详情表单提示（配置点）+ hover title（桌面）+ aria 可读名（读屏）；wallet chip 与其余 P1-1 项不受影响。
