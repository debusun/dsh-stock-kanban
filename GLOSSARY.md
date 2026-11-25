# dsh-stock-kanban 术语表

DSH 多市场盯盘插件的领域语言：客户端以「浮动壳」直挂宿主页面，服务端持有全部业务数据，两端共享身份与时段模型。

## Language

**快照（Snapshot）**:
store 对外发布的单一不可变状态对象（business / quotes / quoteMeta / ui / toast / providers）；组件只经它或其字段读取状态。快照投递可携带变更切片（changed）；切片缺省（undefined）视为全量。
_Avoid_: state、全局状态

**变更切片（Changed Slices）**:
store 随快照投递的变更描述（quotes: 变化的标的 id 集、business、ui: 变化的键名、quoteMetaError）；组件读它决定整段重建还是活区 patch。切片缺省即全量（订阅回放/语言切换）；providers 为引用型例外通道（行情 tick 恒 emit 但切片为空）。
_Avoid_: diff、脏检查、事件总线

**活区（Live Region）**:
骨架内随行情 tick 原位改写的节点集（报价行、派生数字、按钮态）；tick 永不重建骨架与图表（图表仅在其数据引用变化时重画）。
_Avoid_: 热区、动态区、重绘区

## 浮动界面

**胶囊（Capsule）**:
浮动壳内常驻的可拖拽信息 pill（视觉 26px、命中区 ≥44px）；点击开面板，是插件在宿主页面的主要入口。
_Avoid_: 悬浮框、悬浮球、FAB、widget

**浮动壳（Float Shell）**:
直挂 document.body 的 open shadow host（`data-dsh-stock-kanban-float`）；合并胶囊（stock 胶囊；嵌入协议在线时额度段并入其中）与面板渲染其内，样式不外泄（ADR 0001、ADR 0003）。
_Avoid_: 容器、overlay、插槽（已退役）

**浮动壳契约（Float Shell Contract）**:
浮动壳的挂载与形状约定——body 直挂 + open shadow root、`inject: []`（无宿主注入通道）、位置记忆挂 host left/top、面板锚定胶囊弹出；由 `tests/client-dom.test.mjs` + `tests/package-shape.test.mjs` 执有，违反即 `npm test` 失败。
_Avoid_: 挂载守卫、插槽契约（已退役）

**位置记忆（Position Memory）**:
合并胶囊的自由坐标 {x,y} 持久化（键 `dsh-stock-kanban:float-position`）；渲染时按实测几何与安全区钳位，历史格式不迁移。
_Avoid_: 贴边停靠、dock、吸附

**合并胶囊（Merged Capsule）**:
单枚胶囊两段（stock 段 | 1px 分隔线 | quota 段）构成的单一拖拽单元：一套位置记忆、一个 z 层级；分区点击各自开面板；额度段渲染 qw 胶囊同款全名文案（GLM/Copilot + 百分比，数字常驻；2026-11-10 修订，迷你条退场），无数据则隐藏（ADR 0003 及其第 10 条修订）。
_Avoid_: 胶囊组、合并悬浮框、合并面板

**待处理提醒（Pending Reminder）**:
额度段上的琥珀小点：quota-watch 有待处理的兑换结果（overview 的 `manualOutcome` 或 `manualOutcomeError`）时显示，即使没有额度数字；点击打开 quota-watch 面板查看详情（ADR 0003 第 3 条）。
_Avoid_: 待办、提示点

**嵌入协议（Embed Protocol）**:
宿主插件与访客胶囊之间的 window 名字空间 CustomEvent 握手与生命周期（探测/能力/嵌入/心跳/拆分）；规格见 docs/interop/capsule-embed-protocol.md（CEP v1）。
_Avoid_: 插件间依赖、peer 声明

