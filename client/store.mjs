/**
 * 客户端状态存储（vanilla 订阅漏斗，无框架依赖）。
 *
 * 两类状态严格分离（需求 9.2）：
 *   - business：服务端实例数据（rev/settings/symbols）+ quotes —— 全访问端共享；
 *   - ui：纯界面偏好（上次市场、筛选、MA 显隐、胶囊标的）—— 按访问端 localStorage 独立。
 * 永不把业务数据写入 localStorage。
 *
 * 位置记忆已移出（vanilla 重写 Task 7）：胶囊坐标由 client/float-prefs.mjs +
 * 胶囊 DOM 持有（键 dsh-stock-kanban:float-position）；面板锚定胶囊即位置，
 * 无独立位置记忆。
 */

import { api } from "./api.mjs";
import { t, tErr } from "./i18n.mjs";
import { compareBySort } from "../src/model.mjs";
import { pollIntervalMs } from "../src/sessions.mjs";

const UI_KEY = "stock-kanban:ui:v1";
/** 落盘字段集（会话态 panelOpen/view/detailId/showAdd/showSettings/quotaCapable 不落盘；quotaMerge 第四轮起不落盘：设置开关已隐藏，每次加载默认合并） */
const UI_PERSIST_KEYS = ["lastMarket", "holdingsOnly", "maVisible", "capsuleSymbolId"];

const DEFAULT_UI = {
  panelOpen: false,
  view: "list", // 'list' | 'detail'（会话内状态；重开面板始终先列表）
  detailId: null,
  showAdd: false, // 会话态：添加对话框
  showSettings: false, // 会话态：设置对话框（备份与迁移）
  quotaCapable: false, // 会话态：quota-watch 嵌入能力在线（onCapabilityChange 驱动；footer 开关门控；不落盘）
  lastMarket: "cn",
  holdingsOnly: false,
  maVisible: { 5: true, 10: true, 20: true, 60: true },
  capsuleSymbolId: null, // null → 第一个标的
  quotaMerge: true, // 会话态：合并显示 quota（默认开、不落盘；设置开关已隐藏，第四轮 2026-11-10；仅能力在线时生效）
};

/** 读旧 ui:v1 时只取白名单键：退役的 pos/panelPos 与未知键一律忽略，不抛错 */
function loadUi(storage) {
  const ui = { ...DEFAULT_UI };
  try {
    const raw = storage.getItem(UI_KEY);
    if (!raw) return ui;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return ui;
    for (const key of UI_PERSIST_KEYS) {
      if (key in parsed) ui[key] = parsed[key];
    }
    return ui;
  } catch {
    return ui;
  }
}

/* ------------------------------------------------ 切片广播（渲染切片广播 Task 1） ------------------------------------------------ */

/** quotes 行指纹：剔除 fetchedAt 的稳定序列化（键排序；行引用相同则不必算）。 */
function rowFingerprint(row) {
  if (row == null || typeof row !== "object") return JSON.stringify(row ?? null);
  const clone = {};
  for (const k of Object.keys(row).sort()) {
    if (k === "fetchedAt") continue;
    clone[k] = row[k];
  }
  return JSON.stringify(clone);
}

/**
 * 实质变化判定（实施计划「接口契约」节）：
 *   quotes 行内容（fingerprint，剔 fetchedAt、quoteTime 计入）+ business.rev/loaded
 *   + ui 逐键 + quoteMeta.error + providers 引用 + toast 引用。
 * 全部相等 → 返回 null（调用方不 emit）；否则返回 { quotes:Set, business, ui:string[], quoteMetaError }。
 * providers 引用是例外通道：poll 响应每 tick 新引用 → 恒 emit（quotes 为空切片），B3 基线。
 */
