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
 * 标注【行为变化①–④】的用例对应 ADR-0007 补章「暂缓项关闭」的四项行为变化；③ 分两条用例——③·首窗（= Task B1 探针③场景）
 * 与 ③·4xx 归无数据（红证据见 verification §12.75 的评审复演 log 指针）。 */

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

test("【行为变化③·首窗】三腿全灭：diag 齐收三条 provider.fail，errorDetail 末源优先，Yahoo 首窗 30s", async () => {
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

test("【行为变化③·4xx 归无数据】Yahoo 4xx≠429 归 no-data：不记账；errorDetail 保留", async () => {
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
