# 添加对话框单输入框归并 + 对话框表面收回 360px 实施计划

## 目标

- 功能一（grill Q1/Q2/Q3/Q6/Q7）：添加标的对话框退役常驻「直接输入代码」区块，搜索框成为唯一输入；无匹配/搜索失败且代码可归一化时，在结果区渲染「按代码添加」动作行；失败反馈统一走 toast。随本轮修复 `searchCrypto` 交易对全码（`BTC-USDT`）搜不到的缺口，并在 `resolveDirect` 补齐两类拒收门禁（港股人民币柜台 8xxxx、美股点号类别股）。
- 功能二（grill Q4）：面板宽度按内容分配——`data-surface="dialog"`（添加+设置）收回 360px 与一级列表一致；`data-surface="detail"` 保持 420px；设置页英文副标 "CN convention" 缩短为 "CN" 以消除 360 下的裁尾压线。
- 流程（grill Q5）：实现 + 全套验证 + 实拍目验材料，**不发版**（不 bump、不 tag、不 push）。

## 架构快照

- 添加路径的唯一服务端入口是 `POST /symbols/add` → `resolveDirect`（行情链实测校验），搜索结果行与直连代码本就共用它；本次归并只是把 UI 的"发现"与"录入"合一，服务端零改动（门禁是既有校验函数内部收紧，见 Task 2）。
- 添加对话框骨架纪律不变：对话框骨架一次构建永不 `replaceChildren`（软键盘/IME 保活），只有状态区 `statusEl` + 结果区 `resultsEl` 属安全重建区。动作行落在 `resultsEl`（安全区），输入框 `queryInput` 的节点身份与键盘绑定不动。
- 客户端 bundle 经 esbuild 打包 `lib/client.js`（`__APP_VERSION__` 注入断言内置）；`src/markets/search.mjs` 仅服务端使用，不在 bundle 内。
- 面板宽度由 `--skc-panel-w` 表面变量驱动，`placePanel`（ResizeObserver）在宽度变化时重锚定；机制不动，只改 CSS 变量取值。

## 全局约束

- 运行时零 npm 依赖；i18n zh/en 双字典，parity 有守卫测试，键增删必须双侧对称。
- 渲染层改动必跑 `npm run build`（重建 `lib/client.js`）+ `scripts/cdp-shot.mjs`；build/test 前 `test -d node_modules` 且无 headless chrome 进程（`pgrep -f '[c]hrome-cft'` 单独一条命令跑）。
- 标的池 `data/*.json` 不得手改（本计划不触 data）。
- 仓库惯例直接落 `main`（单作者仓，主人已批准本流程），不 push、不发版。
- 无额外全局约束（无版本下限/平台变更）。

## 输入工件

- 设计共识：本会话 2026-11-25 grill-with-docs 两轮问答（Q1–Q9 全部按推荐定案，Q5 改"先不发版"）。
- 分析依据：`docs/ui-redesign.md` §8.5–§8.6（360/420 由来）、`GLOSSARY.md`（报价校验/行情链）、`ADR-0006/0007/0008`。

## 文件结构与职责

- Modify: `src/markets/search.mjs` — `searchCrypto` 交易对全码剥后缀匹配；`resolveDirect` 两类门禁。
- Modify: `client/add.mjs` — 删直连区块，合并为 `addCode(code, knownName)` 单添加路径；结果区动作行。
- Modify: `client/i18n.mjs` — 退役 8 键、改写 2 键、新增 1 键（双侧对称）；en `colorsem.sub.redup` → "CN"。
- Modify: `client/styles.mjs` — 删 `.skc-direct*` 6 条规则；`--skc-panel-w` 表面拆分（detail 420 / dialog 360）。
- Modify: `scripts/cdp-shot.mjs` — 新增添加对话框实拍轮（复用既有设置页轮 ④ 的模式）。
- Modify: `tests/search-index.test.mjs` — crypto 全码搜索 + 两类门禁用例。
- Modify: `tests/client-round3.test.mjs` — 直连内联错误块改写为动作行契约；styles 面板宽断言改写。
- Modify: `GLOSSARY.md`、`docs/ui-redesign.md`、`docs/verification.md` — 术语与判例追记。
- Create: 无新文件。

