/**
 * 涨跌家数采集器（ADR-0010）：市场级宽度数据，不经行情链编排（无标的维度）。
 * 快路径：东财 push2（f104/f105/f106 一次请求覆盖沪深）；降级：新浪 sh_a+sz_a 分页（每页 100，两节点并行、节点内分页串行带 150ms 间隔）。
 * 60s TTL（仅 cn 开市窗口内计龄），闭市冻结当日快照；任一分页失败整体作废重试。
 * 失败语义（B7）：回退上次成功快照继续显示（error=null，服务旧数据非错误态）；从未成功过 → error 置位。
 *
 * 取数闸（GLOSSARY；ADR-0007 补章 / ADR-0010 修订 v1.2）：两腿各经本采集器自持的一枚取数闸取数——
 * 逐腿记账退避（30s 起 ×2 封顶 300s，成功清零）、在途合并按腿；账本独立于行情链（共用机制、不共享
 * 退避状态：氛围数据的故障不降级核心行情）。两级口径与行情链一致——传输失败才计退避，源有应答但
 * 无数据不计：push2 的 HTTP 非 2xx / 网络异常 / JSON 不可解析 / diff 非数组 → 传输失败；diff 不足两节点
 * 或总数为 0 → 无数据。新浪任一页 HTTP 失败 / 非数组 → 分页序列断裂＝传输失败（整 craw 作废）；全量
 * 取回但总数为 0 → 无数据。诊断走 provider.fail（provider=push2|sina，market=cn，ns=breadth），
 * health() 出两腿账本（与行情链 providers 同构，经 /health 并列透出）。
 */
import { isMarketOpen } from "./sessions.mjs";
import { createFetchGate } from "./fetch-gate.mjs";

const BREADTH_TTL_MS = 60 * 1000;
const PUSH2_URL = "https://push2.eastmoney.com/api/qt/ulist.np/get?ut=fa5fd1943c7b386f172d6893dbbd1&fltt=2&invt=2&fields=f104,f105,f106&secids=1.000001,0.399001";

// —— 交易日推导（东八区）：周末取上一周五；工作日开盘前（<09:30）取上一工作日；其余为当天。
//    法定节假日不建模（与 sessions.mjs §12.33 同口径）：节假日工作日会误标为当天，已知限制。
const CN_DATE_FMT = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" });
const CN_CLOCK_FMT = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Shanghai", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false });

function cnDate(t) { return CN_DATE_FMT.format(t); }

function cnClock(t) {
  const parts = Object.fromEntries(CN_CLOCK_FMT.formatToParts(t).filter((p) => p.type !== "literal").map((p) => [p.type, p.value]));
  return { weekday: parts.weekday, minute: (Number(parts.hour) % 24) * 60 + Number(parts.minute) };
}

function prevTradingDay(t) {
  let tt = t - 24 * 3600 * 1000;
  while (/^(Sat|Sun)$/.test(cnClock(tt).weekday)) tt -= 24 * 3600 * 1000;
  return tt;
}

function tradingDateOf(t) {
  const { weekday, minute } = cnClock(t);
  if (weekday === "Sat" || weekday === "Sun" || minute < 570) return cnDate(prevTradingDay(t));
  return cnDate(t);
}

