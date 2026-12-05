# 图表链统一（美股自管链并入行情链）实施计划

## 目标

- 把 `src/markets/us-detail.mjs`（美股 K 线 / 分时自管链，294 行）整条拆掉并入行情链：图表腿挂到 provider 对象，链序按（取数形态， 市场）收进 `CHART_CHAINS`，新增 `src/markets/chart.mjs` 统一编排全部市场的 K 线 / 分时取数；K线、分时两条路由变成纯转发。
- 四条行为变化以红测试坐实后转绿：① 美股图表腿与快照腿共账；② 腾讯美股 K 线腿有了退避；③ Yahoo 撤固定 120s、改术语表缺省指数退避；④ 分时 ≥2 点才供数。
- cn/hk/crypto 图表路径零行为变化；关闭 ADR-0007 的「us-detail 内部链并入 chain」暂缓项。

## 架构快照

- `src/markets/chain.mjs`：新增 `CHART_CHAINS[取数形态][市场]`，与 `CHAINS` 并列为内置链的唯一权威；provider 对象新增可选 `kline(code, period, opts)` / `minute(code, opts)`；`runChain` 新增可选 `order`（显式提供方名序——图表链序表由调用方下发，快照路径不传、行为不变）。对外接口 `{ runChain, health, now }` 不变。
- `src/markets/chart.mjs`：`createChartService({ chain, quotes, diag })` → `{ kline(symbol, period), minute(symbol) }`，与 `src/quotes.mjs` 的行情服务同形。attempt 包装器把腿返回的 `fetch-failed` 转为抛错，交取数闸记账——同提供方同市场的快照腿与图表腿共账；有效性判定 K 线 ≥1 根 / 分时 ≥2 点；错误映射「末腿裁定」；结果备忘只存 `error=null` 的结果（策略表仅美股：K 线 5 分钟 / 分时 30 秒）；后处理：美股指数覆写 `adjust: "none"`、cn/hk 日 K 量纲快照锚定。
- 腿归位：Yahoo 分时 → `yahoo.mjs` 的 `fetchMinuteDetail`；腾讯美股 K 线 → `tencent-us.mjs` 的 `fetchKline(code, period, { memo })`（后缀记忆由 chart 服务实例持有、经参数下发）；雪球进提供方表（`handles` 恒 false，不参与快照链）；`nyDate` 归 `sessions.mjs`。
- 装配：`host.mjs` 以同一枚 `chain` 建 `createChartService({ chain, quotes, diag })` 并传入 `createRoutes({ …, charts })`。
- 与既有结构的衔接：取数闸 `src/fetch-gate.mjs`、`quotes.mjs`、快照链一律不动；雪球 guest cookie 与 EM secid 缓存两个提供方内部记忆不动（另案）。

## 全局约束

- 运行时零 npm 依赖；纯服务端改动——`client/` 零触碰，`lib/client.js` 零 diff、不重建产物。
  > 评审修订 2026-12-05（Q3，重要）：本条前提有误——`client/` 五处静态 import `../src/sessions.mjs`，bundle 图另含 `src/{identity,model,portfolio}.mjs`；Task B2 给 sessions 加 `nyDate` 导出后产物即陈旧（esbuild minify 局部命名漂移，标识符归一化后逐 token 相同，无语义变化）。`git diff -- lib/client.js` 量的是「没动过」而非「新鲜」；新鲜度判据应为「重建后 diff 为空」。已重建入库（chore 提交）。
  > 评审修订 2026-12-05（Q2，阻断）：「cn/hk/crypto 零行为变化」对 crypto 一度未达成——本计划把旧 attempt 表的插入序误读为生效序，`CHART_CHAINS.*.crypto` 写成了 腾讯→EM→OKX→币安（实际旧序为 OKX → 币安，与 GLOSSARY 一致，并无「既有漂移」）。提交 5767f2a 改回并补两条判据（chart.test crypto 用例改断真实基线；routes.test 新增 crypto 零变化判据，27 → 28）；全量 555 → 556。下文含 crypto 四行链序的代码块与「漂移另案」表述均为初版原文，以本修订为准。
- 记账唯一载体＝取数闸：不得新增手写退避 / 在途合并 / 模块级记账状态（GLOSSARY「退避」「取数闸」）。
- 腿契约：返回即应答（`error` 字段自述——`fetch-failed` = 传输失败；`no-data` / `not-found` / `api-error` = 应答无数据）；传输失败只在 chart 服务的包装器一处转抛错。
- 测试不得钉真实时钟：注入 `now`；mock 网络整体替换 `globalThis.fetch` 并在 `finally` 还原。
- 判据命令一律 bash + `set -o pipefail`，取 `^ℹ (tests|pass|fail)` 计数行；`node --test` 的选项不得写在文件参数之后；`grep -c` 计 0 时 exit 1，不进 `&&` 链。
- 重进程串行：全量测试前 `bash ../01_docs/agent-ops/tools/resource-gate.sh`（仓库根执行）；`pgrep -f '[c]hrome-cft'` 必须单独一条命令（空输出、`exit=1` 即净）。
- 提交：先 refactor 提交（不含版本号），三笔提交都用显式文件清单 `git add`——工作区里 `GLOSSARY.md` 已有本设计 grill 阶段落下的未提交修订，留给阶段 C。本计划不发版；push 须经主人同意（Task D）。
- 文案规则：诊断事件统一 `provider.fail`，字段 `{ provider, market, ns, error, failures, backoffMs }`；`ns` 取 `snap` / `kline:<周期>` / `minute` / `breadth`（市场由 `market` 字段承载，`ns` 不重复带）；`chart.*.fail` 族退役。

## 输入工件

- 设计共识：/grill-with-docs 两轮共 11 问定案；磁盘落档——`docs/adr/0007-quote-chain-single-authority.md` 补章（第一步）、`GLOSSARY.md`（取数形态 / 行情链 / 退避 / 取数闸 / 美股分时链）。
- 仓库现状（核实于 HEAD `d9d24a7`）：
  - 全量基线 544/544（`docs/verification.md` §12.74）。
  - `src/routes.mjs` 594 行（含第一步给 `/health` 加的 `breadth` 行）：图表编排在 `anchorKlineVolume`（L341 `/**` 起 27 行至 L367 顶格 `}`）、`klineRoute`（L369）、`minuteRoute`（L396）、`adapterFor`（L423–426）、`klineAttemptTable` / `minuteAttemptTable` / `chartResult`（L428 `/* ---- K线/分时入链（ADR-0007 Task 6）…` 起 69 行至 L496 顶格 `}`）。
  - `src/markets/us-detail.mjs` 294 行；`tests/us-detail.test.mjs` 273 行 12 用例；`tests/routes.test.mjs` 27 用例（`startServer` 在 L20–43，L26 建 `quotes`、L27 建 `routes`）。
  - `src/markets/xueqiu.mjs` L74–81 是 `nyDate` 的「独立小副本」。
- 计划验证证据：本计划全部代码块已在隔离副本 `/home/ubuntu/workspace/.dsh-research/scratch-chart-plan/`（HEAD `d9d24a7` 的克隆）逐块实跑后才入计划；每个「被替换的原文」在当时的仓库状态恰好命中一次（替换器断言）。随后在另一张全新克隆上**按本计划的任务顺序整段重放**，每个任务的 Run / Expected 都取自重放实测——日志（相对该目录）：`logs/replay-A.log`（Task A1–A6）、`logs/replay-B.log`（Task B1–C2 与残留检查）、`logs/B-red-verified.log`（红探针复跑）、`logs/C-guards.log`。

## 文件结构与职责

- Create: `src/markets/chart.mjs` — 图表取数服务（编排、有效性、错误映射、结果备忘、后处理）。
- Create: `tests/chart.test.mjs` — 编排套件（fake providers，全离线，6 用例）。
- Create: `tests/chart-us.test.mjs` — 美股图表链拓扑套件（真实提供方表 + mock 网络，16 用例；接续并替代 `tests/us-detail.test.mjs`）。
- Create（临时，跑完即删、不入库）: `tests/zz-stage-b-red-probe.test.mjs` — 阶段 B 行为变化的旧接口红探针。
- Modify: `src/markets/chain.mjs` — `CHART_CHAINS`、provider 表的图表腿、`runChain` 的 `order`。
- Modify: `src/routes.mjs` — 图表路由改经 `deps.charts`；删除 `anchorKlineVolume` / `adapterFor` / 两张 attempt 表 / `chartResult`。
- Modify: `src/host.mjs` — 装配 chart 服务。
- Modify: `src/sessions.mjs` — 新增 `nyDate`。
- Modify: `src/markets/yahoo.mjs` — 新增 `fetchMinuteDetail`（自 us-detail 迁入）。
- Modify: `src/markets/tencent-us.mjs` — 新增 `fetchKline`（自 us-detail 迁入）。
- Modify: `src/markets/xueqiu.mjs` — 删除 `nyDate` 副本，改用 sessions 版。
- Modify: `tests/chain.test.mjs`（+1 用例）、`tests/routes.test.mjs`（仅 import 一行 + `startServer` 接线两行，测试体不动）。
- Delete: `src/markets/us-detail.mjs`、`tests/us-detail.test.mjs`。
- Modify（文档）: `AGENTS.md`（diag 行）、`src/fetch-gate.mjs`、`src/markets/search.mjs`、`src/markets/eastmoney.mjs`（各一行注释）、`docs/adr/0007-quote-chain-single-authority.md`（追加补章（二））、`docs/verification.md`（索引行 + §12.75）、`GLOSSARY.md`（工作区既有修订）。
- 必须一起变化的边界：`CHART_CHAINS` 里的名字 ↔ provider 表的 `name` ↔ chart.mjs 的 `order` 取值（按名字耦合）；腿的返回口径 ↔ chart.mjs 包装器的转抛错规则。
- 接口依赖：Task A2 产出 `CHART_CHAINS` 与 `runChain(…, { order })` → Task A3 消费；Task A3 产出 `createChartService` → Task A5 消费；Task B2–B4 产出 `nyDate` / `fetchMinuteDetail` / `fetchKline` → Task B5 的 provider 表消费。

## 阶段计数与判据总表

| 阶段 | 提交 | 全量计数（实测） | 变化来源 | 零变化判据（一字不改） |
|---|---|---|---|---|
| A | `refactor(chart)` | 544 → 551 | +1 chain `order` 用例；+6 `tests/chart.test.mjs` | routes.test 27 条测试体；us-detail.test 12 条仍绿 |
| B | `refactor(us-chart)` | 551 → 555 | −12 us-detail.test；+16 chart-us.test | chain.test 既有 7 条；xueqiu-minute 5；providers-yahoo 2；yahoo-ratelimit 3；providers-tencent-us 6；sessions 8；routes.test |
| C | `docs` | 555 | 0 | 守卫 22 条 |
| D | 不提交代码（bookkeeping 另计一笔 docs） | 555 | 0 | ci-parity 全量 555 |

单文件计数（Task 判据用）：chain 8、chart 6、chart-us 16、routes 27、xueqiu-minute 5、sessions 8、providers-yahoo 2、yahoo-ratelimit 3、providers-tencent-us 6。

## 任务清单

### Task A1: 为 chain 的 order 选项与 chart 服务写红

- 目标：两条红——`order` 用例红在目标断言；chart 编排套件因模块不存在而整文件加载失败。
- 涉及文件：Modify `tests/chain.test.mjs`（文件末尾追加，文件以 `});` 收尾）；Create `tests/chart.test.mjs`。
- 接口契约：Consumes 无；Produces `tests/chart.test.mjs` 对 `createChartService({ chain, quotes, diag })` → `{ kline(symbol, period), minute(symbol) }` 的调用（Task A3 实现），`order` 选项用例（Task A2 实现）。
- 验证范围：`tests/chain.test.mjs` + `tests/chart.test.mjs` 合跑的计数与红因。

- [ ] Step 1: 在 `tests/chain.test.mjs` 末尾追加（块首空行保留；`counting` / `q` 是该文件既有的模块级夹具）

```js

test("runChain：显式 order 选项选序（图表链序表由调用方下发）；表外名字跳过", async () => {
  const a = counting("a", new Map([["x", q(10)]]));
  const b = counting("b", new Map([["x", q(20)]]));
  const chain = createChain({ providers: [a, b] });
  const out = await chain.runChain("cn", "t", ["x"], (p, c) => p.fetch(c), { validate: (v) => v && v.price > 0, order: ["ghost", "b", "a"] });
  assert.equal(out.get("x").source, "b", "order 给定时按其选序，而非 providers 排列；表外名字跳过");
  assert.equal(a.calls(), 0, "首源已供数，次源不打");
});
```

- [ ] Step 2: 新建 `tests/chart.test.mjs`（整文件）