function deriveChanged(prev, next) {
  const quotes = new Set();
  const ids = new Set([...Object.keys(prev.quotes ?? {}), ...Object.keys(next.quotes ?? {})]);
  for (const id of ids) {
    const a = prev.quotes?.[id];
    const b = next.quotes?.[id];
    if (a === b) continue;
    if (rowFingerprint(a) !== rowFingerprint(b)) quotes.add(id);
  }
  const business = prev.business?.rev !== next.business?.rev || prev.business?.loaded !== next.business?.loaded;
  const ui = [];
  const uiKeys = new Set([...Object.keys(prev.ui ?? {}), ...Object.keys(next.ui ?? {})]);
  for (const k of uiKeys) {
    if (prev.ui?.[k] !== next.ui?.[k]) ui.push(k);
  }
  const quoteMetaError = (prev.quoteMeta?.error ?? null) !== (next.quoteMeta?.error ?? null);
  const providersChanged = prev.providers !== next.providers;
  const toastChanged = prev.toast !== next.toast;
  // ADR-0010：纯 breadth 变化也 emit（header 60s 更新闭环）。按内容指纹而非引用比对（ADR-0004 追记，2026-12-07）：
  // /breadth 每 tick 响应都是新对象，引用比对 → 面板打开期间每拍 emit breadth 切片 → panel 判结构变化重建 chrome，
  // 「tick 不重建 chrome」被架空而测试全绿。指纹剔 fetchedAt（与 quotes 行同口径）：数字不动则静默。
  const breadthChanged = rowFingerprint(prev.breadth) !== rowFingerprint(next.breadth);
  if (quotes.size === 0 && !business && ui.length === 0 && !quoteMetaError && !providersChanged && !toastChanged && !breadthChanged) {
    return null;
  }
  return { quotes, business, ui, quoteMetaError, breadth: breadthChanged };
}

