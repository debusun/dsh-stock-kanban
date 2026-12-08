/**
 * 行情链单一权威（ADR-0007）：数据化链表 + 提供方注册 + attempt 注入 runner。
 * 快照链序 CHAINS 与图表链序 CHART_CHAINS（取数形态 → 市场）同为内置链的唯一权威；提供方对象可带 kline / minute 图表腿。
 * 记账（TTL 缓存 / 在途合并 / 失败计数与指数退避）由取数闸执掌（src/fetch-gate.mjs，ADR-0007 补章）——
 * 本模块只管链序、补位与 per-row 语义；chain 对外接口 { runChain, health, now } 不变。
 *
 * - 链知识唯一载体：批量快照、详情单码、直连添加校验、K线/分时备源全部经 runChain（四处消费，另见
 *   docs/plans/2026-11-15-quote-chain-single-authority-implementation-plan.md）；
 * - attempt(provider, codes) → Map<code, value>：抛错 = 传输失败；validate(value) → boolean（必填）：
 *   不过 = 无数据（该码交下源）；supports(provider) → boolean（缺省 handles(market)）；
 * - cell 三态（值语义钉死）：ok（value=供数源原值、error=null）/ no-data（value=末源对该码返回原值、
 *   error=null）/ transport（value=null、error=末次 attempt 错误消息）；补位行 fallbackFrom=首个失败/丢弃源；
 * - 链序解析：内置 providers 表按 CHAINS[market] 数据化链序；注入自定义 providers 表（测试形态）时
 *   按表内排列顺序为链序——链序随提供方集合走，CHAINS 仍为内置链的唯一权威；
 * - 时钟唯一：now 注入单点，消费方经 chain.now() 取时。
 */

import { handles as tencentHandles, fetchBatchSnapshots as tencentBatch, quoteTimeOf as tencentQuoteTime } from "./tencent.mjs";
import { handles as emHandles, fetchBatchSnapshots as emBatch } from "./eastmoney.mjs";
import { handles as yahooHandles, fetchBatchSnapshots as yahooBatch } from "./yahoo.mjs";
import { handles as tencentUsHandles, fetchBatchSnapshots as tencentUsBatch, quoteTimeOf as tencentUsQuoteTime } from "./tencent-us.mjs";
import { handles as okxHandles, fetchBatchSnapshots as okxBatch } from "./okx.mjs";
import { handles as sinaHandles, fetchBatchSnapshots as sinaBatch } from "./sina.mjs";
import { handles as binanceHandles, fetchBatchSnapshots as binanceBatch } from "./binance.mjs";
import { createFetchGate } from "../fetch-gate.mjs";
import { fetchKline as tencentKline, fetchMinuteDetail as tencentMinute } from "./tencent.mjs";
import { fetchKline as emKline, fetchMinuteDetail as emMinute } from "./eastmoney.mjs";
import { fetchKline as okxKline, fetchMinuteDetail as okxMinute } from "./okx.mjs";
import { fetchKline as binanceKline, fetchMinuteDetail as binanceMinute } from "./binance.mjs";
import { fetchKline as tencentUsKline } from "./tencent-us.mjs";
import { fetchMinuteDetail as yahooMinute } from "./yahoo.mjs";
import { fetchMinuteDetail as xueqiuMinute } from "./xueqiu.mjs";

/** 快照链序（顺序即优先级） */
const CHAINS = {
  cn: ["tencent", "eastmoney", "sina"],
  hk: ["tencent", "eastmoney"],
  us: ["tencent-us", "eastmoney", "yahoo"], // 2026-12-08：首选提供方改为腾讯美股（GLOSSARY「美股快照链」「部署地可达性」）——东方财富在部署机上可达性漂移且放行时单请求 ~1.1s，腾讯美股一次批量完整 ~48ms；EM 退为降级首腿。K 线/分时链不动（腾讯 K 线不复权）
  crypto: ["okx", "binance"], // 2026-11-17 ③：crypto 补 binance 备源，终结 OKX 单源（钢人评审）
};

/**
 * 图表链序（取数形态 → 市场 → 提供方名；顺序即优先级）。与 CHAINS 同为内置链的唯一权威——
 * 补一条图表腿 = 改本表一处 + 对应 markets 模块。cn/hk/crypto 六行逐字对齐并入前 runChain 的实际生效序
 * （内置表按 CHAINS[market] 选序、再与 attempt 表求交：crypto 仅 OKX → 币安，与 GLOSSARY「加密链」一致；
 * 旧 attempt 表里的腾讯 / EM 对 crypto 是「表内有、序列里无」的死条目——评审 Q2 纠正，2026-12-05）。
 * 美股两行 = GLOSSARY「美股分时链」（EM trends2 → 雪球 → Yahoo 1 分钟）与「K 线链 EM → 腾讯」。
 */
const CHART_CHAINS = {
  kline: {
    cn: ["tencent", "eastmoney"],
    hk: ["tencent", "eastmoney"],
    us: ["eastmoney", "tencent-us"],
    crypto: ["okx", "binance"],
  },
  minute: {
    cn: ["tencent", "eastmoney"],
    hk: ["tencent", "eastmoney"],
    us: ["eastmoney", "xueqiu", "yahoo"],
    crypto: ["okx", "binance"],
  },
};