export function createBreadth({ fetchImpl = fetch, now = () => Date.now(), diag } = {}) {
  let cache = null;   // { data, at }：上次成功快照——TTL 与交易日冻结的依据在本层，闸侧不缓存（cache=false）
  const gate = createFetchGate({ now, diag });   // 独立账本：与行情链共用取数闸机制，不共享退避状态

  /** 快路径：push2。传输失败抛错（计退避）；有应答但无数据 → null（不计退避，交新浪） */
  async function fetchPush2() {
    const res = await fetchImpl(PUSH2_URL, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error(`push2 HTTP ${res.status}`);
    const payload = await res.json();
    const rows = payload?.data?.diff;
    if (!Array.isArray(rows)) throw new Error("push2 malformed");   // 应答非预期形态＝不可解析（计退避：持续回垃圾时不至于每拍重打）
    if (rows.length < 2) return null;                               // 沪深两节点缺一：半市场数据不可用，按无数据交下腿
    const up = rows.reduce((a, r) => a + Number(r.f104 ?? 0), 0);
    const down = rows.reduce((a, r) => a + Number(r.f105 ?? 0), 0);
    const flat = rows.reduce((a, r) => a + Number(r.f106 ?? 0), 0);
    if (up + down + flat <= 0) return null;
    return { up, down, flat };
  }

  /** 降级：新浪分页聚合。任一页 HTTP 失败 / 非数组 → 抛错（分页序列断裂＝传输失败，整 craw 作废、计退避）；全量取回但总数为 0 → null */
  async function fetchSina() {
    const SINA_BASE = "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/Market_Center.getHQNodeData";
    const NODES = ["sh_a", "sz_a"];
    const PAGE_SIZE = 100;
    const results = await Promise.all(NODES.map(async (node) => {
      const pages = [];
      let page = 1;
      while (true) {
        const url = `${SINA_BASE}?page=${page}&num=${PAGE_SIZE}&sort=changepercent&asc=0&node=${node}`;
        const res = await fetchImpl(url, { headers: { referer: "https://finance.sina.com.cn", accept: "application/json" }, signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error(`sina ${node} HTTP ${res.status}`);
        const arr = await res.json();
        if (!Array.isArray(arr)) throw new Error(`sina ${node} malformed`);
        pages.push(arr);
        if (arr.length < PAGE_SIZE) break;
        page += 1;
        await new Promise((r) => setTimeout(r, 150));   // 页间礼貌间隔
      }
      return pages;
    }));
    let up = 0, down = 0, flat = 0;
    for (const pages of results) for (const arr of pages) for (const s of arr) {
      const p = Number(s.changepercent);
      if (p > 0) up++; else if (p < 0) down++; else flat++;
    }
    const total = up + down + flat;
    if (total <= 0) return null;
    return { up, down, flat };
  }

  const LEGS = [
    { name: "push2", account: { provider: "push2", market: "cn", ns: "breadth", key: "breadth" }, fetch: fetchPush2 },
    { name: "sina", account: { provider: "sina", market: "cn", ns: "breadth", key: "breadth" }, fetch: fetchSina },
  ];

  /** 两腿依次经取数闸：有数据即返；传输失败 / 退避跳过 / 无数据 → 交下腿。全腿未果 → failed=末腿错误 */
  async function collect() {
    let last = null;
    for (const leg of LEGS) {
      try {
        const r = await gate.run(leg.account, leg.fetch, { cache: false });
        if (r) return { data: r, source: leg.name };
        last = new Error(leg.name + " no-data");
      } catch (e) {
        last = e;
      }
    }
    return { failed: last };
  }

  async function get() {
    const t = now();
    const sessionOpen = isMarketOpen("cn", t);
    if (cache) {
      if (sessionOpen) {
        if (t - cache.at < BREADTH_TTL_MS) return { breadth: cache.data, error: null };   // 开市 TTL 内
      } else if (cache.data.date === tradingDateOf(t)) {
        return { breadth: cache.data, error: null };       // 闭市且快照属当前交易日 → 冻结（周末/盘前同样命中）
      }
      // 其余（开市 TTL 满龄 / 闭市跨交易日）→ 取数：闭市补取一次即冻结
    }
    // 在途合并由取数闸按腿提供（多客户端/多 tick 一轮上游）；退避窗内的腿直接跳过
    const r = await collect();
    if (r.data) return settle(r.data, r.source);
    // 有旧快照 → 回退且无 error；无缓存 → error 置位（退避记账与 provider.fail 诊断已在取数闸）
    return { breadth: cache?.data ?? null, error: cache ? null : String(r.failed?.message ?? r.failed ?? "all sources failed") };
  }

  /** 取数成功结算：清账在闸（成功即清零），本层只写快照（date 取数据交易日——日期线索真实性的前提） */
  function settle(r, source) {
    const total = r.up + r.down + r.flat;
    const data = {
      up: r.up, down: r.down, flat: r.flat, total,
      upRatio: Math.round((r.up / total) * 100),
      date: tradingDateOf(now()),
      fetchedAt: now(),
      source,
    };
    cache = { data, at: now() };
    return { breadth: data, error: null };
  }

  /** 两腿账本（取数闸两层契约：provider → market → { failures, backoffRemainMs, ... }），经 /health 并列透出 */
  const health = () => gate.health();

  return { get, health };
}
