import fs from "node:fs";
import path from "node:path";

export function resolvePython(cwd = process.cwd()) {
  const explicit = (process.env.QA_PYTHON || "").trim();
  if (explicit) return explicit;

  const candidates = [
    path.join(cwd, ".venv-qa", "bin", "python"),
    path.join(cwd, "..", ".venv", "bin", "python"),
    path.join(cwd, "..", "..", ".venv", "bin", "python")
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }

  const fallback = (process.env.PYTHON || "").trim();
  return fallback || "python3";
}
