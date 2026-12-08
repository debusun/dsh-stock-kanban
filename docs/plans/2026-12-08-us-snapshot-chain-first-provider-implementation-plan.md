# 美股快照链首选提供方改为腾讯美股 实施计划

## 目标

- 把 `src/markets/chain.mjs` 快照链 `CHAINS.us` 的首选提供方从东方财富改为腾讯美股（`["tencent-us", "eastmoney", "yahoo"]`），消除退避窗口到期那一拍的 2.1s / 12 次无效上游请求 / 280ms 宿主 CPU。
- K 线链 `CHART_CHAINS.kline.us` 与分时链 `CHART_CHAINS.minute.us` 一字不动（腾讯美股 K 线不复权，EM 前复权在前是正确性要求）。
- 链序假设以测试钉桩；东方财富退为降级首腿后，其补位路径继续有测试覆盖。
- 陈旧措辞（头注、测试标题、README 行情来源表）与记录（GLOSSARY、verification §12.80、归档环移）随改同步。
- 热部署并（经主人当场同意）重启宿主，使其今日在役；发版不在本计划内。

## 架构快照

- 行情链是 ADR-0007 立起的缝：`createChain()` 的 `runChain(market, ns, codes, attempt, opts)` 接口小、行为深，提供方是缝后的 adapter。本次只改权威表 `CHAINS` 里的一行数据，不碰接口、不碰任何 adapter 的实现。
- 改序后的可见变化只有两处：美股行的 `source` 为 `tencent-us`（详情页脚数据源显示「腾讯美股」）；东方财富补位时 `fallbackFrom` 为 `tencent-us`。
- 行情链与取数闸按 (提供方, 市场) 共账（ADR-0007 补章二）：改序后 EM 的美股账本主要由 K 线/分时腿驱动，与快照腿的退避联动行为不变。
- 决策正文已落 GLOSSARY（工作区现有未提交改动）：「美股快照链」「部署地可达性」两个词条 + 「行情链」词条旁注改写。

## 全局约束

逐字继承自仓库 `AGENTS.md` 与两轮 grill 共识：

- 验证链一律 `set -o pipefail;` 前缀（管道里 grep 匹配成功会吞掉命令的失败退出码）。
- 全量测试前确认无 headless chrome：`pgrep -f '[c]hrome-cft'`，**须单独一条命令跑**，空输出即干净。
- **免重建**：本次不触 `client/` 与 `src/{identity,model,portfolio,sessions}.mjs`（客户端 bundle 图只含这四个 src 文件；`chain.mjs` 的引用方 `quotes.mjs` / `markets/chart.mjs` / `host.mjs` 全在宿主侧）。
- 热部署只用 `scripts/hot-deploy.mjs`（备份 → 同目录临时 → rename 断链 → 逐字节 cmp）；宿主重启前不生效（ESM 缓存）。
- 宿主重启只走 `dshm_restart` 工具调用，**须主人当场同意，且是当轮最后一个动作，核验放下一轮**；对 3080 只做 GET。
- 验证记录新编号取末尾 §12.N+1 = **§12.80**；写入前先按归档线规则环移（「已闭环且无未验证债、未被 AGENTS/GLOSSARY/ADR 引用」的节移 `docs/verification-archive.md`，本处留一行索引）。
- 机读事实（时间戳 / 产物 sha / CI run id）禁手抄，只留可查命令指针；未验证不冒充已验证。
- `grep -c` 计 0 即 exit 1，禁入 `&&` 链。
- 发版约定「先提 fix 提交（不含版本号）」：本计划只产 fix 与 docs 两笔提交，不 bump、不 tag。
- 不新增 ui 键、不新增 i18n 文案（GLOSSARY 词条之外无新字符串）。
- 不生成飞书文档、不改飞书文档（本插件与飞书无关）。

## 输入工件

- 设计来源：本会话两轮 `/grill-with-docs`（Q1–Q15 全部按推荐确认）；研究底账 `/home/ubuntu/workspace/01_docs/research/2026-12-08-stock-kanban-perf.md`（工作区私有仓，非本仓）。
- 测量脚本（已归档，绝对路径引用本仓 `src/`，任意 cwd 可跑）：`/home/ubuntu/workspace/01_docs/research/2026-12-08-stock-kanban-perf/m2-server-hotpath.mjs`。
- 基线（写计划时核实）：分支 `main`，HEAD `fc3e21e`，`git status --short` 仅 ` M GLOSSARY.md`（本会话 grill 内联写入的 3 处词条改动，未提交）。干净 HEAD 全套 **580/580**（隔离 worktree 实测；verification §12.79 所记 579 是上一提交时点的数字，勿沿用）。
- 本计划已在隔离 worktree（`git worktree add` @ `fc3e21e` + 软链 `node_modules`）按任务顺序完整重放：Task 1–6 的红/绿形态、全套 582、归档 17 节均以实测输出校准过 Expected。

## 文件结构与职责

- Modify: `src/markets/chain.mjs`（`CHAINS` 表 `us` 行 + 依据注释）——链序唯一权威。
- Modify: `src/markets/eastmoney.mjs`（文件头 :2、:14 两行注释；`fetchQuote` 的 JSDoc :221）——只改陈旧措辞，零行为。
- Modify: `src/markets/tencent-us.mjs`（文件头 :2 一行注释）——只改陈旧措辞。
- Modify: `tests/chart-guards.test.mjs`（追加链序钉桩测试）——链序一致性守卫的家。
- Modify: `tests/quotes-full-us.test.mjs`（import + 头注 + 两个用例夹具）。
- Modify: `tests/quotes-us-chain.test.mjs`（整文件重写：头注 + 翻转一例 + 新增一例）。
- Modify: `tests/search-index.test.mjs`（翻转一例）。
- Modify: `tests/providers-eastmoney.test.mjs`（:49 测试标题）。
- Modify: `README.md`（行情来源表「美股」「指数」两行）。
- Modify: `GLOSSARY.md`（**已完成**，随 docs 提交入库；本计划不再改）。
- Create: `docs/verification-archive.md`（归档环移目标）。
- Modify: `docs/verification.md`（17 节留指针、索引表标注、追加 §12.80 与索引行）。
- Create: `docs/plans/2026-12-08-us-snapshot-chain-first-provider-implementation-plan.md`（本计划，随 docs 提交入库）。
- Modify（工作区私有仓，非本仓）：`/home/ubuntu/workspace/01_docs/research/2026-12-08-stock-kanban-perf.md`（P2c 撤回）。
- 一次性脚本（不入库）：`/home/ubuntu/tmp/kanban-perf/archive-verification.py`。

一起变化的边界：`chain.mjs` 的数据行与四个测试文件的夹具必须在同一笔提交里保持全绿；GLOSSARY / verification / 归档 / 本计划同属 docs 提交。热部署只部署三个 `src/markets/*.mjs`。

## 任务清单

### Task 1: tests/chart-guards.test.mjs 追加链序钉桩（红）

- 目标：把「美股快照链首选腾讯美股、美股 K 线链首选东方财富」写成断言；改序前第一条为红。
- 涉及文件：`tests/chart-guards.test.mjs`（文件末尾追加；`CHAINS`、`CHART_CHAINS`、`assert` 已在 :3/:2 导入）。
- 接口契约
  - Consumes: `CHAINS.us`、`CHART_CHAINS.kline.us`（`src/markets/chain.mjs` 导出）。
  - Produces: 钉桩测试 `链序钉桩：美股快照链首选腾讯美股；美股 K 线链首选东方财富（复权正确性）`，Task 2 使其转绿，Task 7 全量复核。

- [ ] Step 1: 在 `tests/chart-guards.test.mjs` 末尾追加完整测试

