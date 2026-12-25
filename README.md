# QuickResearch

**本地优先的 macOS 桌面调研工具**：输入研究主题或要比较的产品，自动搜索公开网页、让你勾选可信来源、提取带 `[S1]` / `[S2]` 引用的证据，并生成 **Excel 证据底稿 + Markdown 报告 + JSON 证据**。

> 本地安全执行：只访问你勾选的公开页面，不读浏览历史与登录态，不提交表单；成果只保存在本地。

## 环境要求

- Apple Silicon Mac，macOS 13+
- Node.js 20+（本机装在 `~/.local/nodejs`，`~/.local/bin` 已软链 node/npm/npx）
- 已安装 Google Chrome、Microsoft Edge 或 Chromium 之一

## 启动

```bash
cd quickresearch
npm install          # 首次：安装依赖并下载 Electron
npm run desktop      # 启动桌面应用
```

## 验证

```bash
npm test                     # 离线 mock 测试（9 条）
npm run desktop:smoke        # 桌面 UI 与安全桥接冒烟
node scripts/smoke.mjs       # 真实端到端冒烟（采集→证据→成果），写冒烟记录
bash scripts/restart-check.sh start   # 重启恢复钩子（start / write / read / stop）
```

## 打包成 .app（阶段 4）

```bash
cd quickresearch
export PATH="$HOME/.local/bin:$PATH"
npm run package:mac          # 生成 release/mac-arm64/QuickResearch.app（ad-hoc 签名）
```

打包产物 `release/mac-arm64/QuickResearch.app` 可拖进「应用程序」直接双击使用（首次打开若提示“无法打开”，右键 → 打开 → 再点“打开”）。ad-hoc 签名仅限本机自己用；若要分发给别人需 Apple 开发者签名（约 99 美元/年）。

## 成果位置

任务成果保存在 `~/Documents/QuickResearch/outputs/`（打包运行）或项目内 `outputs/`（开发态）。

## 说明

- 首版不配模型（成本 0）：证据总结回退为规则抽取的原文摘录；可选 OpenAI 兼容接口配置见应用内「设置」，API Key 经 macOS 钥匙串加密存储。
- 已知限制：任务列表在内存（重启丢失），历史任务留存后续版本再做。

