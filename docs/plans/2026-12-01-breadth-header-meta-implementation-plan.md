# A股涨跌家数 header meta 显示 实施计划

## 目标

在 dsh-stock-kanban 面板 header meta 行显示沪深全市场涨跌家数（涨/跌/平 + 上涨占比），替代原"N 个自选 · 跨浏览器共享"文案；数据经 host 宽度采集器（东财 push2 快路径 → 新浪分页降级）按 60s 惰性 TTL 刷新、闭市冻结；设置对话框提供开关（默认开）。

## 架构快照

- 新增 `src/breadth.mjs`：独立于行情链（ADR-0007 链之外）的宽度采集器——push2 一次请求（f104/f105/f106）优先，传输失败/畸形降级新浪 `sh_a`+`sz_a` 分页（每页 100，两节点并行、节点内分页串行带 150ms 间隔）；60s TTL（仅 cn 开市窗口内计龄），闭市冻结当日快照；独立退避（30s 起 ×2 封顶 300s）；任一分页失败整体作废重试。
- 客户端在既有轮询节拍内顺带请求 `/stock-kanban/breadth`（面板开 + cn 活跃 + 开关开才发），host TTL 去重——不加任何 host 定时器（需求 8.2 不变）。
- header meta：breadth 可用 → 渲染"涨 N · 跌 N · 平 N · 上涨占比 N%"（涨/跌/占比按当前涨跌语义档位着色，50% 整中性灰）；不可用 → 回退原 `app.meta` 文案。
- 无 stale 标记语义：失败/退避期间回退上次成功快照继续显示；从未成功过 → 回退原文案。

## 全局约束

- 运行时零 npm 依赖（仅 Node 内置 fetch/AbortSignal）。
- i18n zh/en 双字典同步新增（`tests/i18n.test.mjs` parity 守卫会红）。
- 客户端改动后必跑 `npm run build`（esbuild 重建 `lib/client.js`）。
- host 无任何常驻定时器（需求 8.2）；刷新全部由客户端请求惰性触发。
- 不做 stale 标记；刷新失败回退上次成功快照（或原文案）。
- 统计口径：仅沪深、仅股票（不含北交所、ETF/基金）；上涨占比 = 涨/(涨+跌+平)，取整。
- 着色：跟随当前涨跌语义档位（red-up / green-up / native，native 按红涨处理）；占比 ≥50% 取涨色、<50% 取跌色、恰好 50% 中性灰。
- 退避参数与行情链一致：base 30s、×2、封顶 300s。
- 测试不得钉随真实时钟漂移的状态值（注入 `now`）。

## 输入工件

- 共识：grill-with-docs 三轮定案（本计划头部对话为准）；术语已沉淀 `GLOSSARY.md`「市场宽度」节（涨跌家数/Breadth、上涨占比/Up Ratio）。
- 实测数据（2026-12-01）：push2 本机 502（降级链必要）；新浪 `sh_a` 2318 只/24 页、`sz_a` 2905 只/30 页，page size 封顶 100。

## 文件结构与职责

- Create: `src/breadth.mjs` — 宽度采集器（取数链、TTL、会话门、退避、解析）。
- Create: `tests/breadth.test.mjs` — 采集器单测（fetch/now 注入）。
- Create: `tests/client-breadth.test.mjs` — header 渲染/回退/开关 jsdom 测试。
- Create: `docs/adr/0010-breadth-independent-fetcher.md` — ADR（独立采集器、不做 stale、header 替换三项定案）。
- Modify: `src/routes.mjs` — `breadthRoute` + 注册 `${PREFIX}/breadth`（route 表在 `createRoutes` 返回数组，L141–155）。
- Modify: `src/host.mjs` — 创建 breadth 服务并传入 `createRoutes`（现有调用点传 `{ store, quotes, chain, logger, trust, diag }`）。
- Modify: `src/model.mjs` — settings 五处归一化加 `breadthEnabled`（默认 true）：L94 基础默认、L102–104 `normalizeGlobal`、L214 `statePayload` 与 `buildExportPayload`、L230 `parseImportPayload`。
- Modify: `src/routes.mjs` — `breadthRoute` + 注册 `${PREFIX}/breadth`（route 表在 `createRoutes` 返回数组，L141–155）+ **deps 单例赋值加 breadth（L100）+ settingsRoute 白名单加 breadthEnabled（L263–267 区）+ statePayload 下发 breadthEnabled（L160–169 区）**。
- Modify: `src/store.mjs` — `importAll`（L343）settings 归一化加 `breadthEnabled`（锚点在 store.mjs，不在 model.mjs）。
- Modify: `client/store.mjs` — 快照加 `breadth` 字段、`pollBreadth()`（与 `pollQuotes` 同节拍）、`setBreadthEnabled()`（照 `setTrendColorMode` mutate 模式，L182 附近）+ **`deriveChanged`（L74–96）加 breadth 比对（prev.breadth !== next.breadth 即 emit）**。
- Modify: `client/api.mjs` — api 对象加 `breadth()` 方法（照既有 quotes 方法模式；store.mjs L14 `import { api }`）。
- Modify: `client/panel.mjs` — header meta 渲染分支（`headerMeta` L213 附近，赋值 `app.meta` 处）+ **structural 门（STRUCTURAL_UI_KEYS L546 附近）加 `changed.breadth === true`** + 设置对话框开关行（照 colorsem 组模式，L311 附近）。
- Modify: `client/i18n.mjs` — zh 字典（L140–160 区）与 en 字典（L344+ 区）同步加键。
- Modify: `docs/verification.md` — 追记验证记录（§12 末尾新节）。
- Modify: `package.json` + 重建 `lib/client.js` — 版本 minor bump + `chore(release)`。

## 任务清单

### Task 1: src/breadth.mjs 采集器核心（push2 快路径 + TTL/会话门/退避）

