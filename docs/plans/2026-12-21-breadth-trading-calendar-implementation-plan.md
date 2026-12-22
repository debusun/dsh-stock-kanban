# breadth 交易日历修复与 a-stock-data 知识导入实施计划

- 日期：2026-12-21
- 设计来源：grill-with-docs 共识（第 1 轮 Q1–Q9、第 2 轮 Q1–Q9 全部按推荐锁定，对话即需求）
- 关联：ADR-0012（本批新建）；知识上游 a-stock-data（Apache 2.0，本地镜像 `.dsh-research/a-stock-data/`）

## 目标

1. **销账**：修复 GLOSSARY「涨跌家数」明文已知限制「法定节假日不建模」——breadth 采集器接深交所官方月度交易日历，节假日不再误标交易日、不再空轮询。
2. **知识入库**：把 a-stock-data 的防封知识、数据源优先级原则、北向披露变化固化为 GLOSSARY 词条 + AGENTS 验收纪律（零代码）。
3. **决策留档**：五项「不做的决定」（涨停温度计 / fetch-gate 主动限流 / 基金品类 / 北向资金 / 主力净流入）写进 ADR-0012，防重复评估。

**明确不做**：涨停温度计（UI 密度 + 波段方法论弱相关 + agent 侧 skill 可覆盖）；sessions.mjs 顺修（ADR 记理由）；任何新模块、新 npm 依赖、新设置项、新 UI 元素。

## 规划期偏差声明（与 grill 共识的三处小偏差，均为同原则下的收口）

1. **月表三张**（共识为当月+下月两张）：`tradingDateOf` 回看会跨月界（如 1 月 1 日假期回锚上年 12 月 31 日），只载两张时该场景回退推断产生错误日期。改为**上月+当月+下月**三张，一次首载 3 个请求，彻底消灭回看边界分支——与共识「多拉消灭分支逻辑」同一原则。
2. **词条更名**（共识为「东财防封」）：腾讯限流 / clist 502 等④坑位句不是东财事实，单独立词条违反勿增实体。合并为一个词条「源风控与限流」，一个知识一个家。
3. **量纲交叉引用句裁撤**（共识第⑤项）：核查发现 GLOSSARY 无量纲词条，该知识已由 `src/markets/chart.mjs` 头注 + `docs/verification.md` §12.52/§12.53 自档——加交叉引用反增实体，不落盘。

## 架构快照

现状（`src/breadth.mjs`）：`get()` → `isMarketOpen("cn", t)` 判开市 → 开市走 60s TTL、闭市走冻结分支 `cache.data.date === tradingDateOf(t)`；`tradingDateOf` 纯时钟推断（周末/盘前回看上一工作日，节假日不建模）；两腿（push2/sina）各经采集器自持取数闸（ADR-0010 v1.2）。

本批改动（单文件 + 文档）：

```
get() 入口 fire-and-forget ensureCalendar(t)
  └─ 三张月表经取数闸（provider=szse, market=cn, ns=calendar, key=YYYY-MM, cache 24h）
       └─ 成功 → calMonths Map；失败/非法 → null（闸缓存，TTL 内不重打）

sessionOpen = isMarketOpen("cn", t) && (calIsOpen(today) !== false)
  └─ 日历说今天非交易日 → 走既有闭市冻结分支 → tradingDateOf(t)（日历化）回锚上一交易日
       └─ 快照冻结、零上游；日历未加载(undefined) → 放行，行为与现状逐字一致

tradingDateOf(t) = 日历已加载 ? 回看首个 open 日 : 现有推断（原逻辑原样保留为兜底）
```

关键性质：**不新增任何定时器、不 await 进热路径、不抛错进 breadth 错误路径**；`/health` 的 `breadth` 键自动多出 `szse` 账本（gate.health() 现有机制，零新代码）。

## 全局约束（逐字继承自仓根 AGENTS.md / 既有决策）

- 运行时零 npm 依赖；本批不得新增任何依赖。
- **新增上游调用一律经取数闸 `src/fetch-gate.mjs`，勿手写退避/在途合并**（AGENTS 仓库事实铁律）。
- 验证链一律 `set -o pipefail;` 前缀；引用测试计数以当前 HEAD 当场实跑并注明语境，不得沿用历史记录。
- build/test 前确认 `test -d node_modules`（缺则 `npm ci`，`npm_config_cache` 指向 workspace 内缓存）；重进程前确认无 headless chrome 残留（`bash scripts/check-chrome-clean.sh`）。
- 机读事实（CI run id、发布时间戳）禁手抄，只留可查命令指针。
- `src/breadth.mjs` 不在客户端 bundle 图内（四文件名单外）→ `lib/client.js` 应零 diff，此为零 diff 断言依据。
- 无额外命名/版本约束。

## 文件结构与职责

