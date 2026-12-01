/**
 * header 涨跌家数渲染契约（ADR-0010，实施计划 Task 6/7）。
 * 覆盖：breadth 可用渲染涨跌行（档位着色）/ 不可用回退原计数文案 / 开关关回退 / 50% 整中性灰 /
 * emit→render 双闸门端到端（deriveChanged breadth 切片 + structural 门）。
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createDomHarness } from "../tests/helpers/dom-harness.mjs";
import { createPanel } from "../client/panel.mjs";
import { createStore } from "../client/store.mjs";
import { setLang } from "../client/i18n.mjs";

function createStorageStub(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

/** 全局 fetch stub：按前缀路由；返回恢复函数。 */
function stubFetch(routes) {
  const real = globalThis.fetch;
  globalThis.fetch = async (path) => {
    const hit = routes.find(([prefix]) => String(path).startsWith(prefix));
    if (!hit) throw new Error(`stub-fetch: no route for ${String(path)}`);
    const payload = await hit[1](String(path));
    return { ok: true, json: async () => payload };
  };
  return () => { globalThis.fetch = real; };
}

function setupBreadthPanel() {
  const h = createDomHarness();
  const host = h.document.createElement("div");
  h.document.body.append(host);
  const shadow = host.attachShadow({ mode: "open" });
  const actions = [];
  const store = {
    closePanel: () => actions.push("closePanel"),
    setCapsuleSymbol: (id) => actions.push(["setCapsuleSymbol", id]),
    setPrivacy: (v) => actions.push(["setPrivacy", v]),
    setShowAdd: (v) => actions.push(["setShowAdd", v]),
    setShowSettings: (v) => actions.push(["setShowSettings", v]),
    pollQuotes: () => actions.push("pollQuotes"),
    setQuotaMerge: (v) => actions.push(["setQuotaMerge", v]),
    setBreadthEnabled: (v) => actions.push(["setBreadthEnabled", v]),
  };
  const stubView = () => ({ el: h.document.createElement("div"), update() {}, dispose() {} });
  const views = { list: stubView(), detail: stubView(), add: stubView(), backup: stubView() };
  const panel = createPanel({ doc: h.document, win: h.window, store, views });
  shadow.append(panel.el);
  const meta = () => panel.el.querySelector(".skc-header-meta");
  return { h, panel, store, meta, actions };
}

test("header：breadth 可用渲染涨跌行，占比按档位着色", () => {
  setLang("zh");                                   // node 默认解析为 en，显式钉 zh
  const { h, panel, meta } = setupBreadthPanel();
  try {
    panel.update({ business: { symbols: [], settings: { breadthEnabled: true, trendColorMode: "red-up" } }, ui: { lastMarket: "cn" }, breadth: { up: 10, down: 20, flat: 3, total: 33, upRatio: 30 } });
    const text = meta().textContent;
    assert.ok(text.includes("涨 10") && text.includes("跌 20") && text.includes("平 3") && text.includes("30%"));
    assert.ok(text.includes("沪深"));                                            // 口径前缀（P2）
    assert.ok(meta().classList.contains("skc-breadth-chip"));                    // 底衬 chip（P1）
    assert.ok(meta().title.includes("上涨占比 30%"));                             // 全称走 chip title（P4/P3）
    const labelVisible = [...meta().querySelectorAll("span:not(.skc-sr-only)")].some((x) => [...x.childNodes].some((n) => n.nodeType === 3 && n.textContent.includes("上涨占比")));
    assert.ok(!labelVisible, "label 视觉退役：仅 SR 隐藏文本承载（F2）");
    const seps = [...meta().querySelectorAll(".skc-breadth-sep")];
    assert.ok(seps.length >= 4 && seps.every((s) => !s.className.includes("skc-csp-")));   // 分隔点恒中性（P5）
    assert.ok(seps.every((x) => x.getAttribute("aria-hidden") === "true"));   // 分隔点不进 SR 流（F2）
    const sr = meta().querySelector(".skc-sr-only");
    assert.ok(sr && sr.textContent === "上涨占比");                            // 占比 SR 指称（F2）
    const spans = [...meta().querySelectorAll("span")];
    assert.ok(spans.some((s) => s.className.includes("skc-csp-red") && s.textContent.startsWith("涨")));
    assert.ok(spans.some((s) => s.className.includes("skc-csp-green") && s.textContent.startsWith("跌")));
  } finally { h.cleanup(); }
});

