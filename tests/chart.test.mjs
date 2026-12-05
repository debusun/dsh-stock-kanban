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

test("crypto 图表链序 = OKX → 币安（并入前实际生效序，与 GLOSSARY「加密链」一致）；腾讯、EM 不被问", async () => {
  const tx = provider("tencent", { k: () => ({ candles: [], adjust: null, error: "no-data" }), m: () => ({ ...minute(1) }) });
  const em = provider("eastmoney", { k: () => ({ candles: [], adjust: null, error: "not-found" }) });
  const okx = provider("okx", { k: kline(3), m: minute(5) });
  const bn = provider("binance", { k: kline(9), m: minute(9) });
  const { charts } = service([tx, em, okx, bn]);
  const BTC = { id: "crypto:BTC-USDT", market: "crypto", code: "BTC-USDT" };
  assert.equal((await charts.kline(BTC, "day")).candles.length, 3, "K 线：OKX 供数");
  assert.equal((await charts.minute(BTC)).points.length, 5, "分时：OKX 供数");
  assert.equal(tx.calls.kline + tx.calls.minute + em.calls.kline + em.calls.minute, 0, "腾讯、EM 不服务 crypto：零调用（并入前 CHAINS.crypto 序列即只有 OKX、币安）");
  assert.equal(bn.calls.kline + bn.calls.minute, 0, "已供数不再问下腿");
});

test("未配置图表链序的市场 fail-fast（评审 Q7：order undefined 不得静默回落快照链序）", async () => {
  const { charts } = service([provider("tencent", { k: kline(3) })]);
  await assert.rejects(
    charts.kline({ id: "xx:aapl", market: "xx", code: "aapl" }, "day"),
    /chart-chain-missing/,
    "CHART_CHAINS 缺市场的链序行必须立刻抛错，而非静默走 CHAINS[market] 快照序",
  );
});