## 任务清单

### Task 0: 环境前置检查

- 目标：确认可构建可测试。
- 涉及文件：无改动。
- 验证范围
- [ ] Step 1: 逐条单独跑（禁入复合命令）：
- Run: `test -d node_modules && echo OK`（工作目录 `dsh-stock-kanban/`）
- Expected: 输出 OK；缺失则 `npm_config_cache=/home/ubuntu/workspace/.dsh-research/npm-cache-dsh-stock-kanban npm ci`
- Run: `git config core.hooksPath`
- Expected: 输出 `.githooks`；缺失则 `git config core.hooksPath .githooks`
- Run: `pgrep -f '[c]hrome-cft'`
- Expected: 空输出；非空先 `node scripts/cdp-shot.mjs --down` 后复核

### Task 1: searchCrypto 交易对全码搜索修复

- 目标：`search("crypto", "BTC-USDT")` 能命中本地表与 OKX 清单（按 base 匹配）。
- 涉及文件：`src/markets/search.mjs`（`searchCrypto`）、`tests/search-index.test.mjs`。
- 接口契约
  - Consumes: `search(market, query, { chain })` 既有签名不变；`COMMON_COINS` 代码内本地表。
  - Produces: `searchCrypto` 内部 `baseQ` 推导（`/^([A-Z0-9]{1,20})-[A-Z0-9]{1,20}$/` 命中时取 base 段，否则原串大写）；无导出面变化。
- 验证范围
- [ ] Step 1: 写失败测试。`tests/search-index.test.mjs` 仿既有「globalThis.fetch 换桩」模式新增块：fetch 桩抛错（OKX 不可达），断言 `search("crypto", "BTC-USDT")` 的 rows 含 `id === "crypto:BTC-USDT"`（本地 25 币表命中）且 `error === "okx-unavailable"`；再断言小写 `"eth-usdt"` 命中 `crypto:ETH-USDT`；对照 `"zzz-usdt"`（base 不在表）rows 为空。
- Run: `node --test tests/search-index.test.mjs`
- Expected: 新块失败（现实现 `"BTC".includes("BTC-USDT")` 为 false，rows 为空）
- [ ] Step 2: 确认失败信号（上述 Expected）。
- [ ] Step 3: 最小实现：`searchCrypto` 内 `const pair = /^([A-Z0-9]{1,20})-[A-Z0-9]{1,20}$/.exec(q); const baseQ = pair ? pair[1] : q;`，`symbol.includes(baseQ)` 与 `i.base.includes(baseQ)` 替换原 `q` 匹配；名称匹配仍用 `raw`。
- [ ] Step 4: 确认通过。
- Run: `node --test tests/search-index.test.mjs`
- Expected: 全绿（含既有块）

### Task 2: resolveDirect 两类拒收门禁

- 目标：添加路径拒收港股人民币柜台（8xxxx）与美股点号类别股，返回 `{ ok: false, error: "invalid-format" }`（路由既有映射 → 422 `invalid-identity` → 客户端「代码格式无效」）。
- 涉及文件：`src/markets/search.mjs`（`resolveDirect`）、`tests/search-index.test.mjs`。
- 接口契约
  - Consumes: 同文件既有 `isHkRmbCounter`（`^(hk)?8\d{4}$`）；既有测试文件的 chain 桩模式（`resolveDirect` 块所用注入链）。
  - Produces: `resolveDirect` 行为收紧；签名与返回形态不变（`error: "invalid-format"` 为既有枚举值）。门禁放在 `normalizeInputCode` 之后、`makeIdentity` 之前；指数目录别名（如 `us:IXIC`）无点号、不受影响。