```js

/* 链序钉桩（2026-12-08，钢人裁决 + grill 两轮定案；决策正文见 GLOSSARY「美股快照链」「部署地可达性」）：
 *  - 美股快照链首选提供方 = 腾讯美股：东方财富在部署机上可达性漂移（2026-11-16 起封锁、7 天 703 次 provider.fail），
 *    放行时单请求 ~1.1s；腾讯美股一次批量完整（名称、行情时间俱全）~48ms。
 *  - 美股 K 线链首选提供方保持东方财富：腾讯美股 K 线不复权、跨拆股周/月线有断点，EM 前复权（fqt=1）必须在前——
 *    勿以性能为由重序（本次裁决已否决的回退）。
 * 上面两条一致性守卫只管「引用的提供方都有腿」，管不住顺序被无意改回；顺序是数据里的假设，在此立碑。 */
test("链序钉桩：美股快照链首选腾讯美股；美股 K 线链首选东方财富（复权正确性）", () => {
  assert.deepEqual(CHAINS.us, ["tencent-us", "eastmoney", "yahoo"], "美股快照链序被改动：依据见 GLOSSARY「美股快照链」");
  assert.deepEqual(CHART_CHAINS.kline.us, ["eastmoney", "tencent-us"], "美股 K 线链序被改动：腾讯美股 K 线不复权，东方财富必须在前");
});
```

- [ ] Step 2: 运行并确认失败
- Run: `node scripts/run-tests.mjs tests/chart-guards.test.mjs`
- Expected: 3 个用例，`pass 2`、`fail 1`；失败信息为 `美股快照链序被改动：依据见 GLOSSARY「美股快照链」`（实际值 `["eastmoney","tencent-us","yahoo"]`）。

### Task 2: src/markets/chain.mjs 美股快照链改序（绿）

- 目标：`CHAINS.us` 首选提供方改为腾讯美股，Task 1 的钉桩转绿；同时暴露 Task 3 要救的红测试。
- 涉及文件：`src/markets/chain.mjs`（`CHAINS` 表 `us` 行，写计划时在 :38）。
- 接口契约
  - Consumes: Task 1 的钉桩测试。
  - Produces: `CHAINS.us === ["tencent-us","eastmoney","yahoo"]`——Task 3/4/5 的夹具翻转以此为准；Task 9 热部署此文件。

- [ ] Step 1: 当前状态检查
- Run: `node scripts/run-tests.mjs tests/quotes-full-us.test.mjs`
- Expected: 4 个用例全 `pass`（改序前的基线）。

- [ ] Step 2: 把 `CHAINS` 表里的这一行

```js
  us: ["eastmoney", "tencent-us", "yahoo"],
```

替换为

```js
  us: ["tencent-us", "eastmoney", "yahoo"], // 2026-12-08：首选提供方改为腾讯美股（GLOSSARY「美股快照链」「部署地可达性」）——东方财富在部署机上可达性漂移且放行时单请求 ~1.1s，腾讯美股一次批量完整 ~48ms；EM 退为降级首腿。K 线/分时链不动（腾讯 K 线不复权）
```

- [ ] Step 3: 运行钉桩，确认转绿
- Run: `node scripts/run-tests.mjs tests/chart-guards.test.mjs`
- Expected: `pass 3`、`fail 0`。

- [ ] Step 4: 运行 `tests/quotes-full-us.test.mjs`，确认暴露预期的一处红
- Run: `node scripts/run-tests.mjs tests/quotes-full-us.test.mjs`
- Expected: `pass 3`、`fail 1`；失败用例为「东方财富传输失败进入退避：退避期内详情路径不再探测东方财富」，断言消息 `首次应探测东方财富`（腾讯美股已在前供数，EM 不再被触达）。其余三例仍绿即 Task 3 所说的「变空」形态。

### Task 3: tests/quotes-full-us.test.mjs 两处夹具翻转

- 目标：救回 Task 2 暴露的红；把不再触达 EM 的一例翻成「腾讯美股失败 → 东方财富补位」，降级首腿重新有覆盖。
- 涉及文件：`tests/quotes-full-us.test.mjs`（import 区、头注 :7、`emDown` 之后的夹具区、:32 与 :79 两个用例）。
- 接口契约
  - Consumes: `resetSecidCacheForTests`（`src/markets/eastmoney.mjs` 导出）；`CHAINS.us` 新序（Task 2）。
  - Produces: 夹具 `EM_NVDA_ROW` 与路由处理器 `emNVDA`（仅本文件内使用）。

- [ ] Step 1: 当前状态检查
- Run: `node scripts/run-tests.mjs tests/quotes-full-us.test.mjs`
- Expected: `pass 3`、`fail 1`（Task 2 Step 4 的红仍在）。

- [ ] Step 2: 四处修改

(a) 在 `import { createChain } from "../src/markets/chain.mjs";` 之后追加一行

```js
import { resetSecidCacheForTests } from "../src/markets/eastmoney.mjs";
```

(b) 头注里的这一行

```js
   1) 详情路径与卡片批量路径同一条美股链：东方财富失败后由腾讯美股补位，不得落到 Yahoo；
```

替换为

```js
   1) 详情路径与卡片批量路径同一条美股链（2026-12-08 起腾讯美股在前）：腾讯美股失败后由东方财富补位，不得落到 Yahoo；
```

(c) 在 `const emDown = () => { throw new Error("HTTP 502"); };` 之后追加夹具

```js
// 东方财富 NVDA 应答（改序后的降级首腿）：secid 探测（fields=f57）与 ulist 批量两步；数值镜像 US_ROW，时间戳同一瞬间
const EM_T0 = Date.UTC(2026, 10, 12, 21, 0, 1);
const EM_NVDA_ROW = { f2: 166.19, f3: -4.34, f4: -7.54, f5: 747707648, f6: 12121210296, f12: "NVDA", f13: 105, f14: "NVIDIA", f15: 167.14, f16: 148.8, f17: 151.01, f18: 173.73, f124: EM_T0 / 1000 };
const emNVDA = (u) => (u.includes("fields=f57")
  ? { ok: true, status: 200, json: async () => ({ data: { f57: "NVDA" } }) }
  : { ok: true, status: 200, json: async () => ({ data: { diff: [EM_NVDA_ROW] } }) });
```

(d) 把这个用例

```js
test("详情路径：东方财富失败 → 腾讯美股补位，不落到 Yahoo", async () => {
  const orig = globalThis.fetch;
  try {
    const calls = routeFetch([["eastmoney", emDown], ["gtimg", () => ok(US_ROW)], ["yahoo", () => fail(429)]]);
    const out = await createQuoteService({ chain: createChain({ ttlMs: 0 }) }).getQuoteFull(US);
    const row = out.get("us:NVDA");
    assert.equal(row.status, "ok");
    assert.equal(row.quote.price, 166.19);
    assert.equal(row.quoteTime, Date.UTC(2026, 10, 12, 21, 0, 1));
    assert.ok(!calls.some((u) => u.includes("yahoo")), "腾讯美股已补位，不应打 Yahoo");
  } finally {
    globalThis.fetch = orig;
  }
});
```

替换为

```js
test("详情路径降级：腾讯美股失败 → 东方财富补位，不落到 Yahoo", async () => {
  const orig = globalThis.fetch;
  resetSecidCacheForTests();
  try {
    const calls = routeFetch([["eastmoney", emNVDA], ["gtimg", () => fail(500)], ["yahoo", () => fail(429)]]);
    const out = await createQuoteService({ chain: createChain({ ttlMs: 0 }) }).getQuoteFull(US);
    const row = out.get("us:NVDA");
    assert.equal(row.status, "ok");
    assert.equal(row.source, "eastmoney");
    assert.equal(row.fallbackFrom, "tencent-us");
    assert.equal(row.quote.price, 166.19);
    assert.equal(row.quoteTime, EM_T0);
    assert.ok(!calls.some((u) => u.includes("yahoo")), "东方财富已补位，不应打 Yahoo");
  } finally {
    globalThis.fetch = orig;
    resetSecidCacheForTests();
  }
});
```

(e) 把这个用例

```js
test("东方财富传输失败进入退避：退避期内详情路径不再探测东方财富", async () => {
  const orig = globalThis.fetch;
  try {
    const calls = routeFetch([["eastmoney", emDown], ["gtimg", () => ok(US_ROW)], ["yahoo", () => fail(429)]]);
    const svc = createQuoteService({ chain: createChain({ ttlMs: 0 }) });
    await svc.getQuoteFull(US);
    const emFirst = calls.filter((u) => u.includes("eastmoney")).length;
    assert.ok(emFirst > 0, "首次应探测东方财富");
    await svc.getQuoteFull(US);
    assert.equal(calls.filter((u) => u.includes("eastmoney")).length - emFirst, 0, "退避期内不得再探测东方财富");
  } finally {
    globalThis.fetch = orig;
  }
});
```

