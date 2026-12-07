#!/usr/bin/env node
// 活体轮询拍探针（2026-12-07 转正；源自 §12.78 的一次性探针）：在活宿主页内观测「面板打开期间，
// 行情轮询的每一拍是否触发了 chrome 重建」——切片 / 门控类改动（ADR-0004 追记）的现场取证工具。
//
// 观测面（均在浮动壳 shadow root 内；页内探针源码见 PAGE_INSTALL / PAGE_READ，由 tests/cdp-poll-probe.test.mjs 在 jsdom 内钉）：
//   - picker <select> 的 childList 变更，按「批」计：一次 render() = 一个 MutationObserver 回调批次；
//     批内记录数（replaceChildren + 各市场分组 append）随自选分布变化，不作判读依据
//   - header meta 的 childList / characterData 变更；option 节点跨拍身份
//   - 页内 fetch 记录：/stock-kanban/quotes 是节拍钟，/stock-kanban/breadth 记响应内容（剔 fetchedAt）与去重数
//   - 页面错误条（.skc-error-global）文本——探针完整性信号（见「自伤实录」）
//
// 前置：headless Chrome 已起（CDP 9223，带登录态 profile），启动纪律同 scripts/cdp-shot.mjs 头注：
//   bash ~/workspace/.tools/bsk/start-headless-chrome.sh   # 一律 run_in_background 起跑
// 用法：
//   node scripts/cdp-poll-probe.mjs status                                   # 挂载 / 面板 / 当前 Tab / 页面 bundle 指纹 vs 本地产物
//   node scripts/cdp-poll-probe.mjs reload                                   # 硬刷新（ignoreCache）→ 等 mount → 指纹硬比对（热部署生效判据）
//   node scripts/cdp-poll-probe.mjs probe [label] [minTicks] [maxWaitMs] [--out <json>]
//         开面板（键盘 Enter，与 cdp-shot 同契约）→ 页内装探针 → 等 /quotes 调用 ≥ minTicks 或超时 → 读数并卸载
//         缺省 label=run、minTicks=3、maxWaitMs=200000。节拍 15s / 30s / 60s 随开休市变化：60s 节拍下 3 拍约 3 分钟，长跑请后台起。
//         probe 不主动刷新：被测的是页面当前在跑的产物（以读数 bundleSha 为准）；要干净起点先跑 reload。
// 退出码：0 读数有效（verdict = STABLE 或 REBUILT）；1 基建（CDP 不可达 / 无 DSH tab / 胶囊未挂载）；
//         2 页内探针装不上（面板结构不符：select / header 缺失，或面板打不开）；3 读数无效或未凑满拍（verdict = INVALID，勿引用）；
//         5 reload 后页面 bundle ≠ 本地产物。
// 判读（judgeReading）：
//   INVALID  一拍都没等到 / 页面错误条非空 / breadth 有调用却无响应内容——探针自身可疑，先查再信
//   REBUILT  有效读数中 picker 批次 > 0，或 option 身份不保，或 header 有变更
//   STABLE   有效读数中三者皆无
//   breadthContentChanged=true（去重数 > 1）时的重建属合法（内容真变才投递，ADR-0004 追记）——取干净信号请在闭市时段跑。
//   红转绿用法：修复前跑一次取 REBUILT，修复后同参数复跑取 STABLE，两侧 breadth 去重数应一致（同内容才有可比性）。
// 纪律：重活（build / 全量 npm test / ci-parity）前 chrome 进程数必须为 0；用完 scripts/cdp-shot.mjs --down。
// 自伤实录（§12.78，2026-12-07）：页内包装 fetch 时以对象方法裸调原生函数 → Illegal invocation → 该页内插件
//   行情请求全败、header 显示「行情服务异常」，首轮读数作废。包装层必须 Reflect.apply(orig, window, args)；
//   tests 以 this === window 钉死；判别信号 = breadthBodiesRecorded 为 0 或错误条非空。
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const CDP_HTTP = "http://127.0.0.1:9223";
const BUNDLE_FILE = new URL("../lib/client.js", import.meta.url);

/** 本地产物指纹：lib/client.js 内指纹表项（与 cdp-shot 同口径）。不用正则——避开文件工具的显示层转义陷阱。 */
export function localBundleSha(text) {
  const key = '"dsh-stock-kanban"]';
  const i = text.indexOf(key);
  if (i < 0) return null;
  const rest = text.slice(i + key.length);
  const q1 = rest.indexOf('"');
  const q2 = rest.indexOf('"', q1 + 1);
  if (q1 < 0 || q2 < 0) return null;
  const value = rest.slice(q1 + 1, q2);
  return /^[0-9a-f]{12}$/.test(value) ? value : null;
}