- 验证范围
- [ ] Step 1: 写失败测试。仿同文件既有 `resolveDirect` 块的 chain 桩新增：`resolveDirect("hk", "80700", …)` 与 `("hk", "hk80700", …)` 均 `{ ok: false, error: "invalid-format" }`；`resolveDirect("us", "BRK.B", …)` 同；`resolveDirect("us", "AAPL", …)` 不被点号门禁误拒、走到行情路径——该文件无现成 AAPL resolveDirect 块（评审 P6 勘误），仿 IXIC 块（L214-250，fetch 桩按 `qt.gtimg.cn/q=us<CODE>` 键控返回 `v_us<CODE>` 文本）构造 usAAPL 夹具。
- Run: `node --test tests/search-index.test.mjs`
- Expected: 三个新断言失败（现实现放行）
- [ ] Step 2: 确认失败。
- [ ] Step 3: 最小实现：`resolveDirect` 归一化后加两行——`if (market === "hk" && isHkRmbCounter(normalized)) return { ok: false, error: "invalid-format" };` 与 `if (market === "us" && normalized.includes(".")) return { ok: false, error: "invalid-format" };`（注释引 GLOSSARY 两态语义：这两类是身份模型不可表达，非传输故障）。
- [ ] Step 4: 确认通过。
- Run: `node --test tests/search-index.test.mjs`
- Expected: 全绿
- [ ] Step 5: GLOSSARY `报价校验` 条目追记一句：添加校验拒收两类——港股人民币柜台（8xxxx，报价 CNY 与身份模型 HKD 不符）与美股点号类别股（报价链按点号切分会取错标的）。
- [ ] Step 6: checkpoint commit ①：`fix(markets): crypto 交易对全码可搜 + 添加校验拒收港柜 8xxxx 与美股点号类别股`（本任务 + Task 1 产物；纯 src，不涉 `lib/client.js`）。

### Task 3: 添加对话框单输入框归并

- 目标：退役常驻直连区块；搜索框唯一输入；无匹配/失败态动作行；失败反馈统一 toast。
- 涉及文件：`client/add.mjs`、`client/i18n.mjs`、`client/styles.mjs`、`tests/client-round3.test.mjs`。
- 接口契约
  - Consumes: `normalizeInputCode`（`../src/identity.mjs` 既有导出，与 `MARKETS` 同源 import）；`store.addSymbol(market, code, patch)` 既有签名；`t/tErr/errText` 既有文案机制；`err.invalid-identity` 既有错误键。
  - Produces: i18n 新键 `add.direct-add`（zh「按代码添加 {code}」/ en "Add by code: {code}"）；动作行 `button.skc-add-row[data-id="direct-add"]`（Task 5 实拍轮与文档引用）。
- 验证范围
- [ ] Step 1: 改写测试（先红）。`tests/client-round3.test.mjs` L139–167「直连代码内联错误」块整体替换为动作行契约块：
  - a) 桩 `okJson({ rows: [], error: null })`，输入 `600519` → 出现 `.skc-add-row[data-id="direct-add"]`，行内含 `sh600519`，`aria-label === t("add.direct-add", { code: "sh600519" })`；
  - b) 点击后 spy store 收到 `addSymbol("cn", "sh600519", null)`，成功 → `setToast` 收到 `t("toast.added", { name: … })`；
  - c) 桩返回 409 → `setToast` 收到 `t("toast.duplicate")`（不再有 `.skc-direct .skc-error`）；
  - d) 未搜索（教学空态）与结果行存在两种状态 → 无动作行；
  - e) 输入 `zzz`（归一化失败）→ 无动作行，无匹配文案 = `t("add.no-match", { q: "zzz" })`。
  - f) 桩 `okJson({ rows: [], error: "smartbox-unavailable" })` → statusEl 呈现 `t("add.search-error", { e: … })` 且动作行在（R1 两态钉：无匹配与搜索失败都要出动作行，防实现误加 `!searchError` 门控）。
  - 另在 styles 断言块（本任务不改宽度，仅顺带核对）不动。
  - 搜索触发沿用块内既有 fire + Enter + `sleep(20)` 模式（Enter 直呼 `doSearch`，绕开 300ms debounce）。
