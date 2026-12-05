# ADR-0007：行情链单一权威（数据化链表 + attempt 注入 runner）

日期：2026-11-15　状态：已采纳（grill-with-docs 两轮共识；实施计划 `docs/plans/2026-11-15-quote-chain-single-authority-implementation-plan.md`，随 v0.3.5 落地）

「行情链」（GLOSSARY：某市场取数的提供方顺序）这一知识曾有三份手工拷贝——`quotes.mjs` 的 `CHAINS`+`providers[]`（批量快照）、同文件 `fullAdapter`+`getQuoteFull` 循环（详情单码）、`search.mjs` 的 `resolveDirect` try/catch 腿（直连添加校验）——同步靠注释维系（「链序与 quotes.mjs CHAINS.us 一致」）。漂移已实际发生：2026-11-13 `resolveDirect` 缺腾讯美股腿，EM push2 502 + Yahoo 429 期间直连添加全线误报 symbol-not-found（1e31a38 修复）；补新浪一条腿的税是双提交双文件（b87734b + 12bedba）加 mock 扩容。另外 cn/hk 的 K线/分时经 `routes.adapterFor` 只挂腾讯一条腿，从未进链——正是 dce614a 美股指数 K线整块挂的事故形状，只是尚未在 cn/hk 爆。

**决定**：新建 `src/markets/chain.mjs` 作为链与提供方记账的唯一权威。`createChain({ now, diag, ttlMs, providers })` 工厂产出 `{ runChain, health, now }`；失败计数 / 指数退避 / TTL 缓存 / 在途合并三件套随提供方走、整体收进 chain（per-(provider, market) 键，键内再按 `ns` 命名空间分缓存）。四个消费者全部改吃同一 runner：批量快照（quotes.getQuotes）、详情单码（getQuoteFull）、直连添加校验（resolveDirect）、cn/hk K线与分时备源（routes kline/minute）；us 详情内部链维持原样（us-detail 私有缓存/退避暂不并入）。runner interface 为 `runChain(market, ns, codes, attempt, opts)`：`attempt(provider, codes) → Map<code, value>`，**抛错 = 传输失败**；`opts.validate(value) → boolean`，不过 = 无数据；两者合成 per-row 一等语义 `errorKind: 'transport' | 'no-data'`——校验路径的 quote-unavailable ≠ symbol-not-found 由此而来，不再各处私记。字段口径适配（批量 ulist、单码、K线 CSV、分时 trends）留在各消费者与 markets 模块，chain 只管顺序与记账。

## Considered Options

- **四形态大 interface（runner 内置 getBatch/getSingle/getKline/getMinute）**：拒绝——四形态字段口径根本不同，强行收进 chain 会把它变成字段适配垃圾场，interface 撑宽而 depth 下降。
- **只共享链表数据、各调用方保留自己的循环**：拒绝——把注释同步升级成代码同步只解决一半漂移，三本互不知晓的退避账依旧（quotes 有 per-(provider,market) 退避、resolveDirect 全链裸打、us-detail 私有账）。
- **模块单例状态**：拒绝——markets/ 层模块级可变状态已是已知 wart（SECID_CACHE 无 reset、seedUSSecid 暗写）；工厂 + host.mjs 单点装配 + 测试显式建实例，与核心层 DI 惯例（createQuoteService/createRoutes/Store）一致。
- **校验路径绕过退避（用户主动添加低频，怕误伤）**：拒绝——共享账本让校验成功也清零 failures（一次成功校验即上游存活证据，加速全链恢复）；退避期快速失败返回陈旧缓存或 quote-unavailable，不会误拦有效代码。
- **us-detail 内部链并入 chain**：暂缓——其私有缓存/退避/口径一并迁移 diff 大、验证面大，违背「一步动一处」；chain 稳定一个版本后再评估。
- **K线复权口径**：hk 备源腿 fqt=0（对齐腾讯实际输出：qfq 键缺失回落 day，`adjust` 如实上报 none），cn 腿 fqt=1（与腾讯 qfqday 同口径）——避免腾讯挂、EM 接管时同一标的历史价位整体跳变。EM K线 volume 单位与 qfq 有效性以探针实测定口径（§12.52），不预判。

## Consequences

