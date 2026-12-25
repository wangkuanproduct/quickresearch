#!/bin/bash
# QuickResearch 真实冒烟（双击本文件即可，无需终端、无需打字）
# 前提：已在应用「设置」里保存并测试通过 API Key（用「启动QuickResearch.command」操作）
# 会真实调用 DeepSeek 模型，花几分钱；结果自动写入 docs/evidence/阶段3-1/冒烟记录.md
export PATH="$HOME/.local/bin:$PATH"
cd "$(dirname "$0")"
echo "正在跑真实冒烟（多引擎检索 + 模型竞品发现 + 分析结论）…约 1～3 分钟"
echo ""
npm run smoke
echo ""
echo "==================== 冒烟跑完 ===================="
echo "请把上面窗口里的最后几行（链路1 / 链路2 / 链路3 的结果）截图发给助手。"
read -p "按回车关闭本窗口"