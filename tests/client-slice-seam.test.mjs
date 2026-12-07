/**
 * 变更切片 · 跨缝核对（ADR-0004 追记，2026-12-07）。
 *
 * 背景：deriveChanged（生产者，client/store.mjs）与 panel / list / detail / main 的结构门（消费者）
 * 此前各自有厚测试，缝上为零——要么只断言 store，要么把 changed 当字面量手搓给视图。
 * 2026-12-01 同日两起因此对 npm test 不可见：
 *   - holdingsOnly 漏 panel 结构键 → 退出筛选后 footer chip 卡死（97d7f72）；
 *   - breadth 每拍新引用 → 面板打开期间每拍重建 chrome（本文件第一条，探针实证后转绿）。
 *
 * 纪律：只走真实接口——真实 store（fetch 桩）→ main.mjs renderAll 同款扇出 → 真实视图；不手搓 changed。
 * 新增 ui 键必须在 MATRIX 登记一行（守卫在文件末尾）：真实 setter → 扇出 → 视图反应，漏门当场红。
 */
import test from "node:test";
import assert from "node:assert/strict";

import { createDomHarness } from "./helpers/dom-harness.mjs";
import { createStore } from "../client/store.mjs";
import { createPanel } from "../client/panel.mjs";
import { createList } from "../client/list.mjs";
import { createDetail } from "../client/detail.mjs";
import { createAdd } from "../client/add.mjs";
import { createBackup } from "../client/backup.mjs";
import { createCapsule } from "../client/capsule.mjs";
import { setLang } from "../client/i18n.mjs";

setLang("zh"); // node 默认解析为 en；本文件断言中文文案

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const A = { id: "cn:sh600519", market: "cn", code: "sh600519", name: "贵州茅台", sort: 1, quantity: 100, kind: "stock", quoteCurrency: "CNY" };
const B = { id: "cn:sz000001", market: "cn", code: "sz000001", name: "平安银行", sort: 2, quantity: null, kind: "stock", quoteCurrency: "CNY" };
const U = { id: "us:AAPL", market: "us", code: "AAPL", name: "Apple", sort: 1, quantity: null, kind: "stock", quoteCurrency: "USD" };
const SYMBOLS = [A, B, U];

const BREADTH_BASE = { up: 5, down: 6, flat: 7, total: 18, upRatio: 28, date: "2026-12-01", source: "sina" };

/**
 * 全局 fetch 桩：按前缀路由。breadth 每次响应都产出全新对象（与 res.json() 同构），
 * 内容由 fx.breadth() 决定——测试内可改内容以验证「真变仍更新」。
 */
function stubFetch() {
  const real = globalThis.fetch;
  const fx = { breadth: () => BREADTH_BASE, breadthCalls: 0 };
  globalThis.fetch = async (path) => {
    const p = String(path);
    const ok = (body) => ({ ok: true, status: 200, json: async () => body });
    if (p.startsWith("/stock-kanban/state")) {
      return ok({ rev: 1, settings: { privacyMode: false, trendColorMode: "red-up", breadthEnabled: true }, symbols: SYMBOLS, driverKind: "json" });
    }
    if (p.startsWith("/stock-kanban/quotes")) {
      return ok({ rows: { [A.id]: { id: A.id, status: "ok", price: 1688, changePercent: 1.2, name: A.name, quoteTime: "15:00:00", fetchedAt: Date.now() } }, providers: [] });
    }
    if (p.startsWith("/stock-kanban/breadth")) {
      fx.breadthCalls += 1;
      return ok({ breadth: { ...fx.breadth(), fetchedAt: fx.breadthCalls }, error: null });
    }
    if (p.startsWith("/stock-kanban/kline")) return ok({ candles: [], adjust: "none" });
    if (p.startsWith("/stock-kanban/minute")) return ok({ points: [], prevClose: null });
    throw new Error(`slice-seam: no route for ${p}`);
  };
  fx.restore = () => { globalThis.fetch = real; };
  return fx; // 必须返回原件：fetch 桩闭包读的是这个对象，测试内改 fx.breadth 才生效（副本会让「内容真变」段假红）
}

/**
 * 真实装配：store + 四视图 + panel + capsule（main.mjs mountKanban 同款构造参数），
 * 扇出照抄 main.mjs renderAll（capsule → [quota 槽] → panel → 开启上升沿 openFrom）。
 * quota 槽是 quota-embed 的替身：无 guest 时真实 quota-embed 的 applyEnabled(false) 只 stopEngage、
 * 无 DOM 后果（engage 路径由 client-quota-embed.test 覆盖）；替身只记录缝上交付。
 */