```js
import test from "node:test";
import assert from "node:assert/strict";
import { createChain } from "../src/markets/chain.mjs";
import { createChartService } from "../src/markets/chart.mjs";

/* 图表取数编排套件：fake providers 直测，全离线。
 * 腿契约：返回即应答（error 字段自述），fetch-failed 由 chart 服务的包装器转抛错、交取数闸记账。
 * fake provider 以真实提供方名命名——图表链序取自 CHART_CHAINS，按名字选序。 */

const T0 = 1794493800; // 2026-11-12 09:30 EST

const kline = (n) => ({ candles: Array.from({ length: n }, (_, i) => ({ time: "2026-11-" + String(10 + i), open: 1, high: 2, low: 0.5, close: 1.5, volume: 100 })), adjust: "qfq", error: null });
const minute = (n) => ({ date: "2026-11-12", prevClose: 100, points: Array.from({ length: n }, (_, i) => ({ t: T0 + i * 60, p: 101 + i, v: 10 })), error: null });
const DOWN = { candles: [], adjust: null, date: null, prevClose: null, points: [], error: "fetch-failed", errorDetail: "down" };

function provider(name, { k, m } = {}) {
  const calls = { kline: 0, minute: 0 };
  return {
    name,
    handles: () => false,
    fetch: null,
    quoteTime: null,
    kline: k && (async () => { calls.kline++; return typeof k === "function" ? k() : k; }),
    minute: m && (async () => { calls.minute++; return typeof m === "function" ? m() : m; }),
    calls,
  };
}

function service(providers, { now, quotes, diag } = {}) {
  const events = diag ? null : [];
  const sink = diag ?? ((row) => events.push(row));
  const chain = createChain({ now: now ?? (() => T0 * 1000), diag: sink, providers });
  return { chain, events, charts: createChartService({ chain, quotes: quotes ?? { getQuotes: async () => new Map() }, diag: sink }) };
}

const US = { id: "us:AAPL", market: "us", code: "AAPL" };
const CN = { id: "cn:sh600519", market: "cn", code: "sh600519" };

test("K线：首源有效即供数；首源 fetch-failed 交下源并记账；首源 no-data 交下源不记账", async () => {
  const failed = service([provider("tencent", { k: () => ({ ...DOWN, errorDetail: "tx down" }) }), provider("eastmoney", { k: kline(3) })]);
  const r = await failed.charts.kline(CN, "day");
  assert.equal(r.error, null);
  assert.equal(r.candles.length, 3, "首源传输失败 → 次源供数");
  assert.equal(failed.chain.health().tencent.cn.failures, 1, "fetch-failed 经包装器转抛错，取数闸记账");
  assert.ok(failed.events.some((e) => e.ev === "provider.fail" && e.provider === "tencent" && e.market === "cn" && e.ns === "kline:day"), "诊断统一 provider.fail，ns 带取数形态");

  const healthy = service([provider("tencent", { k: kline(3) }), provider("eastmoney", { k: kline(5) })]);
  assert.equal((await healthy.charts.kline(CN, "day")).candles.length, 3, "首源有效即供数");
  assert.equal(healthy.chain.health().eastmoney.cn, undefined, "次源未触达");

  const empty = service([provider("tencent", { k: () => ({ candles: [], adjust: null, error: "no-data" }) }), provider("eastmoney", { k: kline(5) })]);
  assert.equal((await empty.charts.kline(CN, "day")).candles.length, 5, "首源应答无数据 → 次源供数");
  assert.equal(empty.chain.health().tencent.cn.failures, 0, "应答无数据不计退避");
});

test("错误映射：全腿传输失败 → fetch-failed + 末腿传输错误；末腿应答无数据则保留其错误码", async () => {
  const mixed = service([
    provider("eastmoney", { m: () => ({ ...DOWN, errorDetail: "em down" }) }),
    provider("xueqiu", { m: () => ({ ...DOWN, errorDetail: "xq down" }) }),
    provider("yahoo", { m: () => ({ ...DOWN, error: "no-data", errorDetail: "HTTP 404" }) }),
  ]);
  const r1 = await mixed.charts.minute(US);
  assert.equal(r1.error, "no-data", "末腿裁定：前腿传输失败不改写末腿的无数据");
  assert.equal(r1.errorDetail, "HTTP 404");
  assert.deepEqual(r1.points, []);

  const dead = service([
    provider("eastmoney", { m: () => ({ ...DOWN, errorDetail: "em down" }) }),
    provider("xueqiu", { m: () => ({ ...DOWN, errorDetail: "xq down" }) }),
    provider("yahoo", { m: () => ({ ...DOWN, errorDetail: "HTTP 429" }) }),
  ]);
  const r2 = await dead.charts.minute(US);
  assert.equal(r2.error, "fetch-failed");
  assert.equal(r2.errorDetail, "HTTP 429", "末腿传输错误优先");
});

test("有效性：K 线 0 根、分时 1 点不算供数，交下腿（§12.35）", async () => {
  const { charts } = service([
    provider("eastmoney", { k: () => ({ candles: [], adjust: null, error: null }), m: () => ({ ...minute(1) }) }),
    provider("tencent-us", { k: kline(4) }),
    provider("xueqiu", { m: minute(5) }),
  ]);
  assert.equal((await charts.kline(US, "day")).candles.length, 4, "K 线 0 根 → 下腿");
  assert.equal((await charts.minute(US)).points.length, 5, "分时 1 点 → 下腿");
});

test("结果备忘：美股 K 线 5 分钟 / 分时 30 秒内零上游；失败不备忘；过龄重取；cn 无备忘", async () => {
  let t = T0 * 1000;
  const em = provider("eastmoney", { k: kline(3), m: minute(5) });
  const us = service([em], { now: () => t });
  await us.charts.kline(US, "day");
  await us.charts.kline(US, "day");
  assert.equal(em.calls.kline, 1, "美股 K 线：5 分钟内重复请求零上游");
  t += 5 * 60 * 1000;
  await us.charts.kline(US, "day");
  assert.equal(em.calls.kline, 2, "过龄重取");
  await us.charts.minute(US);
  await us.charts.minute(US);
  assert.equal(em.calls.minute, 1, "美股分时：30 秒内零上游");
  t += 30 * 1000;
  await us.charts.minute(US);
  assert.equal(em.calls.minute, 2, "过龄重取");
  em.minute = async () => { em.calls.minute++; return { ...DOWN, error: "no-data", errorDetail: null }; };
  t += 30 * 1000;
  assert.equal((await us.charts.minute(US)).error, "no-data");
  assert.equal((await us.charts.minute(US)).error, "no-data");
  assert.equal(em.calls.minute, 4, "失败结果不备忘：每次请求都过链");

  const tx = provider("tencent", { k: kline(3) });
  const cn = service([tx], { now: () => t });
  await cn.charts.kline(CN, "day");
  await cn.charts.kline(CN, "day");
  assert.equal(tx.calls.kline, 2, "cn 无结果备忘：每次请求都过链");
});

test("后处理：美股指数 K 线一律不复权（adjust 覆写 none）；cn 日 K 量纲快照锚定", async () => {
  const idx = service([provider("eastmoney", { k: kline(2) })]);
  const r = await idx.charts.kline({ id: "us:DJI", market: "us", code: "DJI" }, "day");
  assert.equal(r.adjust, "none", "指数原始价无复权概念，如实标注");
  assert.equal((await idx.charts.kline(US, "day")).adjust, "qfq", "个股不覆写");

  const events = [];
  const chain = createChain({ diag: (row) => events.push(row) });
  const tx = provider("tencent", { k: () => ({ ...kline(1), candles: [{ time: "2026-11-12", open: 1, high: 2, low: 0.5, close: 1.5, volume: 4284800 }] }) });
  const charts = createChartService({
    chain: createChain({ providers: [tx], diag: (row) => events.push(row) }),
    quotes: { getQuotes: async () => new Map([[CN.id, { quote: { volume: 42848 } }]]) },
    diag: (row) => events.push(row),
  });
  const anchored = await charts.kline(CN, "day");
  assert.equal(anchored.candles[0].volume, 42848, "末根量 ≈100× 快照量 → ÷100 回正");
  assert.ok(events.some((e) => e.ev === "kline.volume.anchor" && e.scale === 0.01), "每次纠偏发 kline.volume.anchor");
});

test("crypto 图表链序沿用并入前实际生效序（腾讯→EM→OKX→币安；零变化，与 GLOSSARY 加密链的漂移另案）", async () => {
  const tx = provider("tencent", { k: () => ({ candles: [], adjust: null, error: "no-data" }) });
  const em = provider("eastmoney", { k: () => ({ candles: [], adjust: null, error: "not-found" }) });
  const okx = provider("okx", { k: kline(3) });
  const bn = provider("binance", { k: kline(9) });
  const { charts } = service([tx, em, okx, bn]);
  const r = await charts.kline({ id: "crypto:BTC-USDT", market: "crypto", code: "BTC-USDT" }, "day");
  assert.equal(r.candles.length, 3, "OKX 供数");
  assert.equal(tx.calls.kline + em.calls.kline, 2, "腾讯、EM 先被问过（并入前即如此）");
  assert.equal(bn.calls.kline, 0, "已供数不再问下腿");
});
```

- [ ] Step 3: 运行并确认失败
- Run: `set -o pipefail; node scripts/run-tests.mjs tests/chain.test.mjs tests/chart.test.mjs 2>&1 | grep -E "^ℹ (tests|pass|fail)|^✖|actual:|expected:|ERR_MODULE_NOT_FOUND"; echo "exit=${PIPESTATUS[0]}"`
- Expected: `ℹ tests 9` / `ℹ pass 7` / `ℹ fail 2` / `exit=1`。红因两条：① `runChain：显式 order 选项选序（图表链序表由调用方下发）；表外名字跳过`——`actual: 'a',` / `expected: 'b',`（红在目标断言：order 尚未实现，按 providers 排列选序）；② `tests/chart.test.mjs`——`ERR_MODULE_NOT_FOUND`（`chart.mjs` 尚不存在；加载失败以 exit 非零 + 错误文本确认，不数 `not ok` 行）。对照 `logs/A-red.log`。

### Task A2: chain.mjs 加 CHART_CHAINS 与 runChain 的 order 选项

- 目标：链序的单一权威扩到图表形态；`order` 用例转绿，chain.test 既有 7 条断言不动。
- 涉及文件：Modify `src/markets/chain.mjs`（六处，按序：头注 → import → 链序表与提供方表 → `runChain` 签名 → 选序块 → 循环行）。
- 接口契约：Consumes Task A1 的 order 用例；Produces `export const CHART_CHAINS`（本阶段仅 cn/hk/crypto 四行）、`runChain(market, ns, codes, attempt, { validate, supports, cache = true, order })`（`order` 为提供方名数组，表外名字跳过）、provider 对象上的 `kline` / `minute` 腿（tencent / eastmoney / okx / binance）。
- 验证范围：`tests/chain.test.mjs`。

- [ ] Step 1: 运行并确认当前失败——沿用 Task A1 Step 3 的命令，Expected 同（`9 / 7 / 2`）。
- [ ] Step 2: 六处替换（每处「被替换的原文」在 HEAD `d9d24a7` 恰好出现一次；替换后不再出现）

替换 1（头注，加一行）——被替换的原文：

```text
 * 行情链单一权威（ADR-0007）：数据化链表 + 提供方注册 + attempt 注入 runner。
```

替换为：

```text
 * 行情链单一权威（ADR-0007）：数据化链表 + 提供方注册 + attempt 注入 runner。
 * 快照链序 CHAINS 与图表链序 CHART_CHAINS（取数形态 → 市场）同为内置链的唯一权威；提供方对象可带 kline / minute 图表腿。
```

替换 2（import，追加四行图表腿）——被替换的原文：

```text
import { createFetchGate } from "../fetch-gate.mjs";
```

替换为：

```js
import { createFetchGate } from "../fetch-gate.mjs";
import { fetchKline as tencentKline, fetchMinuteDetail as tencentMinute } from "./tencent.mjs";
import { fetchKline as emKline, fetchMinuteDetail as emMinute } from "./eastmoney.mjs";
import { fetchKline as okxKline, fetchMinuteDetail as okxMinute } from "./okx.mjs";
import { fetchKline as binanceKline, fetchMinuteDetail as binanceMinute } from "./binance.mjs";
```

替换 3（`CHAINS` 之后插入 `CHART_CHAINS`，提供方表四条加腿）——被替换的原文：

```js
/** 快照链序（顺序即优先级） */
export const CHAINS = {
  cn: ["tencent", "eastmoney", "sina"],
  hk: ["tencent", "eastmoney"],
  us: ["eastmoney", "tencent-us", "yahoo"],
  crypto: ["okx", "binance"], // 2026-11-17 ③：crypto 补 binance 备源，终结 OKX 单源（钢人评审）
};

const BUILT_IN_PROVIDERS = [
  { name: "tencent", handles: tencentHandles, fetch: tencentBatch, quoteTime: tencentQuoteTime },
  { name: "eastmoney", handles: emHandles, fetch: emBatch, quoteTime: null },
  { name: "tencent-us", handles: tencentUsHandles, fetch: tencentUsBatch, quoteTime: tencentUsQuoteTime },
  { name: "yahoo", handles: yahooHandles, fetch: yahooBatch, quoteTime: null },
  { name: "okx", handles: okxHandles, fetch: okxBatch, quoteTime: null },
  { name: "sina", handles: sinaHandles, fetch: sinaBatch, quoteTime: null }, // quoteTimeMs 已在 parser 内按东八区解析
  { name: "binance", handles: binanceHandles, fetch: binanceBatch, quoteTime: null }, // quoteTimeMs 在行内（closeTime）
];
```

替换为：

```js
/** 快照链序（顺序即优先级） */
export const CHAINS = {
  cn: ["tencent", "eastmoney", "sina"],
  hk: ["tencent", "eastmoney"],
  us: ["eastmoney", "tencent-us", "yahoo"],
  crypto: ["okx", "binance"], // 2026-11-17 ③：crypto 补 binance 备源，终结 OKX 单源（钢人评审）
};

/**
 * 图表链序（取数形态 → 市场 → 提供方名；顺序即优先级）。与 CHAINS 同为内置链的唯一权威——
 * 补一条图表腿 = 改本表一处 + 对应 markets 模块。cn/hk/crypto 四行逐字沿用并入前 routes attempt 表的实际生效序
 * （crypto 含 tencent/eastmoney：与 GLOSSARY「加密链 OKX → Binance」存在既有漂移，本次零变化保留，另案）。
 */
export const CHART_CHAINS = {
  kline: {
    cn: ["tencent", "eastmoney"],
    hk: ["tencent", "eastmoney"],
    crypto: ["tencent", "eastmoney", "okx", "binance"],
  },
  minute: {
    cn: ["tencent", "eastmoney"],
    hk: ["tencent", "eastmoney"],
    crypto: ["tencent", "eastmoney", "okx", "binance"],
  },
};

/** 提供方表：handles / fetch / quoteTime 服务快照链；可选 kline(code, period, opts) / minute(code, opts) 服务图表链（取数形态，GLOSSARY） */
const BUILT_IN_PROVIDERS = [
  { name: "tencent", handles: tencentHandles, fetch: tencentBatch, quoteTime: tencentQuoteTime, kline: (code, period) => tencentKline(code, period), minute: (code) => tencentMinute(code) },
  { name: "eastmoney", handles: emHandles, fetch: emBatch, quoteTime: null, kline: (code, period, { market } = {}) => emKline(code, period, { adjust: market === "hk" ? "none" : "qfq" }), minute: (code) => emMinute(code) }, // EM 腿复权口径：hk fqt=0（对齐腾讯实际输出），cn/us fqt=1
  { name: "tencent-us", handles: tencentUsHandles, fetch: tencentUsBatch, quoteTime: tencentUsQuoteTime },
  { name: "yahoo", handles: yahooHandles, fetch: yahooBatch, quoteTime: null },
  { name: "okx", handles: okxHandles, fetch: okxBatch, quoteTime: null, kline: (code, period) => okxKline(code, period), minute: (code) => okxMinute(code) },
  { name: "sina", handles: sinaHandles, fetch: sinaBatch, quoteTime: null }, // quoteTimeMs 已在 parser 内按东八区解析
  { name: "binance", handles: binanceHandles, fetch: binanceBatch, quoteTime: null, kline: (code, period) => binanceKline(code, period), minute: (code) => binanceMinute(code) }, // quoteTimeMs 在行内（closeTime）
];
```

替换 4（`runChain` 签名加 `order`）——被替换的原文：

```js
  async function runChain(market, ns, codes, attempt, { validate, supports, cache = true } = {}) {
```

替换为：

```js
  async function runChain(market, ns, codes, attempt, { validate, supports, cache = true, order } = {}) {
```

替换 5（选序块）——被替换的原文：

```js
    const sup = supports ?? ((p) => p.handles(market));
    const order = (providers === BUILT_IN_PROVIDERS
      ? (CHAINS[market] ?? []).map((n) => byName.get(n)).filter(Boolean)
      : providers.filter((p) => sup(p)));
```

替换为：

```js
    const sup = supports ?? ((p) => p.handles(market));
    // 链序：显式 order（图表链序表 CHART_CHAINS 由调用方下发）＞ 内置表 CHAINS[market] ＞ 注入表排列
    const orderNames = order ?? (providers === BUILT_IN_PROVIDERS ? (CHAINS[market] ?? []) : null);
    const sequence = orderNames
      ? orderNames.map((n) => byName.get(n)).filter(Boolean)
      : providers.filter((p) => sup(p));
```

替换 6（循环行）——被替换的原文 `    for (const provider of order) {`，替换为：

```js
    for (const provider of sequence) {
```

- [ ] Step 3: 运行并确认通过
- Run: `node --check src/markets/chain.mjs && set -o pipefail; node scripts/run-tests.mjs tests/chain.test.mjs 2>&1 | grep -E "^ℹ (tests|pass|fail)|^✖|actual:|expected:"; echo "exit=${PIPESTATUS[0]}"`
- Expected: `ℹ tests 8` / `ℹ pass 8` / `ℹ fail 0` / `exit=0`。

### Task A3: 新建 chart.mjs（图表取数服务）

- 目标：`createChartService({ chain, quotes, diag })` 落地，chart 编排套件 6 条转绿。
- 涉及文件：Create `src/markets/chart.mjs`。
- 接口契约：Consumes Task A2 的 `CHART_CHAINS` 与 `runChain(…, { order })`；Produces `createChartService({ chain, quotes, diag })` → `{ kline(symbol, period = "day"), minute(symbol) }`，`symbol` 为 `{ id, market, code }`；返回形状 K 线 `{ candles, adjust, error, errorDetail }`、分时 `{ date, prevClose, points, error, errorDetail }`（失败时 `points` / `candles` 恒 `[]`）。
- 验证范围：`tests/chart.test.mjs`。

- [ ] Step 1: 运行并确认当前失败
- Run: `set -o pipefail; node scripts/run-tests.mjs tests/chart.test.mjs 2>&1 | grep -E "ERR_MODULE_NOT_FOUND|^ℹ (tests|pass|fail)"; echo "exit=${PIPESTATUS[0]}"`
- Expected: `ERR_MODULE_NOT_FOUND`、`exit=1`。
- [ ] Step 2: 新建 `src/markets/chart.mjs`（整文件）

