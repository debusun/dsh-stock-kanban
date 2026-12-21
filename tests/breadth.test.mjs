import test from "node:test";
import assert from "node:assert/strict";
import { createBreadth } from "../src/breadth.mjs";

const PUSH2_BODY = JSON.stringify({ data: { diff: [
  { f104: 2300, f105: 4000, f106: 100 },   // 1.000001 沪市
  { f104: 900, f105: 500, f106: 30 },      // 0.399001 深市
] } });

// —— URL 路由夹具（ADR-0012）：szse 域名走日历腿（默认空月表 → 推断兜底，等价现状），其余按域名分流
const CAL_EMPTY = { data: [] };
// szseMonth：按深交所真实形态回**全月逐日**（含周末与假日，jybz=0）——openDays 只列开市日
function szseMonth(y, m, openDays = []) {
  const days = new Date(y, m, 0).getDate();   // JS 月份 0 基的顺延：传 12 得 12 月长度
  const rows = [];
  for (let d = 1; d <= days; d++) {
    const ds = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    rows.push({ jyrq: ds, jybz: openDays.includes(ds) ? "1" : "0" });
  }
  return { data: rows };
}
function routeFetch({ push2, sina, szse }) {
  const calls = { push2: 0, sina: 0, szse: 0 };
  async function fetchImpl(url) {
    const u = String(url);
    if (u.includes("szse.cn")) {
      calls.szse++;
      if (!szse) return new Response(JSON.stringify(CAL_EMPTY), { status: 200 });
      return szse(u);
    }
    if (u.includes("push2.eastmoney.com")) { calls.push2++; return push2(); }
    if (u.includes("sina.com")) { calls.sina++; return sina(u); }
    throw new Error("routeFetch: unexpected url " + u);
  }
  return { calls, fetchImpl };
}
const flush = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };

// 盘中注入时钟：2026-12-01 周二 10:00 CST（cn 开市窗内）；周六冻结用 2026-12-05
const OPEN_NOW = Date.parse("2026-12-01T10:00:00+08:00");
const SAT_NOW = Date.parse("2026-12-05T10:00:00+08:00");

test("push2 快路径：一次请求解析沪深涨跌家数", async () => {
  const rt = routeFetch({ push2: async () => new Response(PUSH2_BODY, { status: 200 }) });
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => OPEN_NOW });
  const r = await b.get();
  assert.equal(rt.calls.push2, 1);
  assert.equal(r.breadth.up, 3200);
  assert.equal(r.breadth.down, 4500);
  assert.equal(r.breadth.flat, 130);
  assert.equal(r.breadth.total, 7830);
  assert.equal(r.breadth.upRatio, 41);          // round(3200/7830*100)
  assert.equal(r.breadth.source, "push2");
  assert.equal(r.error, null);
});

test("TTL：60s 内重复 get 不发请求；开市满龄重发", async () => {
  let t = OPEN_NOW;
  const rt = routeFetch({ push2: async () => new Response(PUSH2_BODY, { status: 200 }) });
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  await b.get();
  t += 30000;
  await b.get();
  assert.equal(rt.calls.push2, 1);              // TTL 内命中缓存
  t += 40000;                                   // 距上次成功 70s > 60s
  await b.get();
  assert.equal(rt.calls.push2, 2);
});

test("闭市补取：周六无快照首查取数（date=周五终值），随后冻结", async () => {
  let t = SAT_NOW;
  const rt = routeFetch({ push2: async () => new Response(PUSH2_BODY, { status: 200 }) });
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  const first = await b.get();
  assert.equal(rt.calls.push2, 1);              // 闭市无当日快照 → 补取一次
  assert.equal(first.breadth.date, "2026-12-04"); // 周六 → 数据交易日=周五
  t += 2 * 3600 * 1000;                         // 周六稍晚
  await b.get();
  assert.equal(rt.calls.push2, 1);              // 交易日快照在 → 冻结不重发
});

test("跨日冻结：周日数据交易日仍为周五，不重发", async () => {
  let t = SAT_NOW;
  const rt = routeFetch({ push2: async () => new Response(PUSH2_BODY, { status: 200 }) });
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  await b.get();                                // 周六取数 → date=周五
  t = Date.parse("2026-12-06T10:00:00+08:00");  // 周日
  await b.get();
  assert.equal(rt.calls.push2, 1);              // 交易日(周五)未变 → 整个周末只取一次
});

