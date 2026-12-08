# dsh-stock-kanban

[![CI](https://img.shields.io/github/actions/workflow/status/iasiv5/dsh-stock-kanban/ci.yml?branch=main&label=CI)](https://github.com/iasiv5/dsh-stock-kanban/actions/workflows/ci.yml) [![npm](https://img.shields.io/npm/v/dsh-stock-kanban?label=npm)](https://www.npmjs.com/package/dsh-stock-kanban) [![License](https://img.shields.io/github/license/iasiv5/dsh-stock-kanban?label=License)](./LICENSE) [![DSH](https://img.shields.io/badge/DSH-0.2.2--rc.5%20verified-2563eb)](docs/verification.md)

<p align="center">
  <img src="https://raw.githubusercontent.com/iasiv5/dsh-stock-kanban/main/docs/images/capsule.webp" alt="dsh-stock-kanban 面板四市场分组：A 股 / 港股 / 美股 / 加密货币，休市标的带「休」徽标" width="480">
</p>

DSH 插件：多市场盯盘与持仓查看。悬浮胶囊 + A 股 / 港股 / 美股 / 加密货币分组自选 + 指数看盘（0.3.0 新增）+ 持仓盈亏 + 目标价 + 分时 / 日 / 周 / 月 K 线。

## 悬浮胶囊

- 显示自选标的的名称、现价、涨跌幅；自由拖动，位置按访问端浏览器记忆（视口内钳位）。
- 达到买入 / 卖出目标价时显示 **B / S** 标记（见上图）；行情过期时明确暂停，不伪装成最新价。
- 点击展开面板；拖动胶囊时面板自动收起。
- 与 [quota-watch](https://www.npmjs.com/package/@iasiv5/dsh-quota-watch) 同装时自动合并为**单枚两段胶囊**（股票段 | 额度段），整枚一次拖动、共享位置记忆，见下文「与 quota-watch 联动」。

## 盯盘面板

![盯盘面板：四市场分组列表](https://raw.githubusercontent.com/iasiv5/dsh-stock-kanban/main/docs/images/panel.webp)

- **分组自选**：A 股 / 港股 / 美股 / 加密货币四个分组（ETF 归入上市市场，是类型不是分组）；同一标的只出现一次。
- **拖拽排序**：整行拖动（悬停浮现把手）/ 触屏长按 / 行聚焦 `Alt+↑↓`，三条路径等效；顺序存 DSH 实例跨浏览器共享，footer「胶囊显示」下拉与面板列表实时同序。
- **只看持仓**：footer 公文包开关，开启后只显示有持仓的标的，并在每行显示盈亏金额与比例。
- **指数**（0.3.0 新增）：十大指数可搜索加入（本地目录匹配，无网络也能搜到），快照/分时/K 线同各市场通道；指数不设持仓与目标价，详情页以说明占位。
- **状态标注**：休市 / 行情过期有独立徽标（见图中「休」）；休市按各市场常规时段判定（美股盘前盘后及交易所隔夜时段一律算休市），无论是否设目标价整列一致；绝不静默展示旧数据。
- **持仓汇总**：按报价币种分别汇总（USD 与 USDT 不合并）；缺行情时明确标注「不完整」。

## 详情与 K 线

![详情页：居中头部 + 分段持仓/目标价 + 日K 均线](https://raw.githubusercontent.com/iasiv5/dsh-stock-kanban/main/docs/images/detail.webp)

- **分时 / 日K / 周K / 月K**：自绘 SVG（含成交量与 MA5 / 10 / 20 / 60，显隐开关即时生效），无 CDN 依赖；切周期卡片几何恒定、零位移。分时轴按市场常规时段锚定（A 股 09:30–15:00、港股 09:30–16:00、美股 09:30–16:00，盘后数据自适应外扩），盘中每 60 秒静默刷新，休市时明确提示「休市中」而非报错。
- **持仓与目标价**：数量与平均成本自动计算市值、浮动盈亏与比例；买入 / 卖出目标价，阈值重叠时区块内确认。
- **时间口径**：行情时间与拉取时间分开标注；加载 / 出错 / 成图三态等高，不跳动。

## 移动端

<p align="center">
  <img src="https://raw.githubusercontent.com/iasiv5/dsh-stock-kanban/main/docs/images/mobile.webp" alt="移动端底部 sheet：合并胶囊 + 加密货币分组" width="320">
</p>

- 视口 ≤480px 时面板自动转**底部 sheet**，按钮全部可达。
- 触屏长按起拖排序（未满长按不影响原生滚动）；手机 / 平板浏览器开箱即用。

## 设置与备份

![设置页：导出/导入备份与版本脚注](https://raw.githubusercontent.com/iasiv5/dsh-stock-kanban/main/docs/images/settings.webp)

- **导出**：结构化 JSON（schemaVersion 1）；**导入**：覆盖式（双重校验、显式确认）。
- 页尾脚注：数据边界说明与插件版本号（构建期注入，与发布版本一致）。

## 安装与升级

在能访问 DSH runtime 的机器上：

```bash
# 开发态链接安装（正式部署可 npm pack 后 add 包）
dsh plugin --profile web add "link:/path/to/dsh-stock-kanban"
# 或使用 tarball：
# npm pack && dsh plugin --profile web add ./dsh-stock-kanban-<版本>.tgz
# 随后重启 DSH 服务，使 host 端路由生效：
sudo systemctl restart deepseek-harness.service
```

- **验证已激活**：浏览器打开 DSH，右下角应出现「盯盘」胶囊；也可访问 `http://<dsh>/stock-kanban/health`，返回的 JSON 含 `driver` 字段。
- **升级**：对同一路径再执行一次 `add`（link 安装）。
- **卸载**：`dsh plugin --profile web remove dsh-stock-kanban`。卸载不删除业务数据，重装后自动读回。卸载前建议先在设置中导出备份。

## 数据与隐私

| 数据 | 存放位置 | 共享范围 |
|---|---|---|
| 自选、持仓、目标价 | DSH 服务端 `~/.dsh/storages/stock_kanban.json`（DSH storage 单元；该服务缺失时回退 `~/.dsh/stock-kanban/data.json`，health 的 `driver` 字段可查当前驱动） | 同一 DSH 实例的全部浏览器共享 |
| 胶囊位置（自由坐标） | 访问端浏览器 `localStorage["dsh-stock-kanban:float-position"]` | 按浏览器独立 |
| 上次市场、只看持仓、均线显隐、胶囊展示标的 | 访问端浏览器 `localStorage["stock-kanban:ui:v1"]` | 按浏览器独立 |

- **要点：业务数据跨浏览器共享，界面偏好只存在当前浏览器。** 合并显示额度段是会话内状态，不落盘。
- 不同 DSH 实例（如本机 desktop 与远端 web）的数据互相独立，迁移用手动导出 / 导入。
- 备份文件是 JSON 明文，包含持仓数据，请自行妥善保管。导入为覆盖模式，会替换当前全部数据。
- 行情请求只携带市场代码，**不发送任何持仓数据**给行情提供方。
- **诊断日志**（可选）：默认 `errors` 级只记上游失败 / 路由异常 / 写冲突计数，按天 JSONL 存 `~/.dsh/stock-kanban/`（超 1MiB 轮转，同路径+状态两分钟一行）；不含持仓与自选明细。`cordis.patch.yml` 行内可配 `diagLevel: off | errors | full`、`diagDir`、`diagLogMaxBytes`；`GET /stock-kanban/diag?tail=50` 回读。
- 全部路由经 DSH 官方信任检查（`connection.requestRejection`，检查服务缺席时 fail-closed 403）；写操作路由另做同源校验（Origin / Sec-Fetch-Site），并限制请求体积。
- 多页面一致：每次变更带版本号（rev）。旧页面用过期数据提交时会收到 409，并提示「数据已被其他页面更新，已刷新，请重试」，不静默覆盖。

## 行情来源与限制

免费、无 Key、无需注册。全部接口都可能有延迟与限流；插件显示行情时间与拉取时间，失败与过期状态会明确标注，不承诺实时，也不把旧数据伪装成最新。

- **轮询节奏**：任一标的市场开市时面板展开 15 秒 / 收起 30 秒，全部休市降为 60 秒；页面隐藏暂停，回前台立即补拉。
- **休市分时**：获取失败不报错，显示「休市中」并在后台静默重试，拿到数据自动换图。

| 市场 | 快照 / 列表 | 分时 | K 线 | 复权口径 |
|---|---|---|---|---|
| A 股 / ETF | 腾讯 qt.gtimg.cn（批量）；备源：东方财富 ulist | 腾讯 minute/query（proxy 域主、web 域备）；备源：东方财富 trends2 | 腾讯 fqkline；备源：东方财富 kline（均前复权 qfq） | **前复权（qfq）** |
| 港股 | 同上（同批）；备源：同上 | 同上；备源：东方财富 trends2 | 腾讯 fqkline（qfq 键缺失回落 day，不复权）；备源：东方财富 kline（fqt=0 不复权） | **不复权**（接口无 qfq 键，图表如实标注） |
| 美股 | 腾讯美股 qt.gtimg.cn（批量，含行情时间戳）；备源：东方财富 ulist（批量）/ stock/get → Yahoo chart | 东方财富 trends2（北京时间为轴）→ 雪球 minute.json → Yahoo 1 分钟 | kline klt=101/102/103；EM 不可用回落腾讯美股 fqkline | **前复权（fqt=1）**；EM 不可用回落腾讯美股时为不复权（腾讯美股无复权键，如实标注） |
| 指数 | 上证/深成/创业板/科创50/沪深300、恒指/恒科走腾讯；道指/纳指/标普走腾讯美股（备源：东方财富，预置 secid） | 腾讯 minute/query（中/港指数）；EM trends2（美股指数，北京时间为轴） | 腾讯 fqkline（中/港，备源：东方财富 kline——中/港指数经 directSecid 直映同享备源腿）；EM kline（美股），EM 不可用回落腾讯裸 kline（us.IXIC 点号格式） | 不复权（如实标注） |
| 加密货币 | OKX 现货公开 REST（ticker / tickers） | 5m×288 ≈ 24h | candles 1D / 1W / 1M | 无复权概念 |

- **搜索**：A 股 / 港股 / ETF 用本地标的池（`data/*.json`，约 1 万条，来自参考项目）加腾讯 smartbox；美股用 smartbox；加密货币用 OKX 交易对清单；**十大指数（上证/深成/创业板/科创50/沪深300、恒指/恒科、道指/纳指/标普）走本地目录匹配**——上游全挂也搜得到。搜索源不可用时明确提示，不展示虚构结果。指数标的不设持仓与目标价。
- **直接输入代码添加**：必须先通过行情校验，实际取到有效价格才会加入。

## 与 quota-watch 联动（可选，CEP v1）

本插件与 `@iasiv5/dsh-quota-watch`（GLM Coding Plan / GitHub Copilot 额度悬浮胶囊）通过窗口内 CustomEvent 协议联动。协议规格见 `docs/interop/capsule-embed-protocol.md`，宿主侧决策见 `docs/adr/0002-quota-embed-host-side-capsule-group.md`。

| 合并前（未装 quota-watch） | 合并后（单枚两段胶囊） |
|---|---|
| ![合并前：纯股票段胶囊](https://raw.githubusercontent.com/iasiv5/dsh-stock-kanban/main/docs/images/capsule-standalone-cn.webp) | ![合并后：股票段 + 额度段](https://raw.githubusercontent.com/iasiv5/dsh-stock-kanban/main/docs/images/capsule-merged-quota.webp) |

- **合并**：检测到 quota-watch 在线并回复能力（`embed-capabilities`，含 `hide-pill` 与 `anchored-panel`）时，额度胶囊并入本插件的浮动壳，形成单枚两段胶囊（股票段 | 分隔线 | 额度段，见下方前后对比图），整枚一次拖动，共享同一套位置记忆。额度段默认合并，设置里没有开关。
- **额度段**：GLM 5 小时窗口与 Copilot 已用比例；超过 80% 为警示色，超过 95% 为危险色（脉冲遵循 `prefers-reduced-motion`）。待处理兑换时保留一枚琥珀小点。点击额度段由 quota-watch 打开其原生面板，水平推出于分区旁（视口不超过 480px 时为底部 sheet）。
- **降级**：未安装 quota-watch、版本过低（需 ≥ 0.1.38），或握手 500ms 内无回复时，两个插件共存、互不隐藏（接受重叠，不做避让）。quota-watch 被停用或热更新时，本插件立即拆分并移除额度段。额度接口返回 404 时隐藏额度段并慢速重试；传输错误时保留上次数据，并以提示标注「额度数据已过期」。
- 端到端活体验证（真实额度数据、双向点击与开关往返、停用消失）尚未完成，见 `docs/verification.md` §12.11。

## 开发

```bash
npm install
npm run build   # 改动 client/ 后重新打包 lib/client.js
npm test        # 全离线 mock，不依赖外网
```

- 推送门禁：`git config core.hooksPath .githooks`（clone 后一次性配置；pre-push 跑全套 `npm test`）。
- 运行时零 npm 依赖。devDependencies：`esbuild`（构建）、`jsdom`（测试）。
- 界面按「克制金融终端 × DSH 表面阶梯」设计：颜色与字号全部取 `--dsw-alias-*` 主题令牌，随 DSH 主题与皮肤实时切换；图标为线性 SVG；数字用 tabular 排版。设计契约与变更记录见 `docs/ui-redesign.md`。

## 文档索引

- `docs/ui-redesign.md`：界面设计契约与分轮变更记录
- `docs/verification.md`：验证记录，以及未验证项与降级
- `docs/tech-notes.md`：DSH 接口与技术核查记录
- `docs/adr/`：架构决策记录（0001–0005）
- `docs/interop/capsule-embed-protocol.md`：与 quota-watch 的 CEP v1 协议规格
- `docs/reuse-mapping.md`：参考项目的复用与改造清单
- `docs/data-source-probe.md`：行情数据源探测记录

## 已知限制

见 `docs/verification.md` 的「未验证与降级」章节：Windows desktop profile 尚未实测；备份导入的文件选择器在部分嵌入式浏览器中需要手动输入路径；腾讯接口曾出现 WAF 拦截。开休市判定按「周一至周五 + 常规时段表」处理，不含法定节假日与临时休市公告（长假期间行情过期会显示「旧」而非「休」）。

## License

MIT。第三方 MIT 复用声明见 `NOTICE.md`。
