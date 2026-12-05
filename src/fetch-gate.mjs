/**
 * 取数闸（GLOSSARY「取数闸 / Fetch Gate」，ADR-0007 补章）：单提供方取数的统一入口。
 *
 * 职责（原 chain.mjs 内部 gate 原样迁出，语义逐字保留）：
 *   - 记账按 (提供方, 市场)：失败计数、指数退避（30s 起逐次翻倍、300s 封顶，真实成功清零）；
 *   - 在途合并：同 (提供方, 市场, key) 的并发取数只发一轮上游（cache=false 时同样生效）；
 *   - 可选 TTL 缓存：cache=true 时成功应答按 key 缓存 ttlMs；退避窗内有缓存回陈旧值；
 *   - 退避窗口内无缓存 → 抛 backoff-<提供方>（快速失败不计 failures、不发 diag）。
 *
 * 接口：createFetchGate({ now, diag, backoffBaseMs, backoffMaxMs }) → { run, health, now }
 *   run(account, attempt, { cache, ttlMs })：account = { provider, market, ns, key }；
 *   attempt() 抛错 = 传输失败（记账）；返回值原样透传——无数据判定留给调用方的 validate，
 *   有应答但无数据不计退避（与 runChain 的两级口径一致）。
 *   diag：传输失败发 provider.fail { provider, market, ns, error, failures, backoffMs }。
 *
 * 消费者：行情链（chain.mjs，与 runChain 同实例）；涨跌家数采集器（breadth.mjs，独立账本——
 * ADR-0010 修订 v1.2：共用机制、不共享退避状态）；图表腿（K 线 / 分时，chart.mjs）与快照腿同账（ADR-0007 补章「暂缓项关闭」）。
 * 时钟唯一：now 注入单点，消费方经 fetchGate.now() 取时。
 */

export function createFetchGate({ now = () => Date.now(), diag, backoffBaseMs = 30 * 1000, backoffMaxMs = 5 * 60 * 1000 } = {}) {
  /** (提供方, 市场) → 记账三件套：TTL 缓存 + 在途合并 + 失败计数/指数退避（成功即清零）。 */
  const state = new Map();
  function stateOf(account) {
    const key = account.provider + "|" + account.market;
    let s = state.get(key);
    if (!s) {
      s = { cache: new Map(), inFlight: new Map(), failures: 0, backoffUntil: 0, lastOkAt: null, lastErrorAt: null, lastError: null };
      state.set(key, s);
    }
    return s;
  }
  function backoffMs(s) {
    return s.failures === 0 ? 0 : Math.min(backoffBaseMs * 2 ** (s.failures - 1), backoffMaxMs);
  }

  async function run(account, attempt, { cache = true, ttlMs = 10 * 1000 } = {}) {
    const s = stateOf(account);
    const key = account.key;
    const t = now();
    const cached = cache ? s.cache.get(key) : null;
    if (cached && t - cached.at < ttlMs) return cached.rows;
    if (t < s.backoffUntil) {
      if (cached) return cached.rows;
      throw new Error("backoff-" + account.provider);
    }
    const inflight = s.inFlight.get(key);
    if (inflight) return inflight;
    const p = (async () => {
      try {
        const rows = await attempt();
        s.failures = 0;
        s.backoffUntil = 0;
        s.lastOkAt = now();
        if (cache) s.cache.set(key, { at: now(), rows }); // cache=false：旧行为零缓存，退化答案不冻住后续轮询
        return rows;
      } catch (e) {
        s.failures += 1;
        const b = backoffMs(s);
        s.backoffUntil = now() + b;
        s.lastErrorAt = now();
        s.lastError = String(e?.message ?? e).slice(0, 120);
        try {
          diag?.({ ev: "provider.fail", provider: account.provider, market: account.market, ns: account.ns, error: s.lastError, failures: s.failures, backoffMs: b });
        } catch {
          /* 诊断不得影响行情 */
        }
        throw e;
      } finally {
        s.inFlight.delete(key);
      }
    })();
    s.inFlight.set(key, p);
    return p;
  }

  /** 已触达账本：{ [提供方]: { [市场]: { failures, backoffRemainMs, lastOkAt, lastErrorAt, lastError } } }——顶层占位由消费者按其 providers 表补（chain.health）。 */
  function health() {
    const out = {};
    const t = now();
    for (const [key, s] of state) {
      const sep = key.indexOf("|");
      const provider = key.slice(0, sep);
      const market = key.slice(sep + 1);
      if (!out[provider]) out[provider] = {};
      out[provider][market] = { failures: s.failures, backoffRemainMs: Math.max(0, s.backoffUntil - t), lastOkAt: s.lastOkAt, lastErrorAt: s.lastErrorAt, lastError: s.lastError };
    }
    return out;
  }

  return { run, health, now };
}