替换为

```js
test("东方财富传输失败进入退避：退避期内详情路径不再探测东方财富", async () => {
  const orig = globalThis.fetch;
  resetSecidCacheForTests();
  try {
    const calls = routeFetch([["eastmoney", emDown], ["gtimg", () => fail(500)], ["yahoo", () => fail(429)]]);
    const svc = createQuoteService({ chain: createChain({ ttlMs: 0 }) });
    await svc.getQuoteFull(US);
    const emFirst = calls.filter((u) => u.includes("eastmoney")).length;
    assert.ok(emFirst > 0, "腾讯美股失败后应探测东方财富（降级首腿）");
    await svc.getQuoteFull(US);
    assert.equal(calls.filter((u) => u.includes("eastmoney")).length - emFirst, 0, "退避期内不得再探测东方财富");
  } finally {
    globalThis.fetch = orig;
    resetSecidCacheForTests();
  }
});
```

(f) 给首选腿补一条行为级供数方断言：在「详情路径成功结果短缓存：TTL 内轮询不重复打上游」一例的

```js
    const a = await svc.getQuoteFull(US);
    assert.equal(a.get("us:NVDA").status, "ok");
```

之后插入一行

```js
    assert.equal(a.get("us:NVDA").source, "tencent-us"); // 首选腿（快照链首位）供数方断言
```

（该例路由 eastmoney down + gtimg ok：改序后由腾讯美股直接供数、EM 不被触达——此断言钉住首选腿的供数行为，而不只钉顺序。）

- [ ] Step 3: 运行并确认通过
- Run: `node scripts/run-tests.mjs tests/quotes-full-us.test.mjs`
- Expected: 4 个用例 `pass 4`、`fail 0`。

### Task 4: tests/quotes-us-chain.test.mjs 翻转并新增缺码补位用例

- 目标：本文件的两例都走「腾讯美股让位 → 东方财富补位」，其中新增的一例覆盖生产最常见的触发形态——源内有应答但缺码。
- 涉及文件：`tests/quotes-us-chain.test.mjs`（整文件替换为下面的内容；原 `SAMPLE_TENCENT` 常量不保留——改序后该文件不再覆盖「腾讯主源成功」路径，首选腿行为断言在 Task 3(f)）。
- 接口契约
  - Consumes: `resetSecidCacheForTests`（`src/markets/eastmoney.mjs`）；`CHAINS.us` 新序（Task 2）。
  - Produces: 无（叶子测试）。

- [ ] Step 1: 当前状态检查
- Run: `node scripts/run-tests.mjs tests/quotes-us-chain.test.mjs`
- Expected: `pass 1`——但该用例已不再触达东方财富（头注仍写旧序），即「变空」形态。

- [ ] Step 2: 把文件正文（`import` 区到文件末尾）整体替换为

```js
import test from "node:test";
import assert from "node:assert/strict";
import { createQuoteService } from "../src/quotes.mjs";
import { createChain } from "../src/markets/chain.mjs";
import { resetSecidCacheForTests } from "../src/markets/eastmoney.mjs";

/* 美股快照链顺序（2026-12-08 定案，GLOSSARY「美股快照链」）：腾讯美股 → 东方财富 → Yahoo。
    腾讯美股失败或缺码时东方财富应先于 Yahoo 补位，使 Yahoo 的 429 不再成为美股的唯一兜底。
    东方财富个股经 secid 探测（fields=f57）取 secid 后一次 ulist 批量；模块级 secid 缓存逐用例清理。 */

// 同形结构的另一只 ticker：模拟腾讯美股「有应答但缺码」（AAPL 不在响应里）
const SAMPLE_TENCENT_OTHER = 'v_usMSFT="200~微软~MSFT.OQ~354.88~355.36~357.81~31874978~0~0~354.78~200~0~0~0~0~0~0~0~0~354.90~40~0~0~0~0~0~0~0~0~~2026-11-12 16:00:01~-0.48~-0.14~359.37~354.41~USD~31874978~11361383723~0.22~39.52~~39.52~~1.40~51539.61588~51571.80748~Microsoft~8.98~359.37~242.57~160~46.01~0.30~51571.80748~31.00~3.19~GP~142.26~34.61~1.79~3.85~12.10~14532182000~14523110878~0.68~39.52~1.07~356.44~~~~~";';
// 东方财富 AAPL 应答：探测 + ulist 两步；时间戳取另一天以区别于腾讯行
const EM_T0 = Date.UTC(2026, 11, 8, 21, 0, 0);
const EM_AAPL_ROW = { f2: 354.88, f3: -0.14, f4: -0.48, f5: 31874978, f6: 11361383723, f12: "AAPL", f13: 105, f14: "苹果", f15: 359.37, f16: 354.41, f17: 357.81, f18: 355.36, f124: EM_T0 / 1000 };
const emOk = (u) => (u.includes("fields=f57")
  ? { ok: true, status: 200, json: async () => ({ data: { f57: "AAPL" } }) }
  : { ok: true, status: 200, json: async () => ({ data: { diff: [EM_AAPL_ROW] } }) });
const AAPL = [{ id: "us:AAPL", market: "us", code: "AAPL", quoteCurrency: "USD" }];

test("美股降级：腾讯美股失败 → 东方财富补位；Yahoo 不被调用", async () => {
  const originalFetch = globalThis.fetch;
  const hosts = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    hosts.push(u.includes("eastmoney") ? "em" : u.includes("gtimg") ? "tx" : u.includes("yahoo") ? "yh" : "other");
    if (u.includes("eastmoney")) return emOk(u);
    if (u.includes("gtimg")) throw new Error("HTTP 502");
    throw new Error("unexpected " + u);
  };
  try {
    const svc = createQuoteService({ chain: createChain({ ttlMs: 0 }) });
    const rows = await svc.getQuotes(AAPL);
    const row = rows.get("us:AAPL");
    assert.equal(row.status, "ok");
    assert.equal(row.source, "eastmoney");
    assert.equal(row.fallbackFrom, "tencent-us");
    assert.equal(row.quote.price, 354.88);
    assert.equal(row.quoteTime, EM_T0); // EM f124 时间戳（秒 → ms）
    assert.ok(!hosts.includes("yh"));
  } finally {
    globalThis.fetch = originalFetch;
    resetSecidCacheForTests();
  }
});

test("美股降级：腾讯美股应答但缺码（源内静默丢码）→ 东方财富补位", async () => {
  const originalFetch = globalThis.fetch;
  const hosts = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    hosts.push(u.includes("eastmoney") ? "em" : u.includes("gtimg") ? "tx" : "other");
    if (u.includes("eastmoney")) return emOk(u);
    if (u.includes("gtimg")) return { ok: true, status: 200, arrayBuffer: async () => Buffer.from(SAMPLE_TENCENT_OTHER, "utf8") };
    throw new Error("unexpected " + u);
  };
  try {
    const svc = createQuoteService({ chain: createChain({ ttlMs: 0 }) });
    const rows = await svc.getQuotes(AAPL);
    const row = rows.get("us:AAPL");
    assert.equal(row.status, "ok");
    assert.equal(row.source, "eastmoney");
    assert.equal(row.fallbackFrom, "tencent-us", "源内有应答但缺码：首个失败源仍是腾讯美股");
    assert.ok(hosts[0] === "tx" && hosts.includes("em"), "先问腾讯美股，缺码后再问东方财富");
  } finally {
    globalThis.fetch = originalFetch;
    resetSecidCacheForTests();
  }
});
```

- [ ] Step 3: 运行并确认通过
- Run: `node scripts/run-tests.mjs tests/quotes-us-chain.test.mjs`
- Expected: `pass 2`、`fail 0`。

### Task 5: tests/search-index.test.mjs 直连校验用例翻转