test("开盘前补取：周二 08:00 视为周一交易日；开市满龄翻新为周二", async () => {
  let t = Date.parse("2026-12-01T08:00:00+08:00");
  const rt = routeFetch({ push2: async () => new Response(PUSH2_BODY, { status: 200 }) });
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  const first = await b.get();
  assert.equal(first.breadth.date, "2026-11-30"); // 周二 <09:30 → 上一工作日周一
  await b.get();
  assert.equal(rt.calls.push2, 1);                // 盘前冻结（交易日=周一未变）
  t = Date.parse("2026-12-01T10:30:00+08:00");    // 开市且 TTL 满龄
  const live = await b.get();
  assert.equal(rt.calls.push2, 2);
  assert.equal(live.breadth.date, "2026-12-01");  // 翻新为周二
});

const SINA_PAGE = (rows) => JSON.stringify(rows.map((r) => ({ symbol: r.symbol, code: r.code, changepercent: r.pct })));
const pageSh = (from, n) => Array.from({ length: n }, (_, i) => ({ symbol: `sh${600000 + from + i}`, code: String(600000 + from + i), pct: i % 3 === 0 ? 0 : (i % 2 ? 1.2 : -0.8) }));

test("新浪降级：sh_a+sz_a 分页聚合，push2 失败时降级", async () => {
  const pages = [];
  for (let p = 1; p <= 3; p++) pages.push(SINA_PAGE(pageSh((p - 1) * 100, 100)));
  for (let p = 1; p <= 2; p++) pages.push(SINA_PAGE(Array.from({ length: 100 }, (_, i) => ({ symbol: `sz${300000 + p * 100 + i}`, code: String(300000 + p * 100 + i), pct: i % 4 === 0 ? 0 : (i % 2 ? 0.5 : -0.5) }))));
  const rt = routeFetch({
    push2: async () => new Response("boom", { status: 502 }),
    sina: async (url) => {
      const node = /node=(sh_a|sz_a)/.exec(url)?.[1];
      const page = Number(/page=(\d+)/.exec(url)?.[1] ?? 1);
      if (node === "sh_a" && page > 3) return new Response("[]", { status: 200 });   // sh_a 仅 3 页（防 idx 碰撞翻幻影页）
      const idx = node === "sh_a" ? (page - 1) : 3 + (page - 1);
      if (idx >= pages.length) return new Response("[]", { status: 200 });
      return new Response(pages[idx], { status: 200 });
    },
  });
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => OPEN_NOW });
  const r = await b.get();
  assert.equal(r.breadth.source, "sina");
  assert.equal(r.breadth.total, 500);
  assert.equal(r.error, null);
});

test("新浪分页中途失败：整体作废，get 回退旧快照并计退避", async () => {
  let t = OPEN_NOW, push2Calls = 0;
  const rt = routeFetch({
    push2: async () => {
      push2Calls++;
      if (push2Calls === 1) return new Response(PUSH2_BODY, { status: 200 });   // 首次成功
      return new Response("boom", { status: 502 });                              // 第二次失败 → 走 sina
    },
    sina: async (url) => {
      const node = /node=(sh_a|sz_a)/.exec(url)?.[1];
      const page = Number(/page=(\d+)/.exec(url)?.[1] ?? 1);
      if (node === "sh_a" && page === 2) return new Response("err", { status: 500 });
      if (node === "sz_a" && page >= 3) return new Response("[]", { status: 200 });   // sz_a 仅 2 页（防孤儿翻页挂起）
      return new Response(SINA_PAGE(pageSh(0, 100)), { status: 200 });
    },
  });
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  const first = await b.get();
  assert.equal(first.breadth.source, "push2");
  t += 120000;                                    // TTL 过期 → 重取 → push2 失败 → sina 腿 L2 失败
  const second = await b.get();
  assert.equal(second.breadth.source, "push2");    // 回退上次成功快照
  assert.equal(second.error, null);               // 旧快照仍在，无 stale 标记
  assert.ok(b.health().sina.cn.failures >= 1, "新浪腿计退避（分页序列断裂＝传输失败）");
});

