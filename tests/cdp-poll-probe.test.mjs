/**
 * scripts/cdp-poll-probe.mjs 守卫（2026-12-07 转正）：判读规则与页内探针源码在 jsdom 内可复跑。
 * 钉四件事：
 *   1. 判读矩阵（INVALID / REBUILT / STABLE）与 breadth 内容变化的提示位；
 *   2. 页内 fetch 包装层必须以 this === window 调原函数——§12.78 探针自伤实录：裸调原生 fetch 抛
 *      Illegal invocation，把被测页的行情请求一并打挂、读数作废。原生 fetch 替身以同样的 this 契约复现该条件；
 *   3. 批次计数（一次 render = 一个 MutationObserver 回调批次，批内记录数不作依据）、breadth 内容去重（剔 fetchedAt）；
 *   4. 卸载还原（fetch 复位、探针态清除、error 监听移除）。
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { createDomHarness } from "./helpers/dom-harness.mjs";
import {
  PAGE_STATUS, PAGE_OPEN_PANEL, PAGE_INSTALL, PAGE_TICK_COUNT, PAGE_READ,
  judgeReading, localBundleSha,
} from "../scripts/cdp-poll-probe.mjs";

/** 把页内探针源码放进 Node 全局作用域间接求值（window / document / MutationObserver / location 指向 jsdom 实例）。 */
function pageGlobals(h) {
  const keys = ["window", "document", "MutationObserver", "location"];
  const prev = {};
  for (const k of keys) prev[k] = globalThis[k];
  globalThis.window = h.window;
  globalThis.document = h.document;
  globalThis.MutationObserver = h.window.MutationObserver;
  globalThis.location = h.window.location;
  return () => {
    for (const k of keys) {
      if (prev[k] === undefined) delete globalThis[k];
      else globalThis[k] = prev[k];
    }
  };
}
const evalPage = (code) => (0, eval)(code);
const nextTurn = () => new Promise((r) => setTimeout(r, 0)); // MutationObserver 回调在微任务检查点落地

/** 最小浮动壳：panel + 当前 Tab + header meta + picker（3 option）+ 全局错误条。 */
function buildShell(h) {
  const host = h.document.createElement("div");
  host.setAttribute("data-dsh-stock-kanban-float", "");
  h.document.body.append(host);
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = '<div class="skc-panel" data-surface="list"><div class="skc-tab skc-tab-active">HK 5</div><span class="skc-header-meta"></span><select class="skc-select"><option value="a">AAA</option><option value="b">BBB</option><option value="c">CCC</option></select></div><div class="skc-error-global" hidden=""></div>';
  return root;
}

/** 原生 fetch 替身：this !== window 同步抛——与浏览器原生函数的调用契约一致（自伤事故的复现条件）。 */
function installNativeFetchStub(h, breadth) {
  let breadthCalls = 0;
  const native = function (...a) {
    if (this !== h.window) throw new TypeError("Illegal invocation（测试桩：this 必须是 window）");
    return (async () => {
      const url = String(a[0] && a[0].url ? a[0].url : a[0]);
      let body = {};
      if (url.indexOf("/stock-kanban/breadth") >= 0) {
        breadthCalls += 1;
        body = { breadth: Object.assign({}, breadth(), { fetchedAt: breadthCalls }), error: null };
      }
      return { ok: true, status: 200, clone: () => ({ json: async () => JSON.parse(JSON.stringify(body)) }) };
    })();
  };
  h.window.fetch = native;
  return { native, calls: () => breadthCalls };
}

/** 模拟插件的一拍：quotes + breadth（breadth 每次都是新对象，与 res.json() 同构）。 */
async function tick(h) {
  await h.window.fetch("/stock-kanban/quotes?ids=cn:sh600519");
  await h.window.fetch("/stock-kanban/breadth");
}

const BREADTH = () => ({ up: 1443, down: 3651, flat: 129, total: 5223, upRatio: 28, date: "2026-12-07", source: "sina" });