- 目标：独立宽度采集器，push2 一次请求解析沪深涨跌家数，60s TTL、cn 开市门、独立退避。
- 涉及文件：Create `src/breadth.mjs`；Create `tests/breadth.test.mjs`。
- 接口契约：
  - Consumes: 无（新模块；仅依赖 Node 内置 fetch）。
  - Produces: `createBreadth({ fetchImpl = fetch, now = () => Date.now(), diag } = {})` → `{ get(), health() }`；`get()` 返回 `{ breadth: { up, down, flat, total, upRatio, date, fetchedAt, source } | null, error: string | null }`；常量 `BREADTH_TTL_MS = 60000`。
- 验证范围：`node --test tests/breadth.test.mjs`。

- [ ] Step 1: 写失败测试
```js
// tests/breadth.test.mjs（节选：push2 解析 + TTL + 闭市冻结；完整文件按本块扩展）
import test from "node:test";
import assert from "node:assert/strict";
import { createBreadth } from "../src/breadth.mjs";

const PUSH2_BODY = JSON.stringify({ data: { diff: [
  { f104: 2300, f105: 4000, f106: 100 },   // 1.000001 沪市
  { f104: 900, f105: 500, f106: 30 },      // 0.399001 深市
] } });

// 盘中注入时钟：2026-12-01 周二 10:00 CST（cn 开市窗内）；周六冻结用 2026-12-05
const OPEN_NOW = Date.parse("2026-12-01T10:00:00+08:00");
const SAT_NOW = Date.parse("2026-12-05T10:00:00+08:00");

test("push2 快路径：一次请求解析沪深涨跌家数", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return new Response(PUSH2_BODY, { status: 200 }); };
  const b = createBreadth({ fetchImpl, now: () => OPEN_NOW });
  const r = await b.get();
  assert.equal(calls, 1);
  assert.equal(r.breadth.up, 3200);
  assert.equal(r.breadth.down, 4500);
  assert.equal(r.breadth.flat, 130);
  assert.equal(r.breadth.total, 7830);
  assert.equal(r.breadth.upRatio, 41);          // round(3200/7830*100)
  assert.equal(r.breadth.source, "push2");
  assert.equal(r.error, null);
});

test("TTL：60s 内重复 get 不发请求；开市满龄重发", async () => {
  let t = OPEN_NOW, calls = 0;
  const fetchImpl = async () => { calls++; return new Response(PUSH2_BODY, { status: 200 }); };
  const b = createBreadth({ fetchImpl, now: () => t });
  await b.get();
  t += 30000;
  await b.get();
  assert.equal(calls, 1);                       // TTL 内命中缓存
  t += 40000;                                   // 距上次成功 70s > 60s
  await b.get();
  assert.equal(calls, 2);
});

test("闭市冻结：先盘中建缓存，周六满龄不重发且回旧快照", async () => {
  let t = OPEN_NOW, calls = 0;
  const fetchImpl = async () => { calls++; return new Response(PUSH2_BODY, { status: 200 }); };
  const b = createBreadth({ fetchImpl, now: () => t });
  await b.get();                               // 盘中建缓存
  assert.equal(calls, 1);
  t = SAT_NOW + 24 * 3600 * 1000;              // 跳到周六且远超 TTL
  const r = await b.get();
  assert.equal(calls, 1);                       // 闭市不重发
  assert.equal(r.breadth.up, 3200);             // 回旧快照（冻结）
  assert.equal(r.error, null);
});
```
- Run: `node --test tests/breadth.test.mjs`
- Expected: FAIL（`createBreadth` 不存在，模块未建）。
- [ ] Step 2: 运行并确认失败。
- [ ] Step 3: 写最小实现
```js
// src/breadth.mjs
import { isMarketOpen } from "./sessions.mjs";

const BREADTH_TTL_MS = 60 * 1000;
const BACKOFF_BASE_MS = 30 * 1000;
const BACKOFF_MAX_MS = 300 * 1000;
const PUSH2_URL = "https://push2.eastmoney.com/api/qt/ulist.np/get?ut=fa5fd1943c7b386f172d6893dbbd1&fltt=2&invt=2&fields=f104,f105,f106&secids=1.000001,0.399001";

export function createBreadth({ fetchImpl = fetch, now = () => Date.now(), diag } = {}) {
  let cache = null;            // { data, at }
  let failures = 0;
  let backoffUntil = 0;

  function backoffMs() {
    return failures === 0 ? 0 : Math.min(BACKOFF_BASE_MS * 2 ** (failures - 1), BACKOFF_MAX_MS);
  }

  async function fetchPush2() {
    const res = await fetchImpl(PUSH2_URL, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error(`push2 HTTP ${res.status}`);
    const payload = await res.json();
    const rows = payload?.data?.diff;
    if (!Array.isArray(rows) || rows.length < 2) throw new Error("push2 malformed");
    const up = rows.reduce((a, r) => a + Number(r.f104 ?? 0), 0);
    const down = rows.reduce((a, r) => a + Number(r.f105 ?? 0), 0);
    const flat = rows.reduce((a, r) => a + Number(r.f106 ?? 0), 0);
    if (!(up + down + flat) > 0) throw new Error("push2 empty");
    return { up, down, flat };
  }

  async function get() {
    const t = now();
    const sessionOpen = isMarketOpen("cn", t);
    if (cache && (!sessionOpen || t - cache.at < BREADTH_TTL_MS)) {
      return { breadth: cache.data, error: null };       // 闭市冻结 / TTL 内
    }
    if (!sessionOpen) return { breadth: cache?.data ?? null, error: null };
    if (t < backoffUntil) {
      return { breadth: cache?.data ?? null, error: cache ? null : "backoff-breadth" };
    }
    const attempt = (async () => {
      try {
        const { up, down, flat } = await fetchPush2();
        return { up, down, flat, source: "push2" };
      } catch (e) {
        const { up, down, flat } = await fetchSina();
        return { up, down, flat, source: "sina" };
      }
    })();
    try {
      const r = await attempt;
      failures = 0;
      backoffUntil = 0;
      const total = r.up + r.down + r.flat;
      const data = {
        up: r.up, down: r.down, flat: r.flat, total,
        upRatio: Math.round((r.up / total) * 100),
        date: new Date(t).toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" }),
        fetchedAt: t,
        source: r.source,
      };
      cache = { data, at: now() };
      return { breadth: data, error: null };
    } catch (e) {
      failures += 1;
      backoffUntil = now() + backoffMs();
      try { diag?.({ ev: "breadth.fail", error: String(e?.message ?? e).slice(0, 120), failures }); } catch { /* 诊断不影响业务 */ }
      return { breadth: cache?.data ?? null, error: cache ? null : String(e?.message ?? e) };   // 有旧快照→回退且无 error（服务旧数据非错误态）；无缓存→error 置位
    }
  }

  function health() {
    return { failures, backoffRemainMs: Math.max(0, backoffUntil - now()) };
  }

  return { get, health };
}
```
（注：`fetchSina` 在 Task 2 补入；本任务先写函数声明占位 `async function fetchSina() { throw new Error("not-implemented"); }` 使模块可导入，Task 2 整体替换其函数体。）
- [ ] Step 4: 运行并确认通过（三个测试绿）。
- [ ] Step 5: checkpoint 提交（`feat: breadth fetcher core（push2 快路径 + TTL/会话门/退避）`）。