- Run: `node --test tests/client-round3.test.mjs`
- Expected: 新块失败（`.skc-direct` 仍存在、动作行不存在）
- [ ] Step 2: 确认失败。
- [ ] Step 3: 实现 `client/add.mjs`：
  - 删状态 `directCode/directError` 与 `direct/directTitle/directRow/directInput/validateBtn/directHint/paintDirect` 全部构建、监听与 render 更新（含 L315–320 的直连文案刷新、L226 `el.append` 的 `direct` 参数、import 中不再使用的符号）；骨架变为 `el.append(head, tabs, queryInput, scrollRegion)`。
  - 合并添加路径：`addCode(code, knownName)` 取代 `addDirect`——`busy` 守卫；成功 toast 名 = `knownName ?? result.result?.symbol?.name ?? code`；`isDuplicate` → `toast.duplicate`；其余失败且 `!result.conflict` → `toast.op-failed`（`errText`）；`result.conflict`（rev 冲突：`store.mjs` mutate 已自带 refreshState + `toast.conflict`）不再重复 toast，与现行 addResult（L102）/addDirect（L123）守卫同口径；`addResult` 改为调 `addCode(row.code, row.name)`。
  - import 增加 `normalizeInputCode`；`queryInput` 的 input/keydown 绑定（Enter → `doSearch`、Escape → 关闭）原样保留（grill Q6：不引入 Enter 直加语义）；render 末尾（`resultsEl` 重建后）派生动作行：`!searching && results !== null && resultsEl.children.length === 0 && (candidate = query.trim() ? normalizeInputCode(market, query.trim()) : null)` 时，构建 `button.skc-add-row`（`data-id="direct-add"`、`disabled = busy || known.has(`${market}:${candidate}`)`、known 时追加 `t("badge.added")` 徽章、`aria-label = t("add.direct-add", { code: candidate })`、主文案 `skc-add-name` = candidate、加号图标同结果行），click → `addCode(candidate, null)`；该行落在既有焦点归还循环的 `[data-id]` 扫描内（自动获得焦点归还）。
  - 文件头注释更新（第三轮"直连区"描述改为第六轮归并口径，注明 2026-11-25 主人决策）。
- [ ] Step 4: i18n（双侧对称）：退役 `add.direct`、`add.direct.cn`、`add.direct.hk`、`add.direct.us`、`add.direct.crypto`、`add.validate`、`add.hint`、`add.not-found`；改写 `add.no-match` → zh「没有找到「{q}」」/ en `No match for “{q}”.`；`add.search-error` → zh「搜索暂时不可用：{e}」/ en `Search unavailable: {e}.`；新增 `add.direct-add`（见 Produces）。
- [ ] Step 5: `client/styles.mjs` 删除 `.skc-direct` 相关 6 条规则（L365–370）。
- [ ] Step 6: 确认通过 + 回归。
- Run: `node --test tests/client-round3.test.mjs && node --test tests/client-restyle.test.mjs && node --test tests/i18n.test.mjs`
- Expected: 全绿（restyle 的「搜索不重建输入框」节点身份断言不受影响）
- [ ] Step 7: 构建产物。
- Run: `npm run build`
- Expected: 构建成功、注入断言通过、`lib/client.js` 更新
- [ ] Step 8: checkpoint commit ②：`feat(client): 添加对话框单输入框归并——无匹配/失败态按代码添加动作行（主人 2026-11-25 拍板；直连常驻区块与内联错误机制退役）`（含 `lib/client.js` 重建）。

### Task 4: 对话框表面收回 360px

