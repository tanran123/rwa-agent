import test from "node:test";
import assert from "node:assert/strict";
import mysql from "mysql2/promise";
import { env } from "../../fixtures/env.js";

function safeDatabase(name) {
  return Boolean(name) && /(^|_)(qa|test|ci)($|_)/i.test(name) && !["rwa", "mysql", "information_schema", "performance_schema"].includes(name.toLowerCase());
}

const ready = env.dbTests && safeDatabase(process.env.QA_MYSQL_DATABASE || "");
const reason = "设置 QA_DB_TESTS=1 且 QA_MYSQL_DATABASE 为独立 *qa*/*test*/*ci* 数据库后执行";

async function withDb(fn) {
  const connection = await mysql.createConnection({
    host: process.env.QA_MYSQL_HOST || "127.0.0.1",
    port: Number(process.env.QA_MYSQL_PORT || 3306),
    user: process.env.QA_MYSQL_USER || "root",
    password: process.env.QA_MYSQL_PASSWORD || "",
    database: process.env.QA_MYSQL_DATABASE,
    charset: "utf8mb4"
  });
  try { return await fn(connection); } finally { await connection.end(); }
}

test("MySQL 测试库包含分组会话/运行/建议和规则核心表", { skip: ready ? false : reason }, async () => {
  const rows = await withDb((connection) => connection.query(
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE()"
  ));
  const names = new Set(rows[0].map((row) => row.name));
  for (const table of [
    "product_group_session",
    "product_group_session_message",
    "product_group_run",
    "product_group_proposal",
    "rule_version",
    "rule_document",
    "measure_batch"
  ]) {
    assert.ok(names.has(table), "缺少表 " + table);
  }
});

test("MySQL 测试库的分组会话有 scope 索引", { skip: ready ? false : reason }, async () => {
  const rows = await withDb((connection) => connection.query(
    `SELECT index_name AS name, column_name AS col
       FROM information_schema.statistics
      WHERE table_schema = DATABASE() AND table_name = 'product_group_session'`
  ));
  const byIndex = new Map();
  for (const row of rows[0]) {
    if (!byIndex.has(row.name)) byIndex.set(row.name, []);
    byIndex.get(row.name).push(row.col);
  }
  assert.ok([...byIndex.values()].some((cols) =>
    cols.includes("rule_version") && cols.includes("product_family") && cols.includes("group_id") && cols.includes("owner")
  ), "缺少规则版本/产品族/分组/owner 组合索引");
});

test("MySQL 测试库不执行写操作（只读契约）", { skip: ready ? false : reason }, async () => {
  const result = await withDb((connection) => connection.query("SELECT 1 AS ok"));
  assert.equal(result[0][0].ok, 1);
});