- 目标：添加校验链（`resolveDirect`）的降级用例改为「腾讯美股被拦 → 东方财富顶上」，指数走预置 secid 免探测。
- 涉及文件：`tests/search-index.test.mjs`（「直连：美股添加校验链 EM 502 → 腾讯美股顶上」一例，写计划时在 :214–:237；`createChain`、`resolveDirect` 已导入）。
- 接口契约
  - Consumes: `resolveDirect`（`src/markets/search.mjs`，validate 为 `v.price > 0`）；`CHAINS.us` 新序（Task 2）。
  - Produces: 无（叶子测试）。

- [ ] Step 1: 当前状态检查
- Run: `node scripts/run-tests.mjs tests/search-index.test.mjs`
- Expected: 全 `pass`，但 :214 用例的 `push2 → 502` 路由已不再被触达（变空）。

- [ ] Step 2: 把这个用例

```js
test("直连：美股添加校验链 EM 502 → 腾讯美股顶上（2026-11-13 补腿回归：IXIC 指数）", async () => {
  const originalFetch = globalThis.fetch;
  const chain = createChain();
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("push2")) throw new Error("HTTP 502"); // EM 主源（本机 2026-11-13 实测 https/http 均 502）
    if (u.includes("finance.yahoo.com")) throw new Error("HTTP 429"); // Yahoo 限流（本机实测 Edge: Too Many Requests）
    if (u.includes("qt.gtimg.cn/q=usIXIC")) {
      // 形态对照 providers-tencent-us.test.mjs；名称中文按 GBK 通道会乱码，只断言链路结果不断言名称内容
      const text = 'v_usIXIC="200~nasdaq~.IXIC~25366.09~25466.19~25092.11~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~2026-11-12 17:15:59~-100.10~-0.39~25597.23~25068.00~x~1~1~0~0~x~0~0~0~0~x~0~0~0~0~0~0";';
      return { ok: true, arrayBuffer: async () => Buffer.from(text, "utf8") };
    }
    throw new Error("unexpected " + u);
  };
  try {
    const ixic = await resolveDirect("us", "IXIC", { chain });
    assert.equal(ixic.ok, true);
    assert.equal(ixic.kind, "index");
    assert.equal(ixic.identity.id, "us:IXIC");
    assert.ok(String(ixic.name).length > 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
```

替换为

```js
test("直连：美股添加校验链降级——腾讯美股被拦 → 东方财富顶上（IXIC 指数，预置 secid 免探测）", async () => {
  const originalFetch = globalThis.fetch;
  const chain = createChain();
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("qt.gtimg.cn")) throw new Error("waf-blocked"); // 腾讯美股（2026-12-08 起首选提供方）不可用
    if (u.includes("finance.yahoo.com")) throw new Error("HTTP 429"); // Yahoo 限流
    if (u.includes("ulist.np/get") && u.includes("100.NDX")) {
      // 形态对照 providers-eastmoney.test.mjs 的 ulist 行；指数 secid 预置（100.NDX），不走 fields=f57 探测
      return { ok: true, status: 200, json: async () => ({ data: { diff: [{ f2: 25366.09, f3: -0.39, f4: -100.1, f5: 0, f6: 0, f12: "NDX", f13: 100, f14: "nasdaq", f15: 25597.23, f16: 25068, f17: 25466.19, f18: 25466.19, f124: 1762977359 }] } }) };
    }
    throw new Error("unexpected " + u);
  };
  try {
    const ixic = await resolveDirect("us", "IXIC", { chain });
    assert.equal(ixic.ok, true);
    assert.equal(ixic.kind, "index");
    assert.equal(ixic.identity.id, "us:IXIC");
    assert.equal(ixic.name, "nasdaq"); // 名称来自东方财富行（f14），证明供数方已切换
  } finally {
    globalThis.fetch = originalFetch;
  }
});
```

- [ ] Step 3: 运行并确认通过
- Run: `node scripts/run-tests.mjs tests/search-index.test.mjs`
- Expected: 全 `pass`、`fail 0`，用例数与 Step 1 相同。

### Task 6: 陈旧措辞与 README 行情来源表同步

- 目标：头注、测试标题、README 里「东方财富是美股主源」的陈述全部改为改序后的事实；零行为变化。
- 涉及文件：`src/markets/eastmoney.mjs`（:2、:14、:221）、`src/markets/tencent-us.mjs`（:2）、`tests/providers-eastmoney.test.mjs`（:49 标题）、`README.md`（行情来源表「美股」「指数」两行）。
- 接口契约
  - Consumes: 无。
  - Produces: 装机与仓库一致的三个 `src/markets/*.mjs`（Task 9 一并热部署）；README 改动随下次发版进 npm 页。

- [ ] Step 1: 当前状态检查
- Run: `grep -n "us 主源\|东方财富 → 腾讯美股 → Yahoo\|备源：腾讯美股\|道指/纳指/标普走 EM" src/markets/eastmoney.mjs src/markets/tencent-us.mjs tests/providers-eastmoney.test.mjs README.md`
- Expected: 6 行命中，归因为 eastmoney.mjs 的 **:14**（「故 us 主源仍是 EM」）与 **:221**（「…与 us 主源共用」）、tencent-us.mjs 的 :2（「东方财富 → 腾讯美股 → Yahoo」）、tests/providers-eastmoney.test.mjs 的 :49（「…与 us 主源同型」）、README.md 的 **:97 与 :98**（「备源：腾讯美股」/「道指/纳指/标普走 EM」）。注：eastmoney.mjs :2 的「美股主源」不含 ASCII「us 主源」，不命中本 grep 模式，但仍在 Step 2 手改清单内。

- [ ] Step 2: 逐处替换（每处旧文在文件中恰好出现一次）

`src/markets/eastmoney.mjs`

```js
 * 东方财富适配器（美股主源；A 股/港股备源）—— 零依赖，Node fetch。
```

→

```js
 * 东方财富适配器（美股 K 线/分时首选、美股快照降级首腿；A 股/港股备源）—— 零依赖，Node fetch。
```

```js
 *   - 腾讯对美股不完整（分时 1 点 / 日K只有两根），EM 完整可用——故 us 主源仍是 EM。
```

→

```js
 *   - 腾讯对美股分时只有 1 点、K 线（无交易所后缀时）只有两根且不复权，EM 完整可用且前复权——故美股 K 线/分时链 EM 仍在前；
 *     美股快照链自 2026-12-08 起腾讯美股在前（GLOSSARY「美股快照链」「部署地可达性」）。
```

```js
/** 单标的完整快照（cn/hk 备源与 us 主源共用；详情页高低开收全字段 + f124 时间戳） */
```

→

```js
/** 单标的完整快照（cn/hk 备源与美股快照降级首腿同型；详情页高低开收全字段 + f124 时间戳） */
```

`src/markets/tencent-us.mjs`

```js
 * 腾讯美股备源（2026-11-13 新增）：美股链 东方财富 → 腾讯美股 → Yahoo。
```

→

```js
 * 腾讯美股（2026-11-13 新增；2026-12-08 起为美股快照链首选提供方）：美股快照链 腾讯美股 → 东方财富 → Yahoo；
 * K 线链仍为备源（EM 前，腾讯 K 线不复权）；分时不服务。
```

`tests/providers-eastmoney.test.mjs`

```js
test("fetchQuote：完整快照含 f124 时间戳（cn/hk 备源与 us 主源同型）", async () => {
```

→

```js
test("fetchQuote：完整快照含 f124 时间戳（cn/hk 备源与美股快照降级腿同型）", async () => {
```

`README.md` 行情来源表两行

```md
| 美股 | 东方财富 ulist（批量）/ stock/get；备源：腾讯美股 → Yahoo chart（并补行情时间戳） | trends2（北京时间为轴）；EM 不可用回落 Yahoo 1 分钟 | kline klt=101/102/103；EM 不可用回落腾讯美股 fqkline | **前复权（fqt=1）**；EM 不可用回落腾讯美股时为不复权（腾讯美股无复权键，如实标注） |
```

→