/**
 * 判读：读数是否可信（INVALID）、chrome 是否被重建（REBUILT / STABLE）。
 * breadthContentChanged 只作提示：闭市时 breadth 冻结，去重数应为 1；盘中内容真变引发的重建属合法。
 */
export function judgeReading(r) {
  if (!r || typeof r !== "object") return { verdict: "INVALID", reasons: ["no-reading"] };
  const reasons = [];
  const quotesCalls = r.quotesCallTimesMs?.length ?? 0;
  const breadthCalls = r.breadthCallTimesMs?.length ?? 0;
  if (quotesCalls === 0) reasons.push("no-tick-observed");
  if ((r.errorBar ?? "") !== "") reasons.push("page-error-bar: " + String(r.errorBar).slice(0, 60));
  if (breadthCalls > 0 && (r.breadthBodiesRecorded ?? 0) === 0) reasons.push("breadth-body-missing"); // 包装层自伤信号（§12.78）
  if (reasons.length > 0) return { verdict: "INVALID", reasons };
  const rebuilt = (r.selectRebuildBatches ?? 0) > 0 || r.optionIdentityPreserved !== true || (r.headerMutations ?? 0) > 0;
  return { verdict: rebuilt ? "REBUILT" : "STABLE", reasons: [], breadthContentChanged: (r.distinctBreadthBodies ?? 0) > 1 };
}

/* ------------------------------------------------ 页内探针源码（在宿主页全局作用域内求值；零反斜杠） ------------------------------------------------ */

export const PAGE_STATUS = `(() => {
  const host = document.querySelector('[data-dsh-stock-kanban-float]');
  if (!host || !host.shadowRoot) return { mounted: false };
  const root = host.shadowRoot;
  const panel = root.querySelector('.skc-panel');
  const errEl = root.querySelector('.skc-error-global');
  const tabEl = root.querySelector('.skc-tab-active');
  const shaTable = window.__DSH_PLUGIN_BUNDLE_SHA__;
  return {
    mounted: true,
    capsule: !!root.querySelector('.skc-capsule'),
    panelHidden: panel ? panel.hidden : null,
    surface: panel ? panel.dataset.surface : null,
    activeTab: tabEl ? tabEl.textContent : null,
    errorBar: errEl ? errEl.textContent : '',
    bundleSha: shaTable ? (shaTable['dsh-stock-kanban'] || null) : null,
    probeInstalled: !!window.__skcProbe,
    href: location.href,
  };
})()`;

/** 开面板：键盘 Enter（capsule keydown handler，与 cdp-shot、client-dom 测试同契约）；两次未开视为开不了。 */
export const PAGE_OPEN_PANEL = `async () => {
  const attempt = async () => {
    const host = document.querySelector('[data-dsh-stock-kanban-float]');
    const capsule = host && host.shadowRoot ? host.shadowRoot.querySelector('.skc-capsule') : null;
    if (!capsule) return { mounted: false, hidden: true };
    capsule.focus();
    capsule.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, composed: true }));
    await new Promise((r) => setTimeout(r, 1100));
    const panel = host.shadowRoot.querySelector('.skc-panel');
    return { mounted: true, hidden: panel.hidden };
  };
  let r = await attempt();
  if (!(r.mounted && !r.hidden)) r = await attempt();
  return r;
}`;

