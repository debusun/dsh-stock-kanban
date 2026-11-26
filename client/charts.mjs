/**
 * SVG 图表（vanilla 直建，无 CDN 依赖）：分时线、K 线（含成交量与均线）。
 * 绘制思路参考 dsh-stock-watch / dsh-stock-view 的 SVG 兜底实现（MIT，见 NOTICE）。
 * 不用模拟数据填补缺口：无数据/失败/不支持分别渲染明确状态。
 * vanilla 重写（Task 10）：React h() → createElementNS 直建；
 * chartmath 输入输出契约不变。
 */

import { computeMa, niceBounds } from "./chartmath.mjs";
import { t } from "./i18n.mjs";
import { trendDirVar, fmtPrice } from "./fmt.mjs";
import { CHART_WINDOWS } from "../src/sessions.mjs";

const SVG_NS = "http://www.w3.org/2000/svg";
const YELLOW = "#d9a514";
/** MA 线色：MA5 由 #e8e8e8（深底遗产，浅色面板不可读）改中性灰蓝（2026-11-10 UI 重构） */
const MA_COLORS = { 5: "#94a3b8", 10: "#d9a514", 20: "#a78bfa", 60: "#4ade80" };
/** 主题跟随的轴文字/参考线：SVG 表现属性吃不到 var()，走 style 属性（跟随 DSH 主题/皮肤） */
// 轴文字：label-secondary（浅底上 ≥4.5:1；tertiary 在浅色主题仅 ~3.5:1，轴标签过淡）
const AXIS_TEXT_STYLE = "fill:var(--dsw-alias-label-secondary,rgba(127,127,127,.9))";
const BASELINE_STYLE = "stroke:var(--dsw-alias-border-l4,rgba(127,127,127,.35))";
/** 读值锚点 halo（第 17 轮评审 P1）：表面色描边垫底，价格/昨收标签压线可读 */
const HALO_STYLE = "paint-order:stroke;stroke:var(--skc-surface,#fff);stroke-width:3px;stroke-linejoin:round;font-variant-numeric:tabular-nums";

function svgEl(tag, attrs, textContent) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs ?? {})) el.setAttribute(k, String(v));
  if (textContent != null) el.textContent = textContent;
  return el;
}

function emptyState(key) {
  const el = document.createElement("div");
  el.className = "skc-chart-empty";
  el.textContent = t(key);
  return el;
}

/**
 * 分时图：价格线 + 均价线 + 昨收虚线 + 成交量柱。
 * @param {{points?: Array<{t:number,p:number,v?:number}>, prevClose?: number|null}} svgData
 * @param {{width?:number,height?:number,volHeight?:number,dark?:boolean,market?:string,mode?:string}} [opts]
 *   market/mode：涨跌语义（ADR-0009）——mode 缺省 red-up；native 档按 market 直出物理色 var
 * @returns {Element} SVG 根（数据不足时为 .skc-chart-empty div）
 */