/** 提供方表：handles / fetch / quoteTime 服务快照链；可选 kline(code, period, opts) / minute(code, opts) 服务图表链（取数形态，GLOSSARY）。导出供一致性守卫与探针使用 */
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

export { CHAINS, CHART_CHAINS, BUILT_IN_PROVIDERS };

export function createChain({ now = () => Date.now(), diag, ttlMs = 10 * 1000, backoffBaseMs = 30 * 1000, backoffMaxMs = 5 * 60 * 1000, providers = BUILT_IN_PROVIDERS } = {}) {
  const byName = new Map(providers.map((p) => [p.name, p]));
  // 记账唯一权威＝取数闸（src/fetch-gate.mjs，ADR-0007 补章）：TTL 缓存 / 在途合并 / 失败计数与指数退避
  // 原样迁出；本模块只管链序、补位与 per-row 语义，chain 对外接口 { runChain, health, now } 不变。
  const gate = createFetchGate({ now, diag, backoffBaseMs, backoffMaxMs });

  async function runChain(market, ns, codes, attempt, { validate, supports, cache = true, order } = {}) {
    if (typeof validate !== "function") throw new Error("validate-required");
    const sup = supports ?? ((p) => p.handles(market));
    // 链序：显式 order（图表链序表 CHART_CHAINS 由调用方下发）＞ 内置表 CHAINS[market] ＞ 注入表排列
    const orderNames = order ?? (providers === BUILT_IN_PROVIDERS ? (CHAINS[market] ?? []) : null);
    const sequence = orderNames
      ? orderNames.map((n) => byName.get(n)).filter(Boolean)
      : providers.filter((p) => sup(p));

    const out = new Map();
    const firstFail = new Map(); // code → 首个失败/丢弃源（ADR-0007 §fallbackFrom，镜像旧 §12.46 口径）
    const lastDisposition = new Map(); // code → 'transport' | 'no-data'（末源处置）
    const answered = new Map(); // code → 有源应答过（返回该码但 validate 不过，如单点分时）——终态压 transport 为 no-data（§12.35 口径：退化答案不是传输故障）
    const lastValue = new Map(); // code → 末源返回原值（no-data cell 携带）
    const lastErr = new Map(); // code → 末次传输错误消息
    let pending = [...codes];
    for (const code of codes) out.set(code, { ok: false, value: null, quoteTime: null, source: null, fallbackFrom: null, error: null, errorKind: "no-data" });

    for (const provider of sequence) {
      if (!sup(provider)) continue;
      if (pending.length === 0) break;
      let rows = null;
      try {
        rows = await gate.run(
          { provider: provider.name, market, ns, key: ns + "|" + [...pending].sort().join(",") },
          () => attempt(provider, pending),
          { cache, ttlMs },
        ); // 传输失败/退避快速失败 → 剩余码交下源（记账与 provider.fail 诊断在取数闸）
      } catch (e) {
        const msg = String(e?.message ?? e);
        for (const code of pending) {
          if (!firstFail.has(code)) firstFail.set(code, provider.name);
          lastDisposition.set(code, "transport");
          lastErr.set(code, msg);
          lastValue.set(code, null);
        }
        continue; // 整源失败 → 剩余码交下源
      }
      const still = [];
      for (const code of pending) {
        const v = rows.get(code) ?? rows.get(String(code).toUpperCase()) ?? null;
        if (v && validate(v)) {
          out.set(code, {
            ok: true,
            value: v,
            quoteTime: provider.quoteTime ? provider.quoteTime(v) : (v?.quoteTimeMs ?? null),
            source: provider.name,
            fallbackFrom: firstFail.get(code) ?? null,
            error: null,
            errorKind: null,
          });
        } else {
          if (!firstFail.has(code)) firstFail.set(code, provider.name);
          lastDisposition.set(code, "no-data");
          if (v) answered.set(code, true);
          lastValue.set(code, v ?? null);
          still.push(code);
        }
      }
      pending = still;
    }

    for (const code of pending) {
      const kind = answered.get(code) ? "no-data" : (lastDisposition.get(code) === "transport" ? "transport" : "no-data");
      out.set(code, {
        ok: false,
        value: kind === "transport" ? null : (lastValue.get(code) ?? null),
        quoteTime: null,
        source: null,
        fallbackFrom: firstFail.get(code) ?? null,
        error: kind === "transport" ? (lastErr.get(code) ?? null) : null,
        errorKind: kind,
      });
    }
    return out;
  }

  /** 两层契约（§12.49 镜像）：顶层 provider 键恒在（未触达=空对象占位）；market 子键仅触达时出现。 */
  function health() {
    const out = {};
    for (const p of providers) out[p.name] = {};
    const ledger = gate.health(); // 取数闸只出已触达账本；顶层占位按本链 providers 表补齐
    for (const name of Object.keys(ledger)) {
      if (!out[name]) continue;
      Object.assign(out[name], ledger[name]);
    }
    return out;
  }

  return { runChain, health, now: gate.now }; // 时钟唯一：now 经取数闸单点注入
}
