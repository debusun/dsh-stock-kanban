import test from "node:test";
import assert from "node:assert/strict";
import { CHAINS, CHART_CHAINS, BUILT_IN_PROVIDERS } from "../src/markets/chain.mjs";

/* 链序一致性守卫（评审 Q6）：CHART_CHAINS / CHAINS 引用的每个 (提供方, 形态) 都必须在提供方表里有对应腿——
 * 防止「链序表写了名字、表里没腿（或没该形态）」的静默漂移（Q2 的 crypto 错序正是链序表与生效序脱节的同类）。 */

test("图表链序一致性：CHART_CHAINS 引用的每个 (提供方, 形态) 都有对应腿", () => {
  const byName = new Map(BUILT_IN_PROVIDERS.map((p) => [p.name, p]));
  const bad = [];
  for (const kind of ["kline", "minute"]) {
    for (const [market, names] of Object.entries(CHART_CHAINS[kind] ?? {})) {
      for (const name of names) {
        const p = byName.get(name);
        if (!p) bad.push(kind + "." + market + ": 提供方 " + name + " 不在提供方表");
        else if (typeof p[kind] !== "function") bad.push(kind + "." + market + ": " + name + " 缺 " + kind + " 腿");
      }
    }
  }
  assert.deepEqual(bad, [], "链序表与提供方表漂移：\n" + bad.join("\n"));
});

test("快照链一致性：CHAINS 引用的每个提供方都在表里且带 fetch / handles", () => {
  const byName = new Map(BUILT_IN_PROVIDERS.map((p) => [p.name, p]));
  const bad = [];
  for (const [market, names] of Object.entries(CHAINS)) {
    for (const name of names) {
      const p = byName.get(name);
      if (!p) bad.push(market + ": 提供方 " + name + " 不在提供方表");
      else {
        if (typeof p.fetch !== "function") bad.push(market + ": " + name + " 缺 fetch");
        if (typeof p.handles !== "function") bad.push(market + ": " + name + " 缺 handles");
      }
    }
  }
  assert.deepEqual(bad, [], "快照链序与提供方表漂移：\n" + bad.join("\n"));
});

/* 链序钉桩（2026-12-08，钢人裁决 + grill 两轮定案；决策正文见 GLOSSARY「美股快照链」「部署地可达性」）：
 *  - 美股快照链首选提供方 = 腾讯美股：东方财富在部署机上可达性漂移（2026-11-16 起封锁、7 天 703 次 provider.fail），
 *    放行时单请求 ~1.1s；腾讯美股一次批量完整（名称、行情时间俱全）~48ms。
 *  - 美股 K 线链首选提供方保持东方财富：腾讯美股 K 线不复权、跨拆股周/月线有断点，EM 前复权（fqt=1）必须在前——
 *    勿以性能为由重序（本次裁决已否决的回退）。
 * 上面两条一致性守卫只管「引用的提供方都有腿」，管不住顺序被无意改回；顺序是数据里的假设，在此立碑。 */
test("链序钉桩：美股快照链首选腾讯美股；美股 K 线链首选东方财富（复权正确性）", () => {
  assert.deepEqual(CHAINS.us, ["tencent-us", "eastmoney", "yahoo"], "美股快照链序被改动：依据见 GLOSSARY「美股快照链」");
  assert.deepEqual(CHART_CHAINS.kline.us, ["eastmoney", "tencent-us"], "美股 K 线链序被改动：腾讯美股 K 线不复权，东方财富必须在前");
});