test("header：breadth 不可用回退原计数文案", () => {
  setLang("zh");
  const { h, panel, meta } = setupBreadthPanel();
  try {
    panel.update({ business: { symbols: [{ id: "cn:sh600519" }], settings: { breadthEnabled: true } }, breadth: null });
    assert.equal(meta().textContent, "", "breadth 不可用 → header 空置（app.meta 已退役，主人拍板 2026-12-01）");
  } finally { h.cleanup(); }
});

test("header：开关关 → 回退原计数文案；占比 50% 整取中性灰", () => {
  setLang("zh");
  const { h, panel, meta } = setupBreadthPanel();
  try {
    panel.update({ business: { symbols: [], settings: { breadthEnabled: false } }, breadth: { up: 10, down: 10, flat: 0, total: 20, upRatio: 50 } });
    assert.equal(meta().textContent, "", "开关关 → header 空置");
    const { h: h2, panel: p2, meta: m2 } = setupBreadthPanel();
    p2.update({ business: { symbols: [], settings: { breadthEnabled: true } }, ui: { lastMarket: "cn" }, breadth: { up: 10, down: 10, flat: 0, total: 20, upRatio: 50 } });
    const ratioSpan = [...m2().querySelectorAll("span")].find((s) => s.textContent.includes("50%"));
    assert.ok(ratioSpan && !ratioSpan.className.includes("skc-csp-"));   // 50% 整 → 中性灰（无涨跌类）
    h2.cleanup();
  } finally { h.cleanup(); }
});

test("emit→render 链路：breadth 变化经 deriveChanged emit 并触发 header 重渲染", async () => {
  const OPEN_NOW = Date.parse("2026-12-01T10:00:00+08:00");
  const realNow = Date.now;
  Date.now = () => OPEN_NOW;                       // 盘中注入（isMarketActive 读 Date.now）
  try {
    const { h, panel, meta } = setupBreadthPanel();
    const storage = createStorageStub();
    const restore = stubFetch([
      ["/stock-kanban/state", async () => ({ rev: 1, settings: { privacyMode: false, trendColorMode: "red-up", breadthEnabled: true }, symbols: [], driverKind: "json" })],
      ["/stock-kanban/quotes", async () => ({ rows: {}, providers: [] })],
      ["/stock-kanban/breadth", async () => ({ breadth: { up: 5, down: 6, flat: 7, total: 18, upRatio: 28, date: "2026-12-01", fetchedAt: 1, source: "sina" }, error: null })],
    ]);
    const store = createStore(storage, { onEvent: () => {} });
    const unsub = store.subscribe((s) => panel.update(s));   // main.mjs L142 同款接线
    await store.refreshState();
    store.openPanel();
    await new Promise((r) => setTimeout(r, 20));
    const text = meta().textContent;
    assert.ok(text.includes("涨 5") && text.includes("28%"));   // 双闸门（deriveChanged + structural）闭环
    unsub();
    store.dispose();                               // 清轮询定时器（防挂起）
    restore();
    h.cleanup();
  } finally {
    Date.now = realNow;
  }
});

test("设置：开关存在且切换写入 breadthEnabled", () => {
  const { h, panel, store, actions } = setupBreadthPanel();
  try {
    panel.update({ business: { symbols: [], settings: { breadthEnabled: true } }, ui: { showSettings: true } });
    const btn = panel.el.querySelector('[data-action="breadth-toggle"]');
    assert.ok(btn, "开关按钮存在");
    assert.equal(btn.getAttribute("role"), "checkbox");            // 勾选框语义（整行开关）
    assert.ok(btn.className.includes("skc-breadth-switch"));
    assert.ok(btn.querySelector(".skc-breadth-check"), "行内勾选视觉存在");
    assert.equal(btn.getAttribute("aria-checked"), "true");        // 默认开
    assert.equal(btn.getAttribute("aria-label"), "显示「沪深」涨跌家数");
    btn.click();
    assert.ok(actions.some((a) => Array.isArray(a) && a[0] === "setBreadthEnabled" && a[1] === false), "点击写入 breadthEnabled: false");
  } finally { h.cleanup(); }
});

