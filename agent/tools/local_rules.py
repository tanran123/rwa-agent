from __future__ import annotations

from langchain_core.tools import tool

from agent.core.paths import REPO

LOCAL = REPO / "knowledge" / "local"
_ALLOWED = {".md", ".json"}


@tool
def local_rules(name: str = "") -> str:
    """问本地规则包时调用。name 是 knowledge/local 下的文件名。空则列出文件。只返回文件原文，不要编条款。"""
    if not LOCAL.is_dir():
        return "还没有本地规则目录。"
    wanted = (name or "").strip()
    if not wanted:
        names = sorted(
            path.name
            for path in LOCAL.iterdir()
            if path.is_file() and path.suffix.lower() in _ALLOWED and path.name.lower() != "readme.md"
        )
        if not names:
            return "本地规则目录是空的。"
        return "可读取：" + "、".join(names)
    path = (LOCAL / wanted).resolve()
    try:
        path.relative_to(LOCAL.resolve())
    except ValueError:
        return "只能读取 knowledge/local 下的文件。"
    if not path.is_file() or path.suffix.lower() not in _ALLOWED:
        return "找不到规则文件：" + wanted
    return path.read_text(encoding="utf-8")