| 文件 | 动作 | 职责 |
|---|---|---|
| `GLOSSARY.md` | 修改 | T1：新词条「源风控与限流」「北向资金」+「行情链」词条补链序原则句；T5：新词条「交易日历」+「涨跌家数」词条修订 |
| `AGENTS.md` | 修改 | T1：仓库事实 ns 清单补 `calendar`；新增「源验收四条」纪律行 |
| `docs/adr/0012-breadth-official-trading-calendar.md` | 新建 | T2：日历腿决策 + 五项不做的决定 |
| `tests/breadth.test.mjs` | 修改 | T3：存量夹具路由化迁移 + 新增 6 判例（先红） |
| `src/breadth.mjs` | 修改 | T4：日历腿最小实现（唯一生产代码改动） |
| `docs/verification.md` | 修改 | T6：§12.N+1 追记（N = 现文件末节号 +1，当场查） |
| `docs/plans/2026-12-21-breadth-trading-calendar-implementation-plan.md` | 本文件 | — |

不变式：`client/` 全目录、`src/{identity,model,portfolio,sessions}.mjs`、`src/fetch-gate.mjs`、`src/routes.mjs`、`src/store.mjs` 均不动；i18n 无新键；`data/` 不动。

## 任务清单

### T1 · 知识词条入库（GLOSSARY 三处 + AGENTS 两处）

**Consumes**：ADR 编号 0012（T2 产出，文案先行引用）。**Produces**：无代码消费方。

**Step 1**：`GLOSSARY.md` 的 `## 行情链（Data Sources）` 节、「美股快照链」词条之前，插入新词条（逐字）：

```markdown
**源风控与限流（Source Risk & Rate Limits）**:
公开行情源的访问纪律与风控阈值（知识源 a-stock-data，2026-12-21 导入）。**东财**有 IP 级风控——社区实测阈值：>5 次/秒、≥10 并发、1 分钟 ≥200 次、5 分钟 ≥300 次；铁律：串行不并发、间隔 ≥1s 带抖动、Keep-Alive 复用连接、正常 UA + Referer；实测案例（2026-06）：10 线程无限流 45000+ 请求致 push2/push2his IP 级封禁 20+ 小时，且多子域各走各的 WAF（push2 被封 ≠ datacenter-web 不可用）。**腾讯**不封 IP，但连续 5000+ 次后返回空（限流非封禁，降速即恢复）；push2 `clist` 列表端点 2026-09 起成片 502（本仓未依赖）。本仓的机制化对应：取数闸按（提供方， 市场）逐腿记账退避 + UA 池轮换；胶囊当前请求形态距阈值两个数量级，主动限流暂缓（ADR-0012），批量/全市场扫描类功能落地前必须先补。
_Avoid_: 裸请求不限速、东财全域连坐、批量循环逐只拉
```

**Step 2**：`GLOSSARY.md` 同节「行情链」词条正文末尾（`_Avoid_` 行之前）追加一句（逐字）：

```markdown
链序原则（2026-12-21 自 a-stock-data 固化）：能用腾讯/交易所官方就不碰东财——东财只服务它独有、别处拿不到的数据（龙虎榜/解禁/资金流/涨停池类）；本仓 cn/hk/us 链序已天然符合，此处成文防未来链序漂移。
```

**Step 3**：`GLOSSARY.md` 同节「加密链」词条之后，插入新词条（逐字）：

```markdown
**北向资金（Northbound Flow）**:
沪深港通资金数据，本仓不接入（ADR-0012）：北向自 2024-08 起收紧盘中实时披露——同花顺源沪股通（hgt）分钟序列尚完整、深股通（sgt）常只余零星点且量级异常；东财全系净买额字段自断供起返回 NaN/0。上游在退化，接入即承接债务；权威日统计走 HKEX 官方文件，agent 侧按需取用。
_Avoid_: 实时北向净买入、北向情绪指标
```

**Step 4**：`AGENTS.md`「仓库事实（易踩）」节，diag 行内的 `` `breadth` 涨跌家数；`` 替换为（逐字）：

```markdown
`breadth` 涨跌家数、`calendar` 交易日历；
```

**Step 5**：`AGENTS.md` 同节「基线数字与测量语境当场实跑」条目之后，新增一条（逐字）：

```markdown
- **新增上游取数前先过「源验收四条」**：不用注册/key、不绕反爬、能说清单位与日期口径、有第二来源可对数——四条全过才接，接入时在 `docs/verification.md` 记双源对数结果与数据边界（口径承 a-stock-data 整合记录，2026-12-21 导入；ADR-0012 即按此办理）。
```

