#!/usr/bin/env python3
from __future__ import annotations

import os
import sys
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))


def _load_local_env() -> None:
    for env_path in (APP_DIR / ".env", APP_DIR.parent / ".env"):
        if not env_path.is_file():
            continue
        for line in env_path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key, val = key.strip(), val.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = val


_load_local_env()

from flask import Flask, jsonify, request

from agent.llm.client import use_llm_config
from agent.llm.graph import reply as agent_reply

app = Flask(__name__, static_folder=None)


@app.get("/health")
def health():
    return jsonify({"status": "ok", "service": "app"})


@app.get("/health/qa")
def health_qa():
    """QA 隔离探针：只在 QA_PROBE=1 时可用。"""
    if os.environ.get("QA_PROBE") != "1":
        return jsonify({"error": "not found"}), 404
    from agent.core.paths import OUTPUT, RUNTIME, TRACES, WORKBOOKS

    return jsonify(
        {
            "app": "flask",
            "output": str(OUTPUT),
            "runtime": str(RUNTIME),
            "checkpoint": str(RUNTIME / "checkpoints.sqlite"),
            "store": str(RUNTIME / "store.sqlite"),
            "traces": str(TRACES),
            "workbooks": str(WORKBOOKS),
        }
    )


@app.post("/api/agent/chat")
def agent_chat():
    data = request.get_json(silent=True) or {}
    try:
        flag = data.get("confirm")
        with use_llm_config(data.get("llm") if isinstance(data.get("llm"), dict) else None):
            result = agent_reply(
                data.get("messages") or [],
                data.get("page") or "/",
                data.get("config") if isinstance(data.get("config"), dict) else None,
                data.get("threadId") if isinstance(data.get("threadId"), str) else None,
                flag if isinstance(flag, bool) else None,
                data.get("catalog") if isinstance(data.get("catalog"), dict) else None,
            )
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500
    return jsonify(result)


if __name__ == "__main__":
    port = int(os.environ.get("APP_PORT") or os.environ.get("RWA_PORT") or 8766)
    app.run(host="127.0.0.1", port=port)