### Task 2: 新浪分页降级（sh_a + sz_a，整体作废重试）

- 目标：push2 失败时降级新浪两节点分页聚合；任一分页失败整次作废。
- 涉及文件：Modify `src/breadth.mjs`（替换占位 `fetchSina`）；Modify `tests/breadth.test.mjs`（追加测试）。
- 接口契约：
  - Consumes: Task 1 的 `createBreadth` 内部结构（`fetchImpl`、`diag`）。
  - Produces: `fetchSina()` 聚合结果 `{ up, down, flat }`（失败抛错，触发 Task 1 的 catch → 退避）。
- 验证范围：`node --test tests/breadth.test.mjs`。

- [ ] Step 1: 写失败测试（追加到 tests/breadth.test.mjs）
```js
const SINA_PAGE = (rows) => JSON.stringify(rows.map((r) => ({ symbol: r.symbol, code: r.code, changepercent: r.pct })));
const pageSh = (from, n) => Array.from({ length: n }, (_, i) => ({ symbol: `sh${600000 + from + i}`, code: String(600000 + from + i), pct: i % 3 === 0 ? 0 : (i % 2 ? 1.2 : -0.8) }));

test("新浪降级：sh_a+sz_a 分页聚合，push2 失败时降级", async () => {
  const pages = [];
  for (let p = 1; p <= 3; p++) pages.push(SINA_PAGE(pageSh((p - 1) * 100, 100)));
  for (let p = 1; p <= 2; p++) pages.push(SINA_PAGE(Array.from({ length: 100 }, (_, i) => ({ symbol: `sz${300000 + p * 100 + i}`, code: String(300000 + p * 100 + i), pct: i % 4 === 0 ? 0 : (i % 2 ? 0.5 : -0.5) }))));
  const fetchImpl = async (url) => {
    const node = /node=(sh_a|sz_a)/.exec(url)?.[1];
    const page = Number(/page=(\d+)/.exec(url)?.[1] ?? 1);
    if (node === "sh_a" && page > 3) return new Response("[]", { status: 200 });   // sh_a 仅 3 页（防 idx 碰撞翻幻影页）
    const idx = node === "sh_a" ? (page - 1) : 3 + (page - 1);
    if (url.includes("push2")) return new Response("boom", { status: 502 });
    if (idx >= pages.length) return new Response("[]", { status: 200 });
    return new Response(pages[idx], { status: 200 });
  };
  const b = createBreadth({ fetchImpl, now: () => OPEN_NOW });
  const r = await b.get();
  assert.equal(r.breadth.source, "sina");
  assert.equal(r.breadth.total, 500);
  assert.equal(r.error, null);
});

test("新浪分页中途失败：整体作废，get 回退旧快照并计退避", async () => {
  let t = OPEN_NOW, push2Calls = 0;
  const fetchImpl = async (url) => {
    if (url.includes("push2")) {
      push2Calls++;
      if (push2Calls === 1) return new Response(PUSH2_BODY, { status: 200 });   // 首次成功
      return new Response("boom", { status: 502 });                              // 第二次失败 → 走 sina
    }
    const node = /node=(sh_a|sz_a)/.exec(url)?.[1];
    const page = Number(/page=(\d+)/.exec(url)?.[1] ?? 1);
    if (node === "sh_a" && page === 2) return new Response("err", { status: 500 });
    if (node === "sz_a" && page >= 3) return new Response("[]", { status: 200 });   // sz_a 仅 2 页（防孤儿翻页挂起）
    return new Response(SINA_PAGE(pageSh(0, 100)), { status: 200 });
  };
  const b = createBreadth({ fetchImpl, now: () => t });
  const first = await b.get();
  assert.equal(first.breadth.source, "push2");
  t += 120000;                                    // TTL 过期 → 重取 → push2 失败 → sina 腿 L2 失败
  const second = await b.get();
  assert.equal(second.breadth.source, "push2");    // 回退上次成功快照
  assert.equal(second.error, null);               // 旧快照仍在，无 stale 标记
  assert.ok(b.health().failures >= 1);
});
```
- Run: `node --test tests/breadth.test.mjs`
- Expected: FAIL（`fetchSina` 占位抛 not-implemented）。
- [ ] Step 2: 运行并确认失败。
- [ ] Step 3: 替换占位实现
```js
  async function fetchSina() {
    const SINA_BASE = "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData";
    const NODES = ["sh_a", "sz_a"];
    const PAGE_SIZE = 100;
    const results = await Promise.all(NODES.map(async (node) => {
      const pages = [];
      let page = 1;
      while (true) {
        const url = `${SINA_BASE}?page=${page}&num=${PAGE_SIZE}&sort=changepercent&asc=0&node=${node}`;
        const res = await fetchImpl(url, { headers: { referer: "https://finance.sina.com.cn", accept: "application/json" }, signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error(`sina ${node} HTTP ${res.status}`);
        const arr = await res.json();
        if (!Array.isArray(arr)) throw new Error(`sina ${node} malformed`);
        pages.push(arr);
        if (arr.length < PAGE_SIZE) break;
        page += 1;
        await new Promise((r) => setTimeout(r, 150));   // 页间礼貌间隔
      }
      return pages;
    }));
    let up = 0, down = 0, flat = 0;
    for (const pages of results) for (const arr of pages) for (const s of arr) {
      const p = Number(s.changepercent);
      if (p > 0) up++; else if (p < 0) down++; else flat++;
    }
    const total = up + down + flat;
    if (!total) throw new Error("sina empty");
    return { up, down, flat };
  }
```
- [ ] Step 4: 运行并确认全部通过。
- [ ] Step 5: checkpoint 提交（`feat: sina pagination fallback`）。

