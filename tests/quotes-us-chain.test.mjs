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
