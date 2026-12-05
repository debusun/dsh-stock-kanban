import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/* host 装配守卫（评审 Q7）：共账的前提是 host.mjs 只建一枚 chain，并把同一实例交给 quotes 与 charts——
 * 该接线此前零覆盖（变异探针已证：改成两枚 chain 时 Yahoo 会被打两次而无测试变红）。源码形态断言，
 * 与仓内 searchRoute 接线守卫同款。 */

const SRC = readFileSync(new URL("../src/host.mjs", import.meta.url), "utf8");

test("host 装配守卫：chain 只装配一次，quotes 与 charts 收同一实例", () => {
  const count = (needle) => SRC.split(needle).length - 1;
  assert.equal(count("createChain("), 1, "createChain 只能出现一次（装配处）——发现第二处即两本账、共账失效");
  assert.equal(count("createQuoteService({ chain })"), 1, "quotes 装配形态变化？共账前提是收同一 chain 实例");
  assert.equal(count("createChartService({ chain, quotes"), 1, "charts 必须收同一 chain 与 quotes——拆开即图表腿另立账本");
  assert.equal(count("createRoutes({ store, quotes, charts, chain,"), 1, "routes 必须同时收到 charts 与 chain");
});

test("host 装配守卫：图表路由接线与诊断出口在位", () => {
  assert.ok(/createChartService\(\{ chain, quotes, diag: \(row\) => diag\.append\(row\) \}\)/.test(SRC), "chart 服务的 diag 出口须接宿主诊断（provider.fail 落档）");
});
