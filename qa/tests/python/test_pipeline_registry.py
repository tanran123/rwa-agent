"""计算流水线启动契约：registry 依赖每个步骤包暴露 program。

当前已知缺陷 DEF-20261206-0006：agent/steps/*/__init__.py 没有导出 program，
registry.steps() 在 name=item.program.NAME 处抛 AttributeError，M05 整表计算无法启动。
修复后本用例应 XPASS；届时移除 xfail 标注。
"""

from pathlib import Path
import subprocess

import pytest

ROOT = Path(__file__).resolve().parents[3]
SAMPLE = ROOT / "output" / "samples" / "贷款产品导入示例_10笔.xlsx"
PYTHON = ROOT / ".venv" / "bin" / "python"


@pytest.mark.xfail(strict=True, reason="DEF-20261206-0006: agent.steps.* 未导出 program，pipeline 无法启动")
def test_pipeline_cli_can_start_on_sample_workbook():
    if not PYTHON.exists():
        pytest.skip("缺少仓库 .venv，无法启动计算流水线")
    if not SAMPLE.exists():
        pytest.skip("样例工作簿不在本机")
    result = subprocess.run(
        [str(PYTHON), "-m", "agent.core.pipeline.pipeline", str(SAMPLE)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        timeout=180,
    )
    assert result.returncode == 0, (result.stderr or result.stdout)[-2000:]