**本地标的池（Pool）**:
随插件分发的 data/*.json 候选列表（代码 + 简称），由刷新管道生成，入池前经报价校验。简称口径：ETF 池取腾讯报价名（与添加后面板展示同源），A股 / 港股池取列表名。定位：候选名单 + 离线兜底，名称展示权在名称覆写。
_Avoid_: 数据库、缓存、词表

**名称覆写（Name Overlay）**:
搜索返回前，池来源行经行情链快照以行情名覆盖池名（ADR-0008）——搜索名与添加后面板名恒一致；行情链不可用保留池名（fail-open）。
_Avoid_: 名称刷新、实时池

**代码内本地表**:
写在源码里的固定小列表（INDEX_CATALOG 指数目录、COMMON_COINS 常用币）。与池文件的分工：小而稳定的不发行数据文件。
_Avoid_: 硬编码列表、常量表

**在线搜索源**:
行情商提供的搜索接口（smartbox、OKX instruments），列表与行情天然贴近。
_Avoid_: 上游搜索、远程搜索

**行情链（Quote Chain）**:
某市场取数的提供方顺序，全插件单一权威：批量快照、详情单码、添加校验、K线/分时备源共用同一条链与同一本提供方记账（失败计数、退避、缓存）。搜索源与行情链是两个概念，提供方可以不同（美股搜索走腾讯、行情主源是东方财富）。
_Avoid_: 行情源、数据源、各写各的降级链

**退避（Backoff）**:
提供方真实上游尝试失败后的计时暂停，按 (提供方, 市场) 记账：窗口内该提供方被整链跳过、不发上游请求，时长自 30s 起逐次翻倍、300s 封顶，真实成功即清零；退避期间行情照常应答——由链上后续源或既有缓存供数。诊断载荷以 failures / backoffRemainMs 透出。
_Avoid_: 熔断、封禁、拉黑

**降级（Fallback）**:
标的未由其行情链首选提供方供数的供数事实（整源失败或源内静默丢码均触发逐源补位）；降级行标注实际供数方（source）与首个失败源（fallbackFrom），详情页脚注常显数据源。与退避的分工：退避是提供方的暂停状态，降级是标的的供数结果。
_Avoid_: 备用源、兜底（源）

**混合搜索（Hybrid Search）**:
池优先、池不满 30 条时才打在线搜索源补足；上游失败仍返回池结果并带错误标记。
_Avoid_: 双源搜索

**市场门禁（Market Gate）**:
搜索结果逐行校验 market 与请求 Tab 一致；smartbox 全市场混排，无门禁即串台（0.3.1 实录）。
_Avoid_: 结果过滤

**死码（冻结价）**:
已退市或长期停牌、但行情链仍返回最后价的代码（如 sz000024 = 40.50）。池靠刷新时的报价校验排除；刷新后新死的要等下次刷新。
_Avoid_: 废码、失效代码

**报价校验（Quote Validation）**:
入池或添加前，以「取到名称且价格 > 0」判定代码有效；格式对 ≠ 标的存在。全链传输失败 ≠ 标的不存在：前者报行情暂不可用（稍后再试），后者才报未找到。添加校验另拒两类身份模型不可表达的代码：港股人民币柜台（8xxxx，报价 CNY 与 HKD 身份模型不符）与美股点号类别股（报价链按点号切分会取错标的）——与搜索侧门禁同口径。
_Avoid_: 行情验证

**按代码添加（Add-by-code）**:
添加标的对话框中，搜索无匹配或失败时以当前 Tab 归一化的代码直接发起添加的动作行；与搜索结果行共用添加校验与反馈出口，名称由行情链取回真名。2026-11-25 定案取代常驻「直接输入代码」区块（搜索框成为唯一常驻输入，故障恢复语义收进本动作）。
_Avoid_: 直连输入（已退役）、直连添加

## 行情链（Data Sources）

**美股分时链（US Minute Chain）**:
美股详情分时的供数顺序：东方财富 trends2 → 雪球 minute.json → Yahoo chart 1 分钟（2026-11-17 定案，替换原 EM → Yahoo 双腿）。雪球腿以 guest 引导供全量 1 分钟序列（指数 .DJI/.IXIC/.INX 同形态）；动机是 2026-11-16 实录 EM 对机房 IP 整体封锁（SECID_TRANSPORT）且 Yahoo 持续 429 时分时两腿齐灭，插入中间活源保链。K 线链维持 EM → 腾讯不动。
_Avoid_: 备用源堆叠、单源分时

**加密链（Crypto Chain）**:
加密货币快照/K线/分时的供数顺序：OKX → Binance（2026-11-17 定案，终结 OKX 单源）。binance 公共 REST 零鉴权：快照 >2 标的走 symbols 参数一次批量、坏码整批 400 时退化逐标的、5xx 整批抛错触发提供方退避；口径对齐 OKX（快照 prevClose＝24h 滚动开盘、分时＝5m×288 滚动窗、K线 adjust none）。binance 可用性与部署地强相关（2026-11-06 曾实测 451），与 OKX 封禁域不对称——备源价值所在；日线切分差异（OKX UTC+8 / binance UTC）为已知备源形态。
_Avoid_: 单源加密行情

## 涨跌配色

**涨跌语义（Color Semantics）**:
涨跌配色的方向约定，单档全局生效，三选一：红涨绿跌（A股惯例，默认档）、红跌绿涨（国际惯例）、原生语义。B/S 买卖标记与徽章恒取涨色/跌色（买=涨色、卖=跌色），随档位换向；平盘与无涨跌数据恒中性灰，不参与换向。2026-11-16 定案推翻 2026-11-15「全局红涨、不做 per-market」的旧决策（ADR-0009）。
_Avoid_: 红绿主题、涨跌颜色全局翻转、盈亏独立配色

**原生语义（Native Semantics）**:
涨跌语义的第三档：逐标的按其市场当地惯例着色——A股红涨绿跌；港股、美股、加密货币绿涨红跌；指数随所属市场。前提边界：四个市场 Tab 单市场过滤（持仓开关在市场过滤之后生效），同屏不混色；未来若出现跨市场同屏视图需重开混色议题。
_Avoid_: 跟随行情、自动配色、按系统语言选档