```js
/**
 * 图表取数服务（K 线 / 分时）：两种取数形态经行情链编排（ADR-0007 补章「暂缓项关闭」）。
 *
 * - 链序：CHART_CHAINS[取数形态][市场]（chain.mjs 单一权威）；提供方对象自带 kline / minute 腿——
 *   补一条图表腿 = 改 CHART_CHAINS 一处 + 对应 markets 模块；
 * - 腿契约（与 eastmoney minute 同形）：返回即应答，error 字段自述——fetch-failed = 传输失败，
 *   no-data / not-found / api-error = 应答但无数据。本模块的 attempt 包装器把 fetch-failed 转为抛错，
 *   交取数闸记账：同提供方同市场的快照腿与图表腿共账（Yahoo 快照腿 429 退避时，分时腿同窗跳过）；
 * - 有效性：K 线 ≥1 根、分时 ≥2 点（§12.35：不足不得伪装成功）——不足交下腿；
 * - 错误映射：全腿传输失败 → fetch-failed + 末腿传输错误；否则保留末腿错误码与 errorDetail
 *   （api-error / invalid-code 不吞）——末腿裁定，前腿传输失败不改写末腿的「无数据」；
 * - 结果备忘：只存 error=null 的结果，先于任何上游调用查（TTL 内零上游）；策略表 RESULT_TTL
 *   （仅美股：K 线 5 分钟 / 分时 30 秒；其余市场无备忘，每次请求都过链）；
 * - 后处理：美股指数一律不复权（如实标注，2026-11-13 口径）；cn/hk 日 K 量纲快照锚定（§12.53）。
 * - 无任何常驻定时器，全部惰性触发（需求 8.2 不变）。
 */

import { CHART_CHAINS } from "./chain.mjs";
import { indexOfCode } from "../identity.mjs";

/** 结果备忘有效期（毫秒）；未列出的市场无备忘 */
const RESULT_TTL = {
  us: { kline: 5 * 60 * 1000, minute: 30 * 1000 },
};

/** 各形态有效性判定（§12.35：分时点位不足 2 个不得伪装成功） */
const VALID = {
  kline: (r) => r && !r.error && Array.isArray(r.candles) && r.candles.length > 0,
  minute: (r) => r && !r.error && Array.isArray(r.points) && r.points.length >= 2,
};

/**
 * 快照锚定量纲自适应（§12.53，评审 F2 收口）：腾讯 fqkline 上游在 手↔股 间跨窗口翻转
 * （§12.52 F2：HEAD 窗口 sh600519/bj920000 原生股、前缀启发式 ×100 过缩放 100×；
 * sh688111 1×），前缀启发式（klineVolumeToShares）无法自证。快照量（f36，§12.47 口径=股）为稳定锚：
 * 日 K 末根量 / 快照量 ≈100 → ÷100 回正；≈0.01 → ×100；其余（≈1/快照缺/量 0）不动。
 * 仅 cn/hk 的 tencent/eastmoney 腿 + 日 K 生效（us/crypto 量纲另系）；锚定失败静默保持原响应，
 * 每次纠偏发 diag kline.volume.anchor 供审计。
 */
async function anchorKlineVolume(quotes, diag, symbol, period, { result, source }) {
  if (result?.error || !Array.isArray(result?.candles) || result.candles.length === 0) return result;
  if (period !== "day" || (symbol.market !== "cn" && symbol.market !== "hk")) return result;
  if (source !== "tencent" && source !== "eastmoney") return result;
  try {
    const rows = await quotes.getQuotes([symbol]);
    const snapVol = [...rows.values()][0]?.quote?.volume ?? null;
    const last = result.candles[result.candles.length - 1];
    if (!snapVol || !last?.volume) return result;
    const ratio = last.volume / snapVol;
    const scale = ratio >= 50 && ratio <= 200 ? 0.01 : ratio >= 0.005 && ratio <= 0.02 ? 100 : 1;
    if (scale === 1) return result;
    try {
      diag?.({ ev: "kline.volume.anchor", market: symbol.market, code: symbol.code, source, ratio: Number(ratio.toFixed(3)), scale });
    } catch {
      /* 诊断不影响业务 */
    }
    return { ...result, candles: result.candles.map((c) => ({ ...c, volume: Math.round(c.volume * scale) })) };
  } catch {
    return result;
  }
}

/**
 * @param {{ chain: { runChain: Function, now: Function }, quotes: { getQuotes: Function }, diag?: Function }} deps
 *   chain：行情链（链序、记账、诊断）；quotes：行情服务（量纲锚定取快照量）；diag：诊断出口（可选）
 */
export function createChartService({ chain, quotes, diag } = {}) {
  if (!chain) throw new Error("chain-required: createChartService({ chain, quotes })——图表取数经行情链编排（ADR-0007 补章）");
  if (!quotes) throw new Error("quotes-required: createChartService({ chain, quotes })——量纲快照锚定依赖行情服务");
  const memo = new Map();       // key → { at, result }：只存 error=null 的结果
  const suffixMemo = new Map(); // 腾讯美股 K 线腿的交易所后缀记忆（提供方内部记忆，经参数下发——本模块无模块级状态）

  /** 一次图表取数：过链 → cell → 结果形状（错误映射见文件头）。返回 { result, source }，失败时 source=null。 */
  async function viaChain(kind, symbol, period) {
    const attempt = async (provider, codes) => {
      const out = new Map();
      for (const code of codes) {
        const r = kind === "kline"
          ? await provider.kline(code, period, { market: symbol.market, memo: suffixMemo })
          : await provider.minute(code, { market: symbol.market });
        if (r?.error === "fetch-failed") throw new Error(r.errorDetail ?? "fetch-failed"); // 传输失败 → 取数闸记账
        out.set(code, r);
      }
      return out;
    };
    const cells = await chain.runChain(symbol.market, kind === "kline" ? "kline:" + period : "minute", [symbol.code], attempt, {
      validate: VALID[kind],
      supports: (p) => typeof p[kind] === "function",
      cache: false, // 闸侧不缓存图表应答（§12.35：退化答案不得冻住下一拍轮询）；成功结果备忘见 get
      order: CHART_CHAINS[kind]?.[symbol.market],
    });
    const cell = cells.get(symbol.code);
    if (cell?.ok) return { result: cell.value, source: cell.source };
    const error = cell?.errorKind === "transport" ? "fetch-failed" : (cell?.value?.error ?? "no-data");
    const errorDetail = cell?.errorKind === "transport" ? (cell.error ?? null) : (cell?.value?.errorDetail ?? null);
    const result = kind === "kline"
      ? { candles: [], adjust: cell?.value?.adjust ?? null, error, errorDetail }
      : { date: cell?.value?.date ?? null, prevClose: cell?.value?.prevClose ?? null, points: [], error, errorDetail };
    return { result, source: null };
  }

  async function get(kind, symbol, period = "day") {
    const ttl = RESULT_TTL[symbol.market]?.[kind] ?? 0;
    const key = kind + ":" + symbol.code + ":" + period;
    const hit = memo.get(key);
    if (ttl > 0 && hit && chain.now() - hit.at < ttl) return hit.result;
    const packed = await viaChain(kind, symbol, period);
    let result = packed.result;
    if (kind === "kline") {
      if (symbol.market === "us" && !result.error && indexOfCode("us", symbol.code)) result = { ...result, adjust: "none" }; // 指数原始价无复权概念，如实标注
      result = await anchorKlineVolume(quotes, diag, symbol, period, { result, source: packed.source });
    }
    if (ttl > 0 && result.error === null) memo.set(key, { at: chain.now(), result });
    return result;
  }

  return {
    /** K 线：{ candles, adjust, error, errorDetail }；period ∈ day | week | month */
    kline: (symbol, period = "day") => get("kline", symbol, period),
    /** 分时：{ date, prevClose, points, error, errorDetail }（points 不足 2 点不供数） */
    minute: (symbol) => get("minute", symbol),
  };
}
```

- [ ] Step 3: 运行并确认通过
- Run: `node --check src/markets/chart.mjs && set -o pipefail; node scripts/run-tests.mjs tests/chart.test.mjs tests/chain.test.mjs 2>&1 | grep -E "^ℹ (tests|pass|fail)|^✖|actual:|expected:"; echo "exit=${PIPESTATUS[0]}"`
- Expected: `ℹ tests 14` / `ℹ pass 14` / `ℹ fail 0` / `exit=0`。

### Task A4: routes.mjs 收编图表编排（cn/hk/crypto 经 chart 服务）

- 目标：K线/分时路由的非美股路径改经 `deps.charts`；routes 内的量纲锚定、attempt 表、`chartResult` 删除；美股分叉暂留（下一步并入）。
- 涉及文件：Modify `src/routes.mjs`（三处替换 + 两段删除）。
- 接口契约：Consumes Task A3 的 `createChartService`（本任务只引用 `deps.charts`，装配在 Task A5）；Produces `createRoutes({ store, quotes, charts, chain, logger, trust, diag, breadth })`（缺 `charts` 抛 `charts-required`）。
- 验证范围：语法 + 残留计数 + 行数。

- [ ] Step 1: 当前状态检查
- Run: `grep -c "anchorKlineVolume\|chartResult\|AttemptTable" src/routes.mjs; wc -l src/routes.mjs`
- Expected: `9`、`594 src/routes.mjs`（图表编排仍在 routes 内）。
- [ ] Step 2: 先删 `anchorKlineVolume` 整段——自注释首行 `/**`（其下一行为 ` * 快照锚定量纲自适应（§12.53，评审 F2 收口）：腾讯 fqkline 上游在 手↔股 间跨窗口翻转`）至函数结束的顶格 `}`，共 27 行（HEAD L341–367）；删除后若出现连续两个空行，收起为一个。
- [ ] Step 3: 再删 attempt 表与 `chartResult` 整段——自 `/* ---- K线/分时入链（ADR-0007 Task 6）：cn/hk/crypto 查链表逐源补位，EM 腿按市场给复权口径 ---- */` 至 `chartResult` 结束的顶格 `}`（其上一行为 `  return { result, source: null };`），共 69 行（HEAD L428–496）；随后的空行同样收起。（本任务行号均为 HEAD `d9d24a7` 的辅助行号，以首末行文字为准；先删后替，避免行号漂移。）
- [ ] Step 4: 替换 `createRoutes`（签名、守卫、deps）——被替换的原文：

```js
export function createRoutes({ store, quotes, chain, logger, trust, diag, breadth } = {}) {
  if (!chain) throw new Error("chain-required: createRoutes({ ..., chain })——添加校验与 K线/分时备源已收拢 chain.mjs（ADR-0007）");
  deps = { store, quotes, chain, logger: logger ?? console, diag: diag ?? null, breadth };
```

替换为：

```js
export function createRoutes({ store, quotes, charts, chain, logger, trust, diag, breadth } = {}) {
  if (!chain) throw new Error("chain-required: createRoutes({ ..., chain })——添加校验与 K线/分时备源已收拢 chain.mjs（ADR-0007）");
  if (!charts) throw new Error("charts-required: createRoutes({ ..., charts })——K线/分时取数经 chart.mjs 编排（ADR-0007 补章）");
  deps = { store, quotes, charts, chain, logger: logger ?? console, diag: diag ?? null, breadth };
```

- [ ] Step 5: 替换 `klineRoute` 中段（`let packed;` 起至 `anchorKlineVolume` 调用行止）——被替换的原文：

```js
  let packed;
  if (symbol.market === "us") {
    const adapter = await adapterFor(symbol.market);
    packed = { result: await adapter.fetchKline(symbol.code, period, { note }), source: "us-detail" }; // us 自管链（ADR-0007；note → 各腿 diag）
  } else {
    packed = await chartResult("kline", symbol, period); // cn/hk/crypto 查链表（ADR-0007）
  }
  const result = await anchorKlineVolume(symbol, period, packed); // 快照锚定量纲自适应（§12.53）
```

替换为：

```js
  // us 仍走 us-detail 自管链（ADR-0007 暂缓项，第二步并入 chart 服务）；cn/hk/crypto 经 chart 服务（量纲锚定、有效性、错误映射在其内）
  const result = symbol.market === "us"
    ? await (await adapterFor(symbol.market)).fetchKline(symbol.code, period, { note })
    : await deps.charts.kline(symbol, period);
```

- [ ] Step 6: 替换 `minuteRoute` 中段（`let packed;` 起至「空分时不得伪装成功」两行止）——被替换的原文：

```js
  let packed;
  if (symbol.market === "us") {
    const adapter = await adapterFor(symbol.market);
    packed = { result: await adapter.fetchMinuteDetail(symbol.code, { note }), source: "us-detail" }; // us 自管链（ADR-0007；note → 各腿 diag）
  } else {
    packed = await chartResult("minute", symbol); // cn/hk/crypto 查链表（ADR-0007）
  }
  const result = packed.result;
  // 空分时不得伪装成功（§12.35 用户反馈：上证指数间歇性空白）：点位不足 2 个按 no-data 上报，客户端据此走休市/错误提示并可重试
  if (!result.error && (!Array.isArray(result.points) || result.points.length < 2)) result = { ...result, points: Array.isArray(result.points) ? result.points : [], error: "no-data" };
```

替换为：

```js
  // us 仍走 us-detail 自管链（ADR-0007 暂缓项）；cn/hk/crypto 经 chart 服务——分时 ≥2 点才供数（§12.35），失败形状 points 恒 []
  let result;
  if (symbol.market === "us") {
    result = await (await adapterFor(symbol.market)).fetchMinuteDetail(symbol.code, { note });
    // 空分时不得伪装成功（§12.35）：us 自管链可能回单点，路由侧改判 no-data（并入 chart 服务后由有效性判定承担）
    if (!result.error && (!Array.isArray(result.points) || result.points.length < 2)) result = { ...result, points: Array.isArray(result.points) ? result.points : [], error: "no-data" };
  } else {
    result = await deps.charts.minute(symbol);
  }
```

- [ ] Step 7: 运行并确认通过
- Run: `node --check src/routes.mjs && grep -c "anchorKlineVolume\|chartResult\|AttemptTable" src/routes.mjs; grep -c "adapterFor" src/routes.mjs; wc -l src/routes.mjs`
- Expected: 语法无输出；`1`（仅 `adapterFor` 注释里的 `chartResult` 字样）；`3`（定义 1 + 美股分叉 2 处调用）；`492 src/routes.mjs`。

### Task A5: host 装配与 routes.test 接线

- 目标：生产装配接上 chart 服务；路由测试只动 import 一行与 `startServer` 两行，27 条测试体一字不改全绿。
- 涉及文件：Modify `src/host.mjs`（三处）、`tests/routes.test.mjs`（三处）。
- 接口契约：Consumes Task A4 的 `createRoutes({ …, charts })`；Produces 生产装配 `createChartService({ chain, quotes, diag })`（与 `createQuoteService` 共用同一枚 `chain`——与快照腿共账的前提）。
- 验证范围：17 个服务端套件（含 routes.test 与仍在的 us-detail.test）。

- [ ] Step 1: 当前状态检查
- Run: `set -o pipefail; node scripts/run-tests.mjs tests/routes.test.mjs 2>&1 | grep -E "^ℹ (tests|pass|fail)|charts-required"; echo "exit=${PIPESTATUS[0]}"`
- Expected: `ℹ tests 27` / `ℹ pass 0` / `ℹ fail 27` / `exit=1`，每条带 `Error: charts-required: createRoutes({ ..., charts })——K线/分时取数经 chart.mjs 编排（ADR-0007 补章）`（路由已要求 `charts`，测试接线未跟上）。
- [ ] Step 2: `src/host.mjs` 三处——import：

```js
import { createQuoteService } from "./quotes.mjs";
```

替换为：

```js
import { createQuoteService } from "./quotes.mjs";
import { createChartService } from "./markets/chart.mjs";
```

装配（`const quotes = createQuoteService({ chain });` 之后加一行）——被替换的原文 `  const quotes = createQuoteService({ chain });`，替换为：

