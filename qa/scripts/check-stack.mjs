import fs from "node:fs";
import path from "node:path";
import { env } from "../fixtures/env.js";

const reports = path.resolve(process.cwd(), env.reportDir);
fs.mkdirSync(reports, { recursive: true });
const targets = [
  ["Vite", env.webBase],
  ["Koa", env.apiBase + "/health"],
  ["Flask", env.agentBase + "/health"]
];
const results = [];
for (const [name, url] of targets) {
  const started = Date.now();
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    results.push({ name, url, status: response.status, ok: response.ok, ms: Date.now() - started });
  } catch (error) {
    results.push({ name, url, status: 0, ok: false, error: error.message, ms: Date.now() - started });
  }
}
fs.writeFileSync(path.join(reports, "stack.json"), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
console.log(JSON.stringify(results, null, 2));
process.exit(results.every((row) => row.ok) ? 0 : 1);
