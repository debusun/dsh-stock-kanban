# AGENTS.md — dsh-stock-kanban

DSH 插件（盯盘胶囊 + 面板 + 分时/K 线）。运行时零 npm 依赖；devDeps：esbuild、jsdom。

## 每轮生效

- clone 后一次性：`git config core.hooksPath .githooks`（pre-commit 对暂存 `.mjs` 做语法闸；pre-push 跑全套 `npm test` + 产物新鲜度 build+diff `lib/client.js`，红灯不得落进远端历史）。
- build/test 前：`test -d node_modules`，缺失先 `npm ci`——**`dsh plugin add/remove` 会清掉 workspace 的 node_modules**（2026-10-27、2026-11-10 两次实录）；同时确认无 headless chrome 进程：`bash scripts/check-chrome-clean.sh`（自报计数、非零退出即不干净；调用命令行任何位置——含 echo/sed 标签——勿出现该字样，字面量一旦进命令行即自匹配：2026-11-17 首录、2026-12-08/09 retro 又三连）——pre-push 同口径只计测试进程，桌面浏览器 chrome 不拦（headless 曾把 npm test 22s→700s）。
- 改 `client/` **或 `src/{identity,model,portfolio,sessions}.mjs`**（四文件在客户端 bundle 图内，评审 Q3 实录：只加 `nyDate` 导出即令产物陈旧）后必跑 `npm run build`（esbuild 打包 `lib/client.js`；`__APP_VERSION__` 由 package.json 注入，设置页页尾展示，构建脚本自带注入断言）。渲染层改动再跑 `scripts/cdp-shot.mjs`（纪律见其头注：chrome 一律后台起跑、假活 `--down` 重启、重活前进程清零）。
- 验证链一律 `set -o pipefail;` 前缀（如 `set -o pipefail; npm test 2>&1 | tail -5`）——管道里 grep 匹配成功会吞掉命令的失败退出码，带伤提交实录 2026-12-01（round3 断言过期随链入历史，amend 修复）。
- 新增 ui 键 = 在 `tests/client-slice-seam.test.mjs` 的 MATRIX 加一行（真实 setter → 扇出 → 读该键的视图有反应；守卫按 `DEFAULT_UI` 键集对齐，不加行即红）。三消费方的门仍在各自视图：panel `STRUCTURAL_UI_KEYS` / list（lastMarket‖holdingsOnly）/ detail（maVisible 走活区）——漏门由矩阵当场抓（2026-12-01 chip 卡死实录；2026-12-07 矩阵化）。切片新增非 ui 维度（如 breadth）时 `deriveChanged` 一律按内容比对、勿用引用（breadth 每拍重建 chrome 实录，ADR-0004 追记）。
- 凡 openPanel/轮询类测试，末尾 `store.dispose()`——轮询定时器保活事件循环会挂起测试进程（2026-12-01 两实录）。
- 面板视觉取证通道见 `docs/tech-notes.md` §13（在线浏览器 CDP 探测/截图优先，headless 单实例纪律照旧；截图文件名带构建指纹）。
- 发版链：**先 `node scripts/refresh-pools.mjs`（dry-run）核对 diff——实质变化（新增/真改名/缩量）才 `--apply` + chore(data) 随版带上，纯 XD/XR/DR 日戳漂移或空 diff 跳过**（节奏条款见 `data/README.md`）→ bump → build → `chore(release)` → tag → push → `../01_docs/dsh-intall-know-how/tools/release-monitor.sh <owner/repo> <tag> <npm包> <版本>`（**`../` 自仓库根解析，bash cwd 非仓库根时先 cd**——2026-11-16 实录 workspace 根 cwd 致 exit 127；两阶段轮询，铁律见 know-how 018：窗口内不重推 tag）。
- 发版约定：tag 用轻量 tag（`git tag vX.Y.Z`，与历史一致）；先提 fix 提交（不含版本号），再提 `chore(release): vX.Y.Z`（`package.json` + `package-lock.json` 根版本两处 + 重建 `lib/client.js`——lock 根版本须与 package.json 同版、不同步不 tag：工作区 know-how 031，守卫在 `tests/package-shape.test.mjs`；0.3.16 / 0.3.17 曾漏，2026-12-07 补齐）；验证记录新编号取 `docs/verification.md` 末尾 §12.N+1。**发布后的 bookkeeping（升级记录 + 主人点验回填）合并为一笔 docs commit**，不逐项拆分。发布推送前跑 `scripts/ci-parity.sh`（无宿主布局克隆全量 npm test，防环境依赖守卫漏网——2026-11-14 v0.3.3 CI 红灯实录，RUN 43477989591；输出自动 tee 到 workspace scratch 的 ci-parity-logs/ 目录，CI_PARITY_LOG_DIR 可覆盖）与 `scripts/sensitive-scan.sh`（diff 上个 tag..HEAD 新增行：密钥/凭据 + 本机绝对路径，零命中才发——2026-12-09 v0.3.18 实录：临场正则过窄漏 15 处本机路径，加宽才拦下，遂脚本化）。
- 联网 npm 命令（`npm view` / `npm ci` / `npm publish`）前把 `npm_config_cache` 指到 workspace 内缓存目录（本机 `~/workspace/.dsh-research/npm-cache-dsh-stock-kanban`）：沙箱 `~/.npm` 只读，会报 EROFS（workspace AGENTS 的 npm 一节有完整规则）。

