/**
 * 涨跌家数采集器（ADR-0010）：独立于行情链（ADR-0007 链之外）的市场级宽度数据。
 * 快路径：东财 push2（f104/f105/f106 一次请求覆盖沪深）；降级：新浪 sh_a+sz_a 分页（每页 100，两节点并行、节点内分页串行带 150ms 间隔）。
 * 60s TTL（仅 cn 开市窗口内计龄），闭市冻结当日快照；独立退避（30s 起 ×2 封顶 300s）；任一分页失败整体作废重试。
 * 失败语义（B7）：回退上次成功快照继续显示（error=null，服务旧数据非错误态）；从未成功过 → error 置位。
 */
import { isMarketOpen } from "./sessions.mjs";

const BREADTH_TTL_MS = 60 * 1000;
const BACKOFF_BASE_MS = 30 * 1000;
const BACKOFF_MAX_MS = 300 * 1000;
const PUSH2_URL = "https://push2.eastmoney.com/api/qt/ulist.np/get?ut=fa5fd1943c7b386f172d6893dbbd1&fltt=2&invt=2&fields=f104,f105,f106&secids=1.000001,0.399001";

export function createBreadth({ fetchImpl = fetch, now = () => Date.now(), diag } = {}) {
  let cache = null;            // { data, at }
  let failures = 0;
  let backoffUntil = 0;

  function backoffMs() {
    return failures === 0 ? 0 : Math.min(BACKOFF_BASE_MS * 2 ** (failures - 1), BACKOFF_MAX_MS);
  }

  async function fetchPush2() {
    const res = await fetchImpl(PUSH2_URL, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error(`push2 HTTP ${res.status}`);
    const payload = await res.json();
    const rows = payload?.data?.diff;
    if (!Array.isArray(rows) || rows.length < 2) throw new Error("push2 malformed");
    const up = rows.reduce((a, r) => a + Number(r.f104 ?? 0), 0);
    const down = rows.reduce((a, r) => a + Number(r.f105 ?? 0), 0);
    const flat = rows.reduce((a, r) => a + Number(r.f106 ?? 0), 0);
    if ((up + down + flat) <= 0) throw new Error("push2 empty");
    return { up, down, flat };
  }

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
    if (total <= 0) throw new Error("sina empty");
    return { up, down, flat };
  }

  async function get() {
    const t = now();
    const sessionOpen = isMarketOpen("cn", t);
    if (cache && (!sessionOpen || t - cache.at < BREADTH_TTL_MS)) {
      return { breadth: cache.data, error: null };       // 闭市冻结 / TTL 内
    }
    if (!sessionOpen) return { breadth: cache?.data ?? null, error: null };   // 闭市且无缓存：不取数
    if (t < backoffUntil) {
      return { breadth: cache?.data ?? null, error: cache ? null : "backoff-breadth" };
    }
    const attempt = (async () => {
      try {
        const { up, down, flat } = await fetchPush2();
        return { up, down, flat, source: "push2" };
      } catch (e) {
        const { up, down, flat } = await fetchSina();
        return { up, down, flat, source: "sina" };
      }
    })();
    try {
      const r = await attempt;
      failures = 0;
      backoffUntil = 0;
      const total = r.up + r.down + r.flat;
      const data = {
        up: r.up, down: r.down, flat: r.flat, total,
        upRatio: Math.round((r.up / total) * 100),
        date: new Date(t).toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" }),
        fetchedAt: t,
        source: r.source,
      };
      cache = { data, at: now() };
      return { breadth: data, error: null };
    } catch (e) {
      failures += 1;
      backoffUntil = now() + backoffMs();
      try { diag?.({ ev: "breadth.fail", error: String(e?.message ?? e).slice(0, 120), failures }); } catch { /* 诊断不影响业务 */ }
      return { breadth: cache?.data ?? null, error: cache ? null : String(e?.message ?? e) };   // 有旧快照→回退且无 error；无缓存→error 置位
    }
  }

  function health() {
    return { failures, backoffRemainMs: Math.max(0, backoffUntil - now()) };
  }

  return { get, health };
}