### Task 3: /breadth 路由 + host 装配

- 目标：注册 GET `/stock-kanban/breadth`，host.mjs 创建采集器并注入。
- 涉及文件：Modify `src/routes.mjs`（route 表 L141–155 追加一行 + `breadthRoute` 函数）；Modify `src/host.mjs`（createRoutes 调用点）。
- 接口契约：
  - Consumes: Task 1 的 `createBreadth`。
  - Produces: HTTP `GET {PREFIX}/breadth` → 200 `{ breadth, error }`（`sendJson` 既有壳）；`createRoutes` 签名新增可选 `breadth` 参数。
- 验证范围：`node --test tests/routes.test.mjs`（追加）与 `node --test tests/breadth.test.mjs`。

- [ ] Step 1: 写失败检查（追加到 tests/routes.test.mjs，沿用该文件现有 createRoutes 装配模式）
```js
test("breadth 路由：缓存命中直接应答、不触网", async () => {
  const breadth = { get: async () => ({ breadth: { up: 1, down: 2, flat: 3, total: 6, upRatio: 17, date: "2026-12-01", fetchedAt: 1, source: "push2" }, error: null }) };
  const routes = createRoutes({ store, quotes, chain, logger: console, trust: { check: async () => {} }, diag: null, breadth });
  const hit = routes.find((r) => r.path === "/stock-kanban/breadth");
  assert.ok(hit, "breadth route registered");
  const res = { setHeader() {}, writeHead() {}, end() {} };
  let body = null;
  res.end = (b) => { body = JSON.parse(b); };
  await hit.handler({ method: "GET", url: "/stock-kanban/breadth", headers: {} }, res);
  assert.equal(body.breadth.up, 1);
});
```
（`store/quotes/chain/trust` 夹具照 tests/routes.test.mjs 文件头部现有装配复制。）
- Run: `node --test tests/routes.test.mjs`
- Expected: FAIL（breadth route 未注册）。
- [ ] Step 2: 运行并确认失败。
- [ ] Step 3: 实现
  - `src/routes.mjs`：`createRoutes` 参数解构加 `breadth`；**deps 模块级单例赋值（L100）同步加 breadth：`deps = { store, quotes, chain, logger: logger ?? console, diag: diag ?? null, breadth }`**（breadthRoute 读 deps.breadth，缺此赋值即 TypeError→500）；route 表在 `route(`${PREFIX}/health`, healthRoute)` 前追加：
```js
    route(`${PREFIX}/breadth`, breadthRoute),
```
  - 同文件新增处理器（放在 healthRoute 定义旁）：
```js
/** 涨跌家数（ADR-0010）：惰性 TTL，失败回退上次成功快照 */
async function breadthRoute(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    sendJson(res, 405, { error: "method-not-allowed" });
    return;
  }
  try {
    const result = await deps.breadth.get();
    sendJson(res, 200, result);
  } catch (e) {
    sendJson(res, 500, { error: String(e?.message ?? e) });
  }
}
```
  - `src/host.mjs`：createRoutes 前创建并注入：
```js
  const breadth = createBreadth({ diag: (row) => diag.append(row) });
```
  调用点改为 `createRoutes({ store, quotes, chain, logger, trust, diag, breadth })`。
- [ ] Step 4: 运行 routes + breadth 测试确认通过。
- [ ] Step 5: checkpoint 提交（`feat: breadth route + host wiring`）。

### Task 4: settings 管道（breadthEnabled 默认开，四文件贯通）

- 目标：设置键 `breadthEnabled`（boolean，默认 true）贯通 normalize/state/export/import 与服务端白名单。
- 涉及文件：Modify `src/model.mjs`（L94 基础默认、L102–104 normalizeGlobal、L209–216 buildExportPayload、L230 parseImportPayload）；Modify `src/store.mjs`（L343 importAll）；Modify `src/routes.mjs`（L160–169 statePayload 下发 + L263–267 settingsRoute 白名单）；Modify `client/store.mjs`（`setBreadthEnabled`）。
- 接口契约：
  - Consumes: 无。
  - Produces: `global.settings.breadthEnabled`；`statePayload().settings.breadthEnabled`；客户端 `store.setBreadthEnabled(v)`（mutate 模式）。
- 验证范围：`node --test tests/model.test.mjs tests/store.test.mjs tests/routes.test.mjs`。

