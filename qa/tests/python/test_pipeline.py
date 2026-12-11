"""Example 步用真实文件跑通，不连模型。输出必须落在 QA 运行时目录。"""

from __future__ import annotations

import os
import sys
import unittest
from pathlib import Path

QA_ROOT = Path(__file__).resolve().parents[2]
KIT = QA_ROOT.parent

os.environ.setdefault("APP_OUTPUT_DIR", str(QA_ROOT / ".runtime" / "output"))
if str(KIT) not in sys.path:
    sys.path.insert(0, str(KIT))

from agent.core.pipeline.pipeline import run_pipeline  # noqa: E402
from agent.core.pipeline.registry import ENABLED, active_names  # noqa: E402
from agent.core.paths import OUTPUT  # noqa: E402


class PipelineTests(unittest.TestCase):
    def test_enabled_is_example_only(self):
        self.assertEqual(ENABLED, ("example",))
        self.assertEqual(active_names(), ["example"])

    def test_run_counts_sample_lines(self):
        source = KIT / "samples" / "demo.txt"
        dest = Path(OUTPUT) / "demo_kit.txt"
        dest.parent.mkdir(parents=True, exist_ok=True)
        done = run_pipeline(source, dest)
        self.assertFalse(done.get("stopped"), done.get("stop_reason"))
        self.assertEqual(done.get("steps_ran"), ["example"])
        self.assertEqual(done.get("result", {}).get("lines"), 3)
        self.assertTrue(Path(done["annotated"]).is_file())
        self.assertTrue(str(Path(done["annotated"]).resolve()).startswith(str(Path(OUTPUT).resolve())))


if __name__ == "__main__":
    unittest.main()
