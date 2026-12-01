/**
 * 面板框架（vanilla）：头部只留标题+计数/错误状态；关闭按钮与刷新类动作集中在
 * footer（胶囊标的 picker 保留在 footer）。列表层常驻保上下文、详情覆盖层、
 * 添加/设置对话框、toast 均在面板内渲染。
 * 弹出几何对齐 quota-watch placePanel（机制），方向轴保留 stock 域垂直弹出：
 * 锚定胶囊下方优先、空间不足翻上方；水平/顶部钳位含安全区与标题栏带；
 * ≤480px 转底部 sheet；Esc/外点关闭。面板头拖动与 panelPos 不复存在
 * （锚定即位置）。
 */

import { t } from "./i18n.mjs";
import { iconEl } from "./icons.mjs";
import { fmtPct } from "./fmt.mjs";
import { MARGIN, titlebarTopInset } from "./float-prefs.mjs";
import { parseInset } from "./drag.mjs";
import { MARKETS } from "../src/identity.mjs";
import { compareBySort, normalizeTrendColorMode } from "../src/model.mjs";
import { VERSION_LABEL } from "./version.mjs";

const ZERO_INSETS = { left: 0, right: 0, top: 0, bottom: 0 };
const WIDTH_FALLBACK = 360; // 与 styles.mjs 的面板宽度一致（offsetWidth 为 0 时的回退；第四轮 2026-11-10 由 320 调宽）
const HEIGHT_FALLBACK = 160;

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

// 东八区今天（YYYY-MM-DD）：涨跌家数日期线索的比较基准（与 src/breadth.mjs 的 cnDate 同口径）
const cnToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date());