- [ ] Step 1: 写失败测试（tests/model.test.mjs 追加）
```js
test("breadthEnabled：默认 true、normalizeGlobal 归一、导出导入往返", () => {
  const g = normalizeGlobal({ rev: 1, settings: {} });
  assert.equal(g.settings.breadthEnabled, true);
  const g2 = normalizeGlobal({ rev: 1, settings: { breadthEnabled: false } });
  assert.equal(g2.settings.breadthEnabled, false);
  const payload = buildExportPayload(g2, {});
  assert.equal(payload.settings.breadthEnabled, false);
  const parsed = parseImportPayload(payload);
  assert.equal(parsed.settings.breadthEnabled, false);
});
```
- Run: `node --test tests/model.test.mjs`
- Expected: FAIL（`breadthEnabled` undefined ≠ true）。
- [ ] Step 2: 运行并确认失败；tests/routes.test.mjs 追加往返测试（复用该文件头部 startServer/H 夹具与既有 ADR-0009 settings 往返测试模式）
```js
test("breadthEnabled：默认随 state 透出；settings POST 白名单放行且 /state 下发", async () => {
  const t = await startServer();
  try {
    const s0 = await t.j("/stock-kanban/state");
    assert.equal(s0.status, 200);
    assert.equal(s0.body.settings.breadthEnabled, true);   // 默认开随载荷透出
    const revBefore = s0.body.rev;
    const set = await t.j("/stock-kanban/settings", { method: "POST", headers: H(t.base), body: JSON.stringify({ ifRev: revBefore, breadthEnabled: false }) });
    assert.equal(set.status, 200);
    assert.equal(set.body.settings.breadthEnabled, false); // 白名单放行（修复前 undefined）
    const s1 = await t.j("/stock-kanban/state");
    assert.equal(s1.body.settings.breadthEnabled, false);  // statePayload 下发（修复前 undefined）
  } finally { t.close(); }
});
```
- Run: `node --test tests/routes.test.mjs`
- Expected: FAIL（白名单丢弃 breadthEnabled → set.body.settings.breadthEnabled undefined；statePayload 不下发 → s1 断言 undefined）。
- [ ] Step 3: 实现（按文件逐处改）
  - `src/model.mjs` L94：`settings: { privacyMode: false, trendColorMode: "red-up", breadthEnabled: true }`；
  - `src/model.mjs` normalizeGlobal（L102–104）：`const breadthEnabled = raw.settings?.breadthEnabled !== false;`（缺省即开，仅显式 false 关）；
  - `src/model.mjs` buildExportPayload（L209–216）：settings 加 `breadthEnabled: global.settings.breadthEnabled === true`；
  - `src/model.mjs` parseImportPayload（L230）：settings 加 `breadthEnabled: raw.settings?.breadthEnabled !== false`；
  - `src/store.mjs` importAll（L343）：`settings: { privacyMode: ..., trendColorMode: ..., breadthEnabled: settings?.breadthEnabled !== false }`；
  - `src/routes.mjs` statePayload（L160–169）：settings 加 `breadthEnabled: store.global.settings.breadthEnabled === true`；
  - `src/routes.mjs` settingsRoute 白名单（L263–267 区）：`if (typeof body.breadthEnabled === "boolean") patch.breadthEnabled = body.breadthEnabled;`（与 privacyMode 强转同风格）；
  - `client/store.mjs` 照 `setTrendColorMode` 模式新增：
```js
  const setBreadthEnabled = (breadthEnabled) => mutate((rev) => api.setSettings({ breadthEnabled }, rev));
```
- [ ] Step 4: 运行 model/store/routes 三文件测试确认通过。
- [ ] Step 5: checkpoint 提交（`feat: breadthEnabled settings plumbing`）。

### Task 5: 客户端 breadth 状态与轮询钩子

- 目标：快照加 `breadth` 字段；既有轮询节拍内请求 `/breadth`（门：面板开 + cn 活跃 + 开关开）；失败保留旧值不显示 stale；纯 breadth 变化经 deriveChanged emit（渲染链闭环，Task 6 承接 render）。
- 涉及文件：Modify `client/store.mjs`；Modify `client/api.mjs`。
- 接口契约：
  - Consumes: Task 3 的 `/stock-kanban/breadth` 路由；Task 4 的 `state.settings.breadthEnabled`；`src/sessions.mjs` 的 `isMarketActive`（client/store.mjs 已 import `pollIntervalMs`，同源追加）。
  - Produces: 快照字段 `breadth`（null 或 Task 1 数据形状）；`store.pollBreadth()`；deriveChanged 切片加 `breadth: boolean`。
- 验证范围：`node --test tests/client-store-slices.test.mjs`（追加）与 build。

- [ ] Step 1: 写失败测试（tests/client-store-slices.test.mjs 追加；夹具 `createStorageStub`/`stubFetch` 见该文件头部，state/quotes 桩形状照该文件既有示例复制）
```js
test("pollBreadth：面板开+cn 活跃+开关开才请求", async () => {
  const OPEN_NOW = Date.parse("2026-12-01T10:00:00+08:00");
  const realNow = Date.now;
  Date.now = () => OPEN_NOW;                       // 盘中注入（isMarketActive 读 Date.now）
  try {
    const storage = createStorageStub();
    const restore = stubFetch([
      ["/stock-kanban/state", async () => ({ rev: 1, settings: { privacyMode: false, trendColorMode: "red-up", breadthEnabled: true }, symbols: [], driverKind: "json" })],
      ["/stock-kanban/quotes", async () => ({ rows: {}, providers: [] })],
      ["/stock-kanban/breadth", async () => ({ breadth: { up: 5, down: 6, flat: 7, total: 18, upRatio: 28, date: "2026-12-01", fetchedAt: 1, source: "sina" }, error: null })],
    ]);
    const store = createStore(storage, { onEvent: () => {} });
    await store.refreshState();
    store.openPanel();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(store.getState().breadth.up, 5);
    restore();
  } finally {
    Date.now = realNow;
  }
});

test("pollBreadth：失败保留旧值不显示 stale", async () => {
  const OPEN_NOW = Date.parse("2026-12-01T10:00:00+08:00");
  const realNow = Date.now;
  Date.now = () => OPEN_NOW;
  try {
    const storage = createStorageStub();
    const restore = stubFetch([
      ["/stock-kanban/state", async () => ({ rev: 1, settings: { privacyMode: false, trendColorMode: "red-up", breadthEnabled: true }, symbols: [], driverKind: "json" })],
      ["/stock-kanban/quotes", async () => ({ rows: {}, providers: [] })],
      ["/stock-kanban/breadth", async () => { throw new Error("boom"); }],
    ]);
    const store = createStore(storage, { onEvent: () => {} });
    await store.refreshState();
    store.openPanel();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(store.getState().breadth, null);   // 从未成功过 → null（header 回退原文案）
    restore();
  } finally {
    Date.now = realNow;
  }
});
```
- Run: `node --test tests/client-store-slices.test.mjs`
- Expected: FAIL（`store.openPanel` 后无 breadth 字段）。
- [ ] Step 2: 运行并确认失败。
- [ ] Step 3: 实现
  - `client/api.mjs`（api 对象，L31–36 区，getJSON 相对路径模式）：