test("并发合并：同刻两次 get 只发一轮上游", async () => {
  const rt = routeFetch({
    push2: async () => new Response("boom", { status: 502 }),
    sina: async (url) => {
      const node = /node=(sh_a|sz_a)/.exec(url)?.[1];
      const page = Number(/page=(\d+)/.exec(url)?.[1] ?? 1);
      if (node === "sh_a" && page > 3) return new Response("[]", { status: 200 });
      if (node === "sz_a" && page > 2) return new Response("[]", { status: 200 });
      return new Response(SINA_PAGE(pageSh(0, 100)), { status: 200 });
    },
  });
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => OPEN_NOW });
  const [r1, r2] = await Promise.all([b.get(), b.get()]);
  assert.equal(r1.breadth.source, "sina");
  assert.equal(r2.breadth.source, "sina");
  assert.equal(rt.calls.push2, 1);   // 一轮上游：push2 一发
  assert.equal(rt.calls.sina, 7);    // sh_a×(3 数据+1 哨兵) + sz_a×(2 数据+1 哨兵)；无在途合并会是 14
});

/* ---- 取数闸逐腿记账（ADR-0007 补章 / ADR-0010 修订 v1.2）：判据 1–3、7 ---- */

/** 「push2 死、新浪活」形态（ADR-0010 实测的常见降级态）：push2 恒 502；新浪 sh_a 3 页 + sz_a 2 页（各带一页空哨兵） */
const push2DeadSinaAlive = async (url) => {
  if (url.includes("push2")) return new Response("boom", { status: 502 });
  if (url.includes("szse.cn")) return new Response(JSON.stringify(CAL_EMPTY), { status: 200 });   // 日历腿：空月表 → 推断兜底（ADR-0012）
  const node = /node=(sh_a|sz_a)/.exec(url)?.[1];
  const page = Number(/page=(\d+)/.exec(url)?.[1] ?? 1);
  if (node === "sh_a" && page > 3) return new Response("[]", { status: 200 });
  if (node === "sz_a" && page > 2) return new Response("[]", { status: 200 });
  return new Response(SINA_PAGE(pageSh(0, 100)), { status: 200 });
};

test("逐腿退避【判据 1】：push2 死、新浪活 → push2 进指数退避不再每拍重打；新浪照常供数", async () => {
  let t = OPEN_NOW;
  let push2Calls = 0;
  const fetchImpl = async (url) => { if (url.includes("push2")) push2Calls++; return push2DeadSinaAlive(url); };
  const b = createBreadth({ fetchImpl, now: () => t });
  const results = [];
  for (let tick = 0; tick < 6; tick++) {   // t0 起 6 拍，每拍 TTL 60s 满龄重取
    results.push(await b.get());
    t += 60 * 1000;
  }
  assert.ok(results.every((r) => r.error === null && r.breadth.source === "sina"), "新浪全程供数、无错误态");
  // 退避序列 30→60→120→240s：t0 / +60 / +120 / +240 四拍真打（首窗 30s 短于 TTL，不触发跳过）；
  // +180 起落在退避窗内被取数闸跳过。旧实现整采集器一本账：新浪成功即清零，push2 六拍全打（退避永不触发）。
  assert.equal(push2Calls, 4, "push2 六拍只打 4 次");
  assert.ok(b.health().push2.cn.backoffRemainMs > 0, "账本报 push2 仍在退避窗内");
  assert.equal(b.health().sina.cn.failures, 0, "新浪成功清零");
});

test("逐腿退避【判据 2】：两腿皆挂 → 各记各账；窗内再查零上游；无快照 error 置位", async () => {
  let t = OPEN_NOW;
  const rt = routeFetch({
    push2: async () => new Response("boom", { status: 502 }),
    sina: async () => new Response("boom", { status: 502 }),
    szse: async () => { throw new Error("szse boom"); },   // 日历腿同挂：只记 szse 账本，不影响两腿断言（ADR-0012）
  });
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  const first = await b.get();
  assert.equal(first.breadth, null);                 // 从未成功过：error 置位（ADR-0010 B7）
  assert.ok(typeof first.error === "string" && first.error.length > 0);
  assert.equal(rt.calls.push2, 1);                   // push2 首拍 1 次
  assert.equal(rt.calls.sina, 2);                    // 新浪两节点并行首拍各 1 次（随后即 502）
  assert.equal(b.health().push2.cn.failures, 1);
  assert.equal(b.health().sina.cn.failures, 1, "逐腿记账：两腿各记一次");
  t += 5 * 1000;                                    // 仍在首窗 30s 内
  const second = await b.get();
  assert.equal(rt.calls.push2, 1);                   // 退避窗内零新增上游（分列断言防恒真，ADR-0012 评审 P4）
  assert.equal(rt.calls.sina, 2);
  assert.equal(second.breadth, null);
  assert.ok(second.error, "无旧快照 → error 置位");
});