test("localBundleSha：取 lib/client.js 指纹表项（不用正则）；真实产物可取", () => {
  assert.equal(localBundleSha('x={"dsh-stock-kanban"]="90185de14ede"}'), "90185de14ede");
  assert.equal(localBundleSha('"dsh-stock-kanban"] = "abcdef012345"'), "abcdef012345");
  assert.equal(localBundleSha("no table"), null);
  assert.equal(localBundleSha('"dsh-stock-kanban"]="short"'), null, "非 12 位十六进制不算指纹");
  const real = localBundleSha(readFileSync(new URL("../lib/client.js", import.meta.url), "utf8"));
  assert.match(real ?? "", /^[0-9a-f]{12}$/, "产物指纹表项必须可取（cdp-shot 同口径；格式漂移在此红）");
});

test("judgeReading：判读矩阵", () => {
  const base = {
    quotesCallTimesMs: [1, 2, 3], breadthCallTimesMs: [1, 2, 3], breadthBodiesRecorded: 3, distinctBreadthBodies: 1,
    selectRebuildBatches: 0, optionIdentityPreserved: true, headerMutations: 0, errorBar: "", pageErrors: [],
  };
  assert.deepEqual(judgeReading(base), { verdict: "STABLE", reasons: [], breadthContentChanged: false });
  assert.equal(judgeReading({ ...base, selectRebuildBatches: 3 }).verdict, "REBUILT", "picker 批次 > 0");
  assert.equal(judgeReading({ ...base, optionIdentityPreserved: false }).verdict, "REBUILT", "option 身份不保");
  assert.equal(judgeReading({ ...base, headerMutations: 2 }).verdict, "REBUILT", "header 有变更");
  assert.equal(judgeReading({ ...base, distinctBreadthBodies: 2 }).breadthContentChanged, true, "内容真变只作提示");
  assert.equal(judgeReading(null).verdict, "INVALID");
  assert.deepEqual(judgeReading({ ...base, quotesCallTimesMs: [] }).reasons, ["no-tick-observed"]);
  assert.equal(judgeReading({ ...base, errorBar: "行情拉取失败：Failed to execute 'fetch' on 'Window': Illegal invocation" }).verdict, "INVALID", "页面错误条非空 → 探针自伤信号");
  assert.equal(judgeReading({ ...base, breadthBodiesRecorded: 0 }).verdict, "INVALID", "breadth 有调用却无响应内容 → 包装层自伤");
  assert.equal(judgeReading({ ...base, breadthCallTimesMs: [], breadthBodiesRecorded: 0 }).verdict, "STABLE", "不打 breadth（面板关 / 开关关）不算自伤");
  assert.equal(judgeReading({ ...base, pageErrors: ["别的插件抛错"] }).verdict, "STABLE", "泛页面错误只记录不作废（无法归因到本探针）");
});

