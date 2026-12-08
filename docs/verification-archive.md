# 测试与验证记录 · 归档（verification archive）

自 `docs/verification.md` 按 AGENTS 归档线规则环移而来的已闭环判例（2026-12-08 首次归档，17 节）。
规则：节 § 号未被仓内任何文件引用、且无未验证债；标题与正文原样搬运、不改写。主文件保留「## 12.N」标题与一行指针，索引表标注「（归档）」。引用其中判例时直接写 § 号即可（全仓 grep 命中本文件）。

## 12.1 核心逻辑（自动化，全部通过）

`npm test`（node --test，全离线 mock）的**实时用例总数以命令输出为准，本文件不缓存数字**——README/此处曾三次过期（148→207→208 一日内，2026-11-10 retro 立规）。本节覆盖面清单为 2026-11-09 时点；其后新增的覆盖面见 12.11/12.13/12.16。

| 覆盖点 | 用例位置 |
|---|---|
| 持仓市值/浮动盈亏/比例 | tests/portfolio.test.mjs |
| 零成本/缺失价格/非法输入（不产出伪 0%/NaN/Infinity；价格缺失不显示虚假全额亏损） | tests/portfolio.test.mjs |
| 小数数量与价格精度（加密 8 位小数） | tests/portfolio.test.mjs |
| 按币种汇总（USD≠USDT 不合并、汇总盈亏比例按汇总成本、部分缺行情 partial 显式标注） | tests/portfolio.test.mjs |
| 目标价边界等于即触发/离开消失/未设置/both 重叠/过期不伪装/无时间戳保守 stale | tests/targets.test.mjs |
| 备份导出导入校验（结构/kind/schemaVersion/单条非法 rejected 不中断/重复 rejected/身份一致性） | tests/model.test.mjs |
| 标的身份（市场/代码/报价币种三元组、裸代码补前缀、号段白名单、名称不作键） | tests/identity.test.mjs |
| 存储（CRUD 推 rev、损坏文件隔离保字节、写链串行并发不丢失、导入覆盖与回滚、失败不删数据） | tests/store.test.mjs |
| 行情服务（TTL 合并、失败退避不打上游、退避回退陈旧缓存、每标的独立判错） | tests/quotes-service.test.mjs |
| 路由（同源 403、CAS 409 带最新态、重复 409、无效代码 422、搜索失败明确报错、导出导入往返、health 无业务数据） | tests/routes.test.mjs |
| 腾讯解析（批量快照字段/时间戳→epoch、K线列序与 qfq/none 口径、分时点过滤、prevClose 推导、smartbox 类型过滤） | tests/providers-tencent.test.mjs |
| 客户端纯函数（隐私遮挡、价格自适应精度、拖动阈值、视口钳位、边缘吸附、涨跌色类名语义、均线计算） | tests/client-ui.test.mjs |

测试夹具（上游响应采样文本）仅存在于 tests/ 内，不进入生产行情路径；单测不依赖外网（fetch 全 mock）。

## 12.2 / 12.3 交互与生命周期（真实浏览器端到端，2026-11-07 04:30–04:40）

环境：本机 Linux（Ubuntu，DSH 0.2.2-rc.1 web 实例 = deepseek-harness.service）+ Chrome for Testing 152 headless（BrowserSkill 扩展 + 自建 CDP evaluate 通道 `scripts/cdp-eval.mjs`）。本机场景即「Linux 浏览器访问（远端）DSH」使用方式。