- 目标：`data-surface="dialog"` 360px、`data-surface="detail"` 420px；设置页 en 副标缩为 "CN"；测试钉同步。
- 涉及文件：`client/styles.mjs`、`client/i18n.mjs`、`tests/client-round3.test.mjs`。
- 接口契约
  - Consumes: Task 3 改写后的 `tests/client-round3.test.mjs`（顺序执行避免编辑冲突）。
  - Produces: CSS 精确串 `.skc-panel[data-surface="dialog"]{--skc-panel-w:360px}` 与 `.skc-panel[data-surface="detail"]{--skc-panel-w:420px}`（测试与文档引用）。
- 验证范围
- [ ] Step 1: 改写 styles 断言块（先红）：L71–80 块的 `--skc-panel-w:420px` 存在性断言替换为两条精确串断言（上述 Produces 两串）；块标题改为「一级/对话框 360px、详情 420px」口径；L432–461 表面切换块仅改断言消息文案（dialog 两处「（420）」→「（360）」）。
- Run: `node --test tests/client-round3.test.mjs`
- Expected: styles 块失败（CSS 仍是合并选择器）
- [ ] Step 2: 确认失败。
- [ ] Step 3: `client/styles.mjs` L110 拆分为两行（Produces 两串），其上注释行改写为「详情 420（第五轮）；对话框收回 360 与一级列表一致（第六轮 2026-11-25，主人提议）」；`client/i18n.mjs` en `"colorsem.sub.redup": "CN convention"` → `"CN"`（zh「A股惯例」不动；colorsem 测试取自字典无硬编码钉）。
- [ ] Step 4: 确认通过。
- Run: `node --test tests/client-round3.test.mjs && node --test tests/client-settings-colorsem.test.mjs`
- Expected: 全绿
- [ ] Step 5: 构建产物。
- Run: `npm run build`
- Expected: `lib/client.js` 更新
- [ ] Step 6: checkpoint commit ③：`fix(ui): 对话框表面（添加/设置）收回 360px 与一级列表一致，详情保持 420；设置页 en 副标缩为 CN（第六轮 2026-11-25）`（含 `lib/client.js` 重建）。

### Task 5: cdp-shot 补添加对话框实拍轮

- 目标：`scripts/cdp-shot.mjs` 实拍轮覆盖添加对话框（360 宽度可视化验证的观测面），并支持 en 语镜抽查。
- 涉及文件：`scripts/cdp-shot.mjs`。
- 接口契约
  - Consumes: 面板底栏添加入口（`panel.mjs` footer `data-action="add"`，评审已核在位 L272）与既有 ④ 设置页轮的「点击 → 可见即拍 → 收起」模式；插件语言通道 = `<html lang>`（`client/i18n.mjs` resolveLang 首选 html lang、navigator.language 仅兜底；`main.mjs` langObserver 监听 documentElement 的 lang 属性变更 → setLang → renderAll）。
  - Produces: 截图目录新增添加对话框轮图；`--lang en-US` 可选参数（en 语镜重拍，经 html lang 通道）。
- 验证范围
- [ ] Step 1: 通读脚本（288 行）后实现：仿 ④ 轮新增 ⑤ 添加轮（打开 → `shotEl` → 返回列表）；头部注释轮次清单同步；`--lang` 改走 **Runtime.evaluate 写 `document.documentElement.lang`**（评审 P2 勘误：`Emulation.setLocaleOverride` 只动 navigator.language，html lang 非空时被 resolveLang 忽略，会拍出 zh 图冒充 en）——写前读存原值；**拍摄前可观测门**：evaluate 读回 html.lang === 目标值，且断言任一已知键英文形态已渲染（如添加页占位符 === "Name or code"），门不绿即中止该轮非零退出，杜绝 zh 冒充 en；拍后 evaluate 还原原值并读回复核。
- Run: `node --check scripts/cdp-shot.mjs`
- Expected: 语法通过
- [ ] Step 2: checkpoint commit 随 Task 6 docs 一并（脚本属验证基建，不入 ③）。

