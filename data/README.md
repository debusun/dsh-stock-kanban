# data/ — 标的池（生成器产出）

本目录的 `a_stocks.json` / `etf_stocks.json` / `hk_stocks.json` 是添加标的对话框的本地候选池（代码 + 简称），由 `src/markets/search.mjs` 读取。**只能由 `scripts/refresh-pools.mjs` 生成，不得手改**；每次生成都更新 `manifest.json`（来源、原始响应哈希、文件 sha256），由 `tests/data-provenance.test.mjs` 逐项校验。

## 来源架构（生成器 v3）

列表与行情同源优先，官方清单对账，最后统一过报价校验：

1. **行情侧列表（主）**：上交所 yunhq（股票 / ETF）、北交所 920 号段腾讯报价枚举；深股 / 深 ETF / 港股用东方财富 clist，不可达时回落官方清单（报告标注 fallback）。
2. **官方清单（对账 + 回落）**：上交所股票 JSON（上市 + ST，剔除退市）、深交所报表 1110（A 股）/ 1945（ETF）、港交所 ListOfSecurities.xlsx（**HKD 计价**的 Equity 与 ETP；窝轮、牛熊证、债券、人民币柜台在此剔除）。
3. **报价校验（兜底）**：全部候选经腾讯行情确认「有名称且价格 > 0」，失败率 > 2% 整体失败。ETF 池简称以腾讯报价名为准（与添加后面板展示同源，2026-11-16 起；A股 / 港股池保持列表名）。

任一来源失败且无回落、对账差异 > 1%、条目数越界（BOUNDS）、缩量 > 5%，均 fail-closed 不落盘。

## 如何刷新

```bash
node scripts/refresh-pools.mjs             # dry-run：抓取、对账、校验、打印差异报告，不写文件
node scripts/refresh-pools.mjs --apply     # 全部校验通过后写入 data/*.json 与 manifest.json
npm test                                   # provenance 守卫校验 manifest 与文件一致
```

- 刷新后：核对报告 diff（added / removed / renamed 样本）→ `npm test` → 数据文件作为**独立 chore(data) 提交**；用户拿到新数据要随插件发版。
- 缩量超过 5% 需 `--accept-shrink` 显式确认（先读差异报告）。
- 节奏与责任人（2026-11-16 改版，ADR-0008 后池定位 = 候选名单 + 离线兜底）：**发版联动为主**——凡发版，先 dry-run 核对 diff，实质变化才 `--apply` + 独立 chore(data) 随版带上，纯日戳漂移（XD/XR/DR）/空 diff 跳过；**季度兜底**——连续 ≥3 个月未发版则主动刷一次攒批；**触发即刷**——新号段/新板块、上市潮、上游名称口径变更（如 §12.59）、退市潮/行情异常。名称腐烂不再构成刷新理由（展示权在名称覆写）。不进 CI 自动化：fail-closed 会绑架发版，且海外 runner 对国内上游可达性未测（know-how 见 ADR-0008 Considered Options）。

## 历史与迁移（2026-11-13 首次生成器刷新）

- 旧文件是上游快照（`Justin-Mai/dsh-stock-view`、`Awu12277/dsh-stock-watch`，MIT，版权见 NOTICE.md），初始导入 20736d7，抓取时间与来源不明；2026-11-13 起由生成器接管，`SHA256SUMS` 由 manifest 取代删除。
- 北交所（920 号段）为新覆盖：旧池无北交所，旧 BSE 8xxxxx 代码从未入池。
- 港股池改为 HKD 口径：25 只人民币柜台（hk8xxxx，如 hk80700）移出——搜索侧此前已排除，行为不变。
- ETF 名称改用交易所官方简称（如 510050「50ETF」）；只影响搜索展示，不改已存自选。**2026-11-16 修订**：该口径在上证 ETF 段全面翻车——场内简称过短且易误认（518850「黄金9999」实为黄金ETF华夏、510050「50ETF」实为上证50ETF华夏），948/948 与添加后面板的腾讯名不一致；ETF 名称改以腾讯报价简称为准（深证段两源本就一致，实际只影响上证段）。
- 旧池含已退市代码（如 000024 招商地产、PT 系），已清除。实测（2026-11-14）：退市码在腾讯仍返回冻结的最后价（sz000024 = 40.50），不会报错但不再更新——池子把死码挡在搜索之外正是为了这一点；自选里若手动存了死码，看到的会是停更的旧价。

