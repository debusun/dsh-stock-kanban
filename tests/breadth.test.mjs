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

test("闭市补取：周六无快照首查取数（date=周五终值），随后冻结", async () => {
  let t = SAT_NOW, calls = 0;
  const fetchImpl = async () => { calls++; return new Response(PUSH2_BODY, { status: 200 }); };
  const b = createBreadth({ fetchImpl, now: () => t });
  const first = await b.get();
  assert.equal(calls, 1);                       // 闭市无当日快照 → 补取一次
  assert.equal(first.breadth.date, "2026-12-04"); // 周六 → 数据交易日=周五
  t += 2 * 3600 * 1000;                         // 周六稍晚
  await b.get();
  assert.equal(calls, 1);                       // 交易日快照在 → 冻结不重发
});

test("跨日冻结：周日数据交易日仍为周五，不重发", async () => {
  let t = SAT_NOW, calls = 0;
  const fetchImpl = async () => { calls++; return new Response(PUSH2_BODY, { status: 200 }); };
  const b = createBreadth({ fetchImpl, now: () => t });
  await b.get();                                // 周六取数 → date=周五
  t = Date.parse("2026-12-06T10:00:00+08:00");  // 周日
  await b.get();
  assert.equal(calls, 1);                       // 交易日(周五)未变 → 整个周末只取一次
});

test("开盘前补取：周二 08:00 视为周一交易日；开市满龄翻新为周二", async () => {
  let t = Date.parse("2026-12-01T08:00:00+08:00"), calls = 0;
  const fetchImpl = async () => { calls++; return new Response(PUSH2_BODY, { status: 200 }); };
  const b = createBreadth({ fetchImpl, now: () => t });
  const first = await b.get();
  assert.equal(first.breadth.date, "2026-11-30"); // 周二 <09:30 → 上一工作日周一
  await b.get();
  assert.equal(calls, 1);                         // 盘前冻结（交易日=周一未变）
  t = Date.parse("2026-12-01T10:30:00+08:00");    // 开市且 TTL 满龄
  const live = await b.get();
  assert.equal(calls, 2);
  assert.equal(live.breadth.date, "2026-12-01");  // 翻新为周二
});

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

test("并发合并：同刻两次 get 只发一轮上游", async () => {
  let calls = 0;
  const fetchImpl = async (url) => {
    calls++;
    if (url.includes("push2")) return new Response("boom", { status: 502 });
    const node = /node=(sh_a|sz_a)/.exec(url)?.[1];
    const page = Number(/page=(\d+)/.exec(url)?.[1] ?? 1);
    if (node === "sh_a" && page > 3) return new Response("[]", { status: 200 });
    if (node === "sz_a" && page > 2) return new Response("[]", { status: 200 });
    return new Response(SINA_PAGE(pageSh(0, 100)), { status: 200 });
  };
  const b = createBreadth({ fetchImpl, now: () => OPEN_NOW });
  const [r1, r2] = await Promise.all([b.get(), b.get()]);
  assert.equal(r1.breadth.source, "sina");
  assert.equal(r2.breadth.source, "sina");
  assert.equal(calls, 8);   // 一轮上游：push2×1 + sh_a×(3 数据+1 哨兵) + sz_a×(2 数据+1 哨兵)；无在途合并会是 16
});