test("页内探针 · REBUILT 场景：两拍 + 一次 chrome 重建；包装层 this===window；批次按回调计；内容去重；卸载还原", async () => {
  const h = createDomHarness();
  const restore = pageGlobals(h);
  try {
    const root = buildShell(h);
    const fx = installNativeFetchStub(h, BREADTH);

    assert.throws(() => { const f = h.window.fetch; return f("/x"); }, /Illegal invocation/, "替身的 this 契约成立：裸调即抛（浏览器原生 fetch 同款）");

    const st0 = await evalPage(PAGE_STATUS);
    assert.equal(st0.mounted, true);
    assert.equal(st0.probeInstalled, false);
    assert.equal(st0.activeTab, "HK 5");

    const inst = await evalPage(PAGE_INSTALL);
    assert.equal(inst.ok, true, JSON.stringify(inst));
    assert.equal(inst.optCount, 3);
    assert.equal((await evalPage(PAGE_STATUS)).probeInstalled, true);

    await tick(h); // 第 1 拍
    await tick(h); // 第 2 拍：breadth 新对象、内容相同
    assert.equal(await evalPage(PAGE_TICK_COUNT), 2);
    assert.equal(fx.calls(), 2, "包装层以 window 为 this 调到原生替身（裸调会在上一行抛 Illegal invocation）");

    const sel = root.querySelector("select.skc-select");
    sel.replaceChildren();
    const mk = (v) => { const o = h.document.createElement("option"); o.value = v; o.textContent = v.toUpperCase(); return o; };
    sel.append(mk("a"), mk("b"));
    sel.append(mk("c")); // 一次 render 的典型形态：replaceChildren + 分组 append = 3 条记录
    await nextTurn();

    const reading = await evalPage(PAGE_READ);
    assert.equal(reading.quotesCallTimesMs.length, 2);
    assert.equal(reading.breadthCallTimesMs.length, 2);
    assert.equal(reading.breadthBodiesRecorded, 2, "两次 breadth 响应都被记录");
    assert.equal(reading.distinctBreadthBodies, 1, "剔 fetchedAt 后内容相同 → 去重数 1");
    assert.equal(reading.breadthSample.includes("fetchedAt"), false);
    assert.equal(reading.selectMutationRecords, 3);
    assert.equal(reading.selectRebuildBatches, 1, "三处同步变更属同一回调批次");
    assert.equal(reading.selectRebuildTimesMs.length, 1);
    assert.equal(reading.optionIdentityPreserved, false);
    assert.equal(reading.errorBar, "");
    assert.equal(judgeReading(reading).verdict, "REBUILT");

    // 卸载还原
    assert.equal(h.window.fetch, fx.native, "fetch 复位为装前原函数");
    assert.equal(h.window.__skcProbe, undefined);
    assert.equal((await evalPage(PAGE_STATUS)).probeInstalled, false);
    assert.equal(await evalPage(PAGE_READ), null, "读数只出一次：卸载后再读为 null");
    h.window.dispatchEvent(new h.window.ErrorEvent("error", { message: "after-uninstall" }));
    await nextTurn();
  } finally {
    restore();
    h.cleanup();
  }
});

test("页内探针 · STABLE 场景：两拍零 DOM 变更；breadth 内容真变 → 去重数 2 与提示位", async () => {
  const h = createDomHarness();
  const restore = pageGlobals(h);
  try {
    buildShell(h);
    let n = 0;
    installNativeFetchStub(h, () => ({ ...BREADTH(), up: 1443 + n })); // 每拍 up 递增 = 内容真变
    const inst = await evalPage(PAGE_INSTALL);
    assert.equal(inst.ok, true);
    await tick(h);
    n += 1;
    await tick(h);
    await nextTurn();
    const reading = await evalPage(PAGE_READ);
    assert.equal(reading.selectRebuildBatches, 0);
    assert.equal(reading.selectMutationRecords, 0);
    assert.equal(reading.optionIdentityPreserved, true);
    assert.equal(reading.headerMutations, 0);
    assert.equal(reading.distinctBreadthBodies, 2, "up 字段变化 → 去重数 2");
    const v = judgeReading(reading);
    assert.equal(v.verdict, "STABLE");
    assert.equal(v.breadthContentChanged, true, "盘中内容真变时的重建属合法——提示位供人工判读");

    // 二次安装互不串扰（上一轮已卸载）
    const again = await evalPage(PAGE_INSTALL);
    assert.equal(again.ok, true);
    assert.equal(await evalPage(PAGE_TICK_COUNT), 0, "新探针从零计数");
    assert.equal((await evalPage(PAGE_READ)).selectRebuildBatches, 0);
  } finally {
    restore();
    h.cleanup();
  }
});

test("页内探针 · 结构不符时拒绝安装（退出码 2 的来由）", async () => {
  const h = createDomHarness();
  const restore = pageGlobals(h);
  try {
    const root = buildShell(h);
    root.querySelector("select.skc-select").remove();
    const inst = await evalPage(PAGE_INSTALL);
    assert.deepEqual(inst, { ok: false, panel: true, sel: false, meta: true });
    assert.equal(h.window.__skcProbe, undefined, "拒绝安装时不留探针态");
    const opened = await evalPage(`(${PAGE_OPEN_PANEL})()`);
    assert.deepEqual(opened, { mounted: false, hidden: true }, "无胶囊 → 未挂载");
  } finally {
    restore();
    h.cleanup();
  }
});
