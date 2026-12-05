/**
 * Yahoo Finance chart 适配器（美股备源）—— 零依赖，Node fetch。
 *
 * 2026-11-13 新增（多源降级链 us: 东方财富 → Yahoo）：EM push2 在部分网络不可达
 * （本机实测 https/http 均 502，push2his 集群正常）时兜底美股批量快照；顺带补齐美股
 * 行情时间戳（meta.regularMarketTime，此前美股新鲜度只能按拉取时间判定）。
 * 服务快照（批量/详情）与美股分时备源（美股分时链 EM → 雪球 → Yahoo 的末腿；fetchMinuteDetail
 * 2026-12-05 自 us-detail 并入行情链）；K 线不服务。
 * 协议知识（chart v8 无 crumb 直连 + 浏览器 UA/referer、meta 字段口径）参考
 * suifei/dsh-market-lens 的 yahoo.js（MIT，见 NOTICE.md），按本仓行形状重写。
 */

import { nyDate } from "../sessions.mjs";

const CHART_URL = "https://query1.finance.yahoo.com/v8/finance/chart";
const HEADERS = {
  accept: "application/json, text/plain, */*",
  "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  referer: "https://finance.yahoo.com/",
};
const TIMEOUT_MS = 8000;

/** 美股指数代码 → Yahoo 符号（普通 ticker 原样） */
const INDEX_SYMBOL = { DJI: "^DJI", IXIC: "^IXIC", INX: "^GSPC" };

export function handles(market) {
  return market === "us";
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function symbolOf(code) {
  const t = String(code ?? "").toUpperCase();
  return INDEX_SYMBOL[t] ?? t;
}

/** 单标的 chart 元数据（interval=1d&range=1d：只为 meta；range=1d 时 chartPreviousClose 即昨收，见 metaToQuote 注释） */
async function chartMeta(code) {
  const url = CHART_URL + "/" + encodeURIComponent(symbolOf(code)) + "?interval=1d&range=1d&includePrePost=false";
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const json = await res.json();
  const meta = json?.chart?.result?.[0]?.meta;
  if (!meta) {
    // 单标的数据缺失（非提供方故障）：带 code 标记，批量函数据此让位而非整批失败
    const e = new Error("no-chart-meta");
    e.code = "NO_CHART_META";
    throw e;
  }
  return meta;
}

/** meta → 快照行（与 tencent/eastmoney 行同形状；缺字段为 null，绝不补 0） */
function metaToQuote(code, meta) {
  const price = num(meta.regularMarketPrice);
  if (price == null || price <= 0) return null;
  // 涨跌幅口径（2026-11-13 评审轮1修正）：meta.regularMarketChangePercent 直读（当日 vs 昨收），
  // 昨收由 price/(1+pct/100) 反推（腾讯分时 prevClose 同款推导先例）。chartPreviousClose 是
  // range 起点的前收盘、随 range 漂移（实测 range=1mo → 约一个月前收盘）：1mo 下不可当昨收；
  // 现请求固定 range=1d，此时它即昨收（2026-11-13 实测 1d 前收 355.36 与 pct 反推 355.3597 一致），仅供 pct 缺失时的回落分支使用——
  // 该坑自 dsh-market-lens lib/sources/yahoo.js 原样继承（上游同病）；pct 缺失/≤-100 时才回落。
  const pct = num(meta.regularMarketChangePercent);
  let prevClose = null;
  let changePercent = null;
  let changeAmount = null;
  if (pct != null && pct > -100) {
    changePercent = pct;
    prevClose = Math.round((price / (1 + pct / 100)) * 1e4) / 1e4;
    changeAmount = Math.round((price - prevClose) * 1e4) / 1e4;
  } else {
    prevClose = num(meta.chartPreviousClose) ?? num(meta.previousClose);
    changeAmount = prevClose != null ? Math.round((price - prevClose) * 1e4) / 1e4 : null;
    changePercent = prevClose != null && prevClose > 0 ? Math.round(((price - prevClose) / prevClose) * 1e6) / 1e4 : null;
  }
  const ts = num(meta.regularMarketTime);
  return {
    code: String(code),
    name: typeof meta.shortName === "string" && meta.shortName ? meta.shortName : (meta.longName ?? String(code)),
    price,
    prevClose,
    open: num(meta.regularMarketOpen),
    high: num(meta.regularMarketDayHigh),
    low: num(meta.regularMarketDayLow),
    changeAmount,
    changePercent,
    volume: num(meta.regularMarketVolume),
    amount: null,
    quoteTimeMs: ts != null ? ts * 1000 : null,
    quoteTimeText: null,
  };
}

/**
 * 批量快照：逐标的 chart（meta 自包含，无批量端点；美股列表分组下标的一般是个位数，
 * 且本方法只在 EM 整体失败/退避后才被调用）。逐标的独立判错：失败标的缺席结果 Map。
 */
export async function fetchBatchSnapshots(codes) {
  const out = new Map();
  const list = [...new Set((codes ?? []).map((c) => String(c ?? "").trim().toUpperCase()).filter(Boolean))].slice(0, 20);
  for (const code of list) {
    // 2026-11-13 修正：HTTP 429/5xx 与网络错误必须整批抛错，才能触发提供方级退避；
    // 旧实现逐标的吞掉错误，整批返回空 Map，退避永不触发，本机 429 期间每轮轮询都继续打 Yahoo。
    let meta;
    try {
      meta = await chartMeta(code);
    } catch (e) {
      // 仅单标的数据缺失（NO_CHART_META）让位；HTTP 与网络错误是提供方故障，整批抛出以触发退避
      if (e?.code === "NO_CHART_META") continue;
      throw e;
    }
    try {
      const q = metaToQuote(code, meta);
      if (q) out.set(code, q);
    } catch {
      /* 单标的数据畸形：缺席即让位（不影响其余标的） */
    }
  }
  return out;
}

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