| 验证点 | 结果 | 证据 |
|---|---|---|
| 插件在真实宿主激活、路由可达 | ✅ `GET /stock-kanban/health` → `{"driver":"dsh-storage",...}`（DSH 原生存储驱动，非回退） | curl + 页内 fetch |
| 胶囊挂载与显示（名称/现价/涨跌幅） | ✅ `.skc-capsule` = "贵州茅台 1,453.00 +0.07%" | CDP DOM 断言 |
| 点击展开面板 | ✅ 指针事件序列 → `.skc-panel` 出现 | CDP |
| 面板固定四市场分组 | ✅ Tabs = A 股/港股/美股/加密货币 | CDP |
| 搜索添加 + 去重标记 | ✅ 搜"茅台"→点击→"已添加"徽标 + disabled；重复请求 409 duplicate | CDP + 路由测试 |
| 直连代码添加（三市场） | ✅ 00700/aapl/BTC-USDT 全部过行情校验入库 | CDP toast |
| 直连无效代码拒绝 | ✅ cn 999999 → 422（不入库） | 路由测试（mock）+ 冒烟（真网） |
| 四市场实时行情上屏 | ✅ 1,453.00/+0.07% · 419.80/-2.46% · 343.71/-0.13% · 75,875.40/-0.24% | CDP |
| 详情结构与时间标注 | ✅ 行情 16:14 · 拉取 04:37:36（区分展示）；名称/代码/市场/报价币种 | CDP |
| 分时图渲染 | ✅ SVG 269 元素（价格线+均价线+量柱）；港股时间轴含午休段 | CDP |
| 日K + 复权标注 + 均线 | ✅ "前复权"（A股）；港股周/月K 如实标注"不复权"；MA5/10/20/60 显隐 | CDP |
| 持仓保存与计算 | ✅ 100@1500@1453 → 市值 145,300.00 CNY · 盈亏 -4,700.00（-3.13%） | CDP |
| 目标价保存 | ✅ 1400/1800 保存成功回显 | CDP |
| 阈值重叠显式校验 | ✅ 1900>1800 → confirm 明确解释，取消不保存 | CDP（覆盖 window.confirm 捕获文案） |
| 隐私开关遮挡 | ✅ 盈亏列 → ••••；footer 标注"仅展示层，数据未加密"；实例级开关（服务端 settings） | CDP |
| 只看持仓筛选 | ✅ 过滤无持仓标的 + 盈亏列出现 + ★ 标记；重开浏览器后筛选被记住（访问端） | CDP |
| 详情返回保留上下文 | ✅ 返回后市场 Tab 保持激活（列表不卸载，滚动/筛选天然保留） | CDP |
| 快速切换标的防串数据 | ✅ 茅台详情未就绪即切腾讯 → 慢响应被 fetchKey 丢弃，最终显示腾讯图表 | CDP |
| 触价降级（过期行情） | ✅ 行情时间 16:14 已过期 → 胶囊 title"行情已过期或不可用：触价标记暂停显示"、0 个标记 | CDP |
| 胶囊拖动/吸附/记忆/防误触 | ✅ 拖到左缘 → 吸附 (8,195)、dock=left、localStorage 记忆、未误触展开 | CDP |
| 重载持久化（实例 vs 访问端边界） | ✅ 业务数据（rev=8、四标的、持仓、目标价）来自服务端实例存储；localStorage 仅存界面偏好键（pos/panelPos/lastMarket/holdingsOnly/maVisible/capsuleSymbolId），无业务数据 | CDP |
| 页面关闭停止刷新 | ✅ 设计即页面内定时器（无服务端常驻任务）；服务端缓存为惰性 TTL | 代码结构 + health |

## 12.5 客户端契约测试（2026-11-08）

> **⚠ 已退役（2026-11-09，随 §12.10 vanilla 化）**：本节所述 `tests/client-contract.test.mjs`（React 浅渲染契约面）已删除，类名缝守卫未重建（缺口见 §12.11「已知缺口」）。本节仅作历史记录，勿当现行守卫引用。

插槽契约（GLOSSARY「插槽契约」：bundle 挂载并完整渲染零未解析引用、转发 props 与快照形状一致）由 `tests/client-contract.test.mjs` 执有，9 用例全绿（全量 93/93）。机制：fake-slots 走真实 `apply()` 接缝取渲染函数，react 经 node:module resolve 钩子映射假实现（零新依赖、零 DOM harness），四态 UI 经 localStorage 种子走生产 `loadUi` 真实路径。

| 用例 | 拦截的事故类 |
|---|---|
| list / detail / add / settings 四态全树渲染零抛错 | 渲染期自由标识符 ReferenceError → 插槽整体卸载（MARKET_LABELS、quoteMeta 两次历史事故的整类）；settings 态另守「区块挪进对话框时组合点漏改」类（12.7） |
| 形状断言（undefined 且快照同名 prop = 违规） | 「快照改名字段、转发点静默失联」类 |
| 命中面（.skc-capsule / .skc-panel 显式 `pointer-events:auto`） | 父层 `.skc-root` 为 none、继承即对真实指针全免疫——0d950f3 样式重写曾丢失该声明，胶囊拖动/点击全失效（线上实录，04c1993 修复） |
| langObserver 生命周期（observe 被调、setup 不 disconnect、cleanup 才断） | effect 接线错位类（本次红案例：main.mjs 杂散 `langObserver.disconnect()` 使「跟随 DSH 界面语言」静默失效，红→绿修复留档） |
| 类名缝渲染态（三态种子渲染树 className token ⊆ CSS 定义） | trendClass 前缀错配整类：JS 产出 `sk-up/sk-down/sk-flat` vs 样式表 `.skc-up/.skc-down/.skc-flat`，涨跌配色自首版起从未生效（2026-11-09 架构走查暴露，见 12.6） |
| 类名缝源码全集（className/classList 静态扫描 + 动态生产者注册表，无豁免清单） | 死类/漂移整类：类名拼错、样式改名后 JSX 残留（修复时仓内并存 4 个死类，已删） |

