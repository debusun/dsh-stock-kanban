/**
 * 第三轮排版回归（2026-11-10，docs/ui-redesign.md §8）：
 *   - 面板 360px 宽（第四轮）；字号阶梯无 10px；图表轴字号 ≥ 11 且宽度可注入；
 *   - 对话框打开时面板切到流内模式（skc-panel--dialog），上升沿才触发搜索框聚焦；
 *   - 添加对话框：未搜索的教学空态 / 无匹配的恢复路径 / 按代码添加动作行（常驻直连区块与内联错误已退役，2026-11-25 第 17 轮）；
 *   - 搜索竞态：慢响应不覆盖最新结果；
 *   - 客户端 store：重复添加不误报「数据已被其他页面更新」，版本冲突仍走刷新 + 提示；
 *   - 列表行具备 role=button；新增文案 key zh/en 双侧存在。
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { createDomHarness } from "./helpers/dom-harness.mjs";
import { FLOAT_STYLE_TEXT } from "../client/styles.mjs";
import { iconEl } from "../client/icons.mjs";
import { createPanel } from "../client/panel.mjs";
import { createAdd } from "../client/add.mjs";
import { createList } from "../client/list.mjs";
import { createStore } from "../client/store.mjs";
import { buildMinuteChart } from "../client/charts.mjs";
import { t, tErr, DICT_KEYS } from "../client/i18n.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 全局注入 DOM + 可替换的 fetch，用毕还原 */
function withGlobals(fetchImpl) {
  const h = createDomHarness();
  const prev = {
    document: globalThis.document,
    window: globalThis.window,
    localStorage: globalThis.localStorage,
    fetch: globalThis.fetch,
  };
  globalThis.document = h.document;
  globalThis.window = h.window;
  globalThis.localStorage = h.localStorage;
  globalThis.fetch = fetchImpl;
  return {
    h,
    restore() {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete globalThis[k];
        else globalThis[k] = v;
      }
      h.cleanup();
    },
  };
}

const okJson = (body) => ({ ok: true, status: 200, json: async () => body });

const SNAP = (overrides = {}) => ({
  business: { rev: 1, settings: { privacyMode: false }, symbols: [], driverKind: null, loaded: true },
  quotes: {},
  quoteMeta: { fetchedAt: null, error: null },
  ui: {
    panelOpen: true, view: "list", detailId: null, showAdd: true, showSettings: false,
    lastMarket: "cn", holdingsOnly: false, maVisible: { 5: true, 10: true, 20: true, 60: true },
    capsuleSymbolId: null,
  },
  toast: null,
  providers: null,
  ...overrides,
});

const fire = (h, input, value) => {
  input.value = value;
  input.dispatchEvent(new h.window.Event("input", { bubbles: true }));
};

test("styles · 面板宽：一级/对话框（添加+设置）360px、详情 420px；字号阶梯无 10px；对话框流内模式规则在位", () => {
  const s = FLOAT_STYLE_TEXT;
  assert.ok(s.includes("width:min(var(--skc-panel-w),calc(100vw - 16px))"), "面板宽由表面变量决定（视口收窄）");
  assert.ok(s.includes('.skc-panel[data-surface="dialog"]{--skc-panel-w:360px}'), "对话框表面收回 360px 与一级列表一致（第六轮 2026-11-25）");
  assert.ok(s.includes('.skc-panel[data-surface="detail"]{--skc-panel-w:420px}'), "详情表面保持 420px（第五轮：图表与 hero 按其排版）");
  assert.equal(/font-size:\s*10(\.5)?px/.test(s), false, "字号阶梯无 10px（辅助文案不小于 11px）");
  assert.ok(s.includes(".skc-panel--dialog > .skc-header"), "对话框模式隐藏面板头");
  assert.ok(s.includes(".skc-dialog-layer{display:flex"), "对话框层为流内布局");
});