```md
| 美股 | 腾讯美股 qt.gtimg.cn（批量，含行情时间戳）；备源：东方财富 ulist（批量）/ stock/get → Yahoo chart | 东方财富 trends2（北京时间为轴）→ 雪球 minute.json → Yahoo 1 分钟 | kline klt=101/102/103；EM 不可用回落腾讯美股 fqkline | **前复权（fqt=1）**；EM 不可用回落腾讯美股时为不复权（腾讯美股无复权键，如实标注） |
```

（分时格是对 2026-11-17「美股分时链」定案的补同步，与本次改序无关，提交信息注明。）

```md
| 指数 | 上证/深成/创业板/科创50/沪深300、恒指/恒科走腾讯；道指/纳指/标普走 EM（预置 secid） | 腾讯 minute/query（中/港指数）；EM trends2（美股指数，北京时间为轴） | 腾讯 fqkline（中/港，备源：东方财富 kline——中/港指数经 directSecid 直映同享备源腿）；EM kline（美股），EM 不可用回落腾讯裸 kline（us.IXIC 点号格式） | 不复权（如实标注） |
```

→

```md
| 指数 | 上证/深成/创业板/科创50/沪深300、恒指/恒科走腾讯；道指/纳指/标普走腾讯美股（备源：东方财富，预置 secid） | 腾讯 minute/query（中/港指数）；EM trends2（美股指数，北京时间为轴） | 腾讯 fqkline（中/港，备源：东方财富 kline——中/港指数经 directSecid 直映同享备源腿）；EM kline（美股），EM 不可用回落腾讯裸 kline（us.IXIC 点号格式） | 不复权（如实标注） |
```

- [ ] Step 3: 确认旧措辞清零并跑守卫
- Run: `grep -n "us 主源\|东方财富 → 腾讯美股 → Yahoo\|备源：腾讯美股\|道指/纳指/标普走 EM" src/markets/eastmoney.mjs src/markets/tencent-us.mjs tests/providers-eastmoney.test.mjs README.md`
- Expected: 无输出（exit 1；单独一条命令，不入 `&&` 链）。
- Run: `set -o pipefail; node scripts/run-tests.mjs tests/readme-portability.test.mjs tests/providers-eastmoney.test.mjs 2>&1 | grep -E '^ℹ|^✖'`
- Expected: `fail 0`（README 禁浮动/图片资产守卫与 EM 适配器套件全绿）。

### Task 7: 全量测试与 m2 同参红转绿

- 目标：工作区状态下全套绿；服务端热路径的三个硬数达到验收线。
- 涉及文件：无改动，只验证。
- 接口契约
  - Consumes: Task 1–6 的工作区改动；测量脚本 `m2-server-hotpath.mjs`（联网打真实上游，约 25s）。
  - Produces: Task 8 提交前的绿灯证据。

- [ ] Step 1: 确认无 headless chrome（单独一条命令）
- Run: `pgrep -f '[c]hrome-cft'`
- Expected: 无输出。

- [ ] Step 2: 全量测试
- Run: `set -o pipefail; npm test 2>&1 | grep -E '^ℹ|^✖' | head -20`
- Expected: `ℹ tests 582`、`ℹ pass 582`、`ℹ fail 0`（干净 HEAD 基线 580 + 钉桩 1 + 缺码补位 1；无 `✖` 行）。

- [ ] Step 3: m2 同参复跑（改序后 A 段「冷」即原罚拍形态）
- Run: `node /home/ubuntu/workspace/01_docs/research/2026-12-08-stock-kanban-perf/m2-server-hotpath.mjs`
- Expected: `[A1 全部 … · 冷（=每个退避窗口到期后的形态）]` 一节：`ok=N/N`（N = 当时自选数）、`整拍墙钟(I/O)` ≤ 150ms、`上游请求: 5 次`（qt.gtimg.cn×3 + www.okx.com×2，无 push2/push2his）、`CPU` ≤ 30ms。任一不达标 → 停下报告输出，不进 Task 8。

### Task 8: fix 提交与 ci-parity

- 目标：把代码与测试作为一个原子绿灯单元提交；在无宿主布局的克隆上核证。
- 涉及文件：`src/markets/chain.mjs`、`src/markets/eastmoney.mjs`、`src/markets/tencent-us.mjs`、`tests/chart-guards.test.mjs`、`tests/quotes-full-us.test.mjs`、`tests/quotes-us-chain.test.mjs`、`tests/search-index.test.mjs`、`tests/providers-eastmoney.test.mjs`、`README.md`（9 个）。**不含** `GLOSSARY.md`（留给 Task 14）。
- 接口契约
  - Consumes: Task 7 的绿灯。
  - Produces: fix 提交；Task 9 热部署的是同一工作区状态；Task 15 推送的第一笔。

- [ ] Step 1: 确认分支与基线
- Run: `git branch --show-current && git rev-parse --short HEAD && git status --short`
- Expected: `main`；`fc3e21e`；状态里除本计划新增文件与 `GLOSSARY.md` 外，恰为上面 9 个 ` M`。仓库惯例是直接提交 `main`（0.3.17 发版提交在 `main`），grill Q10 已按此序列确认；若分支或 HEAD 不符，停下报告。

- [ ] Step 2: 提交（pre-commit 对暂存 `.mjs` 跑语法闸）
- Run: `git add src/markets/chain.mjs src/markets/eastmoney.mjs src/markets/tencent-us.mjs tests/chart-guards.test.mjs tests/quotes-full-us.test.mjs tests/quotes-us-chain.test.mjs tests/search-index.test.mjs tests/providers-eastmoney.test.mjs README.md && git commit -m "fix(chain): 美股快照链首选提供方改为腾讯美股——东方财富在部署机可达性漂移且放行时单请求 ~1.1s，腾讯美股一次批量完整 ~48ms（罚拍基线 2148ms/17 请求/CPU 280ms，对照 106ms/5 请求/14ms）。K 线/分时链不动（腾讯 K 线不复权）。链序钉桩 + 夹具翻转保 EM 降级腿覆盖 + 头注/README 同步（README 分时格为 11-17 定案补同步）"`
- Expected: 提交成功；`git show --stat HEAD` 恰列 9 个文件。

- [ ] Step 3: ci-parity（克隆的是已提交 HEAD，故必须在提交之后；内含 `npm ci` 与全量测试，约 1–3 分钟）
- Run: `bash scripts/ci-parity.sh`
- Expected: 末行形如 `ci-parity: OK @ ` 后接 40 位提交号，且该提交号等于 `git rev-parse HEAD`。

### Task 9: 热部署三个 markets 文件

- 目标：把改序后的服务端文件原子替换进装机目录；重启前先行在位。
- 涉及文件：装机根 `~/.dsh/profiles/web/node_modules/dsh-stock-kanban/`（脚本默认目标）；备份落 `~/workspace/.dsh-research/stock-kanban-hotdeploy/<时间戳>/`。
- 接口契约
  - Consumes: Task 8 提交后的工作区（与提交逐字节一致）。
  - Produces: 装机 `src/` 与仓库 `src/` 逐字节一致——Task 10 重启后生效的就是这份。

- [ ] Step 1: dry-run
- Run: `node scripts/hot-deploy.mjs src/markets/chain.mjs src/markets/eastmoney.mjs src/markets/tencent-us.mjs --dry-run`
- Expected: 打印三个文件的仓库路径 → 装机路径映射，解析到 `/home/ubuntu/.dsh/profiles/web/node_modules/dsh-stock-kanban/...`，不写任何文件。

- [ ] Step 2: 正式热部署
- Run: `node scripts/hot-deploy.mjs src/markets/chain.mjs src/markets/eastmoney.mjs src/markets/tencent-us.mjs`
- Expected: 逐文件「备份 → 临时 → rename → cmp」全部通过，无 `FAIL`，退出码 0；记下打印的备份目录路径（写进 §12.80 回填）。

- [ ] Step 3: 核对装机与仓库一致
- Run: `diff -rq src ~/.dsh/profiles/web/node_modules/dsh-stock-kanban/src`
- Expected: 无输出，退出码 0。

### Task 10: 🔴 宿主重启（主人当场同意后执行）