export const PAGE_INSTALL = `(() => {
  const host = document.querySelector('[data-dsh-stock-kanban-float]');
  const root = host ? host.shadowRoot : null;
  const panel = root ? root.querySelector('.skc-panel') : null;
  const sel = root ? root.querySelector('select.skc-select') : null;
  const meta = root ? root.querySelector('.skc-header-meta') : null;
  if (!panel || !sel || !meta) return { ok: false, panel: !!panel, sel: !!sel, meta: !!meta };
  if (typeof window.fetch !== 'function') return { ok: false, panel: true, sel: true, meta: true, fetch: false };
  const P = window.__skcProbe = { t0: Date.now(), fetches: [], breadthBodies: [], selectBatches: 0, selectRecords: 0, rebuildTimes: [], headerMut: 0, errors: [] };
  P.opt0 = Array.from(sel.options);
  P.mo = new MutationObserver((recs) => {
    let n = 0;
    for (const r of recs) if (r.type === 'childList') n += 1;
    if (n > 0) { P.selectBatches += 1; P.selectRecords += n; P.rebuildTimes.push(Date.now() - P.t0); }
  });
  P.mo.observe(sel, { childList: true });
  P.mo2 = new MutationObserver((recs) => { P.headerMut += recs.length; });
  P.mo2.observe(meta, { childList: true, characterData: true, subtree: true });
  P.origFetch = window.fetch;
  window.fetch = async (...a) => {
    const raw = a[0] && a[0].url ? a[0].url : String(a[0]);
    const cut = raw.indexOf('?');
    const path = cut >= 0 ? raw.slice(0, cut) : raw;
    P.fetches.push({ t: Date.now() - P.t0, path });
    // 原生 fetch 要求 this === Window：裸调抛 Illegal invocation（§12.78 探针自伤实录）；tests 以 this === window 钉死
    const res = await Reflect.apply(P.origFetch, window, a);
    if (path === '/stock-kanban/breadth') {
      try {
        const j = await res.clone().json();
        const c = j && j.breadth ? Object.assign({}, j.breadth) : null;
        if (c) delete c.fetchedAt;
        P.breadthBodies.push(c ? JSON.stringify(c) : 'NO_BREADTH');
      } catch (e) {
        P.breadthBodies.push('ERR:' + String(e).slice(0, 80));
      }
    }
    return res;
  };
  P.onErr = (e) => P.errors.push(String(e.message).slice(0, 120));
  window.addEventListener('error', P.onErr);
  const tabEl = root.querySelector('.skc-tab-active');
  return { ok: true, panelHidden: panel.hidden, surface: panel.dataset.surface, activeTab: tabEl ? tabEl.textContent : null, optCount: P.opt0.length };
})()`;

export const PAGE_TICK_COUNT = `(() => {
  const P = window.__skcProbe;
  if (!P) return -1;
  let n = 0;
  for (const f of P.fetches) if (f.path.indexOf('/stock-kanban/quotes') >= 0) n += 1;
  return n;
})()`;

export const PAGE_READ = `(() => {
  const P = window.__skcProbe;
  if (!P) return null;
  const host = document.querySelector('[data-dsh-stock-kanban-float]');
  const root = host.shadowRoot;
  const sel = root.querySelector('select.skc-select');
  const opt1 = sel ? Array.from(sel.options) : [];
  const errEl = root.querySelector('.skc-error-global');
  const tabEl = root.querySelector('.skc-tab-active');
  const shaTable = window.__DSH_PLUGIN_BUNDLE_SHA__;
  const times = (needle) => P.fetches.filter((f) => f.path.indexOf(needle) >= 0).map((f) => f.t);
  const res = {
    elapsedMs: Date.now() - P.t0,
    panelHidden: root.querySelector('.skc-panel').hidden,
    surface: root.querySelector('.skc-panel').dataset.surface,
    activeTab: tabEl ? tabEl.textContent : null,
    errorBar: errEl ? errEl.textContent : '',
    bundleSha: shaTable ? (shaTable['dsh-stock-kanban'] || null) : null,
    quotesCallTimesMs: times('/stock-kanban/quotes'),
    breadthCallTimesMs: times('/stock-kanban/breadth'),
    breadthBodiesRecorded: P.breadthBodies.length,
    distinctBreadthBodies: new Set(P.breadthBodies).size,
    breadthSample: P.breadthBodies[0] || null,
    selectRebuildBatches: P.selectBatches,
    selectMutationRecords: P.selectRecords,
    selectRebuildTimesMs: P.rebuildTimes,
    headerMutations: P.headerMut,
    optionCount: opt1.length,
    optionIdentityPreserved: opt1.length === P.opt0.length && opt1.every((o, i) => o === P.opt0[i]),
    pageErrors: P.errors,
  };
  P.mo.disconnect();
  P.mo2.disconnect();
  window.removeEventListener('error', P.onErr);
  window.fetch = P.origFetch;
  delete window.__skcProbe;
  return res;
})()`;

/* ------------------------------------------------ CDP 客户端与命令行 ------------------------------------------------ */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect() {
  const listRes = await fetch(`${CDP_HTTP}/json`);
  const tabs = await listRes.json();
  const tab = tabs.find((t) => t.type === "page" && (t.url ?? "").includes("127.0.0.1:3080"));
  if (!tab) throw new Error("NO_DSH_TAB");
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const send = (method, params = {}) => new Promise((res, rej) => {
    const rid = ++id;
    pending.set(rid, res);
    ws.send(JSON.stringify({ id: rid, method, params }));
    setTimeout(() => {
      if (pending.delete(rid)) rej(new Error(`cdp timeout: ${method}`));
    }, 20000);
  });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  };
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error("ws error")); });
  const evalJS = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error("page exception: " + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    return r.result?.result?.value;
  };
  return { send, evalJS, close: () => ws.close() };
}