test("header：英文界面省略 SH/SZ 前缀（口径走 title）", () => {
  setLang("en");
  const { h, panel, meta } = setupBreadthPanel();
  try {
    panel.update({ business: { symbols: [], settings: { breadthEnabled: true } }, ui: { lastMarket: "cn" }, breadth: { up: 1, down: 2, flat: 3, total: 6, upRatio: 17 } });
    const text = meta().textContent;
    assert.ok(!text.includes("SH/SZ"));                            // en 前缀退役（主人拍板 2026-12-01）
    assert.ok(text.includes("Up 1") && text.includes("17%"));
    assert.ok(meta().title.includes("All SH/SZ stocks (6)"));      // 口径信息在 chip title
  } finally { h.cleanup(); }
});

test("设置：开关文案语言实时跟随（v1.2 漏套实录回归）", () => {
  setLang("zh");
  const { h, panel } = setupBreadthPanel();
  try {
    panel.update({ business: { symbols: [], settings: { breadthEnabled: true } }, ui: { showSettings: true } });
    setLang("en");                                                 // 宿主语言中途切英
    panel.update({ business: { symbols: [], settings: { breadthEnabled: true } }, ui: { showSettings: true } });
    const sec = panel.el.querySelector('[data-action="breadth-toggle"]').closest(".skc-breadth-sec");
    assert.equal(sec.querySelector(".skc-breadth-switch-title").textContent, "Show SH/SZ advance/decline counts");
    assert.equal(panel.el.querySelector('[data-action="breadth-toggle"]').getAttribute("aria-label"), "Show SH/SZ advance/decline counts");
  } finally { h.cleanup(); }
});

test("header：breadth 仅 A 股 Tab 显示，其他市场 Tab 回退原文案", () => {
  setLang("zh");
  const { h, panel, meta } = setupBreadthPanel();
  try {
    const state = { business: { symbols: [{ id: "cn:sh600519" }], settings: { breadthEnabled: true, trendColorMode: "red-up" } }, breadth: { up: 10, down: 20, flat: 3, total: 33, upRatio: 30 } };
    panel.update({ ...state, ui: { lastMarket: "hk" } });
    assert.equal(meta().textContent, "", "非 A 股 Tab → header 空置");
    panel.update({ ...state, ui: { lastMarket: "cn" } });
    assert.ok(meta().textContent.includes("涨 10"));             // A 股 Tab → breadth 行
  } finally { h.cleanup(); }
});

test("header：跨交易日零宽角标（is-stale），当日不带", () => {
  setLang("zh");
  const { h, panel, meta } = setupBreadthPanel();
  try {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());
    panel.update({ business: { symbols: [], settings: { breadthEnabled: true } }, ui: { lastMarket: "cn" }, breadth: { up: 1, down: 2, flat: 3, total: 6, upRatio: 17, date: "2000-01-01" } });
    assert.ok(meta().classList.contains("is-stale"));            // 跨交易日 → 零宽角标类（critique F1）
    assert.ok(!meta().textContent.includes("01-01"));            // 日期不上屏（零宽，全文走 title）
    assert.ok(meta().title.includes("2000-01-01"));              // title 全文含收盘日期
    panel.update({ business: { symbols: [], settings: { breadthEnabled: true } }, ui: { lastMarket: "cn" }, breadth: { up: 1, down: 2, flat: 3, total: 6, upRatio: 17, date: today } });
    assert.ok(!meta().classList.contains("is-stale"));           // 当日 → 无角标
  } finally { h.cleanup(); }
});
