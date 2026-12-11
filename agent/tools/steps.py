from __future__ import annotations

from pathlib import Path

from langchain_core.tools import tool

from agent.core.pipeline.pipeline import active_steps, run_pipeline
from agent.steps.example.program import NAME as EXAMPLE


@tool
def run_example(workbook: str) -> str:
    """用户给出源文件并要求计算时调用。workbook 是已有文件路径。没有路径不要猜。调用后需用户确认才会开始。"""
    path = Path(workbook).expanduser().resolve()
    if not path.is_file():
        return "找不到文件：" + str(path)
    if EXAMPLE not in active_steps():
        return "示例步不在当前计算名单里，停住。"
    thread_id = None
    try:
        from langgraph.config import get_config

        parent = (get_config().get("configurable") or {}).get("thread_id")
        if isinstance(parent, str) and parent:
            thread_id = parent + "::calculation"
    except Exception:
        thread_id = None
    try:
        done = run_pipeline(path, thread_id=thread_id)
    except Exception as exc:
        return str(exc)[-2000:]
    if done.get("stopped"):
        return str(done.get("stop_reason") or "计算停住了")
    text = "结果写在 " + str(done.get("annotated") or "")
    from agent.storage import CALCULATION, LATEST, store

    store.put(CALCULATION, LATEST, {"text": text})
    return text