test("两级口径【判据 3】：push2 有应答但无数据 ≠ 传输失败——走新浪且 push2 不计退避", async () => {
  const fetchImpl = async (url) => {
    if (url.includes("push2")) return new Response(JSON.stringify({ data: { diff: [{ f104: 0, f105: 0, f106: 0 }, { f104: 0, f105: 0, f106: 0 }] } }), { status: 200 });
    return push2DeadSinaAlive(url);
  };
  const b = createBreadth({ fetchImpl, now: () => OPEN_NOW });
  const r = await b.get();
  assert.equal(r.breadth.source, "sina");
  assert.equal(r.error, null);
  assert.equal(b.health().push2.cn.failures, 0, "源有应答但无数据不计退避");
});

test("诊断【判据 7】：push2 传输失败发 provider.fail（ns=breadth，带退避参数）；breadth.fail 退役", async () => {
  const events = [];
  const b = createBreadth({ fetchImpl: push2DeadSinaAlive, now: () => OPEN_NOW, diag: (row) => events.push(row) });
  await b.get();
  const fail = events.find((e) => e.ev === "provider.fail" && e.provider === "push2");
  assert.ok(fail, "push2 传输失败应发 provider.fail");
  assert.equal(fail.market, "cn");
  assert.equal(fail.ns, "breadth");
  assert.equal(fail.failures, 1);
  assert.equal(fail.backoffMs, 30000);
  assert.ok(!events.some((e) => e.ev === "breadth.fail"), "breadth.fail 已退役");
});

/* ---- 官方交易日历（ADR-0012）：szse 月表 + 推断兜底 —— 判例 1–6 ---- */
const CAL_DEC = szseMonth(2026, 12, ["2026-12-01","2026-12-02","2026-12-03","2026-12-04","2026-12-07","2026-12-08","2026-12-09","2026-12-10","2026-12-11","2026-12-14","2026-12-15","2026-12-16","2026-12-17","2026-12-18","2026-12-23","2026-12-24","2026-12-25","2026-12-28","2026-12-29","2026-12-30","2026-12-31"]); // 12-21/12-22 synthetic 假日闭市
const CAL_NOV = szseMonth(2026, 11, ["2026-11-02","2026-11-03","2026-11-04","2026-11-05","2026-11-06","2026-11-09","2026-11-10","2026-11-11","2026-11-12","2026-11-13","2026-11-16","2026-11-17","2026-11-18","2026-11-19","2026-11-20","2026-11-23","2026-11-24","2026-11-25","2026-11-26","2026-11-27","2026-11-30"]);
const CAL_JAN = szseMonth(2027, 1, ["2027-01-04","2027-01-05","2027-01-06","2027-01-07","2027-01-08","2027-01-11","2027-01-12","2027-01-13","2027-01-14","2027-01-15","2027-01-18","2027-01-19","2027-01-20","2027-01-21","2027-01-22","2027-01-25","2027-01-26","2027-01-27","2027-01-28","2027-01-29"]); // 1-1/1-2/1-3 闭市
const szseMonths = () => async (url) => {
  const m = String(url).match(/month=(\d{4}-\d{2})/)[1];
  const body = { "2026-11": CAL_NOV, "2026-12": CAL_DEC, "2027-01": CAL_JAN }[m] ?? CAL_EMPTY;
  return new Response(JSON.stringify(body), { status: 200 });
};

test("日历锚定【判例1】：节假日周一盘中冻结于上周五快照，多拍零上游", async () => {
  let t = Date.parse("2026-12-18T10:00:00+08:00");
  const rt = routeFetch({ push2: async () => new Response(PUSH2_BODY, { status: 200 }), szse: szseMonths() });
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  await b.get(); flush();
  assert.equal(rt.calls.push2, 1);
  t = Date.parse("2026-12-21T10:30:00+08:00");   // synthetic 假日周一盘中
  const r = await b.get(); await flush();
  assert.equal(r.breadth.date, "2026-12-18");     // 回锚上周五
  assert.equal(r.error, null);
  for (let i = 0; i < 3; i++) await b.get();      // 连续多拍
  assert.equal(rt.calls.push2, 1);                // 冻结零轮询（现状下节假日工作日会每 60s 重取）
});

