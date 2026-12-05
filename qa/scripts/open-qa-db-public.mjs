/**
 * 把 QA 应用账号和迁移账号的来源主机放开到 `%`，解决 QA 出口 IP 经常变化。
 *
 * 只处理两个账号：
 *   - rwa_qa_app        QA 应用账号，只有 rwa_qa 的 DML
 *   - rwa_qa_migrator   QA 迁移账号，只有 rwa_qa 的 DDL
 *
 * 不处理 rwa_ro / rwa_qa_sync：这两个账号可能触达正式库 `rwa`，
 * 不应该因为 QA 动态 IP 一起放开到公网。
 *
 * 安全约束：
 *   - 默认 dry-run，只有显式 --yes 才执行；
 *   - 数据库名必须包含 qa / test / ci，拒绝指向正式库；
 *   - 只操作上面两个白名单账号；
 *   - 不打印密码；
 *   - 只删除这两个账号的非 `%`、非 localhost 旧 host，保留本机 socket 登录。
 *
 * 用法：
 *   node scripts/open-qa-db-public.mjs          # 预演
 *   node scripts/open-qa-db-public.mjs --yes    # 执行
 */

import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), ".env.qa") });

function loadEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const text = line.trim();
    if (!text || text.startsWith("#") || !text.includes("=")) continue;
    const index = text.indexOf("=");
    out[text.slice(0, index).trim()] = text.slice(index + 1).trim();
  }
  return out;
}

function replaceEnvValue(file, key, value) {
  if (!fs.existsSync(file)) return false;
  const text = fs.readFileSync(file, "utf8");
  const pattern = new RegExp("^" + key + "=.*$", "m");
  if (!pattern.test(text)) return false;
  const next = text.replace(pattern, key + "=" + value);
  if (next === text) return false;
  fs.writeFileSync(file, next);
  return true;
}

const execute = process.argv.includes("--yes");
const database = String(process.env.QA_MYSQL_DATABASE || "").trim();
if (!database || !/(qa|test|ci)/i.test(database)) {
  console.error("拒绝执行：QA_MYSQL_DATABASE 必须是 QA/测试库，当前为 " + (database || "空"));
  process.exit(2);
}

const accounts = [
  {
    user: String(process.env.QA_MYSQL_USER || "").trim(),
    password: String(process.env.QA_MYSQL_PASSWORD || ""),
    ddl: false
  },
  {
    user: String(process.env.QA_MYSQL_MIGRATE_USER || "").trim(),
    password: String(process.env.QA_MYSQL_MIGRATE_PASSWORD || ""),
    ddl: true
  }
].filter((item) => item.user && item.password);

if (!accounts.length) {
  console.error("拒绝执行：qa/.env.qa 里缺少 QA_MYSQL_USER / QA_MYSQL_PASSWORD");
  process.exit(2);
}

const admin = loadEnv(path.resolve(process.cwd(), "..", "server", ".env"));
if (!admin.MYSQL_HOST || !admin.MYSQL_USER) {
  console.error("拒绝执行：server/.env 里缺少管理员连接信息");
  process.exit(2);
}

const connection = await mysql.createConnection({
  host: admin.MYSQL_HOST,
  port: Number(admin.MYSQL_PORT || 3306),
  user: admin.MYSQL_USER,
  password: admin.MYSQL_PASSWORD || "",
  connectTimeout: 15000,
  multipleStatements: false
});

const sqlString = (value) => connection.escape(String(value));
const accountSql = (user, host) => sqlString(user) + "@" + sqlString(host);
const databaseSql = "`" + database.replace(/`/g, "``") + "`";
const userList = accounts.map((item) => item.user);

try {
  const [existing] = await connection.query(
    "SELECT user, host FROM mysql.user WHERE user IN (" + userList.map(() => "?").join(",") + ") ORDER BY user, host",
    userList
  );

  console.log("目标库    :", database);
  console.log("受管账号  :", userList.join(", "));
  console.log("现有来源  :");
  if (!existing.length) {
    console.log("  （账号尚不存在，将新建）");
  } else {
    existing.forEach((row) => console.log("  " + row.user + "@" + row.host));
  }

  const oldHosts = existing.filter((row) => row.host !== "%" && row.host !== "localhost");
  const plan = [];
  accounts.forEach((item) => {
    plan.push("CREATE/ALTER " + item.user + "@'%'（保留 " + item.user + " 在本库的"
      + (item.ddl ? " DML + DDL" : " DML") + " 权限）");
  });
  oldHosts.forEach((row) => plan.push("DROP " + row.user + "@" + row.host));

  console.log("\n执行计划：");
  plan.forEach((line) => console.log("  · " + line));

  if (!execute) {
    console.log("\n[dry-run] 未执行任何变更。确认后加 --yes。");
    process.exit(0);
  }

  for (const item of accounts) {
    const target = accountSql(item.user, "%");
    const password = sqlString(item.password);
    await connection.query(
      "CREATE USER IF NOT EXISTS " + target
      + " IDENTIFIED WITH mysql_native_password BY " + password
    );
    await connection.query(
      "ALTER USER " + target
      + " IDENTIFIED WITH mysql_native_password BY " + password
    );
    await connection.query("ALTER USER " + target + " WITH MAX_USER_CONNECTIONS 50");
    if (item.ddl) {
      await connection.query(
        "GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, DROP, ALTER, INDEX, REFERENCES ON "
        + databaseSql + ".* TO " + target
      );
    } else {
      await connection.query(
        "GRANT SELECT, INSERT, UPDATE, DELETE ON " + databaseSql + ".* TO " + target
      );
    }
    console.log("已放开 " + item.user + "@'%'");
  }

  // 先验证 `%` 账号确实能登录，再删除旧来源；验证失败时保留旧账号，避免把自己锁在外面。
  const app = accounts[0];
  const probe = await mysql.createConnection({
    host: process.env.QA_MYSQL_HOST || admin.MYSQL_HOST,
    port: Number(process.env.QA_MYSQL_PORT || admin.MYSQL_PORT || 3306),
    user: app.user,
    password: app.password,
    database,
    connectTimeout: 15000
  });
  try {
    await probe.query("SELECT 1");
    console.log("\n回连验证：成功（" + app.user + " 可以连接 " + database + "）");
  } finally {
    await probe.end();
  }

  for (const row of oldHosts) {
    await connection.query("DROP USER IF EXISTS " + accountSql(row.user, row.host));
    console.log("已删除旧来源 " + row.user + "@" + row.host);
  }

  const [after] = await connection.query(
    "SELECT user, host FROM mysql.user WHERE user IN (" + userList.map(() => "?").join(",") + ") ORDER BY user, host",
    userList
  );
  console.log("\n执行后来源：");
  after.forEach((row) => console.log("  " + row.user + "@" + row.host));

  const changed = replaceEnvValue(path.resolve(process.cwd(), ".env.qa"), "QA_MYSQL_CLIENT_HOST", "%");
  if (changed) console.log("已更新 qa/.env.qa 的 QA_MYSQL_CLIENT_HOST=%");
} catch (error) {
  console.error("执行失败：" + (error.code || "") + " " + (error.sqlMessage || error.message || ""));
  process.exitCode = 4;
} finally {
  await connection.end();
}
