# QuickResearch

**本地优先的 macOS 竞品分析工具**（1.1.1 迭代）：输入一组竞品名（如「京东、淘宝、亚马逊」）或一个行业名（如「C端电商平台」），系统自动发现竞品、逐家搜索公开资料、按维度（功能/价格/目标用户/优劣势/市场定位）抽取证据，并产出带来源引用的**分析结论**（谁更强、各自适合谁）；交付 **Word 报告 + Excel 对比表 + JSON 证据**，可长期保留在本机。

> 本地安全执行：只访问你勾选的公开页面，不读浏览历史与登录态，不提交表单；成果只保存在本地。

## 1.1.1 本轮改动

- **多引擎检索**：单一 Bing 升级为 Google → DuckDuckGo → Bing 依次尝试、失败自动降级（0 成本）。
- **自动发现竞品**：输入行业名时，用模型自动发现该市场主要同类竞品（默认 5 家、最多 8 家，带「为什么算同类」，可增删改后确认）。
- **模型必需**：首次进入强制引导配置模型（OpenAI 兼容，默认 DeepSeek），未配置无法开始分析。模型承担①竞品自动发现 ②分析结论，成本 ≤100 元/月。
- **分析结论**：模型基于已抽取证据生成「谁更强、各自适合谁」的结论与需人工复核的分歧，每条结论挂 [Sx] 来源引用（引不到真实来源的不写），写进 Word 报告末尾 + Excel「分析结论」Sheet。

> 当前进度：**阶段 4 已完成重新打包** —— `release/mac-arm64/QuickResearch.app`（约 348 MB，ad-hoc 签名）已包含 1.1.1 全部新功能（多引擎检索 + 行业名自动发现竞品 + 模型强制引导 + 两步确认界面 + 分析结论），打包产物 `--smoke-test` 与真实三链路冒烟均通过。下一阶段：阶段 5 收尾（产品 README、状态文件、退出登录等）。

## 环境要求

- Apple Silicon Mac，macOS 13+
- Node.js 20+（本机装在 `~/.local/nodejs`，`~/.local/bin` 已软链 node/npm/npx）
- 已安装 Google Chrome、Microsoft Edge 或 Chromium 之一
- DeepSeek（或其他 OpenAI 兼容）API Key：模型为必需项，首次使用在应用内「设置 → 模型配置」填写

## 启动

可直接双击产品文件夹里的 `启动QuickResearch.command`（首次右键 → 打开）；或命令行：

```bash
cd projects/QuickResearch
npm install          # 首次：安装依赖并下载 Electron
npm run desktop      # 启动桌面应用
```

首次打开会自动引导配置模型（不配模型无法开始）；输入行业名会先进入「竞品确认」，再进入「来源勾选汇总」两步确认后开始任务。

## 验证

```bash
npm test                     # 离线 mock 测试（29 条：证据抽取 + 输入分类 + 竞品发现校验 + 多引擎解码 + 分析结论护栏等）
npm run desktop:smoke        # 桌面 UI 与安全桥接冒烟（14 项：首页/两步弹窗/来源分组工具栏/竞品增删改/引导横幅/searchSources 桥接/密钥不可见等）
npm run smoke                # 真实三链路冒烟（多引擎检索 + 模型竞品发现 + 分析结论），读应用「设置」里保存的模型配置，写冒烟记录
bash scripts/restart-check.sh start   # 重启恢复钩子（verify.sh 用，见通用手册第十节）
```

> 模型链路冒烟需要在应用「设置 → 模型配置」里保存好 API Key（默认 DeepSeek），再跑 `npm run smoke`；不配 Key 时该链路如实记「待验」。

命令行验证核心链路（无需启动界面）：

```bash
# 竞品清单（无需模型）：直接分类
node src/discover_sources.mjs --prompt "京东、淘宝" --stage discover
# 逐家多引擎搜索来源（无需模型）
node src/discover_sources.mjs --stage sources --competitors-json '["京东","淘宝"]'
```

> 行业名 → 模型竞品发现需在应用里输入行业名跑任务体验（应用会把「设置」里的 Key 传给模型）；命令行直跑该链路需先 `export QUICKRESEARCH_LLM_API_KEY=…`（开发自测用）。

## 打包成 .app（阶段 4）

```bash
cd projects/QuickResearch
export PATH="$HOME/.local/bin:$PATH"
npm run package:mac          # 生成 release/mac-arm64/QuickResearch.app（ad-hoc 签名）
```

打包产物 `release/mac-arm64/QuickResearch.app` 可拖进「应用程序」直接双击使用（首次打开若提示“无法打开”，右键 → 打开 → 再点“打开”）。ad-hoc 签名仅限本机自己用；若要分发给别人需 Apple 开发者签名（约 99 美元/年）。

## 成果位置

任务成果保存在 `~/Documents/QuickResearch/outputs/`（打包运行）或项目内 `outputs/`（开发态）。竞品调研产出：`竞品调研分析报告.docx`（Word）、`竞品对比表.xlsx`（维度 × 竞品）、`evidence.json`（结构化证据）。

## 说明

- 模型配置存在 macOS 钥匙串（Electron `safeStorage` 加密），API Key 不进仓库、不进前端、不进日志。
- 界面：深色毛玻璃主题；天蓝渐变胶囊主按钮（#60B4FA）；「设置」弹窗右上角 ✕ 关闭。
- 已知限制：任务列表在内存（重启丢失），历史任务留存后续版本再做。