test("panel · 对话框打开切到 skc-panel--dialog；onOpen 仅在上升沿触发", () => {
  const g = withGlobals(async () => okJson({}));
  try {
    const h = g.h;
    h.setViewport(h.window, 1024, 768);
    const host = h.document.createElement("div");
    h.document.body.append(host);
    const shadow = host.attachShadow({ mode: "open" });
    let opened = 0;
    const stubView = () => ({ el: h.document.createElement("div"), update() {}, dispose() {} });
    const views = {
      list: stubView(),
      detail: stubView(),
      add: { ...stubView(), onOpen: () => { opened += 1; } },
      backup: stubView(),
    };
    const noop = () => {};
    const store = {
      closePanel: noop, setCapsuleSymbol: noop, setPrivacy: noop, setShowAdd: noop,
      setShowSettings: noop, pollQuotes: noop, setQuotaMerge: noop, setHoldingsOnly: noop,
    };
    const panel = createPanel({ doc: h.document, win: h.window, store, views });
    shadow.append(panel.el);
    panel.openFrom({ left: 100, top: 200, width: 150, height: 26 });
    panel.update(SNAP({ ui: { ...SNAP().ui, showAdd: false } }));
    assert.equal(panel.el.classList.contains("skc-panel--dialog"), false, "列表态不带对话框类");
    panel.update(SNAP({ ui: { ...SNAP().ui, showAdd: true } }));
    assert.equal(panel.el.classList.contains("skc-panel--dialog"), true, "添加对话框打开 → 对话框模式");
    panel.update(SNAP({ ui: { ...SNAP().ui, showAdd: true } }));
    assert.equal(opened, 1, "onOpen 仅在上升沿触发一次（后续轮询不重复抢焦点）");
    panel.dispose();
  } finally {
    g.restore();
  }
});