- 补一条腿 = 改 chain 链表一处 + 对应 markets 模块；编排测试（tests/chain.test.mjs，fake providers 直测补位/退避/记账）与传输拓扑测试（globalThis.fetch 桩 + 真实解析函数）各护各的，`mockFetchWorld` 不再随加腿扩容。
- cn/hk K线/分时获得 EM 备源腿（`eastmoney.fetchKline/fetchMinuteDetail` 补 `directSecid` 分支与可选 `adjust` 参数，us 路径行为不变）；腾讯 K线端点不再单点。README 行情来源表同步。
- `fullCache`/`guardedFull`/`fullAdapter` 删除，双份记账归一；单码请求 = 长度 1 的 code-set，缺行随成功响应进 TTL 缓存（10s 窗口，详情轮询 15s 自愈，行为差异可忽略）。
- 校验请求完全继承提供方退避（与轮询同账同罚同恢复）。
- 与 ADR-0006 无冲突（0006 管搜索源分工：池 vs 在线；本 ADR 管取数链形状）；ADR-0004（渲染漏斗）、ADR-0005（路由围栏）不触碰。client 零改动，`lib/client.js` 产物无 diff。

## 补章：取数闸抽出——记账的唯一载体（2026-12-05，/improve-codebase-architecture 钢人裁决 + grill 两轮定案）

**背景**：本 ADR 把「失败计数 / 指数退避 / TTL 缓存 / 在途合并」收进 chain，但记账机制仍是 chain 的私有实现——后来者只能抄：`breadth.mjs`（ADR-0010，逐字相同的 30s→300s 公式）、`us-detail.mjs` 自管链「熔断」（同公式，且直接读 `Date.now()` 无法注入时钟）与 Yahoo 固定 120s 变体（违反 GLOSSARY 退避定义）。四本账并存，GLOSSARY「同一本提供方记账」在字面上已不成立。

**决定**：记账机制抽出为独立模块 `src/fetch-gate.mjs`——取数闸（GLOSSARY 词条）：`createFetchGate({ now, diag, backoffBaseMs, backoffMaxMs })` → `{ run, health, now }`，`run({ provider, market, ns, key }, attempt, { cache, ttlMs })`。chain 内部改经取数闸记账，对外 `{ runChain, health, now }` 与快照链行为不变（七套件 88/88，测试一字未改）。行情链仍是链序与补位的唯一权威；取数闸只是记账的唯一载体。

**账本归属（真权衡）**：涨跌家数采集器**共用机制、自持账本**，不与行情链合并账本。否决合账：breadth 的 push2 与快照链 EM 腿同 host（push2.eastmoney.com），合账能让一边被封两边停打；但 breadth 是氛围数据，其新浪 crawl（vip.stock.finance.sina.com.cn）失败会把快照链最后一道备源（hq.sinajs.cn，另一 host）一并关掉 30s~300s——氛围数据的故障不降级核心行情。

**Considered Options**：

- 从 chain 上暴露 gate 方法——为 breadth 量身加宽 chain 接口，深度下降；拒绝。
- breadth 当一条 runChain 链（合成码）——ADR-0010 否决理由（无标的维度）仍成立；不再议。

**Consequences**：

- 两级口径随取数闸统一：传输失败才计退避，源有应答但无数据不计。
- 诊断统一 `provider.fail`（新增 `ns` 字段）；`breadth.fail` 退役；`/health` 并列 `breadth` 账本（此前 `breadth.health()` 生产零调用）。
- 修掉一个活缺陷：「push2 死、新浪活」下 breadth 整本账被新浪成功清零，push2 每 60s 重打、退避从不触发——现按腿退避。

**后续（第二步，另起拷问；本 ADR「us-detail 内部链并入 chain」暂缓项仍在）**：① us-detail 工厂化，去模块级状态，删三个 `reset*ForTests` 导出；② Yahoo 固定 120s 改指数退避后首窗从 120s 缩到 30s——按提供方给退避底数还是接受，需定；③ `chart.*.fail` 退役（us-detail.test 5 处断言随改）；④ 图表腿挂 provider 对象、删 routes 两张 attempt 表；⑤ 关闭暂缓项。

## 补章（二）：暂缓项关闭——美股图表链并入行情链（2026-12-05，grill 两轮定案；实施计划 `docs/plans/2026-12-05-chart-chain-unification-implementation-plan.md`）

