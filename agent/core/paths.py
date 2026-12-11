from __future__ import annotations

import os
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
AGENT = REPO / "agent"


def _output_root() -> Path:
    configured = (os.environ.get("APP_OUTPUT_DIR") or os.environ.get("RWA_OUTPUT_DIR") or "").strip()
    if not configured:
        return REPO / "output"
    path = Path(configured).expanduser()
    if not path.is_absolute():
        path = REPO / path
    return path.resolve()


OUTPUT = _output_root()
RUNTIME = OUTPUT / "runtime"
TRACES = OUTPUT / "traces"
WORKBOOKS = OUTPUT / "workbooks"
