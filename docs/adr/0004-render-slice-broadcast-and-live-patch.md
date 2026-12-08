# 切片广播 + 活区 patch：渲染漏斗的演进（取代「update 即全量重建」惯例）

**Status**: accepted（2026-11-11，实施「渲染切片广播 + 活区 patch」改造；经三轮独立评审收敛，评审台账 `.dsh-research/render-plan-review-scratch/ledger.md`）

**Supersedes**: 无——ADR 0001 的「订阅漏斗（store.subscribe → 单一 renderAll）+ 视图簇 `{ el, update(snapshot), dispose }` seam」决定维持不变；本 ADR 是该 seam 内部的演进细化，不推翻任何既有 ADR。

## Context

- 旧惯例：`store.set()` 无相等性检查，每次 emit 触发 renderAll，list/detail 整段 `replaceChildren()` 重建——detail 视图每次 tick 白建整棵图表 SVG（K 线 180 根 ≈ 540+ 节点，数据并未变化：图表数据本身有 fetchKey 守卫不重拉，重画纯属 DOM 浪费）。
- 为此散落 4 处「重建补偿」补丁：detail 编辑跳绘守卫、detail 光标捕获/恢复、list 焦点抢救、list 拖拽冻结——各带失效模式（跳绘只认 `data-field` 输入框：确认条/周期 Tab 按钮聚焦时键盘焦点照样每 15s 丢失）。
- 同一种病已发版后实机引爆两次：detail 编辑丢软键盘（§12.17）、add 对话框同根因（§12.17 第一层）；capsule.mjs（原位 textContent）与 add.mjs（骨架静态化）已经各自发明了一遍正确模式——正确做法在库内，只是没长成模块。

## Decision

1. **切片广播契约**：快照投递携带变更切片 `changed = { quotes: Set<id>|"all", business: boolean, ui: string[]|"all", quoteMetaError: boolean }`；`changed` 只随 emit 浅拷贝投递（`l({ ...state, changed })`），**state 本体与 `getState()`/订阅回放永不携带**——缺省（undefined）即全量语义（回放、语言切换直呼 `renderAll(getState())` 天然全量）。
2. **实质变化判定域**：quotes 行指纹（JSON 序列化剔除 `fetchedAt`；`quoteTime` 计入——它是展示字段，休市/停牌指纹不变 → 静默）+ `business.rev/loaded` + ui 逐键 + `quoteMeta.error` + providers 引用 + toast 引用。全部相等 → 更新 state 但不 emit。**providers 引用是例外通道**：poll 响应每 tick 新引用 → poll 路径恒 emit（quotes 为空切片），emit 跳过只在非 poll 的 set 路径生效。
3. **视图自门控**：重建触发收敛到三条——`changed` 缺省（全量）、`changed.business`（结构变化）、`changed.ui` 含各视图结构键；quotes-only tick 一律活区 patch。detail 空态（list 视图）早退不白做。
4. **detail 骨架**：按标的一次构建（头部/报价行结构/周期 Tab/图表框/持仓表单/目标价表单/确认条插槽）；报价行与派生域（paintLive）原位写；图表仅在其数据引用变化（loadChart 完成/失败）、周期切换、resize 时重画。
5. **list keyed 行复用**：行结构按 symbol 身份跨 tick 复用，行内动态域（价格/涨跌/尾巴列双分支）原位写；`business` 或结构键变化才整区重建。拖拽中 patch-only（零节点增删/重排，几何快照假设不变；结构重建跳过标记、endDrag 补一次全量）。
6. **panel chrome 门控**：picker/header/footer 按 `business`、`quoteMetaError` 与面板结构键（panelOpen/view/showAdd/showSettings/lastMarket/capsuleSymbolId/quotaCapable/quotaMerge）门控；toast 走 `patchToast` 引用比对轻路径，不依赖全 render。
7. **四处补偿补丁退役**：detail 编辑跳绘守卫、detail 光标捕获/恢复、list 焦点抢救、list 拖拽冻结（机制替换追记见 verification §12.17/§12.24）。构建脚本版本注入断言随 minify 开启改为字面量检查（版本字面量在 + `__APP_VERSION__` 标识符不在）。

## Considered options