function setupSeam() {
  const h = createDomHarness();
  const prev = { document: globalThis.document, window: globalThis.window, localStorage: globalThis.localStorage };
  globalThis.document = h.document; // detail / add / backup 经全局 document 建节点
  globalThis.window = h.window;
  globalThis.localStorage = h.localStorage;
  const fx = stubFetch();

  const host = h.document.createElement("div");
  h.document.body.append(host);
  const shadow = host.attachShadow({ mode: "open" });
  const stack = h.document.createElement("div");
  stack.className = "skc-stack";
  shadow.append(stack);

  const store = createStore(h.localStorage, { onEvent: () => {} });
  const delivered = []; // [槽位, changed.ui, ui]——缝上交付记录
  const views = {
    list: createList({ store }),
    detail: createDetail({ store, win: h.window }),
    add: createAdd({ store }),
    backup: createBackup({ store }),
  };
  const panel = createPanel({ doc: h.document, win: h.window, store, views });
  shadow.append(panel.el);
  const capsule = createCapsule({
    doc: h.document,
    win: h.window,
    storage: h.localStorage,
    shadow,
    store,
    onTogglePanel: () => store.togglePanel(),
    onQuotaTap: () => {},
    onPositionPersisted: () => {},
  });
  stack.append(capsule.el);
  const quotaSlot = {
    update: (s) => { if (s?.changed) delivered.push(["quota", s.changed.ui, s.ui]); },
    dispose: () => {},
  };

  let wasOpen = false;
  const seam = { breadthEmits: 0 }; // changed.breadth === true 的 emit 次数（生产者侧判定的可观测面）
  const renderAll = (snapshot) => {
    if (snapshot?.changed?.breadth === true) seam.breadthEmits += 1;
    capsule.update(snapshot);
    quotaSlot.update(snapshot);
    panel.update(snapshot);
    const isOpenNow = snapshot?.ui?.panelOpen === true; // main.mjs：开启上升沿以胶囊矩形锚定
    if (isOpenNow && !wasOpen) panel.openFrom(capsule.el.getBoundingClientRect(), capsule.el.getBoundingClientRect());
    wasOpen = isOpenNow;
  };
  const unsub = store.subscribe(renderAll);

  const ctx = {
    h, store, views, panel, capsule, fx, delivered, seam,
    rowIds: () => [...views.list.el.querySelectorAll(".skc-row")].map((r) => r.dataset.id),
    pickerOptions: () => [...panel.el.querySelectorAll("select.skc-select option")],
    headerText: () => panel.el.querySelector(".skc-header-meta")?.textContent ?? "",
    holdingsBtn: () => panel.el.querySelector(".skc-footer button[aria-pressed]"),
    capsuleName: () => capsule.el.querySelector(".skc-capsule-name")?.textContent ?? "",
    listLayer: () => views.list.el.parentElement,
    detailLayer: () => views.detail.el.parentElement,
    addLayer: () => views.add.el.closest(".skc-dialog-layer"),
    settingsLayer: () => views.backup.el.closest(".skc-dialog--settings"),
    detailTitle: () => views.detail.el.querySelector(".skc-detail-title")?.textContent ?? "",
    maChip: (p) => [...views.detail.el.querySelectorAll(".skc-ma-chip")].find((c) => c.textContent === `MA${p}`) ?? null,
    lastDelivered: (slot) => delivered.filter((d) => d[0] === slot).at(-1) ?? null,
    teardown: () => {
      unsub();
      store.dispose(); // 清轮询定时器（AGENTS：openPanel/轮询类测试末尾必 dispose，否则事件循环挂起）
      for (const v of Object.values(views)) v.dispose();
      panel.dispose();
      capsule.dispose();
      quotaSlot.dispose();
      fx.restore();
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete globalThis[k];
        else globalThis[k] = v;
      }
      h.cleanup();
    },
  };
  return ctx;
}

async function withSeam(fn) {
  const ctx = setupSeam();
  try {
    await ctx.store.refreshState();
    return await fn(ctx);
  } finally {
    ctx.teardown();
  }
}

/* ------------------------------------------------ 红测试①：breadth 切片 */