**验证**：`set -o pipefail; grep -cF '源风控与限流' GLOSSARY.md` 输出 `1`；`grep -cF 'calendar' AGENTS.md` 输出 `1`（T1 前该词在 AGENTS.md 零命中，加后恰 1；grep -c 计 0 即 exit 1，逐条单独跑勿入 && 链）。预期：五处落盘、零代码文件变动（`git status --short` 仅两文件）。

### T2 · ADR-0012 落盘

**Consumes**：T1 词条引用其编号。**Produces**：`docs/adr/0012-breadth-official-trading-calendar.md`。

**Step 1**：新建文件，全文逐字如下：

```markdown
# ADR-0012：breadth 官方交易日历与 a-stock-data 知识导入

- 日期：2026-12-21
- 状态：已采纳（实施计划 2026-12-21-breadth-trading-calendar）
- 知识上游：a-stock-data（Apache 2.0）「§12.1–12.4 自包含实现」的 trading_calendar（深交所月度日历）、「数据源优先级 & 东财防封」

## 背景

GLOSSARY「涨跌家数」明文已知限制：法定节假日不建模——节假日工作日被推断为交易日，breadth 日期锚定错误且全天每 60s 空轮询上游。a-stock-data 提供深交所官方月度日历（`monthList`，`jybz` 0/1）与东财防封一手经验，经 grill 对齐按「如无必要勿增实体」裁剪导入。

## 决策

1. **日历腿唯一落点 breadth.mjs**：`tradingDateOf` 是已知限制的唯一受灾区；sessions.mjs 开市窗不动（节假日只是行情链空转几十秒，无实害，顺修扩面），ADR 记录在案。
2. **惰性 sidecar，热路径零 await**：`get()` 入口 fire-and-forget 预载，加载完成前同步查表未命中即走现有推断；无新增定时器（需求 8.2 不变）。
3. **三张月表**：上月+当月+下月一次首载（每月共 3 请求），跨年回看（1 月 1 日回锚上年 12 月）由上月表覆盖，消灭边界分支。
4. **一律经取数闸**：`account = { provider: "szse", market: "cn", ns: "calendar", key: "YYYY-MM" }`，闸缓存 `cache: true, ttlMs: 24h`——结构非法月份返回 null 同被缓存，TTL 内不重打，无重试风暴；`/health` 的 breadth 键自动多出 szse 账本；diag `ns=calendar` 成为第五取数路径。
5. **组合开市判定**：`isMarketOpen("cn", t) && (calIsOpen(today) !== false)`——节假日时钟窗内组合为假 → 既有闭市冻结分支自动吞掉轮询，不写任何「if 节假日」特例。
6. **轻校验 + 永不抛入 breadth 错误路径**：非数组/空数据/行字段非法（`jybz` ∉ {0,1} 或 `jyrq` 非 ISO 日期）→ 该月按无数据处理；未加载/失败一律静默回退现有工作日推断。skill 原文「缺日抛错」是其调度语境，不照抄——氛围数据要的是坏月份弃用，不是新故障面。
7. **知识入库与验收纪律**：源风控阈值、链序原则、北向披露变化入 GLOSSARY；「源验收四条」（零鉴权/不绕反爬/说清单位日期/有第二源对数）入 AGENTS 仓库事实。

## 不做的决定（防重复评估）

- **涨停温度计**：push2ex 涨停/炸板/跌停池 + 速算不接。理由：header chip 已在信息密度天花板（现 4 段，加 3 段必乱；仅 title 等于看不见，仅极值出声要引入阈值逻辑=新实体）；涨停情绪是打板域指标，与主人波段方法论（月选→周确认→日择时）弱相关，主用宽度信号上涨占比已在显示；同数据可由 agent 侧 skill 按需覆盖。常驻成本（东财新请求流/解析/速算/i18n/测试）对方法论不需要的数据不成立。
- **fetch-gate 主动限流**：当前单用户胶囊 + ulist 合批 + 60s TTL 距东财 5 req/s 阈值两个数量级，被动退避够用。批量/全市场扫描类功能立项时重开。
- **基金净值品类**：胶囊是盘中实时工具，基金净值日频收盘后更新，放进实时行情表是错频；4 市场身份模型是定案，品类扩张是高门槛决策。主人基金分析需求由 agent 侧承担。
- **北向资金**：上游 2024-08 起在退化（sgt 不可靠、东财 NaN），不接退化源。
- **主力净流入（详情页一行，腾讯快照 main_net_wan）**：比温度计贴近波段方法论但够不上「必要」；需求真实出现再立项。

## 被否决方案

- get() 内 await 日历：给行情热路径加异步耦合，szse 不可达时首查延迟最高至超时窗。
- sessions.mjs 顺修：见决策 1。
- 整月完整性校验（skill 的日期集合比对）：调度器纪律，氛围数据不需要。
- 财联社涨停池备胎：随温度计一起砍；日历腿失败已走静默回退，无需备胎。
- 日历持久化（localStorage/host store）：月频数据内存三张即可，宿主重启重拉 3 请求，无值得持久化的状态。

## 后果

- breadth 已知限制销账（GLOSSARY「涨跌家数」限制句与 breadth.mjs 交易日推导区头注释两处同步）：节假日锚定正确、零空轮询；日历未加载的前几拍行为与现状逐字一致（自愈：首个错误锚定快照在下一次 get() 被冻结分支重取纠正）。
- GLOSSARY「涨跌家数」限制句删除、「交易日历」新词条建立。
- szse.cn 成为第 6 个上游依赖（零鉴权 GET，月频 3 请求）；可达性纳入 scripts/probe-upstreams.mjs 的候选清单（非本批必做）。
- 全套测试净增 6 判例；存量夹具迁移为 URL 路由式（szse 域名分流）。
```

