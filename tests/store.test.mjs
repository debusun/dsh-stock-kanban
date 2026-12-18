import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store, createFileDriver } from "../src/store.mjs";
import { buildExportPayload, parseImportPayload } from "../src/model.mjs";
import { _resetDynamicIndexRegistry } from "../src/identity.mjs";

function tempStore() {
  const dir = mkdtempSync(join(tmpdir(), "sk-store-"));
  process.env.DSH_STOCK_KANBAN_FILE = join(dir, "data.json");
  return { store: new Store({}, { info() {}, warn() {} }), dir };
}

const SYM = {
  id: "cn:sh600519", market: "cn", code: "sh600519", quoteCurrency: "CNY", kind: "stock",
  name: "贵州茅台", addedAt: "2026-01-01T00:00:00.000Z", sort: 1,
};

test("存储：CRUD 推进 rev + 落盘持久化（12.3）", async () => {
  const { store, dir } = tempStore();
  await store.init();
  assert.equal(store.driverKind, "file");
  await store.addSymbol(SYM);
  assert.equal(store.rev, 1);
  await store.updateSymbol(SYM.id, { quantity: 100, avgCost: 1500, buyTarget: 1400 });
  assert.equal(store.rev, 2);
  await store.setSettings({ privacyMode: true });
  assert.equal(store.global.settings.privacyMode, true);

  // 重开（12.3 重启后数据仍存在）
  const again = new Store({}, { info() {}, warn() {} });
  await again.init();
  assert.equal(again.rev, 3);
  assert.equal(again.symbols.length, 1);
  assert.equal(again.getSymbol(SYM.id).quantity, 100);
  assert.equal(again.global.settings.privacyMode, true);
  assert.ok(existsSync(join(dir, "data.json")));
});

test("存储：重复添加拒绝 / 不存在更新删除报错", async () => {
  const { store } = tempStore();
  await store.init();
  await store.addSymbol(SYM);
  await assert.rejects(() => store.addSymbol(SYM), /duplicate/);
  await assert.rejects(() => store.updateSymbol("us:NOPE", { quantity: 1 }), /not-found/);
  await assert.rejects(() => store.removeSymbol("us:NOPE"), /not-found/);
  assert.equal(store.rev, 1); // 失败不推进 rev
});

test("存储：非法 patch 拒绝且不落盘（12.3 接口失败不删用户数据）", async () => {
  const { store } = tempStore();
  await store.init();
  await store.addSymbol(SYM);
  await store.updateSymbol(SYM.id, { quantity: 50 });
  await assert.rejects(() => store.updateSymbol(SYM.id, { quantity: -5 }), /invalid/);
  assert.equal(store.getSymbol(SYM.id).quantity, 50);
  assert.equal(store.rev, 2);
});

test("存储：写链串行化并发写，无交错丢失（12.3 多页面不静默丢失）", async () => {
  const { store } = tempStore();
  await store.init();
  await store.addSymbol({ ...SYM, id: "us:AAPL", market: "us", code: "AAPL", quoteCurrency: "USD" });
  await store.updateSymbol("us:AAPL", { quantity: 10, avgCost: 100 });
  const results = await Promise.allSettled([
    store.updateSymbol("us:AAPL", { quantity: 11 }),
    store.updateSymbol("us:AAPL", { quantity: 12 }),
    store.updateSymbol("us:AAPL", { avgCost: 200 }),
  ]);
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "fulfilled", "fulfilled"]);
  assert.equal(store.getSymbol("us:AAPL").quantity, 12); // 最后一个写生效（串行序）
  assert.equal(store.getSymbol("us:AAPL").avgCost, 200);
  assert.equal(store.rev, 5);
});

test("存储：导入覆盖语义 + 失败回滚", async () => {
  const { store } = tempStore();
  await store.init();
  await store.addSymbol(SYM);
  const result = await store.importAll([
    { ...SYM, id: "us:AAPL", market: "us", code: "AAPL", quoteCurrency: "USD", quantity: 3, avgCost: 100 },
  ], { privacyMode: false });
  assert.equal(result.imported, 1);
  assert.equal(result.removed, 1); // 原有的 cn:sh600519 被覆盖删除
  assert.deepEqual(store.symbols.map((s) => s.id), ["us:AAPL"]);

  // 导入含非法记录：跳过非法条目
  const result2 = await store.importAll([
    { ...SYM, id: "us:BAD!", market: "us", code: "BAD!", quoteCurrency: "USD" },
    { ...SYM, id: "hk:hk00700", market: "hk", code: "hk00700", quoteCurrency: "HKD", quantity: 100, avgCost: 400 },
  ], { privacyMode: true });
  assert.equal(result2.imported, 1);
  assert.equal(store.symbols.length, 1);
  assert.equal(store.global.settings.privacyMode, true);
});

