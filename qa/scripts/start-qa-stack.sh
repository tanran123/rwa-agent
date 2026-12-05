#!/usr/bin/env bash
# 启动独立 QA 栈（Koa 8781 / Flask 8767 / 可选 Vite 5174）。
#
# 硬约束：
#  - 绝不调用 pm2，绝不碰 8780/8766 的正式服务；
#  - 显式传 MYSQL_DATABASE，覆盖 server/.env 里的正式库名；
#  - 运行时目录指向 qa/.runtime，checkpoint/store/traces/workbooks 全部隔离；
#  - 端口被占用时直接退出，不做任何"猜一个端口"的动作。
set -euo pipefail

QA_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(cd "$QA_DIR/.." && pwd)"
RUNTIME="$QA_DIR/.runtime"
PIDS="$RUNTIME/pids"

KOA_PORT="${QA_KOA_PORT:-8781}"
AGENT_PORT="${QA_AGENT_PORT:-8767}"
WEB_PORT="${QA_WEB_PORT:-5174}"
WITH_WEB=0
for arg in "$@"; do
  if [[ "$arg" == "--with-web" ]]; then
    WITH_WEB=1
  fi
done

# 逐行解析 .env.qa：值里可能有空格（例如 Chrome 路径），用 source 会被当成命令执行。
# 允许 Worktree 通过 QA_ENV_FILE 指向主工作区的 .env.qa（Worktree 内没有该被忽略文件）。
ENV_FILE="${QA_ENV_FILE:-$QA_DIR/.env.qa}"
if [[ -f "$ENV_FILE" ]]; then
  while IFS='=' read -r key val || [[ -n "$key" ]]; do
    [[ -z "$key" || "$key" == \#* ]] && continue
    val="${val%\"}"
    val="${val#\"}"
    export "${key}=${val}"
  done < "$ENV_FILE"
fi

for required in QA_MYSQL_HOST QA_MYSQL_PORT QA_MYSQL_DATABASE QA_MYSQL_USER QA_MYSQL_PASSWORD; do
  if [[ -z "${!required:-}" ]]; then
    echo "拒绝启动：$required 未配置（检查 qa/.env.qa）" >&2
    exit 2
  fi
done

DB_NAME="${QA_MYSQL_DATABASE:-rwa_qa}"
DB_USER="${QA_MYSQL_USER:-root}"
DB_PASS="${QA_MYSQL_PASSWORD:-}"
DB_HOST="${QA_MYSQL_HOST:-127.0.0.1}"
DB_PORT="${QA_MYSQL_PORT:-3306}"

mkdir -p "$PIDS" "$RUNTIME/output"

port_busy() {
  lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}

for port in "$KOA_PORT" "$AGENT_PORT"; do
  if port_busy "$port"; then
    echo "拒绝启动：端口 $port 已被占用。QA 栈必须用独立端口。" >&2
    exit 2
  fi
done

if [[ "$WITH_WEB" == "1" ]] && port_busy "$WEB_PORT"; then
  echo "拒绝启动：端口 $WEB_PORT 已被占用。" >&2
  exit 2
fi

echo "启动 QA Koa :$KOA_PORT -> $DB_NAME"
(
  cd "$REPO/server"
  QA_PROBE=1 \
  PORT="$KOA_PORT" \
  MYSQL_HOST="$DB_HOST" MYSQL_PORT="$DB_PORT" \
  MYSQL_USER="$DB_USER" MYSQL_PASSWORD="$DB_PASS" \
  MYSQL_DATABASE="$DB_NAME" \
  nohup node src/index.js >"$RUNTIME/koa.log" 2>&1 &
  echo $! >"$PIDS/koa.pid"
)

echo "启动 QA Flask :$AGENT_PORT -> $RUNTIME/output"
(
  cd "$REPO"
  QA_PROBE=1 \
  RWA_PORT="$AGENT_PORT" \
  RWA_OUTPUT_DIR="$RUNTIME/output" \
  RWA_ENV_FILE="${QA_AGENT_ENV_FILE:-$QA_DIR/.env.qa.agent}" \
  nohup "${QA_PYTHON_BIN:-$REPO/.venv/bin/python}" -u app.py >"$RUNTIME/flask.log" 2>&1 &
  echo $! >"$PIDS/flask.pid"
)

if [[ "$WITH_WEB" == "1" ]]; then
  echo "启动 QA Vite :$WEB_PORT -> proxy :$KOA_PORT"
  (
    cd "$REPO/client"
    VITE_PORT="$WEB_PORT" VITE_API_PROXY="http://127.0.0.1:$KOA_PORT" \
      nohup npm run dev >"$RUNTIME/vite.log" 2>&1 &
    echo $! >"$PIDS/vite.pid"
  )
fi

echo "等待就绪…（Flask 首次导入较重，最多等 90 秒）"
for _ in $(seq 1 180); do
  koa_ok=0; agent_ok=0
  # Koa 的路由挂在 /api 前缀下，少了这一段会一直 404，就绪检测永远不通过。
  curl -fsS "http://127.0.0.1:$KOA_PORT/api/health/qa" >/dev/null 2>&1 && koa_ok=1
  curl -fsS "http://127.0.0.1:$AGENT_PORT/health/qa" >/dev/null 2>&1 && agent_ok=1
  if [[ "$koa_ok" == "1" && "$agent_ok" == "1" ]]; then
    echo "QA 栈就绪。"
    ( cd "$QA_DIR" && node scripts/check-isolation.mjs probe ) || true
    exit 0
  fi
  sleep 0.5
done

echo "QA 栈未在预期时间内就绪，请查看 $RUNTIME/koa.log 和 $RUNTIME/flask.log" >&2
( cd "$QA_DIR" && node scripts/check-isolation.mjs probe ) || true
exit 1