```js
  breadth: () => getJSON("/stock-kanban/breadth"),
```
  - `client/store.mjs` import 行追加 `isMarketActive`：`import { pollIntervalMs, isMarketActive } from "../src/sessions.mjs";`
  - 快照初始 `breadth: null`（state 初值处，照 quotes 初值模式）；
  - 新增 breadth 拉取（与 pollQuotes 并列）：
```js
  async function pollBreadth() {
    if (!state.ui.panelOpen) return;
    if (state.business.settings.breadthEnabled === false) return;
    if (!isMarketActive("cn", Date.now())) return;
    try {
      const data = await api.breadth();
      if (data?.breadth) set({ breadth: data.breadth });
    } catch { /* 失败保留旧值，无 stale 标记 */ }
  }
```
  - `armPollTimer` 的定时回调里 `pollQuotes();` 后加 `pollBreadth();`；`restartPolling` 的立即拉取同理；
  - `deriveChanged`（L74–96）：比对加 `const breadthChanged = prev.breadth !== next.breadth;`，null 判定与返回切片均纳入（返回 `{ quotes, business, ui, quoteMetaError, breadth: breadthChanged }`）——纯 breadth 变化必须 emit（否则 header 60s 更新不刷新，评审 P4）。
- [ ] Step 4: 运行确认通过；`npm run build` 产物新鲜。
- [ ] Step 5: checkpoint 提交（`feat: client breadth state + poll hook`）。

### Task 6: header meta 渲染（breadth 行 + 回退 + 着色）

- 目标：面板 header 显示"涨 N · 跌 N · 平 N · 上涨占比 N%"，涨/跌/占比按档位着色，50% 整中性灰；不可用回退 `app.meta`。
- 涉及文件：Modify `client/panel.mjs`（header 渲染分支）；Modify `client/i18n.mjs`（zh+en 键）。
- 接口契约：
  - Consumes: Task 5 的快照 `breadth` 字段与 `business.settings.breadthEnabled/trendColorMode`。
  - Produces: header meta DOM（breadth 可用时三个着色 span + 占比 span）。
- 验证范围：`node --test tests/client-breadth.test.mjs`（新建）+ `npm run build`。