- 目标：让 ESM 缓存失效，新链序在役。
- 涉及文件：无。
- 接口契约
  - Consumes: Task 9 完成；**主人在对话里对此刻重启的明确同意**（Q8 的「点头」不与本步合并——执行者必须在重启前单独问一次）。时机优先 12:00–13:00（A 股午休、港股已收、美股未开），其次 15:00–17:00；两者都赶不上则请主人指定。
  - Produces: 新宿主进程——Task 12 的「回填」项与下一轮核验的对象。

- [ ] Step 1: 向主人请示并取得同意
- 观察条件：对话中出现主人对「现在重启」的明确同意；未出现则本任务停在此处，后续 Task 11–14 可先做（docs 提交不依赖重启）。

- [ ] Step 2: 记录 diag 分界基线，再执行重启（**当轮最后一个动作**，不与核验同轮）
- Run: `wc -l < ~/.dsh/stock-kanban/stock-kanban-diag-$(date -u +%F).jsonl 2>/dev/null || echo 0`
- Expected: 输出基线行数 N（文件不存在记 0），**写进本轮消息**——它是下一轮 diag 判据的分界；重启若落在 UTC 日界附近（23:50–00:10 UTC），当日与次日文件各记一次基线。
- 动作：调用 `dshm_restart` 工具（不是 bash；分离式 nohup+sudo 在沙箱内不可达）。
- 预期：工具返回受理；DSH Web 在后台重连。

- [ ] Step 3: 下一轮核验（全部为只读 GET）
- Run: `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:3080`
- Expected: `200`。
- Run: `curl -s http://127.0.0.1:3080/stock-kanban/health`
- Expected: JSON `symbolCount` = 当前自选数；`providers` 含 `"tencent-us"` 与 `"eastmoney"` 顶层键。账本子键只在被触达后出现：任一浏览器页轮询一拍后，`providers["tencent-us"].us` 出现且 `failures` 为 0；`providers.eastmoney.us` 不因快照腿出现（若出现且 `lastError` 为 `secid-transport`，来源应是图表腿，属未改的 K 线/分时链）。
- Run: `tail -n +$((N + 1)) ~/.dsh/stock-kanban/stock-kanban-diag-$(date -u +%F).jsonl | grep -c '"provider":"eastmoney","market":"us","ns":"snap"'`（N = Step 2 记下的基线行数；跨 UTC 日界后对次日文件直接以基线 0 起算）
- Expected: `0`——分界之后无快照腿**新**失败。不带分界的整文件/尾部计数会被重启前旧账污染（当日文件几乎必含旧失败行），不作判据；`grep -c` 计 0 = exit 1 是预期，单独一条命令。

### Task 11: verification.md 归档环移（§12.80 写入的前置）

- 目标：按 AGENTS 归档线规则，把已闭环且无债、全仓无引用的节原文迁入 `docs/verification-archive.md`，主文件留标题与一行指针。
- 涉及文件：Create `docs/verification-archive.md`；Modify `docs/verification.md`；一次性脚本 `/home/ubuntu/tmp/kanban-perf/archive-verification.py`（不入库）。
- 接口契约
  - Consumes: `docs/verification.md` 当前 78 节、索引表 78 行（写计划时核实）；引用扫描范围 = 全仓 `md/mjs/js/json/yml/sh`，排除 `docs/verification.md` 自身、`docs/plans/`、`lib/`、`node_modules/`、`.git/`。
  - Produces: 主文件每个被移走的 `## 12.N` 标题仍在（grep 可命中）+ 一行指针；归档文件含 17 节原文——Task 12 在瘦身后的主文件末尾追加 §12.80。
- 口径说明：grill Q12 的「对应变更已随已发布版本发出」对 §12.1–§12.78 恒成立（均已随 ≤0.3.17 发出），§12.79 自身因带未验证项被债标记保留；故文件头规则（无引用 + 无未验证债）即充分判据。引用扫描取全仓而非仅 AGENTS/GLOSSARY/ADR，是更保守的超集（代码注释里的 `§12.46` 等同样算引用）。

- [ ] Step 1: 写一次性脚本到 `/home/ubuntu/tmp/kanban-perf/archive-verification.py`

```python
#!/usr/bin/env python3
"""verification.md 归档环移（AGENTS 归档线规则；一次性脚本，不入库）。

可归档 = 该节 § 号未被仓内任何文件引用（不含 docs/verification.md 自身、docs/plans/、lib/、node_modules/、.git/）
       且 节内无未验证债标记。原位保留「## 12.N 标题」+ 一行指针；索引表标题格追加「（归档）」。
用法（仓库根）：python3 archive-verification.py           # dry-run：只打印名单与校验和
              python3 archive-verification.py --apply   # 写入两个文件
"""
import hashlib, os, re, sys

APPLY = "--apply" in sys.argv
assert os.path.exists("docs/verification.md") and os.path.exists("package.json"), "须在 dsh-stock-kanban 仓库根运行"
MAIN, ARCHIVE = "docs/verification.md", "docs/verification-archive.md"
main = open(MAIN, encoding="utf-8").read()
assert not os.path.exists(ARCHIVE), "归档文件已存在：本脚本只做首次环移"
DATE = "2026-12-08"

heads = [(m.start(), m.group(1), m.group(0)) for m in re.finditer(r"^## (12\.\d+)\b.*$", main, re.M)]
head_text = main[: heads[0][0]]
sections = []
for i, (pos, num, heading) in enumerate(heads):
    end = heads[i + 1][0] if i + 1 < len(heads) else len(main)
    sections.append((num, heading, main[pos:end]))

SKIP_DIRS = {"node_modules", ".git", "lib"}
SKIP_FILES = {MAIN, ARCHIVE}
EXTS = {"md", "mjs", "js", "json", "yml", "sh"}
cited = set()
for root, dirs, files in os.walk("."):
    dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
    rel_root = root[2:]
    if rel_root == "docs" or not rel_root.startswith("docs"):
        pass
    for name in files:
        path = name if not rel_root else rel_root + "/" + name
        if path in SKIP_FILES or path.startswith("docs/plans/"):
            continue
        if path.rsplit(".", 1)[-1] not in EXTS:
            continue
        try:
            cited |= set(re.findall(r"§\s?(12\.\d+)", open(path, encoding="utf-8").read()))
        except (UnicodeDecodeError, ValueError):
            pass

DEBT = re.compile(r"未验证|未做|未目验|未复验|待验|待定谳|待主人|TODO|未决|未覆盖|未实拍")
archive_nums = [num for num, _, body in sections if num not in cited and not DEBT.search(body)]
print("archivable %d: %s" % (len(archive_nums), " ".join(archive_nums)))
print("sections %d; cited-in-file %d" % (len(sections), len([n for n, _, _ in sections if n in cited])))
print("sha256(all section bodies):", hashlib.sha256("".join(b for _, _, b in sections).encode("utf-8")).hexdigest())
if not APPLY:
    print("(dry-run；加 --apply 写入)")
    sys.exit(0)

archive_set = set(archive_nums)
out_archive = [
    "# 测试与验证记录 · 归档（verification archive）",
    "",
    "自 `docs/verification.md` 按 AGENTS 归档线规则环移而来的已闭环判例（%s 首次归档，%d 节）。" % (DATE, len(archive_set)),
    "规则：节 § 号未被仓内任何文件引用、且无未验证债；标题与正文原样搬运、不改写。主文件保留「## 12.N」标题与一行指针，索引表标注「（归档）」。引用其中判例时直接写 § 号即可（全仓 grep 命中本文件）。",
    "",
]
out_main, moved = [head_text], []
for num, heading, body in sections:
    if num in archive_set:
        out_archive += [body.rstrip("\n"), ""]
        title = heading[len("## " + num):].strip()
        out_main += ["## " + num + ((" " + title) if title else ""), "\n\n", "已归档 → `docs/verification-archive.md` §" + num + "（" + DATE + " 环移）。", "\n\n"]
        moved.append(num)
    else:
        out_main += [body]
new_main = "".join(out_main)
for num in moved:
    new_main = re.sub(r"^(\| " + re.escape(num) + r"(?!\d)[^|\n]*\|[^|\n]*)\|$", r"\1（归档）|", new_main, count=1, flags=re.M)
open(ARCHIVE, "w", encoding="utf-8").write("\n".join(out_archive))
open(MAIN, "w", encoding="utf-8").write(new_main)

after_main = open(MAIN, encoding="utf-8").read()
after_archive = open(ARCHIVE, encoding="utf-8").read()
for num, _, body in sections:
    src = after_archive if num in archive_set else after_main
    assert body.rstrip("\n") in src, "节 " + num + " 正文未完整保留"
print("applied: moved %d sections; bodies preserved; %s %d -> %d lines" % (
    len(moved), MAIN, main.count("\n"), new_main.count("\n")))
```

