#!/usr/bin/env bash
# QuickResearch 重启恢复检查钩子（verify.sh 第 6 项）。
# 契约：start（起服务返回 PID）/ write <标记>（返回记录 ID）/ read <ID>（返回标记）/ stop（清理）。
# 数据放 $RESTART_CHECK_DIR 下，不碰真实数据；不调真实模型。
set -u
PORT="${QR_RESTART_PORT:-9876}"
DIR="${RESTART_CHECK_DIR:-/tmp/quickresearch-restart-check}"
HERE="$(cd "$(dirname "$0")" && pwd)"
NODE="$(command -v node 2>/dev/null || echo "$HOME/.local/bin/node")"
BASE="http://127.0.0.1:${PORT}"

mkdir -p "$DIR"

case "${1:-}" in
  start)
    # 端口被占则报错退出，不杀别人的进程
    if curl -s --max-time 1 "$BASE/health" >/dev/null 2>&1; then
      echo "端口 ${PORT} 已被占用" >&2
      exit 1
    fi
    nohup "$NODE" "$HERE/restart-check-server.mjs" "$PORT" "$DIR" > "$DIR/server.log" 2>&1 &
    PID=$!
    for _ in $(seq 1 50); do
      curl -s --max-time 1 "$BASE/health" >/dev/null 2>&1 && break
      sleep 0.1
    done
    echo "$PID"
    ;;
  write)
    curl -s -X POST "$BASE/records" -H 'content-type: application/json' -d "{\"marker\":\"$2\"}"
    ;;
  read)
    curl -s "$BASE/records/$2"
    ;;
  stop)
    pkill -f "restart-check-server.mjs" 2>/dev/null || true
    rm -rf "$DIR"
    ;;
  *)
    echo "用法：restart-check.sh start|write <标记>|read <ID>|stop" >&2
    exit 1
    ;;
esac
