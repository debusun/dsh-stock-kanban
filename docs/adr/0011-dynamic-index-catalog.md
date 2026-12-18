# ADR-0011：A股指数目录扩充与动态指数注册（smartbox ZS 行）

- 日期：2026-12-17
- 状态：已采纳（主人需求「查看所有 A股指数，如中证500、中证2000」）

## 背景

指数看盘链路（P0-2，2026-11-13）早已端到端可用：身份白名单（kind='index'，无持仓/目标价语义）、搜索目录本地匹配、行情链（腾讯→EM→新浪）与 K 线/分时全走既有 cn 通道，客户端徽章/提示/表单禁用齐备。但 `INDEX_CATALOG` 只收 5 个 A 股指数（上证/深成/创业板/科创50/沪深300），主流宽基（中证500、中证1000、上证50…）与数百个主题指数均不可见。中证2000（sh932000）腾讯/新浪批量行情均无返回（实测 2026-12-17），EM 备源本机 502 未验证——如实记为不可用，不冒充。

## 决策

1. **静态目录扩充主流宽基（零网络）**：`src/identity.mjs` 的 INDEX_CATALOG 增补 13 个 A 股指数——上证50（sh000016）、上证180（sh000010）、中证500（sh000905）、中证800（sh000906）、中证1000（sh000852）、中证A100（sh000903）、中证A500（sh000510）、中证流通（sh000902）、中证全指（sh000985）、中证国企（sh000955）、中证民企（sh000938）、创业板50（sz399673）、红利指数（sh000015）。码与名称全部经腾讯批量行情实测有返回（2026-12-17 收盘后探针）。建议口径：目录只收「主人会看的主流指数」，全部覆盖交给决策 2。

2. **动态发现：smartbox ZS 行收录（ADR-0006 修订）**：`parseSmartbox` 此前过滤 ZS（指数）行；现对 sh/sz ZS 行收录为 `{ market: "cn", kind: "index", source: "smartbox" }`。腾讯 smartbox 对「中证」等关键字返回的指数行实测丰富（中证流通/全指/国企/民企/A500…），搜索即发现任何腾讯携带的指数——这才是「所有 A股指数」的实际覆盖面（行情能取的才可看，行情取不到的目录再大也是死数据）。bj ZS 暂无返回，不放行。

3. **动态注册 = 行情校验后的持久白名单（安全不变量不放松）**：目录外指数码不经校验不得成为 index（沿用 P0-2 的 normalizeKind 白名单裁决）。链路：搜索行 kind=index → 客户端透传 kind 字段 → `resolveDirect(market, code, { chain, kind })` 对**指数形码**（sh/sz 六位数字、非股票/ETF 号段）放行格式层、走到行情实测——注册在行情校验通过后由路由 `store.registerIndexCode` 完成，写入 `global.knownIndexCodes`（"market:code" 数组，normalizeGlobal 清洗/去重/上限 1000）→ `newSymbolRecord` 的 normalizeKind 归一为 index。**号段门禁**：`registerIndexCode` 只收「不可能是股票」的码——股票号段（sh60/68/50-58、sz00/30/12/15/16/18）声明 index 一律拒收，防止伪造 kind=index 把正股记录强改成指数（绕过持仓语义的反向滥用）。重启重载由 store.init 重注册；备份导入由 `store.addSymbol` 按记录 kind=index 兜底补注册（备份 schema 不变——注册表可从记录反推，无需进备份格式）。

4. **kind 透传**：`api.add`/`store.addSymbol`/`addCode` 增加 kind 参数（仅搜索结果行与直连目录码携带；直连目录外码按 stock 走既有校验，用户可经名称搜索找到指数）。客户端零新 UI 键（kind.index 徽章与 index-note 文案既有）。

## 被否决方案

- **把 INDEX_CATALOG 整个换成数据文件（data/indices.json）**：identity/model 在客户端 bundle 图内（ADR 评审 Q3 实录），浏览器侧无法读 node 数据文件；且指数目录的搜索体验（零网络本地匹配）会退化成每次搜索读文件。静态小表 + 动态注册更贴合「小而稳定的不发行数据文件」既有分工（GLOSSARY）。
- **normalizeKind 直接信任存储的 kind='index'**：放松 P0-2 不变量（import 容忍面变大），且动态码仍需注册来源；注册表方案以等量持久化代价保住不变量。
- **resolveDirect 内按行情类型标记（腾讯行尾 ~ZS~）判指数**：备源（新浪/EM）无此标记，同一码不同腿分类不一致；且绕开了「ZS 行声明 + 行情校验」的双重来源。

## 已知限制

- 中证2000 指数（sh932000）：腾讯/新浪批量行情无返回（实测），EM 备源本机 502 未验证——当前不可添加；中证2000 ETF（563300/159531 等）照常可按 ETF 添加。
- 动态注册表随 global 持久化，与 settings 同文件；上限 1000 条防膨胀。

## 评审修复（2026-12-17 同日，双模型独立评审 🔴×2 + 🟡×1 全部采纳）

1. **号段门禁收敛为 cn-only 形码唯一判定 `isDynamicIndexShape`（🔴1 + 🟡3）**：仅 cn、sh/sz 六位非股票/ETF 段，三处共用（resolveDirect 放行 / registerIndexCode 门禁 / normalizeKnownIndexCodes 清洗）。此前 `registerIndexCode` 的 hk 分支 + 路由只看 `body.kind`，构成「同源 POST {hk, hk00700, kind:index} 把正股强改为指数、重载剥持仓」的实测向量（评审复现 S1a/S1b）；修复后注册以解析器裁决（`resolved.kind === "index"`）为准，body.kind 降级为建议——声明不改变分类、伪造声明零污染。hk 数字码与正股同形无法段级区分，hk/bj/四位码分支全部退役（hk 指数全在静态目录；bj 无 smartbox ZS 行）。

2. **备份迁移闭环（🔴2）**：原决策 3 声称的「导入由 store.addSymbol 兜底补注册」在真实导入路径（importRoute → **importAll**）上不存在，且空注册表机器上 parseImportPayload 的身份校验先拒记录——跨机迁移整条丢弃（评审复现 S2 imported=0 实录）。修复：备份 payload 附加可选 `knownIndexCodes`（缺省 [] 向后兼容，schemaVersion 不动，旧版导入方忽略）；parseImportPayload 在逐条归一化**之前**并入注册表，旧版备份按记录 kind=index 反推兜底注册（「注册表可从记录反推」由此为真）；importAll 增第三参 `knownIndexCodes` 并入并持久化（routes 已接线，并集只增不减）。

3. **污染自愈**：normalizeKnownIndexCodes 以唯一形码判定清洗，历史 hk/四位/bj 污染键随 global 载入自动剔除；store.init 剥持仓仅内存不回写原始 JSON，被翻记录的持仓可随本修复恢复（仅污染后被单独 patch 过的记录除外）。

回归测试：identity（hk/四位/bj 拒收断言）、model（备份往返 + 旧版反推双场景，`_resetDynamicIndexRegistry` 测试缝模拟新机）、store（导出→新机导入→重启复验全链）、routes（sz300750/hk00700 伪造声明归一 stock、注册表零污染）。全量 591/591。