```js
  const quotes = createQuoteService({ chain });
  const charts = createChartService({ chain, quotes, diag: (row) => diag.append(row) }); // 图表取数（K线/分时）经行情链编排（ADR-0007 补章）：同一枚 chain，与快照腿共账
```

路由装配——被替换的原文：

```js
    const disposers = createRoutes({ store, quotes, chain, logger, trust, diag, breadth }).map((route) =>
```

替换为：

```js
    const disposers = createRoutes({ store, quotes, charts, chain, logger, trust, diag, breadth }).map((route) =>
```

- [ ] Step 3: `tests/routes.test.mjs` 三处——import：

```js
import { createQuoteService } from "../src/quotes.mjs";
```

替换为：

```js
import { createQuoteService } from "../src/quotes.mjs";
import { createChartService } from "../src/markets/chart.mjs";
```

`startServer` 内建服务——被替换的原文：

```js
  const quotes = createQuoteService({ chain: createChain({}) });
```

替换为：

```js
  const quotes = createQuoteService({ chain: createChain({}) });
  const charts = createChartService({ chain: createChain({}), quotes });
```

`startServer` 内建路由——被替换的原文：

```js
  const routes = createRoutes({ store, quotes, chain: chain ?? createChain({}), logger:
```

替换为：

```js
  const routes = createRoutes({ store, quotes, charts, chain: chain ?? createChain({}), logger:
```

- [ ] Step 4: 运行并确认通过
- Run: `node --check src/host.mjs && set -o pipefail; node scripts/run-tests.mjs tests/routes.test.mjs tests/us-detail.test.mjs tests/xueqiu-minute.test.mjs tests/providers-eastmoney.test.mjs tests/providers-tencent.test.mjs tests/providers-tencent-us.test.mjs tests/providers-yahoo.test.mjs tests/providers-binance.test.mjs tests/yahoo-ratelimit.test.mjs tests/eastmoney-secid.test.mjs tests/eastmoney-strict.test.mjs tests/quotes-full-us.test.mjs tests/quotes-service.test.mjs tests/quotes-us-chain.test.mjs tests/search-index.test.mjs tests/chain.test.mjs tests/chart.test.mjs 2>&1 | grep -E "^ℹ (tests|pass|fail)|^✖|actual:|expected:"; echo "exit=${PIPESTATUS[0]}"`
- Expected: `ℹ tests 149` / `ℹ pass 149` / `ℹ fail 0` / `exit=0`（cn/hk/crypto 图表零行为变化判据：routes.test 的腾讯→EM 补位、量纲锚定 ×3、分时不足 2 点 no-data 等测试体一字不改）。

### Task A6: 阶段 A 全量与提交

- 目标：全量 551，提交 A。
- 涉及文件：无新改动；提交 `src/markets/chain.mjs`、`src/markets/chart.mjs`、`src/routes.mjs`、`src/host.mjs`、`tests/chain.test.mjs`、`tests/chart.test.mjs`、`tests/routes.test.mjs`。
- 接口契约：Consumes Task A2–A5；Produces 提交 A（Task B 的起点）。
- 验证范围：全量 + 产物零 diff。

- [ ] Step 1: 资源门禁（仓库根）
- Run: `bash ../01_docs/agent-ops/tools/resource-gate.sh`
- Expected: `✓ 资源门禁通过`。
- [ ] Step 2: headless chrome 检查（必须单独一条命令）
- Run: `pgrep -f '[c]hrome-cft'; echo "exit=$?"`
- Expected: 空输出、`exit=1`。
- [ ] Step 3: 全量
- Run: `set -o pipefail; node scripts/run-tests.mjs "tests/*.test.mjs" 2>&1 | grep -E "^ℹ (tests|pass|fail|cancelled)|^✖|not ok"; echo "exit=${PIPESTATUS[0]}"; git diff --stat -- lib/client.js; echo "lib-diff-exit=$?"`
- Expected: `ℹ tests 551` / `ℹ pass 551` / `ℹ fail 0` / `exit=0`；`git diff --stat -- lib/client.js` 无输出。
- [ ] Step 4: checkpoint commit（显式清单；不带 `GLOSSARY.md`）
- Run: `git add src/markets/chain.mjs src/markets/chart.mjs src/routes.mjs src/host.mjs tests/chain.test.mjs tests/chart.test.mjs tests/routes.test.mjs && git commit -F - <<'EOF'`
  提交说明：

```text
refactor(chart): cn/hk/crypto 图表取数收拢 chart 服务——chain 增 CHART_CHAINS 与 order 选项，路由测试体一字不改（ADR-0007 补章）

新增 src/markets/chart.mjs（createChartService({ chain, quotes, diag }) → { kline, minute }）：K 线 / 分时经行情链编排
（CHART_CHAINS[kind][market]，provider 对象带 kline / minute 腿），收编有效性判定、错误映射、结果备忘策略、
量纲快照锚定；routes 的 anchorKlineVolume / 两张 attempt 表 / chartResult 删除，K线/分时路由经 deps.charts
（美股仍走 us-detail 自管链，下一步并入）。零行为变化判据：routes.test 27 条测试体一字不改、us-detail.test 12 条、
xueqiu-minute、providers-*、quotes-* 全绿；chain.test +1（order 选项）、chart.test 新增 6。全量 551/551。
```

- Expected: `git log --oneline -1` 显示该提交；`git status --short` 仅 ` M GLOSSARY.md`。

### Task B1: 旧接口红探针——坐实四条行为变化的「改动前状态」

- 目标：对并入前的 us-detail 自管链断言并入后才成立的行为，四条全红且红在目标断言行。
- 涉及文件：Create（临时）`tests/zz-stage-b-red-probe.test.mjs`。
- 接口契约：Consumes 提交 A 的代码状态（`us-detail.mjs` 仍在）；Produces 红证据（不入库）。
- 验证范围：探针四条的计数与红因。

- [ ] Step 1: 新建临时探针文件（整文件；文件名以 `zz-` 开头，确保不会被误提交——跑完即删）

```js
import test from "node:test";
import assert from "node:assert/strict";
import { createChain } from "../src/markets/chain.mjs";
import { createQuoteService } from "../src/quotes.mjs";
import { fetchKline, fetchMinuteDetail, resetUsDetailForTests } from "../src/markets/us-detail.mjs";
import { resetXueqiuForTests } from "../src/markets/xueqiu.mjs";
import { resetSecidCacheForTests } from "../src/markets/eastmoney.mjs";

/* 阶段 B 行为变化探针（临时文件：并入前的「当前状态」取证，跑完即删、不入库）。
 * 对旧接口（us-detail 自管链）断言并入后才成立的行为——四条全红即坐实「改动前的失败状态」。 */

const T0 = 1794493800; // 2026-11-12 09:30 EST

function installFetch(routes) {
  const orig = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    calls.push(u);
    for (const [needle, handler] of routes) {
      if (u.includes(needle)) return handler(u);
    }
    throw new Error("fetch failed"); // 未匹配的上游一律不通（模拟本机 EM / 腾讯封锁）
  };
  return { calls, restore: () => { globalThis.fetch = orig; } };
}
const reset = () => { resetUsDetailForTests(); resetXueqiuForTests(); resetSecidCacheForTests(); };

const YAHOO_MINUTE_OK = () => ({
  ok: true,
  status: 200,
  json: async () => ({
    chart: {
      result: [{
        meta: { chartPreviousClose: 164.5 },
        timestamp: [T0, T0 + 60],
        indicators: { quote: [{ close: [166.1, 166.3], volume: [1000, 2000] }] },
      }],
    },
  }),
});

test("探针①共账：Yahoo 快照腿 429 进退避后，同窗内美股分时应不再打 Yahoo", async () => {
  reset();
  const f = installFetch([["query1.finance.yahoo.com", () => ({ ok: false, status: 429, json: async () => ({}) })]]);
  try {
    const chain = createChain({});
    const quotes = createQuoteService({ chain });
    await quotes.getQuotes([{ id: "us:AAPL", market: "us", code: "AAPL" }]);
    const before = f.calls.filter((u) => u.includes("query1.finance.yahoo.com")).length;
    assert.equal(before, 1, "夹具前提：快照链已打过一次 Yahoo 并进退避");
    await fetchMinuteDetail("AAPL");
    assert.equal(f.calls.filter((u) => u.includes("query1.finance.yahoo.com")).length, before, "并入后：同账同窗，分时腿不再打 Yahoo");
  } finally { f.restore(); }
});

test("探针②腾讯美股 K 线腿退避：传输失败后换标的应不再重打腾讯 K 线端点", async () => {
  reset();
  const f = installFetch([]);
  try {
    assert.equal((await fetchKline("NVDA", "day")).error, "fetch-failed");
    const before = f.calls.filter((u) => u.includes("ifzq.gtimg.cn")).length;
    assert.ok(before > 0, "夹具前提：首刷应真实尝试腾讯 K 线");
    assert.equal((await fetchKline("AAPL", "day")).error, "fetch-failed");
    assert.equal(f.calls.filter((u) => u.includes("ifzq.gtimg.cn")).length, before, "并入后：腾讯腿退避期内不再重打");
  } finally { f.restore(); }
});

test("探针③Yahoo 首窗：429 后退避应为 30000ms（术语表缺省指数退避）", async () => {
  reset();
  const events = [];
  const f = installFetch([["query1.finance.yahoo.com", () => ({ ok: false, status: 429, json: async () => ({}) })]]);
  try {
    const r = await fetchMinuteDetail("AAPL", { note: (row) => events.push(row) });
    assert.equal(r.error, "fetch-failed");
    const fail = events.find((e) => e.ev === "chart.yahoo.fail" || (e.ev === "provider.fail" && e.provider === "yahoo"));
    assert.equal(fail?.backoffMs, 30000, "并入后：Yahoo 首窗 30s");
  } finally { f.restore(); }
});

test("探针④分时有效性：雪球只回 1 个点时应交下腿 Yahoo", async () => {
  reset();
  const f = installFetch([
    ["stock.xueqiu.com/v5/stock/chart/minute.json", () => ({ ok: true, status: 200, json: async () => ({ data: { items: [{ current: 166.2, volume: 500, timestamp: T0 * 1000 }], last_close: 164.5 } }) })],
    ["https://xueqiu.com/", () => ({ ok: true, status: 200, headers: { getSetCookie: () => ["xq_a_token=zzz; Path=/"] } })],
    ["query1.finance.yahoo.com", YAHOO_MINUTE_OK],
  ]);
  try {
    await fetchMinuteDetail("AAPL");
    assert.ok(f.calls.some((u) => u.includes("query1.finance.yahoo.com")), "并入后：雪球单点不算供数，应去问 Yahoo");
  } finally { f.restore(); }
});
```

- [ ] Step 2: 运行并确认失败
- Run: `node --check tests/zz-stage-b-red-probe.test.mjs && set -o pipefail; node scripts/run-tests.mjs tests/zz-stage-b-red-probe.test.mjs 2>&1 | grep -E "^ℹ (tests|pass|fail)|^✖ 探针|actual:|expected:"; echo "exit=${PIPESTATUS[0]}"`
- Expected: `ℹ tests 4` / `ℹ pass 0` / `ℹ fail 4` / `exit=1`，四条红因依次为——探针① `actual: 2,` / `expected: 1,`（Yahoo 被打两次：两本账）；探针② `actual: 6,` / `expected: 3,`（腾讯 K 线端点两标的共 6 次：该腿无退避）；探针③ `actual: 120000,` / `expected: 30000,`（Yahoo 固定 120s）；探针④ `actual: false,` / `expected: true,`（雪球单点即供数，不去问 Yahoo）。对照 `logs/B-red-verified.log`。任一条红落在其前的「夹具前提」断言上 = 夹具错，先修夹具。
- [ ] Step 3: 删除探针
- Run: `rm tests/zz-stage-b-red-probe.test.mjs && git status --short`
- Expected: 仅 ` M GLOSSARY.md`。

### Task B2: 纽约日期归一——sessions 新增 nyDate，雪球改用共享版

- 目标：两份 `nyDate` 副本归一进时段模型（us-detail 那份随文件删除，见 Task B5）。
- 涉及文件：Modify `src/sessions.mjs`（末尾追加）、`src/markets/xueqiu.mjs`（加 import；删除 L74–81 的本地副本）。
- 接口契约：Consumes 无；Produces `export function nyDate(epochSec)`（`YYYY-MM-DD`，`America/New_York`）——Task B3 的 Yahoo 分时腿消费。
- 验证范围：语法 + xueqiu-minute + sessions。

- [ ] Step 1: 当前状态检查
- Run: `grep -c "export function nyDate" src/sessions.mjs; grep -c "function nyDate" src/markets/xueqiu.mjs`
- Expected: `0`、`1`（前者无此符号，exit 1）。
- [ ] Step 2: `src/sessions.mjs` 末尾追加

```js

/** 纽约日期（YYYY-MM-DD）：美股分时序列的「数据日」按美东日历取（雪球 / Yahoo 分时腿共用） */
export function nyDate(epochSec) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(epochSec * 1000));
  const get = (type) => parts.find((p) => p.type === type)?.value ?? "";
  return get("year") + "-" + get("month") + "-" + get("day");
}
```

- [ ] Step 3: `src/markets/xueqiu.mjs`——在 `const HOME` 之前加 import——被替换的原文：

```js
const HOME = "https://xueqiu.com/";
```

替换为：

```js
import { nyDate } from "../sessions.mjs";

const HOME = "https://xueqiu.com/";
```

- [ ] Step 4: 删除 `src/markets/xueqiu.mjs` 的本地副本——自 `/* 纽约日期（与 us-detail nyDate 同口径；独立小副本避免环 import） */` 至函数结束的顶格 `}`（其上一行为 `  return get("year") + "-" + get("month") + "-" + get("day");`），共 8 行。
- [ ] Step 5: 运行并确认通过
- Run: `node --check src/sessions.mjs && node --check src/markets/xueqiu.mjs && grep -c "function nyDate" src/markets/xueqiu.mjs; set -o pipefail; node scripts/run-tests.mjs tests/xueqiu-minute.test.mjs tests/sessions.test.mjs 2>&1 | grep -E "^ℹ (tests|pass|fail)|^✖"; echo "exit=${PIPESTATUS[0]}"`
- Expected: xueqiu 的 `grep -c` 输出 `0`（本地副本已删，exit 1）；`ℹ tests 13` / `ℹ pass 13` / `ℹ fail 0` / `exit=0`。

### Task B3: Yahoo 分时腿迁入 yahoo.mjs

- 目标：`fetchMinuteDetail`（1 分钟序列）从 us-detail 迁入；传输失败才回 `fetch-failed`，非 429 的 4xx 改归 `no-data`。
- 涉及文件：Modify `src/markets/yahoo.mjs`（import、头注一句、末尾追加）。
- 接口契约：Consumes Task B2 的 `nyDate`；Produces `export async function fetchMinuteDetail(code)` → `{ date, prevClose, points, error, errorDetail }`（返回即应答，不抛错、不自行退避）——Task B5 的 provider 表消费。
- 验证范围：语法 + 既有 Yahoo 快照腿测试不动。

- [ ] Step 1: 当前状态检查
- Run: `grep -c "fetchMinuteDetail" src/markets/yahoo.mjs`
- Expected: `0`（无此符号，exit 1）。
- [ ] Step 2: import——被替换的原文：

```js
const CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart";
```

替换为：

```js
import { nyDate } from "../sessions.mjs";

const CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart";
```

- [ ] Step 3: 头注一句——被替换的原文：

```text
 * 只服务快照（批量/详情）；K 线与分时仍走 EM 主源（push2his 域，与 push2 不同集群）。
```

替换为：

```text
 * 服务快照（批量/详情）与美股分时备源（美股分时链 EM → 雪球 → Yahoo 的末腿；fetchMinuteDetail
 * 2026-12-05 自 us-detail 并入行情链）；K 线不服务。
```

- [ ] Step 4: 文件末尾追加

