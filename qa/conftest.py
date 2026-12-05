"""pytest 引导：把仓库根目录加入 sys.path，并强制把 agent 输出目录指向 QA 目录。

必须放在 import agent 之前执行 —— agent.storage 在模块加载时就会创建
checkpoint / store 文件，晚设置环境变量就来不及了。
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

QA_ROOT = Path(__file__).resolve().parent
REPO = QA_ROOT.parent

if str(REPO) not in sys.path:
    sys.path.insert(0, str(REPO))


def _load_env_file(path: Path) -> None:
    """轻量读取 .env.qa，不引入额外依赖；已存在的环境变量优先。"""
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        text = line.strip()
        if not text or text.startswith("#") or "=" not in text:
            continue
        key, value = text.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


_load_env_file(QA_ROOT / ".env.qa")

# 安全默认值：无论从哪个 cwd 启动 pytest，agent 的 checkpoint / store / traces /
# workbooks 都必须落在 qa/.runtime 下，绝不允许落到仓库的 output/。
if not (os.environ.get("RWA_OUTPUT_DIR") or "").strip():
    os.environ["RWA_OUTPUT_DIR"] = str(QA_ROOT / ".runtime" / "output")

if not (os.environ.get("QA_RUNTIME_ROOT") or "").strip():
    os.environ["QA_RUNTIME_ROOT"] = ".runtime"

_checkpoint = (os.environ.get("QA_SQLITE_CHECKPOINT") or "").strip()
if not _checkpoint:
    _checkpoint = ".runtime/output/runtime/checkpoints.sqlite"
_checkpoint_path = Path(_checkpoint).expanduser()
if not _checkpoint_path.is_absolute():
    # QA 相对路径一律以 qa/ 为基准（与 Node 侧 process.cwd()=qa 保持一致）。
    _checkpoint_path = QA_ROOT / _checkpoint_path
os.environ["QA_SQLITE_CHECKPOINT"] = str(_checkpoint_path.resolve())
