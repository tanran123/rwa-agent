"""Repository paths and the two shared data files. One place, no parents[4].

输出目录（``output/``）支持用环境变量 ``RWA_OUTPUT_DIR`` 覆盖，供 QA 把
检查点、留痕和工作簿写到独立目录。未设置时行为与原来完全一致。
"""

from __future__ import annotations

import os
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
AGENT = REPO / "agent"


def _output_root() -> Path:
    configured = (os.environ.get("RWA_OUTPUT_DIR") or "").strip()
    if not configured:
        return REPO / "output"
    path = Path(configured).expanduser()
    if not path.is_absolute():
        # 相对路径以仓库根目录为基准，避免从不同 cwd 启动时漂移。
        path = REPO / path
    return path.resolve()


OUTPUT = _output_root()
RUNTIME = OUTPUT / "runtime"
WEIGHT = AGENT / "steps" / "weight"
CLASS_DOC = WEIGHT / "knowledge" / "权重法风险暴露分类.json"
PAPER_CACHE = WEIGHT / "paper" / "底稿模型计算.json"
PAPER_SAMPLES = WEIGHT / "samples"
TRACES = OUTPUT / "traces"
WORKBOOKS = OUTPUT / "workbooks"