**验证**：`grep -cF 'ADR-0012' dsh-stock-kanban/docs/adr/0012-breadth-official-trading-calendar.md` ≥ 1；T1 词条文中引用的「ADR-0012」有实体指向。

### T3 · 测试先行（夹具路由化迁移 + 6 判例，确认红灯）

**Consumes**：T4 未实施的现状（新判例必须红）。**Produces**：路由式夹具与 6 判例（T4 使其转绿）。

**Step 1**：`tests/breadth.test.mjs` 顶部（夹具常量区）加路由助手与日历夹具（逐字）：

```js
// URL 路由夹具：szse 域名走日历腿（默认空月表 → 推断兜底，等价现状），其余按域名分流
const CAL_EMPTY = { data: [] };
// szseMonth：按深交所真实形态回**全月逐日**（含周末与假日，jybz=0）——openDays 只列开市日
function szseMonth(y, m, openDays = []) {
  const days = new Date(y, m, 0).getDate();   // JS 月份 0 基的顺延：传 12 得 12 月长度
  const rows = [];
  for (let d = 1; d <= days; d++) {
    const ds = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    rows.push({ jyrq: ds, jybz: openDays.includes(ds) ? "1" : "0" });
  }
  return { data: rows };
}
function routeFetch({ push2, sina, szse }) {
  const calls = { push2: 0, sina: 0, szse: 0 };
  async function fetchImpl(url) {
    const u = String(url);
    if (u.includes("szse.cn")) {
      calls.szse++;
      if (!szse) return new Response(JSON.stringify(CAL_EMPTY), { status: 200 });
      return szse(u);
    }
    if (u.includes("push2.eastmoney.com")) { calls.push2++; return push2(); }
    if (u.includes("sina.com")) { calls.sina++; return sina(u); }
    throw new Error("routeFetch: unexpected url " + u);
  }
  return { calls, fetchImpl };
}
const flush = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };
```

**Step 2**：存量 12 个测试逐个迁移——模式统一：原 `fetchImpl = async () => { calls++; ... }` 改为 `routeFetch({ push2: async () => new Response(PUSH2_BODY, { status: 200 }) })` 并把断言里的 `calls` 换成 `route.calls.push2`；新浪判例的分页 mock 挪进 `sina(u)` 闭包（url 透传，按 node/page 正则解析的页序逻辑原样保留，页间 150ms sleep 不变）；szse 不传 → 空月表 → 推断兜底，全部原断言语义不变。**两个合计断言判例不适用机械替换，改按腿分列**：「逐腿退避判据2」首拍 push2===1 且 sina===2（两节点并行首拍各 1 次），第二拍两计数与首拍全同（若断言两端同替换会恒真，「退避窗内零新增上游」检出力静默归零）；「并发合并」push2===1 且 sina===7（sh_a 3 数据+1 哨兵、sz_a 2 数据+1 哨兵；原 `calls===8` 与「无在途合并会是 16」行内注释随之按分列口径改写）。其余 10 个判例机械替换成立。逐测试清单：快路径 / TTL / 闭市补取 / 跨日冻结 / 盘前补取 / 新浪降级 / 新浪分页失败 / 并发合并 / 逐腿退避判据1 / 判据2 / 两级口径判据3 / 诊断判据7（共 12 个 `test()` 块，按名对号）。

**Step 3**：文件末尾追加 6 判例（逐字；夹具：12 月 synthetic 日历全工作日开市、仅 12-21（一）与 12-22（二）闭市；1 月：1-1 闭市、1-4 起工作日开市）：