- [ ] Step 1: 写失败测试（Create tests/client-breadth.test.mjs；夹具：createDomHarness + createPanel 照 tests/client-dom.test.mjs L841–862 setupPanel 模式；state 直注 `panel.update(snapshot)`——main.mjs L115 与 tests L532 同款入口；createStorageStub/stubFetch 两小夹具照 tests/client-store-slices.test.mjs 头部内联复制）
```js
import test from "node:test";
import assert from "node:assert/strict";
import { createDomHarness } from "../tests/helpers/dom-harness.mjs";
import { createPanel } from "../client/panel.mjs";
import { createStore } from "../client/store.mjs";
import { setLang } from "../client/i18n.mjs";

// createStorageStub / stubFetch：照 tests/client-store-slices.test.mjs 头部内联复制（两小函数）

function setupBreadthPanel() {
  const h = createDomHarness();
  const host = h.document.createElement("div");
  h.document.body.append(host);
  const shadow = host.attachShadow({ mode: "open" });
  const actions = [];
  const store = {
    closePanel: () => actions.push("closePanel"),
    setCapsuleSymbol: (id) => actions.push(["setCapsuleSymbol", id]),
    setPrivacy: (v) => actions.push(["setPrivacy", v]),
    setShowAdd: (v) => actions.push(["setShowAdd", v]),
    setShowSettings: (v) => actions.push(["setShowSettings", v]),
    pollQuotes: () => actions.push("pollQuotes"),
    setQuotaMerge: (v) => actions.push(["setQuotaMerge", v]),
    setBreadthEnabled: (v) => actions.push(["setBreadthEnabled", v]),
  };
  const stubView = () => ({ el: h.document.createElement("div"), update() {}, dispose() {} });
  const views = { list: stubView(), detail: stubView(), add: stubView(), backup: stubView() };
  const panel = createPanel({ doc: h.document, win: h.window, store, views });
  shadow.append(panel.el);
  const meta = () => panel.el.querySelector(".skc-header-meta");
  return { h, panel, store, meta, actions };
}

test("header：breadth 可用渲染涨跌行，占比按档位着色", () => {
  const { h, panel, meta } = setupBreadthPanel();
  try {
    panel.update({ business: { symbols: [], settings: { breadthEnabled: true, trendColorMode: "red-up" } }, breadth: { up: 10, down: 20, flat: 3, total: 33, upRatio: 30 } });
    const text = meta().textContent;
    assert.ok(text.includes("涨 10") && text.includes("跌 20") && text.includes("平 3") && text.includes("上涨占比 30%"));
    const spans = [...meta().querySelectorAll("span")];
    assert.ok(spans.some((s) => s.className.includes("skc-csp-red") && s.textContent.startsWith("涨")));
    assert.ok(spans.some((s) => s.className.includes("skc-csp-green") && s.textContent.startsWith("跌")));
  } finally { h.cleanup(); }
});

test("header：breadth 不可用回退原计数文案", () => {
  setLang("zh");
  const { h, panel, meta } = setupBreadthPanel();
  try {
    panel.update({ business: { symbols: [{ id: "cn:sh600519" }], settings: { breadthEnabled: true } }, breadth: null });
    assert.ok(meta().textContent.includes("1 个自选"));   // app.meta 回退（zh 字典）
  } finally { h.cleanup(); }
});

test("header：开关关 → 回退原计数文案；占比 50% 整取中性灰", () => {
  setLang("zh");
  const { h, panel, meta } = setupBreadthPanel();
  try {
    panel.update({ business: { symbols: [], settings: { breadthEnabled: false } }, breadth: { up: 10, down: 10, flat: 0, total: 20, upRatio: 50 } });
    assert.ok(meta().textContent.includes("1 个自选") || meta().textContent.includes("0 个自选"));   // 开关关 → 原文案（symbols 空 → "0 个自选"）
    const { h: h2, panel: p2, meta: m2 } = setupBreadthPanel();
    p2.update({ business: { symbols: [], settings: { breadthEnabled: true } }, breadth: { up: 10, down: 10, flat: 0, total: 20, upRatio: 50 } });
    const ratioSpan = [...m2().querySelectorAll("span")].find((s) => s.textContent.includes("50%"));
    assert.ok(ratioSpan && !ratioSpan.className.includes("skc-csp-"));   // 50% 整 → 中性灰（无涨跌类）
    h2.cleanup();
  } finally { h.cleanup(); }
});

test("emit→render 链路：breadth 变化经 deriveChanged emit 并触发 header 重渲染", async () => {
  const OPEN_NOW = Date.parse("2026-12-01T10:00:00+08:00");
  const realNow = Date.now;
  Date.now = () => OPEN_NOW;                       // 盘中注入（isMarketActive 读 Date.now）
  try {
    const { h, panel, meta } = setupBreadthPanel();
    const storage = createStorageStub();
    const restore = stubFetch([
      ["/stock-kanban/state", async () => ({ rev: 1, settings: { privacyMode: false, trendColorMode: "red-up", breadthEnabled: true }, symbols: [], driverKind: "json" })],
      ["/stock-kanban/quotes", async () => ({ rows: {}, providers: [] })],
      ["/stock-kanban/breadth", async () => ({ breadth: { up: 5, down: 6, flat: 7, total: 18, upRatio: 28, date: "2026-12-01", fetchedAt: 1, source: "sina" }, error: null })],
    ]);
    const store = createStore(storage, { onEvent: () => {} });
    const unsub = store.subscribe((s) => panel.update(s));   // main.mjs L142 同款接线
    await store.refreshState();
    store.openPanel();
    await new Promise((r) => setTimeout(r, 20));
    const text = meta().textContent;
    assert.ok(text.includes("涨 5") && text.includes("上涨占比 28%"));   // 双闸门（deriveChanged + structural）闭环
    unsub();
    restore();
    h.cleanup();
  } finally {
    Date.now = realNow;
  }
});
```
- Run: `node --test tests/client-breadth.test.mjs`
- Expected: FAIL（渲染未实现）。
- [ ] Step 2: 运行并确认失败。
- [ ] Step 3: 实现
  - `client/i18n.mjs`：zh 字典追加
```json
  "breadth.up": "涨",
  "breadth.down": "跌",
  "breadth.flat": "平",
  "breadth.ratio": "上涨占比",
  "breadth.enabled": "显示涨跌家数",
  "breadth.enabled.hint": "面板顶栏显示沪深涨跌家数与上涨占比（约 60 秒刷新，闭市定格）"
```
  en 字典同键：`"Up" / "Down" / "Flat" / "Up ratio" / "Show breadth" / "Shows SH/SZ advance-decline counts and up ratio in the panel header (≈60s refresh, frozen after close)"`。
  - `client/panel.mjs` structural 门（L546 附近）：`structural` 判定加 `changed.breadth === true` 分支（纯 breadth 切片也 render，评审 P4）；
  - `client/panel.mjs` header 渲染处（`headerMeta` 现有 `textContent = t("app.meta", ...)` 赋值点）改为分支（`snapshot` 为 createPanel 作用域变量 L32、`business`/`quoteMeta` 为 render 作用域既有解构——评审 P11：不得引用不存在的 `state`）：
```js
    const b = snapshot?.breadth;
    const showBreadth = b && business?.settings?.breadthEnabled !== false;
    headerMeta.replaceChildren();
    if (showBreadth) {
      const mode = business?.settings?.trendColorMode;
      const upCls = mode === "green-up" ? "skc-csp-green" : "skc-csp-red";   // native 按红涨（A股语境）
      const downCls = mode === "green-up" ? "skc-csp-red" : "skc-csp-green";
      const ratioCls = b.upRatio > 50 ? upCls : b.upRatio < 50 ? downCls : "";
      const seg = (cls, key, n) => {
        const sp = doc.createElement("span");
        if (cls) sp.className = cls;
        sp.append(doc.createTextNode(t(key) + " " + n + " · "));
        return sp;
      };
      headerMeta.append(
        seg(upCls, "breadth.up", b.up),
        seg(downCls, "breadth.down", b.down),
        seg("", "breadth.flat", b.flat),
        (() => { const sp = doc.createElement("span"); if (ratioCls) sp.className = ratioCls; sp.textContent = t("breadth.ratio") + " " + b.upRatio + "%"; return sp; })(),
      );
    } else {
      headerMeta.textContent = t("app.meta", { n: business?.symbols?.length ?? 0 });
    }
```
- [ ] Step 4: 运行 client-breadth 测试 + `npm run build` 确认通过、产物含新文案。
- [ ] Step 5: checkpoint 提交（`feat: header breadth line + color semantics`）。

### Task 7: 设置对话框开关

