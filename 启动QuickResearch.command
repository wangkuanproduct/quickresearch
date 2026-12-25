#!/bin/bash
# 双击这个文件启动 QuickResearch 桌面应用。
# 第一次双击如果提示"无法打开"，在这个文件上点右键 → 打开 → 再点"打开"。
cd "$(dirname "$0")" || exit 1
export PATH="$HOME/.local/bin:$PATH"

if [ ! -d node_modules/electron/dist ]; then
  echo "依赖还没装好，请先让 AI 跑一次 npm install。"
  read -r -p "按回车关闭"
  exit 1
fi

echo "正在启动 QuickResearch…（窗口稍后弹出）"
echo "用完直接点窗口左上角红点关闭即可。"
echo
npm run desktop