```js
// —— 交易日历（ADR-0012）：szse 月表 + 推断兜底 ——
const CAL_DEC = szseMonth(2026, 12, ["2026-12-01","2026-12-02","2026-12-03","2026-12-04","2026-12-07","2026-12-08","2026-12-09","2026-12-10","2026-12-11","2026-12-14","2026-12-15","2026-12-16","2026-12-17","2026-12-18","2026-12-23","2026-12-24","2026-12-25","2026-12-28","2026-12-29","2026-12-30","2026-12-31"]); // 12-21/12-22 synthetic 假日闭市
const CAL_NOV = szseMonth(2026, 11, ["2026-11-02","2026-11-03","2026-11-04","2026-11-05","2026-11-06","2026-11-09","2026-11-10","2026-11-11","2026-11-12","2026-11-13","2026-11-16","2026-11-17","2026-11-18","2026-11-19","2026-11-20","2026-11-23","2026-11-24","2026-11-25","2026-11-26","2026-11-27","2026-11-30"]);
const CAL_JAN = szseMonth(2027, 1, ["2027-01-04","2027-01-05","2027-01-06","2027-01-07","2027-01-08","2027-01-11","2027-01-12","2027-01-13","2027-01-14","2027-01-15","2027-01-18","2027-01-19","2027-01-20","2027-01-21","2027-01-22","2027-01-25","2027-01-26","2027-01-27","2027-01-28","2027-01-29"]); // 1-1/1-2/1-3 闭市
const szseMonths = () => async (url) => {
  const m = String(url).match(/month=(\d{4}-\d{2})/)[1];
  const body = { "2026-11": CAL_NOV, "2026-12": CAL_DEC, "2027-01": CAL_JAN }[m] ?? CAL_EMPTY;
  return new Response(JSON.stringify(body), { status: 200 });
};

test("日历锚定【判例1】：节假日周一盘中冻结于上周五快照，多拍零上游", async () => {
  let t = Date.parse("2026-12-18T10:00:00+08:00");
  const rt = routeFetch({ push2: async () => new Response(PUSH2_BODY, { status: 200 }), szse: szseMonths() });
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  await b.get(); flush();
  assert.equal(rt.calls.push2, 1);
  t = Date.parse("2026-12-21T10:30:00+08:00");   // synthetic 假日周一盘中
  const r = await b.get(); await flush();
  assert.equal(r.breadth.date, "2026-12-18");     // 回锚上周五
  assert.equal(r.error, null);
  for (let i = 0; i < 3; i++) await b.get();      // 连续多拍
  assert.equal(rt.calls.push2, 1);                // 冻结零轮询（现状下节假日工作日会每 60s 重取）
});

test("日历未加载【判例2】：前几拍回退推断与现状一致，日历到位后自愈", async () => {
  let resolveDec;
  const decPending = new Promise((r) => { resolveDec = r; });
  const rt = routeFetch({
    push2: async () => new Response(PUSH2_BODY, { status: 200 }),
    szse: (url) => {
      const m = String(url).match(/month=(\d{4}-\d{2})/)[1];
      if (m === "2026-12") return decPending;   // 只挂起 12 月；其余月立即空表
      return Promise.resolve(new Response(JSON.stringify(CAL_EMPTY), { status: 200 }));
    },
  });
  let t = Date.parse("2026-12-21T10:30:00+08:00");
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  const r1 = await b.get();                        // szse 挂起 → 推断路径：假日周一被当交易日（现状行为）
  assert.equal(r1.breadth.date, "2026-12-21");
  resolveDec(new Response(JSON.stringify(CAL_DEC), { status: 200 })); await flush();
  t = Date.parse("2026-12-21T10:35:00+08:00");
  const r2 = await b.get(); await flush();         // 日历到位 → 组合判假 → 冻结分支回锚重取
  assert.equal(r2.breadth.date, "2026-12-18");     // 自愈：错误锚定被重取纠正
  assert.equal(rt.calls.push2, 2);
});

test("szse 传输失败【判例3】：静默回退推断，breadth 无感、error 不置位", async () => {
  const rt = routeFetch({ push2: async () => new Response(PUSH2_BODY, { status: 200 }), szse: async () => { throw new Error("szse down"); } });
  const t = Date.parse("2026-12-21T10:30:00+08:00");   // 假日周一，日历拉不到 → 推断路径
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  const r = await b.get();
  assert.equal(r.error, null);
  assert.equal(r.breadth.total, 7830);             // 数据照常供数
  assert.ok(b.health().szse && b.health().szse.cn.failures >= 1);   // szse 账本在记
});

test("szse 字段非法【判例4】：整月弃用回退推断，闸缓存不重打", async () => {
  const bad = { data: [{ jyrq: "2026-12-01", jybz: "2" }] };
  const rt = routeFetch({ push2: async () => new Response(PUSH2_BODY, { status: 200 }), szse: async () => new Response(JSON.stringify(bad), { status: 200 }) });
  const t = Date.parse("2026-12-21T10:30:00+08:00");
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  const r = await b.get(); await flush();
  assert.equal(rt.calls.szse, 3);                  // 三张月表首载（上月/当月/下月）——未实现时为 0，先红
  assert.equal(r.breadth.date, "2026-12-21");      // 推断兜底
  assert.equal(r.error, null);
  const before = rt.calls.szse;
  for (let i = 0; i < 3; i++) await b.get(); await flush();
  assert.equal(rt.calls.szse, before);             // null 月表被闸缓存，TTL 内零重打
});

test("跨年衔接【判例5】：1-1 假日冻结于 12-31，1-4 开市正常翻新", async () => {
  let t = Date.parse("2026-12-31T10:00:00+08:00");
  const rt = routeFetch({ push2: async () => new Response(PUSH2_BODY, { status: 200 }), szse: szseMonths() });
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  const r0 = await b.get(); await flush();
  assert.equal(r0.breadth.date, "2026-12-31");
  t = Date.parse("2027-01-01T10:30:00+08:00");     // 假日周五（上月表覆盖回看）
  const r1 = await b.get(); await flush();
  assert.equal(r1.breadth.date, "2026-12-31");
  assert.equal(rt.calls.push2, 1);                 // 冻结零上游
  t = Date.parse("2027-01-04T10:30:00+08:00");     // 开市周一
  const r2 = await b.get();
  assert.equal(r2.breadth.date, "2027-01-04");     // 开市满龄重取翻新
  assert.equal(rt.calls.push2, 2);
});

test("日历腿记账【判例6】：/health 出 szse 账本，成功清零", async () => {
  const rt = routeFetch({ push2: async () => new Response(PUSH2_BODY, { status: 200 }), szse: szseMonths() });
  const t = Date.parse("2026-12-18T10:00:00+08:00");
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  await b.get(); await flush();
  const h = b.health();
  assert.ok(h.szse && h.szse.cn, "szse 账本应在 breadth health 内");
  assert.equal(h.szse.cn.failures, 0);
  assert.ok(h.szse.cn.lastOkAt !== null);
});
```

