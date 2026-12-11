#!/usr/bin/env bash
# 启动独立 QA 栈（Koa 8781 / Flask 8767 / 可选 Vite 5174）。
# 不调用 pm2，不碰演示端口 8780/8766/5173。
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

ENV_FILE="${QA_ENV_FILE:-$QA_DIR/.env.qa}"
if [[ -f "$ENV_FILE" ]]; then
  while IFS='=' read -r key val || [[ -n "$key" ]]; do
    [[ -z "$key" || "$key" == \#* ]] && continue
    val="${val%\"}"
    val="${val#\"}"
    export "${key}=${val}"
  done < "$ENV_FILE"
fi

for required in QA_MYSQL_HOST QA_MYSQL_PORT QA_MYSQL_DATABASE QA_MYSQL_USER; do
  if [[ -z "${!required:-}" ]]; then
    echo "拒绝启动：$required 未配置（检查 qa/.env.qa）" >&2
    exit 2
  fi
done

if [[ -z "${QA_MYSQL_PASSWORD:-}" && "${QA_MYSQL_PASSWORD+x}" != "x" ]]; then
  echo "拒绝启动：QA_MYSQL_PASSWORD 未配置（空密码请在 .env.qa 写成 QA_MYSQL_PASSWORD=）" >&2
  exit 2
fi

DB_NAME="${QA_MYSQL_DATABASE}"
DB_USER="${QA_MYSQL_USER}"
DB_PASS="${QA_MYSQL_PASSWORD:-}"
DB_HOST="${QA_MYSQL_HOST}"
DB_PORT="${QA_MYSQL_PORT}"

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

PYTHON_BIN="${QA_PYTHON:-}"
if [[ -z "$PYTHON_BIN" ]]; then
  if [[ -x "$REPO/.venv/bin/python" ]]; then
    PYTHON_BIN="$REPO/.venv/bin/python"
  else
    PYTHON_BIN="python3"
  fi
fi

echo "启动 QA Koa :$KOA_PORT -> $DB_NAME"
(
  cd "$REPO/server"
  QA_PROBE=1 \
  PORT="$KOA_PORT" \
  AGENT_URL="http://127.0.0.1:$AGENT_PORT" \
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
  APP_PORT="$AGENT_PORT" \
  APP_OUTPUT_DIR="$RUNTIME/output" \
  nohup "$PYTHON_BIN" -u app.py >"$RUNTIME/flask.log" 2>&1 &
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

echo "等待就绪…"
for _ in $(seq 1 180); do
  koa_ok=0; agent_ok=0
  curl -fsS "http://127.0.0.1:$KOA_PORT/api/health/qa" >/dev/null 2>&1 && koa_ok=1
  curl -fsS "http://127.0.0.1:$AGENT_PORT/health/qa" >/dev/null 2>&1 && agent_ok=1
  if [[ "$koa_ok" == "1" && "$agent_ok" == "1" ]]; then
    echo "QA 栈就绪。"
    exit 0
  fi
  sleep 0.5
done

echo "QA 栈未在预期时间内就绪，请查看 $RUNTIME/koa.log 和 $RUNTIME/flask.log" >&2
exit 1