```js

const MINUTE_TIMEOUT_MS = 10000; // 分时全量 1 分钟序列点数多，沿用并入前的 10s（快照 meta 仍 8s）

/**
 * 美股分时（当日或最近交易日，1 分钟）：interval=1m&range=1d——美股分时链末腿（GLOSSARY）。
 * 错误口径与 eastmoney minute 同形：传输失败（网络 / HTTP 429、5xx / JSON 不可解析）→ fetch-failed
 * （经行情链包装器记账退避）；其余 HTTP 错误（如 404：标的不存在或已退市）→ no-data——源有应答、
 * 无该标的数据，不计退避；应答无点位 → no-data。昨收取 meta.chartPreviousClose；日期按纽约时区。
 */
export async function fetchMinuteDetail(code) {
  const ticker = String(code ?? "").replace(/^us/i, "").toUpperCase().split(".")[0];
  const sym = INDEX_SYMBOL[ticker] ?? ticker;
  let res;
  try {
    res = await fetch(CHART_URL + "/" + encodeURIComponent(sym) + "?interval=1m&range=1d&includePrePost=false", {
      headers: HEADERS,
      signal: AbortSignal.timeout(MINUTE_TIMEOUT_MS),
    });
  } catch (e) {
    return { date: null, prevClose: null, points: [], error: "fetch-failed", errorDetail: String(e?.message ?? e).slice(0, 80) };
  }
  if (!res.ok) {
    // 429 / 5xx = 提供方限流或故障（计退避）；其余 4xx = 该标的无数据（单标的缺失不拖垮整个提供方）
    return { date: null, prevClose: null, points: [], error: res.status === 429 || res.status >= 500 ? "fetch-failed" : "no-data", errorDetail: "HTTP " + res.status };
  }
  let json;
  try {
    json = await res.json();
  } catch (e) {
    return { date: null, prevClose: null, points: [], error: "fetch-failed", errorDetail: String(e?.message ?? e).slice(0, 80) };
  }
  const r = json?.chart?.result?.[0];
  const ts = Array.isArray(r?.timestamp) ? r.timestamp : [];
  const q = r?.indicators?.quote?.[0] ?? {};
  const points = [];
  for (let i = 0; i < ts.length; i++) {
    const p = q.close?.[i];
    if (typeof ts[i] !== "number" || typeof p !== "number" || !Number.isFinite(p) || p <= 0) continue;
    const v = q.volume?.[i];
    points.push({ t: ts[i], p, v: typeof v === "number" && Number.isFinite(v) ? v : 0 });
  }
  if (points.length === 0) return { date: null, prevClose: null, points: [], error: "no-data" };
  const pc = r?.meta?.chartPreviousClose;
  return {
    date: nyDate(points[0].t),
    prevClose: typeof pc === "number" && Number.isFinite(pc) ? pc : null,
    points,
    error: null,
  };
}
```

- [ ] Step 5: 运行并确认通过
- Run: `node --check src/markets/yahoo.mjs && set -o pipefail; node scripts/run-tests.mjs tests/providers-yahoo.test.mjs tests/yahoo-ratelimit.test.mjs 2>&1 | grep -E "^ℹ (tests|pass|fail)|^✖"; echo "exit=${PIPESTATUS[0]}"`
- Expected: `ℹ tests 5` / `ℹ pass 5` / `ℹ fail 0` / `exit=0`。

### Task B4: 腾讯美股 K 线腿迁入 tencent-us.mjs

- 目标：`fetchKline(code, period, { memo })` 从 us-detail 迁入；后缀记忆由调用方经参数下发，本模块无模块级状态。
- 涉及文件：Modify `src/markets/tencent-us.mjs`（import、头注、末尾追加）。
- 接口契约：Consumes `indexOfCode`（`src/identity.mjs` 既有导出）；Produces `export async function fetchKline(code, period = "day", { memo } = {})` → `{ candles, adjust: "none", error, errorDetail }`（返回即应答）——Task B5 的 provider 表消费。
- 验证范围：语法 + 既有腾讯美股快照腿测试不动。

- [ ] Step 1: 当前状态检查
- Run: `grep -c "fetchKline" src/markets/tencent-us.mjs`
- Expected: `0`（无此符号，exit 1）。
- [ ] Step 2: import——被替换的原文：

```js
const BATCH_HOST = "https://qt.gtimg.cn";
```

替换为：

```js
import { indexOfCode } from "../identity.mjs";

const BATCH_HOST = "https://qt.gtimg.cn";
```

- [ ] Step 3: 头注——被替换的原文：

```text
 * 腾讯不提供美股 K 线/分时的完整数据，本适配器只服务快照；K 线与分时仍走东方财富。
```

替换为：

```text
 * 腾讯不提供美股分时的完整数据（minute/query 对 usAAPL 只回最新 1 个点，2026-11-16 盘中复核定谳）；
 * 本适配器服务快照与美股 K 线备源（fqkline + 交易所后缀逐个探测；fetchKline 2026-12-05 自 us-detail 并入行情链）；分时不服务。
```

- [ ] Step 4: 文件末尾追加

```js

const KLINE_TIMEOUT_MS = 10000; // K 线沿用并入前的 10s（快照 8s）
const KLINE_HOST = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=";
const KLINE_INDEX_HOST = "https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param=";
const EXCHANGE_SUFFIXES = [".OQ", ".N", ".AM"];
const KLINE_COUNT = { day: 180, week: 150, month: 120 };
const KLINE_MIN_ROWS = 5;

/**
 * 美股 K 线（原始价，adjust='none'）——美股 K 线链备源（EM → 腾讯，GLOSSARY）。
 * 实测（2026-11-13）：fqkline 必须带交易所后缀（usNVDA.OQ 回 180 根升序；无后缀 usNVDA 只回 2 根），
 * 后缀按 .OQ → .N → .AM 逐个探测、成功后记住——memo（Map：ticker → 后缀）由调用方持有并经参数下发
 * （提供方内部记忆，本模块无模块级状态）。指数（DJI/IXIC/INX）走裸 kline 端点 + 点号格式（us.IXIC），
 * fqkline 对指数只回 1 根（实测）。跨拆股日的周 K / 月 K 会出现断点，界面据 adjust='none' 如实标注。
 * 错误口径与 eastmoney kline 同形：HTTP 失败 / 网络错误 → fetch-failed；行数不足或无数据 → no-data。
 */
export async function fetchKline(code, period = "day", { memo } = {}) {
  const ticker = String(code ?? "").replace(/^us/i, "").toUpperCase().split(".")[0];
  const count = KLINE_COUNT[period] ?? 180;
  const remembered = memo?.get(ticker);
  // 指数：裸 kline 端点 + 点号格式 us.IXIC；个股：fqkline + 交易所后缀逐个探测（无后缀只回 2 根）
  const isIndex = indexOfCode("us", code) !== null;
  const candidates = isIndex ? [""] : remembered ? [remembered] : EXCHANGE_SUFFIXES;
  let lastError = "no-data";
  for (const suffix of candidates) {
    const sym = isIndex ? "us." + ticker : "us" + ticker + suffix;
    let json;
    try {
      const klineUrl = isIndex
        ? KLINE_INDEX_HOST + sym + "," + period + ",,," + count
        : KLINE_HOST + sym + "," + period + ",,," + count + ",qfq";
      const res = await fetch(klineUrl, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(KLINE_TIMEOUT_MS),
      });
      if (!res.ok) {
        lastError = "fetch-failed";
        continue;
      }
      json = await res.json();
    } catch {
      lastError = "fetch-failed";
      continue;
    }
    const rows = json?.data?.[sym]?.[period];
    if (!Array.isArray(rows)) {
      lastError = "no-data";
      continue;
    }
    const candles = [];
    for (const row of rows) {
      if (!Array.isArray(row) || row.length < 6) continue;
      const time = String(row[0]).slice(0, 10);
      const open = parseFloat(row[1]);
      const close = parseFloat(row[2]);
      const high = parseFloat(row[3]);
      const low = parseFloat(row[4]);
      const volume = parseFloat(row[5]) || 0;
      if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(time) || ![open, close, high, low].every(Number.isFinite)) continue;
      candles.push({ time, open, high, low, close, volume });
    }
    if (candles.length < KLINE_MIN_ROWS) {
      lastError = "no-data";
      continue;
    }
    memo?.set(ticker, suffix);
    return { candles, adjust: "none", error: null };
  }
  return { candles: [], adjust: null, error: lastError };
}
```

- [ ] Step 5: 运行并确认通过
- Run: `node --check src/markets/tencent-us.mjs && set -o pipefail; node scripts/run-tests.mjs tests/providers-tencent-us.test.mjs 2>&1 | grep -E "^ℹ (tests|pass|fail)|^✖"; echo "exit=${PIPESTATUS[0]}"`
- Expected: `ℹ tests 6` / `ℹ pass 6` / `ℹ fail 0` / `exit=0`。

### Task B5: 美股入链——链序与提供方表、路由去分叉、us-detail 删除

- 目标：`CHART_CHAINS` 加美股两行、三条腿挂上 provider 表；routes 删 `adapterFor` 与 `market === "us"` 分叉；`us-detail.mjs` 与其测试删除。
- 涉及文件：Modify `src/markets/chain.mjs`（两处）、`src/routes.mjs`（两处替换 + 一段删除）；Delete `src/markets/us-detail.mjs`、`tests/us-detail.test.mjs`。
- 接口契约：Consumes Task B3 的 `fetchMinuteDetail`（yahoo）、Task B4 的 `fetchKline`（tencent-us）、雪球既有 `fetchMinuteDetail`；Produces `CHART_CHAINS.kline.us = ["eastmoney", "tencent-us"]`、`CHART_CHAINS.minute.us = ["eastmoney", "xueqiu", "yahoo"]`、provider 表新增 `xueqiu` 条目（`handles: () => false`，仅 `minute`）。
- 验证范围：语法 + 残留计数 + 行数。

- [ ] Step 1: 当前状态检查
- Run: `grep -c 'us: \["eastmoney", "tencent-us"\]' src/markets/chain.mjs; test -f src/markets/us-detail.mjs && echo "us-detail present"; wc -l src/routes.mjs`
- Expected: `0`（`CHART_CHAINS` 尚无美股行，exit 1）、`us-detail present`、`492 src/routes.mjs`。
- [ ] Step 2: `src/markets/chain.mjs` import 追加三行——被替换的原文（Task A2 的替换 2 结果）：

```js
import { createFetchGate } from "../fetch-gate.mjs";
import { fetchKline as tencentKline, fetchMinuteDetail as tencentMinute } from "./tencent.mjs";
import { fetchKline as emKline, fetchMinuteDetail as emMinute } from "./eastmoney.mjs";
import { fetchKline as okxKline, fetchMinuteDetail as okxMinute } from "./okx.mjs";
import { fetchKline as binanceKline, fetchMinuteDetail as binanceMinute } from "./binance.mjs";
```

替换为：

```js
import { createFetchGate } from "../fetch-gate.mjs";
import { fetchKline as tencentKline, fetchMinuteDetail as tencentMinute } from "./tencent.mjs";
import { fetchKline as emKline, fetchMinuteDetail as emMinute } from "./eastmoney.mjs";
import { fetchKline as okxKline, fetchMinuteDetail as okxMinute } from "./okx.mjs";
import { fetchKline as binanceKline, fetchMinuteDetail as binanceMinute } from "./binance.mjs";
import { fetchKline as tencentUsKline } from "./tencent-us.mjs";
import { fetchMinuteDetail as yahooMinute } from "./yahoo.mjs";
import { fetchMinuteDetail as xueqiuMinute } from "./xueqiu.mjs";
```

- [ ] Step 3: `src/markets/chain.mjs` 链序表与提供方表——被替换的原文（Task A2 的替换 3 结果后半，自 `CHART_CHAINS` 的注释块起至 `];`）：

```js
/**
 * 图表链序（取数形态 → 市场 → 提供方名；顺序即优先级）。与 CHAINS 同为内置链的唯一权威——
 * 补一条图表腿 = 改本表一处 + 对应 markets 模块。cn/hk/crypto 四行逐字沿用并入前 routes attempt 表的实际生效序
 * （crypto 含 tencent/eastmoney：与 GLOSSARY「加密链 OKX → Binance」存在既有漂移，本次零变化保留，另案）。
 */
export const CHART_CHAINS = {
  kline: {
    cn: ["tencent", "eastmoney"],
    hk: ["tencent", "eastmoney"],
    crypto: ["tencent", "eastmoney", "okx", "binance"],
  },
  minute: {
    cn: ["tencent", "eastmoney"],
    hk: ["tencent", "eastmoney"],
    crypto: ["tencent", "eastmoney", "okx", "binance"],
  },
};

/** 提供方表：handles / fetch / quoteTime 服务快照链；可选 kline(code, period, opts) / minute(code, opts) 服务图表链（取数形态，GLOSSARY） */
const BUILT_IN_PROVIDERS = [
  { name: "tencent", handles: tencentHandles, fetch: tencentBatch, quoteTime: tencentQuoteTime, kline: (code, period) => tencentKline(code, period), minute: (code) => tencentMinute(code) },
  { name: "eastmoney", handles: emHandles, fetch: emBatch, quoteTime: null, kline: (code, period, { market } = {}) => emKline(code, period, { adjust: market === "hk" ? "none" : "qfq" }), minute: (code) => emMinute(code) }, // EM 腿复权口径：hk fqt=0（对齐腾讯实际输出），cn/us fqt=1
  { name: "tencent-us", handles: tencentUsHandles, fetch: tencentUsBatch, quoteTime: tencentUsQuoteTime },
  { name: "yahoo", handles: yahooHandles, fetch: yahooBatch, quoteTime: null },
  { name: "okx", handles: okxHandles, fetch: okxBatch, quoteTime: null, kline: (code, period) => okxKline(code, period), minute: (code) => okxMinute(code) },
  { name: "sina", handles: sinaHandles, fetch: sinaBatch, quoteTime: null }, // quoteTimeMs 已在 parser 内按东八区解析
  { name: "binance", handles: binanceHandles, fetch: binanceBatch, quoteTime: null, kline: (code, period) => binanceKline(code, period), minute: (code) => binanceMinute(code) }, // quoteTimeMs 在行内（closeTime）
];
```

替换为：

```js
/**
 * 图表链序（取数形态 → 市场 → 提供方名；顺序即优先级）。与 CHAINS 同为内置链的唯一权威——
 * 补一条图表腿 = 改本表一处 + 对应 markets 模块。cn/hk/crypto 四行逐字沿用并入前 routes attempt 表的实际生效序
 * （crypto 含 tencent/eastmoney：与 GLOSSARY「加密链 OKX → Binance」存在既有漂移，本次零变化保留，另案）。
 * 美股两行 = GLOSSARY「美股分时链」（EM trends2 → 雪球 → Yahoo 1 分钟）与「K 线链 EM → 腾讯」。
 */
export const CHART_CHAINS = {
  kline: {
    cn: ["tencent", "eastmoney"],
    hk: ["tencent", "eastmoney"],
    us: ["eastmoney", "tencent-us"],
    crypto: ["tencent", "eastmoney", "okx", "binance"],
  },
  minute: {
    cn: ["tencent", "eastmoney"],
    hk: ["tencent", "eastmoney"],
    us: ["eastmoney", "xueqiu", "yahoo"],
    crypto: ["tencent", "eastmoney", "okx", "binance"],
  },
};

/** 提供方表：handles / fetch / quoteTime 服务快照链；可选 kline(code, period, opts) / minute(code, opts) 服务图表链（取数形态，GLOSSARY） */
const BUILT_IN_PROVIDERS = [
  { name: "tencent", handles: tencentHandles, fetch: tencentBatch, quoteTime: tencentQuoteTime, kline: (code, period) => tencentKline(code, period), minute: (code) => tencentMinute(code) },
  { name: "eastmoney", handles: emHandles, fetch: emBatch, quoteTime: null, kline: (code, period, { market } = {}) => emKline(code, period, { adjust: market === "hk" ? "none" : "qfq" }), minute: (code) => emMinute(code) }, // EM 腿复权口径：hk fqt=0（对齐腾讯实际输出），cn/us fqt=1
  { name: "tencent-us", handles: tencentUsHandles, fetch: tencentUsBatch, quoteTime: tencentUsQuoteTime, kline: (code, period, { memo } = {}) => tencentUsKline(code, period, { memo }) },
  { name: "yahoo", handles: yahooHandles, fetch: yahooBatch, quoteTime: null, minute: (code) => yahooMinute(code) },
  { name: "okx", handles: okxHandles, fetch: okxBatch, quoteTime: null, kline: (code, period) => okxKline(code, period), minute: (code) => okxMinute(code) },
  { name: "sina", handles: sinaHandles, fetch: sinaBatch, quoteTime: null }, // quoteTimeMs 已在 parser 内按东八区解析
  { name: "binance", handles: binanceHandles, fetch: binanceBatch, quoteTime: null, kline: (code, period) => binanceKline(code, period), minute: (code) => binanceMinute(code) }, // quoteTimeMs 在行内（closeTime）
  { name: "xueqiu", handles: () => false, fetch: null, quoteTime: null, minute: (code) => xueqiuMinute(code) }, // 只服务美股分时（guest 引导），不参与快照链
];
```