- [ ] Step 2: dry-run
- Run: `python3 /home/ubuntu/tmp/kanban-perf/archive-verification.py`
- Expected: `archivable 17: 12.1 12.2 12.5 12.6 12.7 12.8 12.9 12.13 12.14 12.16 12.18 12.19 12.20 12.23 12.51 12.61 12.62`（写计划时同判据实算的结果）。名单不同 → 停下报告差异，不 `--apply`。

- [ ] Step 3: 应用并核对形态
- Run: `python3 /home/ubuntu/tmp/kanban-perf/archive-verification.py --apply`
- Expected: 末行 `applied: moved 17 sections; bodies preserved; docs/verification.md 1343 -> 1179 lines`（隔离 worktree 重放实测），无断言失败。
- Run: `grep -c '^## 12\.' docs/verification.md`
- Expected: `78`（标题全部保留）。
- Run: `grep -c '^## 12\.' docs/verification-archive.md`
- Expected: `17`。
- Run: `sed -n '/^## 12\.5 /,/^## 12\.7 /p' docs/verification.md`
- Expected: 两个各占一行的 stub——`## 12.5 客户端契约测试（2026-11-08）` / 空行 / `已归档 → \`docs/verification-archive.md\` §12.5（2026-12-08 环移）。` / 空行，随后同形的 `## 12.6 …` stub（§12.5、§12.6 均在 17 节名单内；§12.46 被代码注释引用，**不**在名单内，正文原地保留）。

### Task 12: verification §12.80 追记

- 目标：按判例法记本次变更；已验证与未验证分开；生效类事实留给发版 bookkeeping 回填。
- 涉及文件：`docs/verification.md`（索引表末行之后加一行；文件末尾追加一节）。
- 接口契约
  - Consumes: Task 11 产出（瘦身后的主文件、§12.79 仍是最后一节）；Task 9 的退出码、Task 7 的 m2 达标。
  - Produces: `## 12.80` 节与索引行——Task 14 入库；发版 bookkeeping 的回填锚点。

- [ ] Step 1: 当前状态检查
- Run: `grep -n '^| 12\.79 \|^## 12\.79 \|^## 12\.80 ' docs/verification.md`
- Expected: 命中 :93 附近的索引行 `| 12.79 | …` 与 `## 12.79` 标题；无 `## 12.80`。

- [ ] Step 2: 在索引表 `| 12.79 | … |` 行之后插入一行

```md
| 12.80 | 美股快照链首选提供方改为腾讯美股（2026-12-08，钢人裁决 + grill 两轮：一行链序 + 钉桩 + 夹具翻转保 EM 降级腿；K 线/分时链不动；热部署在役、发版待 0.3.18；verification 首次归档环移 17 节） |
```

- [ ] Step 3: 在文件末尾（§12.79 的「归档线预告」引用块之后）追加

```md

## 12.80 美股快照链首选提供方改为腾讯美股（2026-12-08，钢人裁决 + grill 两轮 → 热部署在役；发版待 0.3.18）

**症状**：美股链退避窗口到期的每一拍，全链付约 2.1s + 12 次无效上游请求 + 约 280ms 宿主 CPU（m2 实测：冷拍 2148ms / 17 请求；腾讯美股在前的对照 106ms / 5 请求 / 14ms），且 `Promise.all` 等最慢市场——同拍其他市场一起晚到。近 7 天 diag 720 行 `provider.fail` 中 703 行为 eastmoney/us；退避被 EM 随机放行反复清零（14% 的失败 `failures==1`，盘中相邻失败 p25 = 120s），不是「每窗口一次」。

**根因**：链首是部署机上已知被封的东方财富（`xueqiu.mjs` 头注 2026-11-16 即记封锁）；美股快照链 EM 在前是 2026-11-13 之前、腾讯美股腿尚不存在时的残留（`12d50c0` 以「备源」追加在后），「腾讯对美股不完整」的旧依据只对分时 / 无后缀 K 线成立，快照一次批量完整。决策正文：GLOSSARY「美股快照链」「部署地可达性」；研究底账在工作区私有仓 `01_docs/research/2026-12-08-stock-kanban-perf.md`。

**修法**：`src/markets/chain.mjs` `CHAINS.us` 一行 → `["tencent-us", "eastmoney", "yahoo"]`。K 线链与分时链不动（腾讯美股 K 线不复权、跨拆股断点，EM 前复权在前是正确性要求——同次裁决中否决的回退，并以钉桩防后人以性能为由重序）。配套：`tests/chart-guards.test.mjs` 链序钉桩两条；四处夹具翻转为「腾讯美股失败 / 缺码 → 东方财富补位」保住降级首腿的覆盖（此前三例改序后仍绿但不再触达 EM）；头注、测试标题与 README 行情来源表美股行同步（README 分时格为 2026-11-17 定案的补同步）。

**已验证（本地）**：
- 全量 `npm test`：580 → 582（钉桩 +1、腾讯缺码补位 +1），0 失败；`scripts/ci-parity.sh` 于提交后 HEAD OK。
- m2 同参红转绿，验收线：冷拍墙钟 ≤150ms、上游请求 5 次（无 push2 / push2his）、CPU ≤30ms；实测值以脚本输出为准（注：m2 脚本 A 段标题沿用改序前措辞「现状链序 us: eastmoney → …」，判据以输出字段与数值为准；脚本措辞更新留发版窗口，不入本计划）。
- 腾讯美股行 name 与存储名逐字一致（m11）、成交量与 EM 逐位一致（m12）为交叉证据；收盘值全字段对照（m13）当日未取得——EM 6 轮探测仅 2 轮放行。
- 本文件首次归档环移 17 节至 `docs/verification-archive.md`（判据：全仓无 `§12.N` 引用且无未验证债标记），逐节正文完整性脚本断言。

**残留 / 未验证**：
- 美股 `amount` 量纲：腾讯美股 `f37×10⁴` 对美股比 EM 大 10³（同刻三只样本），字段只透传进 `/quotes` 负载、未被任何视图或逻辑读取。待美股盘中第二次探针一致后另起一笔修正；不一致则置 null（宁缺不造数）。
- EM 放行时腾讯 vs EM 的 price / prevClose / high / low 对照未验证。
- 链序为全插件单一权威、不按部署地分叉；出现相反证据的部署地时重开（GLOSSARY「部署地可达性」）。

**回填**（随 0.3.18 发版 bookkeeping 合并一笔）：热部署退出码与备份目录、宿主重启时刻与复核、`/stock-kanban/health` 账本形态（`tencent-us.us` 出现、`eastmoney.us` 不因快照腿出现）、重启后 diag `provider.fail[eastmoney,us,snap]` 计数。

**指针**：`set -o pipefail; npm test 2>&1 | grep -E '^ℹ|^✖'`；`scripts/ci-parity.sh`；`node ../01_docs/research/2026-12-08-stock-kanban-perf/m2-server-hotpath.mjs`（自仓库根）；实施计划 `docs/plans/2026-12-08-us-snapshot-chain-first-provider-implementation-plan.md`；`git log v0.3.17..HEAD --oneline`。
```

- [ ] Step 4: 确认编号与索引
- Run: `grep -n '^## 12\.80 \|^| 12\.80 ' docs/verification.md`
- Expected: 两处命中（索引行 + 标题）；**硬判据 = `grep -c '^## 12\.' docs/verification.md` 恰为 `79`**。全文行数是软指标：`1203` 对应「Step 3 的块以空行开头、追加时块首空行原样保留」的口径；执行者若 strip 块首空行得 `1202`，同形非缺陷，不得为一行空行停工。