守卫有效性自证：向 `client/capsule.mjs` 渲染路径回灌自由标识符 → 契约测试 4 用例即红（`__contractProbeFreeIdentifier is not defined`）→ 还原转绿。构建期 `FORBIDDEN` 符号黑名单已退役，契约测试为泄漏类唯一守卫；`npm test` 为发布门。类名缝守卫同法自证（2026-11-09）：回灌 `sk-up/sk-down` 前缀 → 源码全集用例即红（`类名缝漂移：sk-up（生产者产出）、sk-down（生产者产出）`）+ trendClass 语义单测红 → 还原转绿。

lifecycle 用例进程收尾多等约 4 秒属预期：effect 内 `refreshState()` 对相对 URL fetch 返回 rejected Promise → `.catch` → setToast → toast 自动消失定时器（≈4000ms）恰调度 1 次。

## 12.6 类名缝修复与守卫（2026-11-09，架构走查发现 → 已修复并验证）

事故：`trendClass` 产出 `sk-up/sk-down/sk-flat`，样式表定义的却是 `.skc-up/.skc-down/.skc-flat`——前缀差一字符，红涨绿跌自 20736d7（v0.1.0 首版）起从未生效；capsule/list/detail 全部消费点无色（A股语境红涨绿跌即核心信息编码）。
为何 89 用例没抓住：`trendClass` 不在任何测试面（client-ui.test.mjs 连 import 都没有），契约测试只对 CSS 文本做「规则存在」正则，从不校验「JS 产出的类名落在 CSS 里」——类名缝（CSS↔JSX）零对齐面。同缝此前已有一起事故（0d950f3 样式重写丢 pointer-events，04c1993 修复时也只补了 CSS 正则这一半守卫）：两次事故同缝，缝的形状错了，不是手滑。

修复：
1. `fmt.mjs` trendClass 前缀统一为 `skc-*`；
2. 删除 4 个无规则死类（守卫零豁免通过的前提）：`skc-dock-*`（capsule.mjs）、`skc-add-tabs`/`skc-add-known`（add.mjs）、裸 `skc-detail`（detail.mjs 容器；`.skc-detail-head`/`.skc-detail-title` 为真类不受影响）。四者均无 JS 钩子（client 内唯一 class 查询是 panel.mjs 的 `closest("button, input, label")`）。

