/**
 * 图表取数服务（K 线 / 分时）：两种取数形态经行情链编排（ADR-0007 补章「暂缓项关闭」）。
 *
 * - 链序：CHART_CHAINS[取数形态][市场]（chain.mjs 单一权威）；提供方对象自带 kline / minute 腿——
 *   补一条图表腿 = 改 CHART_CHAINS 一处 + 对应 markets 模块；
 * - 腿契约（与 eastmoney minute 同形）：返回即应答，error 字段自述——fetch-failed = 传输失败，
 *   no-data / not-found / api-error = 应答但无数据。本模块的 attempt 包装器把 fetch-failed 转为抛错，
 *   交取数闸记账：同提供方同市场的快照腿与图表腿共账（Yahoo 快照腿 429 退避时，分时腿同窗跳过）；
 * - 有效性：K 线 ≥1 根、分时 ≥2 点（§12.35：不足不得伪装成功）——不足交下腿；
 * - 错误映射：全腿传输失败 → fetch-failed + 末腿传输错误；任一腿有应答（含 no-data / 点数不足）→ 无数据类，
 *   保留该应答腿的错误码与 errorDetail（api-error / invalid-code 不吞；runChain 的 answered 规则，§12.35）。
 *   边角：中腿有应答且末腿传输失败（如 Yahoo 429）时结果为 no-data，末腿传输错误只在 diag 的 provider.fail 里；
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
    const order = CHART_CHAINS[kind]?.[symbol.market];
    if (!order) throw new Error("chart-chain-missing: CHART_CHAINS." + kind + "." + symbol.market + "——新市场须先配图表链序，不得静默回落快照链序（评审 Q7）");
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
    const key = kind + ":" + symbol.market + ":" + symbol.code + ":" + period; // market 入键：不同市场的 code 空间不混用（评审 Q7）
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