**验证**：`set -o pipefail; npm test 2>&1 | tail -5`——预期：6 判例全红（判例 1/2/5 因 `tradingDateOf` 未日历化、判例 3/6 因 health 无 szse、判例 4 因 szse 零调用）、存量 12 判例全绿；失败计数 = 6（当场实跑记录精确数字与语境：冷进程）。判例 3 若执行中偶发红（szse rejection 在 `await b.get()` 内的传播时序），在断言前补一行 `await flush()` 即可，不动取数闸语义。

### T4 · breadth 日历腿最小实现（转绿）

**Consumes**：T3 的判例与夹具；`src/fetch-gate.mjs` 的 `run(account, attempt, {cache, ttlMs})` 契约（在途合并按 key、null 也缓存、throw 记退避）。**Produces**：`calMonths`/`calIsOpen`/`ensureCalendar`/`fetchCalendarMonth`（仅文件内私有，无导出）。

**Step 1**：`src/breadth.mjs` 头部常量区（`PUSH2_URL` 之后）追加（逐字）：

```js
const SZSE_CAL_URL = "https://www.szse.cn/api/report/exchange/onepersistenthour/monthList";
const CAL_TTL_MS = 24 * 3600 * 1000;
```

**Step 2**：替换交易日推导区（两处）——①区头注释（src/breadth.mjs:21-22），被替换原文（紧邻给出）：

```js
// —— 交易日推导（东八区）：周末取上一周五；工作日开盘前（<09:30）取上一工作日；其余为当天。
//    法定节假日不建模（与 sessions.mjs §12.33 同口径）：节假日工作日会误标为当天，已知限制。
```

替换为（逐字）：

```js
// —— 交易日推导（东八区）：官方交易日历（ADR-0012）已加载月份以深交所口径为准（含调休周末）；未加载/回看出界回退周末/盘前推断。
```

②`tradingDateOf` 函数，被替换原文（紧邻给出）：

```js
function tradingDateOf(t) {
  const { weekday, minute } = cnClock(t);
  if (weekday === "Sat" || weekday === "Sun" || minute < 570) return cnDate(prevTradingDay(t));
  return cnDate(t);
}
```

替换为（逐字）：