### Task 6: 全套验证 + 实拍 + 文档追记

- 目标：红绿确认、实拍目验材料、判例法追记；不发版。
- 涉及文件：`docs/verification.md`（§12.70）、`docs/ui-redesign.md`（§8.21）、`GLOSSARY.md`（行情链条目改名 + 新条目）。
- 接口契约
  - Consumes: Task 3 产出的 `add.direct-add` 键与动作行 DOM；Task 4 产出的 360/420 CSS；Task 5 的脚本轮次；`scripts/hot-deploy.mjs`（装机根热部署 `lib/client.js`，实拍指纹一致的前提）。
  - Produces: verification §12.70、ui-redesign §8.21 判例（后续轮次引用）。
- 验证范围
- [ ] Step 1: 全量测试。
- Run: `npm test`
- Expected: 全绿（基线 507/507 = 评审第 1 轮基线实跑口径，log 见评审 scratch baseline-npm-test.log；§12.70 记本轮实跑计数，禁止引用旧轮次数字作基线）
- [ ] Step 2: 实拍。`node scripts/hot-deploy.mjs lib/client.js` → headless Chrome 按 cdp-shot 头注纪律后台起跑 → `node scripts/cdp-shot.mjs`（zh 全轮）→ `node scripts/cdp-shot.mjs --lang en-US --out /tmp/skc-shots-en`（en 抽查走 Task 5 的 html lang 通道，拍摄前可观测门强制生效：设置页三卡无裁尾、添加动作行英文标签完整）。
- Expected: 退出码 0；console error 0；层哨兵绿；截图可见添加/设置面板宽与列表一致（360）
- [ ] Step 3: 文档追记：`docs/verification.md` 新增 `## 12.70 添加对话框归并 + 对话框表面 360px（2026-11-25，未发版）`（事件、命令指针、未验证项如实标注）；`docs/ui-redesign.md` 新增 `### 8.21 第 17 轮：添加对话框单输入框归并 + 对话框表面收回 360px（2026-11-25）`（§8.18–§8.20 已被第 14–16 轮占用，评审 P1 勘误；含 grill 决策与禁改契约更新）；`GLOSSARY.md` 行情链条目「直连添加校验」→「添加校验」，新增条目「按代码添加（Add-by-code）」（定义 + _Avoid_: 直连输入（已退役））。
- [ ] Step 4: checkpoint commit ④：`docs: verification §12.70 + ui-redesign §8.21 + GLOSSARY 添加校验口径`（含 Task 5 脚本改动）。
- [ ] Step 5: 汇报：全量测试计数、四笔提交清单、截图路径，附目验要点（360 一致性、动作行形态、设置三卡 zh/en），等主人目验后再议发版。

## 执行纪律

- 开始实现前批判性复查本计划；发现缺项/矛盾/命令失效先修计划再动手。
- 按任务顺序执行，不无声跳步；每任务完成即跑其验证；红灯不进下一任务。
- Task 3 与 Task 4 都改 `tests/client-round3.test.mjs`，必须严格顺序执行。
- 遇阻（测试基线不符、CDP 假活、hot-deploy MISMATCH）立即停下说明，不猜。
- 当前在 `main`：仓库惯例直接落 main（主人已批准），不 push、不发版；pre-push 钩子因不 push 自然不触发。
- 回退方案：①②③④ 四笔 checkpoint commit 即回退点；任务中遇不可归因红灯或产物损坏，`git reset --hard` 至最近 checkpoint（本地未 push，安全）并停下说明，不裸奔前进（评审 P7）。

## 最终验证

- `npm test` 全绿；`node scripts/cdp-shot.mjs` 退出码 0（zh 轮 + 新增添加轮）；`--lang en-US` 轮无裁尾；`git status` 干净（四笔提交后无残留）；`git log --oneline -5` 显示 ①②③④。
