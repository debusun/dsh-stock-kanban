import test from "node:test";
import assert from "node:assert/strict";
import { search, resolveDirect, parseSmartbox } from "../src/markets/search.mjs";
import { createChain } from "../src/markets/chain.mjs";

/* 指数目录（P0-2，2026-11-13）：catalog 匹配零网络；直连主备源切换。 */

test("搜索：指数目录本地匹配（名称/别名/小写代码），上游全挂也在", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("down"); };
  try {
    const cn = await search("cn", "上证");
    assert.ok(cn.rows.some((r) => r.id === "cn:sh000001" && r.kind === "index"));
    const hk = await search("hk", "恒指");
    assert.ok(hk.rows.some((r) => r.id === "hk:hkHSI"));
    const us = await search("us", "纳指");
    assert.ok(us.rows.some((r) => r.id === "us:IXIC"));
    const byCode = await search("us", "inx");
    assert.ok(byCode.rows.some((r) => r.id === "us:INX"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("搜索：扩充后的 A 股指数目录本地匹配（中证500/中证1000/上证50 等，2026-12-17 实测码）", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("down"); };
  try {
    for (const [q, id] of [["中证500", "cn:sh000905"], ["zz1000", "cn:sh000852"], ["上证50", "cn:sh000016"], ["中证800", "cn:sh000906"], ["创业板50", "cn:sz399673"], ["红利", "cn:sh000015"]]) {
      const r = await search("cn", q);
      assert.ok(r.rows.some((x) => x.id === id && x.kind === "index"), `${q} → ${id} 缺失：${JSON.stringify(r.rows.map((x) => x.id))}`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("搜索只返回本市场：smartbox 全市场混排不得串进当前 Tab（2026-11-13 实录：美股 Tab 搜「1」出现港股「长和 00001」）", async () => {
  const originalFetch = globalThis.fetch;
  // smartbox 对任意关键字返回港股/美股/ETF 混排（t=all），形态对照 parseSmartbox 的 v_hint 解析
  const mixed = 'v_hint="hk~00001~CHANGHE~changhe~GP^us~AAPL~APPLE~apple~GP^sh~510300~HS300ETF~hs300~ETF"';
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => Buffer.from(mixed, "utf8") });
  try {
    const us = await search("us", "1");
    assert.deepEqual(us.rows.map((r) => r.code), ["AAPL"]);
    const hk = await search("hk", "zzz");
    assert.deepEqual(hk.rows.map((r) => r.market), ["hk"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("搜索：名称按 NFKC+去空白匹配（池内「万 科Ａ」可被「万科」「万科a」命中）", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("offline"); };
  try {
    const plain = await search("cn", "万科");
    assert.ok(plain.rows.some((r) => r.id === "cn:sz000002"), JSON.stringify(plain.rows.map((r) => r.id)));
    const latin = await search("cn", "万科a");
    assert.ok(latin.rows.some((r) => r.id === "cn:sz000002"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("搜索：股票与 ETF 交错合并，数字查询不让 ETF 被饿死", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("offline"); };
  try {
    const r = await search("cn", "300");
    assert.ok(r.rows.some((x) => x.kind === "etf"), "结果中应含 ETF");
    assert.ok(r.rows.length <= 30);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("搜索：精确代码排第一（600519 → 贵州茅台）", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("offline"); };
  try {
    const r = await search("cn", "600519");
    assert.equal(r.rows[0].id, "cn:sh600519");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("身份：sh52/53/55 基金号段纳入白名单（池内科创债等 ETF 不再被静默丢弃）", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("offline"); };
  try {
    const r = await search("cn", "551520");
    assert.equal(r.rows[0].id, "cn:sh551520");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("搜索：港股人民币柜台（8xxxx，报价 CNY）不展示，港币正股保留", async () => {
  const originalFetch = globalThis.fetch;
  const body = 'v_hint="hk~80700~TXKG-R~txkgr~GP^hk~00700~TXKG~txkg~GP"';
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => Buffer.from(body, "utf8") });
  try {
    const r = await search("hk", "腾讯控股");
    assert.ok(!r.rows.some((x) => x.id === "hk:hk80700"), JSON.stringify(r.rows.map((x) => x.id)));
    assert.ok(r.rows.some((x) => x.id === "hk:hk00700"), JSON.stringify(r.rows.map((x) => x.id)));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("解析：美股点号类别股（BRK.A/BRK.B）不再误写成 BRK；普通代码保留", () => {
  const rows = parseSmartbox('v_hint="us~brk.a.n~BERK-A~bkxe~GP^us~brk.b.n~BERK-B~bkxeb~GP^us~aapl.oq~APPLE~pg~GP"');
  assert.deepEqual(rows.map((r) => r.code), ["AAPL"]);
});

test("搜索：smartbox 响应缺少结果标记（错误页/改版）→ 明确 error，不当作无匹配", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => Buffer.from("<html>blocked</html>", "utf8") });
  try {
    const r = await search("us", "aapl");
    assert.equal(r.error, "smartbox-unavailable");
    assert.deepEqual(r.rows, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("搜索：OKX 清单不可用 → 本地币种仍返回并标记 okx-unavailable；冷却期内不重复请求上游", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new Error("down");
  };
  try {
    const first = await search("crypto", "btc");
    assert.equal(first.error, "okx-unavailable");
    assert.ok(first.rows.some((r) => r.code === "BTC-USDT"));
    const second = await search("crypto", "eth");
    assert.equal(second.error, "okx-unavailable");
    assert.equal(calls, 1, "冷却期内不应再次请求 OKX");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("直连：指数经腾讯主源校验（hkHSI → kind index）；腾讯挂 → EM 备源补位（cn 股票）", async () => {
  const originalFetch = globalThis.fetch;
  const chain = createChain();
  let tencentDown = false;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("qt.gtimg.cn")) {
      if (tencentDown) throw new Error("waf-blocked");
      const text = 'v_hkHSI="100~恒生指数~HSI~23859.810~24008.550~23871.910~0~0~23859.810~0~0~0~0~0~0~0~0~0~23859.810~0~0~0~0~0~0~0~0~0~0.0~2026/11/13 10:30:48~-148.740~-0.62~23930.130~23822.130~x~1~1~0~0~x~0~0~0~0~x~0~0~0~0~0~0";';
      return { ok: true, arrayBuffer: async () => Buffer.from(text, "utf8") };
    }
    if (u.includes("push2")) {
      // ADR-0007 后校验链走批量 ulist（fetchBatchSnapshots）——夹具对齐 ulist diff 形状（同 quotes-service 口径）
      return { ok: true, json: async () => ({ data: { diff: [
        { f2: 1453, f3: 0.07, f4: 1, f12: "600519", f13: 1, f14: "贵州茅台", f15: 1457.72, f16: 1436, f17: 1450, f18: 1452, f124: 1762416840 },
      ] } }) };
    }
    throw new Error("unexpected " + u);
  };
  try {
    const hsi = await resolveDirect("hk", "hkHSI", { chain });
    assert.equal(hsi.ok, true);
    assert.equal(hsi.kind, "index");
    assert.equal(hsi.identity.code, "hkHSI");
    assert.ok(hsi.identity.id === "hk:hkHSI");

    tencentDown = true;
    const mt = await resolveDirect("cn", "600519", { chain });
    assert.equal(mt.ok, true);
    assert.equal(mt.kind, "stock");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("直连：cn 腾讯+EM 全挂 → 新浪第三腿顶上（§12.44）", async () => {
  const originalFetch = globalThis.fetch;
  const chain = createChain();
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("qt.gtimg.cn")) throw new Error("waf-blocked");
    if (u.includes("push2")) throw new Error("HTTP 502");
    if (u.includes("hq.sinajs.cn")) {
      // 新浪夹具：ASCII 名称（GBK 通道结构保真，同 quotes-service 夹具口径）
      const text = 'var hq_str_sz000001="PA,10.85,10.88,10.90,10.95,10.80,10.90,10.91,266207,2902063,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2026-11-14,15:30:01,00,00";';
      return { ok: true, arrayBuffer: async () => Buffer.from(text, "utf8") };
    }
    throw new Error("unexpected " + u);
  };
  try {
    const pb = await resolveDirect("cn", "000001", { chain });
    assert.equal(pb.ok, true);
    assert.equal(pb.identity.code, "sz000001");
    assert.equal(pb.kind, "stock");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("直连：cn 腾讯+EM+新浪三源全灭 → quote-unavailable（ADR-0007 supersede 旧 R1-3 pin：全链传输失败不再伪装标的不存在）", async () => {
  const originalFetch = globalThis.fetch;
  const chain = createChain();
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("qt.gtimg.cn")) throw new Error("waf-blocked");
    if (u.includes("push2")) throw new Error("HTTP 502");
    if (u.includes("hq.sinajs.cn")) throw new Error("HTTP 503");
    throw new Error("unexpected " + u);
  };
  try {
    const dead = await resolveDirect("cn", "000001", { chain });
    assert.equal(dead.ok, false);
    assert.equal(dead.error, "quote-unavailable"); // 统一 errorKind 映射：全链传输失败 ≠ 标的不存在（GLOSSARY「报价校验」两态语义）
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("直连：美股添加校验链降级——腾讯美股被拦 → 东方财富顶上（IXIC 指数，预置 secid 免探测）", async () => {
  const originalFetch = globalThis.fetch;
  const chain = createChain();
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("qt.gtimg.cn")) throw new Error("waf-blocked"); // 腾讯美股（2026-12-08 起首选提供方）不可用
    if (u.includes("finance.yahoo.com")) throw new Error("HTTP 429"); // Yahoo 限流
    if (u.includes("ulist.np/get") && u.includes("100.NDX")) {
      // 形态对照 providers-eastmoney.test.mjs 的 ulist 行；指数 secid 预置（100.NDX），不走 fields=f57 探测
      return { ok: true, status: 200, json: async () => ({ data: { diff: [{ f2: 25366.09, f3: -0.39, f4: -100.1, f5: 0, f6: 0, f12: "NDX", f13: 100, f14: "nasdaq", f15: 25597.23, f16: 25068, f17: 25466.19, f18: 25466.19, f124: 1762977359 }] } }) };
    }
    throw new Error("unexpected " + u);
  };
  try {
    const ixic = await resolveDirect("us", "IXIC", { chain });
    assert.equal(ixic.ok, true);
    assert.equal(ixic.kind, "index");
    assert.equal(ixic.identity.id, "us:IXIC");
    assert.equal(ixic.name, "nasdaq"); // 名称来自东方财富行（f14），证明供数方已切换
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("直连：美股全链传输失败报 quote-unavailable，不误报 symbol-not-found", async () => {
  const originalFetch = globalThis.fetch;
  const chain = createChain();
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("push2")) throw new Error("HTTP 502");
    if (u.includes("finance.yahoo.com")) throw new Error("HTTP 429");
    if (u.includes("qt.gtimg.cn")) throw new Error("HTTP 503");
    throw new Error("unexpected " + u);
  };
  try {
    const dead = await resolveDirect("us", "IXIC", { chain });
    assert.equal(dead.ok, false);
    assert.equal(dead.error, "quote-unavailable");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("parseSmartbox：A股正股 GP/GP-A 收录为 cn stock（sh/sz/bj），sh/sz 指数 ZS 收录为 cn index（ADR-0011），基金仍过滤", () => {
  // sh000819（有色金属）目录外动态指数码：ZS 行收录，行情校验后注册白名单
  const body = 'v_hint="sh~600000~浦发银行~pfyh~GP-A^sz~300750~宁德时代~ndsd~GP^bj~920000~安徽凤凰~ahfh~GP-A^sh~000819~有色金属~ysjs~ZS^jj~000001~华夏成长~hxczhh~KJ"';
  const rows = parseSmartbox(body);
  assert.deepEqual(rows.map((r) => [r.market, r.kind, r.code]), [
    ["cn", "stock", "sh600000"],
    ["cn", "stock", "sz300750"],
    ["cn", "stock", "bj920000"],
    ["cn", "index", "sh000819"],
  ]);
});

test("搜索 cn：池子未凑满时 smartbox 补充（拼音查询池内无命中）；上游挂时池结果仍在并标错", async () => {
  const originalFetch = globalThis.fetch;
  const body = 'v_hint="sz~000001~PINGAN~payh~GP-A"'; // ASCII 夹具（GBK 通道纪律，守卫 tests/smartbox-fixture-ascii）
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => Buffer.from(body, "utf8") });
  try {
    const r = await search("cn", "payh");
    assert.ok(r.rows.some((x) => x.id === "cn:sz000001" && x.source === "smartbox"), JSON.stringify(r));
  } finally {
    globalThis.fetch = originalFetch;
  }
  globalThis.fetch = async () => { throw new Error("down"); };
  try {
    const r = await search("cn", "600519");
    assert.equal(r.rows[0].id, "cn:sh600519");
    assert.equal(r.error, "smartbox-unavailable");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

/* ---- ADR-0008 名称覆写：池快照行以行情链快照名覆盖（搜索名 ≡ 面板名） ---- */

test("ADR-0008 名称覆写：池行名称以行情链快照覆盖（搜索名 ≡ 添加后面板名）", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("offline"); };
  const seen = [];
  const chain = {
    runChain: async (market, ns, codes) => {
      seen.push([market, ns, [...codes]]);
      return new Map(codes.map((c) => [c, { ok: true, value: { name: "行情名" + c, price: 1 } }]));
    },
  };
  try {
    const r = await search("cn", "600519", { chain });
    assert.equal(r.rows[0].id, "cn:sh600519");
    assert.equal(r.rows[0].name, "行情名sh600519"); // 池名「贵州茅台」被行情名覆盖
    assert.equal(r.rows[0].source, "pool");
    assert.deepEqual(seen, [["cn", "snap", ["sh600519"]]], "覆写必须过行情链同一 gate（ADR-0007）");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("ADR-0008 名称覆写：行情链不可用 → 保留池名（fail-open，不阻塞搜索不新增错误）", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => Buffer.from('v_hint=""', "utf8") }); // smartbox 静默空结果
  const chain = { runChain: async () => { throw new Error("transport-dead"); } };
  try {
    const r = await search("cn", "600519", { chain });
    assert.equal(r.rows[0].id, "cn:sh600519");
    assert.equal(r.rows[0].name, "贵州茅台"); // 池名兜底
    assert.ok(!r.error);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("ADR-0008 名称覆写：catalog 指数行不参与覆写（名称稳定，快照请求只含池代码）", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => Buffer.from('v_hint=""', "utf8") });
  const seen = [];
  const chain = { runChain: async (_m, _ns, codes) => { seen.push(...codes); return new Map(); } };
  try {
    const r = await search("cn", "上证", { chain });
    const idx = r.rows.find((x) => x.id === "cn:sh000001");
    assert.ok(idx, "指数目录行应存在");
    assert.equal(idx.name, "上证指数"); // 目录名不被快照覆盖
    assert.ok(seen.length > 0, "池行应送快照覆写");
    assert.ok(!seen.includes("sh000001"), "指数代码不进快照请求");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("ADR-0008 澄清回归：新上市标的按全码可搜（池 0 命中 → 补问 smartbox，§12.39 口径不变）", async () => {
  const originalFetch = globalThis.fetch;
  // smartbox 夹具名用 ASCII：UTF-8 中文经 GBK 解码会字节错位吞掉 ~ 分隔符（同 L222 注记纪律）
  const body = 'v_hint="sz~301999~XINZHIJIANG~xzj~GP-A"';
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => Buffer.from(body, "utf8") });
  try {
    const r = await search("cn", "301999");
    assert.ok(r.rows.some((x) => x.id === "cn:sz301999" && x.source === "smartbox"), JSON.stringify(r.rows.map((x) => x.id)));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("ADR-0008 场景回归（518850）：池行与 smartbox 行同码去重后仍按行情名展示", async () => {
  const originalFetch = globalThis.fetch;
  // 夹具名 ASCII（GBK 通道纪律）；断言的中文名来自行情链桩（JS 注入，不经 GBK 通道）
  const body = 'v_hint="sh~518850~GOLDETF-HX~hjjj~ETF"';
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => Buffer.from(body, "utf8") });
  const seen = [];
  const chain = {
    runChain: async (_m, _ns, codes) => {
      seen.push(...codes);
      return new Map(codes.map((c) => [c, { ok: true, value: { name: "黄金ETF华夏", price: 8 } }]));
    },
  };
  try {
    const r = await search("cn", "518850", { chain });
    const row = r.rows.find((x) => x.id === "cn:sh518850");
    assert.ok(row, JSON.stringify(r.rows.map((x) => x.id)));
    assert.equal(row.name, "黄金ETF华夏");
    assert.ok(seen.includes("sh518850"), "池行应被送快照覆写");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("搜索：crypto 交易对全码剥报价后缀按 base 匹配（2026-11-25 Task 1：直连占位格式 BTC-USDT 此前搜不到）", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("down"); }; // OKX 清单不可达：仅本地 25 币表兜底
  try {
    const pair = await search("crypto", "BTC-USDT");
    assert.ok(pair.rows.some((r) => r.id === "crypto:BTC-USDT"), "全码 -USDT 剥后缀命中本地表 BTC");
    assert.equal(pair.error, "okx-unavailable", "OKX 不可达仍显式标记，不静默");
    const lower = await search("crypto", "eth-usdt");
    assert.ok(lower.rows.some((r) => r.id === "crypto:ETH-USDT"), "小写全码同样命中");
    const miss = await search("crypto", "zzz-usdt");
    assert.deepEqual(miss.rows, [], "base 不在本地表的伪交易对不产行");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("直连门禁：港柜 8xxxx 与美股点号类别股添加校验即拒（2026-11-25 Task 2：与搜索侧门禁同口径）", async () => {
  const chainNever = { runChain: async () => { throw new Error("chain-must-not-be-called"); } };
  const hkBare = await resolveDirect("hk", "80700", { chain: chainNever });
  assert.deepEqual(hkBare, { ok: false, error: "invalid-format" }, "港柜 8xxxx 裸码拒收");
  const hkPrefixed = await resolveDirect("hk", "hk80700", { chain: chainNever });
  assert.deepEqual(hkPrefixed, { ok: false, error: "invalid-format" }, "港柜带前缀同样拒收");
  const dotted = await resolveDirect("us", "BRK.B", { chain: chainNever });
  assert.deepEqual(dotted, { ok: false, error: "invalid-format" }, "美股点号类别股拒收");
  const chainOk = { runChain: async (_m, _ns, codes) => new Map(codes.map((c) => [c, { ok: true, value: { name: "stub " + c, price: 1 } }])) };
  const aapl = await resolveDirect("us", "AAPL", { chain: chainOk });
  assert.equal(aapl.ok, true, "AAPL 不被点号门禁误拒，走到行情路径");
  assert.equal(aapl.identity.id, "us:AAPL");
});