```js
// 官方交易日历（ADR-0012）：已加载月份以深交所口径为准（含调休周末），未加载/回看出界回退推断。
const calMonths = new Map();   // "YYYY-MM" → Map("YYYY-MM-DD" → open?)；月度静态数据，进程内不刷新
const calIsOpen = (dateStr) => calMonths.get(dateStr.slice(0, 7))?.get(dateStr);   // undefined = 未加载

function monthsAround(dateStr) {
  const y = Number(dateStr.slice(0, 4)), m = Number(dateStr.slice(5, 7));
  const fmt = (yy, mm) => `${yy}-${String(mm).padStart(2, "0")}`;
  return [fmt(m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1), dateStr.slice(0, 7), fmt(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1)];
}

function prevCalDay(dateStr) { return CN_DATE_FMT.format(Date.parse(dateStr + "T00:00:00+08:00") - 86400000); }

function inferenceTradingDateOf(t) {   // 原纯时钟推断原样保留为兜底（weekends/盘前回看上一工作日）
  const { weekday, minute } = cnClock(t);
  if (weekday === "Sat" || weekday === "Sun" || minute < 570) return cnDate(prevTradingDay(t));
  return cnDate(t);
}

function tradingDateOf(t) {
  const { minute } = cnClock(t);
  const today = cnDate(t);
  if (calIsOpen(today) === undefined) return inferenceTradingDateOf(t);
  if (calIsOpen(today) && minute >= 570) return today;
  let d = today, guard = 40;
  while (guard-- > 0) {
    d = prevCalDay(d);
    const open = calIsOpen(d);
    if (open === undefined) return inferenceTradingDateOf(t);   // 回看出界（理论上三张月表不会发生）
    if (open) return d;
  }
  return inferenceTradingDateOf(t);
}
```

**Step 3**：`LEGS` 定义之后追加日历腿（逐字）：

```js
// —— 日历腿（ADR-0012）：一律经取数闸（ns=calendar），null 月表同样被闸缓存（TTL 内不重打）；
//    轻校验：行字段非法 → 整月 null；任何失败只记 szse 账本，绝不抛入 breadth 错误路径。
async function fetchCalendarMonth(ym) {
  const res = await fetchImpl(`${SZSE_CAL_URL}?month=${ym}`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`szse HTTP ${res.status}`);
  const payload = await res.json();
  const rows = payload?.data;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const out = new Map();
  for (const r of rows) {
    const d = typeof r?.jyrq === "string" ? r.jyrq : "";
    const flag = String(r?.jybz);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || (flag !== "0" && flag !== "1")) return null;
    out.set(d, flag === "1");
  }
  return out;
}

/** 惰性 sidecar（ADR-0012）：get() 入口 fire-and-forget，热路径不 await；月度静态数据进程内不刷新 */
function ensureCalendar(t) {
  for (const ym of monthsAround(cnDate(t))) {
    if (calMonths.has(ym)) continue;
    gate.run({ provider: "szse", market: "cn", ns: "calendar", key: ym }, async () => {
      const rows = await fetchCalendarMonth(ym);
      if (rows) calMonths.set(ym, rows);
      return rows;
    }, { cache: true, ttlMs: CAL_TTL_MS }).catch(() => {});
  }
}
```

**Step 4**：`get()` 内被替换原文：

```js
  async function get() {
    const t = now();
    const sessionOpen = isMarketOpen("cn", t);
```

替换为（逐字）：

```js
  async function get() {
    const t = now();
    ensureCalendar(t);   // 惰性 sidecar：fire-and-forget，加载前同步查表未命中走推断（ADR-0012）
    const sessionOpen = isMarketOpen("cn", t) && calIsOpen(cnDate(t)) !== false;   // 日历说今天非交易日 → 按闭市；未加载 undefined → 放行走现有口径
```

**Step 5**：文件头注第 1–5 行职责描述后追加一行（逐字）：

```js
 * 官方交易日历腿（ADR-0012）：深交所月度日历经取数闸（ns=calendar）预载上月/当月/下月，交易日推导与开市判定以已加载月份为准，未加载/失败静默回退推断——节假日不再误标、不再空轮询。
```

**验证**：`set -o pipefail; npm test 2>&1 | tail -5`——预期：T3 的 6 判例转绿、存量 12 判例保持绿；若仍有红，停下按判例名定位，不得改判例迁就实现（判例即契约）。

### T5 · 日历词条落盘（GLOSSARY 两处）

**Consumes**：T4 已实施（词条描述的语义已存在）。**Produces**：无。

**Step 1**：`GLOSSARY.md` 的 `## 交易时段（Trading Sessions）` 节「美股隔夜时段」词条之后，插入新词条（逐字）：

```markdown
**交易日历（Trading Calendar）**:
A 股交易日的官方权威口径：深交所月度日历（`szse.cn/api/report/exchange/onepersistenthour/monthList?month=YYYY-MM`，逐日 `jybz` 0/1），**涨跌家数**采集器消费——首载上月/当月/下月三张（经**取数闸**，ns=calendar，月度数据闸缓存 24h），交易日推导与开市判定以已加载月份为准（含调休周末），未加载/结构非法/网络失败一律静默回退周末/盘前推断，绝不使 breadth error 置位。取代旧节假日盲区限制（ADR-0012）。
_Avoid_: 节假日表硬编码、日历失败报错
```

**Step 2**：「涨跌家数」词条正文中被替换原文：