守卫（tests/client-contract.test.mjs 新增 2 用例，双层、无豁免清单）：
- **渲染态**：三态种子经真实 `apply()` 接缝渲染，walkTree 收集全部 className token ⊆ `CSS_TEXT` 类名集（精确匹配，非前缀——前缀会漏放裸 `skc-detail` 这类）；
- **源码全集**：提取 client/*.mjs 全部 className 字面量/模板片段/classList 调用；模板 `${}` 内只收三元备选（`cond ? " a" : " b"` 惯用法），比较操作数不收——守卫首个红案例即 `ui.view === "detail"` 被误当类名，修正提取语义后转绿；className 位置的非字面量表达式必须在**动态生产者注册表**登记（现仅 trendClass），未注册即红；
- 单向断言（JS→CSS）：反向会被伪类/复合选择器打爆，不做。

验证：npm test 92/92（含 trendClass 语义单测 1 用例 + 类名缝守卫 2 用例）；CDP 真机目检（Chrome headless，同 12.2 环境）——红涨 `+0.07%/+0.14%` → `rgb(229,72,77)`、绿跌 `-1.98%/-2.46%/-0.12%` → `rgb(43,181,150)`、平盘 `—` → `skc-flat` 命中主题次级标签色 `rgb(159,180,189)`，截图人眼复核通过。修复经 profile 软链直达本机 DSH 实例，页面刷新即生效（无需重装插件）。

## 12.7 设置二级菜单（2026-11-09，用户需求 → 已实现并验证）

需求：备份与迁移区块从列表层收进二级菜单，由设置按钮唤出。
实现：面板头部新增 ⚙ 按钮（👁 ＋ ⚙ — 序）→ `ui.showSettings` 会话态（不落盘，`openPanel`/`closePanel` 双路复位）→ 复用 `skc-dialog` 全覆盖对话框（添加标的同款）承载 `BackupSection`；列表层不再常驻备份区，视觉减负。i18n 补 `app.settings` 双语（i18n.test 字典对齐守卫覆盖）。
验证：npm test 93/93（settings 态渲染零抛错新用例 + 类名缝渲染态守卫扩为四态种子）；CDP 真机——头部按钮序正确、列表层确认无备份区、点 ⚙ 弹出「设置（备份与迁移）」对话框（内含导出/导入）、✕ 关闭与重开回路通过，截图人眼复核通过。

## 12.8 对话框可读性地板 + 视觉密度修订（2026-11-09，用户实测反馈 → 已修复并验证）

**根因（CDP 取证实锤）**：用户激活的玻璃皮肤将 `--dsw-alias-bg-base` 定义为 `rgba(12,26,38,0.55)` 且 `--dsw-alias-bg-elevated` 未定义——覆盖层的 `color-mix(…97%,transparent)` 会按比例**保留原 alpha**，对话框实际不透明度仅 ≈53%，又无 backdrop-filter，下层行文字清晰透出（「根本看不清楚字」）。面板同 alpha 但有 blur(14px) 故可用。
**修法（三层表面统一）**：面板/对话框/toast/全局错误条改用「**相对颜色语法地板**」——`rgb(from var(--dsw-alias-bg-base,#1f1f1f) r g b / 1)` 取令牌色相、强制 alpha=1（主题自适应，浅色皮肤同样成立），前一行保留旧声明作老浏览器回落；保留 blur 做深度而非可读性依赖。
**视觉密度修订**（金融终端式克制密度，全部在 `--dsw-alias-*` 令牌体系内）：分段式市场 Tab（active 填充 + 独立计数徽标 `.skc-tab-count`）、行距/内边距全面收紧、等宽数字对齐、主/危险按钮改填充式、输入框 focus ring、hover/active 120ms 过渡、`:focus-visible` 可达性轮廓、细滚动条、面板/对话框/toast 入场动画（只动 chrome，数据行不动画）、面板 `overflow:hidden` 裁齐圆角。
**验证**：npm test 93/93（pointer-events 契约与类名缝守卫均完好，`.skc-tab-count` 纳入源码全集扫描）；CDP 真机三态截图（列表/设置对话框/添加对话框）——对话框与面板均为实底深色表面、零透底、文字清晰，人眼复核通过。

## 12.9 语言缝清理与守卫（2026-11-09，用户反馈「中英文混乱」→ 已修复并验证）

泄漏全量（node 字面量级 CJK 扫描取证）：
1. `charts.mjs:18/71` 硬编码「暂无分时数据/暂无K线数据」——`detail.chart.empty.*` key 早已定义却从未被调用（词典死键）；改走 `t()`。
2. `detail.mjs:152` 硬编码「市值…盈亏…」——`detail.holdings.meta` key 同样是死键；改走 `t()`（en: `Value {v} {ccy} · PnL {p} ({pct})`）。
3. `targets.mjs:66-72` 中文错误串直通 422 `body.error` → 客户端 `tErr` 查无此码原样透出；改稳定代码 `invalid-buy-target`/`invalid-sell-target` + i18n `err.*` 双语 + `tErr` 升级为逗号多码逐段本地化。
4. `identity.mjs` `MARKET_LABELS`（688454a 事故纪念品，零调用方）删除；`checkTargetRelation.message`（无 UI 消费的中文字段）移除，重叠文案归客户端 `t("detail.confirm.overlap")`（测试同步更新）。

守卫：`tests/i18n.test.mjs` 新增**语言缝静态守卫**——扫描 client/*.mjs（除 i18n.mjs）全部字符串字面量，命中 CJK 即红（面向用户的文案必须全部经 i18n 字典，硬编码文案整类封死）。自证：回灌硬编码中文 → 即红 `charts.mjs:19 "暂无分时数据"` → 还原转绿（94/94）。

验证：npm test 94/94；CDP 真机 en 模式（`document.documentElement.lang=en` 触发实时切换）——面板全树 58 个文本节点 + title/placeholder 属性零 UI 中文（残余 CJK 仅为标的名＝行情数据本名，任何语言保持原样）；en 版市值行实测 `Value 63,422.00 CNY · PnL -342.00 (-0.54%)`；UI chrome 全英（Watchlist / Position / Targets / A-shares）。

## 12.13 额度段形态修订：qw 同款文案（2026-11-10，Q16–Q18）

- 额度段由双迷你条改为 qw 胶囊同款全名文案「GLM 82% · Copilot 97%」（数字常驻）；悬停提示与条样式退场（`.skc-qseg-bars`/`.skc-qbar*`/`.skc-qseg-tip*` 删除，「提示：」两条用例删除）。
- 保留：待处理琥珀点、单条/无数据/过期（变暗 + title）规则、分隔线、44px 热区、窄屏降级、分区点击与面板水平推出。
- `quotaSegmentModel` 契约不变（tooltip 字段保留、文案版未使用）；渲染复用既有 `.skc-qval/.skc-qwarn/.skc-qdanger`，分隔符仅两条都有数时显示。
- 测试：全量 193/193/0；bundle 重建幂等 sha `8068685b…4a93f`。
- 决策记录：ADR 0003 第 10 条（宽度约 290px 由主人接受，推翻 0002 的宽度否决理由）。

## 12.14 合并胶囊文字溢出修复（2026-11-10，主人实测发现 → 已修复并验证）

现象：文案版上线后，较窄窗口下「Copilot 54%」的百分号溢出胶囊背景之外（主人截图）。

根因（两层，均以 Chromium 实测取证，探针 `.dsh-research/merged-capsule-impl/textform-*`）：
1. **≤520px 的 `max-width:52vw`** 把胶囊钳得比文案窄：420 视口实测 seg 右缘超出胶囊右缘 4px；
2. fixed 宿主 shrink-to-fit 被视口剩余空间压窄时，flex 压缩额度段——四路位置钳位（挂载/拖动/释放/视口 resize）不含「胶囊内容变宽」这一路径，额度文案到货后无人重钳。

修复（sk `…`，全量 193/193/0，bundle `a81f549b…92`）：
- `[data-seg]{flex-shrink:0}`：分区不参与 flex 压缩；
- `.skc-stack{align-items:flex-start}` 与 `.skc-capsule{width:max-content}`：胶囊恒为内容全宽；
- `ResizeObserver`（胶囊尺寸变化 → 重跑视口钳位，jsdom 守卫跳过，dispose 断开）；`measureSize` 改以胶囊 rect 为准（宿主可能窄于胶囊）；
- ≤520 放开 `max-width:52vw` 为 `max-width:none`（防出屏交给位置钳位；≤480 compact 已隐藏名称）。

验证：420 视口实测 seg 右缘 401 < 胶囊右缘 412（不再溢出）；1280 视口同验；截图 `textform-narrow-capsule-3x.png` / `textform-capsule-3x.png`。

## 12.16 UI 优雅化重构 + impeccable polish + 实拍守卫工具（2026-11-10）

全案与决策记录：`docs/ui-redesign.md`（功能清单/设计现状/令牌修正/钉死契约串/Round 2 记录）。要点：

- **样式层重写**（保留 client-dom.test.mjs 钉死的全部 CSS 契约串）：修正 4 个失效令牌（`border-secondary`/`bg-elevated`/`bg-hover`/`label-warning` 不存在于 DSH 主题，恒走硬编码回退），换真实 alias 阶梯；footer emoji 字形（👁⚙⟳⊞✕）全换 `client/icons.mjs` 线性 SVG；分段 Tab、ghost/soft-primary/danger 按钮体系、品牌点头部（行情异常转警示红）。
- **impeccable polish**（craft-floor/operate 清单）：`::selection`/`caret-color` 主题化、`.skc-btn:disabled` 补齐、图表加载改 shimmer 骨架（reduced-motion 守卫内）、教学式空态、列表行键盘可达（tabIndex + Enter/Space）、toast `role="status"`、图标钮 `aria-label`。
- **图表主题跟随**：轴文字/昨收线走 `style` 属性 + `var(--dsw-alias-label-tertiary)`（SVG 表现属性吃不到 var()）；MA5 `#e8e8e8`（深底遗产、浅色不可读）改 `#94a3b8`。

**实拍抓获的存在性 bug（hidden 击穿）**：`.skc-layer{display:flex}` 作者优先级压过 UA `[hidden]{display:none}`——列表视图下详情覆盖层恒渲染、详情视图下列表层不隐藏（双层叠渲染）。vanilla 重写（12.10）引入、jsdom 不做 CSS 级联故全量绿也测不出，存活 1 天后由 CDP 截图人眼复核抓获。修复：`:host [hidden]{display:none !important}` 全局守卫（唯一 important；样式串已入 client-restyle.test.mjs 回归钉）。**教训：hidden 属性存在 ≠ 实际渲染；渲染层改动必须实拍。**

**实拍守卫工具（retro 收编，取代 /tmp 即兴重写）**：`scripts/cdp-shot.mjs`——指纹探针（新串在/死串不在）+ 键盘路径开面板 + 三视口截图（桌面面板/窄屏 sheet/详情）+ 双层叠渲染哨兵（列表视图下详情层 computed display 必须 none，即 hidden 击穿类的直接观测面）+ console error 计数 + `--down` 括号 trick 杀 chrome。运维纪律：起 chrome 一律 run_in_background（行内 `&` 吊挂输出管道）、build/test 前 chrome 进程数必须为 0（headless chrome 曾把整机 load 顶到 45、npm test 22s→700s、esbuild 卡 D 态）、`pkill` 必加 `[c]` 括号 trick（忘加曾 SIGTERM 自杀，012）。

验证：全量 `npm test` 绿（新增 `tests/client-restyle.test.mjs` 终态 11 用例：图标契约/footer 图标化/quote-error 状态类/令牌卫生/原生面与状态面/行键盘可达/hidden 守卫/emoji 零回潮；用例总数以命令输出为准）；构建指纹探针两轮（rev `5087049fc711` → `c6a83a293ae9`，下发字节与 `lib/client.js` 逐字前缀相等，client-only HMR 免重启）；CDP 三轮截图修复前后对照（双层叠渲染 → 单层干净），人眼复核通过。

## 12.18 footer 精简：合并开关与说明文案迁入设置（2026-11-10，主人反馈 → 已实现并验证）

主人截图反馈：footer 的「合并/拆分胶囊」切换钮与底层说明文案（免费行情延迟/数据边界）碍事。

变更：
1. **footer 只留一行五钮**（胶囊标的 picker + 隐私/添加/设置/刷新/关闭），合并切换钮与说明文案移除；
2. **设置对话框重排**：标题从「设置（备份与迁移）」改「设置」，新增「显示」区承载——「合并显示 quota」checkbox（仅 quota-watch 能力在线渲染，语义沿用 quotaMerge 持久偏好）+ quota.merge.hint 说明 + app.data-boundary 数据边界说明（自 footer 迁入的静态版）；备份与迁移区原样保留（自带节标题）；
3. i18n：删 `app.footer`/`app.footer.privacy`（footer 文案退役），新增 `settings.display`/`quota.merge.hint`/`app.data-boundary`；`app.settings` 值改「设置」。

**连带修复（主人截图暴露）——骨架静态文案语言实时跟随**：主人截图即中英混排（"Watchlist" + “6 个自选”）：挂载时语言 en、locale 特性后置 zh → 骨架化后 construction 时定格的文案不随 `onLangChange` 刷新（12.9 的实时切换语义被骨架化打破）。修复：panel/list/add 的 render/update 重套 `t()`（title/picker/按钮 title/设置区/市场 Tab/直连区/筛选文案——纯属性写，零重建，软键盘保活不受影响）。回归钉：三语言轮换断言（client-restyle.test.mjs）。

迁移说明：quota-merge 的 DOM 契约自 `.skc-footer` 迁至 `.skc-dialog--settings`（data-action 保留、aria-pressed → checkbox checked）；`.skc-quota-merge-on` 钉死串保留（现在着色设置行 label）。

验证：全量 `npm test` 212/212/0（重写 client-dom footer 合并开关用例、更新 quota-integration 选择器与 checked 断言、i18n data-boundary 断言、restyle +2）；CDP 实拍——footer 钮序 `privacy,add,settings,refresh,close`、零合并钮零说明文案，设置对话框合并开关（checked=true）+ 双说明文案 + 备份区在位，截图留证；HMR 下发确认。

## 12.19 隐私开关退役 + footer 持仓开关（2026-11-10，主人反馈 → 已实现并验证）

主人反馈：隐私开关（实例级金额遮挡）自用无价值；建议该位置改放「只看持仓」，开时列表才显持仓信息。

变更（采纳主人方案并前进一步）：
1. **footer 隐私按钮移除**：隐私遮挡自 UI 退役。实例 `privacyMode=false`（迁移前实证，无卡死风险）；服务端 `privacyMode` 字段与 routes/校验保留兼容（无 schema 变更），展示层遮挡路径（maskIf/MASK）代码保留但仅 API 可达时惰性生效——既有隐私遮蔽测试零改动全绿。
2. **footer 第一位 → 持仓开关**（公文包图标 `wallet` 新增 icons.mjs）：`data-action="holdings"`，aria-pressed + `.skc-toggle-on` accent 着色，与列表筛选同源 `ui.holdingsOnly`（持久偏好不变）。开态即原「只看持仓」语义：行显示盈亏金额/比例，关态显目标价徽章。
3. **筛选栏整个退役**：「只看持仓」迁 footer 后，筛选栏只剩刷新按钮——与 footer 刷新纯重复，一并移除（Tab 下直入行区，footer 单一刷新入口）。`.skc-filterbar`/`.skc-filter` CSS 与 i18n `privacy.on/off` 键同步删除；`backup.privacy-note` 去「隐私开关不加密」从句。

验证：全量 `npm test` 212/212/0（restyle footer 钮清单 privacy→holdings、icons 契约清单更新，隐私遮蔽/组合/integration 用例零改动全绿）；CDP 实拍——footer 钮序 `holdings,add,settings,refresh,close`、筛选栏零残留、持仓开关 accent 开态着色正确（截图留证，浅色主题令牌同步验证）；当前实例无持仓数据（quantity 全 null）→ 只看持仓行区为空属正确行为，盈亏行显示由既有 jsdom 用例（quantity 夹具）覆盖；HMR 下发确认。

## 12.20 面板设计语言对齐 qw（毛玻璃复刻，2026-11-10，主人反馈 → 已实现并验证）

主人反馈：sk 面板风格要与 qw 面板统一——毛玻璃复刻、关闭钮右上、二级返回左上。

**qw（.dqw-panel）设计 DNA 提取**（`dsh-quota-watch/lib/client.js`）：面板 = `bg-base 86%` 单层 color-mix + `blur(14px) saturate(1.3)` 真实半透明毛玻璃 + radius 10 + 单层阴影 `0 8px 24px .25` + 无 supports 回落实底；header 无分隔线（title 11px flex + 动作钮右侧内联）；关闭 24×24 ghost r6 右上、二级返回 28×28 ghost 左上；按钮 = 透明底 hairline 边 10px opacity .72 hover 交互面；次要区分隔 = **dashed** 虚线；密度 10-11px。

**sk 差距梳理与对齐**（12 项，详见本节与 ui-redesign.md）：
1. 毛玻璃：sk 原为 layer-2 94% 双层叠涂**全不透明**（12.8 为玻璃皮肤可读性引入）→ **复刻 qw 配方**（bg-base 86% + blur(14px) saturate(1.3)，supports-not 回落实底）。computed 实证：`blur(14px) saturate(1.3)`、alpha 0.47——页面文字透面板被柔化，与 qw 同观感；
2. 圆角 14→10；阴影对齐单层；max-height 对齐 `calc(100dvh - 24px)`；
3. sheet 去抓手/特殊圆角（qw sheet 即普通面板贴底）；
4. 头部去 border-bottom（qw 无分隔线），标题 13px→12px 收敛；品牌点与行情异常警示点保留（sk 身份记号）；
5. **关闭钮迁 header 右上**（24×24 ghost r6，`data-action="close"` 保留）；footer 不再放关闭；
6. 按钮对齐 qw panel-action：透明底 hairline 边 10.5px、opacity .78→hover 1、hover 交互面（primary/danger 变体保持语义色）；
7. 分隔语言改 **dashed**：备份区 border-top、目标价节 border-top（qw models/reset 同款）；
8. 对话框/toast 地板同配方 86%+blur（对话内覆盖层与面板同质）；
9. icon-btn 26→24 r8→r6（qw close 尺寸）；
10. chartbox 圆角 8；二级返回按钮已在左上（无需动）；footer 保留（sk 功能密度需要，qw 无 footer）。

**已知取舍**：玻璃皮肤下 bg-base 半透明时，86% 单层会比 12.8 的不透明地板更透——这是 qw 同款取舍（强 blur + 短面板），主人指名要这个观感；可读性若在某皮肤下不达标，回退通道是 `@supports not` 分支 + 单独皮肤调 token。

验证：全量 `npm test` 212/212/0（关闭钮用例迁 header、restyle footer 清单去 close）；CDP 实拍——毛玻璃透字效果、radius 10、header 右上关闭、footer 无关闭（computed backdropFilter/bg 断言 + 截图留证）；HMR 下发确认。

## 12.23 设置页重排——方案 B 行式设置列表（2026-11-11，主人拍板 → 已实现并验证）

主人反馈设置页编排混乱（「显示」区顶上放数据边界说明、开关 label accent 高亮像链接、备份区无覆盖警示），三方案（A 分区卡片 / B 行式列表 / C 最小改动）拍板选 **B**。

结构（`.skc-settings-body` 行式列表，块间 dashed 分隔）：
1. **合并显示 quota 行**：左标签右 **switch**（`skc-switch`：34×20、track checked=brand-primary、thumb=`switch-thumb` 令牌、纯 CSS 无依赖）；`data-action="quota-merge"` 契约保留，`skc-quota-merge-on` 钉死串改着色行标签（开态 accent）；
2. **导出备份行**：整行 `<a href="/stock-kanban/export" download>`（契约保留），副行「下载 JSON 到本机」，行尾 chevron；
3. **导入备份行**：整行 `<button>` → 文件选择，副行「覆盖模式：替换当前全部数据」**常显警示**（原仅在确认弹层）；
4. **页尾脚注**：数据边界说明（app.data-boundary，caption 弱化）——自「显示」区顶部迁出（它不是显示设置）；
5. 「显示」节标题与 `settings.display`/`backup.title` 键删除（行自描述，零死键）。

i18n 新增：`backup.export.hint`/`backup.import.hint`。语言实时跟随覆盖新行（render 重套 t() 清单已含 merge/hint/footnote）。

实施实录（一次性验证脚本抓获）：备份行 helper 误用行类名造成标签嵌套重复渲染——已修正（内层=`skc-setting-main`）。CDP DOM 契约实拍：三行（合并显示 quota/导出备份/导入备份）+ 三副行 + switch checked + 脚注 + export href 全部在位；多恢复标签页抢占截图框位问题未影响 DOM 断言（视觉观感由主人设备复核）。

验证：全量 `npm test` 213/213/0；HMR 下发确认。CDP DOM 契约实拍（真实挂载实例）：三行（合并显示 quota/导出备份/导入备份）+ 三副行 + switch checked + 脚注 + export href 全部在位；像素截图受 headless 多恢复标签页抢占限制未框中面板（工具层噪声，非产品问题）——视觉观感由主人设备复核（HMR 刷新即见）。

## 12.51 评审建议落地：/health 强断言 + EOL 治理（.gitattributes * -text）

- **建议 1（/health 强断言）**：routes.test /health 用例升级——先拉一次 `/quotes` 触达 (提供方,市场) 键，再断言 `providers.tencent.cn` 嵌套形态（failures=0、lastOkAt>0）+ /quotes 行 source 断言；解决 R2-1 定性的「计划断言与仅触达键设计自相矛盾」。修正一处初版失误：startServer 已默认种入 SYM，addSymbol 撞 duplicate——直接复用现标的。
- **建议 2（EOL 治理，战后微战役按主人指令提前落地）**：新增 `.gitattributes` 全仓 `* -text`（EOL 翻译全禁）——检出即精确 blob 字节，`.gitattributes` 优先级高于 `core.autocrlf`（含 Git for Windows **系统级**默认），三类 autocrlf 伪红从根上消除：①data-provenance 字节哈希守卫；②status 幻影 M；③ci-parity 新克隆重灌 CRLF。落地过程实录：`git add --renormalize .` 在 `-text` 新滤镜下会把工作区 CRLF **原样入暂存**（131 文件全行翻转，方向相反）——正确姿势为 reset 后只 add .gitattributes、再 `git checkout -- .` 重写工作区（130 个 CRLF 文件归 LF，全仓 `w/crlf` 归零）。既有 cat-file 写回补丁（§12.44 Task 0）不再需要，未来新克隆天然 LF。
- **测试**：全量 `npm test` **426/426 通过**（routes 18 含升级后 /health 强断言）。
- **运行时影响**：零——两项均为测试/仓库基建，不进 npm 包（0.3.5 与 0.3.4 运行时产物一致，如实告知主人）。

## 12.61 v0.3.10 发版（§12.59 数据口径 + §12.60 名称覆写 攒批收口）

- **发版前 dry-run 门（新链首跑实录）**：两次 dry-run 均因深交所接口对本机瞬时 RST fail-closed（重试间隔内未恢复）——按 2026-11-16 节奏条款裁决：**不绑架发版**，本版携带今晨 12:04 已 apply 的池数据（ee09ecf，同交易日漂移 ≈ 0），diff 门跳过；fail-closed 保证无任何半成品数据落盘。下次发版的 dry-run 覆盖本缺口。
- **发版链**：bump 0.3.9→0.3.10 → build（版本字面量 `grep -cF '"0.3.10"'` lib = 1）→ `chore(release)` aaf0dcd → **ci-parity OK @ aaf0dcdd**（465/465，干净克隆）→ 轻 tag → push main + tag（tag 单次推）→ release-monitor：CI run `43804795155` success（04:34:01Z）→ npm 三键 `latest=0.3.10`（RELEASE_LIVE=yes，published 04:35:21Z）。
- **tarball 核证**（发布包逐项）：`lib/client.js` 与本地构建**逐字节一致**（cmp）；`src/markets/search.mjs` 含 `overlayPoolNames`（ADR-0008 在包内）；`data/etf_stocks.json` sh518850 =「黄金ETF华夏」（§12.59 在包内，sha256 前缀 fe6b8720b7dfc469）。
- **本版内容**：池数据全量重刷（ETF 名称口径 948 条改名）+ 搜索名称行情覆写（ADR-0008）+ 文档四件（ADR-0008/数据节奏/GLOSSARY/AGENTS 索引）。
- **升级与实页**：`dshm_upgrade` 0.3.9→0.3.10 完成（npm 精确版）；宿主重启已完成（主人 2026-11-16 确认「重启好了」）。**实页点验闭环（2026-11-16 主人复核）**：添加标的搜 `518850` 显示「黄金ETF华夏」，与面板一致——覆写链在真宿主页生效，§12.60 的用户可见闭环就此完成。残留：行情链全挂时的池名兜底路径（fail-open）GUI 未演练，仅 jsdom 覆盖；无人工触发场景，留观。

## 12.62 验证记录体制改革：判例法定位成文 + 机读事实禁手抄 + 发布后单笔 bookkeeping + 归档线（主人质疑「一直新增、发版后还要更新等 commit」，钢人裁决四条全落）

- 裁决正文即本文件头「记录纪律」四条 + AGENTS「仓库事实」条款（决策单一权威在这里，本节只留事件指针）；正反方论证为口头裁决不另存档。事实底座：裁决时点 1007 行/59 节/近 3 天 46 笔 commit 触碰/发版后两笔记账 commit 实况。§12.61 的手抄机读事实系历史不回改，此后按新纪律执行。