export function buildMinuteChart(svgData, opts = {}) {
  const points = svgData?.points ?? [];
  const prevClose = svgData?.prevClose ?? null;
  const { width = 372, height = 190, volHeight = 34, dark = false } = opts;
  if (!Array.isArray(points) || points.length < 2) {
    return emptyState("detail.chart.empty.minute");
  }
  const pad = 6;
  const priceH = height - volHeight - pad * 2;
  const withBase = points.map((p) => p.p).concat(Number.isFinite(prevClose) && prevClose > 0 ? [prevClose] : []);
  const [min, max] = niceBounds(Math.min(...withBase), Math.max(...withBase));
  const innerW = width - pad * 2;
  // §12.34 分时轴：有常规时段窗的市场把 x 轴锚定在开市/收市（按时间比例定位，午休压缩），
  // 数据超出常规窗时自适应外扩；无窗市场（加密等）保持按数据序号定位
  const axisCfg = CHART_WINDOWS[opts.market ?? ""];
  let xOf = (i) => pad + (i / (points.length - 1)) * innerW;
  let axisLabels = null;
  if (axisCfg) {
    const hmFmt = new Intl.DateTimeFormat("en-GB", { timeZone: axisCfg.tz, hour12: false, hour: "2-digit", minute: "2-digit" });
    const minuteOf = (ts) => {
      const s = hmFmt.format(new Date(ts * 1000));
      return (Number(s.slice(0, 2)) % 24) * 60 + Number(s.slice(3, 5));
    };
    const eff = axisCfg.windows.map(([a, b]) => [a, b]);
    const dFirst = minuteOf(points[0].t);
    const dLast = minuteOf(points[points.length - 1].t);
    if (dFirst < eff[0][0]) eff.unshift([dFirst, eff[0][0]]);
    const lastEnd = eff[eff.length - 1][1];
    if (dLast > lastEnd) eff.push([lastEnd, dLast]);
    const total = eff.reduce((s, [a, b]) => s + (b - a), 0) || 1;
    const xPos = (m) => {
      let acc = 0;
      for (const [a, b] of eff) {
        if (m <= a) return acc / total;
        if (m < b) return (acc + (m - a)) / total;
        acc += b - a;
      }
      return 1;
    };
    xOf = (i) => pad + xPos(minuteOf(points[i].t)) * innerW;
    const lbl = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    // 相邻窗（午休衔接/自适应延伸）的起点与上一窗终点同刻：只保留一个标注，避免右缘重叠（§12.34 实拍）
    axisLabels = [];
    eff.forEach(([a], k) => {
      if (k > 0 && a === eff[k - 1][1]) return;
      axisLabels.push({ text: lbl(a), r: xPos(a) });
    });
    axisLabels.push({ text: lbl(eff[eff.length - 1][1]), r: 1 });
  }
  const yOf = (v) => pad + priceH - ((v - min) / (max - min)) * priceH;
  const maxVol = Math.max(...points.map((p) => p.v ?? 0), 1);
  const volTop = pad + priceH + pad;
  const volYOf = (v) => volTop + volHeight - (v / maxVol) * volHeight;

  const pricePts = points.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.p).toFixed(1)}`).join(" ");
  let cumV = 0;
  let cumA = 0;
  const avgPts = points.map((p, i) => {
    cumV += p.v ?? 0;
    cumA += p.p * (p.v ?? 0);
    const avg = cumV > 0 ? cumA / cumV : p.p;
    return `${xOf(i).toFixed(1)},${yOf(avg).toFixed(1)}`;
  }).join(" ");
  const up = Number.isFinite(prevClose) && prevClose > 0 ? points[points.length - 1].p >= prevClose : true;
  const trendRef = trendDirVar(up, opts.market ?? null, opts.mode); // 回退语义维持现状：prevClose 无效 → up=true（涨向，ADR-0009 T5）
  const baseY = Number.isFinite(prevClose) && prevClose > 0 ? yOf(prevClose) : null;
  void dark; // 轴色已改主题令牌（AXIS_TEXT_STYLE），dark 参数保留 API 兼容
  const timeLabel = (ts) => {
    const d = new Date(ts * 1000);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };

  const kids = [
    svgEl("polyline", { points: pricePts, fill: "none", style: `stroke:${trendRef};stroke-width:1.5` }),
    svgEl("polyline", { points: avgPts, fill: "none", stroke: YELLOW, "stroke-width": 1 }),
    ...(axisLabels
      ? axisLabels.map(({ text, r }, k, arr) => {
          const raw = pad + r * innerW;
          const mid = k > 0 && k < arr.length - 1;
          const x = mid ? raw : k === 0 ? 2 : width - 30;
          const attrs = { x: Math.max(2, Math.min(width - 30, x)), y: height - 2, style: AXIS_TEXT_STYLE, "font-size": 11 };
          if (mid) attrs["text-anchor"] = "middle";
          return svgEl("text", attrs, text);
        })
      : [
          svgEl("text", { x: 2, y: height - 2, style: AXIS_TEXT_STYLE, "font-size": 11 }, timeLabel(points[0].t)),
          svgEl("text", { x: width / 2 - 16, y: height - 2, style: AXIS_TEXT_STYLE, "font-size": 11 }, timeLabel(points[Math.floor(points.length / 2)].t)),
          svgEl("text", { x: width - 30, y: height - 2, style: AXIS_TEXT_STYLE, "font-size": 11 }, timeLabel(points[points.length - 1].t)),
        ]),
  ];
  if (baseY != null) {
    kids.splice(2, 0, svgEl("line", {
      x1: pad,
      y1: baseY,
      x2: width - pad,
      y2: baseY,
      style: BASELINE_STYLE,
      "stroke-dasharray": "4 3",
      "stroke-width": 1,
    }));
  }
  points.forEach((p, i) => {
    if ((p.v ?? 0) > 0) {
      kids.push(svgEl("rect", {
        x: xOf(i) - 0.5,
        y: volYOf(p.v),
        width: 1.4,
        height: volTop + volHeight - volYOf(p.v),
        style: `fill:color-mix(in srgb, ${trendRef} 60%, transparent)`,
      }));
    }
  });
  // 读值锚点（第 17 轮评审 P1）：末点价 chip（贴近顶缘时放线下侧）+ 昨收右端标注（与末点贴近时省略防重叠）
  const lastIdx = points.length - 1;
  const lastX = xOf(lastIdx);
  const lastY = yOf(points[lastIdx].p);
  const chipY = lastY - 6 < pad + 12 ? Math.min(lastY + 14, pad + priceH - 2) : lastY - 6;
  kids.push(svgEl("text", {
    x: Math.max(2, lastX - 3),
    y: Math.max(12, chipY),
    "text-anchor": "end",
    "font-size": 11,
    "font-weight": 600,
    style: `fill:${trendRef};${HALO_STYLE}`,
  }, fmtPrice(points[lastIdx].p)));
  if (baseY != null && Math.abs(baseY - lastY) >= 14) {
    kids.push(svgEl("text", {
      x: width - pad - 2,
      y: Math.max(12, baseY - 4),
      "text-anchor": "end",
      "font-size": 11,
      style: `${AXIS_TEXT_STYLE};${HALO_STYLE}`,
    }, fmtPrice(prevClose)));
  }

  const svg = svgEl("svg", { class: "skc-chart", width, height, viewBox: `0 0 ${width} ${height}` });
  svg.append(...kids);
  return svg;
}

/**
 * K 线图：蜡烛 + MA + 成交量柱。
 * @param {Array<{time:string,open:number,close:number,high:number,low:number,volume?:number}>} klineData
 * @param {{maVisible?:Object,width?:number,height?:number,volHeight?:number,dark?:boolean,market?:string,mode?:string}} [opts]
 *   market/mode：涨跌语义（ADR-0009）——mode 缺省 red-up；native 档按 market 直出物理色 var
 * @returns {Element} SVG 根（无数据时为 .skc-chart-empty div）
 */
export function buildCandleChart(klineData, opts = {}) {
  const candles = klineData ?? [];
  const { maVisible = {}, width = 372, height = 230, volHeight = 34, dark = false } = opts;
  const candleMarket = opts.market ?? null;
  const candleMode = opts.mode;
  if (!Array.isArray(candles) || candles.length === 0) {
    return emptyState("detail.chart.empty.candle");
  }
  const pad = 6;
  const priceH = height - volHeight - pad * 2;
  const lows = candles.map((c) => c.low);
  const highs = candles.map((c) => c.high);
  const mas = {};
  for (const period of [5, 10, 20, 60]) {
    if (maVisible[period] !== false) mas[period] = computeMa(candles, period);
  }
  const maValues = Object.values(mas).flat().map((m) => m.value);
  const [min, max] = niceBounds(Math.min(...lows, ...(maValues.length ? maValues : lows)), Math.max(...highs, ...(maValues.length ? maValues : highs)));
  const innerW = width - pad * 2;
  const step = innerW / candles.length;
  const bodyW = Math.max(1.2, Math.min(6, step * 0.6));
  const xOf = (i) => pad + i * step + step / 2;
  const yOf = (v) => pad + priceH - ((v - min) / (max - min)) * priceH;
  const maxVol = Math.max(...candles.map((c) => c.volume ?? 0), 1);
  const volTop = pad + priceH + pad;
  const kids = [];
  candles.forEach((c, i) => {
    const up = c.close >= c.open; // K线方向判定维持现状（ADR-0009 T5）
    const color = trendDirVar(up, candleMarket, candleMode);
    const yO = yOf(Math.max(c.open, c.close));
    const yC = yOf(Math.min(c.open, c.close));
    kids.push(svgEl("line", { x1: xOf(i), x2: xOf(i), y1: yOf(c.high), y2: yOf(c.low), style: `stroke:${color};stroke-width:1` }));
    kids.push(svgEl("rect", {
      x: xOf(i) - bodyW / 2,
      y: yO,
      width: bodyW,
      height: Math.max(0.8, yC - yO),
      style: `fill:${up ? "transparent" : color};stroke:${color};stroke-width:0.8`,
    }));
    if ((c.volume ?? 0) > 0) {
      const yV = volTop + volHeight - (c.volume / maxVol) * volHeight;
      kids.push(svgEl("rect", {
        x: xOf(i) - bodyW / 2,
        y: yV,
        width: bodyW,
        height: volTop + volHeight - yV,
        style: `fill:color-mix(in srgb, ${color} 55%, transparent)`,
      }));
    }
  });
  for (const [period, data] of Object.entries(mas)) {
    const pts = data.map((m) => `${xOf(m.index).toFixed(1)},${yOf(m.value).toFixed(1)}`).join(" ");
    kids.push(svgEl("polyline", { points: pts, fill: "none", stroke: MA_COLORS[period] ?? "#888", "stroke-width": 1 }));
  }
  void dark; // 轴色已改主题令牌（AXIS_TEXT_STYLE），dark 参数保留 API 兼容
  const labelIdx = [0, Math.floor(candles.length / 2), candles.length - 1];
  labelIdx.forEach((i, k) => {
    const text = String(candles[i]?.time ?? "").slice(5);
    kids.push(svgEl("text", { x: k === 0 ? 2 : k === 1 ? width / 2 - 14 : width - 34, y: height - 2, style: AXIS_TEXT_STYLE, "font-size": 11 }, text));
  });
  // 读值锚点（第 17 轮评审 P1）：末根收盘价 chip（贴近顶缘时放线下侧）
  const lastC = candles[candles.length - 1];
  const lastCY = yOf(lastC.close);
  kids.push(svgEl("text", {
    x: Math.max(2, xOf(candles.length - 1) - 3),
    y: Math.max(12, lastCY - 6 < pad + 12 ? Math.min(lastCY + 14, pad + priceH - 2) : lastCY - 6),
    "text-anchor": "end",
    "font-size": 11,
    "font-weight": 600,
    style: `fill:${trendDirVar(lastC.close >= lastC.open, candleMarket, candleMode)};${HALO_STYLE}`,
  }, fmtPrice(lastC.close)));

  const svg = svgEl("svg", { class: "skc-chart", width, height, viewBox: `0 0 ${width} ${height}` });
  svg.append(...kids);
  return svg;
}

/** MA 图例（色点按钮行）；onToggle(period) */
export function buildMaLegend(maVisible, onToggle) {
  const wrap = document.createElement("div");
  wrap.className = "skc-ma-legend";
  for (const p of [5, 10, 20, 60]) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `skc-ma-chip${maVisible?.[p] === false ? " skc-ma-off" : ""}`;
    chip.textContent = `MA${p}`;
    if (maVisible?.[p] !== false) chip.style.color = MA_COLORS[p];
    chip.addEventListener("click", () => onToggle?.(p));
    wrap.append(chip);
  }
  return wrap;
}