```markdown
（当日无快照则补取一次，跨交易日缓存重取；周末/盘前推导上一交易日，法定节假日不建模与时段表同口径）
```

替换为（逐字）：

```markdown
（当日无快照则补取一次，跨交易日缓存重取；上一交易日由官方**交易日历**锚定，日历未加载时回退周末/盘前推断）
```

**验证**：`grep -cF '交易日历（Trading Calendar）' dsh-stock-kanban/GLOSSARY.md` 输出 `1`；`grep -cF '法定节假日不建模' dsh-stock-kanban/GLOSSARY.md` 输出 `0`（此条预期 0——grep -c 计 0 即 exit 1 属预期，单独跑勿入 && 链）。

### T6 · 全套验证与发版

**Consumes**：T1–T5 全部。**Produces**：verification 追记 + 发布版本。

**Step 1**：环境闸（逐条单独跑）：

```bash
cd dsh-stock-kanban && test -d node_modules && echo ok
bash scripts/check-chrome-clean.sh
```

（node_modules 缺失：`npm_config_cache=~/workspace/.dsh-research/npm-cache-dsh-stock-kanban npm ci` 后重跑。）

**Step 2**：产物零 diff 断言（breadth.mjs 不在 bundle 图内的依据）：

```bash
set -o pipefail; npm run build 2>&1 | tail -2 && git -C . diff --exit-code -- lib/client.js && echo LIB-CLEAN
```

预期：`LIB-CLEAN`；若 diff 非空 → 停，bundle 图有未知边，查清再动。

**Step 3**：全套测试（当场记录基线对照——T3 开始前 HEAD 的基线计数在 T3 首跑时已记，此处断言 基线+6 全绿）：

```bash
set -o pipefail; npm test 2>&1 | tail -3
```

**Step 4**：verification 追记：`docs/verification.md` 末尾 §12.N+1（N 以 `tail -40 docs/verification.md` 查末节号当场确定，禁沿用历史编号），记：改动摘要、基线数/终数与冷热语境、判例清单指针、上游探针事实（`node scripts/probe-upstreams.mjs` 不含 szse——如实记「未探测，月度 3 请求低频」）、ADR/GLOSSARY 指针。

**Step 5**：发版链（仓根 AGENTS.md 逐字顺序）：`node scripts/refresh-pools.mjs`（dry-run，实质变化才 --apply + chore(data) 随版，本批预期空 diff 跳过）→ fix 提交（不含版本号）→ bump（package.json + package-lock 两处）→ `npm run build` → `chore(release): vX.Y.Z` → 轻量 tag → push 前跑 `scripts/ci-parity.sh` 与 `scripts/sensitive-scan.sh`（零命中才发）→ push → `../01_docs/dsh-intall-know-how/tools/release-monitor.sh <owner/repo> <tag> <npm包> <版本>`（`../` 自仓库根解析）。

**Step 6（可选，发版前热验）**：`node scripts/hot-deploy.mjs src/breadth.mjs` 装机 + 宿主重启（ESM 缓存，重启后才生效）→ 开面板 A 股 Tab 触发 breadth 采集（日历腿惰性，须先有 get() 调用 szse 才入账本）→ **生效判据（区分度 100%）**：`curl -s http://127.0.0.1:3080/stock-kanban/health | grep -F szse`——`/health` 的 breadth 键出现 szse 子键即新代码已生效（旧代码必无此键；lastOkAt 非空 = 日历腿成功，仅 failures>0 = szse 不可达但同样证明新代码在跑；routes.mjs:440 直透 gate.health()）。chip 正常与 diag 无 `ns=calendar` 刷屏仅作辅观察：非节假日新旧表现逐字相同（恒真）、szse 成功路径零 diag（无信号），均不构成生效证明。

## 执行纪律

- 开始实现前批判性复查整份计划；发现缺项/矛盾/命名不一致/验证命令无效，先修计划再动手。
- 按任务顺序执行，不无声跳步、合并步或改变任务目标；每完成一个任务跑该任务定义的验证。
- 阻塞、重复失败或计划与仓库现实不符 → 立即停下说明，不猜。
- 当前若在 main/master 且主人未明确同意，开始实现前先确认分支。
- 全部任务完成后跑最终验证并输出修改摘要。

## 最终验证

1. `set -o pipefail; npm test 2>&1 | tail -3`——基线 + 6 全绿（语境：冷进程，当场实跑数字入 verification）。
2. `npm run build && git diff --exit-code -- lib/client.js`——产物零 diff。
3. `git status --short`——改动文件恰为：GLOSSARY.md、AGENTS.md、docs/adr/0012-*.md、tests/breadth.test.mjs、src/breadth.mjs、docs/verification.md、docs/plans/本计划（七个，无出入）。
4. 发版后 `release-monitor` 两阶段确认上架。
