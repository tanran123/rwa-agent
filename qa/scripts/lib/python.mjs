/**
 * 解析运行 pytest 使用的 Python 解释器。
 *
 * 旧实现直接 spawn "python"，在本机命中 /opt/miniconda3/bin/python（没有 pytest），
 * 导致 python.xml 从未由 run-all 生成 —— 汇总只能读到上一次手工运行的产物。
 * 这里按 QA_PYTHON → 仓库内 venv → PYTHON → python3 的顺序解析。
 */

import fs from "node:fs";
import path from "node:path";

export function resolvePython(cwd = process.cwd()) {
  const explicit = (process.env.QA_PYTHON || "").trim();
  if (explicit) return explicit;

  const candidates = [
    path.join(cwd, ".venv-qa", "bin", "python"),
    path.join(cwd, ".venv-qa", "Scripts", "python.exe"),
    path.join(cwd, "..", ".venv", "bin", "python"),
    path.join(cwd, "..", ".venv", "Scripts", "python.exe")
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }

  const fallback = (process.env.PYTHON || "").trim();
  return fallback || "python3";
}

