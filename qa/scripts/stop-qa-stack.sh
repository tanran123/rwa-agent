#!/usr/bin/env bash
# 停止独立 QA 栈。只 kill 自己记录的 PID，绝不触碰 pm2。
set -euo pipefail

QA_DIR="$(cd "$(dirname "$0")/.." && pwd)"
RUNTIME="$QA_DIR/.runtime"
PIDS="$RUNTIME/pids"

if [[ ! -d "$PIDS" ]]; then
  echo "没有找到 QA 栈的 PID 目录（$PIDS），可能未启动。"
  exit 0
fi

stopped=0
for name in vite flask koa; do
  file="$PIDS/$name.pid"
  [[ -f "$file" ]] || continue
  pid="$(cat "$file")"
  if [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null; then
    # 先 TERM，等 5 秒仍未退出再 KILL。
    kill -TERM "$pid" 2>/dev/null || true
    for _ in $(seq 1 20); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.25
    done
    if kill -0 "$pid" 2>/dev/null; then
      kill -KILL "$pid" 2>/dev/null || true
    fi
    echo "已停止 $name (pid $pid)"
    stopped=$((stopped + 1))
  else
    echo "$name 的 pid $pid 已不存在"
  fi
  rm -f "$file"
done

echo "共停止 $stopped 个 QA 进程。未触碰 pm2。"