function parseArgs(argv) {
  const out = { cmd: argv[0] ?? "", positional: [], outFile: null };
  for (let i = 1; i < argv.length; i += 1) {
    if (argv[i] === "--out") { out.outFile = argv[i + 1] ?? null; i += 1; continue; }
    out.positional.push(argv[i]);
  }
  return out;
}

async function main(argv) {
  const args = parseArgs(argv);
  if (!["status", "reload", "probe"].includes(args.cmd)) {
    console.error("用法：status | reload | probe [label] [minTicks] [maxWaitMs] [--out <json>]（头注有判读规则）");
    process.exit(2);
  }
  const localSha = localBundleSha(readFileSync(BUNDLE_FILE, "utf8"));
  let c;
  try {
    c = await connect();
  } catch (e) {
    console.error(`CDP_HTTP_UNREACHABLE / NO_DSH_TAB：${String(e.message)}（先按头注纪律起 chrome；TCP 通 HTTP 不应答 = 假活，cdp-shot --down 重启）`);
    process.exit(1);
  }
  try {
    await c.send("Runtime.enable");
    await c.send("Page.enable");
    await c.send("Page.bringToFront").catch(() => {}); // 后台 tab 暂停帧回调（§12.58 工程注记）

    if (args.cmd === "status") {
      const st = await c.evalJS(PAGE_STATUS);
      console.log("status:", JSON.stringify({ ...st, localSha, bundleMatch: st?.bundleSha === localSha }));
      process.exit(st?.mounted ? 0 : 1);
    }

    if (args.cmd === "reload") {
      await c.send("Page.reload", { ignoreCache: true });
      let st = null;
      for (let i = 0; i < 40; i += 1) {
        await sleep(1000);
        try { st = await c.evalJS(PAGE_STATUS); } catch { st = null; }
        if (st?.mounted && st.capsule) break;
      }
      await sleep(2500); // 重 SPA：mount 后再等状态拉取与首帧
      st = await c.evalJS(PAGE_STATUS);
      const match = st?.bundleSha === localSha;
      console.log("reload:", JSON.stringify({ ...st, localSha, match }));
      process.exit(!st?.mounted ? 1 : match ? 0 : 5);
    }

    // probe
    const label = args.positional[0] ?? "run";
    const minTicks = Number(args.positional[1] ?? 3);
    const maxWaitMs = Number(args.positional[2] ?? 200000);
    const before = await c.evalJS(PAGE_STATUS);
    if (!before?.mounted) { console.error("NOT_MOUNTED：胶囊未挂载"); process.exit(1); }
    if (before.probeInstalled) { // 上一轮读数未卸载（异常中断）：先收尾，避免双层包装
      await c.evalJS(PAGE_READ).catch(() => {});
    }
    if (before.panelHidden !== false) {
      const opened = await c.evalJS(`(${PAGE_OPEN_PANEL})()`);
      if (!(opened.mounted && !opened.hidden)) { console.error("PANEL_NOT_OPEN：键盘 Enter 两次未开（疑陈旧 DOM，先跑 reload）"); process.exit(2); }
      await sleep(1500);
    }
    const inst = await c.evalJS(PAGE_INSTALL);
    console.log("install:", JSON.stringify(inst));
    if (!inst.ok) { console.error("PROBE_INSTALL_FAILED：面板结构不符（select / header 缺失或页面无 fetch）"); process.exit(2); }
    let ticks = 0;
    const t0 = Date.now();
    while (Date.now() - t0 < maxWaitMs) {
      await sleep(5000);
      try { ticks = await c.evalJS(PAGE_TICK_COUNT); } catch { ticks = -1; }
      if (ticks >= minTicks) break;
    }
    await sleep(1500); // 末拍响应与 MutationObserver 回调落地后再读
    const reading = await c.evalJS(PAGE_READ);
    const verdict = judgeReading(reading);
    const result = { label, minTicks, ticksReached: ticks, maxWaitMs, ...reading, verdict, localSha };
    console.log(`probe[${label}]:`, JSON.stringify(result, null, 1));
    if (args.outFile) { writeFileSync(args.outFile, JSON.stringify(result, null, 2) + "\n"); console.log("written:", args.outFile); }
    if (verdict.verdict === "INVALID") process.exit(3);
    if (ticks < minTicks) console.error(`WARN：只等到 ${ticks} 拍（目标 ${minTicks}）——读数有效但统计力不足，加长 maxWaitMs 复跑`);
    process.exit(0);
  } finally {
    c.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((e) => { console.error("PROBE_ERROR: " + String(e?.stack ?? e)); process.exit(1); });
}
