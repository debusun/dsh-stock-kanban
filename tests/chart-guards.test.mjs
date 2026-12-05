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
