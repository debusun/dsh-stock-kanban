import test from "node:test";
import assert from "node:assert/strict";
import { createQuoteService } from "../src/quotes.mjs";
import { createChain } from "../src/markets/chain.mjs";
import { resetSecidCacheForTests } from "../src/markets/eastmoney.mjs";

/* 详情路径美股链（2026-11-13，修复详情头报「获取失败 / no-data」）：
   1) 详情路径与卡片批量路径同一条美股链（2026-12-08 起腾讯美股在前）：腾讯美股失败后由东方财富补位，不得落到 Yahoo；
   2) 详情路径与批量路径共用提供方退避：Yahoo 429 后，退避期内详情轮询不得再打上游；
   3) 详情路径成功结果在 TTL 内短缓存，轮询不重复打上游。
   东方财富 secid 探测的传输失败在严格模式下抛错（§12.32），详情路径据此计为失败并进入退避。
   全部 mock 网络。 */

const US_ROW = 'v_usNVDA="200~NVIDIA~NVDA.OQ~166.19~173.73~151.01~747707648~0~0~167.81~700~0~0~0~0~0~0~0~0~167.84~1100~0~0~0~0~0~0~0~0~~2026-11-12 16:00:01~-7.54~-4.34~167.14~148.80~USD~747707648~121212102964~3.10~21.01~~33.92~~10.56~38538.95044~40129.89930~NVIDIA~7.91~243.37~148.80~-400~17.53~0.31~40129.89930~-10.68~-8.49~GP~117.21~83.68~-22.22~-23.50~-23.53~24147000000~23189692783~2.18~17.13~0.52~162.11~~~~~";';
const US = [{ id: "us:NVDA", market: "us", code: "NVDA", quoteCurrency: "USD" }];

function routeFetch(routes) {
  const calls = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    calls.push(u);
    for (const [needle, handler] of routes) {
      if (u.includes(needle)) return handler(u);
    }
    throw new Error("unexpected " + u);
  };
  return calls;
}
const ok = (text) => ({ ok: true, status: 200, arrayBuffer: async () => Buffer.from(text, "utf8"), json: async () => ({}) });
const fail = (status) => ({ ok: false, status, arrayBuffer: async () => Buffer.from(""), json: async () => ({}) });
const emDown = () => { throw new Error("HTTP 502"); };
// 东方财富 NVDA 应答（改序后的降级首腿）：secid 探测（fields=f57）与 ulist 批量两步；数值镜像 US_ROW，时间戳同一瞬间
const EM_T0 = Date.UTC(2026, 10, 12, 21, 0, 1);
const EM_NVDA_ROW = { f2: 166.19, f3: -4.34, f4: -7.54, f5: 747707648, f6: 12121210296, f12: "NVDA", f13: 105, f14: "NVIDIA", f15: 167.14, f16: 148.8, f17: 151.01, f18: 173.73, f124: EM_T0 / 1000 };
const emNVDA = (u) => (u.includes("fields=f57")
  ? { ok: true, status: 200, json: async () => ({ data: { f57: "NVDA" } }) }
  : { ok: true, status: 200, json: async () => ({ data: { diff: [EM_NVDA_ROW] } }) });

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

test("详情路径退避：Yahoo 429 后，退避期内详情轮询不再打上游", async () => {
  const orig = globalThis.fetch;
  try {
    const calls = routeFetch([["eastmoney", emDown], ["gtimg", () => fail(500)], ["yahoo", () => fail(429)]]);
    const svc = createQuoteService({ chain: createChain({ ttlMs: 0 }) });
    const first = await svc.getQuoteFull(US);
    assert.equal(first.get("us:NVDA").status, "error");
    const before = calls.length;
    const second = await svc.getQuoteFull(US);
    assert.equal(second.get("us:NVDA").status, "error");
    assert.equal(calls.length - before, 0, "退避期内任何上游（含东方财富探测）不得再被打");
  } finally {
    globalThis.fetch = orig;
  }
});

test("详情路径成功结果短缓存：TTL 内轮询不重复打上游", async () => {
  const orig = globalThis.fetch;
  try {
    const calls = routeFetch([["eastmoney", emDown], ["gtimg", () => ok(US_ROW)]]);
    const svc = createQuoteService({ chain: createChain({ ttlMs: 10000 }) });
    const a = await svc.getQuoteFull(US);
    assert.equal(a.get("us:NVDA").status, "ok");
    assert.equal(a.get("us:NVDA").source, "tencent-us"); // 首选腿（快照链首位）供数方断言
    const n = calls.length;
    const b = await svc.getQuoteFull(US);
    assert.equal(b.get("us:NVDA").status, "ok");
    assert.equal(calls.length, n, "TTL 内不得重复打上游（含东方财富探测）");
  } finally {
    globalThis.fetch = orig;
  }
});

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
