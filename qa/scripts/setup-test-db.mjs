import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import "../fixtures/env.js";

const database = process.env.QA_MYSQL_DATABASE || "";
const safe = /(^|_)(qa|test|ci)($|_)/i.test(database) && !["app", "kit", "rwa", "mysql"].includes(database.toLowerCase());
if (!safe) {
  console.error("拒绝执行：QA_MYSQL_DATABASE 必须是独立的 *qa*/*test*/*ci* 库，且不能是 app 或 rwa（当前：" + (database || "未设置") + "）");
  process.exit(2);
}
if (process.env.QA_DB_SETUP_CONFIRM !== "YES") {
  console.error("拒绝执行：设置 QA_DB_SETUP_CONFIRM=YES 后才会初始化独立测试库");
  process.exit(2);
}

const user = process.env.QA_MYSQL_MIGRATE_USER || process.env.QA_MYSQL_USER || "";
const password = process.env.QA_MYSQL_MIGRATE_PASSWORD ?? process.env.QA_MYSQL_PASSWORD ?? "";
if (!user) {
  console.error("拒绝执行：需要 QA_MYSQL_MIGRATE_USER 或 QA_MYSQL_USER");
  process.exit(2);
}

const root = path.resolve(process.cwd(), "..");
const schema = fs.readFileSync(path.join(root, "sql", "001_schema.sql"), "utf8");
const seed = fs.readFileSync(path.join(root, "sql", "002_seed.sql"), "utf8");

function rewrite(text) {
  return text
    .replace(/CREATE\s+DATABASE\s+IF\s+NOT\s+EXISTS\s+`?app`?[^;]*;/gi, "")
    .replace(/CREATE\s+DATABASE\s+`?app`?[^;]*;/gi, "")
    .replace(/\bUSE\s+`?app`?/gi, "USE `" + database + "`");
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

  const [tables] = await connection.query("SHOW TABLES");
  console.log("已灌入 " + database + "，表数 " + tables.length);
} finally {
  await connection.end();
}