test("切片 · breadth 同内容两拍不重建 chrome；内容真变仍更新（ADR-0004 §3：tick 不重建 chrome）", async () => {
  await withSeam(async (ctx) => {
    ctx.store.openPanel(); // → restartPolling → 立即 pollQuotes + pollBreadth（第 1 拍：breadth 首到）
    await sleep(40);
    assert.ok(ctx.headerText().includes("涨 5"), "前置：header 已显示涨跌家数");
    assert.equal(ctx.seam.breadthEmits, 1, "前置：breadth 首到（null → 对象）emit 一次");
    const before = ctx.pickerOptions();
    assert.ok(before.length >= 2, "前置：picker 已建 option");

    ctx.store.restartPolling(); // 第 2 拍：响应为新对象、内容逐字段相同
    await sleep(40);
    assert.equal(ctx.seam.breadthEmits, 1, "同内容 breadth：生产者不 emit（此前按引用比对每拍 emit）");
    const after = ctx.pickerOptions();
    assert.equal(after.length, before.length, "tick 后 option 数不变");
    assert.ok(after.every((o, i) => o === before[i]), "同内容 breadth tick：option 节点身份不变（chrome 不重建；此前每拍重建）");

    ctx.fx.breadth = () => ({ ...BREADTH_BASE, up: 7, down: 4, flat: 7, upRatio: 39 }); // 内容真变
    ctx.store.restartPolling();
    await sleep(40);
    assert.equal(ctx.seam.breadthEmits, 2, "内容真变 → emit 一次");
    assert.ok(ctx.headerText().includes("涨 7") && ctx.headerText().includes("39%"), "内容真变 → header 更新");
  });
});

/* ------------------------------------------------ 红测试②：ui 键 × 视图反应矩阵 */

