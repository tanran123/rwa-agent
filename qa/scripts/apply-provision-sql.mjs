/**
 * 执行 provision-qa-db.sql（把占位符替换为 .env.qa 里的真实值）。
 *
 * 设计要点：
 *  1. SQL 文件是唯一事实来源，本脚本只做占位符替换与安全前置检查，不复制语句；
 *  2. 执行前做静态守卫：出现 ON *.* / DROP DATABASE / TRUNCATE 直接拒绝；
 *  3. 报错时**绝不打印 err.sql**（它包含 CREATE USER 的明文密码），只打印错误码与消息。
 *
 * 用法：
 *   node scripts/apply-provision-sql.mjs --dry-run   # 只做替换与守卫，不连库
 *   node scripts/apply-provision-sql.mjs             # 真正执行
 */

import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), ".env.qa") });

// 管理员连接参数来自 server/.env（与正式服务一致），不写入 .env.qa。
const serverEnvFile = path.resolve(process.cwd(), "..", "server", ".env");
const admin = {};
if (fs.existsSync(serverEnvFile)) {
  for (const line of fs.readFileSync(serverEnvFile, "utf8").split("\n")) {
    const text = line.trim();
    if (!text || text.startsWith("#") || !text.includes("=")) continue;
    const index = text.indexOf("=");
    admin[text.slice(0, index).trim()] = text.slice(index + 1).trim();
  }
}

const clientHost = (process.env.QA_MYSQL_CLIENT_HOST || "").trim();
const appPassword = process.env.QA_MYSQL_PASSWORD || "";
const migratePassword = process.env.QA_MYSQL_MIGRATE_PASSWORD || "";
const database = process.env.QA_MYSQL_DATABASE || "rwa_qa";

const missing = [];
if (!clientHost) missing.push("QA_MYSQL_CLIENT_HOST");
if (!appPassword) missing.push("QA_MYSQL_PASSWORD");
if (!migratePassword) missing.push("QA_MYSQL_MIGRATE_PASSWORD");
if (missing.length) {
  console.error("拒绝执行：缺少 " + missing.join(", "));
  process.exit(2);
}

const sqlFile = path.resolve(process.cwd(), "scripts", "provision-qa-db.sql");
let sql = fs.readFileSync(sqlFile, "utf8")
  .replaceAll("__QA_CLIENT_HOST__", clientHost)
  .replaceAll("__QA_APP_PASSWORD__", appPassword)
  .replaceAll("__QA_MIGRATE_PASSWORD__", migratePassword);

// 静态守卫：这些模式绝不该出现在 QA 初始化脚本里。
const FORBIDDEN = [
  { pattern: /\bON\s+\*\.\*/i, label: "全局权限 ON *.*" },
  { pattern: /\bDROP\s+DATABASE\b/i, label: "DROP DATABASE" },
  { pattern: /\bTRUNCATE\b/i, label: "TRUNCATE" },
  { pattern: /\bWITH\s+GRANT\s+OPTION\b/i, label: "WITH GRANT OPTION" }
];
// 守卫只看可执行语句，不能被注释里的说明文字误伤（例如"本文件不包含 DROP DATABASE"）。
const executable = sql
  .replace(/\/\*[\s\S]*?\*\//g, " ")
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n");

const violations = FORBIDDEN.filter((item) => item.pattern.test(executable)).map((item) => item.label);
if (violations.length) {
  console.error("拒绝执行：脚本中出现禁止的模式 → " + violations.join(", "));
  process.exit(3);
}

console.log("目标库      :", database);
console.log("账号 host   :", clientHost);
console.log("脚本长度    :", sql.length, "字符");
console.log("静态守卫    : 通过（无 ON *.* / DROP DATABASE / TRUNCATE / GRANT OPTION）");

if (process.argv.includes("--dry-run")) {
  const statements = executable.split(";").map((item) => item.trim()).filter(Boolean);
  console.log("dry-run：将执行", statements.length, "条可执行语句，未连接数据库。");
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
  console.log("DDL 执行完成。");
} catch (error) {
  // 绝不打印 error.sql —— 里面含明文密码。
  console.error("执行失败：" + (error.code || "") + " " + (error.sqlMessage || error.message || ""));
  process.exitCode = 4;
} finally {
  await connection.end();
}