## 已知数据质量

- 名称含空格与全角字母已按 NFKC + 去空白规范化（「万 科Ａ」→「万 科A」）；搜索匹配不受影响。
- 少数港股腾讯无报价（如 hk02953、hk08561）会被报价校验剔除，宁缺毋滥。
- 备用行情列表源（已验证、未接线）：新浪 Market_Center——sz_a 2905、etf_hq_fund 938 可用；港股 qbgg_hk 需鉴权不可用。东方财富 clist 本机 502 时，深股 / 深 ETF / 港股回落官方清单。
- 基金号段 sh52 / sh53 / sh55 的 78 只 ETF：身份白名单已放行（`src/identity.mjs`）。

## 刷新通道出口实录（2026-12-02 双机对照）

同日两台机器 dry-run 均 fail-closed（未落盘，零写入自证通过），失败腿互补：

- **Host A（腾讯云服务器出口）**：EM clist 302 封锁；SZSE 报表 curl exit 35（TLS 握手被拒）；yunhq、`query.sse.com.cn`、HKEX、腾讯均通——死在 `fetchSzsePaged(get, 1110)` 无条件腿。
- **Host B（BM 服务器，无代理直连）**：EM clist 200 全绿；SZSE 对 Node fetch（undici）WAF 指纹必拦（curl 200、Node fetch 180ms 快败 UND_ERR_SOCKET、node:https ECONNRESET、随后连 curl --http1.1 也 exit 52——频率升级型）；yunhq :32042 端口级 TCP 超时——死在 SZSE + ETF 段 `SOURCE_URLS.yunhqEtf` 无回落（股票段有 sseOfficial 回落，ETF 段没有）。

结论与后续：

- SZSE 拦截初见为**客户端指纹级**（curl 200、Node fetch 必挂）；11:2x Host B 复测补充：首轮连打后升级为 **IP 级临时封禁**（curl 首发 exit 52，跨轮持续）——「换网络窗口」对 Node fetch 一腿不可靠，点测矩阵对 SZSE **恒限一发**、严禁连打；同轮补测 `query.sse.com.cn` 200（SH 股票段回落路径可用）、yunhq :32042 稳定 TCP 不可达、跨机测试 parity 539/539（Node v24.20.0）。
- 行情侧主源（EM）在 Host B 曾全绿（窗口会耗尽：11:2x 全绿 → 11:39 连打十余次后升级封禁，与 SZSE 同型；Host A 同期亦封锁侧）——生成器三处单点改为可选对账/补回落（SZSE 双报表改北交所式可选对账、yunhqEtf 补 EM clist etf 段回落、点测矩阵加 `query.sse.com.cn`）后，Host B 类网络即可完成刷新——**generator v4，择期专门一轮做**（owner 2026-12-02 拍板：先记录，补丁不塞发版）。
- 落盘时机照旧按节奏条款执行，本实录不改变任何刷新触发条件。

## 美股与加密货币：为什么没有本地池

- 美股搜索走腾讯 smartbox（行情商自己的搜索接口），列表与行情天然同源；加密货币走 OKX instruments 缓存。三个本地池（A / ETF / HK）是上游历史遗留，美股从未有过池文件——刷新器不刷美股不是遗漏，是该市场不需要池。
- 若 smartbox 可用性成为痛点，生成器加美股段（东方财富 clist `m:105/106/107` + 同一套报价校验）即可补 `us_stocks.json`；在此之前不建池，避免多养一份会过期的数据。
- 已知边界：带点号的美股（BRK.A）搜索与直连都不支持（身份模型未收点号后缀），与池无关。
