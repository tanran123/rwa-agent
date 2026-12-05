/**
 * 本轮运行的标识与"只清理自己创建的会话"的登记表。
 *
 * 关键约束（P0-02）：
 *  - 测试 Owner 必须是唯一值，绝不能用 admin；
 *  - 只有本轮真正创建成功的会话才登记、才允许关闭/清理。
 *
 * 多个测试文件由 node --test 分进程并行跑，所以 runId 通过 QA_RUN_ID 由
 * run-all 统一下发；登记表用 append-only 的 jsonl，避免并发写冲突。
 */

import fs from "node:fs";
import path from "node:path";
import { env } from "./env.js";

function newRunId(now = new Date()) {
  const stamp = now.toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
  const random = Math.random().toString(36).slice(2, 6).toUpperCase();
  return "RUN-" + stamp + "-" + random;
}

const runId = (process.env.QA_RUN_ID || "").trim() || newRunId();
const reportsDir = path.resolve(process.cwd(), env.reportDir);
const registryDir = path.join(reportsDir, ".runs", runId);
const registryFile = path.join(registryDir, "sessions.jsonl");

export const run = {
  runId,
  // 与真实账号命名空间隔离：admin / 演示账号都不会以 qa-runner- 开头。
  owner: "qa-runner-" + runId,
  startedAt: new Date().toISOString()
};

/** 登记一个本轮创建的会话。只有登记过的才允许被关闭。 */
export function registerSession(sessionId) {
  const id = String(sessionId || "").trim();
  if (!id) return;
  fs.mkdirSync(registryDir, { recursive: true });
  fs.appendFileSync(
    registryFile,
    JSON.stringify({ sessionId: id, owner: run.owner, at: new Date().toISOString() }) + "\n"
  );
}

export function readRegistry(targetRunId = runId) {
  const file = path.join(reportsDir, ".runs", targetRunId, "sessions.jsonl");
  if (!fs.existsSync(file)) return [];
  const seen = new Set();
  const result = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const text = line.trim();
    if (!text) continue;
    try {
      const item = JSON.parse(text);
      if (item && item.sessionId && !seen.has(item.sessionId)) {
        seen.add(item.sessionId);
        result.push(item);
      }
    } catch {
      // 忽略损坏行
    }
  }
  return result;
}

export function registryPath() {
  return registryFile;
}
