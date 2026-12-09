/**
 * 腾讯美股（2026-11-13 新增；2026-12-08 起为美股快照链首选提供方）：美股快照链 腾讯美股 → 东方财富 → Yahoo；
 * K 线链仍为备源（EM 前，腾讯 K 线不复权）；分时不服务。
 *
 * 2026-11-13 实测：qt.gtimg.cn/q=usAAPL,usNVDA 一次批量返回完整报价，字段与 A 股同序
 * （3 现价 4 昨收 5 今开 33 高 34 低 31 涨跌额 32 涨跌% 36 量 37 额），美股行情时间为美东本地时间
 * （字段 30，形如 "2026-11-12 16:00:01"）。换算须走 America/New_York（EST/EDT 随时段变化）。
 * 腾讯不提供美股分时的完整数据（minute/query 对 usAAPL 只回最新 1 个点，2026-11-16 盘中复核定谳）；
 * 本适配器服务快照与美股 K 线备源（fqkline + 交易所后缀逐个探测；fetchKline 2026-12-05 自 us-detail 并入行情链）；分时不服务。
 */

import { indexOfCode } from "../identity.mjs";

const BATCH_HOST = "https://qt.gtimg.cn";
const TIMEOUT_MS = 8000;

export function handles(market) {
  return market === "us";
}

const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

/** 美东本地时间文本 "YYYY-MM-DD HH:mm:ss" → epoch ms；无法解析返回 null */
export function usQuoteTimeOf(text) {
  if (typeof text !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(text.trim());
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  // 以 UTC 构造同一墙钟时刻，再用 America/New_York 的实际偏移回推（处理 EST/EDT）
  const wall = Date.UTC(y, mo - 1, d, h, mi, s);
  const offsetOf = (t) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date(t));
    const get = (type) => Number(parts.find((p) => p.type === type).value);
    const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
    return asUtc - t;
  };
  const off1 = offsetOf(wall);
  const guess = wall - off1;
  const off2 = offsetOf(guess);
  const ms = wall - off2;
  return Number.isFinite(ms) ? ms : null;
}

/** 解析批量快照文本 → Map(code → quote)。字段口径见文件头注释。 */
export function parseUsSnapshot(text) {
  const out = new Map();
  if (typeof text !== "string") return out;
  for (const chunk of text.split(";")) {
    const m = /v_us([A-Za-z0-9.]+)=\s*"([^"]*)"/.exec(chunk);
    if (!m) continue;
    const f = m[2].split("~");
    if (f.length < 35) continue;
    const price = num(f[3]);
    if (price == null || price <= 0) continue;
    const ticker = String(f[2] ?? "").split(".")[0].toUpperCase() || m[1].toUpperCase();
    out.set(ticker, {
      code: ticker,
      name: String(f[1] ?? "").trim(),
      price,
      prevClose: num(f[4]),
      open: num(f[5]),
      high: num(f[33]),
      low: num(f[34]),
      changeAmount: num(f[31]),
      changePercent: num(f[32]),
      volume: num(f[36]),
      amount: num(f[37]), // 美股 f36/f37 均为原生单位（股 / 美元），不套 A 股的万元 ×10⁴（2026-12-08 盘中探针定谳，偏大 10⁴）
      quoteTimeText: typeof f[30] === "string" && f[30] !== "" ? f[30] : null,
    });
  }
  return out;
}

/** 腾讯美股行的时间戳（epoch ms）；无则 null */
export function quoteTimeOf(quote) {
  return usQuoteTimeOf(quote?.quoteTimeText);
}

/**
 * 批量快照：一次 HTTP 请求覆盖全部美股代码。HTTP 失败或网络错误整批抛错（交由提供方级退避）；
 * 单个代码未出现在响应中的，缺席结果 Map（链内交下一源）。
 */
export async function fetchBatchSnapshots(codes) {
  const list = [...new Set((codes ?? []).map((c) => String(c ?? "").trim().toUpperCase()).filter(Boolean))].slice(0, 60);
  if (list.length === 0) return new Map();
  const url = BATCH_HOST + "/q=" + list.map((c) => "us" + c).join(",");
  const res = await fetch(url, { headers: { accept: "text/plain,*/*" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  let text;
  try {
    text = new TextDecoder("gbk").decode(buf);
  } catch {
    text = buf.toString("utf8");
  }
  return parseUsSnapshot(text);
}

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