- 目标：设置对话框加"显示涨跌家数"开关（默认开），写入走 `store.setBreadthEnabled`。
- 涉及文件：Modify `client/panel.mjs`（settings dialog，colorsem 组之后）；Modify `client/i18n.mjs`（键已在 Task 6 加）。
- 接口契约：
  - Consumes: Task 4 的 `setBreadthEnabled`；Task 6 的 i18n 键。
  - Produces: 设置行 UI（toggle 按钮）。
- 验证范围：`tests/client-breadth.test.mjs` 追加 + `npm run build`。

- [ ] Step 1: 写失败测试（tests/client-breadth.test.mjs 追加；setupBreadthPanel 夹具见 Task 6 Step 1）
```js
test("设置：开关存在且切换写入 breadthEnabled", () => {
  const { h, panel, store, actions } = setupBreadthPanel();
  try {
    panel.update({ business: { symbols: [], settings: { breadthEnabled: true } }, ui: { showSettings: true } });
    const btn = panel.el.querySelector('[data-action="breadth-toggle"]');
    assert.ok(btn, "开关按钮存在");
    assert.equal(btn.getAttribute("aria-pressed"), "true");   // 默认开
    btn.click();
    assert.ok(actions.some((a) => Array.isArray(a) && a[0] === "setBreadthEnabled" && a[1] === false), "点击写入 breadthEnabled: false");
  } finally { h.cleanup(); }
});
```
- Run: `node --test tests/client-breadth.test.mjs`
- Expected: FAIL（无该控件）。
- [ ] Step 2: 运行并确认失败。
- [ ] Step 3: 实现（panel.mjs settings body，colorsemWrap 之后追加；类名全部复用 styles.mjs 既有设置区类——`skc-setting-notes` L308 容器、`skc-setting-sub` L307 标题、`skc-setting-footnote--weak` L311 提示、`skc-btn` 按钮，无新造类）
```js
  const breadthWrap = doc.createElement("div");
  breadthWrap.className = "skc-setting-notes";
  const breadthTitle = doc.createElement("div");
  breadthTitle.className = "skc-setting-sub";
  breadthTitle.textContent = t("breadth.enabled");
  const breadthHint = doc.createElement("div");
  breadthHint.className = "skc-setting-footnote--weak";
  breadthHint.textContent = t("breadth.enabled.hint");
  const breadthBtn = doc.createElement("button");
  breadthBtn.type = "button";
  breadthBtn.className = "skc-btn";
  breadthBtn.dataset.action = "breadth-toggle";
  breadthBtn.setAttribute("aria-pressed", "true");
  breadthBtn.addEventListener("click", () => store.setBreadthEnabled(snapshot?.business?.settings?.breadthEnabled !== true));   // snapshot 为 createPanel 作用域变量（L32，update() 赋值），settings 对话框构造与 snapshot 同作用域，闭包读当前值（评审 P16）
  breadthWrap.append(breadthTitle, breadthHint, breadthBtn);
  // settingsBody.append(colorsemWrap, breadthWrap, backup...)  —— 按现有 append 序列插入
```
  渲染刷新：settings 打开时的既有刷新路径（patchColorsem 定义 L385、调用点 L557）同步 `breadthBtn.setAttribute("aria-pressed", String(business.settings.breadthEnabled !== false))` 与 `breadthBtn.classList.toggle("skc-toggle-on", business.settings.breadthEnabled !== false)`（skc-toggle-on 为既有强调类，styles.mjs L288）。
- [ ] Step 4: 运行确认通过 + build。
- [ ] Step 5: checkpoint 提交（`feat: breadth toggle in settings dialog`）。

### Task 8: ADR + 验证记录 + 发版

- 目标：沉淀 ADR-0010、写验证记录、版本 bump + 重建产物 + 发版链。
- 涉及文件：Create `docs/adr/0010-breadth-independent-fetcher.md`；Modify `docs/verification.md`；Modify `package.json`；重建 `lib/client.js`。
- 接口契约：
  - Consumes: Task 1–7 全部产物。
  - Produces: ADR-0010（独立采集器/不做 stale/header 替换三项定案 + 降级链实测记录）；verification §12 新节。
- 验证范围：全套 `npm test` + `npm run build` + 产物 diff。

- [ ] Step 1: 写 ADR-0010（定案：独立采集器不入行情链、失败无 stale 回退旧快照、header meta 替换+回退、60s TTL/闭市冻结、新浪 54 页降级与东财风控阈值依据）。
- [ ] Step 2: `docs/verification.md` 末尾追记 §12 新节（命令指针：`npm test` 全绿清单、build 产物 sha 探针用 minify 免疫 ASCII 标记——中文字面量判据用 `grep -cF` 转义定串）。
- [ ] Step 3: 全套验证
  - Run: `npm test`
  - Expected: 全绿（含 i18n parity、mjs-syntax、client-dom 浮动壳契约）。
  - Run: `npm run build`
  - Expected: `lib/client.js` 重建成功（构建脚本自带 `__APP_VERSION__` 注入断言）。
- [ ] Step 4: 发版（AGENTS.md 发版链）：`node scripts/refresh-pools.mjs`（dry-run，预期无实质 diff 跳过）→ package.json minor bump（如 0.3.14 → 0.4.0）→ rebuild → `chore(release): vX.Y.Z` 提交 → 轻量 tag → push → `../01_docs/dsh-intall-know-how/tools/release-monitor.sh`（bash cwd 先 cd 仓库根）。
- [ ] Step 5: 最终提交（`docs: ADR-0010 + verification record + release vX.Y.Z`）。

## 执行纪律

- 开始实现前先批判性复查整份计划；发现缺项、矛盾、命名不一致或验证命令无效，先修计划。
- 按任务顺序执行，不无声跳步、合并步或改变任务目标。
- 每完成一个任务运行该任务定义的验证。
- 遇到阻塞、重复失败或计划与仓库现实不符，立即停下来说明，不猜。
- 当前分支非 main 时直接执行；在 main 上先确认。
- 全部任务完成后运行最终验证并输出修改摘要。