test("存储：importAll 携带涨跌语义档位（ADR-0009 T2）", async () => {
  const { store } = tempStore();
  await store.init();
  await store.importAll([{ ...SYM, id: "us:AAPL", market: "us", code: "AAPL", quoteCurrency: "USD", quantity: 3, avgCost: 100 }], { privacyMode: false, trendColorMode: "green-up" });
  assert.equal(store.global.settings.trendColorMode, "green-up");
  await store.importAll([], { privacyMode: false, trendColorMode: "nope" }); // 非法 fail-closed 回默认
  assert.equal(store.global.settings.trendColorMode, "red-up");
  await store.importAll([], { privacyMode: false }); // 缺字段补默认
  assert.equal(store.global.settings.trendColorMode, "red-up");
});

test("存储：损坏文件隔离后可继续使用（原字节保留）", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sk-store-"));
  const file = join(dir, "data.json");
  process.env.DSH_STOCK_KANBAN_FILE = file;
  const { writeFileSync, readdirSync } = await import("node:fs");
  writeFileSync(file, "{corrupted!!");
  const store = new Store({}, { info() {}, warn() {} });
  await store.init(); // 不应抛出：损坏文件被隔离
  assert.equal(store.symbols.length, 0);
  await store.addSymbol(SYM); // 隔离后写入可用
  assert.equal(store.getSymbol(SYM.id).id, SYM.id);
  const quarantined = readdirSync(dir).filter((f) => f.includes(".corrupt-"));
  assert.equal(quarantined.length, 1); // 原字节保留供人工恢复
  assert.ok(readFileSync(join(dir, quarantined[0]), "utf8").includes("corrupted"));
});

test("文件驱动：原子结构（symbols + global 双字段文档）", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sk-store-"));
  const file = join(dir, "data.json");
  process.env.DSH_STOCK_KANBAN_FILE = file;
  const driver = createFileDriver(file);
  await driver.setGlobal({ rev: 1, settings: { privacyMode: false } });
  await driver.putRecord("symbols", "cn:sh600519", { hello: "world" });
  const doc = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(doc.symbols["cn:sh600519"], { hello: "world" });
  assert.equal(doc.global.rev, 1);
});

/* ---------------- 拖拽排序持久化（reorderSymbols，2026-11-10） ---------------- */

test("存储：reorderSymbols 组内重编号 sort，整组一次 rev 推进 + 落盘持久化", async () => {
  const { store } = tempStore();
  await store.init();
  await store.addSymbol(SYM);
  await store.addSymbol({ ...SYM, id: "cn:sz000001", code: "sz000001", sort: 200 });
  await store.addSymbol({ ...SYM, id: "cn:sh510300", code: "sh510300", kind: "etf", sort: 300 });
  const revBefore = store.rev;
  const result = await store.reorderSymbols("cn", ["cn:sh510300", "cn:sh600519", "cn:sz000001"]);
  assert.equal(result.changed, true);
  assert.equal(store.rev, revBefore + 1); // 整组一次推进，多页面 CAS 一次生效
  const sorts = Object.fromEntries(store.symbols.map((s) => [s.id, s.sort]));
  assert.deepEqual(sorts, { "cn:sh510300": 0, "cn:sh600519": 1, "cn:sz000001": 2 });
  // 重启后顺序仍在
  const again = new Store({}, { info() {}, warn() {} });
  await again.init();
  assert.equal(again.getSymbol("cn:sh510300").sort, 0);
});

test("存储：reorderSymbols 非排列拒绝不推进 rev；顺序未变幂等不推进 rev", async () => {
  const { store } = tempStore();
  await store.init();
  await store.addSymbol(SYM);
  await store.addSymbol({ ...SYM, id: "cn:sz000001", code: "sz000001", sort: 200 });
  const revBefore = store.rev;
  await assert.rejects(() => store.reorderSymbols("cn", ["cn:sh600519"]), /invalid-order/); // 缺员
  await assert.rejects(() => store.reorderSymbols("cn", ["cn:sh600519", "cn:sh600519"]), /invalid-order/); // 重复
  await assert.rejects(() => store.reorderSymbols("hk", ["cn:sh600519", "cn:sz000001"]), /invalid-order/); // 组不匹配
  await assert.rejects(() => store.reorderSymbols("cn", "cn:sh600519,cn:sz000001"), /invalid-order/); // 非数组
  assert.equal(store.rev, revBefore);
  const same = await store.reorderSymbols("cn", ["cn:sh600519", "cn:sz000001"]);
  assert.equal(same.changed, false);
  assert.equal(store.rev, revBefore); // 幂等：不推进 rev、不落盘
});

import { writeFileSync } from "node:fs";