test("add · 未搜索给教学示例；无匹配给恢复路径并回显关键词", async () => {
  const g = withGlobals(async () => okJson({ rows: [], error: null }));
  let add = null;
  try {
    const store = { addSymbol: async () => ({ ok: true }), setToast() {}, setShowAdd() {} };
    add = createAdd({ store });
    add.update(SNAP());
    const guide = add.el.querySelector(".skc-guide");
    assert.ok(guide, "未搜索 → 教学空态");
    assert.equal(guide.textContent, t("add.guide.cn"), "示例文案随市场");
    const input = add.el.querySelector('input[data-field="query"]');
    fire(g.h, input, "zzz");
    input.dispatchEvent(new g.h.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await sleep(20);
    assert.equal(add.el.querySelector(".skc-guide").textContent, t("add.no-match", { q: "zzz" }), "无匹配 → 恢复路径并回显关键词");
  } finally {
    add?.dispose();
    g.restore();
  }
});

test("add · 按代码添加动作行：无匹配即出现（600519 → sh600519），点击走 addSymbol + toast.added", async () => {
  const g = withGlobals(async () => okJson({ rows: [], error: null }));
  let add = null;
  try {
    const calls = [];
    const toasts = [];
    const store = {
      addSymbol: async (...args) => { calls.push(args); return { ok: true, result: { symbol: { name: "贵州茅台" } } }; },
      setToast: (msg) => toasts.push(msg),
      setShowAdd() {},
    };
    add = createAdd({ store });
    add.update(SNAP());
    const input = add.el.querySelector('input[data-field="query"]');
    fire(g.h, input, "600519");
    input.dispatchEvent(new g.h.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await sleep(20);
    const action = add.el.querySelector('.skc-add-row[data-id="direct-add"]');
    assert.ok(action, "无匹配 + 代码可归一化 → 动作行在");
    assert.equal(action.getAttribute("aria-label"), t("add.direct-add", { code: "sh600519" }), "aria 标签带归一化代码");
    assert.ok(action.textContent.includes("sh600519"), "行内展示归一化代码");
    action.click();
    await sleep(10);
    assert.deepEqual(calls[0], ["cn", "sh600519", null, undefined], "点击走 addSymbol(market, code, null, kind)——直连目录外码 kind=undefined（ADR-0011）");
    assert.ok(toasts.includes(t("toast.added", { name: "贵州茅台" })), "成功 toast 报行情名");
  } finally {
    add?.dispose();
    g.restore();
  }
});

test("add · 搜索行 kind=index 透传到 addSymbol（ADR-0011 动态指数添加链路）", async () => {
  const g = withGlobals(async () => okJson({ rows: [{ id: "cn:sh000819", market: "cn", code: "sh000819", name: "有色金属", kind: "index" }], error: null }));
  let add = null;
  try {
    const calls = [];
    const store = {
      addSymbol: async (...args) => { calls.push(args); return { ok: true, result: { symbol: { name: "有色金属" } } }; },
      setToast() {}, setShowAdd() {},
    };
    add = createAdd({ store });
    add.update(SNAP());
    const input = add.el.querySelector('input[data-field="query"]');
    fire(g.h, input, "有色金属");
    input.dispatchEvent(new g.h.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await sleep(20);
    const row = add.el.querySelector(".skc-add-row");
    assert.ok(row, "ZS 指数行渲染");
    assert.ok(row.textContent.includes(t("kind.index")), "行内带指数徽章文案");
    row.dispatchEvent(new g.h.window.MouseEvent("click", { bubbles: true }));
    await sleep(10);
    assert.deepEqual(calls[0], ["cn", "sh000819", null, "index"], "kind=index 随 addSymbol 透传（服务端行情校验后注册白名单）");
  } finally {
    add?.dispose();
    g.restore();
  }
});

test("add · 动作行失败反馈统一 toast：409 duplicate，直连内联错误机制退役", async () => {
  const g = withGlobals(async () => okJson({ rows: [], error: null }));
  let add = null;
  try {
    const toasts = [];
    const store = {
      addSymbol: async () => ({ ok: false, error: { status: 409, body: { error: "duplicate" } } }),
      setToast: (msg) => toasts.push(msg),
      setShowAdd() {},
    };
    add = createAdd({ store });
    add.update(SNAP());
    const input = add.el.querySelector('input[data-field="query"]');
    fire(g.h, input, "600519");
    input.dispatchEvent(new g.h.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await sleep(20);
    const action = add.el.querySelector('.skc-add-row[data-id="direct-add"]');
    assert.ok(action, "无匹配 → 动作行在");
    action.click();
    await sleep(10);
    assert.ok(toasts.includes(t("toast.duplicate")), "409 → toast.duplicate");
    assert.equal(add.el.querySelector(".skc-direct"), null, "常驻直连区块已退役");
    assert.equal(add.el.querySelector('input[data-field="direct"]'), null, "直连输入框已退役");
  } finally {
    add?.dispose();
    g.restore();
  }
});

test("add · 动作行门控：教学空态/结果行存在/归一化失败不出；搜索失败仍出（R1 两态钉）", async () => {
  const row = { id: "cn:sh600519", market: "cn", code: "sh600519", name: "贵州茅台", kind: "stock", source: "pool" };
  const responses = [
    okJson({ rows: [row], error: null }), // 600519 → 结果行存在
    okJson({ rows: [], error: null }), // zzz → 无匹配
    okJson({ rows: [], error: "smartbox-unavailable" }), // 失败态
  ];
  let seq = 0;
  const g = withGlobals(async () => responses[seq++] ?? okJson({ rows: [], error: null }));
  let add = null;
  try {
    const store = { addSymbol: async () => ({ ok: true, result: { symbol: { name: "x" } } }), setToast() {}, setShowAdd() {} };
    add = createAdd({ store });
    add.update(SNAP());
    assert.equal(add.el.querySelector('.skc-add-row[data-id="direct-add"]'), null, "教学空态（未搜索）不出动作行");
    const input = add.el.querySelector('input[data-field="query"]');
    const enter = () => input.dispatchEvent(new g.h.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    fire(g.h, input, "600519");
    enter();
    await sleep(20);
    assert.ok(add.el.querySelector('.skc-add-row:not([data-id="direct-add"])'), "结果行渲染");
    assert.equal(add.el.querySelector('.skc-add-row[data-id="direct-add"]'), null, "结果行存在时不出动作行");
    fire(g.h, input, "zzz");
    enter();
    await sleep(20);
    assert.equal(add.el.querySelector('.skc-add-row[data-id="direct-add"]'), null, "归一化失败（zzz）不出动作行");
    assert.equal(add.el.querySelector(".skc-guide").textContent, t("add.no-match", { q: "zzz" }), "无匹配文案改写后仍回显关键词");
    fire(g.h, input, "600519");
    enter();
    await sleep(20);
    const action = add.el.querySelector('.skc-add-row[data-id="direct-add"]');
    assert.ok(action, "搜索失败 + 零结果 → 动作行在（R1 两态钉）");
    assert.ok(add.el.querySelector(".skc-error"), "statusEl 呈现搜索失败文案");
  } finally {
    add?.dispose();
    g.restore();
  }
});

test("add · 搜索竞态：慢响应不覆盖最新一次搜索结果", async () => {
  const pending = [];
  const g = withGlobals((url) => {
    const q = new URL(String(url), "http://skc.test").searchParams.get("q");
    return new Promise((resolve) => {
      pending.push({ q, resolve: (rows) => resolve(okJson({ rows, error: null })) });
    });
  });
  let add = null;
  try {
    const store = { addSymbol: async () => ({ ok: true }), setToast() {}, setShowAdd() {} };
    add = createAdd({ store });
    add.update(SNAP());
    const input = add.el.querySelector('input[data-field="query"]');
    const rowsFor = (q) => [{ id: `cn:sz${q}`, market: "cn", code: `sz${q}`, name: `NAME-${q}`, kind: "stock", quoteCurrency: "CNY" }];
    fire(g.h, input, "aa");
    await sleep(320); // 越过防抖 → 第一次搜索在途（慢）
    fire(g.h, input, "bb");
    await sleep(320); // 第二次搜索在途（快）
    pending.find((p) => p.q === "bb").resolve(rowsFor("bb"));
    await sleep(10);
    assert.equal(add.el.querySelector(".skc-add-name").textContent, "NAME-bb", "最新结果先到即显示");
    pending.find((p) => p.q === "aa").resolve(rowsFor("aa"));
    await sleep(10);
    assert.equal(add.el.querySelector(".skc-add-name").textContent, "NAME-bb", "过期的慢响应被丢弃");
  } finally {
    add?.dispose();
    g.restore();
  }
});

test("store · 重复添加：不刷新状态、不误报「数据已被其他页面更新」", async () => {
  const calls = [];
  const g = withGlobals(async (url) => {
    calls.push(String(url));
    return { ok: false, status: 409, json: async () => ({ error: "duplicate" }) };
  });
  try {
    const store = createStore({ getItem: () => null, setItem() {} });
    const result = await store.addSymbol("cn", "sh600519", null);
    assert.equal(result.ok, false);
    assert.equal(result.error.status, 409);
    assert.deepEqual(calls, ["/stock-kanban/symbols/add"], "重复 → 只一次请求（不 refreshState）");
    assert.equal(store.getState().toast, null, "addSymbol 静默：由添加对话框自行呈现");
    store.dispose();
  } finally {
    g.restore();
  }
});

test("store · 版本冲突 409（非重复）仍刷新状态并提示冲突", async () => {
  const calls = [];
  const g = withGlobals(async (url) => {
    calls.push(String(url));
    if (String(url).endsWith("/symbols/add")) return { ok: false, status: 409, json: async () => ({ error: "rev-conflict" }) };
    return okJson({ rev: 2, settings: { privacyMode: false }, symbols: [], driverKind: "file" });
  });
  try {
    const store = createStore({ getItem: () => null, setItem() {} });
    const result = await store.addSymbol("cn", "sh600519", null);
    assert.equal(result.conflict, true, "版本冲突标记保留");
    assert.ok(calls.some((u) => u.endsWith("/stock-kanban/state")), "冲突 → 刷新状态");
    assert.equal(store.getState().toast?.text, t("toast.conflict"), "冲突提示");
    store.dispose();
  } finally {
    g.restore();
  }
});

test("list · 行具备 role=button（读屏语义）", () => {
  const g = withGlobals(async () => okJson({}));
  let list = null;
  try {
    list = createList({ store: { setLastMarket() {}, pollQuotes() {}, openDetail() {}, setHoldingsOnly() {} } });
    list.update(SNAP({
      business: {
        rev: 1, settings: { privacyMode: false }, driverKind: null, loaded: true,
        symbols: [{ id: "cn:sh600519", market: "cn", code: "sh600519", name: "贵州茅台", quantity: null, avgCost: null }],
      },
      ui: { ...SNAP().ui, showAdd: false },
    }));
    assert.equal(list.el.querySelector(".skc-row").getAttribute("role"), "button");
  } finally {
    list?.dispose();
    g.restore();
  }
});

test("list · B/S 徽章 native side 类在 tick 重建后保持（ADR-0009 T6 评审 P1 回归钉）", () => {
  const g = withGlobals(async () => okJson({}));
  let list = null;
  try {
    list = createList({ store: { setLastMarket() {}, pollQuotes() {}, openDetail() {}, setHoldingsOnly() {} } });
    const usSym = { id: "us:AAPL", market: "us", code: "AAPL", name: "Apple", quantity: null, avgCost: null };
    const business = {
      rev: 1, settings: { privacyMode: false, trendColorMode: "native" }, driverKind: null, loaded: true,
      symbols: [usSym],
    };
    const quote = { id: "us:AAPL", status: "ok", price: 190, changePercent: 1.2, target: { status: "fresh", buyTriggered: true } };
    const ui = { ...SNAP().ui, showAdd: false, lastMarket: "us" };
    list.update(SNAP({ business, quotes: { "us:AAPL": quote }, ui }));
    const badge = list.el.querySelector(".skc-badge-buy");
    assert.ok(badge, "B 徽章在位（全量重建）");
    assert.ok(badge.className.includes("skc-side-g"), "全量重建：native us B 徽章带 skc-side-g");

    // quotes-only tick：patchRowDynamic 徽标列重建分支（评审 P1 漏穿点）
    list.update(SNAP({
      business,
      quotes: { "us:AAPL": { ...quote, price: 191 } },
      changed: { quotes: new Set(["us:AAPL"]), business: false, ui: [], quoteMetaError: false },
      ui,
    }));
    const badge2 = list.el.querySelector(".skc-badge-buy");
    assert.ok(badge2, "tick 后 B 徽章仍在（列重建）");
    assert.ok(badge2.className.includes("skc-side-g"), "tick 重建：side 类保持不回退");
  } finally {
    list?.dispose();
    g.restore();
  }
});

test("charts · 轴字号 ≥ 11px 且宽度可注入（随面板宽自适应）", () => {
  const g = withGlobals(async () => okJson({}));
  try {
    const points = Array.from({ length: 30 }, (_, i) => ({ t: 1700000000000 + i * 60000, p: 8 + i * 0.01, v: 1000 }));
    const svg = buildMinuteChart({ points, prevClose: 8.1 }, { width: 280 });
    assert.equal(svg.getAttribute("width"), "280", "宽度可注入");
    const texts = [...svg.querySelectorAll("text")];
    assert.ok(texts.length >= 3, "时间轴标注在位");
    for (const tx of texts) {
      assert.ok(Number(tx.getAttribute("font-size")) >= 11, `轴字号 ≥ 11（实际 ${tx.getAttribute("font-size")}）`);
    }
  } finally {
    g.restore();
  }
});

test("i18n · 第三轮新增 key zh/en 双侧存在", () => {
  for (const key of ["add.guide.cn", "add.guide.hk", "add.guide.us", "add.guide.crypto", "backup.export.hint", "backup.importing"]) {
    assert.ok(DICT_KEYS.zh.includes(key), `zh 含 ${key}`);
    assert.ok(DICT_KEYS.en.includes(key), `en 含 ${key}`);
  }
});

test("list · 行情 tick 行节点身份不变、焦点不被打断（keyed 行复用；第三轮身份语义翻转）", () => {
  const g = withGlobals(async () => okJson({}));
  let list = null;
  try {
    const h = g.h;
    list = createList({ store: { setLastMarket() {}, pollQuotes() {}, openDetail() {}, setHoldingsOnly() {} } });
    h.document.body.append(list.el);
    const business = {
      rev: 1, settings: { privacyMode: false }, driverKind: null, loaded: true,
      symbols: [
        { id: "cn:sh600519", market: "cn", code: "sh600519", name: "贵州茅台", quantity: null, avgCost: null },
        { id: "cn:sz000001", market: "cn", code: "sz000001", name: "平安银行", quantity: null, avgCost: null },
      ],
    };
    list.update(SNAP({ business, ui: { ...SNAP().ui, showAdd: false } }));
    const second = list.el.querySelectorAll(".skc-row")[1];
    second.focus();
    assert.equal(h.document.activeElement, second, "前置：第二行获得焦点");
    // quotes-only tick：changed 切片带该行 id，结构未变（渲染切片广播 Task 2）
    const snap2 = SNAP({
      business,
      quotes: { "cn:sz000001": { id: "cn:sz000001", status: "ok", price: 12.34, changePercent: 1.1, quoteTime: "15:00:00" } },
      changed: { quotes: new Set(["cn:sz000001"]), business: false, ui: [], quoteMetaError: false },
      ui: { ...SNAP().ui, showAdd: false },
    });
    list.update(snap2);
    const again = list.el.querySelectorAll(".skc-row")[1];
    assert.equal(again, second, "行情 tick 行节点身份不变（keyed 复用，不再销毁重建）");
    assert.equal(h.document.activeElement, second, "键盘焦点不被打断（焦点抢救补丁退役后由身份复用天然保证）");
    assert.equal(again.querySelector(".skc-row-price")?.children[0]?.textContent, "12.34", "行内价格已原位更新");
    assert.equal(again.querySelector(".skc-pct")?.textContent, "+1.10%", "行情 tick 涨跌幅原位更新（2026-11-16 目验：方向符号已撤）");
  } finally {
    list?.dispose();
    g.restore();
  }
});

test("add · 轮询重绘保留结果行焦点（按 id 归还）", async () => {
  const rows = [
    { id: "cn:sz000001", market: "cn", code: "sz000001", name: "平安银行", kind: "stock", quoteCurrency: "CNY" },
    { id: "cn:sh600519", market: "cn", code: "sh600519", name: "贵州茅台", kind: "stock", quoteCurrency: "CNY" },
  ];
  const g = withGlobals(async () => okJson({ rows, error: null }));
  let add = null;
  try {
    const h = g.h;
    const store = { addSymbol: async () => ({ ok: true }), setToast() {}, setShowAdd() {} };
    add = createAdd({ store });
    h.document.body.append(add.el);
    add.update(SNAP());
    const input = add.el.querySelector('input[data-field="query"]');
    fire(h, input, "pa");
    input.dispatchEvent(new h.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await sleep(20);
    const second = add.el.querySelectorAll(".skc-add-row")[1];
    second.focus();
    assert.equal(h.document.activeElement, second, "前置：第二个结果行获得焦点");
    add.update(SNAP()); // 轮询重绘（结果保持）
    const again = add.el.querySelectorAll(".skc-add-row")[1];
    assert.notEqual(again, second, "结果行节点已被替换");
    assert.equal(h.document.activeElement, again, "焦点归还同 id 的结果行");
  } finally {
    add?.dispose();
    g.restore();
  }
});

test("icons · settings 为齿轮（6 齿外轮廓 path + 中心孔 circle；第四轮由滑杆换齿轮）", () => {
  const h = createDomHarness();
  try {
    const svg = iconEl(h.document, "settings");
    assert.deepEqual([...svg.childNodes].map((n) => n.tagName), ["path", "circle"], "外轮廓 + 中心孔");
    const d = svg.querySelector("path").getAttribute("d");
    assert.ok(d.startsWith("M") && d.endsWith("Z"), "外轮廓为闭合路径");
    assert.equal((d.match(/[LM]/g) ?? []).length, 30, "6 齿 × 5 个节点（每齿 4 个角点 + 齿根中点）");
  } finally {
    h.cleanup();
  }
});

test("panel · 设置不渲染合并显示额度开关（第四轮隐藏）：额度在线也无开关，设置仅余三段分区与备份", () => {
  const g = withGlobals(async () => okJson({}));
  let panel = null;
  try {
    const h = g.h;
    h.setViewport(h.window, 1024, 768);
    const host = h.document.createElement("div");
    h.document.body.append(host);
    const shadow = host.attachShadow({ mode: "open" });
    const noop = () => {};
    const backupEl = h.document.createElement("div");
    backupEl.className = "skc-backup";
    const stubView = () => ({ el: h.document.createElement("div"), update() {}, dispose() {} });
    const store = {
      closePanel: noop, setCapsuleSymbol: noop, setPrivacy: noop, setShowAdd: noop,
      setShowSettings: noop, pollQuotes: noop, setQuotaMerge: noop, setHoldingsOnly: noop,
    };
    const views = {
      list: stubView(),
      detail: stubView(),
      add: stubView(),
      backup: { el: backupEl, update() {}, dispose() {} },
    };
    panel = createPanel({ doc: h.document, win: h.window, store, views });
    shadow.append(panel.el);
    panel.openFrom({ left: 100, top: 200, width: 150, height: 26 });
    panel.update(SNAP({ ui: { ...SNAP().ui, showAdd: false, showSettings: true, quotaCapable: true, quotaMerge: true } }));
    assert.equal(panel.el.querySelector('[data-action="quota-merge"]'), null, "额度在线也不渲染合并开关");
    const settings = panel.el.querySelector(".skc-dialog--settings");
    assert.ok(settings, "设置对话框在位");
    assert.ok(settings.querySelector(".skc-backup"), "备份区在位");
    assert.equal(settings.querySelector(".skc-setting-notes"), null, "免费源脚注已退役（主人拍板 2026-12-01）");
    assert.ok(settings.querySelector(".skc-setting-version"), "版本号在标题右侧");
    assert.equal(settings.querySelectorAll(".skc-setting-row").length, 0, "行式开关行已退役");
  } finally {
    panel?.dispose();
    g.restore();
  }
});

test("panel · 表面 data-surface 随视图切换：列表 / 详情 / 添加 / 设置（二级宽度由 CSS 展开）", () => {
  const g = withGlobals(async () => okJson({}));
  let panel = null;
  try {
    const h = g.h;
    h.setViewport(h.window, 1024, 768);
    const host = h.document.createElement("div");
    h.document.body.append(host);
    const shadow = host.attachShadow({ mode: "open" });
    const noop = () => {};
    const stubView = () => ({ el: h.document.createElement("div"), update() {}, dispose() {} });
    const store = {
      closePanel: noop, setCapsuleSymbol: noop, setPrivacy: noop, setShowAdd: noop,
      setShowSettings: noop, pollQuotes: noop, setQuotaMerge: noop, setHoldingsOnly: noop,
    };
    panel = createPanel({
      doc: h.document, win: h.window, store,
      views: { list: stubView(), detail: stubView(), add: stubView(), backup: stubView() },
    });
    shadow.append(panel.el);
    panel.openFrom({ left: 100, top: 200, width: 150, height: 26 });
    const base = SNAP().ui;
    panel.update(SNAP({ ui: { ...base, view: "list", showAdd: false, showSettings: false } }));
    assert.equal(panel.el.dataset.surface, "list", "列表 → 一级表面（360）");
    panel.update(SNAP({ ui: { ...base, view: "detail", detailId: "s1", showAdd: false, showSettings: false } }));
    assert.equal(panel.el.dataset.surface, "detail", "详情 → 二级表面（420）");
    panel.update(SNAP({ ui: { ...base, view: "list", showAdd: true, showSettings: false } }));
    assert.equal(panel.el.dataset.surface, "dialog", "添加对话框 → dialog 表面（360）");
    panel.update(SNAP({ ui: { ...base, view: "list", showAdd: false, showSettings: true } }));
    assert.equal(panel.el.dataset.surface, "dialog", "设置对话框 → dialog 表面（360）");
  } finally {
    panel?.dispose();
    g.restore();
  }
});
