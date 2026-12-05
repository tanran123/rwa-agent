/**
 * 清理 QA 会话。默认 dry-run，必须显式 --yes 才执行。
 *
 * 三层保护（P0-02）：
 *  1. 库名必须是独立的 qa / test / ci 库；
 *  2. SQL 层强制 owner LIKE 'qa-runner-%'，即使传错 ID 也删不到真实用户会话；
 *  3. 只处理 --run 登记表里记录的本轮会话，或显式传入的 SESS- 前缀 ID。
 *
 * 用法：
 *   node scripts/cleanup-test-data.mjs --run RUN-20261201050042-ABCD          # 预演
 *   node scripts/cleanup-test-data.mjs --run RUN-20261201050042-ABCD --yes    # 执行
 *   node scripts/cleanup-test-data.mjs SESS-XXXX [--yes]
 */

import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), ".env.qa") });

const QA_OWNER_PREFIX = "qa-runner-%";

const args = process.argv.slice(2);
const execute = args.includes("--yes");
const runIndex = args.indexOf("--run");
const runId = runIndex >= 0 ? String(args[runIndex + 1] || "").trim() : "";

const reportsDir = path.resolve(process.cwd(), process.env.QA_REPORT_DIR || "reports");

function fromRegistry(targetRunId) {
  if (!targetRunId) return [];
  const file = path.join(reportsDir, ".runs", targetRunId, "sessions.jsonl");
  if (!fs.existsSync(file)) return [];
  const seen = new Set();
  const ids = [];
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const text = line.trim();
    if (!text) continue;
    try {
      const item = JSON.parse(text);
      if (item && item.sessionId && !seen.has(item.sessionId)) {
        seen.add(item.sessionId);
        ids.push(item.sessionId);
      }
    } catch {
      // 忽略损坏行
    }
  }
  return ids;
}

const fromArgs = args.filter((item) => item.startsWith("SESS-"));
const ids = [...new Set([...fromRegistry(runId), ...fromArgs])];

const database = process.env.QA_MYSQL_DATABASE || "";
const safe = /(^|_)(qa|test|ci)($|_)/i.test(database) && !["rwa", "mysql"].includes(database.toLowerCase());
if (!safe) {
  console.error("拒绝清理：QA_MYSQL_DATABASE 不是独立 *qa*/*test*/*ci* 数据库（当前：" + (database || "未设置") + "）");
  process.exit(2);
}

if (!ids.length) {
  console.error(
    "没有可清理的会话。用法：node scripts/cleanup-test-data.mjs --run RUN-xxxx [--yes]"
  );
  process.exit(2);
}

// 子表没有 owner 列，用 session 表做归属校验；session 表直接按 owner 过滤。
const CHILD_DELETE = [
  ["product_group_session_message", `DELETE FROM product_group_session_message
     WHERE session_id = ? AND session_id IN (
       SELECT session_id FROM product_group_session WHERE owner LIKE ?)`],
  ["product_group_proposal", `DELETE FROM product_group_proposal
     WHERE session_id = ? AND session_id IN (
       SELECT session_id FROM product_group_session WHERE owner LIKE ?)`],
  ["product_group_run", `DELETE FROM product_group_run
     WHERE session_id = ? AND session_id IN (
       SELECT session_id FROM product_group_session WHERE owner LIKE ?)`]
];

const connection = await mysql.createConnection({
  host: process.env.QA_MYSQL_HOST || "127.0.0.1",
  port: Number(process.env.QA_MYSQL_PORT || 3306),
  user: process.env.QA_MYSQL_USER || "root",
  password: process.env.QA_MYSQL_PASSWORD || "",
  database
});

let totalAffected = 0;
try {
  console.log("目标库:", database, "| 模式:", execute ? "执行" : "预演(dry-run)", "| 会话数:", ids.length);
  for (const id of ids) {
    for (const [label, sql] of CHILD_DELETE) {
      if (execute) {
        const [result] = await connection.execute(sql, [id, QA_OWNER_PREFIX]);
        totalAffected += result.affectedRows || 0;
        if (result.affectedRows) console.log("  删除", label, id, result.affectedRows);
      } else {
        const [rows] = await connection.execute(
          "SELECT COUNT(*) AS n FROM " + label + " WHERE session_id = ? AND session_id IN (" +
          "SELECT session_id FROM product_group_session WHERE owner LIKE ?)",
          [id, QA_OWNER_PREFIX]
        );
        const n = rows[0] && rows[0].n ? rows[0].n : 0;
        if (n) console.log("  将删除", label, id, n);
      }
    }
    if (execute) {
      const [result] = await connection.execute(
        "DELETE FROM product_group_session WHERE session_id = ? AND owner LIKE ?",
        [id, QA_OWNER_PREFIX]
      );
      totalAffected += result.affectedRows || 0;
      if (!result.affectedRows) {
        console.log("  跳过（不属于 QA Owner 或已不存在）:", id);
      }
    } else {
      const [rows] = await connection.execute(
        "SELECT COUNT(*) AS n FROM product_group_session WHERE session_id = ? AND owner LIKE ?",
        [id, QA_OWNER_PREFIX]
      );
      const n = rows[0] && rows[0].n ? rows[0].n : 0;
      console.log(n ? "  将删除 product_group_session " + id : "  跳过（不属于 QA Owner 或已不存在）" + id);
    }
  }
  if (!execute) {
    console.log("预演完成。加 --yes 才会真正执行。");
  } else {
    console.log("清理完成，影响行数:", totalAffected);
  }
} finally {
  await connection.end();
}