- [ ] Step 4: `src/routes.mjs` `klineRoute`——被替换的原文（Task A4 的替换结果）：

```js
  // us 仍走 us-detail 自管链（ADR-0007 暂缓项，第二步并入 chart 服务）；cn/hk/crypto 经 chart 服务（量纲锚定、有效性、错误映射在其内）
  const result = symbol.market === "us"
    ? await (await adapterFor(symbol.market)).fetchKline(symbol.code, period, { note })
    : await deps.charts.kline(symbol, period);
```

替换为：

```js
  const result = await deps.charts.kline(symbol, period); // 全市场经 chart 服务（量纲锚定、指数覆写、有效性、错误映射在其内）
```

- [ ] Step 5: `src/routes.mjs` `minuteRoute`——被替换的原文（Task A4 的替换结果）：

```js
  // us 仍走 us-detail 自管链（ADR-0007 暂缓项）；cn/hk/crypto 经 chart 服务——分时 ≥2 点才供数（§12.35），失败形状 points 恒 []
  let result;
  if (symbol.market === "us") {
    result = await (await adapterFor(symbol.market)).fetchMinuteDetail(symbol.code, { note });
    // 空分时不得伪装成功（§12.35）：us 自管链可能回单点，路由侧改判 no-data（并入 chart 服务后由有效性判定承担）
    if (!result.error && (!Array.isArray(result.points) || result.points.length < 2)) result = { ...result, points: Array.isArray(result.points) ? result.points : [], error: "no-data" };
  } else {
    result = await deps.charts.minute(symbol);
  }
```

替换为：

```js
  const result = await deps.charts.minute(symbol); // 全市场经 chart 服务：分时 ≥2 点才供数（§12.35），失败形状 points 恒 []
```

- [ ] Step 6: 删除 `adapterFor` 整段——自 `/** us 详情自管链（ADR-0007：us-detail 内部 EM→腾讯/Yahoo 维持原样）；cn/hk/crypto 走 chain.runChain（chartResult） */` 至顶格 `}`，共 4 行；随后空行收起。
- [ ] Step 7: 删除两个文件
- Run: `git rm src/markets/us-detail.mjs tests/us-detail.test.mjs`
- Expected: `rm 'src/markets/us-detail.mjs'`、`rm 'tests/us-detail.test.mjs'`。
- [ ] Step 8: 运行并确认通过
- Run: `node --check src/markets/chain.mjs && node --check src/routes.mjs && grep -c 'us: \["eastmoney", "tencent-us"\]' src/markets/chain.mjs; grep -c "adapterFor\|chartResult\|us-detail" src/routes.mjs; wc -l src/routes.mjs; grep -rln "us-detail" src tests`
- Expected: 语法无输出；`1`（美股 K 线链序行已入表）；第二条 `grep -c` 输出 `0`（exit 1）；`476 src/routes.mjs`；`grep -rln` 恰为三行——`src/markets/search.mjs`（陈旧注释，Task C1 清）、`src/markets/yahoo.mjs` 与 `src/markets/tencent-us.mjs`（「自 us-detail 并入」的出处注记，保留）。

### Task B6: 新建 chart-us.test.mjs（12 条等价行为 + 4 条行为变化）

- 目标：接续被删除的 us-detail.test——同样的拓扑夹具、改经 chart 服务接口；标注【行为变化①–④】的四条转绿。
- 涉及文件：Create `tests/chart-us.test.mjs`。
- 接口契约：Consumes Task A3 的 `createChartService`、Task A5 的 `createQuoteService` 共用同一枚 `chain` 的装配形态、Task B5 的美股链序；Produces 美股图表链的行为规格（16 用例）。
- 验证范围：`tests/chart-us.test.mjs`。

- [ ] Step 1: 当前状态检查
- Run: `test -f tests/chart-us.test.mjs && echo present || echo absent`
- Expected: `absent`。
- [ ] Step 2: 新建 `tests/chart-us.test.mjs`（整文件）

```js
import test from "node:test";
import assert from "node:assert/strict";
import { createChain } from "../src/markets/chain.mjs";
import { createQuoteService } from "../src/quotes.mjs";
import { createChartService } from "../src/markets/chart.mjs";
import { resetXueqiuForTests } from "../src/markets/xueqiu.mjs";
import { resetSecidCacheForTests } from "../src/markets/eastmoney.mjs";

/* 美股图表链拓扑套件（接续已删除的 us-detail.test；2026-12-05 原美股私有链并入行情链后改经 chart 服务接口）：
 * 真实提供方表 + mock 网络，全部离线。每个用例新建共用同一枚 chain 的行情 / 图表服务——图表状态全是实例态，
 * 不再需要图表模块级的 reset 钩子；雪球 guest cookie 与 EM secid 缓存仍是提供方内部记忆（模块态），用例开头清空。
 * 标注【行为变化①–④】的四条对应 ADR-0007 补章「暂缓项关闭」的四项行为变化。 */

const DAY_ROWS = [
  ["2026-11-06", "191.100", "186.640", "194.900", "185.220", "180212285.000"],
  ["2026-11-09", "173.070", "178.670", "179.920", "170.240", "462719328.000"],
  ["2026-11-10", "173.970", "168.890", "174.690", "165.890", "429273205.000"],
  ["2026-11-11", "172.800", "173.730", "177.540", "170.770", "339214801.000"],
  ["2026-11-12", "151.010", "166.190", "167.140", "148.800", "747707648.000"],
];
const T0 = 1794493800; // 2026-11-12 09:30 EST（14:30Z）
const T0_MS = T0 * 1000;

const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const yahoo429 = () => ({ ok: false, status: 429, json: async () => ({}) });
/** Yahoo 1 分钟：3 个时间戳、中间收盘缺失 → 解析出 2 个点（原 us-detail.test 夹具） */
const yahooMinuteSparse = () => ok({ chart: { error: null, result: [{
  meta: { chartPreviousClose: 164.5 },
  timestamp: [T0, T0 + 60, T0 + 120],
  indicators: { quote: [{ close: [166.1, null, 166.3], volume: [1000, 0, 2000] }] },
}] } });
const yahooMinuteOk = () => ok({ chart: { error: null, result: [{
  meta: { chartPreviousClose: 164.5 },
  timestamp: [T0, T0 + 60],
  indicators: { quote: [{ close: [166.1, 166.3], volume: [1000, 2000] }] },
}] } });

const xqBootstrap = ["https://xueqiu.com/", () => ({ ok: true, status: 200, headers: { getSetCookie: () => ["xq_a_token=zzz; Path=/"] } })];
const XQ_OK = [
  ["stock.xueqiu.com/v5/stock/chart/minute.json", () => ok({ data: { items: [{ current: 166.2, volume: 500, timestamp: T0_MS }, { current: 166.3, volume: 600, timestamp: T0_MS + 60000 }], last_close: 164.5 } })],
  xqBootstrap,
];
const XQ_ONE_POINT = [
  ["stock.xueqiu.com/v5/stock/chart/minute.json", () => ok({ data: { items: [{ current: 166.2, volume: 500, timestamp: T0_MS }], last_close: 164.5 } })],
  xqBootstrap,
];

/** mock 网络：按子串路由；未匹配的上游一律 fetch failed（模拟本机 EM 等封锁） */
function installFetch(routes) {
  const orig = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    calls.push(u);
    for (const [needle, handler] of routes) {
      if (u.includes(needle)) return handler(u);
    }
    throw new Error("fetch failed");
  };
  return { calls, restore: () => { globalThis.fetch = orig; } };
}

/** 新建共用同一枚 chain 的行情 / 图表服务（与生产装配同形）；events 收取数闸的 provider.fail */
function setup({ now } = {}) {
  const events = [];
  const chain = createChain({ now: now ?? (() => T0_MS), diag: (row) => events.push(row) });
  const quotes = createQuoteService({ chain });
  const charts = createChartService({ chain, quotes, diag: (row) => events.push(row) });
  return { chain, quotes, charts, events };
}

const resetProviders = () => { resetXueqiuForTests(); resetSecidCacheForTests(); };
const NVDA = { id: "us:NVDA", market: "us", code: "NVDA" };
const AAPL = { id: "us:AAPL", market: "us", code: "AAPL" };
const DJI = { id: "us:DJI", market: "us", code: "DJI" };
const IXIC = { id: "us:IXIC", market: "us", code: "IXIC" };

test("K线：东方财富不通时回落腾讯美股 usNVDA.OQ，未复权标 none", async () => {
  resetProviders();
  const f = installFetch([["param=usNVDA.OQ,day", () => ok({ code: 0, msg: "", data: { "usNVDA.OQ": { day: DAY_ROWS } } })]]);
  try {
    const r = await setup().charts.kline(NVDA, "day");
    assert.equal(r.error, null);
    assert.equal(r.adjust, "none");
    assert.equal(r.candles.length, 5);
    assert.deepEqual(r.candles[4], { time: "2026-11-12", open: 151.01, high: 167.14, low: 148.8, close: 166.19, volume: 747707648 });
    assert.ok(f.calls.some((u) => u.includes("usNVDA.OQ")));
  } finally { f.restore(); }
});

test("K线：后缀逐个探测（.OQ 行数不足则试 .N），成功后记住后缀", async () => {
  resetProviders();
  const f = installFetch([
    ["param=usNVDA.OQ,day", () => ok({ code: 0, data: { "usNVDA.OQ": { day: DAY_ROWS.slice(0, 2) } } })],
    ["param=usNVDA.N,day", () => ok({ code: 0, data: { "usNVDA.N": { day: DAY_ROWS } } })],
  ]);
  try {
    const { charts } = setup();
    const r = await charts.kline(NVDA, "day");
    assert.equal(r.candles.length, 5);
    const oq = f.calls.findIndex((u) => u.includes("usNVDA.OQ,day"));
    const n = f.calls.findIndex((u) => u.includes("usNVDA.N,day"));
    assert.ok(oq >= 0 && n > oq);
    await charts.kline(NVDA, "week");
    assert.ok(!f.calls.some((u) => u.includes("usNVDA.OQ,week")), "成功后缀应被记住，不再探测 .OQ");
  } finally { f.restore(); }
});

test("指数（DJI）EM 不通时回落腾讯裸 kline（us.DJI 点号格式，原始价标 none）", async () => {
  resetProviders();
  const f = installFetch([["param=us.DJI,day", () => ok({ code: 0, data: { "us.DJI": { day: DAY_ROWS } } })]]);
  try {
    const r = await setup().charts.kline(DJI, "day");
    assert.equal(r.error, null);
    assert.equal(r.adjust, "none");
    assert.equal(r.candles.length, 5);
    assert.ok(f.calls.some((u) => u.includes("kline/kline?param=us.DJI")), "指数应走裸 kline 端点点号格式");
  } finally { f.restore(); }
});

test("分时：东方财富与雪球不通时回落 Yahoo 1 分钟；昨收取 meta.chartPreviousClose；日期按纽约时区", async () => {
  resetProviders();
  const f = installFetch([["query1.finance.yahoo.com", yahooMinuteSparse]]);
  try {
    const r = await setup().charts.minute(NVDA);
    assert.equal(r.error, null);
    assert.equal(r.date, "2026-11-12");
    assert.equal(r.prevClose, 164.5);
    assert.equal(r.points.length, 2);
    assert.deepEqual(r.points[0], { t: T0, p: 166.1, v: 1000 });
  } finally { f.restore(); }
});

test("分时：雪球在 EM 与 Yahoo 之间（雪球可用时不打 Yahoo）", async () => {
  resetProviders();
  const f = installFetch([...XQ_OK, ["query1.finance.yahoo.com", () => { throw new Error("yahoo should not be called"); }]]);
  try {
    const r = await setup().charts.minute(NVDA);
    assert.equal(r.error, null);
    assert.equal(r.date, "2026-11-12");
    assert.equal(r.prevClose, 164.5);
    assert.deepEqual(r.points, [{ t: T0, p: 166.2, v: 500 }, { t: T0 + 60, p: 166.3, v: 600 }]);
    assert.ok(!f.calls.some((u) => u.includes("query1.finance.yahoo.com")), "雪球成功时 Yahoo 不得被请求");
    assert.ok(f.calls.some((u) => u.startsWith("https://xueqiu.com/")), "应先做雪球 guest 引导");
  } finally { f.restore(); }
});

test("Yahoo 429 后进入退避：退避期内不再请求 Yahoo", async () => {
  resetProviders();
  const f = installFetch([["query1.finance.yahoo.com", yahoo429]]);
  try {
    const { charts } = setup();
    const first = await charts.minute(NVDA);
    assert.equal(first.error, "fetch-failed");
    assert.equal(f.calls.filter((u) => u.includes("query1.finance.yahoo.com")).length, 1);
    const second = await charts.minute(NVDA);
    assert.equal(second.error, "fetch-failed");
    assert.equal(f.calls.filter((u) => u.includes("query1.finance.yahoo.com")).length, 1, "退避期内不得再打 Yahoo");
  } finally { f.restore(); }
});

test("K线成功结果备忘：5 分钟内同周期重复请求不再打上游；过龄重取", async () => {
  resetProviders();
  let t = T0_MS;
  const f = installFetch([["param=usNVDA.OQ,day", () => ok({ code: 0, data: { "usNVDA.OQ": { day: DAY_ROWS } } })]]);
  try {
    const { charts } = setup({ now: () => t });
    await charts.kline(NVDA, "day");
    const tx = () => f.calls.filter((u) => u.includes("ifzq.gtimg.cn")).length;
    assert.equal(tx(), 1);
    const again = await charts.kline(NVDA, "day");
    assert.equal(again.candles.length, 5);
    assert.equal(tx(), 1, "备忘命中：零上游");
    t += 5 * 60 * 1000;
    await charts.kline(NVDA, "day");
    assert.equal(tx(), 2, "过龄重取");
  } finally { f.restore(); }
});

test("指数（IXIC）EM 成功时 adjust 覆写 none（EM fqt=1 对指数无操作，徽标如实标不复权）", async () => {
  resetProviders();
  const f = installFetch([["push2his.eastmoney.com", () => ok({ data: { code: "NDX", klines: ["2026-11-06,1,2,3,4,5", "2026-11-13,2,3,4,5,6"] } })]]);
  try {
    const r = await setup().charts.kline(IXIC, "day");
    assert.equal(r.error, null);
    assert.equal(r.adjust, "none");
    assert.equal(r.candles.length, 2);
  } finally { f.restore(); }
});

test("EM 传输失败退避期内换标的不再打 EM；diag 报 provider.fail（ns=minute，market=us）；跳过不计数", async () => {
  resetProviders();
  const f = installFetch([...XQ_OK, ["query1.finance.yahoo.com", yahooMinuteOk]]);
  try {
    const { charts, events } = setup();
    const r1 = await charts.minute(AAPL);
    assert.equal(r1.error, null);
    const emBefore = f.calls.filter((u) => u.includes("eastmoney.com")).length;
    assert.ok(emBefore > 0, "首刷应真实尝试 EM");
    assert.ok(events.some((e) => e.ev === "provider.fail" && e.provider === "eastmoney" && e.market === "us" && e.ns === "minute" && e.failures === 1 && e.backoffMs === 30000), "传输失败发 provider.fail，30s 起步");
    const r2 = await charts.minute(NVDA);
    assert.equal(r2.error, null);
    assert.equal(f.calls.filter((u) => u.includes("eastmoney.com")).length, emBefore, "退避期内不得再打 EM");
    assert.ok(!events.some((e) => e.ev === "provider.fail" && e.provider === "eastmoney" && e.failures > 1), "退避期跳过不计数（防自增殖）");
  } finally { f.restore(); }
});

test("退避只认传输失败：EM 应答但无数据（not-found）不计数不退避", async () => {
  resetProviders();
  const f = installFetch([["push2.eastmoney.com", () => ok({ data: null })], ...XQ_OK]); // secid 探测：应答但无 f57
  try {
    const { charts, events } = setup();
    const r = await charts.minute(AAPL);
    assert.equal(r.error, null); // EM not-found → 雪球顶上
    assert.ok(!events.some((e) => e.ev === "provider.fail" && e.provider === "eastmoney"), "应答无数据不是传输失败，不发 fail 不计数");
    await charts.minute(NVDA);
    assert.ok(f.calls.filter((u) => u.includes("push2.eastmoney.com")).length >= 6, "无退避：换标的仍正常探测 EM（3 交易所×两标的）");
  } finally { f.restore(); }
});

test("雪球传输失败退避期内不再打雪球（Yahoo 顶上）；diag 报 provider.fail(xueqiu)", async () => {
  resetProviders();
  const f = installFetch([["stock.xueqiu.com/v5/stock/chart/minute.json", () => { throw new Error("xq down"); }], xqBootstrap, ["query1.finance.yahoo.com", yahooMinuteOk]]);
  try {
    const { charts, events } = setup();
    const r1 = await charts.minute(AAPL);
    assert.equal(r1.error, null, "雪球挂 → Yahoo 顶上");
    assert.ok(events.some((e) => e.ev === "provider.fail" && e.provider === "xueqiu" && e.ns === "minute"), "雪球传输失败应发 provider.fail");
    const xqBefore = f.calls.filter((u) => u.includes("xueqiu.com")).length;
    const r2 = await charts.minute(NVDA);
    assert.equal(r2.error, null);
    assert.equal(f.calls.filter((u) => u.includes("xueqiu.com")).length, xqBefore, "退避期内不得再打雪球");
  } finally { f.restore(); }
});

test("三腿全灭：diag 齐收三条 provider.fail，errorDetail 末源优先", async () => {
  resetProviders();
  const f = installFetch([["query1.finance.yahoo.com", yahoo429]]);
  try {
    const { charts, events } = setup();
    const r = await charts.minute(AAPL);
    assert.equal(r.error, "fetch-failed");
    assert.equal(r.errorDetail, "HTTP 429", "末源（Yahoo）detail 优先");
    for (const provider of ["eastmoney", "xueqiu", "yahoo"]) {
      assert.ok(events.some((e) => e.ev === "provider.fail" && e.provider === provider && e.ns === "minute"), "应含 " + provider + " 的 provider.fail");
    }
    assert.equal(events.find((e) => e.ev === "provider.fail" && e.provider === "yahoo").backoffMs, 30000, "Yahoo 首窗 30s（术语表缺省指数退避）");
  } finally { f.restore(); }
});

test("【行为变化①】共账：Yahoo 快照腿 429 进退避后，同窗内美股分时不再打 Yahoo", async () => {
  resetProviders();
  const f = installFetch([["query1.finance.yahoo.com", yahoo429]]);
  try {
    const { quotes, charts } = setup();
    await quotes.getQuotes([AAPL]);
    const before = f.calls.filter((u) => u.includes("query1.finance.yahoo.com")).length;
    assert.equal(before, 1, "夹具前提：快照链已打过一次 Yahoo（EM、腾讯美股全不通）并进退避");
    const r = await charts.minute(NVDA);
    assert.equal(r.error, "fetch-failed");
    assert.equal(f.calls.filter((u) => u.includes("query1.finance.yahoo.com")).length, before, "同账同窗：分时腿读行情链的 yahoo|us 账本，不再打 Yahoo");
  } finally { f.restore(); }
});

test("【行为变化②】腾讯美股 K 线腿传输失败后进退避，换标的不再重打", async () => {
  resetProviders();
  const f = installFetch([]);
  try {
    const { charts, chain } = setup();
    assert.equal((await charts.kline(NVDA, "day")).error, "fetch-failed");
    const before = f.calls.filter((u) => u.includes("ifzq.gtimg.cn")).length;
    assert.ok(before > 0, "夹具前提：首刷应真实尝试腾讯 K 线");
    assert.equal(chain.health()["tencent-us"].us.failures, 1, "腾讯美股 K 线腿记账");
    assert.equal((await charts.kline(AAPL, "day")).error, "fetch-failed");
    assert.equal(f.calls.filter((u) => u.includes("ifzq.gtimg.cn")).length, before, "退避期内不再打腾讯 K 线");
  } finally { f.restore(); }
});

test("【行为变化③】Yahoo 4xx≠429 归无数据：不记账；error=no-data + errorDetail", async () => {
  resetProviders();
  const f = installFetch([["query1.finance.yahoo.com", () => ({ ok: false, status: 404, json: async () => ({}) })]]);
  try {
    const { charts, chain, events } = setup();
    const r = await charts.minute(AAPL);
    assert.equal(r.error, "no-data");
    assert.equal(r.errorDetail, "HTTP 404");
    assert.equal(chain.health().yahoo.us.failures, 0, "404 不计退避（单标的缺失不拖垮整个提供方）");
    assert.ok(!events.some((e) => e.ev === "provider.fail" && e.provider === "yahoo"), "非 429 的 4xx 不发 provider.fail");
  } finally { f.restore(); }
});

test("【行为变化④】雪球只回 1 个点 → 交下腿 Yahoo（分时 ≥2 点才供数）", async () => {
  resetProviders();
  const f = installFetch([...XQ_ONE_POINT, ["query1.finance.yahoo.com", yahooMinuteOk]]);
  try {
    const r = await setup().charts.minute(AAPL);
    assert.ok(f.calls.some((u) => u.includes("query1.finance.yahoo.com")), "雪球单点不算供数，应去问 Yahoo");
    assert.equal(r.points.length, 2, "Yahoo 的两点曲线供数");
  } finally { f.restore(); }
});
```