- **订阅侧切片选择器**（`subscribe(fn, selectors)`）：五个视图的规模下是过度设计——只有一个 adapter 的 seam 是假想 seam；快照自带切片改动面最小、测试接线不动。
- **维持全量重建 + 补丁**：同种病已引爆两次、每个新交互（确认条、新表单字段、新 Tab）都是下一个爆点；五处守卫是永续利息，修根因是一次性兑付。

## Consequences

- GLOSSARY「快照」词条扩展（可携带变更切片）并新增「变更切片」「活区」两词条。
- 图表节点替换语义明确：tick 零改动，数据引用变化/周期切换/resize 才重画——「切周期卡片弹跳」类问题的根源面进一步收窄。
- 移动端每 15s 一次的 600 节点级重建 + 布局读链消失；键盘焦点、文本选区、IME 组合在全视图受身份稳定保护（不再只护输入框）。
- 已知遗留（本 ADR 不覆盖，另行安排）：服务端 `getQuoteFull` 绕过缓存/退避（第二落点）；单市场 >60 只行情截断无提示；`detail.mjs` onWinResize 仍走骨架重建（与现状等价，编辑中 resize 行为留实拍观察）。（修订追记 2026-11-16：resize 闸已收口——rAF 合并 + 150ms 节流 + 二元组守卫，见 §12.58）

## 追记：切片契约的跨缝核对（2026-12-07，/improve-codebase-architecture 单项裁决当日落地；未发版）

**背景**：本 ADR §1/§3 把「谁因什么重建」拆成一个生产者（`client/store.mjs` 的 `deriveChanged`）与各视图自带的门。此后两侧各自测试很厚、缝上为零——驱动 setter 的测试只断言 store，断言视图门的测试把 `changed` 当字面量手搓给视图。2026-12-01 同日两起因此对 `npm test` 不可见：

1. `holdingsOnly` 漏 panel 结构键 → 退出筛选后 footer chip 卡死（97d7f72）：一行修复加一条字面量回归，缺口原样留给下一个键。
2. ADR-0010 给 `breadth` 切片按**引用**比对：`/breadth` 每 tick 响应都是新对象 → 面板打开期间（任意市场 Tab，`pollBreadth` 不看 `lastMarket`）每拍 emit `breadth` 切片 → panel 判结构变化走 `render()`（picker option 全量重建 + `placePanel` 布局读链）。§3「quotes-only tick chrome 不重建」与 Consequences「布局读链消失」在默认设置下自 12-01 起失效，随 v0.3.15 / v0.3.16 发出；守卫「quotes-only tick picker 身份不变」绿，只因手搓的切片里没有 `breadth`。

**决定**：

- **切片按内容比对**：`breadth` 与报价行同口径——内容指纹（剔 `fetchedAt`），数字不动则不 emit，内容真变才投递。生产者侧一处改动，五处消费者的门不动；「视图自门控」（§3）原样保留。
- **跨缝核对成为契约的一部分**：`tests/client-slice-seam.test.mjs` 只走真实接口（真实 store + fetch 桩 → `main.mjs` renderAll 同款扇出 → 真实视图，不手搓 `changed`）：breadth 同内容两拍不重建 / 内容真变仍更新，以及 11 个 ui 键 × 视图反应矩阵；守卫要求 `DEFAULT_UI` 每个键登记一行——新增 ui 键不加行即红，漏门当场红。

**Considered Options**：

- panel 把 `breadth` 降为活区（只重画 header meta，不走 `render()`）：更贴 §3 本意，但要拆 `render()` 的 header 段，今日不做——内容比对后 `breadth` 引发的重建至多每 60s 一次且仅在数字变动时；列为后续。
- 回到订阅侧选择器：上文已否决，不重开。
- 把各视图的结构键收成单一注册表：与「视图自门控」并存需修订本 ADR，且矩阵已把「漏键」从静默变成红——先观察，不预做。

**Consequences**：

- 面板打开期间每拍重建 chrome 的回归关闭；`/breadth` 轮询节奏不变（服务端缓存，闭市上游零流量）。
- 核对中发现两处空结构键：`quotaCapable` 全仓无读者（panel 列为结构键但 `render()` 不读；store 注释所称 footer 门控已不存在）、`quotaMerge` 的读者只有 quota-embed（无 guest 时无 DOM 后果）。两者只在键变化时各触发一次空重建，无害；是否移出结构键表 / 退役 `quotaCapable` 另案。
- GLOSSARY「变更切片」补齐五类并写明「同内容不算变化」；AGENTS「新增 ui 键核对三消费方」改为「登记矩阵行」。