test("存储：历史「指数码当股票」记录升级翻 index 时告警剥除计数（评审轮2 P5）", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sk-store-"));
  const file = join(dir, "data.json");
  process.env.DSH_STOCK_KANBAN_FILE = file;
  const legacy = { ...SYM, id: "cn:sh000001", market: "cn", code: "sh000001", kind: "stock", name: "上证指数", quantity: 100, avgCost: 3000, buyTarget: 3500, sellTarget: 4500 };
  writeFileSync(file, JSON.stringify({ symbols: { "cn:sh000001": legacy }, global: { rev: 5, settings: { privacyMode: false }, updatedAt: "2026-01-01T00:00:00.000Z" } }));
  const warns = [];
  const store = new Store({}, { info() {}, warn: (m) => warns.push(String(m)) });
  await store.init();
  const sym = store.getSymbol("cn:sh000001");
  assert.equal(sym.kind, "index");
  assert.equal(sym.quantity, null);
  assert.equal(sym.buyTarget, null);
  assert.equal(store.rev, 5);
  assert.ok(warns.some((w) => w.includes("1 条历史记录")));
});

test("存储：动态指数注册持久化 + 重载重注册 + 导入兜底补注册（ADR-0011）", async () => {
  const { store, dir } = tempStore();
  await store.init();
  assert.deepEqual(store.global.knownIndexCodes, []);
  assert.equal(await store.registerIndexCode("cn", "sh000819"), true);
  assert.deepEqual(store.global.knownIndexCodes, ["cn:sh000819"]);
  assert.equal(await store.registerIndexCode("cn", "sh000819"), false); // 幂等不推进 rev
  assert.equal(store.rev, 1);

  // 重载：global 恢复 → identity 白名单重注册 → 指数记录保持 index
  const again = new Store({}, { info() {}, warn() {} });
  await again.init();
  assert.deepEqual(again.global.knownIndexCodes, ["cn:sh000819"]);
  const idxRec = {
    id: "cn:sh000819", market: "cn", code: "sh000819", quoteCurrency: "CNY", kind: "index",
    name: "有色金属", addedAt: "2026-12-17T00:00:00.000Z", sort: 1,
  };
  await again.addSymbol(idxRec);
  assert.equal(again.getSymbol("cn:sh000819").kind, "index");
  assert.equal(again.getSymbol("cn:sh000819").quantity, null); // 指数无持仓语义

  // 导入兜底：全新 store（独立数据文件、白名单空——注意 identity 注册表为进程级状态，
  // 用另一目录外码 sh000928 避免被本测试前半段注册污染）添加 kind=index 记录 → addSymbol 内补注册
  process.env.DSH_STOCK_KANBAN_FILE = join(dir, "fresh.json");
  const fresh = new Store({}, { info() {}, warn() {} });
  await fresh.init();
  const idxRec2 = { ...idxRec, id: "cn:sh000928", code: "sh000928", name: "中证能源" };
  await fresh.addSymbol(idxRec2);
  assert.equal(fresh.getSymbol("cn:sh000928").kind, "index");
  assert.deepEqual(fresh.global.knownIndexCodes, ["cn:sh000928"]);
});

test("存储：备份跨机迁移闭环（评审修复 🔴2）——importAll 并入备份注册表并持久化，新机保持 index", async () => {
  const { store: a, dir } = tempStore();
  await a.init();
  await a.registerIndexCode("cn", "sh930700");
  await a.addSymbol({ id: "cn:sh930700", market: "cn", code: "sh930700", quoteCurrency: "CNY", kind: "index", name: "评测指数", addedAt: "2026-12-17T00:00:00.000Z", sort: 1 });
  const payload = buildExportPayload(a.global, Object.fromEntries(a.symbols.map((s) => [s.id, s])));
  // 「新机」：进程内注册表清空 + 独立数据文件（_reset 模拟跨进程）
  _resetDynamicIndexRegistry();
  process.env.DSH_STOCK_KANBAN_FILE = join(dir, "fresh.json");
  const b = new Store({}, { info() {}, warn() {} });
  await b.init();
  const parsed = parseImportPayload(payload);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.rejected, 0); // 修复前：空注册表上整条 rejected（imported=0 实录）
  const result = await b.importAll(parsed.symbols, parsed.settings, parsed.knownIndexCodes);
  assert.equal(result.imported, 1);
  assert.equal(b.getSymbol("cn:sh930700").kind, "index");
  assert.deepEqual(b.global.knownIndexCodes, ["cn:sh930700"]); // 并集持久化
  const c = new Store({}, { info() {}, warn() {} }); // 重启复验：重注册 → 记录仍 index
  await c.init();
  assert.equal(c.getSymbol("cn:sh930700").kind, "index");
});