## 仓库事实（易踩）

- **热部署用脚本勿手搓**：`node scripts/hot-deploy.mjs <仓库相对路径...> [--dest 装机根] [--dry-run]`——050 纪律编码化（备份+同目录临时+rename 断链+逐字节 cmp 断言+nlink 核验），仓库相对路径＝装机相对路径；宿主重启前不生效（ESM 缓存）。（2026-11-17 retro：手搓 bash 循环曾因 src/ vs src/markets/ 路径写错致 MISMATCH，收尾断言拦下）
- **分时/图表线上故障先看 diag**：`~/.dsh/stock-kanban/stock-kanban-diag-<UTC日期>.jsonl`（errors 档默认开，文件名按 UTC 日期滚动）——`provider.fail`（全部取数路径统一：`market` + `ns` 字段区分——`snap` 快照、`kline:<周期>` / `minute` 图表、`breadth` 涨跌家数、`calendar` 交易日历；`chart.*.fail` 已于 2026-12-05 随美股图表链并入行情链而退役）/`route.status`，退避计数与 backoffMs 就在事件里；各账本退避状态另见 `/health` 的 `providers` 与 `breadth` 键。**记账机制唯一载体＝取数闸 `src/fetch-gate.mjs`**（GLOSSARY）——新增上游调用一律经它取数，勿再手写退避/在途合并；**补一条图表腿 = 改 `src/markets/chain.mjs` 的 `CHART_CHAINS` 一处 + 对应 markets 模块的 `kline` / `minute`**（ADR-0007 补章）。
- **上游可达性一键矩阵**：`node scripts/probe-upstreams.mjs [--f56]`——EM 双协议/编号镜像域/Yahoo 双域/雪球引导/binance/腾讯逐源结论 + DNS 栈；EM 恢复可达后 `--f56` 一键定谳美股分时量纲（§12.67 未验证项）。
- **活体轮询拍探针（切片 / 门控类改动的现场取证）**：`node scripts/cdp-poll-probe.mjs probe [label] [minTicks] [maxWaitMs]`——面板打开期间每拍是否重建 chrome（picker 批次 / option 身份 / header 变更 + 页内 fetch 记录）；`reload` 子命令＝热部署后硬刷新 + 指纹硬比对。红转绿用法、退出码与判读规则见脚本头注；纪律同 `scripts/cdp-shot.mjs`（重活前 chrome 清零、用完 `--down`）。读数 `verdict=INVALID` 勿引用——先看页面错误条（§12.78 探针自伤实录）。
- **npm 页 README 来自发布 tarball**：改 GitHub README 不改 npm 页，随下次发版生效；渲染面守卫见 `tests/readme-portability.test.mjs`（禁浮动排版，v0.2.1 错位实录）。
- i18n 为 zh/en 双字典，parity 与键位对齐有守卫测试——新文案两字典同步加。
- 市场注册条目（dsh-m/registry.json）：兼容句与 `verified` 的核对是 **DSH 升级动作**（know-how 008），不挂在插件发版上；插件发版仅在兼容句已腐烂时顺带修正。`verified` 只记实测 DSH 运行时版本，**严禁混入插件自身版本**（铁律 022；本地守卫 `tests/registry-verified.test.mjs`，dsh-m 侧 validate-registry 已门禁化为硬错误；2026-11-13 0.3.0 发版实录曾误填）。
- 验证记录写 `docs/verification.md`（§12.x 追记式判例法，含未验证项与降级——未验证不冒充已验证；文件头有检索索引）。**机读事实（CI run id/发布时间戳/npm 三键/产物 sha）禁手抄**——只留可查命令指针（`gh run list` / `npm view` / release-monitor 日志）；决策正文写单一权威（ADR/GLOSSARY/data README），verification 只记事件与指针。归档线：满 §12.80 或 ~1500 行时已闭环节移 docs 下 verification-archive.md（留索引行，文件届时创建）。
- 产物核证探针用 minify 免疫标记：字符串字面量（版本号等）与 `lib/client.js` 逐字节 diff/cmp；局部标识符会被 minify 混淆（2026-11-12 实录：`pullSequence` 计 0 被误读为代码缺失）。中文字面量在 lib 内是 `\uXXXX` 转义形态（esbuild minify 默认 charset=ascii），产物判据须用 `grep -cF` 转义定串或 ASCII 标记——BRE 单反斜杠 `\u` 会被吞为 `u`，不可用（2026-11-14 实录：中文新文案字面量判据恒 0，双态检出力以 -F 实证）。`grep -c` 计 0 即 exit 1，禁入 `&&` 链。
- 探针必须 import 生产解析函数（如 `src/markets/search.mjs` 的 `parseSmartbox`），不得复制正则；现成入口 `scripts/probe-markets.mjs`。（2026-11-13 实录：手写正则的反转义错误被误读为上游格式。）
- 客户端单测勿钉随真实时钟漂移的状态值（badgeKind / isMarketOpen / 休市判定随时钟翻转）——断言容器存在性/位置，或注入可控时钟。（2026-11-15 实录：18:51 跑测时 A股已收市，hero 徽章 hidden 断言假败。）
- 标的池 `data/*.json` 由 `scripts/refresh-pools.mjs` 生成（`data/manifest.json` 登记来源与哈希，`tests/data-provenance.test.mjs` 校验）：**不得手改**；来源架构与刷新流程见 `data/README.md`。当前为多行规范化格式（2 空格缩进、按代码升序）。
- **基线数字与测量语境当场实跑**：引用测试计数 / 时延读数一律以当前 HEAD 当场实跑，并注明测量语境（进程冷暖、上游 RTT 窗）——不得沿用 verification 上节记录（2026-12-09 retro 两起：§12.79 的 579 在新 HEAD 已是 580，计划初稿沿用致返工；m2 验收线未注明冷/暖与 RTT 语境，两轮评审均未察觉，执行时才暴露）。
- **新增上游取数前先过「源验收四条」**：不用注册/key、不绕反爬、能说清单位与日期口径、有第二来源可对数——四条全过才接，接入时在 `docs/verification.md` 记双源对数结果与数据边界（口径承 a-stock-data 整合记录，2026-12-21 导入；ADR-0012 即按此办理）。

## 文档索引

- `docs/ui-redesign.md` 设计契约与分轮变更、`docs/verification.md` 验证记录、`docs/adr/` 架构决策、`docs/interop/capsule-embed-protocol.md` 与 quota-watch 的 CEP 协议、`docs/tech-notes.md` 技术核查。
- `GLOSSARY.md` 领域术语表（决策定案即时追加）；`docs/plans/` 实施计划归档（writing-plans 产出，随实现入库）。
- 搜索（添加标的）：入口 `src/markets/search.mjs`（文件头为定案口径），UI `client/add.mjs`，验证 `docs/verification.md` §12.39；名称覆写与池定位 ADR-0008（§12.60）；数据来源 `data/README.md`。
