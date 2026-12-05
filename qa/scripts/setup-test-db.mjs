/**
 * 在已存在的独立 QA 库上建表并灌种子。
 *
 * 与旧版的三个区别（P0-01 最小权限要求）：
 *  1. 不再自己 CREATE DATABASE —— 建库由管理员执行 provision-qa-db.sql；
 *     迁移账号只有 rwa_qa 范围内的 DDL，没有全局 CREATE。
 *  2. 默认使用迁移账号（QA_MYSQL_MIGRATE_USER），Koa 用的应用账号只保留 DML。
 *  3. 会加载 .env.qa，并把"目标库必须已存在"作为硬性前置。
 *
 * 仍然保留的守卫：
 *  - 库名必须是独立 qa/test/ci 库，且不能是 rwa；
 *  - 必须显式设置 QA_DB_SETUP_CONFIRM=YES；
 *  - 不包含 DROP DATABASE / TRUNCATE。
 *
 * 用法：
 *   QA_DB_SETUP_CONFIRM=YES node scripts/setup-test-db.mjs
 */

import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), ".env.qa") });

const database = process.env.QA_MYSQL_DATABASE || "";
const safe = /(^|_)(qa|test|ci)($|_)/i.test(database) && !["rwa", "mysql"].includes(database.toLowerCase());
if (!safe) {
  console.error("拒绝执行：QA_MYSQL_DATABASE 必须是独立的 *qa*/*test*/*ci* 数据库，且不能是 rwa（当前：" + (database || "未设置") + "）");
  process.exit(2);
}
if (process.env.QA_DB_SETUP_CONFIRM !== "YES") {
  console.error("拒绝执行：设置 QA_DB_SETUP_CONFIRM=YES 后才会初始化独立测试库");
  process.exit(2);
}

const user = process.env.QA_MYSQL_MIGRATE_USER || process.env.QA_MYSQL_USER || "";
const password = process.env.QA_MYSQL_MIGRATE_PASSWORD ?? process.env.QA_MYSQL_PASSWORD ?? "";
if (!user) {
  console.error("拒绝执行：需要 QA_MYSQL_MIGRATE_USER（迁移账号）或 QA_MYSQL_USER");
  process.exit(2);
}

const root = path.resolve(process.cwd(), "..");
const schema = fs.readFileSync(path.join(root, "sql", "001_schema.sql"), "utf8");
const seed = fs.readFileSync(path.join(root, "sql", "002_seed.sql"), "utf8");

/**
 * 把 schema 里的 rwa 改写成目标库，并移除 CREATE DATABASE。
 * 库由管理员预建，迁移账号没有全局 CREATE 权限。
 */
function rewrite(text) {
  return text
    .replace(/CREATE\s+DATABASE\s+IF\s+NOT\s+EXISTS\s+`?rwa`?[^;]*;/gi, "")
    .replace(/CREATE\s+DATABASE\s+`?rwa`?[^;]*;/gi, "")
    .replace(/\bUSE\s+`?rwa`?/gi, "USE `" + database + "`");
}

const connection = await mysql.createConnection({
  host: process.env.QA_MYSQL_HOST || "127.0.0.1",
  port: Number(process.env.QA_MYSQL_PORT || 3306),
  user,
  password,
  database,
  multipleStatements: true,
  charset: "utf8mb4"
});

try {
  const [rows] = await connection.query("SELECT DATABASE() AS db");
  const actual = rows[0] && rows[0].db;
  if (actual !== database) {
    console.error("拒绝执行：实际连接库 " + actual + " 与目标 " + database + " 不一致");
    process.exit(3);
  }

  await connection.query(rewrite(schema));
  await connection.query(rewrite(seed));

  const [tables] = await connection.query(
    "SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE()"
  );
  const count = tables[0] && tables[0].n ? tables[0].n : 0;
  if (!count) {
    console.error("初始化后目标库没有表，请检查 schema 是否被正确改写");
    process.exit(4);
  }
  console.log("QA 测试库初始化完成:", database, "| 账号:", user, "| 表数:", count);
} finally {
  await connection.end();
}
