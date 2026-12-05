/**
 * 通用 SQL 应用器：替换 __PLACEHOLDER__ 后执行一个 .sql 文件。
 *
 * 安全约束（与本项目其它脚本一致）：
 *  1. 静态守卫只看**可执行语句**，不会被注释里的说明文字误伤；
 *  2. 拒绝含 ON *.* / DROP DATABASE / TRUNCATE / WITH GRANT OPTION 的脚本；
 *  3. 报错时**绝不打印 error.sql**（可能含明文密码），只打印错误码与 message；
 *  4. 支持 --dry-run，不连库。
 *
 * 用法：
 *   node scripts/apply-sql.mjs --file scripts/provision-sync-accounts.sql --dry-run
 *   node scripts/apply-sql.mjs --file scripts/provision-sync-accounts.sql
 */

import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import dotenv from "dotenv";

// 管理员连接：与正式服务同源（server/.env），不写入任何 QA 文件。
const adminEnvFile = path.resolve(process.cwd(), "..", "server", ".env");
const admin = {};
if (fs.existsSync(adminEnvFile)) {
  for (const line of fs.readFileSync(adminEnvFile, "utf8").split("\n")) {
    const text = line.trim();
    if (!text || text.startsWith("#") || !text.includes("=")) continue;
    const index = text.indexOf("=");
    admin[text.slice(0, index).trim()] = text.slice(index + 1).trim();
  }
}

// 占位符取值：同步凭证文件优先，其次 QA 环境文件。
dotenv.config({ path: path.resolve(process.cwd(), ".env.qa.sync") });
dotenv.config({ path: path.resolve(process.cwd(), ".env.qa") });

const fileIndex = process.argv.indexOf("--file");
const sqlFile = fileIndex >= 0
  ? path.resolve(process.cwd(), process.argv[fileIndex + 1] || "")
  : "";
if (!sqlFile || !fs.existsSync(sqlFile)) {
  console.error("用法：node scripts/apply-sql.mjs --file <path.sql> [--dry-run]");
  process.exit(2);
}

// 显式映射，避免通用名冲突；未列出的占位符按 __NAME__ → process.env.NAME 兜底。
const PLACEHOLDER_MAP = {
  __SYNC_CLIENT_HOST__: process.env.SYNC_CLIENT_HOST,
  __RO_PASSWORD__: process.env.SYNC_RO_PASSWORD,
  __SYNC_PASSWORD__: process.env.SYNC_QA_PASSWORD
};

let sql = fs.readFileSync(sqlFile, "utf8");
const missing = [];
for (const [token, value] of Object.entries(PLACEHOLDER_MAP)) {
  if (sql.includes(token)) {
    if (!value) { missing.push(token); continue; }
    sql = sql.split(token).join(value);
  }
}
// 兜底：剩余 __X__ 尝试从环境变量取
sql = sql.replace(/__([A-Z0-9_]+)__/g, (whole, name) => {
  const value = process.env[name];
  if (!value) { missing.push(whole); return whole; }
  return value;
});
if (missing.length) {
  console.error("拒绝执行：以下占位符没有取值 → " + [...new Set(missing)].join(", "));
  process.exit(2);
}

// 守卫只看可执行语句
const executable = sql
  .replace(/\/\*[\s\S]*?\*\//g, " ")
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n");

const FORBIDDEN = [
  { pattern: /\bON\s+\*\.\*/i, label: "全局权限 ON *.*" },
  { pattern: /\bDROP\s+DATABASE\b/i, label: "DROP DATABASE" },
  { pattern: /\bTRUNCATE\b/i, label: "TRUNCATE" },
  { pattern: /\bWITH\s+GRANT\s+OPTION\b/i, label: "WITH GRANT OPTION" }
];
const violations = FORBIDDEN.filter((item) => item.pattern.test(executable)).map((item) => item.label);
if (violations.length) {
  console.error("拒绝执行：脚本中出现禁止的模式 → " + violations.join(", "));
  process.exit(3);
}

const statements = executable.split(";").map((s) => s.trim()).filter(Boolean);
console.log("脚本      :", path.basename(sqlFile));
console.log("可执行语句:", statements.length, "条");
console.log("静态守卫  : 通过（无 ON *.* / DROP DATABASE / TRUNCATE / GRANT OPTION）");

if (process.argv.includes("--dry-run")) {
  console.log("dry-run：未连接数据库。");
  process.exit(0);
}

const connection = await mysql.createConnection({
  host: admin.MYSQL_HOST,
  port: Number(admin.MYSQL_PORT || 3306),
  user: admin.MYSQL_USER,
  password: admin.MYSQL_PASSWORD,
  multipleStatements: true,
  charset: "utf8mb4"
});

try {
  await connection.query(sql);
  console.log("执行完成。");
} catch (error) {
  // 绝不打印 error.sql（含明文密码）
  console.error("执行失败：" + (error.code || "") + " " + (error.sqlMessage || error.message || ""));
  process.exitCode = 4;
} finally {
  await connection.end();
}