**决定**：`us-detail.mjs` 整文件删除。图表腿挂到 provider 对象（`kline` / `minute`），链序按（取数形态， 市场）收进 `CHART_CHAINS`——与 `CHAINS` 同为 chain.mjs 的内置链权威；runChain 增可选 `order`（图表链序表由调用方下发）。新增 `src/markets/chart.mjs`（`createChartService({ chain, quotes, diag })` → `{ kline(symbol, period), minute(symbol) }`，与行情服务同形）：收编有效性判定、错误映射、结果备忘与后处理，K线/分时两条路由变纯转发。腿归位：Yahoo 分时 → yahoo.mjs，腾讯美股 K 线（含后缀记忆，经参数下发）→ tencent-us.mjs，`nyDate` → sessions.mjs；雪球进提供方表（只服务分时）。上节「后续」五项：① 收窄为只清 us-detail 的状态（雪球 cookie 与 EM secid 是提供方内部记忆，「提供方记忆态实例化」另案）；②–⑤ 全部落地。

**四项行为变化（先以探针在旧接口上坐实红，再转绿）**：

> 评审修订 2026-12-05（Q1，重要）：上句对第 3 项的后半句（非 429 的 4xx 归 no-data）不成立——它没有独立红探针；红证据为评审在旧实现上的复演（`.dsh-research/review-chart-chain-scratch/R3-probe5-404-at-5ba4105.log`：旧 `fetchMinuteDetail` 对 Yahoo 404 回 `fetch-failed`，红在目标断言）。四条 B1 探针覆盖第 1、2、4 项与第 3 项的首窗。

1. **共账**：美股图表腿与快照腿按 (提供方, 市场) 记同一本账（向 cn/hk 图表腿看齐）。旧实现每个美股提供方两本账（快照腿指数退避 / 图表腿「熔断」或固定窗），Yahoo 快照腿退避时分时腿照样去打。
2. **腾讯美股 K 线腿有了退避**（旧实现只发 diag、不记账）。
3. **Yahoo 撤固定 120s，改术语表缺省指数退避**：首窗 30s（每故障期多冒一次险），稳态封顶 300s（请求量降六成）；非 429 的 4xx 归 no-data，不记账。
4. **分时有效性统一**：≥2 点才供数，不足交下腿（旧美股 1 点即供数、由路由改判）。

**错误映射：任一腿有应答 → 无数据类，全腿传输失败 → 加载失败**（沿用 cn/hk 图表路径与 runChain 的既有规则，§12.35「退化答案不是传输故障」）：前腿传输失败不改写后续腿的「无数据」——EM 被封、雪球盘前回空时报「无数据」比「加载失败」如实。
> 评审修订 2026-12-05（Q4，建议）：原文写作「末腿裁定」，把混合规则简化过头。准确规则：全腿传输失败 → `fetch-failed` + 末腿传输错误；任一腿有应答（含 no-data / 点数不足）→ 保留该应答腿的错误码。边角：中腿有应答且末腿传输失败（如 Yahoo 429）时，结果为 `no-data`、末腿的传输错误不进 errorDetail，只在 diag 的 `provider.fail` 里。是否在该边角保留末腿传输 detail 属行为变化，另案。

**共账是双向的**：快照腿退避 → 同 (提供方, 市场) 的图表腿同窗跳过；反过来，美股图表腿一次传输失败后，同账的快照腿也在退避窗内被跳过（窗口 30s 起、真实成功清零）。cn/hk 图表腿向来如此；美股为本次新引入的影响，有界。

**不变**：cn/hk/crypto 图表零行为变化——含 crypto 链序 OKX → 币安（与 GLOSSARY「加密链」一致）；结果备忘仅美股（K 线 5 分钟 / 分时 30 秒）；各链链序。
> 评审修订 2026-12-05（Q2，阻断）：本补章初版曾把 crypto 链序写成 腾讯→EM→OKX→币安 并称之为「既有漂移」——不成立。并入前 runChain 对内置表按 `CHAINS[market]` 选序，`CHAINS.crypto = ["okx","binance"]`；旧 attempt 表里的腾讯 / EM 是「表内有、序列里无」的死条目。错序在提交 acbeb23 引入、5767f2a 纠正，未随版发出。教训：attempt 表的插入序 ≠ 生效序；以 `git diff` 判「零变化」触达不到无测试覆盖的路径。

**Considered Options**：

- us-detail 保留手写腿序、只换取数闸——留下第三张链序表与路由的 `market === "us"` 分叉，拒绝。
- runChain 从 `ns` 前缀猜取数形态——字符串约定耦合，拒绝。
- Yahoo 单独配退避底数（保 120s 首窗）——为一个提供方加一个旋钮，拒绝。