- [ ] Step 3: 运行并确认通过
- Run: `node --check tests/chart-us.test.mjs && set -o pipefail; node scripts/run-tests.mjs tests/chart-us.test.mjs 2>&1 | grep -E "^ℹ (tests|pass|fail)|^✖|actual:|expected:"; echo "exit=${PIPESTATUS[0]}"`
- Expected: `ℹ tests 16` / `ℹ pass 16` / `ℹ fail 0` / `exit=0`。
  > 评审修订 2026-12-05（原陈述：「其中【行为变化①–④】四条即 Task B1 探针的同一场景」——对 ③ 不成立）：标注 ①②④ 的三条用例与 Task B1 探针 ①②④ 是同一场景；行为变化 ③ 分两条用例——「③·首窗」（原「三腿全灭」用例，等价于探针 ③）与「③·4xx 归无数据」（原误标为 ③）。后者**没有配独立红探针**，其「改动前为红」的证据是评审在旧实现上的复演：`.dsh-research/review-chart-chain-scratch/R3-probe5-404-at-5ba4105.log`（@5ba4105 的 `us-detail.fetchMinuteDetail` 对 Yahoo 404 回 `error:"fetch-failed"`，`tests 2 / pass 1 / fail 1`，红在目标断言）。

### Task B7: 阶段 B 全量与提交

- 目标：全量 555，提交 B。
- 涉及文件：提交 `src/markets/chain.mjs`、`src/markets/yahoo.mjs`、`src/markets/tencent-us.mjs`、`src/markets/xueqiu.mjs`、`src/routes.mjs`、`src/sessions.mjs`、`tests/chart-us.test.mjs` 与两处删除。
- 接口契约：Consumes Task B2–B6；Produces 提交 B（阶段 C 的起点）。
- 验证范围：全量 + 产物零 diff。

- [ ] Step 1: 资源门禁——Run 与 Expected 同 Task A6 Step 1。
- [ ] Step 2: headless chrome 检查（单独一条）——Run 与 Expected 同 Task A6 Step 2。
- [ ] Step 3: 全量
- Run: `set -o pipefail; node scripts/run-tests.mjs "tests/*.test.mjs" 2>&1 | grep -E "^ℹ (tests|pass|fail|cancelled)|^✖|not ok"; echo "exit=${PIPESTATUS[0]}"; git diff --stat -- lib/client.js; echo "lib-diff-exit=$?"`
- Expected: `ℹ tests 555` / `ℹ pass 555` / `ℹ fail 0` / `exit=0`；`git diff --stat -- lib/client.js` 无输出。
- [ ] Step 4: checkpoint commit（显式清单；不带 `GLOSSARY.md`）
- Run: `git add src/markets/chain.mjs src/markets/yahoo.mjs src/markets/tencent-us.mjs src/markets/xueqiu.mjs src/routes.mjs src/sessions.mjs tests/chart-us.test.mjs && git commit -F - <<'EOF'`
  提交说明：

```text
refactor(us-chart): 美股自管链并入行情链——us-detail 删除，图表腿与快照腿共账（ADR-0007 补章（二））

四条行为变化（红探针在旧接口上坐实后转绿）：① 美股图表腿与快照腿按 (提供方, 市场) 共账——Yahoo 快照腿退避时
分时腿同窗跳过；② 腾讯美股 K 线腿有了退避（此前只发 diag）；③ Yahoo 撤固定 120s，改术语表缺省指数退避，
非 429 的 4xx 归 no-data 不记账；④ 分时 ≥2 点才供数、不足交下腿。错误映射统一「末腿裁定」。
腿归位：Yahoo 分时 → yahoo.mjs，腾讯美股 K 线（后缀记忆经参数下发）→ tencent-us.mjs，nyDate → sessions.mjs，
雪球进提供方表（只服务分时）；routes 去 market === "us" 分叉与 adapterFor。
us-detail.test（12）改写为 chart-us.test（16：12 条等价行为 + 4 条行为变化）。全量 555/555。
```

- Expected: `git log --oneline -1` 显示该提交；`git status --short` 仅 ` M GLOSSARY.md`。

### Task C1: 注释与 AGENTS 同步

- 目标：清掉「自管链 / chart.*.fail / us-detail」的残留表述，运维指引改为「补一条图表腿 = 改 CHART_CHAINS 一处」。
- 涉及文件：Modify `AGENTS.md`（diag 行）、`src/fetch-gate.mjs`（消费者一行）、`src/markets/search.mjs`（头注一行）、`src/markets/eastmoney.mjs`（`resetSecidCacheForTests` 的注释一行）。
- 接口契约：Consumes 提交 B；Produces 文档一致（`agents-paths` 守卫校验 AGENTS.md 里出现的路径存在）。
- 验证范围：守卫六套件 22 条。

- [ ] Step 1: 当前状态检查
- Run: `grep -c "自管链" AGENTS.md; grep -rn "us-detail" src | wc -l`
- Expected: `1`、`3`（search / yahoo / tencent-us 各一行）。
- [ ] Step 2: `AGENTS.md` diag 行——被替换的原文：

```text
- **分时/图表线上故障先看 diag**：`~/.dsh/stock-kanban/stock-kanban-diag-<UTC日期>.jsonl`（errors 档默认开，文件名按 UTC 日期滚动）——`provider.fail`（快照链 + 涨跌家数两腿，`ns` 字段区分，breadth 腿退避状态另见 `/health` 的 `breadth` 键）/`route.status`/`chart.{eastmoney,xueqiu,yahoo,tencent}.fail`（自管链各腿，2026-11-17 起），退避计数与 backoffMs 就在事件里。**记账机制唯一载体＝取数闸 `src/fetch-gate.mjs`**（GLOSSARY）——新增上游调用一律经它取数，勿再手写退避/在途合并（ADR-0007 补章）。
```

替换为：

```text
- **分时/图表线上故障先看 diag**：`~/.dsh/stock-kanban/stock-kanban-diag-<UTC日期>.jsonl`（errors 档默认开，文件名按 UTC 日期滚动）——`provider.fail`（全部取数路径统一：`market` + `ns` 字段区分——`snap` 快照、`kline:<周期>` / `minute` 图表、`breadth` 涨跌家数；`chart.*.fail` 已于 2026-12-05 随美股图表链并入行情链而退役）/`route.status`，退避计数与 backoffMs 就在事件里；各账本退避状态另见 `/health` 的 `providers` 与 `breadth` 键。**记账机制唯一载体＝取数闸 `src/fetch-gate.mjs`**（GLOSSARY）——新增上游调用一律经它取数，勿再手写退避/在途合并；**补一条图表腿 = 改 `src/markets/chain.mjs` 的 `CHART_CHAINS` 一处 + 对应 markets 模块的 `kline` / `minute`**（ADR-0007 补章）。
```

- [ ] Step 3: `src/fetch-gate.mjs` 消费者行——被替换的原文：

```text
 * ADR-0010 修订 v1.2：共用机制、不共享退避状态）；美股详情自管链待并入（ADR-0007 暂缓项，第二步）。
```

替换为：

```text
 * ADR-0010 修订 v1.2：共用机制、不共享退避状态）；图表腿（K 线 / 分时，chart.mjs）与快照腿同账（ADR-0007 补章「暂缓项关闭」）。
```

- [ ] Step 4: `src/markets/search.mjs` 头注行——被替换的原文：

```text
 *   - 美股点号类别股（BRK.A/BRK.B）暂不展示：报价链（腾讯美股 key、EM resolveUSSecid、K 线 us-detail）
```

替换为：

```text
 *   - 美股点号类别股（BRK.A/BRK.B）暂不展示：报价链（腾讯美股 key、EM resolveUSSecid、K 线腾讯美股腿）
```

- [ ] Step 5: `src/markets/eastmoney.mjs` 注释行——被替换的原文：

```js
/** 测试用：清空 secid 缓存（模块态跨用例残留防护，2026-11-17 retro；resetUsDetailForTests 挂钩调用） */
```

替换为：

```js
/** 测试用：清空 secid 缓存（模块态跨用例残留防护，2026-11-17 retro；美股图表链套件逐用例调用） */
```

- [ ] Step 6: 运行并确认通过
- Run: `grep -c "自管链" AGENTS.md; grep -rn "us-detail" src | wc -l; set -o pipefail; node scripts/run-tests.mjs tests/agents-paths.test.mjs tests/mjs-syntax.test.mjs tests/error-codes-i18n.test.mjs tests/i18n.test.mjs tests/readme-portability.test.mjs tests/package-shape.test.mjs 2>&1 | grep -E "^ℹ (tests|pass|fail)|^✖"; echo "exit=${PIPESTATUS[0]}"`
- Expected: `0`、`2`（yahoo / tencent-us 的出处注记保留）；`ℹ tests 22` / `ℹ pass 22` / `ℹ fail 0` / `exit=0`。

### Task C2: ADR、验证记录与术语落档并提交

- 目标：决策正文入 ADR-0007 补章（二）；事件与指针入 verification §12.75；GLOSSARY 既有修订与本计划一并入库。
- 涉及文件：Modify `docs/adr/0007-quote-chain-single-authority.md`（末尾追加）、`docs/verification.md`（索引行替换 + 末尾追加）、`GLOSSARY.md`（工作区既有修订，不改内容）、`docs/plans/2026-12-05-chart-chain-unification-implementation-plan.md`（本文件）。
- 接口契约：Consumes Task C1；Produces 提交 C。
- 验证范围：守卫六套件仍 22/22；提交后工作区干净。