const MATRIX = [
  {
    key: "panelOpen", owners: "panel（开启上升沿 / 收起同步）+ capsule（aria-expanded）",
    run(ctx) {
      ctx.store.openPanel();
      assert.equal(ctx.panel.el.hidden, false, "上升沿经 openFrom 开启");
      assert.equal(ctx.capsule.el.getAttribute("aria-expanded"), "true");
      ctx.store.closePanel();
      assert.equal(ctx.panel.el.hidden, true, "closePanel → panel.update 同步收起");
      assert.equal(ctx.capsule.el.getAttribute("aria-expanded"), "false");
    },
  },
  {
    key: "view", owners: "panel（data-surface + 两层 hidden）",
    run(ctx) {
      ctx.store.openPanel();
      ctx.store.openDetail(A.id);
      assert.equal(ctx.panel.el.dataset.surface, "detail");
      assert.equal(ctx.listLayer().hidden, true);
      assert.equal(ctx.detailLayer().hidden, false);
      ctx.store.backToList();
      assert.equal(ctx.panel.el.dataset.surface, "list");
      assert.equal(ctx.listLayer().hidden, false);
    },
  },
  {
    key: "detailId", owners: "detail（骨架按标的重建）",
    run(ctx) {
      ctx.store.openPanel();
      ctx.store.openDetail(A.id);
      assert.equal(ctx.detailTitle(), A.name);
      ctx.store.openDetail(B.id);
      assert.equal(ctx.detailTitle(), B.name, "detailId 变化 → 标题随新标的");
    },
  },
  {
    key: "showAdd", owners: "panel（addLayer.hidden + dialog 表面）",
    run(ctx) {
      ctx.store.openPanel();
      assert.equal(ctx.addLayer().hidden, true);
      ctx.store.setShowAdd(true);
      assert.equal(ctx.addLayer().hidden, false);
      assert.equal(ctx.panel.el.dataset.surface, "dialog");
      ctx.store.setShowAdd(false);
      assert.equal(ctx.addLayer().hidden, true);
    },
  },
  {
    key: "showSettings", owners: "panel（settingsLayer.hidden + dialog 表面）",
    run(ctx) {
      ctx.store.openPanel();
      assert.equal(ctx.settingsLayer().hidden, true);
      ctx.store.setShowSettings(true);
      assert.equal(ctx.settingsLayer().hidden, false);
      assert.equal(ctx.panel.el.dataset.surface, "dialog");
    },
  },
  {
    key: "lastMarket", owners: "list（按市场重建行）",
    run(ctx) {
      ctx.store.openPanel();
      assert.deepEqual(ctx.rowIds(), [A.id, B.id]);
      ctx.store.setLastMarket("us");
      assert.deepEqual(ctx.rowIds(), [U.id], "lastMarket 变化 → 行集随市场");
    },
  },
  {
    key: "holdingsOnly", owners: "list（筛选）+ panel（footer 图标/chip 互切）——12-01 chip 卡死事故位",
    run(ctx) {
      ctx.store.openPanel();
      ctx.store.setHoldingsOnly(true);
      assert.deepEqual(ctx.rowIds(), [A.id], "list 门：只剩有持仓行");
      assert.equal(ctx.holdingsBtn().getAttribute("aria-pressed"), "true");
      assert.ok(ctx.holdingsBtn().classList.contains("skc-toggle-chip"), "panel 门：开态换文字 chip");
      ctx.store.setHoldingsOnly(false);
      assert.deepEqual(ctx.rowIds(), [A.id, B.id]);
      assert.equal(ctx.holdingsBtn().getAttribute("aria-pressed"), "false");
      assert.equal(ctx.holdingsBtn().classList.contains("skc-toggle-chip"), false, "关态还原图标（v1.8 实录：漏键致退出筛选后 chip 卡死）");
    },
  },
  {
    key: "maVisible", owners: "detail（第二道门：paintPeriodMeta 活区重画图例）",
    run(ctx) {
      ctx.store.openPanel();
      ctx.store.openDetail(A.id);
      // 默认分时档的指标行是「昨收」图例（detail.mjs：period 初值 "minute"）；MA 图例只在 K 线档——按真实用户路径切档
      const klineTab = [...ctx.views.detail.el.querySelectorAll(".skc-period")].find((b) => !b.classList.contains("skc-tab-active"));
      klineTab.click();
      assert.ok(ctx.maChip(5) && !ctx.maChip(5).classList.contains("skc-ma-off"));
      ctx.store.setMaVisible({ 5: false, 10: true, 20: true, 60: true });
      assert.equal(ctx.maChip(5)?.classList.contains("skc-ma-off"), true, "MA5 关 → 图例芯片标 off");
      assert.equal(ctx.maChip(10)?.classList.contains("skc-ma-off"), false);
    },
  },
  {
    key: "capsuleSymbolId", owners: "capsule（标的名，恒活区）+ panel（picker 选中项）",
    run(ctx) {
      ctx.store.openPanel();
      assert.equal(ctx.capsuleName(), A.name, "前置：胶囊默认取排序首行");
      ctx.store.setCapsuleSymbol(B.id);
      assert.equal(ctx.capsuleName(), B.name, "胶囊标的名随 capsuleSymbolId");
      assert.equal(ctx.panel.el.querySelector("select.skc-select").value, B.id, "picker 选中项随 capsuleSymbolId");
    },
  },
  {
    key: "quotaMerge", owners: "quota-embed（applyEnabled；无 guest 时无 DOM 后果，此处钉扇出交付）",
    run(ctx) {
      ctx.store.openPanel();
      ctx.store.setQuotaMerge(false);
      const d = ctx.lastDelivered("quota");
      assert.deepEqual(d?.[1], ["quotaMerge"], "切片只含 quotaMerge");
      assert.equal(d?.[2]?.quotaMerge, false);
    },
  },
  {
    // 2026-12-07 核对发现：quotaCapable 今日无 DOM 读者——panel 把它列为结构键却在 render 里不读（空重建），
    // store.mjs 注释所称「footer 开关门控」已不存在。本行只钉键在集合内且随切片交付；是否退役该键待定夺。
    key: "quotaCapable", owners: "（今日无 DOM 读者）",
    run(ctx) {
      ctx.store.openPanel();
      ctx.store.setQuotaCapable(true);
      const d = ctx.lastDelivered("quota");
      assert.deepEqual(d?.[1], ["quotaCapable"]);
      assert.equal(d?.[2]?.quotaCapable, true);
    },
  },
];

for (const row of MATRIX) {
  test(`矩阵 · ${row.key}：真实 setter → 扇出 → ${row.owners}`, async () => {
    await withSeam((ctx) => { row.run(ctx); });
  });
}

test("守卫：DEFAULT_UI 每个键都登记了矩阵行（新增 ui 键 = 加一行，漏门当场红）", () => {
  const s = createStore({ getItem: () => null, setItem: () => {}, removeItem: () => {} }, {});
  const keys = Object.keys(s.getState().ui);
  s.dispose();
  assert.deepEqual(
    MATRIX.map((r) => r.key).sort(),
    keys.sort(),
    "client/store.mjs 的 ui 键集与 MATRIX 行不一致：新增 ui 键须登记一行（真实 setter → 扇出 → 读该键的视图有反应）",
  );
});