export function createPanel({ doc, win, store, views }) {
  let disposed = false;
  let open = false;
  let segRect = null; // S8：分区矩形（水平推出的锚定依据）
  let capsuleRect = null; // S8：胶囊矩形（顶边与垂直回退的锚定依据）
  let safeProbe = null;
  let snapshot = null;
  let addWasShown = false; // 添加对话框上升沿：交给 add 视图聚焦搜索框
  let prevToast = null; // toast 轻路径参照（渲染切片广播 Task 4：引用比对，quotes-only tick 也能刷新）

  const el = doc.createElement("div");
  el.className = "skc-panel";
  el.setAttribute("role", "dialog");
  el.hidden = true;

  /* ---------------- insets 探针（随面板所在 root；safe-area + 标题栏带） ---------------- */

  const getSafeProbe = () => {
    if (safeProbe) return safeProbe;
    try {
      const root = el.getRootNode();
      if (root && typeof root.append === "function" && root !== doc) {
        safeProbe = doc.createElement("div");
        safeProbe.style.cssText =
          "position:fixed;visibility:hidden;pointer-events:none;width:0;height:0;overflow:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);";
        root.append(safeProbe);
      }
    } catch {
      safeProbe = null;
    }
    return safeProbe;
  };

  const readTitlebarInset = () => {
    try {
      const html = doc.documentElement;
      return titlebarTopInset({
        titlebar: html.hasAttribute("data-windows-titlebar"),
        fullscreen: html.hasAttribute("data-fullscreen"),
        height: parseInset(
          win.getComputedStyle(html)?.getPropertyValue("--dsh-windows-titlebar-height"),
        ),
      });
    } catch {
      return 0;
    }
  };

  const readInsets = () => {
    const probe = getSafeProbe();
    if (!probe) return ZERO_INSETS;
    try {
      const style = win.getComputedStyle(probe);
      return {
        top: Math.max(parseInset(style?.paddingTop), readTitlebarInset()),
        right: parseInset(style?.paddingRight),
        bottom: parseInset(style?.paddingBottom),
        left: parseInset(style?.paddingLeft),
      };
    } catch {
      return ZERO_INSETS;
    }
  };

  /* ---------------- 弹出几何（垂直方向为 stock 域保留） ---------------- */

  const placePanel = () => {
    if (!open) return;
    const vw = win.innerWidth ?? 1024;
    const vh = win.innerHeight ?? 768;
    if (vw <= 480) {
      // 窄视口：底部 sheet，CSS 定位，丢弃内联锚定坐标
      el.classList.add("skc-panel--sheet");
      el.style.left = "";
      el.style.top = "";
      el.style.maxHeight = "";
      return;
    }
    el.classList.remove("skc-panel--sheet");
    const insets = readInsets();
    // 最大高度按实际视口与安全区计算（不依赖 CSS 的 100dvh）：卡片任何时候都不越出可见区域（第 11 轮）
    el.style.maxHeight = `${Math.max(160, Math.round(vh - 2 * MARGIN - insets.top - insets.bottom))}px`;
    const width = el.offsetWidth || WIDTH_FALLBACK;
    const height = el.offsetHeight || HEIGHT_FALLBACK;
    const minLeft = MARGIN + insets.left;
    const maxLeft = vw - width - MARGIN - insets.right;
    const anchored = segRect != null;
    const cap = capsuleRect ?? { left: vw - width - MARGIN, top: MARGIN, width: 0, height: 0 };
    const seg = segRect ?? cap;
    // 水平推出（S8）：优先右侧 segRect.right + 8；放不下则左侧 segRect.left − width − 8
    let left = null;
    if (anchored) {
      const rightLeft = seg.left + seg.width + 8;
      const leftLeft = seg.left - width - 8;
      if (rightLeft <= maxLeft) left = rightLeft;
      else if (leftLeft >= minLeft) left = leftLeft;
    }
    let top;
    if (left !== null) {
      top = cap.top; // 顶边与胶囊对齐（capsuleRect.top），再钳位
    } else {
      // 回退（S8）：两侧都放不下 → 沿用垂直逻辑（下方优先，翻上方），锚点取 capsuleRect
      left = cap.left;
      top = cap.top + cap.height + 8; // 下方优先
      if (top + height > vh - MARGIN) top = cap.top - height - 8; // 空间不足翻上方
    }
    left = clamp(left, minLeft, maxLeft);
    top = clamp(top, MARGIN + insets.top, vh - height - MARGIN);
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  };

  /* ---------------- 滚动提示（第 10 轮，2026-11-10）：可滚区域内容未到底时底部渐隐（class skc-scroll-more）；到底或无溢出即撤掉 ---------------- */

  const SCROLL_CUE_SEL = ".skc-rows, .skc-layer-detail, .skc-dialog-scroll";
  const cueOf = (node) => {
    node.classList.toggle("skc-scroll-more", node.scrollHeight - node.clientHeight - node.scrollTop > 8); // 不足 8px 的溢出视为已完整显示
  };
  const refreshScrollCues = () => {
    for (const node of el.querySelectorAll(SCROLL_CUE_SEL)) cueOf(node);
  };
  // 滚动事件不冒泡：在面板根上捕获阶段统一接收（列表 / 详情重绘后节点会换，不逐个绑定）
  el.addEventListener("scroll", (event) => {
    const node = event.target;
    if (node?.matches?.(SCROLL_CUE_SEL)) cueOf(node);
  }, { capture: true, passive: true });
  // 面板尺寸变化（内容变高 / 变矮：日 K 多出均线行、图表异步到达、添加对话框候选变多）时重新定位，保证整卡仍在视口内（第 11 轮）
  const sizeObserver = typeof win.ResizeObserver === "function" ? new win.ResizeObserver(() => placePanel()) : null;
  sizeObserver?.observe(el);
  // 内容变化时刷新滚动提示；没有 ResizeObserver 的环境用子树变化回退重新定位
  const cueObserver = typeof win.MutationObserver === "function"
    ? new win.MutationObserver(() => {
      refreshScrollCues();
      if (!sizeObserver) placePanel();
    })
    : null;
  cueObserver?.observe(el, { childList: true, subtree: true, characterData: true });

  const onResize = () => {
    placePanel();
    refreshScrollCues();
  };

  /* ---------------- 关闭语义：Esc / 外点 ---------------- */

  const onKeydown = (event) => {
    if (!open || event.key !== "Escape") return;
    const ui = snapshot?.ui ?? {};
    if (ui.showAdd) {
      store.setShowAdd(false);
      return;
    }
    if (ui.showSettings) {
      store.setShowSettings(false);
      return;
    }
    close();
  };

  const onDocPointerDown = (event) => {
    if (!open) return;
    let path;
    try {
      path = event.composedPath();
    } catch {
      return; // 无法判定路径时不误关
    }
    if (path.includes(el)) return;
    // S6b（Q14/Q15=A）：胶囊按压不算外点，由胶囊点击完成切换；额度段按压仍是外点（不豁免）
    const onCapsule = path.some((n) => n?.dataset?.dshStockKanbanCapsule !== undefined);
    const onQuotaSeg = path.some((n) => n?.dataset?.seg === "quota");
    if (onCapsule && !onQuotaSeg) return;
    close();
  };

  doc.addEventListener("keydown", onKeydown);
  doc.addEventListener("pointerdown", onDocPointerDown);
  win.addEventListener("resize", onResize);

  /* ---------------- 结构 ---------------- */

  const header = doc.createElement("div");
  header.className = "skc-header";
  const title = doc.createElement("span");
  title.className = "skc-title";
  title.textContent = t("app.title");
  const headerMeta = doc.createElement("span");
  headerMeta.className = "skc-header-meta";
  // 关闭钮对齐 qw .dqw-panel-close：面板右上 24×24 ghost（footer 不再放关闭）
  const headerClose = doc.createElement("button");
  headerClose.className = "skc-icon-btn";
  headerClose.type = "button";
  headerClose.dataset.action = "close";
  headerClose.append(iconEl(doc, "close"));
  headerClose.title = t("app.collapse");
  headerClose.setAttribute("aria-label", t("app.collapse"));
  headerClose.addEventListener("click", () => close());
  const headerSpacer = doc.createElement("span");
  headerSpacer.className = "skc-spacer";
  header.append(title, headerMeta, headerSpacer, headerClose);

  const body = doc.createElement("div");
  body.className = "skc-body";
  // 列表常驻挂载：详情是覆盖层 → 返回时市场/筛选/滚动全部保留（4.3）
  const listLayer = doc.createElement("div");
  listLayer.className = "skc-layer";
  listLayer.append(views.list.el);
  const detailLayer = doc.createElement("div");
  detailLayer.className = "skc-layer skc-layer-detail";
  detailLayer.hidden = true;
  detailLayer.append(views.detail.el);
  body.append(listLayer, detailLayer);

  const footer = doc.createElement("div");
  footer.className = "skc-footer";
  const footerMain = doc.createElement("div");
  footerMain.className = "skc-footer-main";
  const pickerLabel = doc.createElement("label");
  pickerLabel.className = "skc-capsule-picker";
  const pickerLabelText = doc.createElement("span");
  pickerLabelText.textContent = t("picker.label");
  pickerLabel.append(pickerLabelText);
  const pickerSelect = doc.createElement("select");
  pickerSelect.className = "skc-select";
  pickerSelect.addEventListener("change", () => store.setCapsuleSymbol(pickerSelect.value));
  pickerLabel.append(pickerSelect);

  /** 图标钮（icons.mjs 线性 SVG；aria-label 承载可读名，label 形参已随 emoji 字形一并退役） */
  const makeFooterButton = (action, titleText, onClick, iconName) => {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "skc-icon-btn";
    btn.dataset.action = action;
    btn.append(iconEl(doc, iconName));
    if (titleText) {
      btn.title = titleText;
      btn.setAttribute("aria-label", titleText);
    }
    btn.addEventListener("click", onClick);
    return btn;
  };
  /** 持仓开关（原隐私位，2026-11-10：隐私功能自 UI 退役）：与列表筛选同源 ui.holdingsOnly */
  const holdingsBtn = makeFooterButton("holdings", t("list.holdings-only"), () => {
    const on = snapshot?.ui?.holdingsOnly === true;
    store.setHoldingsOnly(!on);
  }, "wallet");
  /** 开态文字 chip（评审 P1 第二通道）：与 icon 互斥渲染，replaceChildren 于结构渲染时同步 */
  const holdingsChipEl = () => {
    const chip = doc.createElement("span");
    chip.className = "skc-holdings-chip";
    chip.textContent = t("list.holdings-chip");
    return chip;
  };
  const addBtn = makeFooterButton("add", t("add.title"), () => store.setShowAdd(true), "plus");
  const settingsBtn = makeFooterButton("settings", t("app.settings"), () => store.setShowSettings(true), "settings");
  // 第 13 轮（2026-11-15）：手动刷新钮退役——与 15 秒自动轮询/可见性恢复/切市场即时拉取冗余（评审 P2-5）

  footerMain.append(pickerLabel, holdingsBtn, addBtn, settingsBtn);
  footer.append(footerMain);

  // 对话框层（面板内渲染）
  const addLayer = doc.createElement("div");
  addLayer.className = "skc-dialog-layer";
  addLayer.hidden = true;
  addLayer.append(views.add.el);

  const settingsLayer = doc.createElement("div");
  settingsLayer.className = "skc-dialog skc-dialog--settings";
  settingsLayer.hidden = true;
  const settingsHead = doc.createElement("div");
  settingsHead.className = "skc-dialog-head";
  const settingsTitle = doc.createElement("span");
  settingsTitle.className = "skc-section-title skc-dialog-title";
  settingsTitle.textContent = t("app.settings");
  const settingsSpacer = doc.createElement("span");
  settingsSpacer.className = "skc-spacer";
  // 版本号上移标题右侧（critique 方案 C）：脚注只留延迟句
  const settingsVersion = doc.createElement("span");
  settingsVersion.className = "skc-setting-version";
  settingsVersion.textContent = VERSION_LABEL.replace(/^dsh-stock-kanban\s*/, "");
  settingsVersion.title = VERSION_LABEL;
  const settingsClose = doc.createElement("button");
  settingsClose.className = "skc-icon-btn";
  settingsClose.type = "button";
  settingsClose.append(iconEl(doc, "close"));
  settingsClose.setAttribute("aria-label", t("app.close")); // 对话框语境是关闭不是收起（评审 P3）
  settingsClose.addEventListener("click", () => store.setShowSettings(false));
  settingsHead.append(settingsTitle, settingsVersion, settingsSpacer, settingsClose);

  /* 涨跌配色组（ADR-0009 T7）：竖排 radio 三行、每行内嵌真实预览（fmtPct 真渲染，恒真色对不随当前档位翻；
     行3「同涨不同色」沪红/美绿）。写入走 store.setTrendColorMode（mutate 包装：rev 冲突自动刷新、
     失败自动复用 toast.op-failed——评审建议 2）；与备份区之间由 .skc-settings-body > * + * 既有 hairline 分隔 */
  const colorsemWrap = doc.createElement("div");
  colorsemWrap.className = "skc-colorsem-wrap";
  const colorsemTitle = doc.createElement("div");
  colorsemTitle.className = "skc-colorsem-title";
  const colorsemGroup = doc.createElement("div");
  colorsemGroup.className = "skc-colorsem";
  colorsemGroup.setAttribute("role", "radiogroup");
  const COLORSEM_OPTIONS = [
    { mode: "red-up", label: "colorsem.mode.redup", sub: "colorsem.sub.redup" },
    { mode: "green-up", label: "colorsem.mode.greenup", sub: "colorsem.sub.greenup" },
    { mode: "native", label: "colorsem.mode.native" }, // 无副标（2026-11-16 目验迭代 3）：三卡等高饱满，原生卡由沪/美双行预览自证
  ];
  const cspSpan = (cls, v) => {
    const sp = doc.createElement("span");
    sp.className = cls;
    sp.textContent = fmtPct(v);
    return sp;
  };
  const tagSpan = (key) => {
    const sp = doc.createElement("span");
    sp.className = "skc-colorsem-tag";
    sp.dataset.tagKey = key;
    return sp; // 文案随语言切换在 patchColorsem 重套
  };
  const colorsemRows = COLORSEM_OPTIONS.map((opt) => {
    const row = doc.createElement("button");
    row.type = "button";
    row.className = "skc-colorsem-row";
    row.tabIndex = -1;   // roving tabindex：选中项 0、其余 -1（patchColorsem 维护）
    row.setAttribute("role", "radio");
    row.setAttribute("aria-checked", "false");
    row.dataset.mode = opt.mode;
    const head = doc.createElement("span");
    head.className = "skc-colorsem-head";
    const dot = doc.createElement("span");
    dot.className = "skc-colorsem-dot";
    const labelEl = doc.createElement("span");
    labelEl.className = "skc-colorsem-label";
    labelEl.dataset.key = opt.label;
    head.append(dot, labelEl);
    row.append(head); // 选择框（radio+label）恒为卡内首行（2026-11-17 统一目验）：与原生卡同构，副标降为第二行
    if (opt.sub) {
      const subEl = doc.createElement("span");
      subEl.className = "skc-colorsem-sub";
      subEl.dataset.key = opt.sub;
      row.append(subEl);
    }
    const preview = doc.createElement("span");
    preview.className = "skc-colorsem-preview";
    const line = (children) => {
      const ln = doc.createElement("span");
      ln.className = "skc-colorsem-line";
      ln.append(...children);
      return ln;
    };
    if (opt.mode === "native") {
      // 同涨不同色：沪样红、美样绿，两行纵排（窄卡内放不下同排）
      preview.append(line([tagSpan("colorsem.tag.cn"), cspSpan("skc-csp-red", 2.35)]), line([tagSpan("colorsem.tag.us"), cspSpan("skc-csp-green", 2.35)]));
    } else {
      preview.append(line([
        cspSpan(opt.mode === "red-up" ? "skc-csp-red" : "skc-csp-green", 2.35),
        cspSpan(opt.mode === "red-up" ? "skc-csp-green" : "skc-csp-red", -1.8),
      ]));
    }
    row.append(preview);
    row.addEventListener("click", () => store.setTrendColorMode(opt.mode));
    colorsemGroup.append(row);
    return { row, opt };
  });
  colorsemWrap.append(colorsemTitle, colorsemGroup);

  /* 涨跌家数开关（ADR-0010）：默认开；类名复用既有设置区类；aria 随快照刷新（patchBreadth） */
  /* 涨跌家数区（critique 方案 A）：组标题 + 整行可点开关行（min-height 40、真·弱化提示、勾选框钉右） */
  const breadthWrap = doc.createElement("div");
  breadthWrap.className = "skc-breadth-sec";
  const breadthSecTitle = doc.createElement("div");
  breadthSecTitle.className = "skc-colorsem-title";
  breadthSecTitle.textContent = t("breadth.section");
  const breadthSwitch = doc.createElement("button");
  breadthSwitch.type = "button";
  breadthSwitch.className = "skc-breadth-switch";
  breadthSwitch.dataset.action = "breadth-toggle";
  breadthSwitch.setAttribute("role", "checkbox");
  breadthSwitch.setAttribute("aria-checked", "true");
  const breadthMain = doc.createElement("span");
  breadthMain.className = "skc-breadth-switch-main";
  const breadthSwitchTitle = doc.createElement("span");
  breadthSwitchTitle.className = "skc-breadth-switch-title";
  breadthSwitchTitle.textContent = t("breadth.enabled");
  const breadthHint = doc.createElement("span");
  breadthHint.className = "skc-setting-footnote skc-setting-footnote--weak";   // 基类补齐（critique #2：漏基类致提示与标题同重）
  breadthHint.textContent = t("breadth.enabled.hint");
  breadthMain.append(breadthSwitchTitle, breadthHint);
  const breadthCheck = doc.createElement("span");
  breadthCheck.className = "skc-breadth-check";
  breadthCheck.setAttribute("aria-hidden", "true");   // 勾选视觉由 role=checkbox 的行承担
  breadthSwitch.append(breadthMain, breadthCheck);
  breadthSwitch.addEventListener("click", () => store.setBreadthEnabled(snapshot?.business?.settings?.breadthEnabled !== true));
  breadthWrap.append(breadthSecTitle, breadthSwitch);

  /* 备份区（critique 方案 C）：组标题 + 一行折叠（导出直下、导入展开） + 可展开体（views.backup 全链不动） */
  const backupWrap = doc.createElement("div");
  backupWrap.className = "skc-backup-sec";
  const backupSecTitle = doc.createElement("div");
  backupSecTitle.className = "skc-colorsem-title";
  backupSecTitle.textContent = t("backup.section");
  const backupRow = doc.createElement("div");
  backupRow.className = "skc-backup-row";
  const backupExportBtn = doc.createElement("button");
  backupExportBtn.type = "button";
  backupExportBtn.className = "skc-backup-textbtn";
  backupExportBtn.textContent = t("backup.export");
  const backupImportBtn = doc.createElement("button");
  backupImportBtn.type = "button";
  backupImportBtn.className = "skc-backup-textbtn";
  backupImportBtn.textContent = t("backup.import");
  const backupWarnDot = doc.createElement("span");
  backupWarnDot.className = "skc-warn-dot";
  backupWarnDot.hidden = true;   // 告警还原为常显文案行（主人拍板 2026-12-01：黄点悬停太隐蔽），元素退役留位
  backupRow.append(backupExportBtn, backupImportBtn);
  const backupWarnLine = doc.createElement("div");
  backupWarnLine.className = "skc-warn-text skc-backup-warnline";
  backupWarnLine.textContent = t("backup.import.hint");   // 常显安全警示（浅色对比已修）
  const backupBody = doc.createElement("div");
  backupBody.className = "skc-backup-body";
  backupBody.hidden = true;
  backupBody.append(views.backup.el);
  backupExportBtn.addEventListener("click", () => {
    backupBody.hidden = false;   // 导出锚在可展开体内：先展开再程序化点击（隐藏元素 click 同样触发下载）
    views.backup.el.querySelector('a.skc-btn')?.click();
  });
  backupImportBtn.addEventListener("click", () => {
    backupBody.hidden = !backupBody.hidden;
    if (!backupBody.hidden) views.backup.el.querySelector("button.skc-btn")?.focus();
  });
  backupWrap.append(backupSecTitle, backupRow, backupWarnLine, backupBody);

  /** 涨跌配色组原位刷新：aria-checked 以快照为准（无乐观更新，写入失败=下一次快照仍旧档自然回滚）；
      静态文案重套 t()（语言实时跟随，骨架静态文案重套惯例同 list.mjs:450） */
  const patchColorsem = (next) => {
    const mode = normalizeTrendColorMode(next?.business?.settings?.trendColorMode);
    colorsemTitle.textContent = t("colorsem.title");
    colorsemGroup.setAttribute("aria-label", t("colorsem.title"));
    for (const { row, opt } of colorsemRows) {
      const selected = opt.mode === mode;
      row.setAttribute("aria-checked", selected ? "true" : "false");
      row.tabIndex = selected ? 0 : -1;   // roving tabindex（critique #4：radiogroup 方向键契约）
      row.querySelector(".skc-colorsem-label").textContent = t(opt.label);
      const subEl = row.querySelector(".skc-colorsem-sub");
      if (subEl) subEl.textContent = t(opt.sub);
    }
    for (const sp of colorsemGroup.querySelectorAll(".skc-colorsem-tag")) sp.textContent = t(sp.dataset.tagKey);
  };
  /** 涨跌家数开关原位刷新：aria-pressed/强调类以快照为准（无乐观更新，写入失败=下一次快照自然回滚） */
  const patchBreadth = (next) => {
    const on = next?.business?.settings?.breadthEnabled !== false;
    breadthSecTitle.textContent = t("breadth.section");   // 组标题同样重套（语言实时跟随）
    breadthSwitchTitle.textContent = t("breadth.enabled");
    breadthHint.textContent = t("breadth.enabled.hint");
    breadthSwitch.setAttribute("aria-checked", String(on));
    breadthSwitch.setAttribute("aria-label", t("breadth.enabled"));
  };
  /* 备份折叠行文案重套（v1.6：折叠行三元素构造期静态赋值，漏套致中文界面英文实录） */
  const patchBackup = () => {
    backupSecTitle.textContent = t("backup.section");
    backupExportBtn.textContent = t("backup.export");
    backupImportBtn.textContent = t("backup.import");
    backupWarnLine.textContent = t("backup.import.hint");
  };
  /* radiogroup 方向键（critique #4）：四向循环切换并聚焦（roving tabindex 由 patchColorsem 维护） */
  colorsemGroup.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowDown" && e.key !== "ArrowLeft" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const idx = COLORSEM_OPTIONS.findIndex((o) => o.mode === normalizeTrendColorMode(snapshot?.business?.settings?.trendColorMode));
    const delta = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
    const nextOpt = COLORSEM_OPTIONS[(idx + delta + COLORSEM_OPTIONS.length) % COLORSEM_OPTIONS.length];
    store.setTrendColorMode(nextOpt.mode);
    colorsemRows.find((r) => r.opt.mode === nextOpt.mode)?.row.focus();
  });
  /* 设置体：备份行组 + 页尾脚注（第四轮 2026-11-10：合并显示额度开关已隐藏，默认合并，不再提供设置项） */
  const settingsBody = doc.createElement("div");
  settingsBody.className = "skc-settings-body";
  /* 页尾脚注：行情延迟一句（版本号上移对话框标题右侧——critique 方案 C） */
  const notes = doc.createElement("div");
  notes.className = "skc-setting-notes";
  const noteLine = doc.createElement("div");
  noteLine.className = "skc-setting-footnote skc-setting-footnote--weak";
  const noteDelay = doc.createElement("span"); // render 每次 t() 重套文案（语言实时跟随）
  noteLine.append(noteDelay);
  notes.append(noteLine);
  settingsBody.append(colorsemWrap, breadthWrap, backupWrap, notes);
  settingsLayer.append(settingsHead, settingsBody);

  const toast = doc.createElement("div");
  toast.className = "skc-toast";
  toast.setAttribute("role", "status"); // 读屏礼貌播报（a11y polish）
  toast.setAttribute("aria-live", "polite");
  toast.hidden = true;

  el.append(header, body, footer, addLayer, settingsLayer, toast);

  /* ---------------- 渲染 ---------------- */

  /** toast 轻路径：引用比对，变化才写节点（structural render 也复用它保持 prevToast 同步）；
   *  纯文本（§12.56：undo action 钮随撤销退役而移除）。 */
  const patchToast = () => {
    const t = snapshot?.toast ?? null;
    if (t === prevToast) return;
    prevToast = t;
    if (!t) {
      toast.hidden = true;
      toast.replaceChildren();
      return;
    }
    toast.hidden = false;
    toast.replaceChildren(doc.createTextNode(t.text));
  };

  const render = () => {
    if (disposed) return;
    const ui = snapshot?.ui ?? {};
    const business = snapshot?.business ?? { symbols: [], settings: {} };
    const quoteMeta = snapshot?.quoteMeta ?? {};

    // 语言实时跟随（骨架静态文案重套 t()；保持 12.9 的实时切换语义）
    title.textContent = t("app.title");
    pickerLabelText.textContent = t("picker.label");
    for (const [btn, key] of [[addBtn, "add.title"], [settingsBtn, "app.settings"], [headerClose, "app.collapse"], [holdingsBtn, "list.holdings-only"]]) {
      btn.title = t(key);
      btn.setAttribute("aria-label", t(key));
    }
    settingsClose.setAttribute("aria-label", t("app.close"));
    settingsTitle.textContent = t("app.settings");
    noteDelay.textContent = t("app.note.delay");

    el.hidden = !open;
    // 面板表面（第五轮 2026-11-10）：一级列表 360px；二级（详情 / 添加 / 设置）由 CSS 按 data-surface 展开到 420px
    el.dataset.surface = ui.showAdd || ui.showSettings ? "dialog" : ui.view === "detail" ? "detail" : "list";
    el.classList.toggle("skc-panel--slide", open); // S9：打开时带滑入类（动画位于减少动态效果守卫内），关闭时移除
    el.classList.toggle("skc-quote-error", Boolean(quoteMeta?.error)); // 行情异常：头部品牌点转警示红
    // 涨跌家数（ADR-0010 v1.2）：行情错误态优先；breadth 可用且开关开且 cn Tab → 底衬 chip；否则回退原计数文案
    headerMeta.replaceChildren();
    headerMeta.classList.remove("skc-breadth-chip");
    headerMeta.title = "";
    if (quoteMeta?.error) {
      headerMeta.textContent = t("app.meta.error");
    } else if (snapshot?.breadth && business?.settings?.breadthEnabled !== false && ui.lastMarket === "cn") {
      const b = snapshot.breadth;
      const mode = business?.settings?.trendColorMode;
      const upCls = mode === "green-up" ? "skc-csp-green" : "skc-csp-red";   // native 按红涨（A股语境）
      const downCls = mode === "green-up" ? "skc-csp-red" : "skc-csp-green";
      const ratioCls = b.upRatio > 50 ? upCls : b.upRatio < 50 ? downCls : "";
      const val = (cls, key, n) => {
        const sp = doc.createElement("span");
        if (cls) sp.className = cls;
        sp.append(doc.createTextNode(t(key) + " " + n));
        return sp;
      };
      const sep = () => {
        const sp = doc.createElement("span");
        sp.className = "skc-breadth-sep";
        sp.append(doc.createTextNode(" · "));   // 分隔点恒中性（P5）：不随段着色
        return sp;
      };
      headerMeta.classList.add("skc-breadth-chip");
      const scopeLabel = t("breadth.scope");
      if (scopeLabel) {
        const scopeSp = doc.createElement("span");
        scopeSp.textContent = scopeLabel;
        headerMeta.append(scopeSp, sep());
      }
      headerMeta.append(
        val(upCls, "breadth.up", b.up),
        sep(),
        val(downCls, "breadth.down", b.down),
        sep(),
        val("", "breadth.flat", b.flat),
        sep(),
        (() => { const sp = doc.createElement("span"); if (ratioCls) sp.className = ratioCls; sp.textContent = b.upRatio + "%"; return sp; })(),   // 裸占比（P4/P3：label 退役，含义走 chip title）
      );
      const stale = b.date && b.date !== cnToday();
      if (stale) {
        const cue = doc.createElement("span");
        cue.textContent = b.date.slice(5);
        headerMeta.append(sep(), cue);
      }
      // 整行 title 兜底（截断/触屏可达性）：全称 + 口径 +（跨交易日）收盘日期
      headerMeta.title = t("breadth.full", { n: b.total, r: b.upRatio }) + (stale ? " · " + t("breadth.stale-date", { d: b.date }) : "");
    } else {
      headerMeta.textContent = t("app.meta", { n: business.symbols.length });
    }

    listLayer.hidden = ui.view === "detail";
    detailLayer.hidden = ui.view !== "detail";

    // picker 选项（symbols 变化时重建；DOM 直建防注入）。
    // 顺序与列表对齐（2026-11-10）：A-H-U-C 四组 = 四个市场 Tab，组内 sort 升序（compareBySort），
    // optgroup 标签即 Tab 名——下拉顺序与面板顺序可一一对照，拖拽排序后两端同步。
    const symbols = business.symbols ?? [];
    const current = ui.capsuleSymbolId ?? "";
    pickerSelect.replaceChildren();
    if (symbols.length === 0) {
      const opt = doc.createElement("option");
      opt.value = "";
      opt.textContent = t("picker.empty");
      pickerSelect.append(opt);
    } else {
      for (const market of MARKETS) {
        const group = symbols.filter((s) => s.market === market).sort(compareBySort);
        if (group.length === 0) continue;
        const optgroup = doc.createElement("optgroup");
        optgroup.label = t(`market.${market}`);
        for (const s of group) {
          const opt = doc.createElement("option");
          opt.value = s.id;
          opt.textContent = s.name; // 组标签已给市场语境，同名跨市场不再需要后缀
          optgroup.append(opt);
        }
        pickerSelect.append(optgroup);
      }
    }
    pickerSelect.value = symbols.some((s) => s.id === current) ? current : "";

    // 持仓开关（footer 第一位）：与列表筛选同源 ui.holdingsOnly；开态换「持仓」文字 chip——
    // 状态的第二通道（accent 色对色弱/触屏不可判，评审 P1），aria-pressed 同步
    // （privacyMode 为服务端兼容字段：UI 已无入口，遮挡路径仅 API 可达时惰性生效）
    const holdingsOnly = ui.holdingsOnly === true;
    holdingsBtn.title = t("list.holdings-only");
    holdingsBtn.setAttribute("aria-label", t("list.holdings-only"));
    holdingsBtn.setAttribute("aria-pressed", holdingsOnly ? "true" : "false");
    holdingsBtn.classList.toggle("skc-toggle-on", holdingsOnly);
    holdingsBtn.classList.toggle("skc-toggle-chip", holdingsOnly);
    holdingsBtn.replaceChildren(holdingsOnly ? holdingsChipEl() : iconEl(doc, "wallet"));

    addLayer.hidden = !ui.showAdd;
    settingsLayer.hidden = !ui.showSettings;
    // 对话框打开时面板只显示对话框（流内布局，高度随内容自适应）
    el.classList.toggle("skc-panel--dialog", Boolean(ui.showAdd || ui.showSettings));
    if (ui.showAdd && !addWasShown) views.add.onOpen?.();
    addWasShown = Boolean(ui.showAdd);

    patchToast();

    if (open) placePanel();
    refreshScrollCues();
  };

  /* ---------------- 对外接口 ---------------- */

  /** 开启并锚定：seg 为所点分区（水平推出），cap 为胶囊（顶边与垂直回退）；单参时两者同一（S8） */
  const openFrom = (seg, cap = seg) => {
    if (disposed) return;
    segRect = seg ?? null;
    capsuleRect = cap ?? null;
    open = true;
    render();
  };

  const close = () => {
    if (disposed) return;
    open = false;
    render();
    store.closePanel();
  };

  const isOpen = () => open;

  /** chrome 结构键（渲染切片广播 Task 4）：这些 ui 键 / business / quoteMetaError / 全量 才重建 chrome */
  const STRUCTURAL_UI_KEYS = ["panelOpen", "view", "showAdd", "showSettings", "lastMarket", "capsuleSymbolId", "quotaCapable", "quotaMerge"];

  const update = (next) => {
    if (disposed) return;
    const changed = next?.changed; // undefined = 全量（回放/语言切换/旧快照）
    snapshot = next;
    // S6b（Q14）：面板可见性只由局部 open 决定；store 已收起（如胶囊切换）则同步收起
    if (next?.ui?.panelOpen === false && open) open = false;
    views.list.update(next);
    views.detail.update(next);
    if (next?.ui?.showAdd) views.add.update(next);
    if (next?.ui?.showSettings) {
      views.backup.update(next);
      patchColorsem(next); // 涨跌配色组：aria 以快照为准（ADR-0009 T7）
      patchBreadth(next);  // 涨跌家数开关：aria 以快照为准（ADR-0010）
      patchBackup();       // 备份折叠行：文案重套（语言实时跟随）
    }
    patchToast(); // toast 轻路径：不依赖 structural（空切片 emit 也能显示/清除）
    const structural = changed === undefined
      || changed.business === true
      || changed.quoteMetaError === true
      || changed.breadth === true   // ADR-0010：纯 breadth 切片也 render（header 60s 更新闭环）
      || (Array.isArray(changed.ui) ? changed.ui.some((k) => STRUCTURAL_UI_KEYS.includes(k)) : true);
    if (!structural) return; // quotes-only tick：chrome 不重建、placePanel/refreshScrollCues 布局读链不跑
    render();
  };

  const dispose = () => {
    disposed = true;
    doc.removeEventListener("keydown", onKeydown);
    doc.removeEventListener("pointerdown", onDocPointerDown);
    win.removeEventListener("resize", onResize);
    safeProbe?.remove?.();
    cueObserver?.disconnect?.();
    sizeObserver?.disconnect?.();
    el.remove();
  };

  return { el, update, openFrom, close, isOpen, dispose };
}