test("日历未加载【判例2】：前几拍回退推断与现状一致，日历到位后自愈", async () => {
  let resolveDec;
  const decPending = new Promise((r) => { resolveDec = r; });
  const rt = routeFetch({
    push2: async () => new Response(PUSH2_BODY, { status: 200 }),
    szse: (url) => {
      const m = String(url).match(/month=(\d{4}-\d{2})/)[1];
      if (m === "2026-12") return decPending;   // 只挂起 12 月；其余月立即空表
      return Promise.resolve(new Response(JSON.stringify(CAL_EMPTY), { status: 200 }));
    },
  });
  let t = Date.parse("2026-12-21T10:30:00+08:00");
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  const r1 = await b.get();                        // szse 挂起 → 推断路径：假日周一被当交易日（现状行为）
  assert.equal(r1.breadth.date, "2026-12-21");
  resolveDec(new Response(JSON.stringify(CAL_DEC), { status: 200 })); await flush();
  t = Date.parse("2026-12-21T10:35:00+08:00");
  const r2 = await b.get(); await flush();         // 日历到位 → 组合判假 → 冻结分支回锚重取
  assert.equal(r2.breadth.date, "2026-12-18");     // 自愈：错误锚定被重取纠正
  assert.equal(rt.calls.push2, 2);
});

test("szse 传输失败【判例3】：静默回退推断，breadth 无感、error 不置位", async () => {
  const rt = routeFetch({ push2: async () => new Response(PUSH2_BODY, { status: 200 }), szse: async () => { throw new Error("szse down"); } });
  const t = Date.parse("2026-12-21T10:30:00+08:00");   // 假日周一，日历拉不到 → 推断路径
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  const r = await b.get();
  assert.equal(r.error, null);
  assert.equal(r.breadth.total, 7830);             // 数据照常供数
  assert.ok(b.health().szse && b.health().szse.cn.failures >= 1);   // szse 账本在记
});

test("szse 字段非法【判例4】：整月弃用回退推断，闸缓存不重打", async () => {
  const bad = { data: [{ jyrq: "2026-12-01", jybz: "2" }] };
  const rt = routeFetch({ push2: async () => new Response(PUSH2_BODY, { status: 200 }), szse: async () => new Response(JSON.stringify(bad), { status: 200 }) });
  const t = Date.parse("2026-12-21T10:30:00+08:00");
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  const r = await b.get(); await flush();
  assert.equal(rt.calls.szse, 3);                  // 三张月表首载（上月/当月/下月）——未实现时为 0，先红
  assert.equal(r.breadth.date, "2026-12-21");      // 推断兜底
  assert.equal(r.error, null);
  const before = rt.calls.szse;
  for (let i = 0; i < 3; i++) await b.get(); await flush();
  assert.equal(rt.calls.szse, before);             // null 月表被闸缓存，TTL 内零重打
});

test("跨年衔接【判例5】：1-1 假日冻结于 12-31，1-4 开市正常翻新", async () => {
  let t = Date.parse("2026-12-31T10:00:00+08:00");
  const rt = routeFetch({ push2: async () => new Response(PUSH2_BODY, { status: 200 }), szse: szseMonths() });
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  const r0 = await b.get(); await flush();
  assert.equal(r0.breadth.date, "2026-12-31");
  t = Date.parse("2027-01-01T10:30:00+08:00");     // 假日周五（上月表覆盖回看）
  const r1 = await b.get(); await flush();
  assert.equal(r1.breadth.date, "2026-12-31");
  assert.equal(rt.calls.push2, 1);                 // 冻结零上游
  t = Date.parse("2027-01-04T10:30:00+08:00");     // 开市周一
  const r2 = await b.get();
  assert.equal(r2.breadth.date, "2027-01-04");     // 开市满龄重取翻新
  assert.equal(rt.calls.push2, 2);
});

test("日历腿记账【判例6】：/health 出 szse 账本，成功清零", async () => {
  const rt = routeFetch({ push2: async () => new Response(PUSH2_BODY, { status: 200 }), szse: szseMonths() });
  const t = Date.parse("2026-12-18T10:00:00+08:00");
  const b = createBreadth({ fetchImpl: rt.fetchImpl, now: () => t });
  await b.get(); await flush();
  const h = b.health();
  assert.ok(h.szse && h.szse.cn, "szse 账本应在 breadth health 内");
  assert.equal(h.szse.cn.failures, 0);
  assert.ok(h.szse.cn.lastOkAt !== null);
});