- [ ] Step 1: 当前状态检查
- Run: `grep -c "补章（二）" docs/adr/0007-quote-chain-single-authority.md; grep -c "^| 12.75 |" docs/verification.md; git status --short`
- Expected: `0`、`0`；`git status --short` 恰为五行——` M AGENTS.md`、` M GLOSSARY.md`、` M src/fetch-gate.mjs`、` M src/markets/search.mjs`、` M src/markets/eastmoney.mjs`——外加 `?? docs/plans/2026-12-05-chart-chain-unification-implementation-plan.md`（本文件尚未入库）。
- [ ] Step 2: `docs/adr/0007-quote-chain-single-authority.md` 末尾追加

```text

## 补章（二）：暂缓项关闭——美股图表链并入行情链（2026-12-05，grill 两轮定案；实施计划 `docs/plans/2026-12-05-chart-chain-unification-implementation-plan.md`）

**决定**：`us-detail.mjs` 整文件删除。图表腿挂到 provider 对象（`kline` / `minute`），链序按（取数形态， 市场）收进 `CHART_CHAINS`——与 `CHAINS` 同为 chain.mjs 的内置链权威；runChain 增可选 `order`（图表链序表由调用方下发）。新增 `src/markets/chart.mjs`（`createChartService({ chain, quotes, diag })` → `{ kline(symbol, period), minute(symbol) }`，与行情服务同形）：收编有效性判定、错误映射、结果备忘与后处理，K线/分时两条路由变纯转发。腿归位：Yahoo 分时 → yahoo.mjs，腾讯美股 K 线（含后缀记忆，经参数下发）→ tencent-us.mjs，`nyDate` → sessions.mjs；雪球进提供方表（只服务分时）。上节「后续」五项：① 收窄为只清 us-detail 的状态（雪球 cookie 与 EM secid 是提供方内部记忆，「提供方记忆态实例化」另案）；②–⑤ 全部落地。

**四项行为变化（先以探针在旧接口上坐实红，再转绿）**：

1. **共账**：美股图表腿与快照腿按 (提供方, 市场) 记同一本账（向 cn/hk 图表腿看齐）。旧实现每个美股提供方两本账（快照腿指数退避 / 图表腿「熔断」或固定窗），Yahoo 快照腿退避时分时腿照样去打。
2. **腾讯美股 K 线腿有了退避**（旧实现只发 diag、不记账）。
3. **Yahoo 撤固定 120s，改术语表缺省指数退避**：首窗 30s（每故障期多冒一次险），稳态封顶 300s（请求量降六成）；非 429 的 4xx 归 no-data，不记账。
4. **分时有效性统一**：≥2 点才供数，不足交下腿（旧美股 1 点即供数、由路由改判）。

**错误映射统一为「末腿裁定」**（沿用 cn/hk 图表路径的既有规则）：前腿传输失败不改写末腿的「无数据」——EM 被封、雪球盘前回空时报「无数据」比「加载失败」如实。

**不变**：cn/hk/crypto 图表零行为变化（含 crypto 链序 腾讯→EM→OKX→币安 的既有形态——与 GLOSSARY「加密链 OKX → Binance」的漂移在 `CHART_CHAINS` 注释中显式登记，另案）；结果备忘仅美股（K 线 5 分钟 / 分时 30 秒）；各链链序。

**Considered Options**：

- us-detail 保留手写腿序、只换取数闸——留下第三张链序表与路由的 `market === "us"` 分叉，拒绝。
- runChain 从 `ns` 前缀猜取数形态——字符串约定耦合，拒绝。
- Yahoo 单独配退避底数（保 120s 首窗）——为一个提供方加一个旋钮，拒绝。
```

- [ ] Step 3: `docs/verification.md` 索引行——被替换的原文：

```text
| 12.74 | 取数闸抽出 + 涨跌家数逐腿退避（ADR-0007 补章 / ADR-0010 修订 v1.2，2026-12-05，未发版；判据红转绿 + 全量 544/544；活体验证闭环——push2 502 记账进退避） |
```

替换为：

```text
| 12.74 | 取数闸抽出 + 涨跌家数逐腿退避（ADR-0007 补章 / ADR-0010 修订 v1.2，2026-12-05，未发版；判据红转绿 + 全量 544/544；活体验证闭环——push2 502 记账进退避） |
| 12.75 | 图表链统一——美股自管链并入行情链（ADR-0007 补章（二），2026-12-05，未发版；阶段计数 544→551→555；四条行为变化红转绿；活体验证待重启） |
```

- [ ] Step 4: `docs/verification.md` 末尾追加 §12.75

```text

## 12.75 图表链统一——美股自管链并入行情链（ADR-0007 补章（二），2026-12-05，未发版）

- **背景**：/improve-codebase-architecture 单项裁决的第二步。第一步抽出取数闸后，美股图表腿仍持私账（「熔断」、Yahoo 固定 120s、腾讯腿无退避），且每个美股提供方与快照腿各记一本账。grill 两轮 11 问定案（L2 拆到底、共账、Yahoo 缺省退避、备忘策略维持、只清 us-detail 状态、分时 ≥2 点、`provider.fail` 统一、术语、显式 `order`、Yahoo 4xx 归无数据、验收与切分）。决策正文见 ADR-0007 补章（二）与 GLOSSARY「取数形态」；实施计划 `docs/plans/2026-12-05-chart-chain-unification-implementation-plan.md`。
- **事件**：三笔提交（提交号以 `git log --oneline d9d24a7..HEAD` 为准）——A `refactor(chart)`：cn/hk/crypto 图表入 chart 服务（纯搬运，routes.test 27 条仅接线两行）；B 美股并入：四条行为变化先以探针在旧接口上坐实红（`tests 4 / pass 0 / fail 4`：Yahoo 被打 2 次、腾讯 K 线端点两标的 6 次、首窗 120000ms、雪球单点即供数）后转绿，`us-detail.mjs` 删除；C 文档。
- **验证**：阶段计数 544 → 551（A：+1 `order` 用例、+6 chart 编排）→ 555（B：−12 us-detail.test、+16 chart-us.test）；零变化判据一字不改全绿；资源门禁过、无 headless chrome；`lib/client.js` 零 diff。
- **计划验证证据**：计划内全部代码块先在隔离副本 `.dsh-research/scratch-chart-plan/` 逐块实跑，再在全新克隆上按任务顺序整段重放（每个任务的判据计数取自重放实测）后才入计划——`logs/replay-A.log`（Task A1–A6）、`logs/replay-B.log`（Task B1–C2 与残留检查）、`logs/B-red-verified.log`。
- **未验证（不冒充已验证）**：活宿主——待热部署 + dshm_restart 后：美股 K 线 / 分时在 EM 封锁态下走腾讯 / 雪球，`/health` 的 `providers.eastmoney.us`、`xueqiu`、`yahoo` 账本与 diag `provider.fail`（ns=kline:day / minute，market=us）；装机目录残留孤儿 `us-detail.mjs`（热部署脚本不处理删除，无人引用，下次发版整包替换）。
- **后续登记**：提供方记忆态实例化（雪球 cookie、EM secid 缓存，两个 `reset*ForTests` 仍在）；全市场图表备忘（等刷新频率证据）；crypto 图表链序漂移（腾讯→EM→OKX→币安 vs GLOSSARY「加密链 OKX → Binance」）。
- **主人点验回填**：待。
```

- [ ] Step 5: 运行并确认通过
- Run: `set -o pipefail; node scripts/run-tests.mjs tests/agents-paths.test.mjs tests/mjs-syntax.test.mjs tests/error-codes-i18n.test.mjs tests/i18n.test.mjs tests/readme-portability.test.mjs tests/package-shape.test.mjs 2>&1 | grep -E "^ℹ (tests|pass|fail)|^✖"; echo "exit=${PIPESTATUS[0]}"`
- Expected: `ℹ tests 22` / `ℹ pass 22` / `ℹ fail 0` / `exit=0`。
- [ ] Step 6: checkpoint commit
- Run: `git add docs/adr/0007-quote-chain-single-authority.md docs/verification.md GLOSSARY.md docs/plans/2026-12-05-chart-chain-unification-implementation-plan.md src/fetch-gate.mjs src/markets/search.mjs src/markets/eastmoney.mjs AGENTS.md && git commit -m "docs: 图表链统一落档——ADR-0007 补章（二）+ 实施计划 + GLOSSARY 取数形态 + AGENTS diag 行 + verification §12.75"`
- Expected: 提交成功；`git status --short` 无输出（工作区干净）。

### Task D: 热部署、活体验证、ci-parity 与 push

- 目标：新代码在役并经活宿主取证，再进远端。
- 涉及文件：装机目录 `~/.dsh/profiles/web/node_modules/dsh-stock-kanban`（经 `scripts/hot-deploy.mjs`）；`docs/verification.md` §12.75 回填（单独一笔 docs 提交）。
- 接口契约：Consumes 提交 A / B / C；Produces 活体证据与远端历史。
- 验证范围：逐 Step 的 Expected。

- [ ] Step 1: 热部署 dry-run
- Run: `node scripts/hot-deploy.mjs src/markets/chart.mjs src/markets/chain.mjs src/markets/yahoo.mjs src/markets/tencent-us.mjs src/markets/xueqiu.mjs src/markets/search.mjs src/routes.mjs src/host.mjs src/sessions.mjs src/fetch-gate.mjs --dry-run`
- Expected: 10 行 `DRY`，其中 `src/markets/chart.mjs` 标注「（新文件）」；末行 `hot-deploy: OK（dry-run…）`。
- [ ] Step 2: 真部署（去掉 `--dry-run` 的同一命令）
- Expected: 10 行 `OK`（`cmp IDENTICAL，nlink=1`）。热部署脚本不处理删除：装机目录残留无人引用的 `src/markets/us-detail.mjs`，**不手删**，下次发版整包替换。
- [ ] Step 3: 请示重启——`dshm_restart` 须主人同意，且是当轮最后一个动作（会中断本会话所属宿主）。**未获同意不得执行。**
- [ ] Step 4: 活体验证（重启后；对 3080 只做 GET，每个端点单发一次）
  - Run: `curl -s -o /dev/null -w '%{http_code}\n' --max-time 10 http://127.0.0.1:3080` — Expected `200`。
  - Run: `curl -s --max-time 10 http://127.0.0.1:3080/stock-kanban/health` — Expected：`providers` 顶层含 `xueqiu` 键（美股图表请求之前是空对象 `{}`），且含 `breadth` 键。
  - Run（取一个美股标的 id）: `curl -s --max-time 10 http://127.0.0.1:3080/stock-kanban/state | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);console.log((j.symbols.find(x=>x.market==='us')||{}).id||'')})"` — Expected：一个 `us:` 开头的 id；为空则跳过下两条并在 §12.75 记「无美股自选，未验证」。
  - Run: `curl -s --max-time 30 -w '\n%{http_code}\n' "http://127.0.0.1:3080/stock-kanban/kline?id=<该id>&period=day"` — Expected：200；EM 封锁态下 `adjust:"none"` 且 `candles` 非空（腾讯腿供数），或 `error:null` 且 `adjust:"qfq"`（EM 已恢复）。
  - Run: `curl -s --max-time 30 -w '\n%{http_code}\n' "http://127.0.0.1:3080/stock-kanban/minute?id=<该id>"` — Expected：200；`points` ≥2 个（雪球或 Yahoo 供数），或 `error` 为 `fetch-failed` / `no-data`（三腿皆不可用——同样证明编排与记账在役）。
  - Run: `curl -s --max-time 10 http://127.0.0.1:3080/stock-kanban/health` — Expected：`providers.eastmoney.us.failures` ≥ 1（EM 仍封锁）或 0（已恢复）。
  - Run: `grep -F '"market":"us"' ~/.dsh/stock-kanban/stock-kanban-diag-$(date -u +%F).jsonl | grep -F '"ns":"minute"' | tail -3` — Expected：有则均为 `provider.fail`（`provider` 为 `eastmoney` / `xueqiu` / `yahoo`），**不得出现** `chart.*.fail`。
  - 判定：路由 5xx、404、或 diag 出现 `chart.*.fail` 才算失败；其余组合都算闭环。
- [ ] Step 5: 回填 §12.75——把「未验证」条改写为活体读数（事件与指针，不手抄机读事实），「主人点验回填」按实际填写；`git add docs/verification.md && git commit -m "docs: §12.75 活体验证回填——…"`（单独一笔 bookkeeping）。
- [ ] Step 6: ci-parity（仓库根）
- Run: `set -o pipefail; bash scripts/ci-parity.sh 2>&1 | grep -E "^ℹ (tests|pass|fail)|^✖|ci-parity:"; echo "exit=${PIPESTATUS[0]}"`
- Expected: `ℹ tests 555` / `ℹ pass 555` / `ℹ fail 0`；`ci-parity: OK @ <HEAD>`。
- [ ] Step 7: push（须主人同意）
- Run: `set -o pipefail; git push origin main 2>&1 | grep -E "^ℹ (tests|pass|fail)|pre-push:|->|rejected|error"; echo "exit=${PIPESTATUS[0]}"`
- Expected: pre-push 全量 `555 / 555 / 0`、产物新鲜度通过、`main -> main`；`git status -sb` 显示 `## main...origin/main`（无 ahead）。

## 执行纪律

- 开始实现前，先批判性复查整份计划；发现缺项、矛盾、命名不一致或「被替换的原文」在当前仓库不恰好命中一次，先停下修计划，不要硬改。
- 当前分支即 `main`：计划获批即视为同意在 `main` 上提交三笔（与第一步取数闸同例）；每笔提交用显式文件清单，不用 `git add -A`。
- 按任务顺序执行，不跳步、不合并、不改任务目标；每完成一个任务运行该任务的验证，计数与 Expected 不符即停。
- 红必须落在目标断言行：红落在其前的「夹具前提」断言上 = 夹具错，先修夹具再谈红。
- 替换类编辑先通读被替换原文的整段上下文再动手（第一步实录：替换创建块时旧处理器残留引发 55 红(red)）；「末尾追加」类代码块的块首空行是块的一部分（与上一个函数或段落隔一行），照抄；每笔提交前逐个打开新增文件审阅一遍（仓库纪律：扫描不等于审阅）。
- 遇到阻塞、重复失败或计划与仓库现实不符，立即停下说明，不要猜。
- Task D Step 3（重启）与 Step 7（push）各须主人明确同意；对 3080 只做 GET，每个端点单发。

## 最终验证

- 全量：`set -o pipefail; node scripts/run-tests.mjs "tests/*.test.mjs" 2>&1 | grep -E "^ℹ (tests|pass|fail|cancelled)|^✖"; echo "exit=${PIPESTATUS[0]}"` — `555 / 555 / 0`、`exit=0`。
- 产物：`git diff --stat -- lib/client.js` 无输出（纯服务端改动）。
- 提交：`git log --oneline d9d24a7..HEAD` 为三笔代码/文档提交 + 一笔 §12.75 回填；`git status --short` 无输出。
- 残留（三条，均为 Task C2 之后的实测值）：
  - `grep -rn "adapterFor\|resetUsDetailForTests\|chart\.eastmoney\.fail\|chart\.xueqiu\.fail\|chart\.yahoo\.fail\|chart\.tencent\.fail" src tests AGENTS.md | wc -l` — `0`。
  - `grep -rn "自管链\|熔断" src AGENTS.md | wc -l` — `0`（两个词只留在 GLOSSARY 的 avoid 列表与 ADR / verification 的史料叙述里）。
  - `grep -rln "us-detail" src tests AGENTS.md` — 恰为 `src/markets/yahoo.mjs`、`src/markets/tencent-us.mjs`、`tests/chart-us.test.mjs` 三行（均为「自 us-detail 并入」的出处注记）。
- 活体：Task D Step 4 全部判定通过，读数已回填 §12.75。
- 远端：ci-parity OK；push 后 `main...origin/main` 无 ahead。

## 审阅 Checkpoint

- 计划正文到此结束。实施计划已写好并保存到 `docs/plans/2026-12-05-chart-chain-unification-implementation-plan.md`。请先确认这份计划；审阅通过前不进入实现。批准后默认由普通编码 agent 或人工执行者按任务顺序执行。
