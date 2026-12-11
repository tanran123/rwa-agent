"""Read WEKNORA_* from the repo root .env. Request functions belong to the domain."""

from __future__ import annotations

import os
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]
_ENV = _ROOT / ".env"


def _load_root_env() -> None:
    if not _ENV.is_file():
        return
    for line in _ENV.read_text(encoding="utf-8").splitlines():
        text = line.strip()
        if not text or text.startswith("#") or "=" not in text:
            continue
        key, val = text.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = val


def base_url() -> str:
    _load_root_env()
    return (os.environ.get("WEKNORA_BASE_URL") or "").strip().rstrip("/")


def api_key() -> str:
    _load_root_env()
    return (os.environ.get("WEKNORA_API_KEY") or "").strip()


def configured() -> bool:
    return bool(base_url() and api_key())
