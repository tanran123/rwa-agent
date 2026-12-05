from __future__ import annotations

import os
import sqlite3
from pathlib import Path

import pytest

QA_ROOT = Path(__file__).resolve().parents[2]
REPO = QA_ROOT.parent
PRODUCTION_OUTPUT = (REPO / "output").resolve()


def _resolve(value: str) -> Path:
    path = Path(value).expanduser()
    if not path.is_absolute():
        # QA 的 .env.qa 里的相对路径以 qa/ 为基准，不是仓库根目录。
        path = QA_ROOT / path
    return path.resolve()


def checkpoint_path() -> Path:
    explicit = (os.environ.get("QA_SQLITE_CHECKPOINT") or "").strip()
    if explicit:
        return _resolve(explicit)
    output = (os.environ.get("RWA_OUTPUT_DIR") or "").strip()
    root = _resolve(output) if output else (QA_ROOT / ".runtime" / "output")
    return root / "runtime" / "checkpoints.sqlite"


def test_sqlite_checkpoint_is_readable_without_writing():
    path = checkpoint_path()

    # 只校验 QA 目录下的检查点。指向正式 output/ 时直接拒绝，而不是"顺便读一下"。
    if path == PRODUCTION_OUTPUT or PRODUCTION_OUTPUT in path.parents:
        pytest.skip("BLOCKED: 检查点路径指向生产 output（" + str(path) + "），拒绝读取")

    if not path.is_file():
        pytest.skip("BLOCKED: 没有 " + str(path) + "；先在 QA 环境跑一次工作流")

    # immutable=1 让 SQLite 不做任何 WAL/shm 交互，比 mode=ro 更彻底。
    uri = "file:" + path.as_posix() + "?immutable=1"
    connection = sqlite3.connect(uri, uri=True)
    try:
        tables = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        assert "snapshot" in tables
        row = connection.execute("SELECT id, length(payload) FROM snapshot WHERE id = 1").fetchone()
        if not row:
            pytest.skip("BLOCKED: 检查点文件存在但还没有快照")
        assert row[0] == 1
        assert row[1] and row[1] > 0
    finally:
        connection.close()
