"""Example step. Reads a local text file and writes a result next to it."""

from __future__ import annotations

from pathlib import Path

from agent.core.pipeline.pipeline import active_steps

NAME = "example"
DETAIL = "示例计算：把源文件抄一份，并记下行数。用来证明流水线和确认停住还能用。"


def status() -> str:
    state = "会执行" if NAME in active_steps() else "还没进名单，停住，不能编结果"
    return NAME + "：" + state + "。" + DETAIL


def run(context: dict) -> dict:
    source = context.get("source")
    if not source:
        context["stopped"] = True
        context["stop_reason"] = "没有源文件路径"
        return context
    path = Path(source)
    if not path.is_file():
        context["stopped"] = True
        context["stop_reason"] = "找不到文件：" + str(path)
        return context
    text = path.read_text(encoding="utf-8", errors="replace")
    lines = text.count("\n") + (1 if text and not text.endswith("\n") else 0)
    dest = Path(context["dest"]) if context.get("dest") else path.with_name(path.stem + "_kit.txt")
    dest.write_text("行数 " + str(lines) + "\n", encoding="utf-8")
    context["annotated"] = str(dest)
    context["trace_file"] = ""
    context["result"] = {"lines": lines, "source": str(path)}
    return context