export function createStore(storage = window.localStorage, { onEvent } = {}) {
  let state = {
    business: { rev: 0, settings: { privacyMode: false }, symbols: [], driverKind: null, loaded: false },
    quotes: {}, // id → row
    quoteMeta: { fetchedAt: null, error: null },
    breadth: null, // 涨跌家数快照（ADR-0010；null=从未成功，header 回退原文案）
    ui: loadUi(storage),
    toast: null,
    providers: null,
  };
  const listeners = new Set();

  const persistUi = () => {
    try {
      const persisted = {};
      for (const key of UI_PERSIST_KEYS) persisted[key] = state.ui[key];
      storage.setItem(UI_KEY, JSON.stringify(persisted));
    } catch {
      /* localStorage 不可用（隐私模式等）：仅内存 */
    }
  };

  const set = (partial) => {
    const prev = state;
    state = { ...prev, ...partial };
    const changed = deriveChanged(prev, state);
    if (!changed) return; // 判定域全等：更新 state、不通知（changed 只随 emit 投递，不入 state）
    // 切片广播：对每个监听者投递浅拷贝副本携带 changed；state 本体与 getState()/订阅回放永不携带
    for (const l of [...listeners]) {
      try { l({ ...state, changed }); } catch { /* 订阅者异常不扩散 */ }
    }
  };
  const setUi = (partial) => {
    const ui = { ...state.ui, ...partial };
    set({ ui });
    persistUi();
  };

  /* ------------------------------------------------ 业务动作 */

  async function refreshState() {
    const data = await api.state();
    set({ business: { ...data, loaded: true } });
    // 胶囊标的若已被删除 → 回落排序后的第一个（A-H-U-C 组序 + sort 升序，即面板首行）
    const ui = state.ui;
    const ordered = [...data.symbols].sort(compareBySort);
    if (ui.capsuleSymbolId && !data.symbols.some((s) => s.id === ui.capsuleSymbolId)) {
      setUi({ capsuleSymbolId: ordered[0]?.id ?? null });
    } else if (!ui.capsuleSymbolId && data.symbols.length > 0) {
      setUi({ capsuleSymbolId: ordered[0].id });
    }
    return data;
  }

  async function mutate(action, { quiet = false } = {}) {
    // 统一变更入口：带 ifRev；409 版本冲突 → 刷新状态 + 明确提示（不静默覆盖）
    // quiet：失败由调用方自行呈现（添加对话框的内联错误/重复提示），不冒泡通用 toast
    try {
      const result = await action(state.business.rev);
      await refreshState();
      return { ok: true, result };
    } catch (e) {
      // 重复添加是业务冲突而非版本冲突：不刷新、不报「数据已被其他页面更新」（第三轮 2026-11-10）
      if (e.status === 409 && e.body?.error !== "duplicate") {
        await refreshState();
        setToast(t("toast.conflict"));
        return { ok: false, conflict: true, error: e };
      }
      if (!quiet) setToast(t("toast.op-failed", { e: tErr(e.body?.error, String(e?.message ?? e)) }));
      return { ok: false, error: e };
    }
  }

  // 添加失败由 add.mjs 呈现（重复/校验失败/通用错误各有内联或 toast 出口），此处静默
  const addSymbol = (market, code, patch, kind) => mutate((rev) => api.add(market, code, patch, rev, kind), { quiet: true });
  const updateSymbol = (id, patch) => mutate((rev) => api.update(id, patch, rev));
  const reorderSymbols = (market, orderedIds) => mutate((rev) => api.reorder(market, orderedIds, rev));
  // §12.56（2026-11-15 主人拍板）：6s 撤销退役——确认条已是真防线，短窗口+有损复原无实际受益人；
  // 删除成功仍给纯文本 toast 反馈，失败（含 409 conflict）沿用 mutate 自带的 conflict/op-failed toast
  const removeSymbol = async (id) => {
    const rec = state.business?.symbols?.find((s) => s.id === id) ?? null;
    const r = await mutate((rev) => api.remove(id, rev));
    if (r?.ok === true && rec) setToast(t("toast.removed", { name: rec.name }));
    return r;
  };
  const setPrivacy = (privacyMode) => mutate((rev) => api.setSettings({ privacyMode }, rev));
  // 涨跌语义档（ADR-0009 T7）：mutate 管道自带 rev 冲突刷新与失败 toast.op-failed（复用既有键，不新增）
  const setTrendColorMode = (trendColorMode) => mutate((rev) => api.setSettings({ trendColorMode }, rev));
  const setBreadthEnabled = (breadthEnabled) => mutate((rev) => api.setSettings({ breadthEnabled }, rev));   // ADR-0010
  const importBackup = (payload) => mutate((rev) => api.importBackup(payload, rev));

  /* ------------------------------------------------ 行情轮询 */

  let pollTimer = null;

  function quoteIdsFor(stateNow) {
    const { ui, business } = stateNow;
    if (ui.panelOpen) {
      if (ui.view === "detail" && ui.detailId) return [ui.detailId];
      const market = ui.lastMarket;
      const ids = business.symbols.filter((s) => s.market === market).map((s) => s.id);
      return ids.length > 0 ? ids : (ui.capsuleSymbolId ? [ui.capsuleSymbolId] : []);
    }
    const ids = new Set();
    if (ui.capsuleSymbolId) ids.add(ui.capsuleSymbolId);
    for (const s of business.symbols) {
      if (s.buyTarget != null || s.sellTarget != null) ids.add(s.id);
    }
    return [...ids];
  }

  async function pollQuotes() {
    const ids = quoteIdsFor(state);
    if (ids.length === 0) return;
    const full = state.ui.panelOpen && state.ui.view === "detail";
    try {
      const data = await api.quotes(ids, full);
      const quotes = { ...state.quotes };
      for (const [id, row] of Object.entries(data.rows ?? {})) quotes[id] = row;
      set({ quotes, providers: data.providers, quoteMeta: { fetchedAt: Date.now(), error: null } });
      try { onEvent?.("panel.quotes.ok"); } catch { /* 诊断不影响业务 */ }
    } catch (e) {
      set({ quoteMeta: { fetchedAt: state.quoteMeta.fetchedAt, error: String(e?.message ?? e) } });
      try { onEvent?.("panel.quotes.fail", { message: String(e?.message ?? e).slice(0, 120) }); } catch { /* 同上 */ }
    }
  }

  /** 涨跌家数（ADR-0010）：与 quotes 同节拍拉取；门=面板开+cn 活跃+开关开；失败保留旧值（无 stale 标记） */
  async function pollBreadth() {
    if (!state.ui.panelOpen) return;
    if (state.business.settings.breadthEnabled === false) return;
    // 不设开市闸：host 按交易日冻结/补取，闭市轮询打的是本地缓存（上游零流量）
    try {
      const data = await api.breadth();
      if (data?.breadth) set({ breadth: data.breadth });
    } catch { /* 失败保留旧值，无 stale 标记 */ }
  }

  /** 轮询间隔（§12.33）：随标的的开休市状态变化（任一市场开市：展开 15 秒 / 收起 30 秒；全部休市：60 秒） */
  function nextPollDelay() {
    const markets = quoteIdsFor(state).map((id) => String(id).split(":")[0]);
    return pollIntervalMs({ panelOpen: state.ui.panelOpen, markets, now: Date.now() });
  }
  function armPollTimer() {
    pollTimer = setTimeout(() => {
      pollTimer = null;
      if (typeof document !== "undefined" && document.hidden) return; // 隐藏期间停表，恢复可见时由 handleVisibility 重启
      pollQuotes();
      pollBreadth();
      armPollTimer();
    }, nextPollDelay());
  }
  function restartPolling() {
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    if (typeof document !== "undefined" && document.hidden) return; // 隐藏期间不轮询，恢复可见时重启
    armPollTimer();
    pollQuotes(); // 立即拉一次
    pollBreadth();
  }

  /* ------------------------------------------------ UI 动作 */

  function openPanel() {
    setUi({ panelOpen: true, view: "list", detailId: null, showAdd: false, showSettings: false }); // 每次从胶囊展开：先列表（4.2）
    restartPolling();
  }
  function closePanel() {
    setUi({ panelOpen: false, view: "list", detailId: null, showSettings: false });
    restartPolling();
  }
  function togglePanel() {
    if (state.ui.panelOpen) closePanel();
    else openPanel();
  }
  function openDetail(id) {
    setUi({ view: "detail", detailId: id }); // 返回列表时保留 lastMarket/holdingsOnly/滚动（列表不卸载）
    restartPolling();
  }
  function backToList() {
    setUi({ view: "list", detailId: null });
    restartPolling();
  }
  function setLastMarket(market) { setUi({ lastMarket: market }); restartPolling(); } // §12.33：切换市场标签即刻拉取该市场，轮询节奏随其开休市变化
  function setHoldingsOnly(v) { setUi({ holdingsOnly: v }); }
  function setMaVisible(v) { setUi({ maVisible: v }); }
  function setCapsuleSymbol(id) { setUi({ capsuleSymbolId: id }); }
  function setQuotaMerge(v) { setUi({ quotaMerge: v }); }
  function setQuotaCapable(v) { setUi({ quotaCapable: v }); }

  /** 默认窗口 3800ms 守卫 + 4000ms 定时（§12.56：撤销 action.ms 定制窗口随撤销退役而移除） */
  function setToast(text) {
    set({ toast: text ? { text, at: Date.now() } : null });
    if (text) {
      setTimeout(() => {
        if (state.toast && Date.now() - state.toast.at >= 3800) set({ toast: null });
      }, 4000);
    }
  }

  function setShowAdd(v) { setUi({ showAdd: v }); }
  function setShowSettings(v) { setUi({ showSettings: v }); }

  /** 页面可见性恢复：立即拉一次并重启轮询（后台节流后的追赶） */
  function handleVisibility() {
    if (!document.hidden) restartPolling();
  }

  /** 订阅漏斗：即刻回放当前快照一次；之后每次 set 收到新快照。返回止订函数。 */
  function subscribe(listener) {
    listeners.add(listener);
    try { listener(state); } catch { /* 回放异常不扩散 */ }
    return () => listeners.delete(listener);
  }
  function getState() {
    return state;
  }

  /** 释放：清轮询定时器与订阅者（Task 13 dispose 契约） */
  function dispose() {
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    listeners.clear();
  }

  return {
    subscribe, getState, dispose,
    refreshState, mutate, addSymbol, updateSymbol, reorderSymbols, removeSymbol, setPrivacy, setTrendColorMode, setBreadthEnabled, importBackup,
    pollQuotes, restartPolling, openPanel, closePanel, togglePanel, openDetail, backToList,
    setLastMarket, setHoldingsOnly, setMaVisible, setCapsuleSymbol,
    setQuotaMerge, setQuotaCapable,
    setToast, setShowAdd, setShowSettings, handleVisibility,
  };
}