### Task 13: 研究底账 P2c 撤回（工作区私有仓）

- 目标：工作区的研究报告不再推荐已否决的 K 线重序；只改文件，**不提交**（工作区仓库是否提交由主人另行决定）。
- 涉及文件：`/home/ubuntu/workspace/01_docs/research/2026-12-08-stock-kanban-perf.md`。
- 接口契约
  - Consumes: 无。
  - Produces: 无（叶子）。

- [ ] Step 1: 当前状态检查
- Run: `grep -n 'P2c（可选）美股 K 线链\|^## 0\. 结论先行' /home/ubuntu/workspace/01_docs/research/2026-12-08-stock-kanban-perf.md`
- Expected: 两处命中（§4 阶段 2 的 P2c 段、§0 标题）。

- [ ] Step 2: 两处修改

把这一段

```md
**P2c（可选）美股 K 线链：腾讯提到链首。** 腾讯 K 线首次按后缀探测（.OQ→.N→.AM，命中即记忆）≈50–150ms；EM 放行也要 230ms–1.5s。分时链保持 EM → 雪球 → Yahoo（EM 暖态 232ms 略快于雪球 400ms，由 P2b 兜住冷路径）。
```

替换为

```md
**P2c 美股 K 线链：腾讯提到链首——已撤回（2026-12-08 grill 轮）。** 腾讯美股 K 线是不复权原始价、跨拆股周/月线有断点，EM 前复权（fqt=1）在前是**正确性**要求而非性能取舍；`CHART_CHAINS.kline.us` 不动，并以链序钉桩守卫（`tests/chart-guards.test.mjs`）。分时链同前：EM → 雪球 → Yahoo。
```

在 `## 0. 结论先行：「100×」在哪里成立、在哪里不成立` 这一标题行之前插入

```md
> **勘误 2026-12-08（grill 两轮后）**：① §4 阶段 2 的 **P2c「美股 K 线链：腾讯提到链首」撤回**——腾讯美股 K 线不复权、跨拆股周/月线有断点，EM 前复权在前是正确性要求而非性能取舍；§0 表「美股详情冷打开」的可达值随之作废（分时 / K 线链本次不动，冷路径留待 P2b 熔断加固）。② P1a 已收窄为单一任务并经 `/grill-with-docs` 定案：美股**快照链**改序 + 链序钉桩 + 夹具翻转；记录见插件仓 GLOSSARY「美股快照链」「部署地可达性」与 verification §12.80。

```

- [ ] Step 3: 确认
- Run: `grep -n '已撤回（2026-12-08 grill 轮）\|^> \*\*勘误 2026-12-08' /home/ubuntu/workspace/01_docs/research/2026-12-08-stock-kanban-perf.md`
- Expected: 两处命中；`grep -c 'P2c（可选）'` 同文件为 `0`。

### Task 14: docs 提交

- 目标：GLOSSARY、verification（含归档）与本计划作为一笔 docs 提交入库。
- 涉及文件：`GLOSSARY.md`、`docs/verification.md`、`docs/verification-archive.md`、`docs/plans/2026-12-08-us-snapshot-chain-first-provider-implementation-plan.md`。
- 接口契约
  - Consumes: Task 11、Task 12 的产出；grill 内联写入的 `GLOSSARY.md`（工作区现有改动）。
  - Produces: docs 提交；Task 15 复测与推送的对象。

- [ ] Step 1: 提交前核对
- Run: `git status --short`
- Expected: 恰为 ` M GLOSSARY.md`、` M docs/verification.md`、`?? docs/verification-archive.md`、`?? docs/plans/2026-12-08-us-snapshot-chain-first-provider-implementation-plan.md`；无其他改动。

- [ ] Step 2: 提交
- Run: `git add GLOSSARY.md docs/verification.md docs/verification-archive.md docs/plans/2026-12-08-us-snapshot-chain-first-provider-implementation-plan.md && git commit -m "docs: 美股快照链改序落档——GLOSSARY「美股快照链」「部署地可达性」+ verification §12.80 + 首次归档环移 17 节 + 实施计划"`
- Expected: 提交成功；`git show --stat HEAD` 恰列 4 个文件。

### Task 15: docs 后全量复测与推送

- 目标：文档守卫（agents-paths 等）随全套再绿一次，然后推送两笔提交。
- 涉及文件：无改动（只验证与推送）。
- 接口契约
  - Consumes: Task 14 的 docs 提交与 Task 8 的 fix 提交。
  - Produces: `origin/main` 领先 `fc3e21e` 两笔（docs 在上、fix 在下）。

- [ ] Step 1: docs 后全量复测（agents-paths 等文档守卫在套件内）
- Run: `pgrep -f '[c]hrome-cft'`
- Expected: 无输出（单独一条命令，命令行任何位置不得再出现 `chrome-cft` 字面量——含 `sed`/`echo` 标注都会自匹配）。
- Run: `set -o pipefail; npm test 2>&1 | grep -E '^ℹ|^✖' | head -20`
- Expected: `ℹ tests 582`、`ℹ pass 582`、`ℹ fail 0`。

- [ ] Step 2: 推送（pre-push 钩子跑全套 + 产物新鲜度；本次未动客户端 bundle 图，`lib/client.js` 无 diff）
- Run: `git push origin main`
- Expected: 推送成功，钩子无红灯。
- Run: `git log origin/main --oneline -3`
- Expected: 顶部依次为 docs 提交、fix 提交、`fc3e21e`。

## 执行纪律

- 开始实现前先复查整份计划；Task 10 Step 1 的「主人同意」是硬闸，不得以 Q8/Q10 的既有确认替代。
- 仓库惯例直接提交 `main`（已核实：分支 `main`、HEAD `fc3e21e`）；Task 8 Step 1 若发现分支或 HEAD 不符，停下报告。
- 按任务顺序执行；Task 10 停在等待同意时，Task 11–15 可先行（docs 与推送不依赖重启；热部署的文件在重启前已在位），但 Task 12 的「回填」块保持原文、不在本轮补写。
- 每个任务完成后运行该任务的验证命令；`grep -c` 与 `pgrep` 一律单独一条命令。
- 遇到阻塞、重复失败、dry-run 名单与 Expected 不符、m2 不达标，立即停下说明，不猜。
- 不改 `CHART_CHAINS`，不改 `client/`，不 bump 版本、不 tag、不发版。
- **范围外、勿顺手带入**：① 美股 `amount` 量纲修复（grill Q7：美股盘中第二次探针一致后另起一笔；不一致置 null）；② `amount` 第二次探针与 EM 放行对照样本（Q14：明日发版前各跑一次，结果如实落账）；③ 0.3.18 发版链（Q8：明日发车，含 `scripts/refresh-pools.mjs` dry-run）；④ 任何飞书文档操作（本插件与飞书无关）。

## 最终验证

- `set -o pipefail; npm test 2>&1 | grep -E '^ℹ|^✖' | head -20` → `tests 582 / pass 582 / fail 0`
- `bash scripts/ci-parity.sh` → `ci-parity: OK @ $(git rev-parse HEAD)` 的 docs 提交（Task 8 跑的是 fix 提交；两者代码零差异，可任选其一的输出为证）
- `node /home/ubuntu/workspace/01_docs/research/2026-12-08-stock-kanban-perf/m2-server-hotpath.mjs` → A1 冷拍墙钟 ≤150ms、上游请求 5 次、CPU ≤30ms
- `diff -rq src ~/.dsh/profiles/web/node_modules/dsh-stock-kanban/src` → 无输出
- 重启后（下一轮）：`curl -s http://127.0.0.1:3080/stock-kanban/health` 含 `tencent-us` 与 `eastmoney` 顶层键；当日 diag 无 `"provider":"eastmoney","market":"us","ns":"snap"` 的新失败行
- `git log origin/main --oneline -3` → docs、fix 两笔在 `fc3e21e` 之上

## 审阅 Checkpoint

- 计划正文到此结束。请先审阅；批准前不进入实现。
